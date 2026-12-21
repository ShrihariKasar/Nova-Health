// Hospital Admin · Joining requests (HMS bible 19.6). Department admins ask for a new joiner's login; the Hospital
// Admin approves (the login is created with a temporary password, shown once here, changed at first sign-in; the
// person is posted to the department with their details) or rejects with a reason. Never your own request.
// Sign-in plan Task 7 (docs/HEALTHRAY_GAP.md section 27): a person can also ask for access themselves from the sign-in
// page; that request has no department or role yet ("Asked by themselves"), so approving it asks for both. Requests
// from a department admin look and work exactly as before.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, UserPlus, X } from 'lucide-react';
import {
  HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal, HmsNotice,
  HmsRow, HmsSection, HmsStatStrip, HmsStatusPill, TEXTAREA, initialsOf, resolveActiveKey,
} from '../../../components/hms';
import type { HmsListRow, HmsTone } from '../../../components/hms';
import { SHIFT_LABEL, serverMessage, staffRosterService } from '../../../services/staffRosterService';
import type { JoiningRequest } from '../../../services/staffRosterService';
import { SelfJoinChoice } from '../../../components/staff/SelfJoinChoice';
import { EMPTY_SELF_PICK, selfPickReady } from '../../../components/staff/selfJoin';
import type { SelfJoinPick } from '../../../components/staff/selfJoin';
import { haJoiningSource } from '../haRules';
import { useHaTag } from '../useHaTag';

type Notify = (message: string, tone?: 'success' | 'error') => void;
const TONE: Record<string, HmsTone> = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red', WITHDRAWN: 'gray' };

const DecideDialog: React.FC<{ j: JoiningRequest; approve: boolean; onClose: () => void; onDone: (m: string) => void }> = ({ j, approve, onClose, onDone }) => {
  const [note, setNote] = useState('');
  const choose = approve && j.source === 'SELF';   // a self-asked joiner: the Hospital Admin picks department and role
  // Step 19: only the departments and roles the server accepts for a self-asked joiner (never an admin or finance role)
  const [pick, setPick] = useState<SelfJoinPick>(EMPTY_SELF_PICK);
  const deptName = j.selfRoles.find((d) => d.department === pick.departmentCode)?.departmentName || pick.departmentCode;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [temp, setTemp] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await staffRosterService.decideJoining(j.id, approve, note.trim(), choose ? pick : undefined);
      if (approve) {
        setTemp(r.temporaryPassword);
        onDone(`${j.name}'s login created and posted to ${choose ? deptName : j.departmentName}.`
          + (r.passwordHandover ? " The HR Admin issues this person's temporary password (finance and payroll logins). Ask the HR Admin to hand it over." : ''));
        if (!r.temporaryPassword) onClose();
      } else {
        onDone(`Request for ${j.name} rejected.`);
        onClose();
      }
    } catch (e) {
      setError(serverMessage(e, 'Not saved.'));
    } finally {
      setBusy(false);
    }
  };
  if (temp) {
    return (
      <HmsModal title={`Login created · ${j.name}`} onClose={onClose}
        description="Give this temporary password to the new joiner privately. It is shown only now; they must change it at first sign-in."
        footer={<HmsButton variant="primary" onClick={onClose}>Done</HmsButton>}>
        <HmsSection title="Sign-in details">
          <HmsRow label="Username / email" value={j.email} />
          <HmsRow label="Temporary password" value={<span style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <code style={{ fontSize: '15px', fontWeight: 700 }}>{temp}</code>
            <HmsButton size="sm" icon={Copy} aria-label="Copy password" title="Copy" onClick={() => void navigator.clipboard?.writeText(temp)} />
          </span>} last />
        </HmsSection>
      </HmsModal>
    );
  }
  return (
    <HmsModal title={`${approve ? 'Approve' : 'Reject'} · ${j.name}`} onClose={onClose} busy={busy}
      description={choose ? 'They asked for access themselves. Choose their department and role: approving creates the login, posts them there and carries their details over.'
        : approve ? `Creates the login (${j.roleLabel}), posts them to ${j.departmentName} and carries their details over.` : j.source === 'SELF' ? 'Say why. It is kept with the request.' : 'Say why, so the department admin can act on it.'}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Back</HmsButton><HmsButton variant={approve ? 'primary' : 'danger'} icon={approve ? Check : X} onClick={() => void submit()} disabled={busy || (!approve && note.trim().length < 5) || (choose && !selfPickReady(pick))}>{busy ? 'Saving…' : approve ? 'Approve and create login' : 'Reject'}</HmsButton></>}>
      {choose && <SelfJoinChoice choices={j.selfRoles} value={pick} onChange={setPick} designation={j.designation} idPrefix="jd" />}
      <HmsField label={approve ? 'Note' : 'Reason'} htmlFor="jd-note" required={!approve} hint={approve ? 'Optional, e.g. offer letter reference' : 'At least 5 characters'}>
        <textarea id="jd-note" style={TEXTAREA} value={note} onChange={(e) => setNote(e.target.value)} />
      </HmsField>
      {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px', marginTop: '10px' }}>{error}</div>}
    </HmsModal>
  );
};

const PILLS = ['PENDING', 'APPROVED', 'REJECTED', 'all'];

export const AdminJoiningRequestsView: React.FC<{ notify: Notify; initialFilter?: string }> = ({ notify, initialFilter }) => {
  const { v2, tag } = useHaTag();
  const [rows0, setRows0] = useState<JoiningRequest[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(v2 && initialFilter && PILLS.includes(initialFilter) ? initialFilter : 'PENDING');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ j: JoiningRequest; approve: boolean } | null>(null);
  const load = useCallback(() => staffRosterService.joiningRequests().then(setRows0).catch((e) => setError(serverMessage(e, 'Requests could not be loaded.'))), []);
  useEffect(() => { void load(); }, [load]);
  const all = rows0 || [];
  const count = (st: string) => all.filter((j) => j.status === st).length;
  const q = search.trim().toLowerCase();
  const shown = all.filter((j) => (pill === 'all' || j.status === pill) && (!q || [j.name, j.email, j.roleLabel, j.departmentName, j.raisedBy].some((v) => (v || '').toLowerCase().includes(q))));
  const self = (x: JoiningRequest) => haJoiningSource(x.source);
  const rows: HmsListRow[] = shown.map((j) => ({
    key: j.id, title: j.name, badge: tag(TONE[j.status] || 'gray', v2 ? j.status : j.status === 'PENDING' ? 'Pending' : j.status.toLowerCase()),
    sub: self(j) ? `${j.designation || 'Work not given'} · ${j.departmentName || 'Department not chosen yet'}` : `${j.roleLabel} · ${j.departmentName}`,
    metaLeft: self(j) ? <HmsStatusPill {...self(j)!} /> : `By ${j.raisedBy || '—'}`, metaRight: new Date(j.raisedAt).toLocaleDateString('en-IN'),
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const j = shown.find((x) => x.id === activeKey) || null;
  if (error && !rows0) return <HmsNotice tone="red">{error}</HmsNotice>;
  return (
    <>
      <HmsMasterDetail
        listId="ha-joining" title="Joining requests" total={all.length} rows={rows} search={search} onSearch={setSearch}
        description="New joiners requested by department admins. Approving creates the login with a temporary password and posts them to the department."
        searchPlaceholder="Search name, email, role, department or requester"
        pills={[{ key: 'PENDING', label: 'Waiting', count: count('PENDING'), tone: count('PENDING') ? 'amber' : undefined }, { key: 'APPROVED', label: 'Approved', count: count('APPROVED') },
          { key: 'REJECTED', label: 'Rejected', count: count('REJECTED') }, { key: 'all', label: 'All', count: all.length }]}
        activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
        primaryLabel="approve" onPrimary={(k) => { const x = shown.find((y) => y.id === k); if (x?.status === 'PENDING') setDialog({ j: x, approve: true }); }}
        {...(v2 ? { layout: 'table' as const, tableHeaders: { title: 'New joiner', metaLeft: 'Requested by', metaRight: 'Requested on', badge: 'Status' } } : {})}
        detailLabel="Joining request" emptyText={rows0 === null ? 'Loading…' : 'No request here.'}
        renderDetail={() => {
          if (!j) return <HmsEmpty>No joining request waits for you.</HmsEmpty>;
          return (
            <>
              <HmsDetailHeader avatar={initialsOf(j.name)} title={j.name} badge={tag(TONE[j.status] || 'gray', j.status)}
                subtitle={self(j) ? `${j.designation || 'Work not given'} · ${j.departmentName || 'Department not chosen yet'}` : `${j.roleLabel}${j.designation ? ` · ${j.designation}` : ''} · ${j.departmentName}`} />
              <HmsStatStrip items={[
                { label: 'Requested by', value: self(j) ? 'Themselves' : j.raisedBy || '—', note: new Date(j.raisedAt).toLocaleDateString('en-IN') },
                { label: 'Joining', value: j.joiningDate || '—' },
                { label: 'Shift', value: j.defaultShift ? SHIFT_LABEL[j.defaultShift] : '—' },
                { label: 'Area', value: j.workArea || '—' },
              ]} />
              <HmsDetailBody>
                {self(j) && j.status === 'PENDING' && <HmsNotice tone="blue">They asked for access from the sign-in page. Check who they are before approving; you choose their department and role.</HmsNotice>}
                {j.status === 'APPROVED' && <HmsNotice tone="green">Approved by {j.decidedBy}: login created.</HmsNotice>}
                {j.status === 'REJECTED' && <HmsNotice tone="red">Rejected by {j.decidedBy}: {j.decisionNote}</HmsNotice>}
                <HmsSection title="New joiner">
                  <HmsRow label="Email (login)" value={j.email} />
                  <HmsRow label="Phone" value={j.phone || '—'} />
                  <HmsRow label="Employee code" value={j.employeeCode || '—'} />
                  <HmsRow label="Qualification" value={j.qualification || '—'} />
                  <HmsRow label="Emergency contact" value={j.emergencyContact || '—'} />
                  <HmsRow label="Note" value={j.note || '—'} last />
                </HmsSection>
              </HmsDetailBody>
              {j.status === 'PENDING' && (
                <HmsDetailFooter>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', width: '100%' }}>
                    <HmsButton variant="primary" block icon={UserPlus} onClick={() => setDialog({ j, approve: true })}>Approve and create login</HmsButton>
                    <HmsButton variant="danger" block icon={X} onClick={() => setDialog({ j, approve: false })}>Reject</HmsButton>
                  </div>
                </HmsDetailFooter>
              )}
            </>
          );
        }}
      />
      {dialog && <DecideDialog j={dialog.j} approve={dialog.approve} onClose={() => { setDialog(null); void load(); }} onDone={notify} />}
    </>
  );
};

export default AdminJoiningRequestsView;
