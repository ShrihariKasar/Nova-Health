// Hospital Admin · Audit trail (hospital-admin plan phase 6, HMS bible 19.6). Replaces the "last 15 entries" list: one
// search over the hospital log, Billing's and Accounts' tamper-evident chains and Pharmacy's governance log, by date,
// department, person and words, with a sensitive-events view and a CSV export (the export is itself audited).
// New look (docs/HEALTHRAY_GAP.md section 25, phase HA6): entries as a table with the side panel, sentence-case pills,
// the tamper check in plain words, the entry's facts as rows in the panel (no figure strip). Old look unchanged.
import React, { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, ScrollText, ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  HmsBadge, HmsButton, HmsDetailBody, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsNotice, HmsRow, HmsSection, HmsStatStrip, INPUT, PANEL,
  resolveActiveKey,
} from '../../../components/hms';
import type { HmsListRow } from '../../../components/hms';
import { auditTrailService } from '../../../services/auditTrailService';
import type { AuditFilters, AuditResult } from '../../../services/auditTrailService';
import { T } from '../../../styles/tokens';
import { haChainText } from '../haRules';
import { useHaTag } from '../useHaTag';

type Notify = (message: string, tone?: 'success' | 'error') => void;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const serverMsg = (e: unknown, f: string) => String((e as { response?: { data?: { error?: string } } })?.response?.data?.error || f);

export const AdminAuditTrailView: React.FC<{ notify: Notify; initialFilter?: string }> = ({ notify, initialFilter }) => {
  const today = new Date();
  const [filters, setFilters] = useState<AuditFilters>({
    from: iso(new Date(today.getTime() - 30 * 86400000)), to: iso(today), department: '', actor: '', q: '', sensitive: initialFilter === 'sensitive',
  });
  const [draft, setDraft] = useState(filters);
  const [data, setData] = useState<AuditResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const { v2, tag } = useHaTag();
  const load = useCallback((f: AuditFilters) => {
    return auditTrailService.search(f, true).then((d) => { setData(d); setError(''); }).catch((e) => setError(serverMsg(e, 'The audit trail could not be loaded.'))).finally(() => setBusy(false));
  }, []);
  useEffect(() => { void load(filters); }, [load, filters]);

  const all = data?.rows || [];
  const q = search.trim().toLowerCase();
  const shown = all.filter((r) => !q || [r.title, r.action, r.detail, r.actor, r.reference, r.departmentName].some((x) => x.toLowerCase().includes(q)));
  const rows: HmsListRow[] = shown.map((r) => ({
    key: `${r.source}:${r.id}`, title: r.title,
    badge: r.sensitive ? tag('red', 'SENSITIVE') : v2 ? tag('gray', r.departmentName) : <HmsBadge tone="gray">{r.departmentName.toUpperCase()}</HmsBadge>,
    sub: `${r.actor}${r.actorRole ? ` · ${r.actorRole}` : ''}`, metaLeft: r.reference || r.sourceName, metaRight: when(r.at),
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const r = shown.find((x) => `${x.source}:${x.id}` === activeKey) || null;
  const apply = (next: AuditFilters) => { setBusy(true); setFilters(next); setDraft(next); setSelected(null); };
  const chain = data?.integrity;
  const chainBad = !!chain && ((chain.accounts && !chain.accounts.valid) || (chain.billing && !chain.billing.valid));
  if (error && !data) return <HmsNotice tone="red">{error}</HmsNotice>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {chain && v2 && (
        <HmsNotice tone={chainBad ? 'red' : 'green'}>
          Tamper check: {haChainText('Accounts', chain.accounts)} · {haChainText('Billing', chain.billing)}. The hospital log and the Pharmacy log are not chained yet.
        </HmsNotice>
      )}
      {chain && !v2 && (
        <HmsNotice tone={chainBad ? 'red' : 'green'}>
          Tamper check: Accounts chain {chain.accounts ? (chain.accounts.valid ? `intact (${chain.accounts.checked} entries)` : `BROKEN at entry #${chain.accounts.brokenAt}`) : 'unavailable'}
          {' · '}Billing chain {chain.billing ? (chain.billing.valid ? `intact (${chain.billing.checked} entries)` : `BROKEN at entry #${chain.billing.brokenAt}`) : 'unavailable'}.
          {' '}The hospital log and the Pharmacy log are not chained yet.
        </HmsNotice>
      )}
      {!!data?.unavailable.length && <HmsNotice tone="amber">Could not read: {data.unavailable.join(', ')}.</HmsNotice>}
      {!!data?.capped.length && <HmsNotice tone="amber">Only the latest 3,000 entries per log are searched in this date range ({data.capped.join(', ')}); narrow the dates to see older ones.</HmsNotice>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr)) auto', gap: '12px', alignItems: 'end', ...(v2 ? { ...PANEL } : { background: '#fff', border: '1px solid #e5e7eb', borderRadius: '14px' }), padding: '16px' }}>
        <HmsField label="From" htmlFor="au-from"><input id="au-from" type="date" style={INPUT} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></HmsField>
        <HmsField label="To" htmlFor="au-to"><input id="au-to" type="date" style={INPUT} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></HmsField>
        <HmsField label="Department" htmlFor="au-dept">
          <select id="au-dept" style={INPUT} value={draft.department} onChange={(e) => setDraft({ ...draft, department: e.target.value })}>
            <option value="">All departments</option>
            {(data?.departments || []).map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
          </select>
        </HmsField>
        <HmsField label="Person" htmlFor="au-actor"><input id="au-actor" style={INPUT} placeholder="Name" value={draft.actor} onChange={(e) => setDraft({ ...draft, actor: e.target.value })} /></HmsField>
        <div style={{ display: 'flex', gap: '8px' }}>
          <HmsButton variant="primary" icon={RefreshCw} onClick={() => apply({ ...draft })} disabled={busy}>{busy ? 'Searching…' : 'Search'}</HmsButton>
          <HmsButton icon={Download} onClick={() => void auditTrailService.exportCsv(filters).then(() => notify('Export downloaded and recorded in the audit trail.')).catch((e) => notify(serverMsg(e, 'Export failed.'), 'error'))}>Export CSV</HmsButton>
        </div>
      </div>
      <HmsMasterDetail
        listId="ha-audit-trail" title="Audit trail" total={data?.total ?? 0} rows={rows} search={search} onSearch={setSearch}
        description={data ? `${data.total} entries from ${new Date(data.from).toLocaleDateString('en-IN')} to ${new Date(data.to).toLocaleDateString('en-IN')}${data.total > data.shown ? `, latest ${data.shown} listed` : ''}. ${v2 ? 'View only' : 'Read-only'}.` : 'Every audit log in the hospital.'}
        {...(v2 ? { layout: 'table' as const, tableHeaders: { title: 'Entry', metaLeft: 'Reference', metaRight: 'When', badge: 'Department' } } : {})}
        searchPlaceholder="Filter these results: action, words, reference"
        pills={[
          { key: 'all', label: 'All', count: data?.totalAll ?? 0 },
          { key: 'sensitive', label: 'Sensitive', count: data?.sensitive ?? 0, tone: data?.sensitive ? 'red' : undefined },
        ]}
        activePill={filters.sensitive ? 'sensitive' : 'all'} onPill={(k) => apply({ ...filters, sensitive: k === 'sensitive' })}
        selectedKey={activeKey} onSelect={setSelected} primaryLabel="open" onPrimary={setSelected}
        detailLabel="Audit entry" emptyText={data === null ? 'Loading…' : 'Nothing recorded for these filters.'}
        renderDetail={() => {
          if (!r) return <HmsEmpty>{data === null ? 'Loading…' : 'Select an entry.'}</HmsEmpty>;
          return (
            <>
              <HmsDetailHeader icon={r.sensitive ? ShieldAlert : ScrollText} title={r.title} subtitle={`${r.departmentName} · ${r.sourceName}`}
                badge={r.sensitive ? tag('red', 'SENSITIVE') : undefined} />
              {!v2 && <HmsStatStrip items={[
                { label: 'When', value: when(r.at) },
                { label: 'Who', value: r.actor, note: r.actorRole || undefined },
                { label: 'Department', value: r.departmentName },
                { label: 'Severity', value: r.severity || '—', tone: r.sensitive ? 'red' : 'default' },
              ]} />}
              <HmsDetailBody>
                {r.sensitive && <HmsNotice tone="amber">Sensitive: access, limits, overrides, money reversals, controlled drugs, amendments or period locks are reviewed first.</HmsNotice>}
                <HmsSection title="Entry">
                  {v2 && <>
                    <HmsRow label="When" value={when(r.at)} />
                    <HmsRow label="Who" value={`${r.actor}${r.actorRole ? ` · ${r.actorRole}` : ''}`} />
                    <HmsRow label="Department" value={r.departmentName} />
                    <HmsRow label="Severity" value={r.severity ? tag(r.sensitive ? 'red' : 'gray', r.severity) : '—'} />
                  </>}
                  <HmsRow label="Action" value={<code>{r.action}</code>} />
                  <HmsRow label="Reference" value={r.reference || '—'} />
                  <HmsRow label="Detail" value={r.detail || '—'} />
                  <HmsRow label="Log" value={<span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>{['accounts', 'billing'].includes(r.source) && <ShieldCheck size={14} color={v2 ? T['st-done-text'] : '#16a34a'} />}{r.sourceName}</span>} last />
                </HmsSection>
              </HmsDetailBody>
            </>
          );
        }}
      />
    </div>
  );
};

export default AdminAuditTrailView;
