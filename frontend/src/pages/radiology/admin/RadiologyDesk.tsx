// Radiology front desk (radiology plan, phase 2): the day's worklist, the slot calendar per machine, walk-ins from
// outside prescriptions, booking / X-ray queue tokens, pay-first check-in, emergency exceptions and cancellations.
// The server checks every rule (double booking, payment, prescription on file, who may authorise) and its message is shown.
import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Check, ClipboardList, LogIn, Plus, ScanLine, ShieldAlert, Ticket, XCircle } from 'lucide-react';
import {
  PANEL, HmsBadge, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal, HmsNotice,
  HmsRow, HmsSection, HmsStatStrip, INPUT, TEXTAREA, resolveActiveKey,
} from '../../../components/hms';
import type { HmsListRow, HmsTone } from '../../../components/hms';
import { RecordFiles } from '../../../components/files/RecordFiles';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import api from '../../../services/api';
import { MODALITY_NAME, PAY_LABEL, SAFETY_LABEL, SAFETY_TONE, radiologyOrders, serverMessage } from '../../../services/radiologyService';
import type { PayState, RadOrder, RadSchedule, RadState } from '../../../services/radiologyService';
import { SafetyPanel } from './RadiologySafety';
import { DeliveryPanel } from './RadiologyDelivery';
const OPEN_STATES = ['ORDERED', 'SCHEDULED', 'QUEUED'];

const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };
const COL: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '14px' };
const GRID2: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' };
const DESK = ['RADIOLOGY_FRONT_DESK', 'DEPARTMENT_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'];
const EXCEPTION = ['RADIOLOGIST', 'DEPARTMENT_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'];
const PAY_TONE: Record<PayState, HmsTone> = { PAID: 'green', PENDING: 'amber', EXCEPTION: 'red', IPD: 'blue', CANCELLED: 'gray', NO_CHARGE: 'gray' };
const PRIORITY_TONE: Record<RadOrder['priority'], HmsTone> = { STAT: 'red', URGENT: 'amber', ROUTINE: 'gray' };
const ORDER_FILE_KINDS: [string, string][] = [['PRESCRIPTION', 'Outside prescription'], ['PRIOR_REPORT', 'Prior report / film'], ['DOCUMENT', 'Other document']];

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const time = (s: string) => new Date(s).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const inr = (v: string) => `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const has = (q: string, ...p: (string | null | undefined)[]) => !q || p.join(' ').toLowerCase().includes(q.toLowerCase());
const where = (o: RadOrder) => (o.booking ? `${o.booking.machine} · ${time(o.booking.startsAt)}` : o.queue ? `X-ray token ${o.queue.token}` : 'Not booked');

type Notify = (message: string, tone?: 'success' | 'error') => void;

/* ------------------------------------------------------------------ dialogs */

const useRun = (onDone: (o: RadOrder | null, m: string) => void, onClose: () => void) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<RadOrder | null>, msg: string, fallback: string) => {
    setBusy(true);
    setError('');
    try {
      const o = await fn();
      onDone(o, msg);
      onClose();
    } catch (e) {
      setError(serverMessage(e, fallback));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
};

interface FoundPatient { id: string; uhid: string; name: string; phone: string }

export const WalkInDialog: React.FC<{ state: RadState; onClose: () => void; onDone: (o: RadOrder | null, m: string) => void }> = ({ state, onClose, onDone }) => {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<FoundPatient[] | null>(null);
  const [patient, setPatient] = useState<FoundPatient | null>(null);
  const [f, setF] = useState({ studyId: '', priority: 'ROUTINE', referringDoctor: '', referringRegistrationNo: '', prescriptionDate: today(), indication: '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const { busy, error, run } = useRun(onDone, onClose);
  const studies = state.studies.filter((s) => s.active);
  const search = async () => {
    const rows = (await api.get<Record<string, string>[]>('/patients/', { params: { q: q.trim() } })).data;
    setFound(rows.map((r) => ({ id: r.id, uhid: r.uhid, name: `${r.first_name || r.firstName || ''} ${r.last_name || r.lastName || ''}`.trim(), phone: r.phone_number || r.phoneNumber || '' })));
  };
  return (
    <HmsModal title="Walk-in from an outside prescription" onClose={onClose} busy={busy} width={680}
      description="The patient must already be registered by Reception. After saving, upload the prescription on the order: check-in needs it."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="primary" icon={Plus} disabled={busy || !patient || !f.studyId || f.referringDoctor.trim().length < 3 || f.referringRegistrationNo.trim().length < 3}
          onClick={() => void run(() => radiologyOrders.walkIn({ ...f, patientId: patient?.id }), 'Order registered: upload the prescription next.', 'The order could not be registered.')}>
          {busy ? 'Saving…' : 'Register order'}</HmsButton></>}>
      <div style={COL}>
        {!patient ? (
          <HmsField label="Find the patient" htmlFor="wi-q" hint="UHID, name or phone">
            <div style={{ display: 'flex', gap: '8px' }}>
              <input id="wi-q" style={INPUT} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && q.trim()) void search(); }} />
              <HmsButton onClick={() => void search()} disabled={!q.trim()}>Search</HmsButton>
            </div>
          </HmsField>
        ) : (
          <HmsNotice tone="blue" action={<HmsButton size="sm" onClick={() => setPatient(null)}>Change</HmsButton>}>{patient.name} · {patient.uhid}{patient.phone ? ` · ${patient.phone}` : ''}</HmsNotice>
        )}
        {!patient && found && (found.length === 0 ? <HmsEmpty>No registered patient matches: send the patient to Reception first.</HmsEmpty>
          : <div style={{ ...PANEL, padding: '4px 14px', maxHeight: '180px', overflowY: 'auto' }}>
            {found.map((p, i) => <HmsRow key={p.id} label={p.name} hint={`${p.uhid}${p.phone ? ` · ${p.phone}` : ''}`} value={<HmsButton size="sm" onClick={() => setPatient(p)}>Choose</HmsButton>} last={i === found.length - 1} />)}
          </div>)}
        <div style={GRID2}>
          <HmsField label="Study" htmlFor="wi-study" required>
            <select id="wi-study" style={INPUT} value={f.studyId} onChange={set('studyId')}>
              <option value="">Choose…</option>{studies.map((s) => <option key={s.id} value={s.id}>{s.name} ({MODALITY_NAME[s.modality] || s.modality})</option>)}
            </select>
          </HmsField>
          <HmsField label="Priority" htmlFor="wi-pri" required>
            <select id="wi-pri" style={INPUT} value={f.priority} onChange={set('priority')}><option>ROUTINE</option><option>URGENT</option><option>STAT</option></select>
          </HmsField>
          <HmsField label="Referring doctor" htmlFor="wi-doc" required><input id="wi-doc" style={INPUT} value={f.referringDoctor} onChange={set('referringDoctor')} /></HmsField>
          <HmsField label="Doctor's registration no." htmlFor="wi-reg" required hint="e.g. state medical council number"><input id="wi-reg" style={INPUT} value={f.referringRegistrationNo} onChange={set('referringRegistrationNo')} /></HmsField>
          <HmsField label="Prescription date" htmlFor="wi-date" required><input id="wi-date" type="date" max={today()} style={INPUT} value={f.prescriptionDate} onChange={set('prescriptionDate')} /></HmsField>
        </div>
        <HmsField label="Clinical indication" htmlFor="wi-ind" hint="As written on the prescription"><textarea id="wi-ind" style={TEXTAREA} value={f.indication} onChange={set('indication')} /></HmsField>
        {studies.length === 0 && <HmsNotice tone="amber">The study catalogue is empty: the Radiology Admin adds studies first.</HmsNotice>}
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const SLOT_START = 8;
const SLOT_END = 20;

export const BookDialog: React.FC<{ order: RadOrder; state: RadState; onClose: () => void; onDone: (o: RadOrder | null, m: string) => void }> = ({ order, state, onClose, onDone }) => {
  const machines = state.machines.filter((m) => m.modality === order.study.modality && m.status === 'IN_SERVICE');
  const [machineId, setMachine] = useState(order.booking?.machineId || machines[0]?.id || '');
  const [date, setDate] = useState(order.booking ? order.booking.startsAt.slice(0, 10) : today());
  const [slot, setSlot] = useState('');
  const [note, setNote] = useState('');
  const [sched, setSched] = useState<RadSchedule | null>(null);
  const [now] = useState(() => Date.now());
  const { busy, error, run } = useRun(onDone, onClose);
  const moving = !!order.booking;
  useEffect(() => { radiologyOrders.schedule(date, order.study.modality).then(setSched).catch(() => setSched(null)); }, [date, order.study.modality]);
  const dur = order.study.durationMinutes;
  const busyOf = (sched?.machines.find((m) => m.id === machineId)?.bookings || []).filter((b) => b.orderId !== order.id);
  const slots: { at: string; taken: boolean; past: boolean }[] = [];
  for (let t = SLOT_START * 60; t + dur <= SLOT_END * 60; t += dur) {
    const at = `${date}T${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    const s = new Date(at).getTime();
    const e = s + dur * 60000;
    slots.push({ at, taken: busyOf.some((b) => new Date(b.startsAt).getTime() < e && new Date(b.endsAt).getTime() > s), past: s < now - 15 * 60000 });
  }
  return (
    <HmsModal title={`${moving ? 'Move' : 'Book'} ${order.study.name}`} onClose={onClose} busy={busy} width={720}
      description={`${order.patient.name} · ${order.patient.uhid} · ${dur} minutes. Taken slots are greyed; the server refuses any clash for the machine or the patient.`}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="primary" icon={CalendarClock} disabled={busy || !machineId || !slot || (moving && note.trim().length < 5)}
          onClick={() => void run(() => radiologyOrders.act(order.id, 'book', { machineId, startsAt: slot, note }), `Booked ${time(slot)} on ${machines.find((m) => m.id === machineId)?.code}.`, 'The slot could not be booked.')}>
          {busy ? 'Saving…' : moving ? 'Move slot' : 'Book slot'}</HmsButton></>}>
      <div style={COL}>
        {machines.length === 0 && <HmsNotice tone="red">No {MODALITY_NAME[order.study.modality]} machine is in service.</HmsNotice>}
        <div style={GRID2}>
          <HmsField label="Machine" htmlFor="bk-m" required>
            <select id="bk-m" style={INPUT} value={machineId} onChange={(e) => { setMachine(e.target.value); setSlot(''); }}>
              {machines.map((m) => <option key={m.id} value={m.id}>{m.code} · {m.name}{m.room ? ` · room ${m.room.number}` : ''}</option>)}
            </select>
          </HmsField>
          <HmsField label="Date" htmlFor="bk-d" required><input id="bk-d" type="date" min={today()} style={INPUT} value={date} onChange={(e) => { setDate(e.target.value); setSlot(''); }} /></HmsField>
        </div>
        <div role="group" aria-label="Slots" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {slots.map((s) => {
            const on = slot === s.at;
            const off = s.taken || s.past;
            return <button key={s.at} type="button" disabled={off} aria-pressed={on} onClick={() => setSlot(s.at)} title={s.taken ? 'Booked' : s.past ? 'Past' : 'Free'}
              style={{ height: '32px', minWidth: '64px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: off ? 'not-allowed' : 'pointer',
                border: `1px solid ${on ? '#2563eb' : '#e5e7eb'}`, background: on ? '#eff6ff' : off ? '#f3f4f6' : '#ffffff', color: off ? '#9ca3af' : on ? '#1d4ed8' : '#374151',
                textDecoration: s.taken ? 'line-through' : 'none' }}>{s.at.slice(11)}</button>;
          })}
        </div>
        {moving && <HmsField label="Why it moves" htmlFor="bk-n" required hint="At least 5 characters; the old slot stays in the history"><input id="bk-n" style={INPUT} value={note} onChange={(e) => setNote(e.target.value)} /></HmsField>}
        {order.study.preparation && <HmsNotice tone="blue">Tell the patient: {order.study.preparation}</HmsNotice>}
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

export const ReasonDialog: React.FC<{ order: RadOrder; kind: 'exception' | 'cancel'; onClose: () => void; onDone: (o: RadOrder | null, m: string) => void }> = ({ order, kind, onClose, onDone }) => {
  const [reason, setReason] = useState('');
  const { busy, error, run } = useRun(onDone, onClose);
  const paid = order.payment.state === 'PAID';
  const ex = kind === 'exception';
  return (
    <HmsModal title={ex ? 'Emergency exception' : `Cancel ${order.accession}`} onClose={onClose} busy={busy}
      description={ex ? 'Lets this patient be scanned before paying. The charge stays with Billing to collect; your name and reason are recorded.'
        : paid ? `Paid ${inr(order.payment.amount)}: a refund request goes to Billing, which approves it under its rules.` : 'The unpaid charge is released from Billing.'}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Back</HmsButton>
        <HmsButton variant={ex ? 'primary' : 'danger'} icon={ex ? ShieldAlert : XCircle} disabled={busy || reason.trim().length < 5}
          onClick={() => void run(() => radiologyOrders.act(order.id, kind, { reason: reason.trim() }), ex ? 'Emergency exception recorded.' : `${order.accession} cancelled.`, 'It could not be recorded.')}>
          {busy ? 'Saving…' : ex ? 'Authorise' : 'Cancel order'}</HmsButton></>}>
      <div style={COL}>
        <HmsField label={ex ? 'Clinical reason' : 'Reason'} htmlFor="rs-r" required hint="At least 5 characters"><textarea id="rs-r" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} /></HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

/* ------------------------------------------------------------------ worklist */

type DeskDialog = { kind: 'walkin' } | { kind: 'book'; order: RadOrder } | { kind: 'exception' | 'cancel'; order: RadOrder } | null;

export const WorklistView: React.FC<{ state: RadState; notify?: Notify; initialFilter?: string }> = ({ state, notify, initialFilter }) => {
  const [date, setDate] = useState(today());
  const [rows, setRows] = useState<RadOrder[] | null>(null);
  const [search, setSearch] = useState('');
  // new look: a stage chip opens a pill; Walk-in in the header opens the walk-in form
  const [pill, setPill] = useState(initialFilter && initialFilter !== 'walkin' ? initialFilter : 'open');
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<RadOrder | null>(null);
  const [dialog, setDialog] = useState<DeskDialog>(initialFilter === 'walkin' && DESK.includes(state.myRole) ? { kind: 'walkin' } : null);
  const desk = DESK.includes(state.myRole);
  const v2 = useUiPrefs().theme === 'v2';   // new look: Walk-in sits in the page header
  const canException = EXCEPTION.includes(state.myRole);

  const load = useCallback(() => radiologyOrders.worklist(date).then((w) => setRows(w.orders)).catch(() => setRows([])), [date]);
  useEffect(() => { void load(); }, [load]);
  const all = rows || [];
  const sets: Record<string, RadOrder[]> = {
    open: all.filter((o) => OPEN_STATES.includes(o.status)),
    handover: all.filter((o) => o.status === 'REPORTED' && !(o.deliveries || []).length),
    topay: all.filter((o) => o.payment.state === 'PENDING' && o.status !== 'CANCELLED'),
    arrived: all.filter((o) => o.status === 'ARRIVED'),
    cancelled: all.filter((o) => o.status === 'CANCELLED'),
    all,
  };
  const shown = (sets[pill] || all).filter((o) => has(search, o.accession, o.patient.name, o.patient.uhid, o.study.name));
  const list: HmsListRow[] = shown.map((o) => ({
    key: o.id, title: `${o.patient.name} · ${o.study.name}`,
    badge: <HmsBadge tone={o.status === 'ARRIVED' ? 'green' : o.status === 'CANCELLED' ? 'gray' : PRIORITY_TONE[o.priority]}>{o.status === 'ORDERED' || o.status === 'SCHEDULED' || o.status === 'QUEUED' ? (o.priority === 'ROUTINE' ? o.statusLabel.toUpperCase() : o.priority) : o.statusLabel.toUpperCase()}</HmsBadge>,
    sub: `${o.accession} · ${o.patient.uhid} · ${o.source === 'OPD' ? o.requestingClinician || 'OPD' : 'Outside prescription'}`,
    metaLeft: where(o), metaRight: <span style={{ display: 'inline-flex', gap: '4px' }}>{o.safetyStatus && o.safetyStatus !== 'NOT_REQUIRED' && <HmsBadge tone={SAFETY_TONE[o.safetyStatus]}>{SAFETY_LABEL[o.safetyStatus]}</HmsBadge>}<HmsBadge tone={PAY_TONE[o.payment.state]}>{PAY_LABEL[o.payment.state]}</HmsBadge></span>,
  }));
  const activeKey = resolveActiveKey(list, selected);
  useEffect(() => {
    if (!activeKey) return;
    radiologyOrders.detail(activeKey).then(setDetail).catch(() => setDetail(null));
  }, [activeKey, rows]);
  const done = (_o: RadOrder | null, m: string) => { notify?.(m); void load(); };
  const o = detail && detail.id === activeKey ? detail : null;
  const open = !!o && OPEN_STATES.includes(o.status);
  const isXr = o?.study.modality === 'XR';
  const queueIt = async (x: RadOrder) => {
    try {
      const r = await radiologyOrders.act(x.id, 'queue', { date });
      notify?.(`Token ${r.queue?.token} issued.`);
      void load();
    } catch (e) { notify?.(serverMessage(e, 'The token could not be issued.'), 'error'); }
  };
  const checkIn = async (x: RadOrder) => {
    try {
      await radiologyOrders.act(x.id, 'check-in');
      notify?.(`${x.patient.name} checked in: on the technologist's list.`);
      void load();
    } catch (e) { notify?.(serverMessage(e, 'The patient could not be checked in.'), 'error'); }
  };

  return (
    <>
      <HmsMasterDetail listId="rad-worklist" title="Front desk worklist" total={all.length} rows={list} search={search} onSearch={setSearch}
        description="Today's orders, booked slots and X-ray tokens. Check-in needs Billing's clearance or an authorised emergency exception."
        searchPlaceholder="Search accession, patient, UHID or study"
        layout="table" tableHeaders={{ title: 'Patient · study', metaLeft: 'Slot', metaRight: 'Safety · payment', badge: 'Status' }}
        pills={[{ key: 'open', label: 'To handle', count: sets.open.length, tone: sets.open.some((x) => x.priority === 'STAT') ? 'red' : undefined },
          { key: 'topay', label: 'To pay', count: sets.topay.length, tone: sets.topay.length ? 'amber' : undefined },
          { key: 'arrived', label: 'Checked in', count: sets.arrived.length }, { key: 'handover', label: 'To hand over', count: sets.handover.length, tone: sets.handover.length ? 'amber' : undefined }, { key: 'cancelled', label: 'Cancelled', count: sets.cancelled.length },
          { key: 'all', label: 'All', count: all.length }]}
        activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
        headerAction={<div style={{ display: 'flex', gap: '8px' }}>
          <input aria-label="Day" type="date" style={{ ...INPUT, height: '32px', width: 'auto' }} value={date} onChange={(e) => { setDate(e.target.value); setSelected(null); }} />
          {desk && !v2 && <HmsButton variant="primary" icon={Plus} onClick={() => setDialog({ kind: 'walkin' })}>Walk-in</HmsButton>}</div>}
        primaryLabel="open" detailLabel="Order detail" emptyText={rows === null ? 'Loading…' : 'Nothing on the list for this day.'}
        renderDetail={() => {
          if (!o) return <HmsEmpty>{activeKey ? 'Loading…' : 'Select an order to see its details.'}</HmsEmpty>;
          return (
            <>
              <HmsDetailHeader icon={ScanLine} title={`${o.patient.name} · ${o.study.name}`} badge={<HmsBadge tone={PRIORITY_TONE[o.priority]}>{o.priority}</HmsBadge>}
                subtitle={`${o.accession} · ${o.patient.uhid}${o.patient.age !== null ? ` · ${o.patient.age} y` : ''} · ${o.patient.gender}`} />
              <HmsStatStrip items={[
                { label: 'Status', value: o.statusLabel, tone: o.status === 'ARRIVED' ? 'green' : 'default' },
                { label: 'Slot', value: where(o) },
                { label: 'Payment', value: PAY_LABEL[o.payment.state], note: o.payment.amount !== '0' ? inr(o.payment.amount) : undefined, tone: o.payment.state === 'PENDING' ? 'amber' : o.payment.state === 'EXCEPTION' ? 'red' : 'default' },
                { label: 'Ordered', value: when(o.orderedAt), note: o.orderedBy },
              ]} />
              <HmsDetailBody>
                {o.study.preparation && open && <HmsNotice tone="blue">Preparation: {o.study.preparation}</HmsNotice>}
                {o.exception && <HmsNotice tone="red">Emergency exception by {o.exception.by}: {o.exception.reason}</HmsNotice>}
                {o.cancelled && <HmsNotice tone="amber">Cancelled by {o.cancelled.by}: {o.cancelled.reason}{o.cancelled.refund ? ` · refund ${o.cancelled.refund} with Billing` : ''}</HmsNotice>}
                {o.status !== 'CANCELLED' && <SafetyPanel key={`safety-${o.id}`} order={o} myRole={state.myRole} notify={notify} onChange={() => void load()} />}
                <DeliveryPanel key={`dl-${o.id}`} order={o} myRole={state.myRole} notify={notify} onChange={() => void load()} />
                <HmsSection title="Request">
                  <HmsRow label={o.source === 'OPD' ? 'Requesting clinician' : 'Referring doctor'} value={o.requestingClinician || '—'}
                    hint={o.source === 'WALK_IN' ? `Reg. ${o.referringRegistrationNo} · prescription of ${o.prescriptionDate}` : 'OPD consultation'} />
                  <HmsRow label="Indication" hint={o.indication || 'Not given'} last />
                </HmsSection>
                <RecordFiles key={o.id} ownerType="radiology.order" ownerId={o.id} kinds={ORDER_FILE_KINDS} canUpload={desk} maxMb={state.settings.uploadMaxMb} notify={notify} />
                {o.history && o.history.length > 0 && (
                  <HmsSection title="History" defaultOpen={false}>
                    {o.history.map((h, i, arr) => <HmsRow key={`${h.action}-${h.at}`} label={h.action.replace(/_/g, ' ').toLowerCase()} hint={`${h.by || 'System'} · ${when(h.at)}`} last={i === arr.length - 1} />)}
                  </HmsSection>
                )}
              </HmsDetailBody>
              {open && (desk || canException) && (
                <HmsDetailFooter>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', width: '100%' }}>
                    {desk && !isXr && <HmsButton icon={CalendarClock} onClick={() => setDialog({ kind: 'book', order: o })}>{o.booking ? 'Move slot' : 'Book slot'}</HmsButton>}
                    {desk && isXr && !o.queue && <HmsButton icon={Ticket} onClick={() => void queueIt(o)}>Queue token</HmsButton>}
                    {desk && <HmsButton variant="primary" icon={LogIn} onClick={() => void checkIn(o)}>Check in</HmsButton>}
                    {canException && !o.exception && o.payment.state === 'PENDING' && o.priority !== 'ROUTINE' && <HmsButton icon={ShieldAlert} onClick={() => setDialog({ kind: 'exception', order: o })}>Emergency exception</HmsButton>}
                    {desk && <HmsButton variant="danger" icon={XCircle} onClick={() => setDialog({ kind: 'cancel', order: o })}>Cancel</HmsButton>}
                  </div>
                </HmsDetailFooter>
              )}
            </>
          );
        }} />
      {dialog?.kind === 'walkin' && <WalkInDialog state={state} onClose={() => setDialog(null)} onDone={(x, m) => { done(x, m); if (x) setSelected(x.id); }} />}
      {dialog?.kind === 'book' && <BookDialog order={dialog.order} state={state} onClose={() => setDialog(null)} onDone={done} />}
      {(dialog?.kind === 'exception' || dialog?.kind === 'cancel') && <ReasonDialog order={dialog.order} kind={dialog.kind} onClose={() => setDialog(null)} onDone={done} />}
    </>
  );
};

/* ------------------------------------------------------------------ schedule */

export const ScheduleView: React.FC<{ state: RadState }> = () => {
  const [date, setDate] = useState(today());
  const [sched, setSched] = useState<RadSchedule | null>(null);
  useEffect(() => { radiologyOrders.schedule(date).then(setSched).catch(() => setSched({ date, machines: [] })); }, [date]);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <ClipboardList size={18} aria-hidden /><strong>Slot calendar</strong>
        <input aria-label="Day" type="date" style={{ ...INPUT, height: '32px', width: 'auto' }} value={date} onChange={(e) => setDate(e.target.value)} />
        <span style={{ color: '#6b7280', fontSize: '13px' }}>CT, MRI and ultrasound book slots; X-ray works from the queue on the worklist.</span>
      </div>
      {sched === null ? <HmsEmpty>Loading…</HmsEmpty> : sched.machines.length === 0 ? <HmsEmpty>No CT, MRI or ultrasound machine is registered.</HmsEmpty> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '16px' }}>
          {sched.machines.map((m) => (
            <div key={m.id} style={{ ...PANEL, padding: '16px 18px' }}>
              <HmsSection title={`${m.code} · ${MODALITY_NAME[m.modality] || m.modality}`} right={<HmsBadge tone={m.status === 'IN_SERVICE' ? 'green' : 'amber'}>{m.status === 'IN_SERVICE' ? `${m.bookings.length} BOOKED` : 'DOWN'}</HmsBadge>}>
                {m.bookings.length === 0 ? <HmsEmpty>Free all day.</HmsEmpty>
                  : m.bookings.map((b, i, arr) => <HmsRow key={b.orderId} label={`${time(b.startsAt)}–${time(b.endsAt)}`} hint={`${b.patient} · ${b.study}`} value={b.accession} last={i === arr.length - 1} />)}
              </HmsSection>
            </div>
          ))}
        </div>
      )}
      <HmsNotice tone="blue"><Check size={14} aria-hidden /> Bookings are made from an order on the worklist, so every slot belongs to a registered, charged study.</HmsNotice>
    </div>
  );
};
