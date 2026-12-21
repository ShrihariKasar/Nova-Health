// Approval limits register (hospital-admin plan phase 5, HMS bible 19.6). Shared by the Hospital Admin and Finance.
// Every money limit in the hospital, read from where its department keeps it. Provisional until Finance approves the
// exact amount in use; changed anywhere afterwards, it is provisional again. Hospital management or Finance proposes
// (a new amount, or the current one to confirm); only Finance approves, never the proposer, and records which members
// of hospital management were consulted. Amounts are never invented here: a proposal starts from the amount in use.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, FileSignature, RefreshCw, Scale, Undo2, X } from 'lucide-react';
import {
  HmsBadge, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal, HmsNotice, HmsRow,
  HmsSection, HmsStatStrip, HmsStatusPill, HmsToast, INPUT, TEXTAREA, resolveActiveKey, useHmsToast,
} from '../hms';
import type { HmsListRow, HmsTone } from '../hms';
import { useAuth } from '../../context/AuthContext';
import { approvalLimitsService } from '../../services/approvalLimitsService';
import type { LimitRow, LimitsRegister } from '../../services/approvalLimitsService';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { haTag } from '../../pages/admin/haRules';

type Notify = (message: string, tone?: 'success' | 'error') => void;
type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px', marginTop: '10px' };
const TONE: Record<string, HmsTone> = { provisional: 'amber', proposed: 'blue', approved: 'green' };
const LEVEL: Record<string, string> = { DEPARTMENT_APPROVER: 'Department Approver', INVENTORY_MANAGER: 'Inventory Manager', INVENTORY_DEPARTMENT_ADMIN: 'Inventory Department Admin', FINANCE_AUTHORITY: 'Finance authority' };
const serverMsg = (e: unknown, f: string) => String((e as { response?: { data?: Raw } })?.response?.data?.error || f);
const inr = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);

/** One limit's value in words, for any shape. */
const describe = (shape: string, v: Raw | string | null): string => {
  if (v === null || v === undefined) return '—';
  if (shape === 'levels') return `${(v as Raw).levels.map(([l, a]: [string, string]) => `${LEVEL[l] || l} up to ${inr(a)}`).join(' · ')} · above: ${LEVEL[(v as Raw).above] || (v as Raw).above}`;
  if (shape === 'amount_pct') return `Up to ${inr((v as Raw).max_amount)}${(v as Raw).max_percentage != null ? ` / ${(v as Raw).max_percentage}%` : ''}`;
  if (shape === 'amount_none') return `${(v as Raw).max_amount == null ? 'No upper limit' : `Up to ${inr((v as Raw).max_amount)}`}${(v as Raw).cosign_role ? ` · co-sign ${(v as Raw).cosign_role} above ${inr((v as Raw).cosign_above)}` : ''}`;
  if (shape === 'fraction') return `${Math.round(Number(v) * 10000) / 100}%`;
  if (shape === 'pct') return `Up to ${v}%`;
  return inr(v);
};

const ProposeDialog: React.FC<{ row: LimitRow; onClose: () => void; onDone: (d: LimitsRegister, m: string) => void }> = ({ row, onClose, onDone }) => {
  const [confirmOnly, setConfirmOnly] = useState(true);
  const [v, setV] = useState<Raw>(() => (typeof row.value === 'object' && row.value !== null ? JSON.parse(JSON.stringify(row.value)) : { single: row.shape === 'fraction' ? String(Math.round(Number(row.value) * 10000) / 100) : row.value }));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const value = (): Raw | string | null => {
    if (confirmOnly) return null;
    if (['amount', 'pct', 'fraction'].includes(row.shape)) return row.shape === 'fraction' ? String(Number(v.single) / 100) : v.single;
    return v;
  };
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const d = await approvalLimitsService.propose(row, value() as Raw | null, reason.trim());
      onDone(d, `Sent to Finance: ${row.label}.`);
      onClose();
    } catch (e) {
      setError(serverMsg(e, 'Not sent.'));
    } finally {
      setBusy(false);
    }
  };
  const num = (label: string, val: unknown, set: (x: string) => void, hint?: string) => (
    <HmsField label={label} htmlFor={`lp-${label}`} hint={hint}><input id={`lp-${label}`} style={INPUT} inputMode="decimal" value={val == null ? '' : String(val)} onChange={(e) => set(e.target.value)} /></HmsField>
  );
  return (
    <HmsModal title={`Propose · ${row.label}`} width={680} onClose={onClose} busy={busy}
      description="Finance decides. The amount in use stays in force, and provisional, until Finance approves."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={FileSignature} onClick={() => void submit()} disabled={busy || reason.trim().length < 5}>{busy ? 'Sending…' : 'Send to Finance'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <HmsRow label="In use now" value={describe(row.shape, row.value)} last />
        <div style={{ display: 'flex', gap: '16px' }}>
          <label style={{ display: 'flex', gap: '6px', alignItems: 'center', fontSize: '14px' }}><input type="radio" checked={confirmOnly} onChange={() => setConfirmOnly(true)} /> Ask Finance to confirm the amount in use</label>
          <label style={{ display: 'flex', gap: '6px', alignItems: 'center', fontSize: '14px' }}><input type="radio" checked={!confirmOnly} onChange={() => setConfirmOnly(false)} /> Propose a different amount</label>
        </div>
        {!confirmOnly && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            {row.shape === 'levels' && (v.levels as [string, string][]).map(([l, a], i) => num(`${LEVEL[l] || l} up to (₹)`, a, (x) => setV({ ...v, levels: (v.levels as [string, string][]).map((p, j) => (j === i ? [p[0], x] : p)) })))}
            {row.shape === 'amount_pct' && <>{num('Up to (₹)', v.max_amount, (x) => setV({ ...v, max_amount: x }))}{num('Up to (%)', v.max_percentage, (x) => setV({ ...v, max_percentage: x || null }), 'Blank if not a percentage limit')}</>}
            {row.shape === 'amount_none' && <>{num('Up to (₹)', v.max_amount, (x) => setV({ ...v, max_amount: x || null }), 'Blank = no upper limit')}{num('Co-sign above (₹)', v.cosign_above, (x) => setV({ ...v, cosign_above: x || null }))}</>}
            {['amount', 'pct', 'fraction'].includes(row.shape) && num(row.shape === 'amount' ? 'Amount (₹)' : 'Percentage (%)', v.single, (x) => setV({ single: x }))}
          </div>
        )}
        <HmsField label="Reason" htmlFor="lp-reason" required hint="Policy reference or why; at least 5 characters">
          <textarea id="lp-reason" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} />
        </HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const DecideDialog: React.FC<{ row: LimitRow; approve: boolean; onClose: () => void; onDone: (d: LimitsRegister, m: string) => void }> = ({ row, approve, onClose, onDone }) => {
  const [note, setNote] = useState('');
  const [consulted, setConsulted] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const p = row.proposal!;
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const d = await approvalLimitsService.decide(p.id, approve, note.trim(), consulted.trim());
      onDone(d, `${row.label}: ${approve ? 'approved and in force' : 'proposal rejected'}.`);
      onClose();
    } catch (e) {
      setError(serverMsg(e, 'Not saved.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={`${approve ? 'Approve' : 'Reject'} · ${row.label}`} width={640} onClose={onClose} busy={busy}
      description={approve ? `Becomes the hospital's approved limit and is applied where ${row.departmentName} reads it.` : 'The amount in use stays as it is (provisional).'}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Back</HmsButton><HmsButton variant={approve ? 'primary' : 'danger'} icon={approve ? Check : X} onClick={() => void submit()}
        disabled={busy || (approve ? consulted.trim().length < 3 : note.trim().length < 5)}>{busy ? 'Saving…' : approve ? 'Approve' : 'Reject'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <HmsSection title="Proposal">
          <HmsRow label="Proposed" value={describe(row.shape, p.value)} />
          <HmsRow label="In use now" value={describe(row.shape, row.value)} />
          <HmsRow label="By · reason" value={`${p.proposedBy} · ${p.reason}`} last />
        </HmsSection>
        {approve && (
          <HmsField label="Hospital management consulted" htmlFor="ld-consulted" required hint="Name and role, e.g. Harsh Director, Hospital Admin">
            <input id="ld-consulted" style={INPUT} value={consulted} onChange={(e) => setConsulted(e.target.value)} />
          </HmsField>
        )}
        <HmsField label={approve ? 'Note' : 'Reason'} htmlFor="ld-note" required={!approve} hint={approve ? 'Optional, e.g. board resolution reference' : 'At least 5 characters'}>
          <textarea id="ld-note" style={TEXTAREA} value={note} onChange={(e) => setNote(e.target.value)} />
        </HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

export const ApprovalLimitsRegister: React.FC<{
  notify?: Notify;
  /** Hospital Admin's new look (docs/HEALTHRAY_GAP.md section 25, HA3): a table with the side panel and sentence-case
   *  pills; refresh is the page's Synced chip. Other screens (Accounts) leave it off and look as before. */
  table?: boolean;
}> = ({ notify, table }) => {
  const me = useAuth().user?.id;
  const ha = useUiPrefs().theme === 'v2' && !!table;
  const statusTag = (r: LimitRow) => {
    const text = r.status === 'proposed' ? 'WITH FINANCE' : r.status.toUpperCase();
    return ha ? <HmsStatusPill {...haTag(TONE[r.status], text)} /> : <HmsBadge tone={TONE[r.status]}>{text}</HmsBadge>;
  };
  const own = useHmsToast();
  const say: Notify = useCallback((m, t) => (notify ? notify(m, t) : own.show(m, t)), [notify, own.show]); // eslint-disable-line react-hooks/exhaustive-deps
  const [data, setData] = useState<LimitsRegister | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('provisional');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'propose'; row: LimitRow } | { kind: 'decide'; row: LimitRow; approve: boolean } | null>(null);
  const load = useCallback(() => approvalLimitsService.get().then((d) => { setData(d); setError(''); }).catch((e) => setError(serverMsg(e, 'The register could not be loaded.'))), []);
  useEffect(() => { void load(); }, [load]);

  const all = data?.rows || [];
  const q = search.trim().toLowerCase();
  const keyOf = (r: LimitRow) => `${r.source}:${r.key}`;
  const shown = all.filter((r) => (pill === 'all' || r.status === pill) && (!q || [r.label, r.departmentName, r.display].some((x) => x.toLowerCase().includes(q))));
  const rows: HmsListRow[] = shown.map((r) => ({
    key: keyOf(r), title: r.label, badge: statusTag(r),
    sub: r.display, metaLeft: r.departmentName, metaRight: r.changedSinceApproval ? 'changed since approval' : undefined,
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const r = shown.find((x) => keyOf(x) === activeKey) || null;
  const done = (d: LimitsRegister, m: string) => { setData(d); say(m); };
  const c = data?.counts;
  if (error && !data) return <HmsNotice tone="red">{error}</HmsNotice>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {!notify && <HmsToast toast={own.toast} onClose={own.clear} />}
      {c && c.provisional > 0 && (
        <HmsNotice tone="amber">{c.provisional} of {c.all} limits are provisional: the amounts in use have not been approved by Finance. They keep working as they are until Finance approves them.</HmsNotice>
      )}
      <HmsMasterDetail
        listId="approval-limits" title="Approval limits" total={all.length} rows={rows} search={search} onSearch={setSearch}
        description="Every money limit in the hospital and who may approve it. Finance approves, in consultation with hospital management; until then an amount is provisional."
        searchPlaceholder="Search limit, department or amount"
        headerAction={ha ? undefined : <HmsButton size="sm" icon={RefreshCw} onClick={() => void load()}>Refresh</HmsButton>}
        {...(ha ? { layout: 'table' as const, tableHeaders: { title: 'Limit', metaLeft: 'Department', metaRight: 'Since approval', badge: 'Status' } } : {})}
        pills={[
          { key: 'provisional', label: 'Provisional', count: c?.provisional ?? 0, tone: c?.provisional ? 'amber' : undefined },
          { key: 'proposed', label: 'With Finance', count: c?.proposed ?? 0, tone: c?.proposed ? 'amber' : undefined },
          { key: 'approved', label: 'Approved', count: c?.approved ?? 0 },
          { key: 'all', label: 'All', count: c?.all ?? 0 },
        ]}
        activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
        primaryLabel="open" onPrimary={setSelected} detailLabel="Limit" emptyText={data === null ? 'Loading…' : 'No limit here.'}
        renderDetail={() => {
          if (!r || !data) return <HmsEmpty>{data === null ? 'Loading…' : 'Select a limit.'}</HmsEmpty>;
          const p = r.proposal;
          const mine = !!p && !!me && p.proposedById === me;
          return (
            <>
              <HmsDetailHeader icon={Scale} title={r.label} subtitle={r.departmentName}
                badge={statusTag(r)} />
              <HmsStatStrip items={[
                { label: 'In use now', value: r.display },
                { label: 'Status', value: r.status === 'proposed' ? 'With Finance' : r.status === 'approved' ? 'Approved' : 'Provisional', tone: r.status === 'approved' ? 'green' : 'amber' },
                { label: 'Approved by', value: r.approved && r.status === 'approved' ? r.approved.decidedBy || '—' : '—', note: r.approved?.decidedAt ? new Date(r.approved.decidedAt).toLocaleDateString('en-IN') : undefined },
              ]} />
              <HmsDetailBody>
                {r.status === 'provisional' && !r.changedSinceApproval && <HmsNotice tone="amber">Provisional: in use, but not approved by Finance. It was set during the build or by the department, not as hospital policy.</HmsNotice>}
                {r.changedSinceApproval && <HmsNotice tone="red">Changed since Finance approved {describe(r.shape, r.approved?.value ?? null)}. The amount in use is provisional again until Finance approves it.</HmsNotice>}
                {p && (
                  <HmsSection title="Waiting for Finance">
                    <HmsRow label="Proposed" value={describe(r.shape, p.value)} />
                    <HmsRow label="By" value={`${p.proposedBy} · ${new Date(p.proposedAt).toLocaleDateString('en-IN')}`} />
                    <HmsRow label="Reason" value={p.reason} last />
                  </HmsSection>
                )}
                {r.approved && (
                  <HmsSection title="Last Finance approval">
                    <HmsRow label="Approved amount" value={describe(r.shape, r.approved.value)} />
                    <HmsRow label="Approved by" value={`${r.approved.decidedBy || '—'}${r.approved.decidedAt ? ` · ${new Date(r.approved.decidedAt).toLocaleDateString('en-IN')}` : ''}`} />
                    <HmsRow label="Management consulted" value={r.approved.consultedWith || '—'} />
                    <HmsRow label="Proposed by · reason" value={`${r.approved.proposedBy} · ${r.approved.reason}`} last />
                  </HmsSection>
                )}
                {p && !r.canDecide && data.canApprove && <HmsNotice tone="blue">You proposed this, so another Finance approver decides it.</HmsNotice>}
              </HmsDetailBody>
              {(r.canDecide || (!p && data.canPropose) || (p && (mine || data.canApprove))) && (
                <HmsDetailFooter>
                  <div style={{ display: 'flex', gap: '10px', width: '100%' }}>
                    {!p && data.canPropose && <HmsButton block variant="primary" icon={FileSignature} onClick={() => setDialog({ kind: 'propose', row: r })}>Propose or confirm</HmsButton>}
                    {r.canDecide && <HmsButton block variant="primary" icon={Check} onClick={() => setDialog({ kind: 'decide', row: r, approve: true })}>Approve</HmsButton>}
                    {r.canDecide && <HmsButton block variant="danger" icon={X} onClick={() => setDialog({ kind: 'decide', row: r, approve: false })}>Reject</HmsButton>}
                    {p && (mine || data.canApprove) && <HmsButton block icon={Undo2} onClick={() => void approvalLimitsService.withdraw(p.id).then((d) => done(d, 'Proposal withdrawn.')).catch((e) => say(serverMsg(e, 'Not withdrawn.'), 'error'))}>Withdraw</HmsButton>}
                  </div>
                </HmsDetailFooter>
              )}
            </>
          );
        }}
      />
      {data && data.rulesInCode.length > 0 && (
        <HmsSection title="Rules still set in the code (not amounts)">
          {data.rulesInCode.map((x, i) => <HmsRow key={x.label} label={x.label} value={<span style={{ color: '#64748b' }}>{x.note}</span>} last={i === data.rulesInCode.length - 1} />)}
        </HmsSection>
      )}
      {dialog?.kind === 'propose' && <ProposeDialog row={dialog.row} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'decide' && <DecideDialog row={dialog.row} approve={dialog.approve} onClose={() => setDialog(null)} onDone={done} />}
    </div>
  );
};

export default ApprovalLimitsRegister;
