// Stock Controller sections (HMS bible 19.6): plan and record counts, review variances, watch stock health (expiry,
// quarantine, slow-moving) and the ledger's integrity. The controller counts; managers approve. Read-only elsewhere.
import React, { useState } from 'react';
import { ClipboardCheck, Scale, Truck } from 'lucide-react';
import {
  HMS, PANEL, HmsBadge, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsMasterDetail, HmsNotice,
  HmsRow, HmsSection, HmsStatStrip, HmsStatusPill, resolveActiveKey,
} from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { expiryPill, pickedKey } from '../invRules';
import { clsPill } from './controlRules';
import type { HmsListRow } from '../../../components/hms';
import type { InvControlRow } from '../../../services/inventoryService';
import type { ControlData } from './useControlData';
import { InvStatus, InvTag } from '../invUi';
import { TYPE_LABEL, day, locName, qty, when } from '../invFormat';
import { inr } from '../procurement/procFormat';

export interface ControlActions { count: (rowId?: string) => void }

export interface ControlViewProps {
  data: ControlData;
  loading: boolean;
  initialFilter?: string;
  act: ControlActions;
  onNavigate: (tab: string, filter?: string) => void;
}

const list = <T,>(v: T[] | null) => v || [];
const has = (q: string, ...parts: (string | null | undefined)[]) => !q || parts.join(' ').toLowerCase().includes(q);
const clsTone = (c: string) => (c === 'A' ? 'red' : c === 'B' ? 'amber' : 'gray');
/** Value class: the old badge in the old look, "Class A" pill in the new look (section 22, I6). */
const ClsTag: React.FC<{ cls: string }> = ({ cls }) => {
  const v2 = useUiPrefs().theme === 'v2';
  if (!v2) return <HmsBadge tone={clsTone(cls)}>{`CLASS ${cls}`}</HmsBadge>;
  const p = clsPill(cls);
  return <HmsStatusPill state={p.state} label={p.label} />;
};
/** Expiry: the old badge in the old look, the shared expiry pill ("Expired 4 days ago") in the new look (section 22, I6). */
const ExpTag: React.FC<{ days: number | null }> = ({ days }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const p = expiryPill(days);
  if (!v2 || !p) return <InvTag tone={(days ?? 0) < 0 ? 'red' : (days ?? 0) <= 30 ? 'amber' : 'gray'}>{expText(days).toUpperCase()}</InvTag>;
  return <HmsStatusPill state={p.state} label={p.label} />;
};
const expText = (d: number | null) => (d === null ? 'No expiry' : d < 0 ? `Expired ${-d}d ago` : d === 0 ? 'Expires today' : `${d} days left`);

/* ------------------------------------------------------------------ shared row detail */

const RowDetail: React.FC<{ r: InvControlRow; data: ControlData; act: ControlActions }> = ({ r, data, act }) => {
  const history = list(data.sources.counts).filter((c) => c.batch === r.batch && c.location === r.location).slice(0, 6);
  const canCount = !r.restricted && !r.controlled;
  return (
    <>
      <HmsDetailHeader icon={ClipboardCheck} title={r.item} badge={<ClsTag cls={r.cls} />}
        subtitle={`${r.code} · batch ${r.batch} · ${r.locationName} · ${TYPE_LABEL[r.type] || r.type}`} />
      <HmsStatStrip items={[
        { label: 'Ledger quantity', value: qty(r.quantity), note: `${inr(r.cost)} each` },
        { label: 'Value', value: inr(r.value) },
        { label: 'Last counted', value: r.lastCounted ? day(r.lastCounted) : 'Never', note: r.lastCountNumber || undefined },
        { label: 'Count due', value: day(r.countDueOn), tone: r.countOverdue ? 'red' : 'default', note: `every ${data.sources.control?.cycleDays[r.cls] ?? '—'} days` },
      ]} />
      <HmsDetailBody>
        {!canCount && <HmsNotice tone="amber">{r.restricted ? 'Vault stock' : 'Controlled drug'}: counted in the witnessed controlled-drug stock-take, not here.</HmsNotice>}
        {r.quarantined && <HmsNotice tone="red">Quarantined: not to be issued. The Inventory Manager decides return or write-off.</HmsNotice>}
        <HmsSection title="Shelf health">
          <HmsRow label="Expiry" value={`${day(r.expiry)} · ${expText(r.daysToExpiry)}`} />
          <HmsRow label="Last movement" value={r.lastMovement ? when(r.lastMovement) : '—'} hint={r.slowMoving ? `No movement for ${r.idleDays} days (slow-moving)` : `${r.idleDays} days ago`} last />
        </HmsSection>
        <HmsSection title="Count history here">
          {history.length === 0 ? <HmsEmpty>Never counted at this location.</HmsEmpty>
            : history.map((c, i) => <HmsRow key={c.id} label={`${c.number} · ${c.reason}`} hint={`${when(c.at)} · ${c.by || '—'}`}
              value={<InvStatus status={c.status} label={`${c.difference > 0 ? '+' : ''}${c.difference}`} />} last={i === history.length - 1} />)}
        </HmsSection>
      </HmsDetailBody>
      {canCount && <HmsDetailFooter><HmsButton variant="primary" block icon={ClipboardCheck} onClick={() => act.count(r.id)}>Blind count</HmsButton></HmsDetailFooter>}
    </>
  );
};

/* ------------------------------------------------------------------ today */

export const ControlTodayView: React.FC<ControlViewProps> = ({ data, loading, onNavigate }) => {
  const expired = list(data.rows).filter((r) => r.daysToExpiry !== null && r.daysToExpiry < 0);
  const queues = [
    { key: 'due', label: 'Counts overdue', tab: 'plan', filter: 'overdue', empty: 'Every shelf is within its count cycle.',
      items: data.overdue && data.overdue.map((r) => ({ id: r.id, title: `${r.item} · ${r.locationName}`, note: `Class ${r.cls} · due ${day(r.countDueOn)} · ${inr(r.value)}` })) },
    { key: 'wait', label: 'Counts waiting for an approver', tab: 'counts', filter: 'Pending approval', empty: 'No count waits for approval.',
      items: data.waiting && data.waiting.map((c) => ({ id: c.id, title: `${c.number} · ${c.item}`, note: `${c.locationName} · ${c.difference > 0 ? '+' : ''}${c.difference} · ${inr(c.value)}` })) },
    { key: 'exp', label: 'Expired stock on shelves', tab: 'expiry', filter: 'expired', empty: 'Nothing expired on any shelf.',
      items: data.rows && expired.map((r) => ({ id: r.id, title: `${r.item} · ${r.locationName}`, note: `${expText(r.daysToExpiry)} · ${qty(r.quantity)} units` })) },
    { key: 'diff', label: 'Transfer differences open', tab: 'differences', empty: 'No short receipt is open.',
      items: data.differences && data.differences.map((t) => ({ id: t.id, title: `${t.number} · ${t.from} → ${t.to}`, note: t.lines.filter((l) => l.received !== null && l.received < l.sent && !l.resolution).map((l) => `${l.item} short ${l.sent - (l.received || 0)}`).join(', ') })) },
  ];
  const ledger = data.sources.control?.ledger;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {ledger && !ledger.ok && (
        <HmsNotice tone="red" action={<HmsButton size="sm" onClick={() => onNavigate('ledger')}>Open ledger check</HmsButton>}>
          The stock ledger disagrees with itself in {ledger.count} place{ledger.count === 1 ? '' : 's'}. Investigate before posting more counts.
        </HmsNotice>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
        {queues.map((qd) => (
          <div key={qd.key} style={{ ...PANEL, padding: '18px 20px' }}>
            <HmsSection title={qd.label} right={<HmsButton size="sm" onClick={() => onNavigate(qd.tab, qd.filter)}>Open</HmsButton>}>
              {qd.items === null ? <HmsEmpty>{loading ? 'Loading…' : 'Unavailable'}</HmsEmpty>
                : qd.items.length === 0 ? <HmsEmpty>{qd.empty}</HmsEmpty>
                  : qd.items.slice(0, 5).map((it, i, all) => <HmsRow key={it.id} label={it.title} hint={it.note} last={i === all.length - 1} />)}
              {qd.items && qd.items.length > 5 && <div style={{ fontSize: '12px', color: HMS.textMuted, paddingTop: '8px' }}>+ {qd.items.length - 5} more</div>}
            </HmsSection>
          </div>
        ))}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ count plan */

export const ControlPlanView: React.FC<ControlViewProps> = ({ data, loading, initialFilter, act }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'overdue');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(data.countable);
  const sets: Record<string, InvControlRow[]> = {
    overdue: list(data.overdue), A: all.filter((r) => r.cls === 'A'), B: all.filter((r) => r.cls === 'B'), C: all.filter((r) => r.cls === 'C'),
    never: all.filter((r) => !r.lastCounted), all,
  };
  const shown = (sets[pill] || sets.overdue).filter((r) => has(q, r.item, r.code, r.batch, r.locationName, r.location));
  const rows: HmsListRow[] = shown.map((r) => ({
    key: r.id, title: r.item, badge: r.countOverdue ? <InvTag tone="red">DUE</InvTag> : <ClsTag cls={r.cls} />,
    sub: `${r.code} · ${r.batch} · ${r.locationName}`, metaLeft: r.lastCounted ? `Counted ${day(r.lastCounted)}` : 'Never counted', metaRight: inr(r.value),
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I6): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const r = shown.find((x) => x.id === activeKey) || null;
  const cyc = data.sources.control?.cycleDays || {};
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Item', metaLeft: 'Last counted', metaRight: 'Value', badge: 'Status' }}
      listId="sc-plan" title="Count plan" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description={`Cycle counting by value: class A every ${cyc.A ?? '—'} days, B every ${cyc.B ?? '—'}, C every ${cyc.C ?? '—'}. Vault and controlled drugs have their own witnessed stock-take.`}
      searchPlaceholder="Search item, code, batch or location"
      pills={[{ key: 'overdue', label: 'Due now', count: sets.overdue.length, tone: sets.overdue.length ? 'red' : undefined }, { key: 'A', label: 'Class A', count: sets.A.length },
        { key: 'B', label: 'Class B', count: sets.B.length }, { key: 'C', label: 'Class C', count: sets.C.length },
        { key: 'never', label: 'Never counted', count: sets.never.length, tone: sets.never.length ? 'amber' : undefined }, { key: 'all', label: 'All', count: all.length }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="count" onPrimary={(k) => act.count(k)}
      headerAction={<HmsButton variant="primary" icon={ClipboardCheck} onClick={() => act.count(r?.id)} title="Blind count (Alt+N)" aria-keyshortcuts="Alt+N">Count</HmsButton>}
      detailLabel="Shelf detail" emptyText={loading ? 'Loading…' : 'Nothing in this list.'}
      renderDetail={() => (r ? <RowDetail r={r} data={data} act={act} /> : <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>)}
    />
  );
};

/* ------------------------------------------------------------------ counts & variances */

export const ControlCountsView: React.FC<ControlViewProps> = ({ data, loading, initialFilter }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'Pending approval');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(data.sources.counts);
  const sets: Record<string, typeof all> = {
    'Pending approval': all.filter((c) => c.status === 'Pending approval'), variance: all.filter((c) => c.status === 'Posted' && c.difference !== 0),
    exact: all.filter((c) => c.status === 'Posted' && c.difference === 0), Rejected: all.filter((c) => c.status === 'Rejected'),
  };
  const shown = (sets[pill] || sets['Pending approval']).filter((c) => has(q, c.number, c.item, c.code, c.batch, c.locationName, c.by));
  const rows: HmsListRow[] = shown.map((c) => ({
    key: c.id, title: `${c.item} · ${c.locationName}`, badge: <InvStatus status={c.status} label={c.difference ? `${c.difference > 0 ? '+' : ''}${c.difference}` : 'EXACT'} />,
    sub: `${c.number} · ${c.batch} · ${c.reason}`, metaLeft: `${c.by || '—'} · ${when(c.at)}`, metaRight: inr(c.value),
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I6): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const c = shown.find((x) => x.id === activeKey) || null;
  const accuracy = (sets.exact.length + sets.variance.length) ? Math.round((100 * sets.exact.length) / (sets.exact.length + sets.variance.length)) : null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Item · location', metaLeft: 'Counted by', metaRight: 'Value', badge: 'Difference' }}
      listId="sc-counts" title="Counts & variances" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description={`Every count at every store. Count accuracy: ${accuracy === null ? '—' : `${accuracy}% exact`}. Differences above the limit wait for an approver at their level; the counter never approves.`}
      searchPlaceholder="Search number, item, batch, location or person"
      pills={[{ key: 'Pending approval', label: 'Waiting', count: sets['Pending approval'].length, tone: sets['Pending approval'].length ? 'amber' : undefined },
        { key: 'variance', label: 'Variances', count: sets.variance.length }, { key: 'exact', label: 'Exact', count: sets.exact.length }, { key: 'Rejected', label: 'Rejected', count: sets.Rejected.length }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="open" detailLabel="Count detail" emptyText={loading ? 'Loading…' : 'No count here.'}
      renderDetail={() => {
        if (!c) return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
        return (
          <>
            <HmsDetailHeader icon={Scale} title={c.number} badge={<InvStatus status={c.status} />} subtitle={`${c.item} · ${c.code} · batch ${c.batch} · ${c.locationName}`} />
            <HmsStatStrip items={[
              { label: 'Counted', value: qty(c.counted) },
              { label: 'Difference', value: `${c.difference > 0 ? '+' : ''}${c.difference}`, tone: c.difference ? (c.difference < 0 ? 'red' : 'amber') : 'green' },
              { label: 'Value at cost', value: inr(c.value) },
              { label: 'Approved by', value: c.approvedBy || '—' },
            ]} />
            <HmsDetailBody>
              {c.status === 'Pending approval' && <HmsNotice tone="amber">Waits for the {c.requiredLevel.replace(/_/g, ' ').toLowerCase()} or above. The ledger changes only when it is approved.</HmsNotice>}
              <HmsSection title="Count">
                <HmsRow label="Counted by" value={c.by || '—'} hint={when(c.at)} />
                <HmsRow label="Reason" value={c.reason} />
                <HmsRow label="Note" value={c.note || '—'} last />
              </HmsSection>
            </HmsDetailBody>
          </>
        );
      }}
    />
  );
};

/* ------------------------------------------------------------------ stock health */

const HealthList: React.FC<ControlViewProps & { kind: 'expiry' | 'quarantine' | 'slow' }> = ({ data, loading, initialFilter, act, kind }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || (kind === 'expiry' ? 'expired' : 'all'));
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const rows0 = list(data.rows);
  const base = kind === 'expiry' ? rows0.filter((r) => r.daysToExpiry !== null && r.daysToExpiry <= 90)
    : kind === 'quarantine' ? rows0.filter((r) => r.quarantined) : rows0.filter((r) => r.slowMoving).sort((a, b) => b.idleDays - a.idleDays);
  const sets: Record<string, InvControlRow[]> = kind === 'expiry'
    ? { expired: base.filter((r) => (r.daysToExpiry ?? 0) < 0), d30: base.filter((r) => (r.daysToExpiry ?? 0) >= 0 && (r.daysToExpiry ?? 0) <= 30), d90: base.filter((r) => (r.daysToExpiry ?? 0) > 30) }
    : { all: base };
  const shown = (sets[pill] || Object.values(sets)[0]).filter((r) => has(q, r.item, r.code, r.batch, r.locationName));
  const rows: HmsListRow[] = shown.map((r) => ({
    key: r.id, title: r.item,
    badge: kind === 'slow' ? <InvTag tone="amber">{`${r.idleDays}d IDLE`}</InvTag> : kind === 'quarantine' ? <InvTag tone="red">QUARANTINED</InvTag>
      : <ExpTag days={r.daysToExpiry} />,
    sub: `${r.code} · ${r.batch} · ${r.locationName}`, metaLeft: `${qty(r.quantity)} units`, metaRight: inr(r.value),
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I6): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const r = shown.find((x) => x.id === activeKey) || null;
  const total = shown.reduce((a, x) => a + Number(x.value), 0);
  const meta = {
    expiry: { title: 'Expiry across stores', desc: 'Expired or expiring within 90 days on any shelf. Expired stock must come off the shelf; the Inventory Manager quarantines, returns or writes it off.',
      pills: [{ key: 'expired', label: 'Expired', count: sets.expired?.length || 0, tone: sets.expired?.length ? 'red' as const : undefined }, { key: 'd30', label: '≤ 30 days', count: sets.d30?.length || 0, tone: sets.d30?.length ? 'amber' as const : undefined }, { key: 'd90', label: '31–90 days', count: sets.d90?.length || 0 }] },
    quarantine: { title: 'Quarantined stock', desc: 'Held back from issue. Each needs a decision: return to supplier or write off.', pills: undefined },
    slow: { title: 'Slow-moving stock', desc: `No movement for ${data.sources.control?.slowMovingDays ?? 90} days or more: tied-up value, expiry risk, a candidate for transfer or a lower reorder level.`, pills: undefined },
  }[kind];
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Item', metaLeft: 'Quantity', metaRight: 'Value', badge: 'Status' }}
      listId={`sc-${kind}`} title={meta.title} total={base.length} rows={rows} search={search} onSearch={setSearch}
      description={`${meta.desc} Value shown: ${inr(total)}.`} searchPlaceholder="Search item, code, batch or location"
      pills={meta.pills} activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="count" onPrimary={(k) => { const x = shown.find((y) => y.id === k); if (x && !x.restricted && !x.controlled) act.count(k); }}
      detailLabel="Shelf detail" emptyText={loading ? 'Loading…' : 'Nothing here.'}
      renderDetail={() => (r ? <RowDetail r={r} data={data} act={act} /> : <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>)}
    />
  );
};

export const ControlExpiryView: React.FC<ControlViewProps> = (p) => <HealthList {...p} kind="expiry" />;
export const ControlQuarantineView: React.FC<ControlViewProps> = (p) => <HealthList {...p} kind="quarantine" />;
export const ControlSlowView: React.FC<ControlViewProps> = (p) => <HealthList {...p} kind="slow" />;

/* ------------------------------------------------------------------ integrity */

export const ControlLedgerView: React.FC<ControlViewProps> = ({ data, loading }) => {
  const ledger = data.sources.control?.ledger;
  const byLoc: Record<string, { name: string; units: number; value: number; lines: number }> = {};
  for (const r of list(data.rows)) {
    const x = byLoc[r.location] || (byLoc[r.location] = { name: r.locationName, units: 0, value: 0, lines: 0 });
    x.units += r.quantity;
    x.value += Number(r.value);
    x.lines += 1;
  }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '16px', alignItems: 'start' }}>
      <div style={{ ...PANEL, padding: '18px 20px' }}>
        <HmsSection title="Ledger consistency" right={ledger ? <InvTag tone={ledger.ok ? 'green' : 'red'}>{ledger.ok ? 'AGREES' : `${ledger.count} PROBLEM${ledger.count === 1 ? '' : 'S'}`}</InvTag> : undefined}>
          {!ledger ? <HmsEmpty>{loading ? 'Loading…' : 'Unavailable'}</HmsEmpty>
            : ledger.ok ? <HmsEmpty>Every balance equals its opening figure plus its movements, and every batch total equals its balances.</HmsEmpty>
              : ledger.problems.map((p, i) => <HmsRow key={`${i}-${p}`} label={p} last={i === ledger.problems.length - 1} />)}
        </HmsSection>
      </div>
      <div style={{ ...PANEL, padding: '18px 20px' }}>
        <HmsSection title="Stock on shelves by location">
          {Object.keys(byLoc).length === 0 ? <HmsEmpty>{loading ? 'Loading…' : 'No stock.'}</HmsEmpty>
            : Object.entries(byLoc).sort((a, b) => b[1].value - a[1].value).map(([code, x], i, all) => (
              <HmsRow key={code} label={x.name} hint={`${x.lines} batch line${x.lines === 1 ? '' : 's'} · ${qty(x.units)} units`} value={inr(x.value)} last={i === all.length - 1} />
            ))}
        </HmsSection>
      </div>
    </div>
  );
};

export const ControlDifferencesView: React.FC<ControlViewProps> = ({ data, loading }) => {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(data.differences);
  const shown = all.filter((t) => has(q, t.number, t.from, t.to, ...t.lines.map((l) => `${l.item} ${l.batch}`)));
  const rows: HmsListRow[] = shown.map((t) => ({
    key: t.id, title: `${t.number} · ${locName(data.sources.locations, t.from)} → ${locName(data.sources.locations, t.to)}`, badge: <InvTag tone="red">SHORT</InvTag>,
    sub: t.lines.filter((l) => l.received !== null && l.received < l.sent && !l.resolution).map((l) => `${l.item} short ${l.sent - (l.received || 0)}`).join(', '),
    metaLeft: `Received ${when(t.receivedAt)}`, metaRight: t.receivedBy || '—',
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I6): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const t = shown.find((x) => x.id === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Transfer', metaLeft: 'Received', metaRight: 'Received by', badge: 'Status' }}
      listId="sc-differences" title="Transfer differences" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="Stock sent but not all received: it sits in transit until the Inventory Manager resolves it (returned, or written off). Investigate the gap."
      searchPlaceholder="Search transfer, location, item or batch" selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="open" detailLabel="Transfer detail" emptyText={loading ? 'Loading…' : 'No short receipt is open.'}
      renderDetail={() => {
        if (!t) return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
        return (
          <>
            <HmsDetailHeader icon={Truck} title={t.number} badge={<InvTag tone="red">SHORT</InvTag>} subtitle={`${locName(data.sources.locations, t.from)} → ${locName(data.sources.locations, t.to)}${t.requisition ? ` · ${t.requisition}` : ''}`} />
            <HmsStatStrip items={[
              { label: 'Sent', value: when(t.sentAt), note: t.sentBy || undefined }, { label: 'Received', value: when(t.receivedAt), note: t.receivedBy || undefined },
              { label: 'Lines', value: t.lines.length }, { label: 'Short units', value: qty(t.lines.reduce((a, l) => a + (l.received === null ? 0 : l.sent - l.received), 0)), tone: 'red' },
            ]} />
            <HmsDetailBody>
              <HmsNotice tone="blue">The Inventory Manager resolves each short line; the stock controller investigates (packing, the journey, the receiving count).</HmsNotice>
              <HmsSection title="Lines">
                {t.lines.map((l, i) => <HmsRow key={l.id} label={`${l.item} · ${l.batch}`} hint={l.resolution ? `${l.resolution}: ${l.resolutionReason}` : undefined}
                  value={`${qty(l.received)} of ${qty(l.sent)}`} last={i === t.lines.length - 1} />)}
              </HmsSection>
            </HmsDetailBody>
          </>
        );
      }}
    />
  );
};

