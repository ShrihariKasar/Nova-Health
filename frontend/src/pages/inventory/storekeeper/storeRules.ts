// Inventory · storekeeper · new look (docs/HEALTHRAY_GAP.md section 22, phase I4): the Today's work table (every job
// waiting at the store, most urgent first), the "needs attention" chip and the batch pill. Pure rules, no React.
import type { HmsState } from '../../../components/hms/HmsParts';
import { expiryPill, reqStatus } from '../invRules';

type Order = { id: string; number: string; supplier: string; expected: string | null; overdue: boolean; lines: { outstanding: number }[] };
type Receipt = { id: string; number: string; supplier: string; receivedAt: string; lines: unknown[] };
type Req = { id: string; number: string; to: string; decidedAt: string | null; requestedAt: string; lines: unknown[] };
type Transfer = { id: string; number: string; from: string; status: string; sentAt: string; lines: unknown[] };

export type StoreJob = 'overdue' | 'inspect' | 'issue' | 'arrive' | 'due';
export interface StoreWork {
  key: string;
  kind: StoreJob;
  /** the document's id (the workspace opens its dialog with it) */
  id: string;
  doc: string;
  what: string;
  place: string;
  /** when it arrived, was approved, was sent, or is due */
  since: string | null;
  action: string;
  pill: { label: string; state: HmsState };
}

const ORDER: StoreJob[] = ['overdue', 'inspect', 'issue', 'arrive', 'due'];
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Every job waiting at the store: overdue orders, receipts to inspect, requisitions to send, transfers arriving, orders due. */
export const storeQueue = (
  d: { ordersDue: Order[] | null; toInspect: Receipt[] | null; toIssue: Req[] | null; incoming: Transfer[] | null },
  storeName: (code: string) => string,
  /** the Requisitions page's own check (earliest-expiry plan against the store's stock) */
  isShort: (reqId: string) => boolean = () => false,
): StoreWork[] => {
  const out: StoreWork[] = [];
  (d.ordersDue || []).forEach((o) => {
    const kind: StoreJob = o.overdue ? 'overdue' : 'due';
    out.push({
      key: `po-${o.id}`, kind, id: o.id, doc: o.number, what: `${plural(o.lines.filter((l) => l.outstanding > 0).length, 'line', 'lines')} to come`,
      place: o.supplier, since: o.expected, action: 'Record delivery',
      pill: o.overdue ? { label: 'Overdue', state: 'danger' } : { label: 'Due', state: 'new' },
    });
  });
  (d.toInspect || []).forEach((g) => out.push({
    key: `grn-${g.id}`, kind: 'inspect', id: g.id, doc: g.number, what: plural(g.lines.length, 'line', 'lines'), place: g.supplier,
    since: g.receivedAt, action: 'Inspect and post', pill: { label: 'To inspect', state: 'waiting' },
  }));
  (d.toIssue || []).forEach((r) => out.push({
    key: `req-${r.id}`, kind: 'issue', id: r.id, doc: r.number, what: plural(r.lines.length, 'item', 'items'), place: `To ${storeName(r.to)}`,
    since: r.decidedAt || r.requestedAt, action: 'Pick and send', pill: isShort(r.id) ? { label: 'Short of stock', state: 'danger' } : reqStatus('APPROVED'),
  }));
  (d.incoming || []).filter((t) => t.status === 'IN_TRANSIT').forEach((t) => out.push({
    key: `tr-${t.id}`, kind: 'arrive', id: t.id, doc: t.number, what: plural(t.lines.length, 'line', 'lines'), place: `From ${storeName(t.from)}`,
    since: t.sentAt, action: 'Receive', pill: { label: 'In transit', state: 'checkout' },
  }));
  return out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || (a.since || '').localeCompare(b.since || ''));
};

export interface StoreAttentionItem {
  key: string;
  tone: 'red' | 'amber';
  text: string;
  go: { tab: string; filter?: string };
}
/** The header's "needs attention" chip (it replaces the old red banner on Today). */
export const storeAttention = (t: { expired: number; overdue: number; toInspect: number }): StoreAttentionItem[] => {
  const items: StoreAttentionItem[] = [];
  if (t.expired) items.push({ key: 'expired', tone: 'red', text: `${plural(t.expired, 'expired batch', 'expired batches')} still on the shelves`, go: { tab: 'expiry', filter: 'expired' } });
  if (t.overdue) items.push({ key: 'overdue', tone: 'red', text: `${plural(t.overdue, 'order', 'orders')} overdue from the supplier`, go: { tab: 'deliveries', filter: 'due' } });
  if (t.toInspect) items.push({ key: 'inspect', tone: 'amber', text: `${plural(t.toInspect, 'delivery', 'deliveries')} to inspect and post`, go: { tab: 'deliveries', filter: 'inspect' } });
  return items;
};

/** A batch on this store's shelves: expired first, then quarantined, then the days left. */
export const storeBatchPill = (b: { quarantined: boolean; daysToExpiry: number | null }): { label: string; state: HmsState } => {
  if (b.daysToExpiry !== null && b.daysToExpiry < 0) return expiryPill(b.daysToExpiry)!;
  if (b.quarantined) return { label: 'Quarantined', state: 'danger' };
  return expiryPill(b.daysToExpiry) || { label: 'No expiry', state: 'neutral' };
};
