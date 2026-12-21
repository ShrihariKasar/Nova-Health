// Staff & roster sections (HMS bible 19.6), shared by department admins: "Staff & credentials" and "Duty scheduling".
// The server decides who manages the department (canManage) and refuses anything else; nobody decides their own leave.
import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, BadgeCheck, CalendarDays, CalendarPlus, Check, ChevronLeft, ChevronRight, Copy, Pencil, Send, UserMinus, UserPlus, X } from 'lucide-react';
import {
  HmsBadge, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal, HmsNotice,
  HmsProgress, HmsRow, HmsSection, HmsStatStrip, HmsToast, INPUT, TEXTAREA, initialsOf, resolveActiveKey, useHmsToast,
} from '../hms';
import type { HmsListRow, HmsTone } from '../hms';
import { SHIFT_LABEL, serverMessage, staffRosterService } from '../../services/staffRosterService';
import type { JoiningForm, JoiningRequest, RosterCandidate, RosterOverview, RosterRequest, RosterStaff } from '../../services/staffRosterService';
import { shiftWeek, useRoster } from './useRoster';

type Notify = (message: string, tone?: 'success' | 'error') => void;
const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };
const SHIFT_TONE: Record<string, HmsTone> = { M: 'blue', E: 'amber', N: 'dark', G: 'blue', O: 'gray', L: 'red' };
const dayName = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' });
const credTone = (d: number | null): HmsTone => (d === null ? 'gray' : d < 0 ? 'red' : d <= 30 ? 'amber' : 'green');

const useNotify = (notify?: Notify) => {
  const own = useHmsToast();
  const ownShow = own.show;
  const say: Notify = useCallback((m, t) => (notify ? notify(m, t) : ownShow(m, t)), [notify, ownShow]);
  return { say, toast: notify ? null : <HmsToast toast={own.toast} onClose={own.clear} /> };
};

/* ------------------------------------------------------------------ dialogs */

const RequestDialog: React.FC<{ data: RosterOverview; staffId: string; onClose: () => void; onDone: (m: string) => void }> = ({ data, staffId, onClose, onDone }) => {
  const [kind, setKind] = useState<'LEAVE' | 'SWAP'>('LEAVE');
  const [start, setStart] = useState(data.days[0]);
  const [end, setEnd] = useState(data.days[0]);
  const [swapWith, setSwapWith] = useState(data.staff.find((s) => s.id !== staffId)?.id || '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const who = data.staff.find((s) => s.id === staffId);
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await staffRosterService.raiseRequest(data.department, { staffId, kind, start, end: kind === 'SWAP' ? start : end, reason: reason.trim(), swapWith: kind === 'SWAP' ? swapWith : undefined });
      onDone(`${kind === 'LEAVE' ? 'Leave' : 'Swap'} request recorded for ${who?.name || 'them'}: waiting for a decision.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The request could not be recorded.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={`Leave or swap · ${who?.name || ''}`} onClose={onClose} busy={busy} description="Decided by the department admin (never the person themselves). Approved leave shows on the roster as L; an approved swap exchanges the two people's shifts."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={CalendarPlus} onClick={() => void submit()} disabled={busy || reason.trim().length < 5}>{busy ? 'Saving…' : 'Record request'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <HmsField label="Type" htmlFor="rq-kind" required>
          <select id="rq-kind" style={INPUT} value={kind} onChange={(e) => setKind(e.target.value as 'LEAVE' | 'SWAP')}><option value="LEAVE">Leave</option><option value="SWAP">Shift swap</option></select>
        </HmsField>
        <div style={{ display: 'grid', gridTemplateColumns: kind === 'LEAVE' ? '1fr 1fr' : '1fr 1fr', gap: '12px' }}>
          <HmsField label={kind === 'LEAVE' ? 'From' : 'Day'} htmlFor="rq-start" required><input id="rq-start" type="date" style={INPUT} value={start} onChange={(e) => setStart(e.target.value)} /></HmsField>
          {kind === 'LEAVE'
            ? <HmsField label="To" htmlFor="rq-end" required><input id="rq-end" type="date" min={start} style={INPUT} value={end} onChange={(e) => setEnd(e.target.value)} /></HmsField>
            : <HmsField label="Swap with" htmlFor="rq-with" required><select id="rq-with" style={INPUT} value={swapWith} onChange={(e) => setSwapWith(e.target.value)}>{data.staff.filter((s) => s.id !== staffId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></HmsField>}
        </div>
        <HmsField label="Reason" htmlFor="rq-why" required hint="At least 5 characters"><textarea id="rq-why" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} /></HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const DecideDialog: React.FC<{ req: RosterRequest; approve: boolean; onClose: () => void; onDone: (m: string) => void }> = ({ req, approve, onClose, onDone }) => {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await staffRosterService.decide(req.id, approve, note.trim());
      onDone(`${req.user}'s ${req.kind === 'LEAVE' ? 'leave' : 'swap'} ${approve ? 'approved: the roster is updated' : 'rejected'}.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'Not saved.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={`${approve ? 'Approve' : 'Reject'} ${req.kind === 'LEAVE' ? 'leave' : 'swap'} · ${req.user}`} onClose={onClose} busy={busy}
      description={`${req.start}${req.end !== req.start ? ` → ${req.end}` : ''}${req.swapWith ? ` · with ${req.swapWith}` : ''} · “${req.reason}”`}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Back</HmsButton><HmsButton variant={approve ? 'primary' : 'danger'} icon={approve ? Check : X} onClick={() => void submit()} disabled={busy || (!approve && note.trim().length < 5)}>{busy ? 'Saving…' : approve ? 'Approve' : 'Reject'}</HmsButton></>}>
      <HmsField label={approve ? 'Note' : 'Reason'} htmlFor="dc-note" required={!approve} hint={approve ? 'Optional, e.g. who covers' : 'At least 5 characters'}><textarea id="dc-note" style={TEXTAREA} value={note} onChange={(e) => setNote(e.target.value)} /></HmsField>
      {error && <div role="alert" style={{ ...ERR, marginTop: '10px' }}>{error}</div>}
    </HmsModal>
  );
};

const CredentialDialog: React.FC<{ department: string; person: RosterStaff; onClose: () => void; onDone: (m: string) => void }> = ({ department, person, onClose, onDone }) => {
  const [kind, setKind] = useState('');
  const [number, setNumber] = useState('');
  const [expires, setExpires] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await staffRosterService.addCredential(department, person.id, kind.trim(), number.trim(), expires || null);
      onDone(`${kind.trim()} recorded for ${person.name}.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'Not saved.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={`Add a credential · ${person.name}`} onClose={onClose} busy={busy} description="A licence, registration or mandatory training, with its expiry so renewals show up in time."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={BadgeCheck} onClick={() => void submit()} disabled={busy || kind.trim().length < 3}>{busy ? 'Saving…' : 'Add credential'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <HmsField label="Credential" htmlFor="cr-kind" required hint="e.g. Cash handling certification, GST practitioner, Fire safety training"><input id="cr-kind" style={INPUT} value={kind} onChange={(e) => setKind(e.target.value)} /></HmsField>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <HmsField label="Number" htmlFor="cr-no"><input id="cr-no" style={INPUT} value={number} onChange={(e) => setNumber(e.target.value)} /></HmsField>
          <HmsField label="Expires on" htmlFor="cr-exp"><input id="cr-exp" type="date" style={INPUT} value={expires} onChange={(e) => setExpires(e.target.value)} /></HmsField>
        </div>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

/* ------------------------------------------------------------------ Staff & credentials */

const fmtDay = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' }) : '—');

const ChangeDialog: React.FC<{ data: RosterOverview; person: RosterStaff; onClose: () => void; onDone: (m: string) => void }> = ({ data, person, onClose, onDone }) => {
  const [f, setF] = useState({
    default_shift: person.defaultShift, work_area: person.workArea, on_leave: person.onLeave, phone: person.phone, employee_code: person.employeeCode,
    designation: person.designation, qualification: person.qualification, registration_no: person.registrationNo, joining_date: person.joiningDate || '',
    emergency_contact: person.emergencyContact,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof f, v: string | boolean) => setF({ ...f, [k]: v });
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await staffRosterService.updateProfile(data.department, person.id, { ...f, joining_date: f.joining_date || null });
      onDone(`${person.name}: shift, area and details saved.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'Not saved.'));
    } finally {
      setBusy(false);
    }
  };
  const text = (k: keyof typeof f, label: string, hint?: string) => (
    <HmsField label={label} htmlFor={`pf-${k}`} hint={hint}><input id={`pf-${k}`} style={INPUT} value={String(f[k] ?? '')} onChange={(e) => set(k, e.target.value)} /></HmsField>
  );
  return (
    <HmsModal title={person.name} width={720} onClose={onClose} busy={busy} description={`Usual shift, work area, duty status and details for ${data.departmentName}. Recorded with old and new values.`}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={Pencil} onClick={() => void submit()} disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
          <HmsField label="Usual shift" htmlFor="pf-shift">
            <select id="pf-shift" style={INPUT} value={f.default_shift} onChange={(e) => set('default_shift', e.target.value)}>
              <option value="">— none —</option>
              {data.shifts.map((c) => <option key={c} value={c}>{SHIFT_LABEL[c]}</option>)}
            </select>
          </HmsField>
          {text('work_area', 'Work area', 'Counter, desk, store…')}
          <HmsField label="Status" htmlFor="pf-status">
            <select id="pf-status" style={INPUT} value={f.on_leave ? 'LEAVE' : 'ACTIVE'} onChange={(e) => set('on_leave', e.target.value === 'LEAVE')}>
              <option value="ACTIVE">On duty</option><option value="LEAVE">On leave</option>
            </select>
          </HmsField>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          {text('employee_code', 'Employee code')}
          {text('designation', 'Designation')}
          {text('phone', 'Phone')}
          {text('qualification', 'Qualification')}
          {text('registration_no', 'Registration / licence no.', 'If the role needs one')}
          <HmsField label="Joined" htmlFor="pf-joined"><input id="pf-joined" type="date" style={INPUT} value={f.joining_date} onChange={(e) => set('joining_date', e.target.value)} /></HmsField>
        </div>
        {text('emergency_contact', 'Emergency contact', 'Name, relation and phone')}
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const AddStaffDialog: React.FC<{ data: RosterOverview; onClose: () => void; onDone: (m: string) => void }> = ({ data, onClose, onDone }) => {
  const [people, setPeople] = useState<RosterCandidate[] | null>(null);
  const [userId, setUserId] = useState('');
  const [f, setF] = useState({ designation: '', employee_code: '', default_shift: '', work_area: '', phone: '', joining_date: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    staffRosterService.candidates(data.department).then((p) => { if (live) setPeople(p); }).catch((e) => setError(serverMessage(e, 'Staff could not be loaded.')));
    return () => { live = false; };
  }, [data.department]);
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await staffRosterService.addStaff(data.department, userId, { ...f, joining_date: f.joining_date || null });
      const who = people?.find((p) => p.id === userId)?.name || 'They';
      // doctor-access Phase 5: a department admin's posting goes to the Hospital Admin for approval
      onDone(r?.requested ? `Posting request for ${who} sent to the Hospital Admin for approval.` : `${who} added to ${data.departmentName}.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'Not added.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={`Transfer existing staff to ${data.departmentName}`} width={720} onClose={onClose} busy={busy}
      description="Staff come from the hospital staff master (HR / Hospital Admin creates new joiners and their logins there). The Hospital Admin approves each posting; it appears here once approved."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={ArrowRightLeft} onClick={() => void submit()} disabled={busy || !userId}>{busy ? 'Adding…' : 'Transfer here'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <HmsField label="Staff member (hospital staff)" htmlFor="as-user" required>
          <select id="as-user" style={INPUT} value={userId} onChange={(e) => setUserId(e.target.value)} disabled={!people}>
            <option value="">{people ? 'Choose a person…' : 'Loading…'}</option>
            {(people || []).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.roleLabel}</option>)}
          </select>
        </HmsField>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <HmsField label="Designation" htmlFor="as-desig"><input id="as-desig" style={INPUT} value={f.designation} onChange={(e) => set('designation', e.target.value)} /></HmsField>
          <HmsField label="Employee code" htmlFor="as-code"><input id="as-code" style={INPUT} value={f.employee_code} onChange={(e) => set('employee_code', e.target.value)} /></HmsField>
          <HmsField label="Usual shift" htmlFor="as-shift">
            <select id="as-shift" style={INPUT} value={f.default_shift} onChange={(e) => set('default_shift', e.target.value)}>
              <option value="">— none —</option>
              {data.shifts.map((c) => <option key={c} value={c}>{SHIFT_LABEL[c]}</option>)}
            </select>
          </HmsField>
          <HmsField label="Work area" htmlFor="as-area" hint="Counter, desk, store…"><input id="as-area" style={INPUT} value={f.work_area} onChange={(e) => set('work_area', e.target.value)} /></HmsField>
          <HmsField label="Phone" htmlFor="as-phone"><input id="as-phone" style={INPUT} value={f.phone} onChange={(e) => set('phone', e.target.value)} /></HmsField>
          <HmsField label="Joined" htmlFor="as-joined"><input id="as-joined" type="date" style={INPUT} value={f.joining_date} onChange={(e) => set('joining_date', e.target.value)} /></HmsField>
        </div>
        {people && people.length === 0 && <HmsNotice tone="blue">Everyone on the hospital staff is already here. New joiners are created in Hospital Admin → Staff & logins.</HmsNotice>}
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const RemoveStaffDialog: React.FC<{ department: string; person: RosterStaff; onClose: () => void; onDone: (m: string) => void }> = ({ department, person, onClose, onDone }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await staffRosterService.removeStaff(department, person.id, reason.trim());
      onDone(`${person.name} removed from the department (login and history kept).`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'Not removed.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={`Remove ${person.name}`} onClose={onClose} busy={busy} description="Takes them off this department's staff. Their login, roster history and records stay."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Back</HmsButton><HmsButton variant="danger" icon={UserMinus} onClick={() => void submit()} disabled={busy || reason.trim().length < 5}>{busy ? 'Removing…' : 'Remove from department'}</HmsButton></>}>
      <HmsField label="Reason" htmlFor="rs-why" required hint="At least 5 characters"><textarea id="rs-why" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} /></HmsField>
      {error && <div role="alert" style={{ ...ERR, marginTop: '10px' }}>{error}</div>}
    </HmsModal>
  );
};

const NewJoinerDialog: React.FC<{ data: RosterOverview; onClose: () => void; onDone: (m: string) => void }> = ({ data, onClose, onDone }) => {
  const [f, setF] = useState<JoiningForm>({
    first_name: '', last_name: '', email: '', phone: '', role: data.requestableRoles[0]?.role || '', designation: '', employee_code: '',
    joining_date: '', default_shift: '', work_area: '', qualification: '', emergency_contact: '', note: '', license_number: '', specialty: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof JoiningForm, v: string) => setF({ ...f, [k]: v });
  const doctor = f.role === 'DOCTOR';
  const ok = f.first_name.trim() && /.+@.+\..+/.test(f.email.trim()) && f.role && (!doctor || (f.license_number || '').trim());
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await staffRosterService.raiseJoining(data.department, { ...f, joining_date: f.joining_date || null });
      onDone(`Joining request sent for ${f.first_name.trim()} ${f.last_name.trim()}: the Hospital Admin creates the login on approval.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The request could not be sent.'));
    } finally {
      setBusy(false);
    }
  };
  const text = (k: keyof JoiningForm, label: string, required = false, hint?: string, type = 'text') => (
    <HmsField label={label} htmlFor={`nj-${k}`} required={required} hint={hint}>
      <input id={`nj-${k}`} type={type} style={INPUT} value={String(f[k] ?? '')} onChange={(e) => set(k, e.target.value)} />
    </HmsField>
  );
  return (
    <HmsModal title={`New joiner · ${data.departmentName}`} width={760} onClose={onClose} busy={busy}
      description="Fill in the new staff member's details. The Hospital Admin approves the request, which creates their login (temporary password, changed at first sign-in) and adds them here."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={UserPlus} onClick={() => void submit()} disabled={busy || !ok}>{busy ? 'Sending…' : 'Send for approval'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          {text('first_name', 'First name', true)}
          {text('last_name', 'Last name')}
          {text('email', 'Email (their login)', true, 'Work email; becomes the username')}
          {text('phone', 'Phone')}
          <HmsField label="Role" htmlFor="nj-role" required hint="Only this department's working roles">
            <select id="nj-role" style={INPUT} value={f.role} onChange={(e) => set('role', e.target.value)}>
              {data.requestableRoles.map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}
            </select>
          </HmsField>
          {text('designation', 'Designation')}
          {text('employee_code', 'Employee code')}
          {text('joining_date', 'Joining date', false, undefined, 'date')}
          <HmsField label="Usual shift" htmlFor="nj-shift">
            <select id="nj-shift" style={INPUT} value={f.default_shift} onChange={(e) => set('default_shift', e.target.value)}>
              <option value="">— none —</option>
              {data.shifts.map((c) => <option key={c} value={c}>{SHIFT_LABEL[c]}</option>)}
            </select>
          </HmsField>
          {text('work_area', 'Work area', false, 'Counter, desk, store…')}
          {text('qualification', 'Qualification')}
          {text('emergency_contact', 'Emergency contact', false, 'Name, relation and phone')}
          {doctor && text('license_number', 'Medical licence number', true, 'State medical council registration')}
          {doctor && text('specialty', 'Speciality', false, 'e.g. General Medicine')}
        </div>
        <HmsField label="Note to the Hospital Admin" htmlFor="nj-note" hint="Optional: offer letter, replacing whom"><textarea id="nj-note" style={TEXTAREA} value={f.note} onChange={(e) => set('note', e.target.value)} /></HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const JoiningDetail: React.FC<{ j: JoiningRequest; canManage: boolean; onWithdraw: () => void }> = ({ j, canManage, onWithdraw }) => (
  <>
    <HmsDetailHeader avatar={initialsOf(j.name)} title={j.name} badge={<HmsBadge tone={j.status === 'PENDING' ? 'amber' : j.status === 'APPROVED' ? 'green' : 'gray'}>{j.status === 'PENDING' ? 'PENDING APPROVAL' : j.status}</HmsBadge>}
      subtitle={`${j.roleLabel}${j.designation ? ` · ${j.designation}` : ''} · new joiner`} />
    <HmsStatStrip items={[
      { label: 'Requested by', value: j.raisedBy || '—', note: new Date(j.raisedAt).toLocaleDateString('en-IN') },
      { label: 'Joining', value: j.joiningDate || '—' },
      { label: 'Shift', value: j.defaultShift ? SHIFT_LABEL[j.defaultShift] : '—' },
      { label: 'Area', value: j.workArea || '—' },
    ]} />
    <HmsDetailBody>
      {j.status === 'PENDING' && <HmsNotice tone="amber">Waiting for the Hospital Admin. On approval their login is created and they appear here as staff.</HmsNotice>}
      {j.status === 'REJECTED' && <HmsNotice tone="red">Rejected by {j.decidedBy}: {j.decisionNote}</HmsNotice>}
      <HmsSection title="Request">
        <HmsRow label="Email (login)" value={j.email} />
        <HmsRow label="Phone" value={j.phone || '—'} />
        <HmsRow label="Employee code" value={j.employeeCode || '—'} />
        <HmsRow label="Qualification" value={j.qualification || '—'} />
        <HmsRow label="Emergency contact" value={j.emergencyContact || '—'} />
        {j.licenseNumber && <HmsRow label="Medical licence" value={`${j.licenseNumber}${j.specialty ? ` · ${j.specialty}` : ''}`} />}
        <HmsRow label="Note" value={j.note || '—'} last />
      </HmsSection>
    </HmsDetailBody>
    {canManage && j.status === 'PENDING' && <HmsDetailFooter><HmsButton variant="danger" block icon={UserMinus} onClick={onWithdraw}>Withdraw request</HmsButton></HmsDetailFooter>}
  </>
);

/** New joiners only (hospital-admin plan phase 4): for departments that keep their own staff and roster screens (OPD,
 * Lab, Pharmacy). The department admin asks; the Hospital Admin approves and the login is created. */
export const NewJoinersSection: React.FC<{ department: string; notify?: Notify }> = ({ department, notify }) => {
  const { data, error, reload } = useRoster(department);
  const { say, toast } = useNotify(notify);
  const [pill, setPill] = useState('PENDING');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  if (error && !data) return <HmsNotice tone="red">{error}</HmsNotice>;
  const all = data?.joining || [];
  const q = search.trim().toLowerCase();
  const shown = all.filter((j) => (pill === 'all' || j.status === pill) && (!q || [j.name, j.email, j.roleLabel].some((v) => (v || '').toLowerCase().includes(q))));
  const tone: Record<string, HmsTone> = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red', WITHDRAWN: 'gray' };
  const rows: HmsListRow[] = shown.map((j) => ({
    key: j.id, title: j.name, badge: <HmsBadge tone={tone[j.status] || 'gray'}>{j.status === 'PENDING' ? 'Pending approval' : j.status.toLowerCase()}</HmsBadge>,
    sub: `${j.roleLabel}${j.designation ? ` · ${j.designation}` : ''}`, metaLeft: j.email, metaRight: new Date(j.raisedAt).toLocaleDateString('en-IN'),
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const j = shown.find((x) => x.id === activeKey) || null;
  const count = (st: string) => all.filter((x) => x.status === st).length;
  const done = (m: string) => { say(m); void reload(); };
  return (
    <>
      {toast}
      <HmsMasterDetail
        listId={`joiners-${department}`} title="New joiners" total={all.length} rows={rows} search={search} onSearch={setSearch}
        description="Ask for a login for someone joining this department. The Hospital Admin approves it; the login is created with a temporary password and they appear in your staff."
        searchPlaceholder="Search name, email or role"
        headerAction={data?.canManage ? <HmsButton size="sm" variant="primary" icon={UserPlus} onClick={() => setAdding(true)}>Add staff</HmsButton> : undefined}
        pills={[{ key: 'PENDING', label: 'Waiting', count: count('PENDING'), tone: count('PENDING') ? 'amber' : undefined },
          { key: 'APPROVED', label: 'Approved', count: count('APPROVED') }, { key: 'REJECTED', label: 'Rejected', count: count('REJECTED') },
          { key: 'all', label: 'All', count: all.length }]}
        activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
        primaryLabel="open" onPrimary={setSelected} detailLabel="Joining request" emptyText={data === null ? 'Loading…' : 'No request here.'}
        renderDetail={() => (j && data
          ? <JoiningDetail j={j} canManage={data.canManage} onWithdraw={() => void staffRosterService.withdrawJoining(department, j.id).then(() => done(`Request for ${j.name} withdrawn.`)).catch((e) => say(serverMessage(e, 'Not withdrawn.'), 'error'))} />
          : <HmsEmpty>{data === null ? 'Loading…' : 'No joining request here. Use Add staff to ask for one.'}</HmsEmpty>)}
      />
      {data && adding && <NewJoinerDialog data={data} onClose={() => setAdding(false)} onDone={done} />}
    </>
  );
};

export const StaffCredentialsSection: React.FC<{ department: string; notify?: Notify }> = ({ department, notify }) => {
  const { data, error, reload } = useRoster(department);
  const { say, toast } = useNotify(notify);
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'request'; staffId: string } | { kind: 'decide'; req: RosterRequest; approve: boolean } | { kind: 'cred'; person: RosterStaff } | { kind: 'change'; person: RosterStaff } | { kind: 'add' } | { kind: 'join' } | { kind: 'remove'; person: RosterStaff } | null>(null);
  if (error && !data) return <HmsNotice tone="red">{error}</HmsNotice>;
  const staff = data?.staff || [];
  const pending = (data?.requests || []).filter((r) => r.status === 'PENDING');
  const due = (s: RosterStaff) => s.credentials.some((c) => c.daysLeft !== null && c.daysLeft <= 30);
  const onDuty = (s: RosterStaff) => !s.onLeave && !!s.today && !['O', 'L'].includes(s.today);
  const sets: Record<string, RosterStaff[]> = {
    all: staff, on: staff.filter(onDuty), leave: staff.filter((s) => s.onLeave), requests: staff.filter((s) => pending.some((r) => r.userId === s.id)),
    due: staff.filter(due),
  };
  const q = search.trim().toLowerCase();
  const shown = (sets[pill] || staff).filter((s) => !q || [s.name, s.email, s.roleLabel, s.employeeCode, s.designation, s.phone, s.workArea].some((v) => (v || '').toLowerCase().includes(q)));
  const statusBadge = (s: RosterStaff) => (s.onLeave ? <HmsBadge tone="amber">On leave</HmsBadge> : onDuty(s) ? <HmsBadge tone="green">On duty</HmsBadge> : <HmsBadge tone="gray">{s.today ? SHIFT_LABEL[s.today] : 'Not rostered'}</HmsBadge>);
  const joining = (data?.joining || []).filter((j) => j.status === 'PENDING');
  const joinRows: HmsListRow[] = (pill === 'all' || pill === 'joining' ? joining : [])
    .filter((j) => !q || [j.name, j.email, j.roleLabel, j.designation].some((v) => (v || '').toLowerCase().includes(q)))
    .map((j) => ({ key: `join:${j.id}`, title: j.name, badge: <HmsBadge tone="amber">Pending approval</HmsBadge>,
      sub: `${j.roleLabel} · new joiner`, metaLeft: j.defaultShift ? `${SHIFT_LABEL[j.defaultShift]} shift` : 'No usual shift', metaRight: j.workArea || undefined }));
  const staffRows: HmsListRow[] = (pill === 'joining' ? [] : shown).map((s) => ({
    key: s.id, title: s.name, badge: statusBadge(s),
    sub: `${s.roleLabel}${s.employeeCode ? ` · ${s.employeeCode}` : ''}`,
    metaLeft: s.defaultShift ? `${SHIFT_LABEL[s.defaultShift]} shift` : 'No usual shift', metaRight: s.workArea || undefined,
  }));
  const rows = [...joinRows, ...staffRows];
  const activeKey = resolveActiveKey(rows, selected);
  const s = shown.find((x) => x.id === activeKey) || null;
  const done = (m: string) => { say(m); void reload(); };
  const mine = s ? (data?.requests || []).filter((r) => r.userId === s.id).slice(0, 8) : [];
  const duties = s ? s.next7.filter((d) => !['O', 'L'].includes(d.code)) : [];
  return (
    <>
      {toast}
      <HmsMasterDetail
        listId={`staff-${department}`} title="Staff & credentials" total={staff.length} rows={rows} search={search} onSearch={setSearch}
        layout="table" tableHeaders={{ title: 'Name · role', metaLeft: 'Usual shift', metaRight: 'Area', badge: 'Today' }}
        description={`${data?.departmentName || department}: who works here, their shift, area and status, credentials to renew, and leave or swap requests.`}
        searchPlaceholder="Search name, code, designation, phone or area"
        pills={[{ key: 'all', label: 'All', count: staff.length }, { key: 'on', label: 'On duty today', count: sets.on.length },
          { key: 'leave', label: 'On leave', count: sets.leave.length, tone: sets.leave.length ? 'amber' : undefined },
          { key: 'requests', label: 'Requests waiting', count: sets.requests.length, tone: sets.requests.length ? 'amber' : undefined },
          { key: 'due', label: 'Credentials due', count: sets.due.length, tone: sets.due.length ? 'red' : undefined },
          { key: 'joining', label: 'New joiners', count: joining.length, tone: joining.length ? 'amber' : undefined }]}
        activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
        primaryLabel={data?.canManage ? 'change' : 'open'} onPrimary={(k) => { const x = shown.find((y) => y.id === k); if (x && data?.canManage) setDialog({ kind: 'change', person: x }); }}
        headerAction={data?.canManage ? <span style={{ display: 'flex', gap: '6px' }}>
          <HmsButton size="sm" icon={ArrowRightLeft} onClick={() => setDialog({ kind: 'add' })} title="Post someone who already works in the hospital">Transfer</HmsButton>
          <HmsButton size="sm" variant="primary" icon={UserPlus} onClick={() => setDialog({ kind: 'join' })} title="Request a login for a new joiner">Add staff</HmsButton>
        </span> : undefined}
        detailLabel="Staff member" emptyText={data ? 'No staff match this search or filter.' : 'Loading…'}
        renderDetail={() => {
          const jr = activeKey?.startsWith('join:') ? joining.find((x) => `join:${x.id}` === activeKey) : null;
          if (jr && data) return <JoiningDetail j={jr} canManage={data.canManage} onWithdraw={() => void staffRosterService.withdrawJoining(department, jr.id).then(() => done(`Request for ${jr.name} withdrawn.`)).catch((e) => say(serverMessage(e, 'Not withdrawn.'), 'error'))} />;
          if (!s || !data) return <HmsEmpty>Select a person to see their details.</HmsEmpty>;
          return (
            <>
              <HmsDetailHeader avatar={initialsOf(s.name)} title={s.name} badge={statusBadge(s)}
                subtitle={`${s.roleLabel}${s.designation ? ` · ${s.designation}` : ''}${s.employeeCode ? ` · ${s.employeeCode}` : ''}`}
                actions={data.canManage ? <HmsButton icon={Pencil} onClick={() => setDialog({ kind: 'change', person: s })}>Change</HmsButton> : undefined} />
              <HmsStatStrip items={[
                { label: 'Shift', value: s.defaultShift ? SHIFT_LABEL[s.defaultShift] : '—', note: s.today ? `Today: ${SHIFT_LABEL[s.today]}` : 'Not rostered today' },
                { label: 'Area', value: s.workArea || '—' },
                { label: 'Duties this week', value: duties.length, tone: duties.length ? 'default' : 'amber', note: duties.length ? undefined : 'Not on the roster' },
                { label: 'Credentials', value: s.credentials.length, tone: s.credentials.some((c) => c.daysLeft !== null && c.daysLeft <= 30) ? 'amber' : 'default' },
              ]} />
              <HmsDetailBody>
                <HmsSection title="Contact & details">
                  <HmsRow label="Phone" value={s.phone || '—'} />
                  <HmsRow label="Email" value={s.email || '—'} />
                  <HmsRow label="Qualification" value={s.qualification || '—'} />
                  <HmsRow label="Registration no." value={s.registrationNo || '—'} />
                  <HmsRow label="Joined" value={s.joiningDate ? new Date(`${s.joiningDate}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'} />
                  <HmsRow label="Emergency contact" value={s.emergencyContact || '—'} last />
                </HmsSection>
                <HmsSection title="Credentials" right={data.canManage ? <HmsButton size="sm" icon={BadgeCheck} onClick={() => setDialog({ kind: 'cred', person: s })}>Add</HmsButton> : undefined}>
                  {s.credentials.length === 0 ? <HmsEmpty>None recorded.</HmsEmpty> : s.credentials.map((c, i) => (
                    <HmsRow key={c.id} label={c.kind} hint={c.number || undefined} last={i === s.credentials.length - 1}
                      value={<HmsBadge tone={credTone(c.daysLeft)}>{c.expiresOn ? (c.daysLeft !== null && c.daysLeft < 0 ? `EXPIRED ${-c.daysLeft}D AGO` : `EXPIRES ${c.expiresOn}`) : 'NO EXPIRY'}</HmsBadge>} />
                  ))}
                </HmsSection>
                <HmsSection title="Roster · next 7 days">
                  {s.next7.length === 0 ? <HmsRow label="No duties assigned" last /> : s.next7.map((d, i) => (
                    <HmsRow key={d.day} label={fmtDay(d.day)} value={<HmsBadge tone={SHIFT_TONE[d.code] || 'gray'}>{SHIFT_LABEL[d.code] || d.code}</HmsBadge>} last={i === s.next7.length - 1} />
                  ))}
                </HmsSection>
                <HmsSection title="Leave & swap requests">
                  {mine.length === 0 ? <HmsEmpty>None.</HmsEmpty> : mine.map((r, i) => (
                    <HmsRow key={r.id} label={`${r.kind === 'LEAVE' ? 'Leave' : `Swap with ${r.swapWith}`} · ${r.start}${r.end !== r.start ? ` → ${r.end}` : ''}`} hint={r.reason} last={i === mine.length - 1}
                      value={r.status === 'PENDING' && data.canManage && r.userId !== data.me
                        ? <span style={{ display: 'flex', gap: '6px' }}><HmsButton size="sm" variant="primary" icon={Check} onClick={() => setDialog({ kind: 'decide', req: r, approve: true })}>Approve</HmsButton><HmsButton size="sm" variant="danger" icon={X} onClick={() => setDialog({ kind: 'decide', req: r, approve: false })}>Reject</HmsButton></span>
                        : <HmsBadge tone={r.status === 'APPROVED' ? 'green' : r.status === 'PENDING' ? 'amber' : 'red'}>{r.status}</HmsBadge>} />
                  ))}
                </HmsSection>
              </HmsDetailBody>
              {(data.canManage || s.id === data.me) && (
                <HmsDetailFooter>
                  <div style={{ display: 'grid', gridTemplateColumns: data.canManage ? '1fr 1fr' : '1fr', gap: '10px', width: '100%' }}>
                    {data.canManage && <HmsButton variant="primary" block icon={Pencil} onClick={() => setDialog({ kind: 'change', person: s })}>Change shift, area or status</HmsButton>}
                    <HmsButton block icon={CalendarPlus} onClick={() => setDialog({ kind: 'request', staffId: s.id })}>Record leave or swap</HmsButton>
                    {data.canManage && s.posted && s.id !== data.me && <HmsButton variant="danger" block icon={UserMinus} onClick={() => setDialog({ kind: 'remove', person: s })}>Remove from department</HmsButton>}
                  </div>
                </HmsDetailFooter>
              )}
            </>
          );
        }}
      />
      {data && dialog?.kind === 'request' && <RequestDialog data={data} staffId={dialog.staffId} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'decide' && <DecideDialog req={dialog.req} approve={dialog.approve} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'cred' && <CredentialDialog department={department} person={dialog.person} onClose={() => setDialog(null)} onDone={done} />}
      {data && dialog?.kind === 'join' && <NewJoinerDialog data={data} onClose={() => setDialog(null)} onDone={done} />}
      {data && dialog?.kind === 'add' && <AddStaffDialog data={data} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'remove' && <RemoveStaffDialog department={department} person={dialog.person} onClose={() => setDialog(null)} onDone={done} />}
      {data && dialog?.kind === 'change' && <ChangeDialog data={data} person={dialog.person} onClose={() => setDialog(null)} onDone={done} />}
    </>
  );
};

/* ------------------------------------------------------------------ Duty scheduling */

export const DutySchedulingSection: React.FC<{ department: string; notify?: Notify }> = ({ department, notify }) => {
  const { week, setWeek, data, error, reload } = useRoster(department);
  const { say, toast } = useNotify(notify);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (error && !data) return <HmsNotice tone="red">{error}</HmsNotice>;
  const days = data?.days || [];
  const gapsOn = (d: string) => (data?.gaps || []).filter((g) => g.day === d);
  const onShift = (d: string, code: string) => (data?.staff || []).filter((s) => data?.cells[s.id]?.[d] === code);
  const needTotal = Object.values(data?.minimum || {}).reduce((a, b) => a + b, 0);
  const rows: HmsListRow[] = days.map((d) => {
    const covered = Object.entries(data?.minimum || {}).reduce((a, [code, need]) => a + Math.min(onShift(d, code).length, need), 0);
    const g = gapsOn(d);
    return { key: d, title: dayName(d), badge: g.length ? <HmsBadge tone="red">{`${g.length} GAP${g.length === 1 ? '' : 'S'}`}</HmsBadge> : <HmsBadge tone="green">COVERED</HmsBadge>,
      sub: (data?.shifts || []).map((code) => `${SHIFT_LABEL[code]} ${onShift(d, code).length}/${data?.minimum[code] ?? 0}`).join(' · '),
      progress: { pct: needTotal ? Math.round((100 * covered) / needTotal) : 100, doneLabel: 'Minimum staffing met', tone: g.length ? 'red' : 'blue' } };
  });
  const activeKey = resolveActiveKey(rows, selected);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      say(ok);
      await reload();
    } catch (e) {
      say(serverMessage(e, 'Not saved.'), 'error');
    } finally {
      setBusy(false);
    }
  };
  const options = [...(data?.shifts || []), 'O', 'L'];
  const gapsTotal = data?.gaps.length || 0;
  return (
    <>
      {toast}
      <HmsMasterDetail
        listId={`roster-${department}`} title="Duty scheduling" total={days.length} rows={rows} search="" onSearch={() => undefined}
        description={`Week of ${dayName(week)} · ${data ? (data.published ? `published by ${data.publishedBy || '—'}` : 'draft, not published') : 'loading'} · minimum ${Object.entries(data?.minimum || {}).map(([c, n]) => `${n} ${SHIFT_LABEL[c].toLowerCase()}`).join(', ')} per day`}
        searchPlaceholder="Days of the week" selectedKey={activeKey} onSelect={setSelected} primaryLabel="open"
        headerAction={<span style={{ display: 'flex', gap: '6px' }}>
          <HmsButton size="sm" icon={ChevronLeft} aria-label="Previous week" title="Previous week" onClick={() => setWeek(shiftWeek(week, -1))} />
          <HmsButton size="sm" icon={ChevronRight} aria-label="Next week" title="Next week" onClick={() => setWeek(shiftWeek(week, 1))} />
        </span>}
        leftExtra={data?.canManage ? (
          <div style={{ display: 'flex', gap: '8px', padding: '0 20px 12px', flexWrap: 'wrap' }}>
            <HmsButton size="sm" icon={Copy} disabled={busy} onClick={() => void run(() => staffRosterService.copyPrevious(department, week), 'Copied last week into this week.')}>Copy last week</HmsButton>
            <HmsButton size="sm" variant="primary" icon={Send} disabled={busy || data.published} onClick={() => void run(async () => {
              const r = await staffRosterService.publish(department, week);
              if (r.gaps?.length) say(`Published with ${r.gaps.length} coverage gap${r.gaps.length === 1 ? '' : 's'}.`, 'error');
            }, 'Roster published.')}>{data.published ? 'Published' : 'Publish'}</HmsButton>
          </div>
        ) : undefined}
        detailLabel="Day roster" emptyText={data ? 'No days.' : 'Loading…'}
        renderDetail={(key) => {
          if (!key || !data) return <HmsEmpty>Select a day.</HmsEmpty>;
          const g = gapsOn(key);
          return (
            <>
              <HmsDetailHeader icon={CalendarDays} title={dayName(key)} badge={data.published ? <HmsBadge tone="green">PUBLISHED</HmsBadge> : <HmsBadge tone="amber">DRAFT</HmsBadge>} subtitle={data.departmentName} />
              <HmsStatStrip items={data.shifts.slice(0, 3).map((code) => ({ label: SHIFT_LABEL[code], value: `${onShift(key, code).length} / ${data.minimum[code] ?? 0}`, tone: onShift(key, code).length < (data.minimum[code] ?? 0) ? 'red' as const : 'default' as const }))
                .concat([{ label: 'Week gaps', value: String(gapsTotal), tone: gapsTotal ? 'red' : 'default' }])} />
              <HmsDetailBody>
                {g.length > 0 && <HmsNotice tone="red">Short: {g.map((x) => `${SHIFT_LABEL[x.shift]} needs ${x.need}, has ${x.have}`).join(' · ')}.</HmsNotice>}
                {!data.canManage && <HmsNotice tone="blue">Only the department admin changes the roster.</HmsNotice>}
                <HmsSection title="Who works this day">
                  {data.staff.length === 0 ? <HmsEmpty>No staff in this department.</HmsEmpty> : data.staff.map((s, i) => {
                    const cur = data.cells[s.id]?.[key] || '';
                    return (
                      <HmsRow key={s.id} label={s.name} hint={s.roleLabel} last={i === data.staff.length - 1}
                        value={data.canManage ? (
                          <select aria-label={`${s.name} on ${dayName(key)}`} style={{ ...INPUT, height: '36px', width: '150px' }} value={cur} disabled={busy}
                            onChange={(e) => void run(() => staffRosterService.setShift(department, s.id, key, e.target.value), `${s.name}: ${SHIFT_LABEL[e.target.value]} on ${dayName(key)}.`)}>
                            {!cur && <option value="">— not set —</option>}
                            {options.map((o) => <option key={o} value={o}>{SHIFT_LABEL[o]}</option>)}
                          </select>
                        ) : <HmsBadge tone={SHIFT_TONE[cur] || 'gray'}>{cur ? SHIFT_LABEL[cur] : 'Not set'}</HmsBadge>} />
                    );
                  })}
                </HmsSection>
                <HmsSection title="Coverage">
                  {data.shifts.map((code) => <div key={code} style={{ marginBottom: '10px' }}><HmsProgress pct={Math.min(100, Math.round((100 * onShift(key, code).length) / Math.max(1, data.minimum[code] ?? 1)))} doneLabel={`${SHIFT_LABEL[code]} covered`} label={`${SHIFT_LABEL[code]}: ${onShift(key, code).map((s) => s.name).join(', ') || 'nobody'}`} tone={onShift(key, code).length < (data.minimum[code] ?? 0) ? 'red' : 'blue'} /></div>)}
                </HmsSection>
              </HmsDetailBody>
            </>
          );
        }}
      />
    </>
  );
};
