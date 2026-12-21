// Inventory · procurement · new look (docs/HEALTHRAY_GAP.md section 22, phase I5): the desk table (every job waiting on the
// buyer, most urgent first), the "needs attention" chip and the reorder suggestion shared with the Reorder page.
// Pure rules, no React.
import type { HmsState } from '../../../components/hms/HmsParts';
import { reqStatus, stockPill } from '../invRules';

type Pr = { id: string; number: string; department: string; value: string; approvedAt: string | null; lines: { item: string; quantity: number }[] };
type Po = { id: string; number: string; supplier: string; expected: string | null; total: string; lines: { item: string }[] };
type Need = { item: { id: string; name: string; total: number; reorderLevel: number; controlled: boolean }; onOrder: number; requested: number; covered: boolean };

/** Suggested quantity to raise: twice the reorder level, less what is here and what is already coming (never below 0). */
export const reorderSuggest = (n: Need) => Math.max(n.item.reorderLevel * 2 - n.item.total - n.onOrder - n.requested, 0);

export type ProcJob = 'late' | 'order' | 'need' | 'soon';
export interface ProcWork {
  key: string;
  kind: ProcJob;
  /** the order, request or item id (the workspace opens its dialog or page with it) */
  id: string;
  doc: string;
  party: string;
  what: string;
  /** money for orders and requests, stock for items */
  amount: string | null;
  /** due date for orders, approval date for requests */
  since: string | null;
  action: string;
  pill: { label: string; state: HmsState };
  /** reorder needs only: the quantity the Raise request dialog starts with */
  suggest?: number;
}

const ORDER: ProcJob[] = ['late', 'order', 'need', 'soon'];

/** Overdue deliveries, approved requests to order, items below reorder with nothing coming (out of stock first), deliveries due this week. */
export const procQueue = (
  d: { toOrder: Pr[] | null; overdue: Po[] | null; dueSoon: Po[] | null; needs: Need[] | null },
  deptName: (code: string) => string,
): ProcWork[] => {
  const out: ProcWork[] = [];
  const orderRow = (o: Po, kind: 'late' | 'soon'): ProcWork => ({
    key: `po-${o.id}`, kind, id: o.id, doc: o.number, party: o.supplier, what: o.lines.map((l) => l.item).join(', '), amount: o.total, since: o.expected,
    action: kind === 'late' ? 'New promised date' : 'Open order',
    pill: kind === 'late' ? { label: 'Overdue', state: 'danger' } : { label: 'Due this week', state: 'new' },
  });
  (d.overdue || []).forEach((o) => out.push(orderRow(o, 'late')));
  (d.toOrder || []).forEach((r) => out.push({
    key: `pr-${r.id}`, kind: 'order', id: r.id, doc: r.number, party: deptName(r.department), what: r.lines.map((l) => `${l.item} × ${l.quantity}`).join(', '),
    amount: r.value, since: r.approvedAt, action: 'Order on agreed terms', pill: { ...reqStatus('APPROVED'), label: 'Approved · to order' },
  }));
  (d.needs || []).filter((n) => !n.covered)
    .sort((a, b) => Number(a.item.total > 0) - Number(b.item.total > 0) || a.item.name.localeCompare(b.item.name))
    .forEach((n) => out.push({
      key: `need-${n.item.id}`, kind: 'need', id: n.item.id, doc: n.item.name, party: 'Nothing on order', what: `${n.item.total} of ${n.item.reorderLevel} (reorder level)`,
      amount: null, since: null, action: n.item.controlled ? 'Open' : 'Raise request', pill: stockPill(n.item.total, n.item.reorderLevel, true), suggest: reorderSuggest(n),
    }));
  (d.dueSoon || []).forEach((o) => out.push(orderRow(o, 'soon')));
  // stable sort keeps each group's own order (the needs were sorted above)
  return out.map((w, i) => ({ w, i })).sort((a, b) => ORDER.indexOf(a.w.kind) - ORDER.indexOf(b.w.kind) || a.i - b.i).map((x) => x.w);
};

export interface ProcAttentionItem {
  key: string;
  tone: 'red' | 'amber';
  text: string;
  go: { tab: string; filter?: string };
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The header's "needs attention" chip. */
export const procAttention = (t: { overdue: number; outNotOrdered: number; emergency: number; lateSuppliers: number }): ProcAttentionItem[] => {
  const items: ProcAttentionItem[] = [];
  if (t.overdue) items.push({ key: 'overdue', tone: 'red', text: `${plural(t.overdue, 'delivery', 'deliveries')} overdue`, go: { tab: 'orders', filter: 'overdue' } });
  if (t.outNotOrdered) items.push({ key: 'out', tone: 'red', text: `${plural(t.outNotOrdered, 'item', 'items')} out of stock with nothing on order`, go: { tab: 'reorder', filter: 'uncovered' } });
  if (t.emergency) items.push({ key: 'emergency', tone: 'amber', text: `${plural(t.emergency, 'emergency purchase', 'emergency purchases')} waiting for approval`, go: { tab: 'emergency' } });
  if (t.lateSuppliers) items.push({ key: 'suppliers', tone: 'amber', text: `${plural(t.lateSuppliers, 'supplier', 'suppliers')} with late orders`, go: { tab: 'suppliers', filter: 'late' } });
  return items;
};
