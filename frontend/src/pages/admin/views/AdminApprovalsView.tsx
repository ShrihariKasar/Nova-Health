// Hospital Admin · Approvals inbox (hospital-admin plan phase 1, HMS bible 19.6). Every open request across the
// departments that a Hospital Admin may decide, in one list: escalated to you (your level, past its time, or only you
// decide it) and department level (the department's own approver normally decides; you can step in). Each decision goes
// through that department's own rules on the server: limits, maker-checker and audit are the same as on its screen.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, X } from 'lucide-react';
import {
  HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal, HmsNotice,
  HmsRow, HmsSection, HmsStatStrip, TEXTAREA, initialsOf, resolveActiveKey,
} from '../../../components/hms';
import type { HmsListRow } from '../../../components/hms';
import { useCurrency } from '../../../config/currency';
import { approvalsService, serverError } from '../../../services/hospitalAdminService';
import type { ApprovalRow, ApprovalsInbox } from '../../../services/hospitalAdminService';
import { useHaTag } from '../useHaTag';

type Notify = (message: string, tone?: 'success' | 'error') => void;

const age = (iso: string | null) => {
  if (!iso) return '—';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
};

const DecideDialog: React.FC<{ row: ApprovalRow; approve: boolean; onClose: () => void; onDone: (m: string) => void }> = ({ row, approve, onClose, onDone }) => {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [temp, setTemp] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await approvalsService.decide(row, approve, note.trim());
      onDone(`${row.kindLabel} ${row.number} ${approve ? 'approved' : 'rejected'}.` + (r.passwordHandover ? " The HR Admin issues this person's temporary password (finance and payroll logins). Ask the HR Admin to hand it over." : ''));
      if (r.temporaryPassword) setTemp(r.temporaryPassword);
      else onClose();
    } catch (e) {
      setError(serverError(e, 'Not saved.'));
    } finally {
      setBusy(false);
    }
  };
  if (temp) {
    return (
      <HmsModal title="Login created" onClose={onClose}
        description="Give this temporary password to the new joiner privately. It is shown only now; they must change it at first sign-in."
        footer={<HmsButton variant="primary" onClick={onClose}>Done</HmsButton>}>
        <HmsSection title="Sign-in details">
          <HmsRow label="Username / email" value={row.number} />
          <HmsRow label="Temporary password" value={<span style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <code style={{ fontSize: '15px', fontWeight: 700 }}>{temp}</code>
            <HmsButton size="sm" icon={Copy} aria-label="Copy password" title="Copy" onClick={() => void navigator.clipboard?.writeText(temp)} />
          </span>} last />
        </HmsSection>
      </HmsModal>
    );
  }
  return (
    <HmsModal title={`${approve ? 'Approve' : 'Reject'} · ${row.number}`} onClose={onClose} busy={busy}
      description={approve ? `${row.title} · ${row.departmentName}. Decided under ${row.departmentName}'s own rules.` : 'Say why, so the department can act on it.'}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Back</HmsButton><HmsButton variant={approve ? 'primary' : 'danger'} icon={approve ? Check : X} onClick={() => void submit()} disabled={busy || (!approve && note.trim().length < 5)}>{busy ? 'Saving…' : approve ? 'Approve' : 'Reject'}</HmsButton></>}>
      <HmsField label={approve ? 'Note' : 'Reason'} htmlFor="ap-note" required={!approve} hint={approve ? 'Optional' : 'At least 5 characters'}>
        <textarea id="ap-note" style={TEXTAREA} value={note} onChange={(e) => setNote(e.target.value)} />
      </HmsField>
      {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px', marginTop: '10px' }}>{error}</div>}
    </HmsModal>
  );
};

const PILLS = ['escalated', 'overdue', 'department', 'all'];

export const AdminApprovalsView: React.FC<{ notify: Notify; onCount?: (n: number) => void; initialFilter?: string }> = ({ notify, onCount, initialFilter }) => {
  const { format: money } = useCurrency();
  const { v2, tag } = useHaTag();
  const [data, setData] = useState<ApprovalsInbox | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  // new look: Home's work rows open a pill (?filter=overdue); old look always opens on "For you"
  const [pill, setPill] = useState(v2 && initialFilter && PILLS.includes(initialFilter) ? initialFilter : 'escalated');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ row: ApprovalRow; approve: boolean } | null>(null);
  const load = useCallback(() => approvalsService.inbox().then((d) => { setData(d); setError(''); onCount?.(d.counts.escalated); })
    .catch((e) => setError(serverError(e, 'Approvals could not be loaded.'))), [onCount]);
  useEffect(() => { void load(); }, [load]);

  const all = data?.rows || [];
  const q = search.trim().toLowerCase();
  const inPill = (r: ApprovalRow) => pill === 'all' || (pill === 'escalated' ? r.escalated : pill === 'department' ? !r.escalated : r.overdue);
  const shown = all.filter((r) => inPill(r) && (!q || [r.number, r.title, r.departmentName, r.kindLabel, r.requestedBy, r.reason]
    .some((v) => (v || '').toLowerCase().includes(q))));
  const key = (r: ApprovalRow) => `${r.kind}:${r.id}`;
  const rows: HmsListRow[] = shown.map((r) => ({
    key: key(r), title: `${r.kindLabel} · ${r.number}`,
    badge: !r.canDecide ? tag('gray', 'VIEW ONLY') : r.overdue ? tag('red', 'OVERDUE')
      : r.escalated ? tag('amber', 'FOR YOU') : tag('blue', 'DEPT'),
    sub: `${r.departmentName} · ${r.title}`, metaLeft: `${r.requestedBy || '—'} · ${age(r.requestedAt)} ago`,
    metaRight: r.amount != null ? money(r.amount) : undefined,
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const r = shown.find((x) => key(x) === activeKey) || null;
  const c = data?.counts;
  if (error && !data) return <HmsNotice tone="red">{error}</HmsNotice>;
  return (
    <>
      {!!data?.unavailable.length && <HmsNotice tone="amber">Could not read: {data.unavailable.join(', ')}. Those requests are not listed; check that department's own screen.</HmsNotice>}
      <HmsMasterDetail
        listId="ha-approvals" title="Approvals" total={all.length} rows={rows} search={search} onSearch={setSearch}
        description="Every open request across departments that you may decide. Each decision follows that department's own limits and rules; you never decide your own request."
        searchPlaceholder="Search number, department, type, requester or reason"
        headerAction={v2 ? undefined : <HmsButton size="sm" icon={RefreshCw} onClick={() => void load()} title="Refresh">Refresh</HmsButton>}
        {...(v2 ? { layout: 'table' as const, tableHeaders: { title: 'Request', metaLeft: 'Requested by', metaRight: 'Value', badge: 'Status' } } : {})}
        pills={[
          { key: 'escalated', label: 'For you', count: c?.escalated ?? 0, tone: c?.escalated ? 'amber' : undefined },
          { key: 'overdue', label: 'Overdue', count: c?.overdue ?? 0, tone: c?.overdue ? 'red' : undefined },
          { key: 'department', label: 'Department level', count: c?.department ?? 0 },
          { key: 'all', label: 'All open', count: c?.all ?? 0 },
        ]}
        activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
        primaryLabel="approve" onPrimary={(k) => { const x = shown.find((y) => key(y) === k); if (x?.canDecide) setDialog({ row: x, approve: true }); }}
        detailLabel="Request" emptyText={data === null ? 'Loading…' : pill === 'escalated' ? 'Nothing is waiting for you.' : 'No request here.'}
        renderDetail={() => {
          if (!r) return <HmsEmpty>{data === null ? 'Loading…' : 'Nothing is waiting for you.'}</HmsEmpty>;
          return (
            <>
              <HmsDetailHeader avatar={initialsOf(r.departmentName)} title={`${r.kindLabel} · ${r.number}`}
                badge={r.escalated ? tag('amber', 'FOR YOU') : tag('blue', 'DEPARTMENT LEVEL')}
                subtitle={`${r.departmentName} · ${r.title}`} />
              <HmsStatStrip items={[
                { label: 'Value', value: r.amount != null ? money(r.amount) : '—' },
                { label: 'Requested by', value: r.requestedBy || '—', note: r.requestedAt ? new Date(r.requestedAt).toLocaleString('en-IN') : undefined },
                { label: 'Waiting', value: age(r.requestedAt), tone: r.overdue ? 'red' : undefined },
                { label: 'Approval level', value: r.level || '—' },
              ]} />
              <HmsDetailBody>
                {r.why && <HmsNotice tone={r.overdue ? 'red' : 'amber'}>Why it is with you: {r.why}.</HmsNotice>}
                {!r.canDecide && <HmsNotice tone="blue">{r.blocked}</HmsNotice>}
                {r.canDecide && !r.canReject && <HmsNotice tone="blue">Approve here; if it is wrong, the Pharmacy Admin corrects it in Pharmacy.</HmsNotice>}
                <HmsSection title="Request">
                  <HmsRow label="Reason" value={r.reason || '—'} />
                  {r.lines.map((l, i) => <HmsRow key={i} label={l.label} value={l.detail} />)}
                  <HmsRow label="Note" value={r.note || '—'} last />
                </HmsSection>
              </HmsDetailBody>
              {r.canDecide && (
                <HmsDetailFooter>
                  <div style={{ display: 'grid', gridTemplateColumns: r.canReject ? '1fr 1fr' : '1fr', gap: '10px', width: '100%' }}>
                    <HmsButton variant="primary" block icon={Check} onClick={() => setDialog({ row: r, approve: true })}>Approve</HmsButton>
                    {r.canReject && <HmsButton variant="danger" block icon={X} onClick={() => setDialog({ row: r, approve: false })}>Reject</HmsButton>}
                  </div>
                </HmsDetailFooter>
              )}
            </>
          );
        }}
      />
      {dialog && <DecideDialog row={dialog.row} approve={dialog.approve} onClose={() => { setDialog(null); void load(); }} onDone={(m) => notify(m)} />}
    </>
  );
};

export default AdminApprovalsView;
