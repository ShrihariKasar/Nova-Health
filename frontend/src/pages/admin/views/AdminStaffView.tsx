// Staff & logins: real server login accounts (left), the selected person's access and actions (right). HMS bible 19.6.
// Add (Alt+N), edit, deactivate / reactivate, reset password, assign to / end a department. The server enforces every
// rule (maker can't change own role, last Hospital Admin protected, reasons required) and audits each change.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { UserPlus, KeyRound, UserX, UserCheck, Pencil, Building2, Copy, X, Stethoscope } from 'lucide-react';
import {
  HmsMasterDetail,
  HmsListRow,
  HmsButton,
  HmsDetailHeader,
  HmsStatStrip,
  HmsDetailBody,
  HmsDetailFooter,
  HmsSection,
  HmsRow,
  HmsNotice,
  HmsEmpty,
  HmsComingSoon,
  HmsModal,
  HmsField,
  INPUT,
  TEXTAREA,
  resolveActiveKey,
} from '../../../components/hms';
import { RoleType } from '../../../types';
import { useAuth } from '../../../context/AuthContext';
import { useCurrency } from '../../../config/currency';
import { staffService, serverError, StaffLogin, NewStaffInput, AdminDeptRow } from '../../../services/hospitalAdminService';
import { T } from '../../../styles/tokens';
import { useHaTag } from '../useHaTag';

const ROLE_OPTIONS = Object.values(RoleType).filter((r) => r !== RoleType.PATIENT);
const roleName = (r: string) => r.toLowerCase().split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
const initials = (s: StaffLogin) => `${s.firstName[0] || s.username[0] || '?'}${s.lastName[0] || ''}`.toUpperCase();
const when = (iso: string | null) => {
  if (!iso) return 'Never';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

type Dialog =
  | { kind: 'add'; dept?: AdminDeptRow }
  | { kind: 'edit'; staff: StaffLogin }
  | { kind: 'reason'; staff: StaffLogin; action: 'deactivate' | 'reactivate' | 'reset-password' }
  | { kind: 'assign'; staff: StaffLogin }
  | { kind: 'end'; staff: StaffLogin; dept: { code: string; name: string } }
  | { kind: 'job'; staff: StaffLogin; dept: StaffLogin['departments'][number] }
  | { kind: 'password'; staff: StaffLogin; password: string; isNew: boolean }
  | { kind: 'link-doctor'; staff: StaffLogin }
  | { kind: 'end-doctor'; staff: StaffLogin; doctor: { doctorId: string; name: string } };

export const AdminStaffView: React.FC<{
  departments: AdminDeptRow[];
  newSignal: number;
  initialFilter?: string;
  notify: (message: string, tone?: 'success' | 'error') => void;
  onChanged: () => void;
  /** "Add staff to <department>" from Departments: the Add login form opens with that department chosen */
  addForDept?: string;
}> = ({ departments, newSignal, initialFilter, notify, onChanged, addForDept }) => {
  const { format } = useCurrency();
  const { user } = useAuth();
  const { v2, tag } = useHaTag();
  const [staff, setStaff] = useState<StaffLogin[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'active');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [seenDept, setSeenDept] = useState<string | undefined>(undefined);
  const presetDept = addForDept ? departments.find((d) => d.code === addForDept && d.active) : undefined;
  if (presetDept && seenDept !== presetDept.code) {
    setSeenDept(presetDept.code);
    setDialog({ kind: 'add', dept: presetDept });
  }

  const refresh = useCallback(
    () =>
      staffService
        .list()
        .then((s) => {
          setStaff(s);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    [],
  );
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Alt+N opens "Add staff login"
  const [seenSignal, setSeenSignal] = useState(newSignal);
  if (newSignal !== seenSignal) {
    setSeenSignal(newSignal);
    setDialog({ kind: 'add' });
  }

  /** Apply a server result to the list and keep it selected. */
  const applied = (s: StaffLogin) => {
    setStaff((list) => (list ? (list.some((x) => x.id === s.id) ? list.map((x) => (x.id === s.id ? s : x)) : [s, ...list]) : [s]));
    setSelected(s.id);
    onChanged();
  };

  const all = useMemo(() => staff || [], [staff]);
  const counts = {
    active: all.filter((s) => s.active).length,
    change: all.filter((s) => s.active && s.mustChangePassword).length,
    noDept: all.filter((s) => s.active && s.role === RoleType.DEPARTMENT_ADMIN && !s.departments.length).length,
    inactive: all.filter((s) => !s.active).length,
  };
  const q = search.trim().toLowerCase();
  const filtered = all.filter((s) => {
    const okPill =
      pill === 'all' ||
      (pill === 'active' && s.active) ||
      (pill === 'change' && s.active && s.mustChangePassword) ||
      (pill === 'nodept' && s.active && s.role === RoleType.DEPARTMENT_ADMIN && !s.departments.length) ||
      (pill === 'inactive' && !s.active);
    return okPill && (!q || `${s.name} ${s.email} ${s.username} ${s.roleLabel} ${s.departments.map((d) => d.code).join(' ')}`.toLowerCase().includes(q));
  });
  const rows: HmsListRow[] = filtered.map((s) => ({
    key: s.id,
    title: s.name,
    badge: !s.active ? tag('gray', 'DEACTIVATED') : s.mustChangePassword ? tag('amber', 'TEMP PASSWORD') : tag('green', 'ACTIVE'),
    sub: `${s.roleLabel} · ${s.email || s.username}`,
    metaLeft: s.departments.length ? s.departments.map((d) => d.code).join(' · ') : s.role === RoleType.DEPARTMENT_ADMIN ? <span style={{ color: v2 ? T['st-waiting-text'] : '#B45309' }}>No department assigned</span> : undefined,
    // new look: the column is headed "Last sign-in"
    metaRight: v2 ? (s.lastLogin ? when(s.lastLogin) : 'Never') : `Last sign-in: ${s.lastLogin ? when(s.lastLogin) : 'never'}`,
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const active = all.find((s) => s.id === activeKey) || null;
  const isSelf = !!active && !!user && active.id === user.id;

  return (
    <>
      <HmsMasterDetail
        listId="admin-staff"
        title="Staff & logins"
        description="Real login accounts on the server: who can sign in, with which role, in which departments."
        total={all.length}
        rows={rows}
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search name, email, role or department"
        pills={[
          { key: 'active', label: 'Active', count: counts.active },
          { key: 'change', label: 'Temporary password', count: counts.change, tone: counts.change ? 'amber' : undefined },
          { key: 'nodept', label: 'Admin without department', count: counts.noDept, tone: counts.noDept ? 'red' : undefined },
          { key: 'inactive', label: 'Deactivated', count: counts.inactive },
          { key: 'all', label: 'All', count: all.length },
        ]}
        activePill={pill}
        onPill={setPill}
        selectedKey={activeKey}
        onSelect={setSelected}
        primaryLabel="edit"
        onPrimary={(k) => {
          const s = all.find((x) => x.id === k);
          if (s) setDialog({ kind: 'edit', staff: s });
        }}
        headerAction={
          <HmsButton icon={UserPlus} shortcut="Alt+N" onClick={() => setDialog({ kind: 'add' })}>
            Add login
          </HmsButton>
        }
        detailLabel="Staff login"
        {...(v2 ? { layout: 'table' as const, tableHeaders: { title: 'Name', metaLeft: 'Departments', metaRight: 'Last sign-in', badge: 'Status' } } : {})}
        emptyText={staff === null ? (failed ? 'Staff logins could not be loaded from the server.' : 'Loading staff logins…') : 'Nothing matches this search or filter.'}
        renderDetail={() =>
          !active ? (
            <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>
          ) : (
            <>
              <HmsDetailHeader
                avatar={initials(active)}
                title={active.name}
                badge={!active.active ? tag('gray', 'DEACTIVATED') : tag('blue', v2 ? active.roleLabel : active.roleLabel.toUpperCase())}
                subtitle={`${active.username} · ${active.email || 'no email'}${isSelf ? ' · this is you' : ''}`}
                actions={
                  <HmsButton variant="secondary" icon={Pencil} onClick={() => setDialog({ kind: 'edit', staff: active })}>
                    Edit
                  </HmsButton>
                }
              />
              <HmsStatStrip
                items={[
                  { label: 'Status', value: active.active ? 'Active' : 'Deactivated', tone: active.active ? 'green' : 'default' },
                  { label: 'Password', value: active.mustChangePassword ? 'Temporary' : 'Set by user', tone: active.mustChangePassword ? 'amber' : 'default' },
                  { label: 'Departments', value: active.departments.length },
                  { label: 'Last sign-in', value: active.lastLogin ? when(active.lastLogin).split(',')[0] : 'Never' },
                ]}
              />
              <HmsDetailBody>
                {active.mustChangePassword && active.active && (
                  <HmsNotice tone="amber">This person still has a temporary password and will be asked to choose their own at the next sign-in.</HmsNotice>
                )}
                {active.role === RoleType.DEPARTMENT_ADMIN && !active.departments.length && active.active && (
                  <HmsNotice tone="red">A Department Admin has admin rights only in departments they are assigned to. Assign a department.</HmsNotice>
                )}
                <HmsSection
                  title="Departments"
                  right={
                    active.active ? (
                      <HmsButton size="sm" variant="secondary" icon={Building2} onClick={() => setDialog({ kind: 'assign', staff: active })}>
                        Assign department
                      </HmsButton>
                    ) : undefined
                  }
                >
                  {active.departments.length ? (
                    active.departments.map((d, i) => (
                      <HmsRow
                        key={d.code}
                        label={`${d.name} (${d.code})`}
                        hint={`${d.jobLabel ? `${d.jobLabel} · ` : ''}Since ${when(d.since)}${d.assignedBy ? ` · by ${d.assignedBy}` : ''}`}
                        value={
                          <span style={{ display: 'inline-flex', gap: '6px' }}>
                            {d.jobOptions.length > 0 && (d.jobOptions.length > 1 || d.job !== d.jobOptions[0].job) && (
                              <HmsButton size="sm" variant="ghost" aria-label={`Change job in ${d.code}`} onClick={() => setDialog({ kind: 'job', staff: active, dept: d })}>
                                Change job
                              </HmsButton>
                            )}
                            <HmsButton size="sm" variant="ghost" icon={X} aria-label={`End ${d.code} assignment`} title={`End ${d.code} assignment`} onClick={() => setDialog({ kind: 'end', staff: active, dept: d })}>
                              End
                            </HmsButton>
                          </span>
                        }
                        last={i === active.departments.length - 1}
                      />
                    ))
                  ) : (
                    <HmsRow label="No department assignments" value="—" last />
                  )}
                </HmsSection>
                {active.role === RoleType.DOCTOR_ASSISTANT && (() => {
                  // 20 Nov 2026: the doctors this assistant works for (OPD chamber desk + IPD round notes for co-sign)
                  const links = active.assistsDoctors || [];
                  const current = links.filter((l) => l.active);
                  const ended = links.filter((l) => !l.active);
                  return (
                    <HmsSection
                      title="Assists doctors"
                      right={active.active ? (
                        <HmsButton size="sm" variant="secondary" icon={Stethoscope} onClick={() => setDialog({ kind: 'link-doctor', staff: active })}>
                          Link doctor
                        </HmsButton>
                      ) : undefined}
                    >
                      {!current.length && <HmsRow label="Not linked to any doctor" hint="Until linked, this assistant cannot open any doctor's OPD desk or inpatients." value="—" last={!ended.length} />}
                      {current.map((l, i) => (
                        <HmsRow key={l.doctorId} label={`Dr. ${l.name.replace(/^Dr\.?\s*/i, '')}`}
                          hint={`${l.department ? `${l.department} · ` : ''}Linked ${when(l.since)} · OPD desk and IPD round notes`}
                          value={
                            <HmsButton size="sm" variant="ghost" icon={X} aria-label={`End link to ${l.name}`} onClick={() => setDialog({ kind: 'end-doctor', staff: active, doctor: l })}>
                              End
                            </HmsButton>
                          }
                          last={i === current.length - 1 && !ended.length} />
                      ))}
                      {ended.map((l, i) => (
                        <HmsRow key={l.doctorId} label={<span style={{ color: '#9ca3af' }}>Dr. {l.name.replace(/^Dr\.?\s*/i, '')}</span>}
                          hint="Link ended (the audit trail records who ended it and why)" value={<span style={{ color: '#9ca3af' }}>Ended</span>}
                          last={i === ended.length - 1} />
                      ))}
                    </HmsSection>
                  );
                })()}
                <HmsSection title="Account">
                  <HmsRow label="Role" value={active.roleLabel} />
                  <HmsRow label="Username" value={active.username} />
                  <HmsRow label="Email" value={active.email || '—'} />
                  <HmsRow label="Phone" value={active.phone || '—'} />
                  <HmsRow label="Login created" value={when(active.joined)} />
                  <HmsRow label="Password last changed by the user" value={active.passwordChangedAt ? when(active.passwordChangedAt) : 'Not yet'} last />
                </HmsSection>
                {active.doctorProfile && (
                  <>
                  <HmsSection title="Doctor profile">
                    <HmsRow label="Medical licence" value={active.doctorProfile.licenseNumber || '—'} />
                    <HmsRow label="Qualification" value={active.doctorProfile.qualification || '—'} />
                    <HmsRow label="Main specialty" value={active.doctorProfile.department || '—'} last={!active.doctorProfile.clinics.length} />
                    {active.doctorProfile.clinics.map((c, i) => (
                      <HmsRow key={c.code} label={`Clinic · ${c.name}`} hint="Fee charged at the OPD desk for this clinic" value={format(c.fee)}
                        last={i === active.doctorProfile!.clinics.length - 1} />
                    ))}
                  </HmsSection>
                  <HmsComingSoon title="Prescription header" items={['Qualification and medical licence printed on every prescription']} note="Printed on every prescription." />
                  </>
                )}
              </HmsDetailBody>
              <HmsDetailFooter>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <HmsButton variant="secondary" icon={KeyRound} block disabled={!active.active} onClick={() => setDialog({ kind: 'reason', staff: active, action: 'reset-password' })}>
                    Reset password
                  </HmsButton>
                  {active.active ? (
                    <HmsButton variant="danger" icon={UserX} block disabled={isSelf} title={isSelf ? 'You cannot deactivate your own login' : undefined} onClick={() => setDialog({ kind: 'reason', staff: active, action: 'deactivate' })}>
                      Deactivate login
                    </HmsButton>
                  ) : (
                    <HmsButton variant="secondary" icon={UserCheck} block onClick={() => setDialog({ kind: 'reason', staff: active, action: 'reactivate' })}>
                      Reactivate login
                    </HmsButton>
                  )}
                </div>
              </HmsDetailFooter>
            </>
          )
        }
      />

      {dialog?.kind === 'add' && (
        <StaffFormDialog
          dept={dialog.dept}
          onClose={() => setDialog(null)}
          onSave={async (input) => {
            const r = await staffService.create(input as NewStaffInput);
            applied(r.staff);
            setPill('active');
            setDialog({ kind: 'password', staff: r.staff, password: r.temporaryPassword || '', isNew: true });
          }}
        />
      )}
      {dialog?.kind === 'edit' && (
        <StaffFormDialog
          existing={dialog.staff}
          isSelf={!!user && dialog.staff.id === user.id}
          onClose={() => setDialog(null)}
          onSave={async (input) => {
            const r = await staffService.update(dialog.staff.id, input);
            applied(r.staff);
            notify(`${r.staff.name} updated.`);
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === 'reason' && (
        <ReasonDialog
          title={dialog.action === 'deactivate' ? `Deactivate ${dialog.staff.name}` : dialog.action === 'reactivate' ? `Reactivate ${dialog.staff.name}` : `Reset password for ${dialog.staff.name}`}
          description={
            dialog.action === 'deactivate'
              ? 'They can no longer sign in, and their department assignments end. The login and its history are kept.'
              : dialog.action === 'reactivate'
                ? 'They can sign in again. Department assignments are not restored automatically.'
                : 'A new temporary password is created and shown once. They must choose their own at the next sign-in.'
          }
          confirm={dialog.action === 'deactivate' ? 'Deactivate' : dialog.action === 'reactivate' ? 'Reactivate' : 'Reset password'}
          danger={dialog.action === 'deactivate'}
          onClose={() => setDialog(null)}
          onConfirm={async (reason) => {
            const r = await staffService.action(dialog.staff.id, dialog.action, reason);
            applied(r.staff);
            if (dialog.action === 'reset-password') setDialog({ kind: 'password', staff: r.staff, password: r.temporaryPassword || '', isNew: false });
            else {
              notify(`${r.staff.name} ${dialog.action === 'deactivate' ? 'deactivated' : 'reactivated'}.`);
              setDialog(null);
            }
          }}
        />
      )}
      {dialog?.kind === 'assign' && (
        <AssignDialog
          staff={dialog.staff}
          departments={departments.filter((d) => d.active && !dialog.staff.departments.some((x) => x.code === d.code))}
          onClose={() => setDialog(null)}
          onConfirm={async (code, reason, job) => {
            const r = await staffService.assign(dialog.staff.id, code, reason, job);
            applied(r.staff);
            notify(`${r.staff.name} assigned to ${code}.`);
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === 'job' && (
        <JobDialog
          staff={dialog.staff}
          dept={dialog.dept}
          onClose={() => setDialog(null)}
          onConfirm={async (job, reason) => {
            const r = await staffService.setJob(dialog.staff.id, dialog.dept.code, job, reason);
            applied(r.staff);
            notify(`${r.staff.name}: job in ${dialog.dept.code} changed.`);
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === 'end' && (
        <ReasonDialog
          title={`End ${dialog.dept.name} assignment`}
          description={`${dialog.staff.name} loses any department-scoped rights in ${dialog.dept.name}. The history is kept.`}
          confirm="End assignment"
          danger
          onClose={() => setDialog(null)}
          onConfirm={async (reason) => {
            const r = await staffService.endAssignment(dialog.staff.id, dialog.dept.code, reason);
            applied(r.staff);
            notify(`${dialog.dept.code} assignment ended.`);
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === 'link-doctor' && (
        <LinkDoctorDialog
          staff={dialog.staff}
          doctors={all.filter((s) => s.active && (s.role === RoleType.DOCTOR || s.role === RoleType.SURGEON)
            && !(dialog.staff.assistsDoctors || []).some((l) => l.active && l.doctorId === s.id))}
          onClose={() => setDialog(null)}
          onConfirm={async (doctorId, reason) => {
            const r = await staffService.linkDoctor(dialog.staff.id, doctorId, reason);
            applied(r.staff);
            notify(`${r.staff.name} linked to the doctor.`);
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === 'end-doctor' && (
        <ReasonDialog
          title={`End link to ${dialog.doctor.name}`}
          description={`${dialog.staff.name} can no longer work this doctor's OPD desk or write round notes for them. The history is kept.`}
          confirm="End link"
          danger
          onClose={() => setDialog(null)}
          onConfirm={async (reason) => {
            const r = await staffService.endDoctorLink(dialog.staff.id, dialog.doctor.doctorId, reason);
            applied(r.staff);
            notify(`Link to ${dialog.doctor.name} ended.`);
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === 'password' && <PasswordDialog staff={dialog.staff} password={dialog.password} isNew={dialog.isNew} onClose={() => setDialog(null)} />}
    </>
  );
};

/** Wraps a save: shows the server's refusal in the dialog instead of a fake success. */
const useSave = () => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(serverError(e, fallback));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
};

const StaffFormDialog: React.FC<{
  existing?: StaffLogin;
  isSelf?: boolean;
  /** New login posted to this department in the same step (a template department offers only its roles switched on) */
  dept?: AdminDeptRow;
  onClose: () => void;
  onSave: (input: Partial<NewStaffInput>) => Promise<void>;
}> = ({ existing, isSelf, dept, onClose, onSave }) => {
  const roleOptions = dept?.roles ? ROLE_OPTIONS.filter((r) => dept.roles!.includes(r)) : ROLE_OPTIONS;
  const [f, setF] = useState({
    firstName: existing?.firstName || '',
    lastName: existing?.lastName || '',
    email: existing?.email || '',
    username: existing?.username || '',
    phone: existing?.phone || '',
    role: existing?.role || '',   // a new login's role is chosen, never assumed (gap §30.11 HA3)
    licenseNumber: '',
    qualification: '',
    specialty: '',
  });
  const { busy, error, setError, run } = useSave();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = () => {
    if (!f.firstName.trim() || !f.email.trim()) return setError('First name and email are required.');
    if (!f.role) return setError('Choose a role.');
    if (!existing && f.role === RoleType.DOCTOR && !f.licenseNumber.trim()) return setError('A doctor needs a medical licence number.');
    const input: Partial<NewStaffInput> = existing
      ? { firstName: f.firstName, lastName: f.lastName, email: f.email, phone: f.phone, ...(isSelf || f.role === existing.role ? {} : { role: f.role }) }
      : { ...f, ...(dept ? { department: dept.code } : {}) };
    void run(() => onSave(input), 'The login could not be saved.');
  };
  return (
    <HmsModal
      title={existing ? `Edit ${existing.name}` : dept ? `Add staff to ${dept.name}` : 'Add staff login'}
      description={existing ? 'Changes are saved on the server and recorded in the audit trail.'
        : `Creates a real login${dept ? ` and posts it to ${dept.name}` : ''}. A temporary password is shown once after saving; HR completes the person's record.`}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <HmsButton variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </HmsButton>
          <HmsButton onClick={submit} disabled={busy}>
            {busy ? 'Saving…' : existing ? 'Save changes' : 'Create login'}
          </HmsButton>
        </>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
        <HmsField label="First name" required htmlFor="sf-first">
          <input id="sf-first" style={INPUT} value={f.firstName} onChange={set('firstName')} />
        </HmsField>
        <HmsField label="Last name" htmlFor="sf-last">
          <input id="sf-last" style={INPUT} value={f.lastName} onChange={set('lastName')} />
        </HmsField>
        <HmsField label="Email" required htmlFor="sf-email">
          <input id="sf-email" type="email" style={INPUT} value={f.email} onChange={set('email')} />
        </HmsField>
        <HmsField label="Username" hint={existing ? 'Cannot be changed' : 'Leave blank to use the part of the email before @'} htmlFor="sf-user">
          <input id="sf-user" style={INPUT} value={f.username} onChange={set('username')} disabled={!!existing} />
        </HmsField>
        <HmsField label="Phone" htmlFor="sf-phone">
          <input id="sf-phone" style={INPUT} value={f.phone} onChange={set('phone')} />
        </HmsField>
        <HmsField label="Role" required hint={isSelf ? 'You cannot change your own role' : undefined} htmlFor="sf-role">
          <select id="sf-role" style={INPUT} value={f.role} onChange={set('role')} disabled={isSelf}>
            {!existing && <option value="">Choose…</option>}
            {(existing ? ROLE_OPTIONS : roleOptions).map((r) => (
              <option key={r} value={r}>
                {roleName(r)}
              </option>
            ))}
          </select>
        </HmsField>
        {!existing && f.role === RoleType.DOCTOR && (
          <>
            <HmsField label="Medical licence number" required htmlFor="sf-lic">
              <input id="sf-lic" style={INPUT} value={f.licenseNumber} onChange={set('licenseNumber')} />
            </HmsField>
            <HmsField label="Qualification" htmlFor="sf-qual">
              <input id="sf-qual" style={INPUT} value={f.qualification} onChange={set('qualification')} />
            </HmsField>
            <HmsField label="Specialty" htmlFor="sf-spec">
              <input id="sf-spec" style={INPUT} value={f.specialty} onChange={set('specialty')} />
            </HmsField>
          </>
        )}
      </div>
      {error && (
        <div style={{ marginTop: '16px' }}>
          <HmsNotice tone="red">{error}</HmsNotice>
        </div>
      )}
    </HmsModal>
  );
};

const ReasonDialog: React.FC<{
  title: string;
  description: string;
  confirm: string;
  danger?: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}> = ({ title, description, confirm, danger, onClose, onConfirm }) => {
  const [reason, setReason] = useState('');
  const { busy, error, setError, run } = useSave();
  const submit = () => {
    if (reason.trim().length < 5) return setError('Give a reason (at least 5 characters).');
    void run(() => onConfirm(reason.trim()), 'The change could not be saved.');
  };
  return (
    <HmsModal
      title={title}
      description={description}
      onClose={onClose}
      busy={busy}
      width={480}
      footer={
        <>
          <HmsButton variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </HmsButton>
          <HmsButton variant={danger ? 'danger' : 'primary'} onClick={submit} disabled={busy}>
            {busy ? 'Saving…' : confirm}
          </HmsButton>
        </>
      }
    >
      <HmsField label="Reason" required hint="Recorded in the audit trail." htmlFor="reason-text">
        <textarea id="reason-text" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} />
      </HmsField>
      {error && (
        <div style={{ marginTop: '12px' }}>
          <HmsNotice tone="red">{error}</HmsNotice>
        </div>
      )}
    </HmsModal>
  );
};

/** Doctor-access Phase 3: change what someone does in a department they are already posted to. */
const JobDialog: React.FC<{
  staff: StaffLogin;
  dept: StaffLogin['departments'][number];
  onClose: () => void;
  onConfirm: (job: string, reason: string) => Promise<void>;
}> = ({ staff, dept, onClose, onConfirm }) => {
  const [job, setJob] = useState('');   // chosen (gap §30.11 HA3)
  const [reason, setReason] = useState('');
  const { busy, error, setError, run } = useSave();
  const submit = () => {
    if (!job || job === dept.job) return setError('Choose a different job.');
    if (reason.trim().length < 5) return setError('Give a reason (at least 5 characters).');
    void run(() => onConfirm(job, reason.trim()), 'The job could not be changed.');
  };
  return (
    <HmsModal
      title={`${staff.name}: job in ${dept.name}`}
      description={`Now: ${dept.jobLabel || 'no job'}. Their role (${staff.roleLabel}) stays the same; the job decides what they may do in this department only.`}
      onClose={onClose}
      busy={busy}
      width={480}
      footer={
        <>
          <HmsButton variant="secondary" onClick={onClose} disabled={busy}>Cancel</HmsButton>
          <HmsButton onClick={submit} disabled={busy}>{busy ? 'Saving…' : 'Change job'}</HmsButton>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <HmsField label="New job" required htmlFor="job-new">
          <select id="job-new" style={INPUT} value={job} onChange={(e) => setJob(e.target.value)}>
            <option value="">Choose…</option>
            {dept.jobOptions.map((o) => <option key={o.job} value={o.job}>{o.label}{o.job === dept.job ? ' (now)' : ''}</option>)}
          </select>
        </HmsField>
        <HmsField label="Reason" required hint="Recorded in the audit trail." htmlFor="job-reason">
          <textarea id="job-reason" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} />
        </HmsField>
      </div>
      {error && (
        <div style={{ marginTop: '12px' }}>
          <HmsNotice tone="red">{error}</HmsNotice>
        </div>
      )}
    </HmsModal>
  );
};

const AssignDialog: React.FC<{
  staff: StaffLogin;
  departments: AdminDeptRow[];
  onClose: () => void;
  onConfirm: (code: string, reason: string, job: string) => Promise<void>;
}> = ({ staff, departments, onClose, onConfirm }) => {
  const [code, setCode] = useState('');   // chosen (gap §30.11 HA3)
  const [reason, setReason] = useState('');
  const [job, setJob] = useState('');
  // doctor-access Phase 3: the jobs this person's role may hold in the chosen department ('' = the usual one, chosen by the server)
  const jobs = (departments.find((d) => d.code === code)?.jobs || []).filter((j) => j.roles.includes(staff.role));
  const { busy, error, setError, run } = useSave();
  const submit = () => {
    if (!code) return setError('Choose a department.');
    if (reason.trim().length < 5) return setError('Give a reason (at least 5 characters).');
    void run(() => onConfirm(code, reason.trim(), job), 'The assignment could not be saved.');
  };
  return (
    <HmsModal
      title={`Assign ${staff.name} to a department`}
      description={staff.role === RoleType.DEPARTMENT_ADMIN ? 'A Department Admin gets admin rights only in the departments assigned here.' : 'Records which department this person works in.'}
      onClose={onClose}
      busy={busy}
      width={480}
      footer={
        <>
          <HmsButton variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </HmsButton>
          <HmsButton onClick={submit} disabled={busy || !departments.length}>
            {busy ? 'Saving…' : 'Assign'}
          </HmsButton>
        </>
      }
    >
      {departments.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <HmsField label="Department" required htmlFor="assign-dept">
            <select id="assign-dept" style={INPUT} value={code} onChange={(e) => { setCode(e.target.value); setJob(''); }}>
              <option value="">Choose…</option>
              {departments.map((d) => (
                <option key={d.code} value={d.code}>
                  {d.name} ({d.code})
                </option>
              ))}
            </select>
          </HmsField>
          {jobs.length > 0 && (
            <HmsField label="Job in this department" hint="What they do here. Only an Operating surgeon job lets a Doctor act as a surgeon in the OT; a Visiting consultant sees only their own patients." htmlFor="assign-job">
              <select id="assign-job" style={INPUT} value={job} onChange={(e) => setJob(e.target.value)}>
                <option value="">Usual for a {staff.roleLabel}</option>
                {jobs.map((j) => <option key={j.job} value={j.job}>{j.label}</option>)}
              </select>
            </HmsField>
          )}
          <HmsField label="Reason" required hint="Recorded in the audit trail." htmlFor="assign-reason">
            <textarea id="assign-reason" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} />
          </HmsField>
        </div>
      ) : (
        <HmsNotice tone="blue">This person is already assigned to every active department.</HmsNotice>
      )}
      {error && (
        <div style={{ marginTop: '12px' }}>
          <HmsNotice tone="red">{error}</HmsNotice>
        </div>
      )}
    </HmsModal>
  );
};

/** Link a Doctor Assistant to one of the active doctors (20 Nov 2026). */
const LinkDoctorDialog: React.FC<{
  staff: StaffLogin;
  doctors: StaffLogin[];
  onClose: () => void;
  onConfirm: (doctorId: string, reason: string) => Promise<void>;
}> = ({ staff, doctors, onClose, onConfirm }) => {
  const [doctor, setDoctor] = useState('');   // chosen (gap §30.11 HA3)
  const [reason, setReason] = useState('');
  const { busy, error, setError, run } = useSave();
  const submit = () => {
    if (!doctor) return setError('Choose a doctor.');
    if (reason.trim().length < 5) return setError('Give a reason (at least 5 characters).');
    void run(() => onConfirm(doctor, reason.trim()), 'The link could not be saved.');
  };
  return (
    <HmsModal
      title={`Link ${staff.name} to a doctor`}
      description="The assistant can then run this doctor's OPD chamber desk and write IPD round notes for the doctor to co-sign. They cannot order medicines or tests."
      onClose={onClose}
      busy={busy}
      width={480}
      footer={
        <>
          <HmsButton variant="secondary" onClick={onClose} disabled={busy}>Cancel</HmsButton>
          <HmsButton onClick={submit} disabled={busy || !doctors.length}>{busy ? 'Saving…' : 'Link doctor'}</HmsButton>
        </>
      }
    >
      {doctors.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <HmsField label="Doctor" required htmlFor="link-doctor">
            <select id="link-doctor" style={INPUT} value={doctor} onChange={(e) => setDoctor(e.target.value)}>
              <option value="">Choose…</option>
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}{d.doctorProfile?.department ? ` · ${d.doctorProfile.department}` : ''}
                </option>
              ))}
            </select>
          </HmsField>
          <HmsField label="Reason" required hint="Recorded in the audit trail." htmlFor="link-reason">
            <textarea id="link-reason" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} />
          </HmsField>
        </div>
      ) : (
        <HmsNotice tone="blue">There is no other active doctor to link. Add a Doctor login first.</HmsNotice>
      )}
      {error && (
        <div style={{ marginTop: '12px' }}>
          <HmsNotice tone="red">{error}</HmsNotice>
        </div>
      )}
    </HmsModal>
  );
};

const PasswordDialog: React.FC<{ staff: StaffLogin; password: string; isNew: boolean; onClose: () => void }> = ({ staff, password, isNew, onClose }) => {
  const [copied, setCopied] = useState(false);
  return (
    <HmsModal
      title={isNew ? 'Login created' : 'Password reset'}
      description={password ? 'This temporary password is shown only once. Give it to the person directly; they must change it at their first sign-in.'
        : "The HR Admin issues this person's temporary password (finance and payroll logins). Ask the HR Admin to hand it over."}
      onClose={onClose}
      width={480}
      footer={<HmsButton onClick={onClose}>Done</HmsButton>}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <HmsRow label="Name" value={staff.name} />
        <HmsRow label="Sign in with" value={staff.email || staff.username} />
        {password && <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <code style={{ flex: 1, fontSize: '18px', fontWeight: 700, letterSpacing: '0.04em', padding: '10px 14px', background: '#F8FAFC', border: '1px solid #E5E7EB', borderRadius: '10px' }}>
            {password}
          </code>
          <HmsButton
            variant="secondary"
            icon={Copy}
            onClick={() => {
              void navigator.clipboard?.writeText(password).then(() => setCopied(true));
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </HmsButton>
        </div>}
      </div>
    </HmsModal>
  );
};
