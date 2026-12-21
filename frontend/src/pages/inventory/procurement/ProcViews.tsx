// Procurement Officer sections (HMS bible 19.6), in the order the buyer works: approved requests to order, open orders
// to chase, what needs buying, who to buy from, then budgets, emergency purchases and receipts for control.
// Dialogs are opened by the workspace.
import React, { useState } from 'react';
import { CalendarClock, FilePlus2, Phone, ShoppingCart, Siren, Store, Wallet, XCircle } from 'lucide-react';
import {
  HMS, PANEL, HmsBadge, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsMasterDetail, HmsNotice,
  HmsProgress, HmsRow, HmsSection, HmsStatStrip, resolveActiveKey,
} from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { pickedKey } from '../invRules';
import { reorderSuggest } from './procRules';
import type { HmsListRow } from '../../../components/hms';
import type { InvPurchaseOrder, InvPurchaseRequest } from '../../../services/inventoryService';
import type { ProcData, ReorderNeed } from './useProcurementData';
import { InvStatus, InvTag } from '../invUi';
import { TYPE_LABEL, day, qty, when } from '../invFormat';
import { DEPARTMENTS, daysUntil, inr } from './procFormat';

export interface ProcActions {
  issue: (pr: InvPurchaseRequest) => void;
  reschedule: (po: InvPurchaseOrder) => void;
  cancel: (po: InvPurchaseOrder) => void;
  raise: (itemId?: string, suggested?: number) => void;
}

export interface ProcViewProps {
  data: ProcData;
  loading: boolean;
  initialFilter?: string;
  act: ProcActions;
  onNavigate: (tab: string, filter?: string) => void;
}

const list = <T,>(v: T[] | null) => v || [];
const has = (q: string, ...parts: (string | null | undefined)[]) => !q || parts.join(' ').toLowerCase().includes(q);
const deptName = (code: string) => DEPARTMENTS.find(([c]) => c === code)?.[1] || code;
const dueText = (o: InvPurchaseOrder) => {
  const d = daysUntil(o.expected);
  if (d === null) return 'No date';
  if (d < 0) return `${-d}d overdue`;
  return d === 0 ? 'Due today' : `Due in ${d}d`;
};

/* ------------------------------------------------------------------ today */

export const ProcTodayView: React.FC<ProcViewProps> = ({ data, loading, onNavigate }) => {
  const queues: { key: string; label: string; items: { id: string; title: string; note: string }[] | null; tab: string; filter?: string; empty: string }[] = [
    { key: 'order', label: 'Approved requests to order', tab: 'requests', filter: 'Approved', empty: 'Nothing approved waits to be ordered.',
      items: data.toOrder && data.toOrder.map((r) => ({ id: r.id, title: `${r.number} · ${deptName(r.department)}`, note: `${r.lines.map((l) => `${l.item} × ${l.quantity}`).join(', ')} · ${inr(r.value)}` })) },
    { key: 'late', label: 'Overdue deliveries to chase', tab: 'orders', filter: 'overdue', empty: 'No delivery is overdue.',
      items: data.overdue && data.overdue.map((o) => ({ id: o.id, title: `${o.number} · ${o.supplier}`, note: `${dueText(o)} · was due ${day(o.expected)}` })) },
    { key: 'soon', label: 'Deliveries due this week', tab: 'orders', filter: 'soon', empty: 'Nothing due in the next 7 days.',
      items: data.dueSoon && data.dueSoon.map((o) => ({ id: o.id, title: `${o.number} · ${o.supplier}`, note: `${dueText(o)} · ${inr(o.total)}` })) },
    { key: 'need', label: 'Below reorder, nothing on order', tab: 'reorder', filter: 'uncovered', empty: 'Every item below its reorder level is already being bought.',
      items: data.needs && data.needs.filter((n) => !n.covered).map((n) => ({ id: n.item.id, title: n.item.name, note: `${qty(n.item.total)} in stock · reorder at ${qty(n.item.reorderLevel)}` })) },
  ];
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
      {queues.map((q) => (
        <div key={q.key} style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title={q.label} right={<HmsButton size="sm" onClick={() => onNavigate(q.tab, q.filter)}>Open</HmsButton>}>
            {q.items === null ? <HmsEmpty>{loading ? 'Loading…' : 'Unavailable'}</HmsEmpty>
              : q.items.length === 0 ? <HmsEmpty>{q.empty}</HmsEmpty>
                : q.items.slice(0, 5).map((it, i, all) => <HmsRow key={it.id} label={it.title} hint={it.note} last={i === all.length - 1} />)}
            {q.items && q.items.length > 5 && <div style={{ fontSize: '12px', color: HMS.textMuted, paddingTop: '8px' }}>+ {q.items.length - 5} more</div>}
          </HmsSection>
        </div>
      ))}
    </div>
  );
};

/* ------------------------------------------------------------------ requests */

export const ProcRequestsView: React.FC<ProcViewProps> = ({ data, loading, initialFilter, act }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'Approved');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(data.sources.requests);
  const groups: Record<string, string[]> = { Approved: ['Approved'], 'Pending approval': ['Pending approval', 'Draft'], ordered: ['PO issued', 'Receiving', 'Closed'], Rejected: ['Rejected'] };
  const inGroup = (k: string) => all.filter((r) => (groups[k] || groups.Approved).includes(r.status));
  const shown = inGroup(pill).filter((r) => has(q, r.number, r.supplier, r.department, r.requestedBy, ...r.lines.map((l) => l.item)));
  const rows: HmsListRow[] = shown.map((r) => ({
    key: r.id, title: `${r.number} · ${deptName(r.department)}`, badge: <InvStatus status={r.status} />,
    sub: r.lines.map((l) => `${l.item} × ${l.quantity}`).join(', '), metaLeft: r.supplier || 'No supplier', metaRight: inr(r.value),
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I5): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const r = shown.find((x) => x.id === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Request · department', metaLeft: 'Supplier', metaRight: 'Value', badge: 'Status' }}
      listId="pr-requests" title="Purchase requests" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="Approved requests wait for you to order them; the rest are shown for follow-up."
      searchPlaceholder="Search number, department, supplier or item"
      pills={[{ key: 'Approved', label: 'To order', count: inGroup('Approved').length, tone: inGroup('Approved').length ? 'amber' : undefined },
        { key: 'Pending approval', label: 'Awaiting approval', count: inGroup('Pending approval').length },
        { key: 'ordered', label: 'Ordered', count: inGroup('ordered').length }, { key: 'Rejected', label: 'Rejected', count: inGroup('Rejected').length }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="order" onPrimary={(k) => { const x = shown.find((y) => y.id === k); if (x?.status === 'Approved') act.issue(x); }}
      headerAction={<HmsButton icon={FilePlus2} onClick={() => act.raise()} title="Raise a purchase request (Alt+N)" aria-keyshortcuts="Alt+N">Raise</HmsButton>}
      detailLabel="Request detail" emptyText={loading ? 'Loading…' : 'Nothing here.'}
      renderDetail={() => {
        if (!r) return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
        return (
          <>
            <HmsDetailHeader icon={ShoppingCart} title={r.number} badge={<InvStatus status={r.status} />}
              subtitle={`${deptName(r.department)} · raised by ${r.requestedBy || '—'} · ${when(r.createdAt)}`} />
            <HmsStatStrip items={[
              { label: 'Approved value', value: inr(r.value) },
              { label: 'Approved by', value: r.approvedBy || '—', note: r.approvedAt ? when(r.approvedAt) : undefined },
              { label: 'Preferred supplier', value: r.supplier || '—' },
              { label: 'Order', value: r.poNumber || '—' },
            ]} />
            <HmsDetailBody>
              {r.status === 'Rejected' && <HmsNotice tone="red">Rejected: {r.rejectionReason || 'no reason given'}.</HmsNotice>}
              {r.notes && <HmsSection title="Notes"><div style={{ fontSize: '14px', color: HMS.text }}>{r.notes}</div></HmsSection>}
              <HmsSection title="Lines">
                {r.lines.map((l, i) => (
                  <HmsRow key={l.id} label={`${l.item} × ${qty(l.quantity)}`}
                    hint={l.lastPaid ? `Last paid ${inr(l.lastPaid.price)} to ${l.lastPaid.supplier} · ${day(l.lastPaid.at)}` : 'Never bought before'}
                    value={`${inr(l.unitCost)} / unit`} last={i === r.lines.length - 1} />
                ))}
              </HmsSection>
            </HmsDetailBody>
            {r.status === 'Approved' && <HmsDetailFooter><HmsButton variant="primary" block icon={ShoppingCart} onClick={() => act.issue(r)}>Order on agreed terms</HmsButton></HmsDetailFooter>}
          </>
        );
      }}
    />
  );
};

/* ------------------------------------------------------------------ orders */

export const ProcOrdersView: React.FC<ProcViewProps> = ({ data, loading, initialFilter, act }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'open');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(data.sources.orders);
  const sets: Record<string, InvPurchaseOrder[]> = {
    open: list(data.openOrders), overdue: list(data.overdue), soon: list(data.dueSoon),
    PARTIALLY_RECEIVED: all.filter((o) => o.status === 'PARTIALLY_RECEIVED'), COMPLETED: all.filter((o) => o.status === 'COMPLETED'),
    CANCELLED: all.filter((o) => o.status === 'CANCELLED'),
  };
  const shown = (sets[pill] || sets.open).filter((o) => has(q, o.number, o.supplier, o.prNumber, o.department, ...o.lines.map((l) => l.item)));
  const supplier = (o: InvPurchaseOrder) => list(data.sources.suppliers).find((s) => s.id === o.supplierId) || null;
  const rows: HmsListRow[] = shown.map((o) => {
    const ordered = o.lines.reduce((a, l) => a + l.ordered, 0);
    const got = o.lines.reduce((a, l) => a + (l.ordered - l.outstanding), 0);
    const open = ['ISSUED', 'PARTIALLY_RECEIVED'].includes(o.status);
    return {
      key: o.id, title: `${o.number} · ${o.supplier}`,
      badge: o.overdue ? <InvTag tone="red">OVERDUE</InvTag> : <InvStatus status={o.status} />,
      sub: o.lines.map((l) => `${l.item} × ${l.ordered}`).join(', '), metaLeft: open ? dueText(o) : `Issued ${day(o.issuedAt)}`, metaRight: inr(o.total),
      progress: open && ordered ? { pct: Math.round((100 * got) / ordered), doneLabel: 'Fully received', tone: o.overdue ? 'red' : 'blue' } : undefined,
    };
  });
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I5): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const o = shown.find((x) => x.id === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Order · supplier', metaLeft: 'Due', metaRight: 'Value', badge: 'Status' }}
      listId="pr-orders" title="Purchase orders" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="Orders with suppliers: chase what is late, record new promised dates, cancel what can't be supplied."
      searchPlaceholder="Search order, supplier, request or item"
      pills={[{ key: 'open', label: 'Open', count: sets.open.length }, { key: 'overdue', label: 'Overdue', count: sets.overdue.length, tone: sets.overdue.length ? 'red' : undefined },
        { key: 'soon', label: 'Due ≤ 7 days', count: sets.soon.length }, { key: 'PARTIALLY_RECEIVED', label: 'Part received', count: sets.PARTIALLY_RECEIVED.length },
        { key: 'COMPLETED', label: 'Completed', count: sets.COMPLETED.length }, { key: 'CANCELLED', label: 'Cancelled', count: sets.CANCELLED.length }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="new date" onPrimary={(k) => { const x = shown.find((y) => y.id === k); if (x && ['ISSUED', 'PARTIALLY_RECEIVED'].includes(x.status)) act.reschedule(x); }}
      detailLabel="Order detail" emptyText={loading ? 'Loading…' : 'No order here.'}
      renderDetail={() => {
        if (!o) return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
        const s = supplier(o);
        const open = ['ISSUED', 'PARTIALLY_RECEIVED'].includes(o.status);
        const history = o.notes.split('\n').filter(Boolean);
        return (
          <>
            <HmsDetailHeader icon={ShoppingCart} title={o.number} badge={o.overdue ? <InvTag tone="red">OVERDUE</InvTag> : <InvStatus status={o.status} />}
              subtitle={`${o.supplier} · for ${deptName(o.department)} · ${o.prNumber || 'no request'} · issued by ${o.issuedBy || '—'}`} />
            <HmsStatStrip items={[
              { label: 'Promised', value: day(o.expected), note: open ? dueText(o) : undefined, tone: o.overdue ? 'red' : 'default' },
              { label: 'Value', value: inr(o.total) },
              { label: 'Receipts', value: o.receipts.length || '—', note: o.receipts.join(', ') || undefined },
              { label: 'Arrives at', value: o.receiveLocation || '—' },
            ]} />
            <HmsDetailBody>
              {o.overdue && <HmsNotice tone="red">Late. Call the supplier, then record the date they now promise, or cancel if they can't supply.</HmsNotice>}
              <HmsSection title="Lines">
                {o.lines.map((l, i) => (
                  <HmsRow key={l.id} label={`${l.item} × ${qty(l.ordered)}`} hint={`${inr(l.price)} / unit`}
                    value={l.outstanding ? `${qty(l.ordered - l.outstanding)} received · ${qty(l.outstanding)} to come` : '✓ received'} last={i === o.lines.length - 1} />
                ))}
              </HmsSection>
              {s && (
                <HmsSection title="Supplier contact">
                  <HmsRow label="Contact" value={s.contact || '—'} />
                  <HmsRow label="Phone" value={s.phone || '—'} />
                  <HmsRow label="Email" value={s.email || '—'} />
                  <HmsRow label="Record" value={`${s.onTimePct === null ? 'No delivery history' : `${s.onTimePct}% on time`} · ${s.ordersOverdue} overdue now`} last />
                </HmsSection>
              )}
              {history.length > 0 && (
                <HmsSection title="History" defaultOpen={false}>
                  {history.map((h, i) => <HmsRow key={`${i}-${h}`} label={h} last={i === history.length - 1} />)}
                </HmsSection>
              )}
            </HmsDetailBody>
            {open && (
              <HmsDetailFooter>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', width: '100%' }}>
                  <HmsButton variant="primary" block icon={CalendarClock} onClick={() => act.reschedule(o)}>New promised date</HmsButton>
                  <HmsButton variant="danger" block icon={XCircle} onClick={() => act.cancel(o)} disabled={o.receipts.length > 0}
                    title={o.receipts.length ? 'Goods have arrived against it' : undefined}>Cancel order</HmsButton>
                </div>
              </HmsDetailFooter>
            )}
          </>
        );
      }}
    />
  );
};

/* ------------------------------------------------------------------ reorder needs */

export const ProcReorderView: React.FC<ProcViewProps> = ({ data, loading, initialFilter, act }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'uncovered');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(data.needs);
  const sets: Record<string, ReorderNeed[]> = { uncovered: all.filter((n) => !n.covered), covered: all.filter((n) => n.covered), all };
  const shown = (sets[pill] || sets.uncovered).filter((n) => has(q, n.item.name, n.item.code, n.item.supplier));
  const suggest = (n: ReorderNeed) => reorderSuggest(n);  // shared with the new-look desk (section 22, I5)
  const rows: HmsListRow[] = shown.map((n) => ({
    key: n.item.id, title: n.item.name, badge: n.item.total === 0 ? <InvTag tone="red">OUT</InvTag> : n.covered ? <InvTag tone="blue">ON ORDER</InvTag> : <InvTag tone="amber">LOW</InvTag>,
    sub: `${n.item.code} · ${n.item.supplier || 'no default supplier'}`, metaLeft: `${qty(n.item.total)} of ${qty(n.item.reorderLevel)}`,
    metaRight: n.onOrder || n.requested ? `${qty(n.onOrder + n.requested)} coming` : 'nothing coming',
    progress: { pct: Math.min(100, Math.round((100 * (n.item.total + n.onOrder + n.requested)) / n.item.reorderLevel)), doneLabel: 'Covered', tone: n.item.total === 0 ? 'red' : 'amber' },
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I5): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const n = shown.find((x) => x.item.id === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Item', metaLeft: 'Stock of reorder level', metaRight: 'Coming', badge: 'Stock' }}
      listId="pr-reorder" title="Reorder needs" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="Items below their reorder level across the hospital, with what is already ordered or requested."
      searchPlaceholder="Search item, code or supplier"
      pills={[{ key: 'uncovered', label: 'Nothing on order', count: sets.uncovered.length, tone: sets.uncovered.length ? 'red' : undefined },
        { key: 'covered', label: 'Being bought', count: sets.covered.length }, { key: 'all', label: 'All', count: all.length }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="raise request" onPrimary={(k) => { const x = shown.find((y) => y.item.id === k); if (x && !x.item.controlled) act.raise(x.item.id, suggest(x)); }}
      detailLabel="Item detail" emptyText={loading ? 'Loading…' : 'Nothing below its reorder level.'}
      renderDetail={() => {
        if (!n) return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
        const where = Object.entries(n.item.byLocation).filter(([, v]) => v > 0);
        return (
          <>
            <HmsDetailHeader icon={Store} title={n.item.name} badge={n.item.total === 0 ? <InvTag tone="red">OUT OF STOCK</InvTag> : <InvTag tone="amber">BELOW REORDER</InvTag>}
              subtitle={`${n.item.code} · ${TYPE_LABEL[n.item.type] || n.item.type} · ${n.item.unit}`} />
            <HmsStatStrip items={[
              { label: 'In stock', value: qty(n.item.total), tone: n.item.total === 0 ? 'red' : 'amber' },
              { label: 'Reorder level', value: qty(n.item.reorderLevel) },
              { label: 'On order', value: qty(n.onOrder), note: n.requested ? `${qty(n.requested)} requested` : undefined },
              { label: 'Suggested', value: qty(suggest(n)), note: 'up to 2 × reorder level' },
            ]} />
            <HmsDetailBody>
              {n.item.controlled && <HmsNotice tone="amber">Controlled drug: bought by Pharmacy, not raised here.</HmsNotice>}
              <HmsSection title="Coverage">
                <HmsProgress pct={Math.min(100, Math.round((100 * (n.item.total + n.onOrder + n.requested)) / n.item.reorderLevel))} doneLabel="Covered by what is coming" label="Stock + on order + requested, against the reorder level" />
              </HmsSection>
              <HmsSection title="Held at">
                {where.length === 0 ? <HmsEmpty>None anywhere.</HmsEmpty> : where.map(([code, v], i) => <HmsRow key={code} label={code} value={qty(v)} last={i === where.length - 1} />)}
              </HmsSection>
              <HmsSection title="Default supplier"><HmsRow label={n.item.supplier || 'None set'} last /></HmsSection>
            </HmsDetailBody>
            {!n.item.controlled && <HmsDetailFooter><HmsButton variant="primary" block icon={FilePlus2} onClick={() => act.raise(n.item.id, suggest(n))}>Raise purchase request</HmsButton></HmsDetailFooter>}
          </>
        );
      }}
    />
  );
};

/* ------------------------------------------------------------------ suppliers */

export const ProcSuppliersView: React.FC<ProcViewProps> = ({ data, loading, initialFilter }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'all');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(data.sources.suppliers);
  const sets: Record<string, typeof all> = {
    all: all.filter((s) => s.active), late: all.filter((s) => s.ordersOverdue > 0), novendor: all.filter((s) => s.active && !s.vendor), inactive: all.filter((s) => !s.active),
  };
  const shown = (sets[pill] || sets.all).filter((s) => has(q, s.name, s.code, s.category, s.contact, ...s.lastPrices.map((p) => p.item)));
  const rows: HmsListRow[] = shown.map((s) => ({
    key: s.id, title: s.name,
    badge: s.ordersOverdue ? <InvTag tone="red">{`${s.ordersOverdue} LATE`}</InvTag> : s.onTimePct === null ? <InvTag tone="gray">NEW</InvTag> : <InvTag tone={s.onTimePct >= 90 ? 'green' : 'amber'}>{`${s.onTimePct}% ON TIME`}</InvTag>,
    sub: `${s.code} · ${s.category}`, metaLeft: `${s.ordersOpen} open · ${s.deliveries} delivered`, metaRight: `lead ${s.leadDays}d`,
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I5): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const s = shown.find((x) => x.id === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Supplier', metaLeft: 'Orders', metaRight: 'Lead time', badge: 'Record' }}
      listId="pr-suppliers" title="Suppliers" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="Who to buy from: delivery record against promised dates, lead time, spend and last prices paid."
      searchPlaceholder="Search supplier, category, contact or item"
      pills={[{ key: 'all', label: 'Active', count: sets.all.length }, { key: 'late', label: 'Late now', count: sets.late.length, tone: sets.late.length ? 'red' : undefined },
        { key: 'novendor', label: 'Not linked to Accounts', count: sets.novendor.length, tone: sets.novendor.length ? 'amber' : undefined }, { key: 'inactive', label: 'Inactive', count: sets.inactive.length }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="open" detailLabel="Supplier detail" emptyText={loading ? 'Loading…' : 'No supplier here.'}
      renderDetail={() => {
        if (!s) return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
        return (
          <>
            <HmsDetailHeader icon={Phone} title={s.name} badge={s.active ? <InvTag tone="green">ACTIVE</InvTag> : <InvTag tone="gray">INACTIVE</InvTag>} subtitle={`${s.code} · ${s.category}`} />
            <HmsStatStrip items={[
              { label: 'On time', value: s.onTimePct === null ? '—' : `${s.onTimePct}%`, note: `${s.deliveries} deliveries`, tone: s.onTimePct !== null && s.onTimePct < 90 ? 'amber' : 'default' },
              { label: 'Order → delivery', value: s.avgDays === null ? '—' : `${s.avgDays} days`, note: `promised lead ${s.leadDays} days` },
              { label: 'Open orders', value: s.ordersOpen, note: s.ordersOverdue ? `${s.ordersOverdue} overdue` : undefined, tone: s.ordersOverdue ? 'red' : 'default' },
              { label: 'Spend, 90 days', value: inr(s.spend90d) },
            ]} />
            <HmsDetailBody>
              {!s.vendor && s.active && <HmsNotice tone="amber">Not linked to an Accounts vendor yet: its bills can't be paid until Accounts links it.</HmsNotice>}
              <HmsSection title="Contact">
                <HmsRow label="Contact person" value={s.contact || '—'} />
                <HmsRow label="Phone" value={s.phone || '—'} />
                <HmsRow label="Email" value={s.email || '—'} />
                <HmsRow label="Payment terms" value={`${s.termsDays} days`} last />
              </HmsSection>
              <HmsSection title="Last prices paid">
                {s.lastPrices.length === 0 ? <HmsEmpty>Nothing received from this supplier yet.</HmsEmpty>
                  : s.lastPrices.map((p, i) => <HmsRow key={p.code} label={p.item} hint={`${p.code} · ${day(p.at)}`} value={inr(p.price)} last={i === s.lastPrices.length - 1} />)}
              </HmsSection>
            </HmsDetailBody>
          </>
        );
      }}
    />
  );
};

/* ------------------------------------------------------------------ budgets, emergency purchases, receipts (control) */

export const ProcBudgetsView: React.FC<ProcViewProps> = ({ data, loading }) => {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(data.sources.budgets);
  const shown = all.filter((b) => has(q, b.department, b.period));
  const key = (b: (typeof all)[number]) => `${b.department}-${b.period}`;
  const rows: HmsListRow[] = shown.map((b) => {
    const used = Number(b.amount) ? Math.round((100 * Number(b.committed)) / Number(b.amount)) : 0;
    return { key: key(b), title: `${deptName(b.department)} · ${b.period}`, badge: <HmsBadge tone={used >= 100 ? 'red' : used >= 80 ? 'amber' : 'green'}>{`${used}%`}</HmsBadge>,
      sub: `${inr(b.committed)} of ${inr(b.amount)} committed`, progress: { pct: used, doneLabel: 'Fully committed', tone: used >= 100 ? 'red' : 'blue' } };
  });
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I5): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const b = shown.find((x) => key(x) === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Department · period', metaLeft: 'Committed', metaRight: 'Budget', badge: 'Used' }}
      listId="pr-budgets" title="Department budgets" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="What each department may spend this month. A request over what is left needs the next approval level."
      searchPlaceholder="Search department or month" selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="open" detailLabel="Budget detail" emptyText={loading ? 'Loading…' : 'No budget set.'}
      renderDetail={() => {
        if (!b) return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
        const left = Number(b.amount) - Number(b.committed);
        return (
          <>
            <HmsDetailHeader icon={Wallet} title={`${deptName(b.department)} · ${b.period}`} subtitle={`Set by ${b.setBy || '—'} · ${when(b.setAt)}`} />
            <HmsStatStrip items={[
              { label: 'Budget', value: inr(b.amount) }, { label: 'Committed', value: inr(b.committed) },
              { label: 'Left', value: inr(left), tone: left < 0 ? 'red' : 'default' }, { label: 'Read-only', value: 'Set by admin' },
            ]} />
            <HmsDetailBody><HmsSection title="Why this budget"><div style={{ fontSize: '14px', color: HMS.text }}>{b.reason || '—'}</div></HmsSection></HmsDetailBody>
          </>
        );
      }}
    />
  );
};

export const ProcEmergencyView: React.FC<ProcViewProps> = ({ data, loading }) => {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(data.sources.exceptions);
  const shown = all.filter((e) => has(q, e.number, e.supplier, e.location, e.reason));
  const rows: HmsListRow[] = shown.map((e) => ({
    key: e.id, title: `${e.number} · ${e.supplier}`, badge: e.overdue ? <InvTag tone="red">OVERDUE</InvTag> : <InvStatus status={e.status} label={e.statusLabel} />,
    sub: e.reason, metaLeft: `${e.location} · ${when(e.raisedAt)}`, metaRight: inr(e.value),
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I5): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const e = shown.find((x) => x.id === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Purchase · supplier', metaLeft: 'Raised', metaRight: 'Value', badge: 'Status' }}
      listId="pr-emergency" title="Emergency purchases" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="Bought by a department first and approved after the event. Watch for suppliers used this way often: they belong on a regular order."
      searchPlaceholder="Search number, supplier, location or reason" selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="open" detailLabel="Purchase detail" emptyText={loading ? 'Loading…' : 'No emergency purchase waits for review.'}
      renderDetail={() => {
        if (!e) return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
        return (
          <>
            <HmsDetailHeader icon={Siren} title={e.number} badge={<InvStatus status={e.status} label={e.statusLabel} />} subtitle={`${e.supplier} · ${e.location} · raised by ${e.raisedBy}`} />
            <HmsStatStrip items={[
              { label: 'Value', value: inr(e.value) }, { label: 'Needs', value: e.requiredLevelLabel },
              { label: 'Approve by', value: when(e.approveBy), tone: e.overdue ? 'red' : 'default' }, { label: 'Escalations', value: e.escalations },
            ]} />
            <HmsDetailBody>
              <HmsSection title="Why it was bought"><div style={{ fontSize: '14px', color: HMS.text }}>{e.reason}</div></HmsSection>
              {e.levelNote && <HmsNotice tone="blue">{e.levelNote}</HmsNotice>}
            </HmsDetailBody>
          </>
        );
      }}
    />
  );
};

export const ProcReceiptsView: React.FC<ProcViewProps> = ({ data, loading }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(data.sources.receipts);
  const shown = all.filter((g) => (pill === 'all' || g.status === pill) && has(q, g.number, g.supplier, g.invoice, g.poNumber, ...g.lines.map((l) => l.item)));
  const rows: HmsListRow[] = shown.map((g) => ({
    key: g.id, title: `${g.number} · ${g.supplier}`, badge: <InvStatus status={g.status} />,
    sub: g.lines.map((l) => `${l.item} × ${l.quantity}`).join(', '), metaLeft: `${g.location} · ${when(g.receivedAt)}`, metaRight: inr(g.value),
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I5): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const g = shown.find((x) => x.id === activeKey) || null;
  const po = g ? list(data.sources.orders).find((o) => o.number === g.poNumber) || null : null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Receipt · supplier', metaLeft: 'Received', metaRight: 'Value', badge: 'Status' }}
      listId="pr-receipts" title="Goods receipts" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="What suppliers delivered against the orders, with the price on the order for comparison."
      searchPlaceholder="Search receipt, supplier, invoice, order or item"
      pills={[{ key: 'all', label: 'All', count: all.length }, { key: 'Pending QC', label: 'Inspecting', count: all.filter((x) => x.status === 'Pending QC').length },
        { key: 'Posted', label: 'Posted', count: all.filter((x) => x.status === 'Posted').length }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="open" detailLabel="Receipt detail" emptyText={loading ? 'Loading…' : 'No receipt here.'}
      renderDetail={() => {
        if (!g) return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
        return (
          <>
            <HmsDetailHeader icon={Store} title={g.number} badge={<InvStatus status={g.status} />} subtitle={`${g.supplier} · invoice ${g.invoice || '—'} · ${g.poNumber || g.exception || 'no order'}`} />
            <HmsStatStrip items={[
              { label: 'Received', value: when(g.receivedAt), note: g.receivedBy || undefined }, { label: 'At', value: g.location },
              { label: 'Value', value: inr(g.value) }, { label: 'Posted', value: g.postedAt ? when(g.postedAt) : '—' },
            ]} />
            <HmsDetailBody>
              <HmsSection title="Lines">
                {g.lines.map((l, i) => {
                  const ordered = po?.lines.find((x) => x.item === l.item);
                  const diff = ordered ? Number(l.unitCost) - Number(ordered.price) : 0;
                  return <HmsRow key={`${l.item}-${l.batch}`} label={`${l.item} × ${qty(l.quantity)}`} hint={`Batch ${l.batch} · exp ${day(l.expiry)}${ordered ? ` · ordered at ${inr(ordered.price)}` : ''}`}
                    value={diff ? <HmsBadge tone="amber">{`${inr(l.unitCost)} (${diff > 0 ? '+' : ''}${diff.toFixed(2)})`}</HmsBadge> : inr(l.unitCost)} last={i === g.lines.length - 1} />;
                })}
              </HmsSection>
            </HmsDetailBody>
          </>
        );
      }}
    />
  );
};
