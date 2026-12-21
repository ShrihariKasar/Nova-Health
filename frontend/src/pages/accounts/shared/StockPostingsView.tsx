// Stock postings link (central inventory plan §10, phase 5) — HMS bible §19 master-detail.
// Accounts maps each stock posting role to a chart-of-accounts account and each stock-holding department to a cost
// centre; a Finance Controller (not the person who set it) approves. Every change is kept with who, when, the old and
// new value and the reason. The two posting switches are shown read-only: no screen switches postings on.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Pencil, RefreshCw } from 'lucide-react';
import {
  HmsBadge, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal,
  HmsNotice, HmsRow, HmsSection, HmsStatStrip, INPUT, TEXTAREA, resolveActiveKey,
} from '../../../components/hms';
import type { HmsListRow, HmsTone } from '../../../components/hms';
import { serverMessage, stockPostingsService } from '../../../services/stockPostingsService';
import type { SpDepartment, SpLink, SpReport, SpRole, SpStatus } from '../../../services/stockPostingsService';

const STATUS_TONE: Record<SpStatus, HmsTone> = { READY: 'green', PENDING: 'amber', ERROR: 'red' };
const STATUS_TEXT: Record<SpStatus, string> = { READY: 'READY', PENDING: 'PENDING', ERROR: 'ERROR' };
const REPORT_TONE: Record<SpReport['status'], HmsTone> = { RECONCILED: 'green', DISCREPANCY: 'red', NOT_STARTED: 'gray' };
const MOVEMENT_LABEL: Record<string, string> = {
  balances_opened: 'Opening stock taken over', opening_counts: 'Opening counts', receipts: 'Receipts', issues: 'Issues & sales',
  returns_restocked: 'Returns restocked', consumption: 'Department use', write_offs: 'Write-offs', supplier_returns: 'Returns to suppliers',
  adjustments: 'Count adjustments', transfers: 'Transfers (must be 0)', unsupported: 'No posting rule',
};
const rupees = (v: string | null | undefined) =>
  v == null ? '—' : `₹${Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const approvalBadge = (a: string) => (a === 'APPROVED' ? <HmsBadge tone="green">APPROVED</HmsBadge> : <HmsBadge tone="amber">PENDING APPROVAL</HmsBadge>);

type Edit = { kind: 'role'; row: SpRole } | { kind: 'dept'; row: SpDepartment } | { kind: 'approve'; what: 'ROLE_MAP' | 'DEPT_COST_CENTER'; key: string; label: string };

export const StockPostingsView: React.FC<{ notify: (message: string, tone?: 'success' | 'error') => void }> = ({ notify }) => {
  const [data, setData] = useState<SpLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [report, setReport] = useState<SpReport | null>(null);
  const today = new Date();
  const [from, setFrom] = useState(isoDay(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(isoDay(today));

  const reload = useCallback(
    () =>
      stockPostingsService
        .load()
        .then((d) => { setData(d); setError(null); })
        .catch((e) => setError(serverMessage(e, 'Could not load the stock postings link.'))),
    [],
  );
  const loadReport = useCallback(
    () => stockPostingsService.report(from, to).then(setReport).catch((e) => notify(serverMessage(e, 'Could not build the reconciliation.'), 'error')),
    [from, to, notify],
  );
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => { loadReport(); }, [loadReport]);

  const rows = useMemo(() => {
    if (!data) return [] as (HmsListRow & { status: SpStatus })[];
    const all = [
      ...data.roles.map((r) => ({
        key: `role:${r.role}`, status: r.status, title: r.label,
        badge: <HmsBadge tone={STATUS_TONE[r.status]}>{STATUS_TEXT[r.status]}</HmsBadge>,
        sub: r.account ? `${r.account.code} · ${r.account.name}` : 'No account mapped',
        metaLeft: r.categoryLabel, metaRight: r.approval === 'APPROVED' ? 'Approved' : 'Pending approval',
      })),
      ...data.departments.map((d) => ({
        key: `dept:${d.code}`, status: d.status, title: `${d.name} — consumption cost centre`,
        badge: <HmsBadge tone={STATUS_TONE[d.status]}>{STATUS_TEXT[d.status]}</HmsBadge>,
        sub: d.costCenter ? `${d.costCenter.code} · ${d.costCenter.name}` : 'No cost centre',
        metaLeft: 'Cost centre', metaRight: d.approval === 'APPROVED' ? 'Approved' : 'Pending approval',
      })),
    ];
    const q = search.trim().toLowerCase();
    return all.filter((r) => (pill === 'all' || r.status === pill) && (!q || `${r.title} ${r.sub}`.toLowerCase().includes(q)));
  }, [data, search, pill]);

  if (error) return <HmsNotice tone="red" action={<HmsButton size="sm" icon={RefreshCw} onClick={reload}>Retry</HmsButton>}>{error}</HmsNotice>;
  if (!data) return <HmsEmpty>Loading the stock postings link…</HmsEmpty>;

  const count = (s: SpStatus) => [...data.roles, ...data.departments].filter((r) => r.status === s).length;
  const activeKey = resolveActiveKey(rows, selected);
  const errors = data.issues.filter((i) => i.severity === 'error');

  const renderDetail = (key: string | null) => {
    if (!key) return <HmsEmpty>Nothing matches.</HmsEmpty>;
    const [kind, id] = key.split(':');
    if (kind === 'role') {
      const r = data.roles.find((x) => x.role === id)!;
      return (
        <>
          <HmsDetailHeader title={r.label} subtitle={`${r.categoryLabel} · ${r.purpose}`} badge={<HmsBadge tone={STATUS_TONE[r.status]}>{STATUS_TEXT[r.status]}</HmsBadge>} />
          <HmsDetailBody>
            {!r.postedByRules && <HmsNotice tone="blue">No posting rule uses this role yet (Accounts decision A2). It can be mapped in advance.</HmsNotice>}
            {r.issues.map((m) => <HmsNotice key={m} tone={r.status === 'ERROR' ? 'red' : 'amber'}>{m}</HmsNotice>)}
            <HmsSection title="Mapping">
              <HmsRow label="Account" value={r.account ? `${r.account.code} · ${r.account.name}` : '—'} hint={r.account?.test ? 'Local test account (TEST-INV-)' : undefined} />
              <HmsRow label="Account type" value={r.account?.type || '—'} hint={`Must be ${r.allowedTypes.join(' or ')}`} />
              <HmsRow label="Cost centre" value={r.costCenter ? `${r.costCenter.code} · ${r.costCenter.name}` : r.role === 'CONSUMPTION_EXPENSE' ? 'Per department (below)' : '—'} />
              <HmsRow label="Approval" value={approvalBadge(r.approval)} />
              <HmsRow label="Set by" value={r.setBy ? `${r.setBy} · ${when(r.setAt)}` : '—'} />
              <HmsRow label="Approved by" value={r.approvedBy || '—'} last />
            </HmsSection>
            <ChangeList items={data.history.filter((h) => h.kind === 'ROLE_MAP' && h.key === r.role)} />
          </HmsDetailBody>
          <HmsDetailFooter>
            <HmsButton icon={Pencil} disabled={!data.canConfigure} title={data.canConfigure ? undefined : 'Accounts Manager and above'} onClick={() => setEdit({ kind: 'role', row: r })}>Change mapping</HmsButton>
            <HmsButton variant="primary" icon={CheckCircle2} disabled={!data.canApprove || !r.account || r.approval === 'APPROVED'}
              title={data.canApprove ? 'The person who set it cannot approve it' : 'Finance Controller and above'}
              onClick={() => setEdit({ kind: 'approve', what: 'ROLE_MAP', key: r.role, label: r.label })}>Approve</HmsButton>
          </HmsDetailFooter>
        </>
      );
    }
    const d = data.departments.find((x) => x.code === id)!;
    return (
      <>
        <HmsDetailHeader title={d.name} subtitle="Cost centre its consumption is charged to (decision B4)" badge={<HmsBadge tone={STATUS_TONE[d.status]}>{STATUS_TEXT[d.status]}</HmsBadge>} />
        <HmsDetailBody>
          {d.issues.map((m) => <HmsNotice key={m} tone={d.status === 'ERROR' ? 'red' : 'amber'}>{m}</HmsNotice>)}
          <HmsSection title="Cost centre">
            <HmsRow label="Cost centre" value={d.costCenter ? `${d.costCenter.code} · ${d.costCenter.name}` : '—'} />
            <HmsRow label="Approval" value={approvalBadge(d.approval)} />
            <HmsRow label="Set by" value={d.setBy || '—'} />
            <HmsRow label="Approved by" value={d.approvedBy || '—'} last />
          </HmsSection>
          <ChangeList items={data.history.filter((h) => h.kind === 'DEPT_COST_CENTER' && h.key === d.code)} />
        </HmsDetailBody>
        <HmsDetailFooter>
          <HmsButton icon={Pencil} disabled={!data.canConfigure} onClick={() => setEdit({ kind: 'dept', row: d })}>Change cost centre</HmsButton>
          <HmsButton variant="primary" icon={CheckCircle2} disabled={!data.canApprove || !d.costCenter || d.approval === 'APPROVED'}
            onClick={() => setEdit({ kind: 'approve', what: 'DEPT_COST_CENTER', key: d.code, label: d.name })}>Approve</HmsButton>
        </HmsDetailFooter>
      </>
    );
  };

  return (
    <>
      <HmsNotice tone={data.switches.postingsEnabled ? 'amber' : 'blue'}>
        Stock postings are <b>{data.switches.postingsEnabled ? 'ON' : 'OFF'}</b> and production accounts are{' '}
        <b>{data.switches.productionApproved ? 'APPROVED' : 'NOT APPROVED'}</b>. Neither can be changed here. Until both are on, nothing posts to the hospital's books.
      </HmsNotice>
      <HmsStatStrip items={[
        { label: 'Ready', value: String(count('READY')) },
        { label: 'Pending decision / approval', value: String(count('PENDING')) },
        { label: 'Errors', value: String(count('ERROR')) },
        { label: 'Open decisions', value: String(data.decisions.length) },
      ]} />
      <HmsMasterDetail
        listId="stock-postings" title="Stock posting mappings" description="Which account each stock event posts to, and each department's cost centre."
        total={data.roles.length + data.departments.length} rows={rows} search={search} onSearch={setSearch} searchPlaceholder="Search roles, accounts, departments"
        pills={[{ key: 'all', label: 'All', count: data.roles.length + data.departments.length }, { key: 'ERROR', label: 'Errors', count: count('ERROR'), tone: 'red' },
          { key: 'PENDING', label: 'Pending', count: count('PENDING'), tone: 'amber' }, { key: 'READY', label: 'Ready', count: count('READY') }]}
        activePill={pill} onPill={setPill} selectedKey={activeKey} onSelect={setSelected}
        primaryLabel="change" onPrimary={(k) => {
          if (!data.canConfigure) return;
          const [kind, id] = k.split(':');
          if (kind === 'role') setEdit({ kind: 'role', row: data.roles.find((x) => x.role === id)! });
          else setEdit({ kind: 'dept', row: data.departments.find((x) => x.code === id)! });
        }}
        headerAction={<HmsButton size="sm" icon={RefreshCw} onClick={() => reload().then(loadReport)}>Refresh</HmsButton>}
        detailLabel="Mapping detail" emptyText="Nothing matches." renderDetail={renderDetail}
      />

      {errors.length > 0 && (
        <HmsSection title={`Validation errors (${errors.length})`}>
          {errors.map((i) => <HmsRow key={`${i.kind}-${i.key}-${i.message}`} label={i.key} value={i.message} />)}
        </HmsSection>
      )}

      <HmsSection title="Reconciliation" right={<HmsBadge tone={report ? REPORT_TONE[report.status] : 'gray'}>{report ? report.status.replace('_', ' ') : '…'}</HmsBadge>}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 12 }}>
          <HmsField label="From" htmlFor="sp-from"><input id="sp-from" type="date" style={INPUT} value={from} onChange={(e) => setFrom(e.target.value)} /></HmsField>
          <HmsField label="To" htmlFor="sp-to"><input id="sp-to" type="date" style={INPUT} value={to} onChange={(e) => setTo(e.target.value)} /></HmsField>
        </div>
        {report && (
          <>
            {report.causes.map((c) => <HmsNotice key={c} tone={report.status === 'DISCREPANCY' ? 'red' : 'amber'}>{c}</HmsNotice>)}
            <HmsRow label="Stock ledger, opening" value={rupees(report.ledger.opening)} />
            {Object.entries(report.ledger.movements).map(([k, v]) => <HmsRow key={k} label={MOVEMENT_LABEL[k] || k} value={rupees(v)} />)}
            <HmsRow label="Stock ledger, closing" value={rupees(report.ledger.closing)} hint={Number(report.ledger.roll_forward_difference) ? `Roll-forward difference ${rupees(report.ledger.roll_forward_difference)}` : undefined} />
            <HmsRow label="Stock account (general ledger)" value={rupees(report.gl_stock)} />
            <HmsRow label="Difference" value={rupees(report.difference)} />
            <HmsRow label="Unposted days" value={report.unposted_days.length ? `${report.unposted_days.length} · ${rupees(report.unposted_stock_value)}` : 'None'} />
            <HmsRow label="Duplicate journals" value={report.duplicates.length ? report.duplicates.map((d) => `${d.day}: ${d.journals.join(', ')}`).join('; ') : 'None'} />
            <HmsRow label="Invalid journals" value={report.invalid_journals.length ? report.invalid_journals.map((j) => `${j.journal}: ${j.problems.join(', ')}`).join('; ') : 'None'} last />
          </>
        )}
      </HmsSection>

      <HmsSection title={`Daily postings (${data.postings.length})`} defaultOpen={data.postings.length > 0}>
        {data.postings.length === 0 ? <HmsEmpty>No day has been posted or attempted.</HmsEmpty> : data.postings.map((p) => (
          <HmsRow key={p.id} label={`${p.day} · ${p.status}${p.test ? ' · TEST' : ''}`}
            hint={p.error || (p.reversal ? `Reversed by ${p.reversal}: ${p.reversalReason}` : undefined)}
            value={p.journal ? `${p.journal} · ${rupees(p.debit)}` : '—'} />
        ))}
      </HmsSection>

      <HmsSection title={`Decisions waiting for Accounts (${data.decisions.length})`} defaultOpen={false}>
        {data.decisions.map((d) => <HmsRow key={d.id} label={`${d.id} · ${d.label}`} value={<HmsBadge tone="amber">PENDING APPROVAL</HmsBadge>} />)}
      </HmsSection>

      <HmsSection title={`Change history (${data.history.length})`} defaultOpen={false}>
        <ChangeList items={data.history} bare />
      </HmsSection>

      {edit && <EditModal edit={edit} data={data} onClose={() => setEdit(null)} onDone={(msg) => { setEdit(null); notify(msg); reload().then(loadReport); }} onError={(m) => notify(m, 'error')} />}
    </>
  );
};

const describe = (v: Record<string, string | null>) =>
  Object.entries(v).map(([k, x]) => `${k.replace('_', ' ')}: ${x ?? '—'}`).join(' · ') || '—';

const ChangeList: React.FC<{ items: SpLink['history']; bare?: boolean }> = ({ items, bare }) => {
  const body = items.length === 0 ? <HmsEmpty>No changes recorded.</HmsEmpty> : items.map((h) => (
    <HmsRow key={h.id} label={`${h.action} · ${h.kind === 'ROLE_MAP' ? h.key : `Dept ${h.key}`}`}
      hint={`${h.by || '—'} · ${when(h.at)} · “${h.reason}”`} value={`${describe(h.previous)} → ${describe(h.new)}`} />
  ));
  return bare ? <>{body}</> : <HmsSection title="History">{body}</HmsSection>;
};

const EditModal: React.FC<{ edit: Edit; data: SpLink; onClose: () => void; onDone: (m: string) => void; onError: (m: string) => void }> = ({ edit, data, onClose, onDone, onError }) => {
  const [account, setAccount] = useState(edit.kind === 'role' ? edit.row.account?.id || '' : '');
  const [centre, setCentre] = useState(edit.kind === 'role' || edit.kind === 'dept' ? edit.row.costCenter?.id || '' : '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const accounts = edit.kind === 'role' ? data.accounts.filter((a) => edit.row.allowedTypes.includes(a.type)) : [];
  const title = edit.kind === 'approve' ? `Approve: ${edit.label}` : edit.kind === 'role' ? `Map: ${edit.row.label}` : `Cost centre: ${edit.row.name}`;
  const submit = () => {
    setBusy(true);
    const call = edit.kind === 'approve' ? stockPostingsService.approve(edit.what, edit.key, reason)
      : edit.kind === 'role' ? stockPostingsService.setMapping(edit.row.role, account || null, centre || null, reason)
        : stockPostingsService.setCostCentre(edit.row.id, centre || null, reason);
    call.then(() => onDone(edit.kind === 'approve' ? 'Approved' : 'Saved — waiting for approval'))
      .catch((e) => { onError(serverMessage(e, 'Not saved.')); setBusy(false); });
  };
  return (
    <HmsModal title={title} onClose={onClose} busy={busy}
      description={edit.kind === 'approve' ? 'You confirm this matches the decision Accounts recorded. You cannot approve a mapping you set.' : 'Only accounts of a compatible type are listed. Saving sends it for approval.'}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" onClick={submit} disabled={busy || reason.trim().length < 5}>{edit.kind === 'approve' ? 'Approve' : 'Save'}</HmsButton></>}>
      {edit.kind === 'role' && (
        <>
          <HmsField label="Account" htmlFor="sp-acc" hint={`${edit.row.allowedTypes.join(' or ')} accounts from the chart of accounts`}>
            <select id="sp-acc" style={INPUT} value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="">— none (clear the mapping) —</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}{a.test ? ' (TEST)' : ''}</option>)}
            </select>
          </HmsField>
          {accounts.length === 0 && <HmsNotice tone="amber">The chart of accounts has no active {edit.row.allowedTypes.join('/')} account for this role. Accounts must create it first.</HmsNotice>}
        </>
      )}
      {edit.kind !== 'approve' && (
        <HmsField label="Cost centre" htmlFor="sp-cc" hint={edit.kind === 'role' ? 'Optional' : undefined}>
          <select id="sp-cc" style={INPUT} value={centre} onChange={(e) => setCentre(e.target.value)}>
            <option value="">— none —</option>
            {data.costCenters.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
          </select>
        </HmsField>
      )}
      <HmsField label="Reason" htmlFor="sp-reason" required hint="Kept in the change history (at least 5 characters)">
        <textarea id="sp-reason" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} />
      </HmsField>
    </HmsModal>
  );
};

export default StockPostingsView;
