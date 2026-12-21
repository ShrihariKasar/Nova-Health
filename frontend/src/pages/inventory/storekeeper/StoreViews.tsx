// Storekeeper sections (HMS bible 19.6): each is one master-detail. The store's work in the order a storekeeper does it:
// what arrives (deliveries, transfers in), what leaves (requisitions to issue, transfers out), what is on the shelves
// (stock, expiry, counts) and the store's ledger. Dialogs are opened by the workspace.
import React, { useState } from 'react';
import { Boxes, ClipboardCheck, ScrollText, PackageCheck, PackagePlus, Send, Truck } from 'lucide-react';
import {
  HMS, PANEL, HmsBadge, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsMasterDetail, HmsNotice,
  HmsRow, HmsSection, HmsStatStrip, HmsStatusPill, resolveActiveKey,
} from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { pickedKey } from '../invRules';
import { storeBatchPill } from './storeRules';
import type { HmsListRow } from '../../../components/hms';
import type { InvGoodsReceipt, InvPurchaseOrder, InvRequisition, InvTransfer } from '../../../services/inventoryService';
import type { StoreBatch, StoreData } from './useStoreData';
import { fefoPlan } from './storePlan';
import { InvStatus, InvTag } from '../invUi';
import { TYPE_LABEL, day, locName, qty, when } from '../invFormat';

export interface StoreActions {
  recordDelivery: (poId?: string) => void;
  inspect: (grn: InvGoodsReceipt) => void;
  issue: (req: InvRequisition) => void;
  receive: (tr: InvTransfer) => void;
  count: (batchId?: string) => void;
}

export interface StoreViewProps {
  data: StoreData;
  loading: boolean;
  initialFilter?: string;
  act: StoreActions;
  onNavigate: (tab: string, filter?: string) => void;
}

const list = <T,>(v: T[] | null) => v || [];
const has = (q: string, ...parts: (string | null | undefined)[]) => !q || parts.join(' ').toLowerCase().includes(q);
const expiryTone = (d: number) => (d < 0 ? 'red' : d <= 30 ? 'amber' : 'gray');
const expiryText = (d: number) => (d < 0 ? `Expired ${-d}d ago` : d === 0 ? 'Expires today' : `${d} days left`);

/* ------------------------------------------------------------------ today (dashboard) */

export const StoreTodayView: React.FC<StoreViewProps> = ({ data, loading, onNavigate }) => {
  const queues: { key: string; label: string; items: { id: string; title: string; note: string }[] | null; tab: string; filter?: string; empty: string }[] = [
    { key: 'arrive', label: 'Deliveries due at the store', tab: 'deliveries', filter: 'due', empty: 'No order is due here.',
      items: data.ordersDue && data.ordersDue.map((o) => ({ id: o.id, title: `${o.number} · ${o.supplier}`, note: `${o.lines.filter((l) => l.outstanding > 0).length} line(s) to come${o.expected ? ` · due ${day(o.expected)}` : ''}${o.overdue ? ' · OVERDUE' : ''}` })) },
    { key: 'inspect', label: 'Receipts to inspect and post', tab: 'deliveries', filter: 'inspect', empty: 'Nothing waiting for inspection.',
      items: data.toInspect && data.toInspect.map((g) => ({ id: g.id, title: `${g.number} · ${g.supplier}`, note: `${g.lines.length} line(s) · received ${when(g.receivedAt)}` })) },
    { key: 'issue', label: 'Requisitions to pick and send', tab: 'issue', empty: 'No approved requisition waits here.',
      items: data.toIssue && data.toIssue.map((r) => ({ id: r.id, title: `${r.number} → ${locName(data.sources.locations, r.to)}`, note: `${r.lines.length} item(s) · approved ${when(r.decidedAt)}` })) },
    { key: 'in', label: 'Transfers arriving', tab: 'incoming', filter: 'IN_TRANSIT', empty: 'Nothing in transit to this store.',
      items: data.incoming && data.incoming.filter((t) => t.status === 'IN_TRANSIT').map((t) => ({ id: t.id, title: `${t.number} from ${locName(data.sources.locations, t.from)}`, note: `${t.lines.length} line(s) · sent ${when(t.sentAt)}` })) },
  ];
  const expired = (data.expiry || []).filter((b) => b.daysToExpiry < 0);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {expired.length > 0 && (
        <HmsNotice tone="red" action={<HmsButton size="sm" onClick={() => onNavigate('expiry', 'expired')}>Open expiry watch</HmsButton>}>
          {expired.length} expired batch{expired.length === 1 ? '' : 'es'} still on the shelves here. Set them aside and tell the Inventory Manager.
        </HmsNotice>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
        {queues.map((q) => (
          <div key={q.key} style={{ ...PANEL, padding: '18px 20px' }}>
            <HmsSection title={q.label} right={<HmsButton size="sm" onClick={() => onNavigate(q.tab, q.filter)}>Open</HmsButton>}>
              {q.items === null ? (
                <HmsEmpty>{loading ? 'Loading…' : 'Unavailable'}</HmsEmpty>
              ) : q.items.length === 0 ? (
                <HmsEmpty>{q.empty}</HmsEmpty>
              ) : (
                q.items.slice(0, 5).map((it, i, all) => <HmsRow key={it.id} label={it.title} hint={it.note} last={i === all.length - 1} />)
              )}
              {q.items && q.items.length > 5 && <div style={{ fontSize: '12px', color: HMS.textMuted, padding: '8px 0 0' }}>+ {q.items.length - 5} more</div>}
            </HmsSection>
          </div>
        ))}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ deliveries: orders due + receipts to inspect */

type DeliveryRow = { kind: 'order'; key: string; po: InvPurchaseOrder } | { kind: 'receipt'; key: string; grn: InvGoodsReceipt };

export const StoreDeliveriesView: React.FC<StoreViewProps> = ({ data, loading, initialFilter, act }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'due');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const orders: DeliveryRow[] = list(data.ordersDue).map((po) => ({ kind: 'order', key: `po-${po.id}`, po }));
  const inspect: DeliveryRow[] = list(data.toInspect).map((grn) => ({ kind: 'receipt', key: `grn-${grn.id}`, grn }));
  const posted: DeliveryRow[] = list(data.receipts).filter((g) => g.status !== 'Pending QC').map((grn) => ({ kind: 'receipt', key: `grn-${grn.id}`, grn }));
  const all = pill === 'due' ? orders : pill === 'inspect' ? inspect : posted;
  const shown = all.filter((r) => (r.kind === 'order'
    ? has(q, r.po.number, r.po.supplier, r.po.prNumber, ...r.po.lines.map((l) => l.item))
    : has(q, r.grn.number, r.grn.supplier, r.grn.invoice, r.grn.poNumber, ...r.grn.lines.map((l) => `${l.item} ${l.batch}`))));
  const rows: HmsListRow[] = shown.map((r) => r.kind === 'order'
    ? { key: r.key, title: `${r.po.number} · ${r.po.supplier}`, badge: <InvTag tone={r.po.overdue ? 'red' : 'amber'}>{r.po.overdue ? 'OVERDUE' : 'DUE'}</InvTag>,
        sub: r.po.lines.filter((l) => l.outstanding > 0).map((l) => `${l.item} × ${l.outstanding}`).join(', '),
        metaLeft: r.po.expected ? `Due ${day(r.po.expected)}` : 'No due date', metaRight: r.po.status === 'PARTIALLY_RECEIVED' ? 'Part delivered' : 'Issued' }
    : { key: r.key, title: `${r.grn.number} · ${r.grn.supplier}`, badge: <InvStatus status={r.grn.status} />,
        sub: r.grn.lines.map((l) => `${l.item} × ${l.quantity}`).join(', '), metaLeft: `Invoice ${r.grn.invoice || '—'}`,
        metaRight: r.grn.poNumber || r.grn.exception || '—' });
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I4): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const cur = shown.find((r) => r.key === activeKey) || null;

  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Document · supplier', metaLeft: 'Due / invoice', metaRight: 'Order', badge: 'Status' }}
      listId="sk-deliveries" title="Deliveries" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="Orders due at this store, receipts waiting for inspection, and what has been posted."
      searchPlaceholder="Search order, supplier, invoice, item or batch"
      pills={[{ key: 'due', label: 'To receive', count: orders.length, tone: orders.some((r) => r.kind === 'order' && r.po.overdue) ? 'red' : undefined },
        { key: 'inspect', label: 'To inspect', count: inspect.length, tone: inspect.length ? 'amber' : undefined }, { key: 'posted', label: 'Posted', count: posted.length }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel={pill === 'due' ? 'record delivery' : 'inspect'}
      onPrimary={(k) => {
        const r = shown.find((x) => x.key === k);
        if (r?.kind === 'order') act.recordDelivery(r.po.id);
        else if (r?.kind === 'receipt' && r.grn.status === 'Pending QC') act.inspect(r.grn);
      }}
      headerAction={<HmsButton variant="primary" icon={PackagePlus} onClick={() => act.recordDelivery()} title="Record a delivery (Alt+N)" aria-keyshortcuts="Alt+N">Record</HmsButton>}
      detailLabel="Delivery detail"
      emptyText={loading ? 'Loading…' : pill === 'due' ? 'No order is due at this store.' : pill === 'inspect' ? 'Nothing waiting for inspection.' : 'No receipt posted at this store yet.'}
      renderDetail={() => {
        if (!cur) return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
        if (cur.kind === 'order') {
          const po = cur.po;
          return (
            <>
              <HmsDetailHeader icon={Truck} title={po.number} badge={<InvTag tone={po.overdue ? 'red' : 'amber'}>{po.overdue ? 'OVERDUE' : 'DUE'}</InvTag>}
                subtitle={`${po.supplier} · for ${po.department} · issued by ${po.issuedBy || '—'}`} />
              <HmsStatStrip items={[
                { label: 'Due', value: day(po.expected), tone: po.overdue ? 'red' : 'default' },
                { label: 'Lines to come', value: po.lines.filter((l) => l.outstanding > 0).length, note: `of ${po.lines.length}` },
                { label: 'Units to come', value: qty(po.lines.reduce((a, l) => a + l.outstanding, 0)) },
                { label: 'Earlier receipts', value: po.receipts.length || '—', note: po.receipts.join(', ') || undefined },
              ]} />
              <HmsDetailBody>
                {po.lines.some((l) => l.coldChain && l.outstanding > 0) && <HmsNotice tone="blue">Cold-chain items: check the temperature log on arrival and put them straight into the 2–8 °C store.</HmsNotice>}
                <HmsSection title="Order lines">
                  {po.lines.map((l, i) => (
                    <HmsRow key={l.id} label={l.item} hint={`${l.code}${l.controlled ? ' · controlled (Pharmacy Vault)' : ''}${l.coldChain ? ' · cold chain' : ''}`}
                      value={l.outstanding ? `${qty(l.outstanding)} to come · ${qty(l.ordered)} ordered` : `✓ ${qty(l.ordered)} received`} last={i === po.lines.length - 1} />
                  ))}
                </HmsSection>
              </HmsDetailBody>
              <HmsDetailFooter><HmsButton variant="primary" block icon={PackagePlus} onClick={() => act.recordDelivery(po.id)}>Record delivery</HmsButton></HmsDetailFooter>
            </>
          );
        }
        const g = cur.grn;
        const pending = g.status === 'Pending QC';
        return (
          <>
            <HmsDetailHeader icon={PackageCheck} title={g.number} badge={<InvStatus status={g.status} />}
              subtitle={`${g.supplier} · invoice ${g.invoice || '—'} · ${g.poNumber || g.exception || 'no order'}`} />
            <HmsStatStrip items={[
              { label: 'Received', value: when(g.receivedAt), note: g.receivedBy || undefined },
              { label: 'Lines', value: g.lines.length },
              { label: 'Units', value: qty(g.lines.reduce((a, l) => a + l.quantity, 0)) },
              { label: 'Posted', value: g.postedAt ? when(g.postedAt) : '—', tone: pending ? 'amber' : 'green' },
            ]} />
            <HmsDetailBody>
              {pending && <HmsNotice tone="amber">Not in stock yet. Inspect the delivery (quantity, expiry, packaging, documents{g.coldChain ? ', cold chain' : ''}) and post it. If anything fails, don't post: tell the Inventory Manager.</HmsNotice>}
              <HmsSection title="Lines">
                {g.lines.map((l, i) => (
                  <HmsRow key={`${l.item}-${l.batch}`} label={l.item} hint={`Batch ${l.batch} · exp ${day(l.expiry)}`} value={qty(l.quantity)} last={i === g.lines.length - 1} />
                ))}
              </HmsSection>
              {!pending && Object.keys(g.inspection).length > 0 && (
                <HmsSection title="Inspection">
                  {Object.entries(g.inspection).map(([k, v], i, all) => <HmsRow key={k} label={k.replace(/_/g, ' ')} value={v ? '✓ passed' : '✗ failed'} last={i === all.length - 1} />)}
                </HmsSection>
              )}
            </HmsDetailBody>
            {pending && <HmsDetailFooter><HmsButton variant="primary" block icon={PackageCheck} onClick={() => act.inspect(g)}>Inspect and post</HmsButton></HmsDetailFooter>}
          </>
        );
      }}
    />
  );
};

/* ------------------------------------------------------------------ requisitions to issue */

export const StoreIssueView: React.FC<StoreViewProps> = ({ data, loading, initialFilter, act }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'APPROVED');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const fromHere = list(data.sources.requisitions).filter((r) => r.from === data.store);
  const groups: Record<string, InvRequisition[]> = {
    APPROVED: fromHere.filter((r) => r.status === 'APPROVED'),
    SUBMITTED: fromHere.filter((r) => r.status === 'SUBMITTED'),
    SENT: fromHere.filter((r) => ['SENT', 'RECEIVED', 'RECEIVED_SHORT'].includes(r.status)),
  };
  const all = groups[pill] || groups.APPROVED;
  const shown = all.filter((r) => has(q, r.number, r.to, r.requestedBy, ...r.lines.map((l) => l.item)));
  const stock = list(data.stock);
  const rows: HmsListRow[] = shown.map((r) => {
    const short = r.status === 'APPROVED' && fefoPlan(r, stock).some((p) => p.short > 0);
    return { key: r.id, title: `${r.number} → ${locName(data.sources.locations, r.to)}`,
      badge: short ? <InvTag tone="red">SHORT</InvTag> : <InvStatus status={r.status} label={r.statusLabel} />,
      sub: r.lines.map((l) => `${l.item} × ${l.quantity}`).join(', '), metaLeft: r.requestedBy || '—', metaRight: when(r.decidedAt || r.requestedAt) };
  });
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I4): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const r = shown.find((x) => x.id === activeKey) || null;
  const plan = r && r.status === 'APPROVED' ? fefoPlan(r, stock) : null;

  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Requisition · to', metaLeft: 'Raised by', metaRight: 'Approved', badge: 'Status' }}
      listId="sk-issue" title="Requisitions" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="Approved requests for stock from this store: pick earliest expiry first, pack and send."
      searchPlaceholder="Search number, destination or item"
      pills={[{ key: 'APPROVED', label: 'To issue', count: groups.APPROVED.length, tone: groups.APPROVED.length ? 'amber' : undefined },
        { key: 'SUBMITTED', label: 'Awaiting approval', count: groups.SUBMITTED.length }, { key: 'SENT', label: 'Sent', count: groups.SENT.length }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="pick and send" onPrimary={(k) => { const x = shown.find((y) => y.id === k); if (x?.status === 'APPROVED') act.issue(x); }}
      detailLabel="Requisition detail" emptyText={loading ? 'Loading…' : 'Nothing here.'}
      renderDetail={() => {
        if (!r) return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
        return (
          <>
            <HmsDetailHeader icon={Send} title={r.number} badge={<InvStatus status={r.status} label={r.statusLabel} />}
              subtitle={`To ${locName(data.sources.locations, r.to)} · raised by ${r.requestedBy || '—'}`} />
            <HmsStatStrip items={[
              { label: 'Items', value: r.lines.length },
              { label: 'Units', value: qty(r.lines.reduce((a, l) => a + l.quantity, 0)) },
              { label: 'Approved by', value: r.decidedBy || '—', note: r.decidedAt ? when(r.decidedAt) : undefined },
              { label: 'Raised', value: when(r.requestedAt) },
            ]} />
            <HmsDetailBody>
              {r.status === 'SUBMITTED' && <HmsNotice tone="blue">Waiting for approval ({r.requiredLevelLabel}). A storekeeper issues only approved requisitions.</HmsNotice>}
              {r.reason && <HmsSection title="Reason"><div style={{ fontSize: '14px', color: HMS.text }}>{r.reason}</div></HmsSection>}
              <HmsSection title={plan ? 'Pick list (earliest expiry first)' : 'Lines'}>
                {plan
                  ? plan.map((p, i) => (
                    <HmsRow key={p.item} label={`${p.item} × ${qty(p.wanted)}`}
                      hint={p.picks.map((k) => `${k.batch} (exp ${day(k.expiry)}) × ${k.take}`).join(' · ') || 'No usable batch here'}
                      value={p.short ? <HmsBadge tone="red">SHORT {p.short}</HmsBadge> : <InvTag tone="green">READY</InvTag>} last={i === plan.length - 1} />
                  ))
                  : r.lines.map((l, i) => <HmsRow key={l.itemId} label={l.item} value={qty(l.quantity)} last={i === r.lines.length - 1} />)}
              </HmsSection>
            </HmsDetailBody>
            {r.status === 'APPROVED' && <HmsDetailFooter><HmsButton variant="primary" block icon={Send} onClick={() => act.issue(r)}>Pick and send</HmsButton></HmsDetailFooter>}
          </>
        );
      }}
    />
  );
};

/* ------------------------------------------------------------------ transfers in / out */

const TransfersSection: React.FC<StoreViewProps & { direction: 'in' | 'out' }> = ({ data, loading, initialFilter, act, direction }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'IN_TRANSIT');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(direction === 'in' ? data.incoming : data.outgoing);
  const count = (s: string) => all.filter((t) => t.status === s).length;
  const shown = all.filter((t) => (pill === 'all' || t.status === pill) && has(q, t.number, t.from, t.to, t.requisition, ...t.lines.map((l) => `${l.item} ${l.batch}`)));
  const other = (t: InvTransfer) => locName(data.sources.locations, direction === 'in' ? t.from : t.to);
  const rows: HmsListRow[] = shown.map((t) => ({
    key: t.id, title: `${t.number} · ${direction === 'in' ? 'from' : 'to'} ${other(t)}`, badge: <InvStatus status={t.status} label={t.statusLabel} />,
    sub: t.lines.map((l) => `${l.item} × ${l.sent}`).join(', '), metaLeft: when(t.sentAt), metaRight: t.requisition || 'direct',
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I4): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const t = shown.find((x) => x.id === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Transfer', metaLeft: 'Sent', metaRight: 'Requisition', badge: 'Status' }}
      listId={`sk-transfers-${direction}`} title={direction === 'in' ? 'Incoming transfers' : 'Sent from this store'} total={all.length}
      rows={rows} search={search} onSearch={setSearch} searchPlaceholder="Search number, location, item or batch"
      description={direction === 'in' ? 'Stock sent to this store. Count it on arrival and confirm what actually came.' : 'What this store sent, until the other end confirms it.'}
      pills={[{ key: 'IN_TRANSIT', label: 'In transit', count: count('IN_TRANSIT'), tone: direction === 'in' && count('IN_TRANSIT') ? 'amber' : undefined },
        { key: 'RECEIVED', label: 'Received', count: count('RECEIVED') }, { key: 'RECEIVED_SHORT', label: 'Short', count: count('RECEIVED_SHORT'), tone: count('RECEIVED_SHORT') ? 'red' : undefined },
        { key: 'all', label: 'All', count: all.length }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel={direction === 'in' ? 'receive' : 'open'}
      onPrimary={(k) => { const x = shown.find((y) => y.id === k); if (direction === 'in' && x?.status === 'IN_TRANSIT') act.receive(x); }}
      detailLabel="Transfer detail" emptyText={loading ? 'Loading…' : 'Nothing here.'}
      renderDetail={() => {
        if (!t) return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
        const canReceive = direction === 'in' && t.status === 'IN_TRANSIT';
        return (
          <>
            <HmsDetailHeader icon={Truck} title={t.number} badge={<InvStatus status={t.status} label={t.statusLabel} />}
              subtitle={`${locName(data.sources.locations, t.from)} → ${locName(data.sources.locations, t.to)}${t.requisition ? ` · ${t.requisition}` : ''}`} />
            <HmsStatStrip items={[
              { label: 'Sent', value: when(t.sentAt), note: t.sentBy || undefined },
              { label: 'Received', value: t.receivedAt ? when(t.receivedAt) : '—', note: t.receivedBy || undefined },
              { label: 'Lines', value: t.lines.length },
              { label: 'Units sent', value: qty(t.lines.reduce((a, l) => a + l.sent, 0)) },
            ]} />
            <HmsDetailBody>
              {t.status === 'RECEIVED_SHORT' && <HmsNotice tone="red">Received short. The Inventory Manager resolves the difference (returned or written off).</HmsNotice>}
              <HmsSection title="Lines">
                {t.lines.map((l, i) => (
                  <HmsRow key={l.id} label={`${l.item} · ${l.batch}`} hint={l.resolution ? `${l.resolution}: ${l.resolutionReason}` : undefined}
                    value={l.received === null ? `${qty(l.sent)} sent` : `${qty(l.received)} of ${qty(l.sent)} received`} last={i === t.lines.length - 1} />
                ))}
              </HmsSection>
            </HmsDetailBody>
            {canReceive && <HmsDetailFooter><HmsButton variant="primary" block icon={PackageCheck} onClick={() => act.receive(t)}>Receive</HmsButton></HmsDetailFooter>}
          </>
        );
      }}
    />
  );
};

export const StoreIncomingView: React.FC<StoreViewProps> = (p) => <TransfersSection {...p} direction="in" />;
export const StoreOutgoingView: React.FC<StoreViewProps> = (p) => <TransfersSection {...p} direction="out" />;

/* ------------------------------------------------------------------ stock on the shelves */

const BatchDetail: React.FC<{ b: StoreBatch; data: StoreData; act: StoreActions }> = ({ b, data, act }) => {
  const moves = list(data.sources.movements).filter((m) => m.batch === b.batch && m.code === b.code).slice(0, 8);
  const elsewhere = Object.entries(b.byLocation).filter(([code, n]) => code !== data.store && n > 0);
  return (
    <>
      <HmsDetailHeader icon={Boxes} title={b.item} badge={b.quarantined ? <InvTag tone="red">QUARANTINED</InvTag> : <InvTag tone={expiryTone(b.daysToExpiry)}>{expiryText(b.daysToExpiry).toUpperCase()}</InvTag>}
        subtitle={`${b.code} · batch ${b.batch} · ${TYPE_LABEL[b.type] || b.type}${b.controlled ? ' · controlled' : ''}`} />
      <HmsStatStrip items={[
        { label: 'In this store', value: qty(b.here) },
        { label: 'Expiry', value: day(b.expiry), tone: b.daysToExpiry < 0 ? 'red' : b.daysToExpiry <= 30 ? 'amber' : 'default' },
        { label: 'Hospital total', value: qty(b.total) },
        { label: 'Supplier', value: b.supplier || '—', note: b.grn ? `GRN ${b.grn}` : undefined },
      ]} />
      <HmsDetailBody>
        {b.daysToExpiry < 0 && <HmsNotice tone="red">Expired: take it off the shelf, keep it apart and tell the Inventory Manager (they quarantine, return or write it off).</HmsNotice>}
        {b.controlled && <HmsNotice tone="amber">Controlled drug: counted in the witnessed controlled-drug stock-take, not here.</HmsNotice>}
        <HmsSection title="Recent movements here">
          {moves.length === 0 ? <HmsEmpty>No recent movement of this batch at this store.</HmsEmpty>
            : moves.map((m, i) => <HmsRow key={m.id} label={m.typeLabel} hint={`${when(m.at)} · ${m.by || '—'}`} value={`${m.quantity > 0 ? '+' : ''}${m.quantity} → ${qty(m.locationBalanceAfter)}`} last={i === moves.length - 1} />)}
        </HmsSection>
        {elsewhere.length > 0 && (
          <HmsSection title="Also held at" defaultOpen={false}>
            {elsewhere.map(([code, n], i) => <HmsRow key={code} label={locName(data.sources.locations, code)} value={qty(n)} last={i === elsewhere.length - 1} />)}
          </HmsSection>
        )}
      </HmsDetailBody>
      {!b.controlled && <HmsDetailFooter><HmsButton block icon={ClipboardCheck} onClick={() => act.count(b.id)}>Count this batch</HmsButton></HmsDetailFooter>}
    </>
  );
};

export const StoreStockView: React.FC<StoreViewProps> = ({ data, loading, initialFilter, act }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'all');
  const [selected, setSelected] = useState<string | null>(null);
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I4): a table with batch pills; the panel opens on a click
  const q = search.trim().toLowerCase();
  const all = list(data.stock);
  const kinds: Record<string, (b: StoreBatch) => boolean> = {
    all: () => true, MEDICINE: (b) => b.type === 'MEDICINE', other: (b) => b.type !== 'MEDICINE', quarantined: (b) => b.quarantined,
  };
  const shown = all.filter((b) => (kinds[pill] || kinds.all)(b) && has(q, b.item, b.code, b.batch, b.supplier)).sort((a, b) => a.item.localeCompare(b.item));
  const rows: HmsListRow[] = shown.map((b) => ({
    key: b.id, title: b.item, badge: v2 ? <HmsStatusPill {...storeBatchPill(b)} /> : b.quarantined ? <InvTag tone="red">QUARANTINED</InvTag> : <HmsBadge tone={expiryTone(b.daysToExpiry)}>{qty(b.here)}</HmsBadge>,
    sub: v2 ? `${b.code} · batch ${b.batch} · ${TYPE_LABEL[b.type] || b.type}` : `${b.code} · batch ${b.batch}`, metaLeft: `Exp ${day(b.expiry)}`,
    metaRight: v2 ? `${qty(b.here)} here` : TYPE_LABEL[b.type] || b.type,
  }));
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const b = shown.find((x) => x.id === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Item · batch', metaLeft: 'Expiry date', metaRight: 'Here', badge: 'Expiry' }}
      listId="sk-stock" title="Store stock" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="Every batch on this store's shelves, with the quantity the ledger says is here."
      searchPlaceholder="Search item, code, batch or supplier"
      pills={[{ key: 'all', label: 'All', count: all.length }, { key: 'MEDICINE', label: 'Medicines', count: all.filter(kinds.MEDICINE).length },
        { key: 'other', label: 'Consumables & lab', count: all.filter(kinds.other).length },
        { key: 'quarantined', label: 'Quarantined', count: all.filter(kinds.quarantined).length, tone: all.some(kinds.quarantined) ? 'red' : undefined }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="count" onPrimary={(k) => { const x = shown.find((y) => y.id === k); if (x && !x.controlled) act.count(x.id); }}
      detailLabel="Batch detail" emptyText={loading ? 'Loading…' : 'No stock matches.'}
      renderDetail={() => (b ? <BatchDetail b={b} data={data} act={act} /> : <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>)}
    />
  );
};

export const StoreExpiryView: React.FC<StoreViewProps> = ({ data, loading, initialFilter, act }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'expired');
  const [selected, setSelected] = useState<string | null>(null);
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I4): a table with batch pills; the panel opens on a click
  const q = search.trim().toLowerCase();
  const all = list(data.expiry);
  const bands: Record<string, (b: StoreBatch) => boolean> = {
    expired: (b) => b.daysToExpiry < 0, d30: (b) => b.daysToExpiry >= 0 && b.daysToExpiry <= 30, d90: (b) => b.daysToExpiry > 30,
  };
  const shown = all.filter((b) => (bands[pill] || bands.expired)(b) && has(q, b.item, b.code, b.batch));
  const rows: HmsListRow[] = shown.map((b) => ({
    key: b.id, title: b.item, badge: v2 ? <HmsStatusPill {...storeBatchPill(b)} /> : <InvTag tone={expiryTone(b.daysToExpiry)}>{expiryText(b.daysToExpiry).toUpperCase()}</InvTag>,
    sub: `${b.code} · batch ${b.batch}`, metaLeft: `Exp ${day(b.expiry)}`, metaRight: `${qty(b.here)} here`,
  }));
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const b = shown.find((x) => x.id === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Item · batch', metaLeft: 'Expiry date', metaRight: 'Here', badge: 'Expiry' }}
      listId="sk-expiry" title="Expiry watch" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="Batches here that have expired or expire within 90 days. Issue the earliest first; set expired stock aside."
      searchPlaceholder="Search item, code or batch"
      pills={[{ key: 'expired', label: 'Expired', count: all.filter(bands.expired).length, tone: all.some(bands.expired) ? 'red' : undefined },
        { key: 'd30', label: '≤ 30 days', count: all.filter(bands.d30).length, tone: all.some(bands.d30) ? 'amber' : undefined },
        { key: 'd90', label: '31–90 days', count: all.filter(bands.d90).length }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="count" onPrimary={(k) => { const x = shown.find((y) => y.id === k); if (x && !x.controlled) act.count(x.id); }}
      detailLabel="Batch detail" emptyText={loading ? 'Loading…' : 'Nothing in this band.'}
      renderDetail={() => (b ? <BatchDetail b={b} data={data} act={act} /> : <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>)}
    />
  );
};

/* ------------------------------------------------------------------ counts */

export const StoreCountsView: React.FC<StoreViewProps> = ({ data, loading, initialFilter, act }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'all');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(data.sources.counts);
  const count = (s: string) => all.filter((c) => c.status === s).length;
  const shown = all.filter((c) => (pill === 'all' || c.status === pill) && has(q, c.number, c.item, c.batch, c.by));
  const rows: HmsListRow[] = shown.map((c) => ({
    key: c.id, title: `${c.item} · ${c.batch}`, badge: <InvStatus status={c.status} />,
    sub: `${c.number} · ${c.reason}`, metaLeft: when(c.at), metaRight: `${c.difference > 0 ? '+' : ''}${c.difference}`,
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I4): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const c = shown.find((x) => x.id === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Item · batch', metaLeft: 'Counted', metaRight: 'Difference', badge: 'Status' }}
      listId="sk-counts" title="Cycle counts" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="Counts at this store. Within the limit they post at once; bigger differences wait for an approver."
      searchPlaceholder="Search number, item, batch or person"
      pills={[{ key: 'all', label: 'All', count: all.length }, { key: 'Pending approval', label: 'Waiting', count: count('Pending approval'), tone: count('Pending approval') ? 'amber' : undefined },
        { key: 'Posted', label: 'Posted', count: count('Posted') }, { key: 'Rejected', label: 'Rejected', count: count('Rejected') }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="open" headerAction={<HmsButton variant="primary" icon={ClipboardCheck} onClick={() => act.count()} title="Count a batch (Alt+C)" aria-keyshortcuts="Alt+C">Count</HmsButton>}
      detailLabel="Count detail" emptyText={loading ? 'Loading…' : 'No count recorded at this store.'}
      renderDetail={() => {
        if (!c) return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
        return (
          <>
            <HmsDetailHeader icon={ClipboardCheck} title={c.number} badge={<InvStatus status={c.status} />} subtitle={`${c.item} · batch ${c.batch}`} />
            <HmsStatStrip items={[
              { label: 'Counted', value: qty(c.counted) },
              { label: 'Difference', value: `${c.difference > 0 ? '+' : ''}${c.difference}`, tone: c.difference ? 'amber' : 'green' },
              { label: 'Counted by', value: c.by || '—', note: when(c.at) },
              { label: 'Approved by', value: c.approvedBy || '—' },
            ]} />
            <HmsDetailBody>
              {c.status === 'Pending approval' && <HmsNotice tone="amber">Waiting for an approver at its level. The ledger changes only when it is approved.</HmsNotice>}
              <HmsSection title="Count">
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

/* ------------------------------------------------------------------ the store's ledger */

export const StoreLedgerView: React.FC<StoreViewProps> = ({ data, loading }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(data.sources.movements);
  const shown = all.filter((m) => (pill === 'all' || (pill === 'in' ? m.quantity > 0 : m.quantity < 0)) && has(q, m.item, m.code, m.batch, m.typeLabel, m.by, m.notes));
  const rows: HmsListRow[] = shown.map((m) => ({
    key: m.id, title: m.item, badge: <HmsBadge tone={m.quantity > 0 ? 'green' : 'amber'}>{`${m.quantity > 0 ? '+' : ''}${m.quantity}`}</HmsBadge>,
    sub: `${m.typeLabel} · batch ${m.batch || '—'}`, metaLeft: when(m.at), metaRight: `→ ${qty(m.locationBalanceAfter)}`,
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I4): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const m = shown.find((x) => x.id === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Item', metaLeft: 'When', metaRight: 'Balance after', badge: 'Quantity' }}
      listId="sk-ledger" title="Store ledger" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="Every stock movement at this store, newest first, with the store's balance after it."
      searchPlaceholder="Search item, batch, type or person"
      pills={[{ key: 'all', label: 'All', count: all.length }, { key: 'in', label: 'In', count: all.filter((x) => x.quantity > 0).length },
        { key: 'out', label: 'Out', count: all.filter((x) => x.quantity < 0).length }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="open" detailLabel="Movement detail" emptyText={loading ? 'Loading…' : 'No movement at this store yet.'}
      renderDetail={() => {
        if (!m) return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
        return (
          <>
            <HmsDetailHeader icon={ScrollText} title={m.typeLabel} badge={<InvTag tone={m.quantity > 0 ? 'green' : 'amber'}>{m.quantity > 0 ? 'IN' : 'OUT'}</InvTag>} subtitle={`${m.item} · ${m.code}`} />
            <HmsStatStrip items={[
              { label: 'Quantity', value: `${m.quantity > 0 ? '+' : ''}${m.quantity}` },
              { label: 'Balance after', value: qty(m.locationBalanceAfter) },
              { label: 'Batch', value: m.batch || '—' },
              { label: 'When', value: when(m.at), note: m.by || undefined },
            ]} />
            <HmsDetailBody>
              <HmsSection title="Reference">
                <HmsRow label="Document" value={m.referenceType.replace(/_/g, ' ').toLowerCase()} />
                <HmsRow label="Notes" value={m.notes || '—'} last />
              </HmsSection>
            </HmsDetailBody>
          </>
        );
      }}
    />
  );
};
