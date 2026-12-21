// Hospital Admin · Departments (hospital-admin plan phase 3, HMS bible 19.6). Server records, replacing the browser-only
// screen: each department's admin, staff, who is on duty today and requests waiting. The Hospital Admin adds or edits a
// department, names or removes its Department Admin, and deactivates one (never a working department or one with staff
// posted to it). Every change is audited on the server.
import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Pencil, Plus, Power, Trash2, UserMinus, UserPlus, X } from 'lucide-react';
import {
  HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal, HmsNotice,
  HmsRow, HmsSection, HmsStatStrip, HmsToggle, INPUT, TEXTAREA, resolveActiveKey,
} from '../../../components/hms';
import type { HmsListRow } from '../../../components/hms';
import { departmentsService, serverError } from '../../../services/hospitalAdminService';
import type { DeptInput, DeptListing, DeptRecord } from '../../../services/hospitalAdminService';
import { T } from '../../../styles/tokens';
import { useHaTag } from '../useHaTag';

type Notify = (message: string, tone?: 'success' | 'error') => void;
const SHIFT: Record<string, string> = { M: 'Morning', E: 'Evening', N: 'Night', G: 'General' };
const TYPE_LABEL = (t: string) => t.charAt(0) + t.slice(1).toLowerCase();
const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px', marginTop: '10px' };

const useSave = (onDone: (m: string) => void, onClose: () => void) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      onDone(msg);
      onClose();
    } catch (e) {
      setError(serverError(e, 'Not saved.'));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
};

const DeptForm: React.FC<{ dept?: DeptRecord; types: string[]; onClose: () => void; onDone: (m: string) => void }> = ({ dept, types, onClose, onDone }) => {
  const [f, setF] = useState<DeptInput>({ code: '', name: dept?.name || '', type: dept?.type || 'CLINICAL' });
  const [headId, setHeadId] = useState(dept?.headId || '');
  const [followUpDays, setFollowUpDays] = useState(String(dept?.followUpDays ?? 15));
  const { busy, error, run } = useSave(onDone, onClose);
  const set = (k: keyof DeptInput, v: string | number) => setF({ ...f, [k]: v });
  const ok = (f.name || '').trim().length >= 3 && (dept || (f.code || '').trim());
  const submit = () => run(() => (dept ? departmentsService.update(dept.id, { name: f.name, type: f.type, followUpDays: Number(followUpDays), ...(headId !== (dept.headId || '') ? { head_id: headId } : {}) }) : departmentsService.create(f)),
    dept ? `${f.name} updated.` : `${f.name} added.`);
  const oldHead = dept && dept.head && !dept.headLinked ? dept.head : '';
  return (
    <HmsModal title={dept ? `Edit · ${dept.name}` : 'Add a department'} width={640} onClose={onClose} busy={busy}
      description={dept ? 'The code stays fixed; every other detail can change.' : 'A new department starts with no staff. Name its Department Admin next; they ask for new joiners.'}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={dept ? Pencil : Plus} onClick={() => void submit()} disabled={busy || !ok}>{busy ? 'Saving…' : dept ? 'Save' : 'Add department'}</HmsButton></>}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
        {!dept && (
          <HmsField label="Code" htmlFor="dp-code" required hint="e.g. RADIOLOGY; cannot change later">
            <input id="dp-code" style={INPUT} value={f.code} onChange={(e) => set('code', e.target.value.toUpperCase())} />
          </HmsField>
        )}
        <HmsField label="Name" htmlFor="dp-name" required><input id="dp-name" style={INPUT} value={f.name} onChange={(e) => set('name', e.target.value)} /></HmsField>
        <HmsField label="Type" htmlFor="dp-type">
          <select id="dp-type" style={INPUT} value={f.type} onChange={(e) => set('type', e.target.value)}>
            {types.map((t) => <option key={t} value={t}>{TYPE_LABEL(t)}</option>)}
          </select>
        </HmsField>
        {dept && (
          <HmsField label="Head of department" htmlFor="dp-head"
            hint={oldHead ? `Now "${oldHead}", typed earlier and not linked to a login. Pick the person.` : dept.people.length ? 'Picked from the staff of this department' : 'Post staff to this department first (Staff & logins)'}>
            <select id="dp-head" style={INPUT} value={headId} onChange={(e) => setHeadId(e.target.value)} disabled={!dept.people.length}>
              <option value="">— not set —</option>
              {dept.people.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.role}</option>)}
            </select>
          </HmsField>
        )}
        {dept && (
          <HmsField label="Follow-up window (days)" htmlFor="dp-fu" hint="A follow-up token needs an earlier visit here within this many days">
            <input id="dp-fu" type="number" min={1} max={365} style={INPUT} value={followUpDays} onChange={(e) => setFollowUpDays(e.target.value)} />
          </HmsField>
        )}
      </div>
      {dept && (
        <div style={{ marginTop: '12px' }}>
          <HmsNotice tone="blue">Rooms: {dept.linkedRooms.length ? dept.linkedRooms.join(', ') : 'none yet'}. Rooms are linked under Campus &amp; beds (a room's Department).</HmsNotice>
        </div>
      )}
      {error && <div role="alert" style={ERR}>{error}</div>}
    </HmsModal>
  );
};

// The template roles (server: organization/clinics.py). The Department Admin and the Doctor are always on (the OPD workflow
// needs them); the Surgeon follows the surgical switch; the others can be switched off, never while someone holds the role.
const TEMPLATE_ROLES: { role: string; label: string; locked?: boolean; hint?: string }[] = [
  { role: 'DEPARTMENT_ADMIN', label: 'Department Admin', locked: true }, { role: 'DOCTOR', label: 'Doctor', locked: true },
  { role: 'NURSE', label: 'Nurse' }, { role: 'DOCTOR_ASSISTANT', label: 'Doctor Assistant' }, { role: 'RECEPTIONIST', label: 'Front Desk' },
  { role: 'SURGEON', label: 'Surgeon', hint: 'Doctors can operate and request OT time' },
];
type Roles = { off: string[]; surgical: boolean; labels: Record<string, string> };
const roleOn = (v: Roles, role: string) => (role === 'SURGEON' ? v.surgical : !v.off.includes(role));
const rolesPayload = (v: Roles) => ({
  surgical: v.surgical, rolesOff: v.off,
  roleLabels: Object.fromEntries(Object.entries(v.labels).filter(([r, x]) => x.trim() && roleOn(v, r))),
});

const RolesPicker: React.FC<{ value: Roles; onChange: (v: Roles) => void; counts?: Record<string, number> }> = ({ value, onChange, counts }) => {
  const toggle = (role: string, on: boolean) => onChange(role === 'SURGEON' ? { ...value, surgical: on }
    : { ...value, off: on ? value.off.filter((r) => r !== role) : [...value.off, role] });
  return (
    <>
      {TEMPLATE_ROLES.map((r, i) => {
        const held = counts?.[r.role] || 0;
        return (
          <HmsRow key={r.role} last={i === TEMPLATE_ROLES.length - 1} label={value.labels[r.role]?.trim() || r.label}
            hint={r.locked ? 'Always part of the department' : [r.hint, held ? `${held} posted now` : ''].filter(Boolean).join(' · ') || undefined}
            value={<HmsToggle checked={r.locked || roleOn(value, r.role)} disabled={r.locked} onChange={(on) => toggle(r.role, on)} label={`${r.label} role`} />} />
        );
      })}
      <details style={{ marginTop: '10px' }}>
        <summary style={{ cursor: 'pointer', fontSize: '13px', color: '#475569' }}>Rename roles (optional)</summary>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '10px' }}>
          {TEMPLATE_ROLES.filter((r) => r.locked || roleOn(value, r.role)).map((r) => (
            <HmsField key={r.role} label={r.label} htmlFor={`role-${r.role}`} hint="A job title, not a person. Blank keeps the template name">
              <input id={`role-${r.role}`} style={INPUT} value={value.labels[r.role] || ''} placeholder={r.label}
                onChange={(e) => onChange({ ...value, labels: { ...value.labels, [r.role]: e.target.value } })} />
            </HmsField>
          ))}
        </div>
      </details>
    </>
  );
};

/** New department from the OPD-style template: same workflow as OPD, its own name, roles and services. No people here:
 *  its staff are created (and posted) next in Staff & logins, and the head is picked from them. */
const TemplateDeptForm: React.FC<{ onClose: () => void; onDone: (m: string) => void; onAddStaff?: (code: string) => void; onOpenCampus?: () => void }> = ({ onClose, onDone, onAddStaff, onOpenCampus }) => {
  const [f, setF] = useState({ code: '', name: '', consultationFee: '', followUpFee: '', triageFee: '', followUpDays: '' });   // typed (gap §30.11 HA5)
  const [roles, setRoles] = useState<Roles>({ off: [], surgical: false, labels: {} });
  const [services, setServices] = useState<{ name: string; price: string }[]>([]);
  const [created, setCreated] = useState<{ code: string; name: string } | null>(null);
  const { busy, error, run } = useSave(onDone, () => setCreated({ code: f.code.trim().toUpperCase(), name: f.name.trim() }));
  const set = (k: keyof typeof f, v: string | number) => setF({ ...f, [k]: v });
  const setService = (i: number, k: 'name' | 'price', v: string) => setServices(services.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const ok = f.name.trim().length >= 3 && f.code.trim() && Number(f.followUpDays) >= 1 && services.every((x) => !x.name.trim() || Number(x.price) > 0);
  const submit = () => run(() => departmentsService.create({
    code: f.code, name: f.name, consultationFee: f.consultationFee, followUpFee: f.followUpFee, triageFee: f.triageFee,
    followUpDays: Number(f.followUpDays), ...rolesPayload(roles),
    services: services.filter((x) => x.name.trim() && Number(x.price) > 0),
  }), `${f.name} created. Its prices are waiting for Billing.`);
  if (created) {
    return (
      <HmsModal title={`${created.name} created`} width={560} onClose={onClose}
        description="Next, its people: create their logins in Staff & logins with this department chosen. HR completes each person's record, and you pick the head of department from them."
        footer={<><HmsButton onClick={onClose}>Close</HmsButton>
          {onOpenCampus && <HmsButton icon={Building2} onClick={onOpenCampus}>Give it rooms →</HmsButton>}
          {onAddStaff && <HmsButton variant="primary" icon={UserPlus} onClick={() => onAddStaff(created.code)}>Add staff to {created.name} →</HmsButton>}</>}>
        <HmsNotice tone="amber">{created.name} has no rooms yet. You choose them: in Campus &amp; beds, pick the building and floor, then add a room
          (or click the pencil on an existing one) and set its Department to {created.name}.</HmsNotice>
      </HmsModal>
    );
  }
  return (
    <HmsModal title="Add a department" width={720} onClose={onClose} busy={busy}
      description="A new department follows the OPD workflow: front-desk token, nurse vitals, doctor consultation, orders, cashier and pharmacy. Built-in departments (Lab, Pharmacy, IPD, OT, Emergency and the others) cannot be created here."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={Plus} onClick={() => void submit()} disabled={busy || !ok}>{busy ? 'Saving…' : 'Create department'}</HmsButton></>}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
        <HmsField label="Code" htmlFor="td-code" required hint="e.g. ENT; cannot change later"><input id="td-code" style={INPUT} value={f.code} onChange={(e) => set('code', e.target.value.toUpperCase())} /></HmsField>
        <HmsField label="Name" htmlFor="td-name" required><input id="td-name" style={INPUT} value={f.name} placeholder="e.g. ENT Clinic" onChange={(e) => set('name', e.target.value)} /></HmsField>
      </div>
      <HmsSection title="Roles in this department" padded><RolesPicker value={roles} onChange={setRoles} /></HmsSection>
      <HmsSection title="Prices (Billing approves before they can be charged)" padded>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <HmsField label="Consultation fee (₹)" htmlFor="td-fee" hint="A new consultation with this department's doctors">
            <input id="td-fee" type="number" min={1} style={INPUT} value={f.consultationFee} onChange={(e) => set('consultationFee', e.target.value)} />
          </HmsField>
          <HmsField label="Follow-up fee (₹)" htmlFor="td-fu-fee" hint="Blank: a follow-up costs the consultation fee">
            <input id="td-fu-fee" type="number" min={1} style={INPUT} value={f.followUpFee} onChange={(e) => set('followUpFee', e.target.value)} />
          </HmsField>
          <HmsField label="Triage & vitals fee (₹)" htmlFor="td-tr-fee" hint="Optional. Blank: no triage charge">
            <input id="td-tr-fee" type="number" min={1} style={INPUT} value={f.triageFee} onChange={(e) => set('triageFee', e.target.value)} />
          </HmsField>
          <HmsField label="Follow-up window (days)" required htmlFor="td-fu-days" hint="A follow-up needs an earlier visit here within this many days">
            <input id="td-fu-days" type="number" min={1} max={365} style={INPUT} value={f.followUpDays} onChange={(e) => set('followUpDays', e.target.value)} />
          </HmsField>
        </div>
        <div style={{ fontSize: '12px', color: '#64748b', marginTop: '6px' }}>Registration is hospital-wide: charged once, on a patient's first-ever visit, from the OPD fee list.</div>
        {services.map((x, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr auto', gap: '8px', marginTop: '8px', alignItems: 'end' }}>
            <HmsField label="Service" htmlFor={`td-s-${i}`}><input id={`td-s-${i}`} style={INPUT} value={x.name} placeholder="e.g. Audiometry" onChange={(e) => setService(i, 'name', e.target.value)} /></HmsField>
            <HmsField label="Price (₹)" htmlFor={`td-p-${i}`}><input id={`td-p-${i}`} type="number" min={1} style={INPUT} value={x.price} onChange={(e) => setService(i, 'price', e.target.value)} /></HmsField>
            <HmsButton size="sm" variant="ghost" icon={Trash2} aria-label="Remove service" onClick={() => setServices(services.filter((_, j) => j !== i))} />
          </div>
        ))}
        <div style={{ marginTop: '8px' }}><HmsButton size="sm" icon={Plus} onClick={() => setServices([...services, { name: '', price: '' }])}>Add a service</HmsButton></div>
      </HmsSection>
      {error && <div role="alert" style={ERR}>{error}</div>}
    </HmsModal>
  );
};

/** Template department: the Hospital Admin switches roles on or off (never one someone holds) or renames them later. */
const ClinicEditForm: React.FC<{ dept: DeptRecord; onClose: () => void; onDone: (m: string) => void }> = ({ dept, onClose, onDone }) => {
  const clinic = dept.clinic!;
  const defaults: Record<string, string> = Object.fromEntries(TEMPLATE_ROLES.map((r) => [r.role, r.label]));
  const [roles, setRoles] = useState<Roles>({
    off: clinic.rolesOff, surgical: clinic.surgical,
    labels: Object.fromEntries(Object.entries(clinic.labels).filter(([r, l]) => l !== defaults[r])),
  });
  const counts = Object.fromEntries(clinic.roles.map((r) => [r.role, r.count]));
  const [fee, setFee] = useState<Record<string, string>>({});
  const { busy, error, run } = useSave(onDone, onClose);
  const save = () => run(() => departmentsService.updateClinic(dept.code, {
    ...rolesPayload(roles), consultationFee: fee.CONSULT || undefined, followUpFee: fee.FOLLOWUP || undefined, triageFee: fee.TRIAGE || undefined,
  }), `${dept.name} updated.`);
  const FEE_LABEL: Record<string, string> = { CONSULT: 'Consultation fee (₹)', FOLLOWUP: 'Follow-up fee (₹)', TRIAGE: 'Triage & vitals fee (₹)' };
  const state = (k: string) => {
    const f = clinic.fees?.[k as 'CONSULT'];
    if (!f) return k === 'FOLLOWUP' ? 'Not set: a follow-up costs the consultation fee' : k === 'TRIAGE' ? 'Not set: no triage charge' : 'Not set';
    return f.status === 'APPROVED' ? `₹${f.price} approved by Billing (Billing changes it in the tariff)` : f.status === 'PENDING' ? `₹${f.price} waiting for Billing` : `₹${f.price} rejected by Billing: send a new price`;
  };
  return (
    <HmsModal title={`Roles & prices · ${dept.name}`} width={640} onClose={onClose} busy={busy}
      description="Switch roles on or off, or rename them. A role cannot be switched off while someone holds it: end their posting first (their login and history stay). Every change is audited."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={Pencil} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</HmsButton></>}>
      <RolesPicker value={roles} onChange={setRoles} counts={counts} />
      <HmsSection title="Prices (Billing approves before they are charged)" padded>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          {['CONSULT', 'FOLLOWUP', 'TRIAGE'].map((k) => (
            <HmsField key={k} label={FEE_LABEL[k]} htmlFor={`ce-fee-${k}`} hint={state(k)}>
              <input id={`ce-fee-${k}`} type="number" min={1} style={INPUT} value={fee[k] || ''} disabled={clinic.fees?.[k as 'CONSULT']?.status === 'APPROVED'}
                placeholder={clinic.fees?.[k as 'CONSULT']?.price || ''} onChange={(e) => setFee({ ...fee, [k]: e.target.value })} />
            </HmsField>
          ))}
        </div>
        <div style={{ fontSize: '12px', color: '#64748b', marginTop: '6px' }}>The follow-up window (days) is under Edit.</div>
      </HmsSection>
      {error && <div role="alert" style={ERR}>{error}</div>}
    </HmsModal>
  );
};

const AdminDialog: React.FC<{ dept: DeptRecord; data: DeptListing; onClose: () => void; onDone: (m: string) => void }> = ({ dept, data, onClose, onDone }) => {
  const taken = new Set(dept.admins.map((a) => a.id));
  const options = data.adminCandidates.filter((c) => !taken.has(c.id));
  const [userId, setUserId] = useState(options[0]?.id || '');
  const [reason, setReason] = useState('');
  const { busy, error, run } = useSave(onDone, onClose);
  const who = options.find((c) => c.id === userId);
  return (
    <HmsModal title={`Name the admin · ${dept.name}`} onClose={onClose} busy={busy}
      description="Gives a Department Admin login admin rights in this department only. To make someone new a Department Admin, change their role in Staff & logins first."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={UserPlus} onClick={() => void run(() => departmentsService.setAdmin(dept.id, userId, reason.trim()), `${who?.name} is now admin of ${dept.name}.`)} disabled={busy || !userId}>{busy ? 'Saving…' : 'Name admin'}</HmsButton></>}>
      {options.length ? (
        <>
          <HmsField label="Department Admin" htmlFor="da-user" required>
            <select id="da-user" style={INPUT} value={userId} onChange={(e) => setUserId(e.target.value)}>
              {options.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.email}{c.departments.length ? ` (admin of ${c.departments.join(', ')})` : ''}</option>)}
            </select>
          </HmsField>
          <div style={{ marginTop: '12px' }}>
            <HmsField label="Note" htmlFor="da-reason" hint="Optional, e.g. appointment letter"><input id="da-reason" style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} /></HmsField>
          </div>
        </>
      ) : <HmsNotice tone="amber">No other Department Admin login exists. Create one in Staff & logins (role: Department Admin), then name them here.</HmsNotice>}
      {error && <div role="alert" style={ERR}>{error}</div>}
    </HmsModal>
  );
};

const ReasonDialog: React.FC<{ title: string; description: string; label: string; danger?: boolean; onSubmit: (reason: string) => Promise<unknown>; success: string; onClose: () => void; onDone: (m: string) => void }> = ({ title, description, label, danger, onSubmit, success, onClose, onDone }) => {
  const [reason, setReason] = useState('');
  const { busy, error, run } = useSave(onDone, onClose);
  return (
    <HmsModal title={title} description={description} onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Back</HmsButton><HmsButton variant={danger ? 'danger' : 'primary'} onClick={() => void run(() => onSubmit(reason.trim()), success)} disabled={busy || reason.trim().length < 5}>{busy ? 'Saving…' : label}</HmsButton></>}>
      <HmsField label="Reason" htmlFor="rs-reason" required hint="At least 5 characters; kept in the audit trail">
        <textarea id="rs-reason" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} />
      </HmsField>
      {error && <div role="alert" style={ERR}>{error}</div>}
    </HmsModal>
  );
};

type Dialog = { kind: 'add' } | { kind: 'edit'; d: DeptRecord } | { kind: 'roles'; d: DeptRecord } | { kind: 'admin'; d: DeptRecord } | { kind: 'end'; d: DeptRecord; userId: string; name: string } | { kind: 'active'; d: DeptRecord } | null;

/** `onChanged`: a department was added or changed, so the workspace reloads the lists other screens use (e.g. Assign department). */
export const AdminDepartmentsView: React.FC<{ notify: Notify; onAddStaff?: (code: string) => void; onOpenCampus?: (deptName?: string) => void; onChanged?: () => void }> = ({ notify, onAddStaff, onOpenCampus, onChanged }) => {
  const { v2, tag } = useHaTag();
  const [data, setData] = useState<DeptListing | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('active');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const load = useCallback(() => departmentsService.list().then((d) => { setData(d); setError(''); }).catch((e) => setError(serverError(e, 'Departments could not be loaded.'))), []);
  useEffect(() => { void load(); }, [load]);

  const all = data?.departments || [];
  const noAdmin = (d: DeptRecord) => d.active && d.admins.length === 0;
  const q = search.trim().toLowerCase();
  const shown = all.filter((d) => (pill === 'all' || (pill === 'active' ? d.active : pill === 'inactive' ? !d.active : noAdmin(d)))
    && (!q || [d.name, d.code, d.head, d.type, ...d.admins.map((a) => a.name)].some((v) => (v || '').toLowerCase().includes(q))));
  const rows: HmsListRow[] = shown.map((d) => ({
    key: d.id, title: d.name,
    badge: !d.active ? tag('gray', 'INACTIVE') : d.waiting ? tag('amber', `${d.waiting} WAITING`) : noAdmin(d) ? tag('red', 'NO ADMIN') : tag('green', 'ACTIVE'),
    sub: `${d.code} · ${d.clinic ? (d.clinic.surgical ? 'Surgical clinic' : 'Clinic') : TYPE_LABEL(d.type)} · ${d.staffCount} staff`,
    // new look: the column is headed "Admin"
    metaLeft: d.admins.length ? `${v2 ? '' : 'Admin: '}${d.admins.map((a) => a.name).join(', ')}` : 'No admin named',
    metaRight: d.onDutyToday != null ? `${d.onDutyToday} on duty` : undefined,
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const d = shown.find((x) => x.id === activeKey) || null;
  const close = () => { setDialog(null); void load(); onChanged?.(); };
  const count = (fn: (x: DeptRecord) => boolean) => all.filter(fn).length;
  if (error && !data) return <HmsNotice tone="red">{error}</HmsNotice>;
  return (
    <>
      <HmsMasterDetail
        listId="ha-departments" title="Departments" total={all.length} rows={rows} search={search} onSearch={setSearch}
        description="The hospital's departments on the server: who runs each one, its staff, who is on duty today and what is waiting."
        searchPlaceholder="Search name, code, head or admin"
        headerAction={<HmsButton size="sm" variant="primary" icon={Plus} onClick={() => setDialog({ kind: 'add' })} title="Add a department">Add department</HmsButton>}
        pills={[
          { key: 'active', label: 'Active', count: count((x) => x.active) },
          { key: 'noadmin', label: 'No admin', count: count(noAdmin), tone: count(noAdmin) ? 'red' : undefined },
          { key: 'inactive', label: 'Inactive', count: count((x) => !x.active) },
          { key: 'all', label: 'All', count: all.length },
        ]}
        activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
        primaryLabel="edit" onPrimary={(k) => { const x = shown.find((y) => y.id === k); if (x) setDialog({ kind: 'edit', d: x }); }}
        {...(v2 ? { layout: 'table' as const, tableHeaders: { title: 'Department', metaLeft: 'Admin', metaRight: 'On duty today', badge: 'Status' } } : {})}
        detailLabel="Department" emptyText={data === null ? 'Loading…' : 'No department here.'}
        renderDetail={() => {
          if (!d) return <HmsEmpty>{data === null ? 'Loading…' : 'Select a department.'}</HmsEmpty>;
          const shifts = Object.entries(d.onDutyByShift);
          return (
            <>
              <HmsDetailHeader icon={Building2} title={d.name} badge={d.active ? tag('green', 'ACTIVE') : tag('gray', 'INACTIVE')}
                subtitle={`${d.code} · ${TYPE_LABEL(d.type)}${d.head ? ` · Head: ${d.head}` : ''}`} />
              <HmsStatStrip items={[
                { label: 'Staff', value: d.staffCount },
                { label: 'On duty today', value: d.onDutyToday ?? '—', note: d.onDutyToday == null ? 'Not on the shared roster' : undefined },
                { label: 'Requests waiting', value: d.waiting ?? '—', tone: d.waiting ? 'amber' : 'default' },
                { label: 'Admin', value: d.admins.length || 'None', tone: noAdmin(d) ? 'red' : 'default' },
              ]} />
              <HmsDetailBody>
                {noAdmin(d) && <HmsNotice tone="red">No admin runs this department, so nobody can ask for its new joiners or approve its requests at department level.</HmsNotice>}
                {d.clinic && (
                  <HmsSection title="Template department (OPD workflow)" right={<HmsButton size="sm" icon={Pencil} onClick={() => setDialog({ kind: 'roles', d })}>Roles</HmsButton>}>
                    <HmsRow label="Kind" value={d.clinic.surgical ? 'Surgical: doctors can request OT time' : 'Non-surgical'} />
                    {d.clinic.roles.map((r) => <HmsRow key={r.role} label={r.label} hint={`Template role: ${r.role.replace(/_/g, ' ').toLowerCase()}`} value={<strong>{r.count}</strong>} />)}
                    <HmsRow label="Prices" last value={<span style={{ display: 'inline-flex', gap: '6px' }}>
                      {d.clinic.services.PENDING ? tag('amber', `${d.clinic.services.PENDING} waiting for Billing`) : null}
                      {tag('green', `${d.clinic.services.APPROVED || 0} approved`)}
                      {d.clinic.services.REJECTED ? tag('red', `${d.clinic.services.REJECTED} rejected`) : null}
                    </span>} />
                  </HmsSection>
                )}
                <HmsSection title="Department admin">
                  {d.admins.length ? d.admins.map((a, i) => (
                    <HmsRow key={a.id + a.kind} label={`${a.name} · ${a.kind}`} last={i === d.admins.length - 1}
                      value={a.removable ? <HmsButton size="sm" icon={UserMinus} onClick={() => setDialog({ kind: 'end', d, userId: a.id, name: a.name })}>Remove</HmsButton> : <span style={{ color: v2 ? T['text-secondary'] : '#64748b' }}>by role</span>} />
                  )) : <HmsRow label="Nobody named" value="—" last />}
                </HmsSection>
                <HmsSection title="Staff by role" right={onAddStaff && d.active ? <HmsButton size="sm" icon={UserPlus} onClick={() => onAddStaff(d.code)}>Add staff</HmsButton> : undefined}>
                  {d.staffByRole.length ? d.staffByRole.map((r, i) => <HmsRow key={r.label} label={r.label} value={<strong>{r.count}</strong>} last={i === d.staffByRole.length - 1} />)
                    : <HmsRow label="No staff yet" value="—" last />}
                </HmsSection>
                {shifts.length > 0 && (
                  <HmsSection title="On duty today (published roster)">
                    {shifts.map(([k, n], i) => <HmsRow key={k} label={SHIFT[k] || k} value={<strong>{n}</strong>} last={i === shifts.length - 1} />)}
                  </HmsSection>
                )}
                <HmsSection title="Details">
                  <HmsRow label="Code" value={d.code} />
                  <HmsRow label="Head of department" hint={d.head && !d.headLinked ? 'Typed earlier, not linked to a login: pick the person under Edit' : undefined}
                    value={d.head ? (d.headLinked ? d.head : <span style={{ display: 'inline-flex', gap: '6px' }}>{d.head}{tag('amber', 'NOT LINKED')}</span>) : tag('gray', 'Head not set')} />
                  <HmsRow label="Rooms" hint="You link them in Campus & beds (a room's Department)"
                    value={d.linkedRooms.length ? d.linkedRooms.join(', ') : onOpenCampus ? <HmsButton size="sm" icon={Building2} onClick={() => onOpenCampus(d.name)}>None yet · give it rooms</HmsButton> : 'None yet'} />
                  <HmsRow label="Workspace" value={d.workspace || 'No workspace yet'} last />
                </HmsSection>
              </HmsDetailBody>
              <HmsDetailFooter>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px', width: '100%' }}>
                  <HmsButton block icon={Pencil} onClick={() => setDialog({ kind: 'edit', d })}>Edit</HmsButton>
                  <HmsButton block variant="primary" icon={UserPlus} onClick={() => setDialog({ kind: 'admin', d })} disabled={!d.active}>Name admin</HmsButton>
                  <HmsButton block variant={d.active ? 'danger' : 'primary'} icon={d.active ? X : Power} onClick={() => setDialog({ kind: 'active', d })} disabled={d.active && !!d.workspace && !d.clinic} title={d.active && d.workspace && !d.clinic ? 'A working department with its own workspace stays active' : undefined}>{d.active ? 'Deactivate' : 'Reactivate'}</HmsButton>
                </div>
              </HmsDetailFooter>
            </>
          );
        }}
      />
      {data && dialog?.kind === 'add' && <TemplateDeptForm onClose={close} onDone={notify} onAddStaff={onAddStaff} onOpenCampus={onOpenCampus} />}
      {dialog?.kind === 'roles' && <ClinicEditForm dept={dialog.d} onClose={close} onDone={notify} />}
      {data && dialog?.kind === 'edit' && <DeptForm dept={dialog.d} types={data.types} onClose={close} onDone={notify} />}
      {data && dialog?.kind === 'admin' && <AdminDialog dept={dialog.d} data={data} onClose={close} onDone={notify} />}
      {dialog?.kind === 'end' && (
        <ReasonDialog title={`Remove ${dialog.name} as admin`} description={`They lose admin rights in ${dialog.d.name}; their login stays.`} label="Remove" danger
          onSubmit={(r) => departmentsService.endAdmin(dialog.d.id, dialog.userId, r)} success={`${dialog.name} removed as admin of ${dialog.d.name}.`} onClose={close} onDone={notify} />
      )}
      {dialog?.kind === 'active' && (
        <ReasonDialog title={`${dialog.d.active ? 'Deactivate' : 'Reactivate'} · ${dialog.d.name}`}
          description={dialog.d.active ? 'Only a department with no staff posted and no workspace of its own can be deactivated. Its history is kept.' : 'The department becomes available again.'}
          label={dialog.d.active ? 'Deactivate' : 'Reactivate'} danger={dialog.d.active}
          onSubmit={(r) => departmentsService.setActive(dialog.d.id, !dialog.d.active, r)} success={`${dialog.d.name} ${dialog.d.active ? 'deactivated' : 'reactivated'}.`} onClose={close} onDone={notify} />
      )}
    </>
  );
};

export default AdminDepartmentsView;
