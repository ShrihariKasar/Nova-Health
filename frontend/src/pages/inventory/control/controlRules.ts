// Inventory · stock controller · new look (docs/HEALTHRAY_GAP.md section 22, phase I6): the Control desk table (every job
// waiting on the controller, most urgent first), the "needs attention" chip (the old red ledger banner moves into it)
// and the value-class pill. Pure rules, no React.
import type { HmsState } from '../../../components/hms/HmsParts';
import { expiryPill } from '../invRules';

type Shelf = { id: string; item: string; locationName: string; cls: string; value: string; countDueOn: string | null; daysToExpiry: number | null; quantity: number };
type Count = { id: string; number: string; item: string; locationName: string; difference: number; value: string; at: string };
type Transfer = { id: string; number: string; from: string; to: string; receivedAt: string | null; lines: { item: string; sent: number; received: number | null; resolution: string | null }[] };

export type ControlJob = 'due' | 'expired' | 'diff' | 'wait';
export interface ControlWork {
  key: string;
  kind: ControlJob;
  /** the shelf (balance row), count or transfer id */
  id: string;
  doc: string;
  what: string;
  place: string;
  /** count due date, count time or receipt time */
  since: string | null;
  /** value at cost (shelves and counts) */
  amount: string | null;
  action: string;
  pill: { label: string; state: HmsState };
}

/** Value class: A red, B amber, C grey. Keeps the capital letter ("Class A"), which sentence case would lose. */
export const clsPill = (cls: string): { label: string; state: HmsState } =>
  ({ label: `Class ${cls}`, state: cls === 'A' ? 'danger' : cls === 'B' ? 'waiting' : 'neutral' });

const ORDER: ControlJob[] = ['due', 'expired', 'diff', 'wait'];
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const short = (t: Transfer) => t.lines.filter((l) => l.received !== null && l.received < l.sent && !l.resolution);

/** Counts due (the plan's own order, class A first), expired stock still on shelves, open transfer differences, counts waiting for an approver. */
export const controlQueue = (
  d: { overdue: Shelf[] | null; rows: Shelf[] | null; waiting: Count[] | null; differences: Transfer[] | null },
  locName: (code: string) => string,
): ControlWork[] => {
  const out: ControlWork[] = [];
  (d.overdue || []).forEach((r) => out.push({
    key: `due-${r.id}`, kind: 'due', id: r.id, doc: r.item, what: `${r.quantity} on the ledger`, place: r.locationName, since: r.countDueOn, amount: r.value,
    action: 'Blind count', pill: { ...clsPill(r.cls), label: `Count due · class ${r.cls}` },
  }));
  (d.rows || []).filter((r) => r.daysToExpiry !== null && r.daysToExpiry < 0).forEach((r) => out.push({
    key: `exp-${r.id}`, kind: 'expired', id: r.id, doc: r.item, what: `${r.quantity} units`, place: r.locationName, since: null, amount: r.value,
    action: 'Open expiry', pill: expiryPill(r.daysToExpiry)!,
  }));
  (d.differences || []).forEach((t) => out.push({
    key: `tr-${t.id}`, kind: 'diff', id: t.id, doc: t.number, what: short(t).map((l) => `${l.item} short ${l.sent - (l.received || 0)}`).join(', '),
    place: `${locName(t.from)} → ${locName(t.to)}`, since: t.receivedAt, amount: null, action: 'Investigate', pill: { label: 'Short received', state: 'danger' },
  }));
  (d.waiting || []).forEach((c) => out.push({
    key: `cnt-${c.id}`, kind: 'wait', id: c.id, doc: c.number, what: `${c.item} · ${signed(c.difference)}`, place: c.locationName, since: c.at, amount: c.value,
    action: 'Open count', pill: { label: 'Waiting for approver', state: 'waiting' },
  }));
  // stable: each group keeps its own order (the plan sorts counts due by class and value)
  return out.map((w, i) => ({ w, i })).sort((a, b) => ORDER.indexOf(a.w.kind) - ORDER.indexOf(b.w.kind) || a.i - b.i).map((x) => x.w);
};

export interface ControlAttentionItem {
  key: string;
  tone: 'red' | 'amber';
  text: string;
  go: { tab: string; filter?: string };
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The header's "needs attention" chip (it replaces the old red ledger banner on the desk). */
export const controlAttention = (t: { ledgerProblems: number; expired: number; overdueA: number; differences: number }): ControlAttentionItem[] => {
  const items: ControlAttentionItem[] = [];
  if (t.ledgerProblems) items.push({ key: 'ledger', tone: 'red', text: `Stock ledger disagrees in ${plural(t.ledgerProblems, 'place', 'places')}`, go: { tab: 'ledger' } });
  if (t.expired) items.push({ key: 'expired', tone: 'red', text: `${plural(t.expired, 'expired batch', 'expired batches')} still on the shelves`, go: { tab: 'expiry', filter: 'expired' } });
  if (t.overdueA) items.push({ key: 'classA', tone: 'red', text: `${plural(t.overdueA, 'class A shelf', 'class A shelves')} overdue for a count`, go: { tab: 'plan', filter: 'overdue' } });
  if (t.differences) items.push({ key: 'diff', tone: 'amber', text: `${plural(t.differences, 'transfer difference', 'transfer differences')} open`, go: { tab: 'differences' } });
  return items;
};
