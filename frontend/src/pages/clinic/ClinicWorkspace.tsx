/**
 * Template department workspace (server: organization/clinics.py).
 *
 * A department the Hospital Admin created from the OPD-style template. Its patients go through the OPD desks
 * (reception token → nurse vitals → doctor consult → cashier → pharmacy) with this department's doctors; this
 * workspace shows the department's own day, its staff under their renamed roles, and its services, whose prices
 * wait for Billing's approval before they can be charged.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ClipboardList, DoorOpen, IndianRupee, Plus, RefreshCw, Stethoscope, Users } from 'lucide-react';
import api from '../../services/api';
import {
  HmsBadge, HmsButton, HmsEmpty, HmsField, HmsKpiRow, HmsModal, HmsNotice, HmsRow, HmsSection, HmsShell, HmsToast,
  INPUT, useHmsToast, HmsPageHeader, HmsTable, HmsStatusPill, PANEL, stateOfTone,
} from '../../components/hms';
import type { HmsTone, HmsColumn } from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { T } from '../../styles/tokens';

type Service = { id: string; code: string; name: string; price: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; requestedBy: string; decidedBy: string | null; note: string };
type Visit = { id: string; number: string; token: number; status: string; patient: string; uhid: string; doctor: string };
type ClinicState = {
  code: string; name: string; active: boolean; surgical: boolean; description: string; floor: number; room: string; head: string;
  roles: { role: string; label: string }[];
  staff: { id: string; name: string; email: string; role: string; label: string; since: string }[];
  today: { visits: number; waiting: number; done: number };
  visits: Visit[]; services: Service[]; canManage: boolean; canCharge: boolean;
  // bed-management Phase 7 (G2): the campus rooms posted to this department, and who sits in each
  rooms: { id: string; number: string; type: string; place: string; doctor: { id: string; name: string } | null }[];
  doctors: { id: string; name: string }[]; canSeatDoctors: boolean;
};

const SERVICE_TONE: Record<Service['status'], HmsTone> = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red' };
const SERVICE_TEXT: Record<Service['status'], string> = { PENDING: 'Waiting for Billing', APPROVED: 'Approved', REJECTED: 'Rejected' };
const CLOSED = ['COMPLETED', 'CHECKED_OUT', 'NO_SHOW', 'CANCELLED'];
const errorOf = (e: unknown) => (e as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Could not save. Try again.';
const money = (v: string | number) => `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const pretty = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
const TAB_TITLE: Record<string, string> = { today: "Today's patients", services: 'Services & prices', staff: 'Staff & roles', rooms: 'Rooms' };
const visitState = (status: string) => (status === 'COMPLETED' || status === 'CHECKED_OUT' ? 'done' : CLOSED.includes(status) ? 'neutral' : 'waiting');

export const ClinicWorkspace: React.FC = () => {
  const { code = '' } = useParams();
  const [state, setState] = useState<ClinicState | null>(null);
  const [failed, setFailed] = useState('');
  const [tab, setTab] = useState('today');
  const [adding, setAdding] = useState(false);
  const [charging, setCharging] = useState<Visit | null>(null);
  const { toast, show, clear } = useHmsToast();
  const v2 = useUiPrefs().theme === 'v2';

  const load = useCallback(() => {
    api.get(`/organization/clinics/${code}`)
      .then((r) => { setState(r.data); setFailed(''); })
      .catch((e) => setFailed(errorOf(e)));
  }, [code]);
  useEffect(() => { load(); }, [load]);

  const pending = state?.services.filter((s) => s.status === 'PENDING').length ?? 0;
  const approved = useMemo(() => state?.services.filter((s) => s.status === 'APPROVED') ?? [], [state]);
  const adminLabel = state?.roles.find((r) => r.role === 'DEPARTMENT_ADMIN')?.label || 'Department Admin';

  // The doctor seated in a room: a picker for the department admin, else a badge (both looks)
  const roomDoctor = (st: ClinicState, r: ClinicState['rooms'][number]) => (st.canSeatDoctors ? (
    <select aria-label={`Doctor in room ${r.number}`} style={{ ...INPUT, minWidth: '220px' }} value={r.doctor?.id || ''}
      onChange={(e) => {
        const doctorId = e.target.value || null;
        api.post(`/organization/clinics/${st.code}/rooms`, { roomId: r.id, doctorId })
          .then(() => { show(doctorId ? `${st.doctors.find((d) => d.id === doctorId)?.name} now sits in room ${r.number}.` : `Room ${r.number} is free.`); load(); })
          .catch((err) => show(errorOf(err), 'error'));
      }}>
      <option value="">— nobody —</option>
      {st.doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
    </select>
  ) : (r.doctor ? <HmsBadge tone="blue">{r.doctor.name}</HmsBadge> : <HmsBadge tone="gray">Free</HmsBadge>));
  const chargeBtn = (st: ClinicState, v: Visit) => st.canCharge && approved.length > 0 && <HmsButton size="sm" onClick={() => setCharging(v)}>Charge service</HmsButton>;

  // New look: every list as a table
  const tableBox = (body: React.ReactNode, note?: React.ReactNode) => (
    <section style={{ ...PANEL, padding: '14px', display: 'grid', gap: '12px' }}>{note}{body}</section>
  );
  const visitCols: HmsColumn<Visit>[] = [
    { key: 'token', header: 'Token', width: '80px', mono: true, render: (v) => <strong>#{v.token}</strong> },
    { key: 'patient', header: 'Patient', render: (v) => <span><strong>{v.patient}</strong><br /><span style={{ fontSize: '12px' }}>{v.uhid}</span></span> },
    { key: 'doctor', header: 'Doctor', render: (v) => v.doctor },
    { key: 'status', header: 'Status', width: '160px', render: (v) => <HmsStatusPill state={visitState(v.status)} label={pretty(v.status)} /> },
    { key: 'act', header: 'Charge', width: '150px', render: (v) => (state ? chargeBtn(state, v) : null) || '—' },
  ];
  const serviceCols: HmsColumn<Service>[] = [
    { key: 'code', header: 'Code', width: '150px', mono: true, render: (s) => s.code },
    { key: 'name', header: 'Service', render: (s) => <span><strong>{s.name}</strong>{s.note ? <><br /><span style={{ fontSize: '12px' }}>{s.note}</span></> : null}</span> },
    { key: 'price', header: 'Price', align: 'right', render: (s) => money(s.price) },
    { key: 'by', header: 'Proposed / decided by', render: (s) => `${s.requestedBy}${s.decidedBy ? ` · ${s.decidedBy}` : ''}` },
    { key: 'status', header: 'Status', width: '180px', render: (s) => <HmsStatusPill state={stateOfTone(SERVICE_TONE[s.status])} label={SERVICE_TEXT[s.status]} /> },
  ];
  const roomCols: HmsColumn<ClinicState['rooms'][number]>[] = [
    { key: 'room', header: 'Room', width: '120px', render: (r) => <strong>Room {r.number}</strong> },
    { key: 'where', header: 'Type · place', render: (r) => `${r.type}${r.place ? ` · ${r.place}` : ''}` },
    { key: 'doctor', header: 'Doctor', width: '260px', render: (r) => (state ? roomDoctor(state, r) : null) },
  ];
  // One table: each role with the people posted to it (a role with nobody posted says so)
  const roleCols: HmsColumn<ClinicState['roles'][number]>[] = [
    { key: 'label', header: 'Role', width: '260px', render: (r) => <span><strong>{r.label}</strong><br /><span style={{ fontSize: '12px', color: T['text-secondary'] }}>{pretty(r.role)}</span></span> },
    { key: 'who', header: 'Posted here', render: (r) => {
      const who = state?.staff.filter((s) => s.role === r.role) ?? [];
      return who.length ? (
        <span style={{ display: 'grid', gap: '4px' }}>
          {who.map((s) => <span key={s.id}><strong>{s.name}</strong> <span style={{ fontSize: '12px', color: T['text-secondary'] }}>{s.email}</span></span>)}
        </span>
      ) : <span style={{ color: T['text-muted'] }}>Nobody posted</span>;
    } },
    { key: 'n', header: 'Count', width: '90px', align: 'right', render: (r) => state?.staff.filter((s) => s.role === r.role).length ?? 0 },
  ];

  return (
    <HmsShell
      navLabel={state?.name || 'Department'}
      navGroups={[{ label: 'Department', items: [
        { key: 'today', label: "Today's patients", icon: ClipboardList, count: state?.today.waiting },
        { key: 'services', label: 'Services & prices', icon: IndianRupee, count: pending || undefined, alert: pending > 0 },
        { key: 'staff', label: 'Staff & roles', icon: Users, count: state?.staff.length },
        { key: 'rooms', label: 'Rooms', icon: DoorOpen, count: state?.rooms.length },
      ] }]}
      activeKey={tab}
      onNavigate={setTab}
      department={{ name: state?.name || code, scope: state?.surgical ? 'Surgical clinic' : 'Clinic', roleBadge: code,
        roleName: adminLabel, responsibility: 'Patients · services · staff' }}
      roleLabel={adminLabel}
      crumb={`${state?.name || code} · Workspace`}
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone={failed ? 'red' : state ? 'green' : 'gray'} dot>{failed ? 'Not loaded' : state ? 'Live' : 'Loading'}</HmsBadge></span>}
    >
      <div style={{ padding: v2 ? 0 : '20px 24px', display: 'grid', gap: '16px' }}>
        {v2 && (
          <HmsPageHeader title={TAB_TITLE[tab]} description="The department's patients today, its services and prices, its staff and its rooms."
            actions={state?.canManage && tab === 'services' ? [{ label: 'Add service', icon: Plus, onClick: () => setAdding(true), primary: true }] : []} />
        )}
        {failed && <HmsNotice tone="red" action={<HmsButton size="sm" icon={RefreshCw} onClick={load}>Retry</HmsButton>}>{failed}</HmsNotice>}
        {state && (
          <>
            {!v2 && (
            <HmsKpiRow items={[
              { key: 'v', label: 'Patients today', value: state.today.visits, title: "Today's visits with this department's doctors", onOpen: () => setTab('today') },
              { key: 'w', label: 'Waiting', value: state.today.waiting, title: 'Not yet seen or checked out', onOpen: () => setTab('today') },
              { key: 'd', label: 'Seen', value: state.today.done, title: 'Consultation completed', onOpen: () => setTab('today') },
              { key: 'p', label: 'Prices waiting', value: pending, alert: pending > 0, title: 'Services waiting for Billing approval', onOpen: () => setTab('services') },
            ]} />
            )}
            {v2 && tab === 'today' && tableBox(
              <HmsTable<Visit> caption="Today's patients" columns={visitCols} rows={state.visits} rowKey={(v) => v.id} empty="No patients for this department today." />,
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <HmsStatusPill state="waiting" label={`${state.today.waiting} waiting`} />
                <HmsStatusPill state="done" label={`${state.today.done} seen`} />
                <span style={{ fontSize: '13px' }}>{state.today.visits} today</span>
                <span style={{ flex: 1 }} />
                <HmsButton size="sm" variant="ghost" icon={RefreshCw} onClick={load}>Refresh</HmsButton>
              </div>,
            )}
            {v2 && tab === 'services' && tableBox(
              <HmsTable<Service> caption="Services & prices" columns={serviceCols} rows={state.services} rowKey={(s) => s.id} empty="No services yet." />,
              <HmsNotice tone="amber">A new price waits for Billing. Only approved services can be charged to a patient.</HmsNotice>,
            )}
            {v2 && tab === 'rooms' && tableBox(
              <HmsTable caption="Rooms" columns={roomCols} rows={state.rooms} rowKey={(r) => r.id} empty="No rooms yet. The Hospital Admin gives this department its rooms under Campus & beds." />,
              state.canSeatDoctors ? undefined : <HmsNotice tone="blue">The department admin seats doctors in these rooms.</HmsNotice>,
            )}
            {v2 && tab === 'staff' && (
              <>
                <section aria-label="Department details" style={{ ...PANEL, padding: '12px 16px', display: 'flex', gap: '28px', flexWrap: 'wrap' }}>
                  {[
                    ['Kind', state.surgical ? 'Surgical (doctors can request OT time)' : 'Non-surgical'],
                    ['Location', `Floor ${state.floor}${state.room ? ` · Room ${state.room}` : ''}`],
                    ['Head', state.head || '—'],
                    ['Staff posted', String(state.staff.length)],
                  ].map(([k, v]) => (
                    <div key={k} style={{ display: 'grid', gap: '2px' }}>
                      <span style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>{k}</span>
                      <strong style={{ color: T.text }}>{v}</strong>
                    </div>
                  ))}
                </section>
                {tableBox(<HmsTable caption="Roles and staff" columns={roleCols} rows={state.roles} rowKey={(r) => r.role} empty="No roles." />,
                  <HmsNotice tone="blue">The Hospital Admin posts staff to this department (HR raises the request). You seat doctors in rooms under Rooms.</HmsNotice>)}
              </>
            )}
            {!v2 && tab === 'today' && (
              <HmsSection title="Today's patients" right={<HmsButton size="sm" variant="ghost" icon={RefreshCw} onClick={load}>Refresh</HmsButton>}>
                <HmsNotice tone="blue">Patients get a token at the front desk for one of this department's doctors. The nurse, doctor, cashier and pharmacy then work on the OPD desks as usual.</HmsNotice>
                {state.visits.length === 0 ? <HmsEmpty>No patients for this department today.</HmsEmpty> : state.visits.map((v, i) => (
                  <HmsRow key={v.id} last={i === state.visits.length - 1}
                    label={`#${v.token} · ${v.patient}`} hint={`${v.uhid} · ${v.doctor}`}
                    value={<span style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
                      <HmsBadge tone={CLOSED.includes(v.status) ? 'gray' : 'blue'}>{pretty(v.status)}</HmsBadge>
                      {chargeBtn(state, v)}
                    </span>} />
                ))}
              </HmsSection>
            )}
            {!v2 && tab === 'services' && (
              <HmsSection title="Services & prices" right={state.canManage ? <HmsButton size="sm" variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add service</HmsButton> : undefined}>
                <HmsNotice tone="amber">A new price waits for Billing. Only approved services can be charged to a patient.</HmsNotice>
                {state.services.length === 0 ? <HmsEmpty>No services yet.</HmsEmpty> : state.services.map((s, i) => (
                  <HmsRow key={s.id} last={i === state.services.length - 1} label={`${s.name} · ${money(s.price)}`}
                    hint={`${s.code} · proposed by ${s.requestedBy}${s.decidedBy ? ` · decided by ${s.decidedBy}` : ''}${s.note ? ` · ${s.note}` : ''}`}
                    value={<HmsBadge tone={SERVICE_TONE[s.status]}>{SERVICE_TEXT[s.status]}</HmsBadge>} />
                ))}
              </HmsSection>
            )}
            {!v2 && tab === 'rooms' && (
              <HmsSection title="Rooms">
                <HmsNotice tone="blue">The rooms this department works from, as set up under Campus &amp; beds. {state.canSeatDoctors
                  ? 'Seat each doctor in a room: the front desk shows it as the doctor\'s chamber.' : 'The department admin seats doctors in them.'}</HmsNotice>
                {state.rooms.length === 0 ? <HmsEmpty>No rooms yet. The Hospital Admin gives this department its rooms under Campus &amp; beds (a room's Department) or in the department's details.</HmsEmpty>
                  : state.rooms.map((r, i) => (
                    <HmsRow key={r.id} last={i === state.rooms.length - 1} label={`Room ${r.number}`} hint={`${r.type}${r.place ? ` · ${r.place}` : ''}`}
                      value={roomDoctor(state, r)} />
                  ))}
              </HmsSection>
            )}
            {!v2 && tab === 'staff' && (
              <>
                <HmsSection title="Roles in this department">
                  {state.roles.map((r, i) => (
                    <HmsRow key={r.role} last={i === state.roles.length - 1} label={r.label} hint={`Template role: ${pretty(r.role)}`}
                      value={`${state.staff.filter((s) => s.role === r.role).length} posted`} />
                  ))}
                </HmsSection>
                <HmsSection title="Staff posted here">
                  {state.staff.length === 0 ? <HmsEmpty>No one is posted yet. The Hospital Admin posts staff from Staff.</HmsEmpty> : state.staff.map((s, i) => (
                    <HmsRow key={s.id} last={i === state.staff.length - 1} label={s.name} hint={s.email} value={<HmsBadge tone="blue">{s.label}</HmsBadge>} />
                  ))}
                </HmsSection>
                <HmsSection title="Department">
                  <HmsRow label="Kind" value={state.surgical ? 'Surgical (doctors can request OT time)' : 'Non-surgical'} />
                  <HmsRow label="Location" value={`Floor ${state.floor}${state.room ? ` · Room ${state.room}` : ''}`} />
                  <HmsRow label="Head" value={state.head || '—'} last />
                </HmsSection>
              </>
            )}
          </>
        )}
      </div>
      {adding && state && <AddServiceModal code={state.code} onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); show(m); load(); }} />}
      {charging && state && <ChargeModal code={state.code} visit={charging} services={approved} onClose={() => setCharging(null)}
        onDone={(m) => { setCharging(null); show(m); load(); }} />}
      <HmsToast toast={toast} onClose={clear} />
    </HmsShell>
  );
};

const AddServiceModal: React.FC<{ code: string; onClose: () => void; onDone: (msg: string) => void }> = ({ code, onClose, onDone }) => {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = () => {
    setBusy(true);
    api.post(`/organization/clinics/${code}/services`, { name, price })
      .then(() => onDone(`${name} sent to Billing for price approval`))
      .catch((e) => { setError(errorOf(e)); setBusy(false); });
  };
  return (
    <HmsModal title="Add a service" description="Billing approves the price before it can be charged." onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose}>Cancel</HmsButton><HmsButton variant="primary" disabled={busy || name.trim().length < 3 || !(Number(price) > 0)} onClick={save}>Send to Billing</HmsButton></>}>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      <HmsField label="Service name" required><input style={INPUT} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Audiometry" autoFocus /></HmsField>
      <HmsField label="Proposed price (₹)" required><input style={INPUT} type="number" min={1} value={price} onChange={(e) => setPrice(e.target.value)} /></HmsField>
    </HmsModal>
  );
};

const ChargeModal: React.FC<{ code: string; visit: Visit; services: Service[]; onClose: () => void; onDone: (msg: string) => void }> = ({ code, visit, services, onClose, onDone }) => {
  const [serviceId, setServiceId] = useState(services[0]?.id || '');
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const s = services.find((x) => x.id === serviceId);
  const save = () => {
    setBusy(true);
    api.post(`/organization/clinics/${code}/charge`, { visitId: visit.id, serviceId, qty })
      .then((r) => onDone(`${r.data.service} × ${r.data.qty} (${money(r.data.amount)}) sent to the cashier`))
      .catch((e) => { setError(errorOf(e)); setBusy(false); });
  };
  return (
    <HmsModal title={`Charge a service · ${visit.patient}`} description="The charge goes to the cashier at the Billing price." onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose}>Cancel</HmsButton><HmsButton variant="primary" icon={Stethoscope} disabled={busy || !s} onClick={save}>Charge</HmsButton></>}>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      <HmsField label="Service" required>
        <select style={INPUT} value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
          {services.map((x) => <option key={x.id} value={x.id}>{x.name} · {money(x.price)}</option>)}
        </select>
      </HmsField>
      <HmsField label="Quantity"><input style={INPUT} type="number" min={1} max={20} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} /></HmsField>
      {s && <HmsRow label="Total" value={money(Number(s.price) * qty)} last />}
    </HmsModal>
  );
};

export default ClinicWorkspace;
