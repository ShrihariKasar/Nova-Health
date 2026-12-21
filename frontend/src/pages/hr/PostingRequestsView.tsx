// HR · Posting requests (doctor-access plan, Phase 5; decided 6 Nov 2026). HR Admin and HR Executive ask for a new
// posting, a change of job or the end of a posting; the Hospital Admin decides in the approvals inbox. Approved with a
// future from-date, the change is applied on that day. The server checks every rule (access_requests.py).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, Send, Undo2 } from 'lucide-react';
import {
  HmsBadge, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal, HmsNotice, HmsRow, HmsSection,
  HmsStatStrip, INPUT, TEXTAREA, resolveActiveKey,
} from '../../components/hms';
import type { HmsListRow, HmsTone } from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { HrTag } from './hrUi';
import { useAuth } from '../../context/AuthContext';
import { accessRequestError, accessRequestService } from '../../services/accessRequestService';
import type { AccessRequest, AccessRequestKind, AccessRequestOptions } from '../../services/accessRequestService';

type Notify = (m: string, tone?: 'success' | 'error') => void;
const COL: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '14px' };
const GRID: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', alignItems: 'start' };
const when = (s?: string | null) => (s ? new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const KINDS: [AccessRequestKind, string][] = [['ASSIGN', 'New posting'], ['CHANGE_JOB', 'Change of job'], ['END', 'End of posting']];

const tone = (r: AccessRequest): HmsTone =>
  r.status === 'PENDING' ? 'amber' : r.status === 'REJECTED' ? 'red' : r.status === 'WITHDRAWN' ? 'gray' : r.applyError ? 'red' : r.scheduled ? 'blue' : 'green';
const stateLabel = (r: AccessRequest) =>
  r.status !== 'APPROVED' ? r.statusLabel : r.applyError ? 'Approved · could not apply' : r.scheduled ? `Approved · from ${when(r.effectiveFrom)}` : 'Approved · in force';

export const PostingRequestsView: React.FC<{ notify: Notify; filter?: string }> = ({ notify, filter }) => {
  const { user } = useAuth();
  // new look (section 24, H3): one table with Waiting / Starting later / All chips and a panel; the form opens in a dialog
  const v2 = useUiPrefs().theme === 'v2';
  const [pill, setPill] = useState(filter || 'all');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [rows, setRows] = useState<AccessRequest[] | null>(null);
  const [options, setOptions] = useState<AccessRequestOptions | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ kind: 'ASSIGN' as AccessRequestKind, userId: '', department: '', job: '', effectiveFrom: '', reason: '' });

  const load = useCallback(() => accessRequestService.list().then((d) => { setRows(d.requests); setOptions(d.options); setError(''); })
    .catch((e) => setError(accessRequestError(e))), []);
  useEffect(() => { void load(); }, [load]);

  const person = options?.staff.find((s) => s.id === f.userId);
  // a new posting: departments they are not in yet; a change of job or an end: their current postings
  const deptChoices = useMemo(() => {
    if (!options || !person) return [];
    const mine = new Set(person.postings.map((p) => p.code));
    return f.kind === 'ASSIGN' ? options.departments.filter((d) => !mine.has(d.code)) : options.departments.filter((d) => mine.has(d.code));
  }, [options, person, f.kind]);
  const dept = options?.departments.find((d) => d.code === f.department);
  const current = person?.postings.find((p) => p.code === f.department);
  const jobChoices = (dept?.jobs || []).filter((j) => person && j.roles.includes(person.role) && (f.kind !== 'CHANGE_JOB' || j.job !== current?.job));
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v, ...(k === 'kind' || k === 'userId' ? { department: '', job: '' } : k === 'department' ? { job: '' } : {}) }));

  const submit = async () => {
    if (!f.userId || !f.department) return setError('Choose the person and the department.');
    if (f.kind === 'CHANGE_JOB' && !f.job) return setError('Choose the new job.');
    if (f.reason.trim().length < 5) return setError('Give the reason (at least 5 characters).');
    setBusy(true);
    try {
      const r = await accessRequestService.raise({ kind: f.kind, userId: f.userId, department: f.department, job: f.job || undefined,
        effectiveFrom: f.effectiveFrom || undefined, reason: f.reason.trim() });
      notify(`${r.kindLabel} for ${r.user.name} sent to the Hospital Admin.`);
      setF({ kind: 'ASSIGN', userId: '', department: '', job: '', effectiveFrom: '', reason: '' });
      setOpen(false);
      await load();
    } catch (e) {
      setError(accessRequestError(e));
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (r: AccessRequest) => {
    try { await accessRequestService.withdraw(r.id); notify('Request withdrawn.'); await load(); } catch (e) { notify(accessRequestError(e), 'error'); }
  };

  const pending = (rows || []).filter((r) => r.status === 'PENDING');
  const scheduled = (rows || []).filter((r) => r.scheduled);
  const mine = (r: AccessRequest) => r.status === 'PENDING' && r.raisedBy === (user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username : '');
  const formBody = (
          <div style={{ ...COL, padding: '14px' }}>
            <div role="group" aria-label="What should change" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {KINDS.map(([k, l]) => (
                <HmsButton key={k} size="sm" variant={f.kind === k ? 'primary' : 'secondary'} onClick={() => set('kind', k)} aria-pressed={f.kind === k}>{l}</HmsButton>
              ))}
            </div>
            <div style={GRID}>
              <HmsField label="Staff member" required htmlFor="pr-user">
                <select id="pr-user" style={INPUT} value={f.userId} onChange={(e) => set('userId', e.target.value)}>
                  <option value="">Choose…</option>
                  {(options?.staff || []).filter((s) => f.kind === 'ASSIGN' || s.postings.length).map((s) => (
                    <option key={s.id} value={s.id}>{s.name} · {s.roleLabel}</option>
                  ))}
                </select>
              </HmsField>
              <HmsField label="Department" required htmlFor="pr-dept" hint={person && !deptChoices.length ? (f.kind === 'ASSIGN' ? 'Already in every department.' : 'Not posted anywhere.') : undefined}>
                <select id="pr-dept" style={INPUT} value={f.department} onChange={(e) => set('department', e.target.value)} disabled={!person}>
                  <option value="">Choose…</option>
                  {deptChoices.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
                </select>
              </HmsField>
              {f.kind !== 'END' && jobChoices.length > 0 && (
                <HmsField label={f.kind === 'CHANGE_JOB' ? 'New job' : 'Job there'} required={f.kind === 'CHANGE_JOB'} htmlFor="pr-job"
                  hint={current?.jobLabel ? `Now: ${current.jobLabel}` : undefined}>
                  <select id="pr-job" style={INPUT} value={f.job} onChange={(e) => set('job', e.target.value)}>
                    {f.kind === 'ASSIGN' && <option value="">Usual for a {person?.roleLabel}</option>}
                    {f.kind === 'CHANGE_JOB' && <option value="">Choose…</option>}
                    {jobChoices.map((j) => <option key={j.job} value={j.job}>{j.label}</option>)}
                  </select>
                </HmsField>
              )}
              <HmsField label="From" htmlFor="pr-from" hint="Leave empty for: as soon as it is approved">
                <input id="pr-from" type="date" style={INPUT} min={new Date().toISOString().slice(0, 10)} value={f.effectiveFrom} onChange={(e) => set('effectiveFrom', e.target.value)} />
              </HmsField>
            </div>
            <HmsField label="Reason" required htmlFor="pr-reason" hint="The Hospital Admin sees this; it is kept in the audit trail.">
              <textarea id="pr-reason" style={TEXTAREA} value={f.reason} onChange={(e) => set('reason', e.target.value)} placeholder="e.g. New consultant joining the ICU team" />
            </HmsField>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <HmsButton variant="ghost" onClick={() => { setOpen(false); setError(''); }}>Close</HmsButton>
              <HmsButton variant="primary" onClick={() => void submit()} disabled={busy}>{busy ? 'Sending…' : 'Send to the Hospital Admin'}</HmsButton>
            </div>
          </div>
  );

  if (v2) {
    const q = search.toLowerCase();
    const sets: Record<string, AccessRequest[]> = { waiting: pending, later: scheduled, all: rows || [] };
    const shown = (sets[pill] || rows || []).filter((r) => !q || `${r.user.name} ${r.kindLabel} ${r.department.name} ${r.jobLabel || ''} ${r.raisedBy}`.toLowerCase().includes(q));
    const list: HmsListRow[] = shown.map((r) => ({
      key: r.id, title: r.user.name, sub: `${r.kindLabel} · ${r.user.roleLabel}`,
      metaLeft: `${r.department.name}${r.jobLabel ? ` · ${r.jobLabel}` : ''}`, metaRight: `${r.raisedBy} · ${when(r.raisedAt)}`,
      badge: <HrTag tone={tone(r)}>{stateLabel(r)}</HrTag>,
    }));
    const activeKey = resolveActiveKey(list, picked);
    const r = (rows || []).find((x) => x.id === activeKey);
    return (
      <div style={COL}>
        {error && !open && <HmsNotice tone="red">{error}</HmsNotice>}
        <HmsMasterDetail listId="hr-postings" title="Posting requests" total={rows?.length || 0} rows={list} search={search} onSearch={setSearch}
          description="HR asks; the Hospital Admin approves in the approvals inbox. A posting decides which departments someone works in and their job there. In an emergency the Hospital Admin can still post someone directly."
          searchPlaceholder="Search person, department, job or who raised it"
          pills={[
            { key: 'waiting', label: 'Waiting for the Hospital Admin', count: pending.length, tone: pending.length ? 'amber' : undefined },
            { key: 'later', label: 'Approved, starting later', count: scheduled.length },
            { key: 'all', label: 'All', count: rows?.length || 0 },
          ]}
          activePill={pill} onPill={(k) => { setPill(k); setPicked(null); }} selectedKey={activeKey} onSelect={setPicked}
          headerAction={<div style={{ display: 'flex', gap: '8px' }}>
            <HmsButton variant="ghost" icon={RefreshCw} onClick={() => void load()}>Refresh</HmsButton>
            <HmsButton icon={Plus} onClick={() => setOpen(true)} disabled={!options}>Raise a request</HmsButton>
          </div>}
          layout="table" tableHeaders={{ title: 'Staff member', metaLeft: 'Department · job', metaRight: 'Raised by', badge: 'Status' }}
          primaryLabel="open" detailLabel="Posting request" emptyText={rows === null ? 'Loading…' : 'No posting requests here.'}
          renderDetail={() => {
            if (!r) return <HmsEmpty>{list.length ? 'Select a request.' : 'Nothing to show.'}</HmsEmpty>;
            return (
              <>
                <HmsDetailHeader icon={Send} title={`${r.kindLabel} · ${r.user.name}`} badge={<HrTag tone={tone(r)}>{stateLabel(r)}</HrTag>} subtitle={r.user.roleLabel} />
                <HmsDetailBody>
                  <HmsSection title="Request">
                    <HmsRow label="Department" value={r.department.name} />
                    {r.jobLabel && <HmsRow label="Job" value={r.jobLabel} />}
                    <HmsRow label="From" value={r.effectiveFrom ? when(r.effectiveFrom) : 'As soon as it is approved'} />
                    <HmsRow label="Raised" hint={`by ${r.raisedBy}`} value={when(r.raisedAt)} />
                    <HmsRow label="Reason" hint={r.reason} value="" last={!r.decidedBy} />
                    {r.decidedBy && <HmsRow label={r.status === 'REJECTED' ? 'Rejected' : 'Decided'} hint={r.decisionNote || undefined} value={r.decidedBy} last />}
                  </HmsSection>
                  {r.applyError && <HmsNotice tone="red">{r.applyError}</HmsNotice>}
                </HmsDetailBody>
                {mine(r) && (
                  <HmsDetailFooter>
                    <HmsButton variant="ghost" icon={Undo2} onClick={() => void withdraw(r)}>Withdraw</HmsButton>
                  </HmsDetailFooter>
                )}
              </>
            );
          }} />
        {open && (
          <HmsModal title="New posting request" description="New postings, changes of job and ends of posting go to the Hospital Admin." onClose={() => { setOpen(false); setError(''); }} busy={busy} width={720}>
            {error && <HmsNotice tone="red">{error}</HmsNotice>}
            {formBody}
          </HmsModal>
        )}
      </div>
    );
  }

  return (
    <div style={COL}>
      <HmsNotice tone="blue">
        HR asks; the Hospital Admin approves in the approvals inbox. A posting decides which departments someone works in and their job there
        (for example a Visiting consultant sees only their own patients). In an emergency the Hospital Admin can still post someone directly.
      </HmsNotice>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      <HmsStatStrip items={[
        { label: 'Waiting for the Hospital Admin', value: rows ? String(pending.length) : '—', tone: pending.length ? 'amber' : 'default' },
        { label: 'Approved, starting later', value: rows ? String(scheduled.length) : '—' },
        { label: 'All requests', value: rows ? String(rows.length) : '—' },
      ]} />

      <HmsSection title="New request" right={!open ? <HmsButton size="sm" icon={Plus} onClick={() => setOpen(true)} disabled={!options}>Raise a request</HmsButton> : undefined}>
        {!open ? <div style={{ padding: '12px 14px', fontSize: '13px', color: '#64748b' }}>New postings, changes of job and ends of posting go to the Hospital Admin.</div> : formBody}
      </HmsSection>

      <HmsSection title={`Requests (${rows?.length ?? '—'})`} right={<HmsButton size="sm" variant="ghost" icon={RefreshCw} onClick={() => void load()}>Refresh</HmsButton>}>
        {!rows ? <HmsEmpty>Loading…</HmsEmpty> : rows.length === 0 ? <HmsEmpty>No posting requests yet.</HmsEmpty> : rows.map((r, i) => (
          <HmsRow key={r.id} last={i === rows.length - 1}
            label={<><b>{r.kindLabel}</b> · {r.user.name} ({r.user.roleLabel}) · {r.department.name}{r.jobLabel ? ` · ${r.jobLabel}` : ''}</>}
            hint={[
              `Raised by ${r.raisedBy} on ${when(r.raisedAt)}`,
              r.reason,
              r.decidedBy ? `${r.status === 'REJECTED' ? 'Rejected' : 'Decided'} by ${r.decidedBy}${r.decisionNote ? `: ${r.decisionNote}` : ''}` : '',
              r.applyError,
            ].filter(Boolean).join(' · ')}
            value={
              <span style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
                <HmsBadge tone={tone(r)}>{stateLabel(r)}</HmsBadge>
                {r.status === 'PENDING' && r.raisedBy === (user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username : '') && (
                  <HmsButton size="sm" variant="ghost" icon={Undo2} onClick={() => void withdraw(r)}>Withdraw</HmsButton>
                )}
              </span>
            }
          />
        ))}
      </HmsSection>
    </div>
  );
};
