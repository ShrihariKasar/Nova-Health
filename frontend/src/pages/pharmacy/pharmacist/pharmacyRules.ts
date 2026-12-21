// Pharmacy · new look (docs/HEALTHRAY_GAP.md section 21, phase P1): the rail pages of the pharmacist workspace, which old
// menu pages sit under each, the live counts on the rail and the "needs attention" items. Pure rules, no React.
import type { OPDKPIs } from '../../../services/pharmacyOpdService';
import type { IPDKPIMetrics } from '../../../services/pharmacyIpdService';
import type { BillLine } from './pharmacyBill';

/** Rail pages, in rail order: Alt+1 Prescriptions and Alt+2 Ward supply, as in the old look. */
export type PharmacyPage = 'rx' | 'ward' | 'otc' | 'returns' | 'stock' | 'cd';
export const PHARMACY_PAGES: PharmacyPage[] = ['rx', 'ward', 'otc', 'returns', 'stock', 'cd'];

export const PHARMACY_PAGE_TITLE: Record<PharmacyPage, string> = {
  rx: 'Prescriptions',
  ward: 'Ward supply',
  otc: 'OTC sales',
  returns: 'Returns & refunds',
  stock: 'Stock',
  cd: 'Controlled drugs',
};

export const PHARMACY_PAGE_DESCRIPTION: Record<PharmacyPage, string> = {
  rx: 'Prescriptions from the doctors, STAT first. Check them, take the payment and give the medicines.',
  ward: 'Medicine requests from the wards. Review them, pick the batches and issue them to the ward.',
  otc: 'Over-the-counter sales to walk-in customers.',
  returns: 'Medicines brought back by patients, and the refunds due.',
  stock: 'What is on the counter shelf, the pharmacy stock from the store, and requests to the store.',
  cd: 'Schedule X and narcotic drugs: every entry, witness and count.',
};

/** The old menu pages (the workspace's ?tab= values) under each rail page; the first one opens with the page. */
const SECTIONS: Record<PharmacyPage, { key: string; label: string }[]> = {
  rx: [{ key: 'opd-queue', label: 'Queue' }, { key: 'opd-done', label: 'Completed today' }],
  ward: [
    { key: 'ipd-requests', label: 'Requests' },
    { key: 'ipd-pending', label: 'Waiting to issue' },
    { key: 'ipd-issued', label: 'Issued today' },
    { key: 'ipd-emergency', label: 'Emergency / STAT' },
    { key: 'ipd-returns', label: 'Ward returns' },
  ],
  otc: [{ key: 'opd-otc', label: 'OTC sales' }],
  returns: [{ key: 'opd-returns', label: 'Returns & refunds' }],
  stock: [
    { key: 'opd-stock', label: 'Counter stock lookup' },
    { key: 'stock-dept', label: 'Pharmacy stock & requests' },
    { key: 'dept-requisitions', label: 'Requisitions' },
  ],
  cd: [{ key: 'controlled-drugs', label: 'Register' }],
};

/** The rail page an old page (?tab=) belongs to; anything unknown opens Prescriptions, as the old workspace did. */
export const pharmacyPageOf = (module: string): PharmacyPage =>
  PHARMACY_PAGES.find((p) => SECTIONS[p].some((s) => s.key === module)) || 'rx';

export const pharmacyFirstModule = (page: PharmacyPage): string => SECTIONS[page][0].key;

/** Sub-tabs for a rail page: only when it has more than one section. Ward supply's sub-tabs carry their counts. */
export const pharmacySubTabs = (page: PharmacyPage, opd?: OPDKPIs | null, ipd?: IPDKPIMetrics | null): { key: string; label: string; count?: number; alert?: boolean }[] => {
  const list = SECTIONS[page];
  if (list.length < 2) return [];
  const count: Record<string, { count?: number; alert?: boolean }> = {
    'opd-queue': { count: opd?.pending_verification, alert: !!opd?.stat_count },
    'ipd-requests': { count: ipd?.open_requests },
    'ipd-pending': { count: ipd?.pending_issues },
    'ipd-emergency': { count: ipd?.emergency_requests, alert: !!ipd?.emergency_requests },
  };
  // a count only when something waits (no 0 badges)
  return list.map((s) => ({ ...s, ...(count[s.key]?.count ? count[s.key] : {}) }));
};

/** Live count on a rail page (to-do only), red when something urgent waits. Nothing while the figures have not loaded. */
export const pharmacyPageCount = (page: PharmacyPage, opd: OPDKPIs | null, ipd: IPDKPIMetrics | null): { count?: number; alert?: boolean } => {
  if (page === 'rx' && opd) return { count: opd.pending_verification, alert: opd.stat_count > 0 };
  if (page === 'ward' && ipd) return { count: ipd.open_requests + ipd.pending_issues, alert: ipd.emergency_requests > 0 };
  if (page === 'returns' && opd) return { count: opd.pending_returns };
  return {};
};

export interface PharmacyAttentionItem {
  key: string;
  tone: 'red' | 'amber';
  text: string;
  /** what the item's button opens: 'stat' = the prescription queue filtered to STAT, otherwise an old page (?tab=) */
  go: 'stat' | string;
  action: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The "needs attention" chip in place of the old KPI cards: urgent work first. */
export const pharmacyAttention = ({ opd, ipd, ipdOn }: { opd: OPDKPIs | null; ipd: IPDKPIMetrics | null; ipdOn: boolean }): PharmacyAttentionItem[] => {
  const items: PharmacyAttentionItem[] = [];
  if (opd?.stat_count) items.push({ key: 'stat', tone: 'red', text: `${plural(opd.stat_count, 'STAT prescription is', 'STAT prescriptions are')} waiting.`, go: 'stat', action: 'Show' });
  if (ipdOn && ipd?.emergency_requests) items.push({ key: 'ward-emergency', tone: 'red', text: `${plural(ipd.emergency_requests, 'emergency ward request is', 'emergency ward requests are')} waiting.`, go: 'ipd-emergency', action: 'Show' });
  if (opd?.pending_returns) items.push({ key: 'returns', tone: 'amber', text: `${plural(opd.pending_returns, 'return is', 'returns are')} waiting for inspection.`, go: 'opd-returns', action: 'Open' });
  if (opd?.refund_requests_due) items.push({ key: 'refunds', tone: 'amber', text: `${plural(opd.refund_requests_due, 'refund is', 'refunds are')} due (₹${Number(opd.refund_amount_due || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}).`, go: 'opd-returns', action: 'Open' });
  return items;
};

/* ------------------------------------------------------------------ */
/* P2: the prescription queue — stage chips, status of each row, rows */
/* ------------------------------------------------------------------ */

/** Queue chips. The server filters one value at a time, so the chips are worked out here from the loaded list. */
export type RxChip = 'all' | 'new' | 'billed' | 'dispensed' | 'hold';
export const RX_CHIPS: RxChip[] = ['all', 'new', 'billed', 'dispensed', 'hold'];
export const RX_CHIP_LABEL: Record<RxChip, string> = { all: 'All', new: 'New', billed: 'Billed', dispensed: 'Dispensed', hold: 'On hold' };

type RxLike = { status: string; payment_status?: string; step?: number; dispensed_at?: string | null };

/** Where a prescription stands. The counter's steps: 1-2 Check, 3-4 Pay, 5-7 Give. */
export type RxStatus = 'new' | 'checking' | 'awaiting-payment' | 'to-give' | 'partly-given' | 'dispensed' | 'hold' | 'outside' | 'cancelled';
export const RX_STATUS: Record<RxStatus, { label: string; state: 'new' | 'waiting' | 'engaged' | 'checkout' | 'done' | 'blocked' | 'neutral' }> = {
  new: { label: 'New', state: 'new' },
  checking: { label: 'Being checked', state: 'engaged' },
  'awaiting-payment': { label: 'Awaiting payment', state: 'checkout' },
  'to-give': { label: 'Paid · to give', state: 'engaged' },
  'partly-given': { label: 'Partly given', state: 'waiting' },
  dispensed: { label: 'Dispensed', state: 'done' },
  hold: { label: 'On hold', state: 'blocked' },
  outside: { label: 'Bought outside', state: 'neutral' },
  cancelled: { label: 'Cancelled', state: 'neutral' },
};

export const rxStatus = (o: RxLike): RxStatus => {
  if (o.status === 'AWAITING_STOCK') return 'hold';
  if (o.status === 'DISPENSED') return 'dispensed';
  if (o.status === 'PARTIALLY_DISPENSED') return 'partly-given';
  if (o.status === 'PURCHASED_OUTSIDE') return 'outside';
  if (o.status === 'CANCELLED') return 'cancelled';
  const step = o.step || 1;
  if (step >= 5) return 'to-give';
  if (step >= 3 || o.status === 'VERIFIED') return o.payment_status === 'PAID' ? 'to-give' : 'awaiting-payment';
  return o.status === 'UNDER_REVIEW' ? 'checking' : 'new';
};

const CHIP_OF: Record<RxStatus, RxChip | null> = {
  new: 'new', checking: 'new',
  'awaiting-payment': 'billed', 'to-give': 'billed', 'partly-given': 'billed',
  dispensed: 'dispensed', hold: 'hold', outside: null, cancelled: null,
};

/** The local calendar day (YYYY-MM-DD) of a server time. */
export const localDay = (iso?: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Does a prescription show under a chip? Dispensed = today only; bought outside and cancelled show under All only. */
export const rxInChip = (chip: RxChip, o: RxLike, today: string): boolean => {
  if (chip === 'all') return true;
  if (CHIP_OF[rxStatus(o)] !== chip) return false;
  return chip !== 'dispensed' || localDay(o.dispensed_at) === today;
};

/** Table rows: one row per patient, their other prescriptions folded under "+N more" until opened. */
export const rxRows = <R extends { id: string; patient: string }>(list: R[], expanded: Record<string, boolean>): { order: R; first: boolean; more: number }[] => {
  const byPatient = new Map<string, R[]>();
  for (const r of list) byPatient.set(r.patient, [...(byPatient.get(r.patient) || []), r]);
  const rows: { order: R; first: boolean; more: number }[] = [];
  for (const r of list) {
    const mine = byPatient.get(r.patient)!;
    const first = mine[0].id === r.id;
    if (!first && !expanded[r.patient]) continue;
    rows.push({ order: r, first, more: first ? mine.length - 1 : 0 });
  }
  return rows;
};

/** How long a prescription has waited: minutes, then hours, then days. */
export const rxWait = (createdAt: string, now: number): string => {
  const min = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  if (min < 60 * 24) return `${Math.floor(min / 60)} h`;
  return `${Math.floor(min / (60 * 24))} d`;
};

/* ------------------------------------------------------------------ */
/* P3: medicine rows — expiry pill and stock pill                      */
/* ------------------------------------------------------------------ */

/** A batch expiring within this many days shows amber. */
export const EXPIRY_SOON_DAYS = 90;

const dayNumber = (ymd: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || '');
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000;
};

/** Expired (red), within 90 days (amber), later (green), or no batch / no date. `today` is YYYY-MM-DD. */
export const expiryState = (expiry: string | null | undefined, today: string): 'expired' | 'soon' | 'ok' | 'none' => {
  const e = dayNumber(expiry || '');
  const t = dayNumber(today);
  if (e === null || t === null) return 'none';
  if (e < t) return 'expired';
  return e - t <= EXPIRY_SOON_DAYS ? 'soon' : 'ok';
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2027-03-12 → "12 Mar 2027". */
export const expiryLabel = (expiry: string | null | undefined): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(expiry || '');
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : '';
};

/** Stock for one medicine row, from the server's count only; null when the server did not send one. */
export const stockState = (available: number | null | undefined, needed: number): { state: 'out' | 'low' | 'ok'; label: string } | null => {
  if (available === undefined || available === null) return null;
  if (available <= 0) return { state: 'out', label: 'Out of stock' };
  if (available < needed) return { state: 'low', label: `Only ${available} in stock` };
  return { state: 'ok', label: `In stock · ${available}` };
};

/* ---------- P4: IPD ward supply ---------- */
type PillState = 'new' | 'waiting' | 'engaged' | 'checkout' | 'done' | 'danger' | 'blocked' | 'neutral';

/** Where a ward request is. Same order as the old "Waiting to issue" pills (issued, then a shortage, then the step),
 *  with cancelled and on hold first, which the old list showed as Review / Allocated. */
export type WardStatus = 'cancelled' | 'issued' | 'hold' | 'partly' | 'review' | 'allocated' | 'pickup';
export const WARD_STATUS: Record<WardStatus, { label: string; state: PillState }> = {
  review: { label: 'To review', state: 'new' },
  allocated: { label: 'Stock allocated', state: 'engaged' },
  pickup: { label: 'Ready for pickup', state: 'checkout' },
  partly: { label: 'Partly issued', state: 'waiting' },
  issued: { label: 'Issued', state: 'done' },
  hold: { label: 'On hold', state: 'blocked' },
  cancelled: { label: 'Cancelled', state: 'neutral' },
};
type WardRequestLike = { status: string; step: number; is_cancelled?: boolean; hold_reason?: string; any_shortage?: boolean; ward?: string };
export const wardStatus = (o: WardRequestLike): WardStatus => {
  if (o.is_cancelled) return 'cancelled';
  if (o.status === 'DISPENSED') return 'issued';
  if (o.hold_reason) return 'hold';
  if (o.any_shortage) return 'partly';
  if (o.step >= 3) return 'pickup';
  if (o.step === 2) return 'allocated';
  return 'review';
};

/** "Waiting to issue" chips: the keys are the old filter values, which the server filters on. */
export const PENDING_CHIP_LABEL: Record<string, string> = {
  'All Pending': 'All',
  Reviewing: 'To review',
  Allocated: 'Stock allocated',
  'Awaiting Pickup': 'Ready for pickup',
  Issued: 'Issued',
  'Partially Issued': 'Partly issued',
};

export const RETURN_STATUS: Record<string, { label: string; state: PillState }> = {
  Requested: { label: 'Sent by ward', state: 'waiting' },
  Received: { label: 'To inspect', state: 'engaged' },
  Credited: { label: 'Credited', state: 'done' },
  Quarantined: { label: 'Quarantined', state: 'danger' },
  Destroyed: { label: 'Destroyed', state: 'neutral' },
};
export const returnStatus = (status: string): { label: string; state: PillState } => RETURN_STATUS[status] || { label: status || 'Unknown', state: 'neutral' };

/** Ward filter: "All", then the wards that have requests, and the chosen ward even when its list is empty. */
export const wardOptions = (queue: { ward?: string }[], selected: string): string[] => {
  const wards = [...new Set(queue.map((q) => q.ward).filter((x): x is string => !!x))].sort();
  if (selected !== 'All' && !wards.includes(selected)) wards.push(selected);
  return ['All', ...wards];
};

/** Waiting time of a ward request, from the server's minutes: 12 min, 3 h, 2 d. */
export const wardWait = (m: number): string => (m < 60 ? `${Math.max(0, m)} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`);

/* ---------- P5: OTC sales, completed today, returns & refunds, stock lookup ---------- */
/** OTC payment chips: the same match as the old pills (payment mode, any case). */
export const OTC_MODE_CHIPS: { key: 'all' | 'Cash' | 'Card' | 'UPI'; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'Cash', label: 'Cash' }, { key: 'Card', label: 'Card' }, { key: 'UPI', label: 'UPI' },
];
export const otcInMode = (s: { payment_mode?: string | null }, mode: string): boolean => mode === 'all' || (s.payment_mode || '').toUpperCase() === mode.toUpperCase();

/** Completed-today chips: the same match as the old pills (payment text contains cash / card / tpa). */
export const COMP_CHIPS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'cash', label: 'Cash' }, { key: 'card', label: 'Card' }, { key: 'tpa', label: 'Insurance' },
];
export const compInChip = (mode: string | undefined, key: string): boolean => key === 'all' || (mode || '').toLowerCase().includes(key);

/** Counter returns: chips keep the old filter values (the server filters on them). */
export const OPD_RETURN_CHIPS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'Requested', label: 'To inspect' }, { key: 'Inspected', label: 'Refund due' }, { key: 'Refunded', label: 'Refunded' }, { key: 'Rejected', label: 'Rejected' },
];
const OPD_RETURN_STATUS: Record<string, { label: string; state: PillState }> = {
  Requested: { label: 'To inspect', state: 'waiting' },
  Inspected: { label: 'Refund due', state: 'checkout' },
  Refunded: { label: 'Refunded', state: 'done' },
  Rejected: { label: 'Rejected', state: 'neutral' },
};
export const opdReturnStatus = (status: string): { label: string; state: PillState } => OPD_RETURN_STATUS[status] || { label: status || 'Unknown', state: 'neutral' };

/** Stock lookup: the same bands as the old filters (out = 0, low = below the reorder level). */
export const stockLevel = (s: { in_stock: number; reorder_level: number }): { label: string; state: PillState } =>
  s.in_stock <= 0 ? { label: 'Out of stock', state: 'danger' } : s.in_stock < s.reorder_level ? { label: 'Low stock', state: 'waiting' } : { label: 'In stock', state: 'done' };
export const isNearExpiry = (status?: string | null): boolean => !!status && status.toLowerCase().includes('expir');

/** Bill lines for an OTC sale and for a completed prescription (only what the records hold; no made-up batch). */
const round2 = (n: number) => Math.round(n * 100) / 100;
export const otcBillLines = (items: { medicine_name: string; batch_number?: string | null; quantity: number | string; unit_price: number | string; line_total?: number | string | null }[]): BillLine[] =>
  (items || []).map((it) => {
    const qty = Number(it.quantity) || 0;
    const rate = Number(it.unit_price) || 0;
    const amount = Number(it.line_total) || round2(qty * rate);
    return { name: it.medicine_name, batch: it.batch_number || '', expiry: '', qty, rate, amount };
  });
export const completedBillLines = (lines: { name: string; batch?: string | null; qty: number; unit_price: number | string; amt: number | string }[]): BillLine[] =>
  (lines || []).map((l) => ({ name: l.name, batch: l.batch || '', expiry: '', qty: Number(l.qty) || 0, rate: Number(l.unit_price) || 0, amount: Number(l.amt) || 0 }));

/* ---------- P6: controlled-drug register ---------- */
/** Register chips: the old pills' server filter values. */
export const CD_CHIPS: { key: 'all' | 'X' | 'H1' | 'disc'; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'X', label: 'Schedule X' }, { key: 'H1', label: 'Schedule H1' }, { key: 'disc', label: 'Discrepancies' },
];
const SCHED_X = ['X', 'Schedule X'];
const SCHED_H1 = ['H1', 'Schedule H1'];
/** The medicine's schedule as the server sends it ("X" and "Schedule X" read the same). */
export const cdScheduleLabel = (s?: string | null): string => (SCHED_X.includes(s || '') ? 'Schedule X' : SCHED_H1.includes(s || '') ? 'Schedule H1' : s || 'No schedule');
/** A register entry: discrepancy (red), witnessed (green), or no witness recorded (amber). */
export const cdEntryStatus = (e: { discrepancy_noted: boolean; witness_staff_name?: string | null; witness_role?: string | null }): { label: string; state: PillState } =>
  e.discrepancy_noted ? { label: 'Discrepancy', state: 'danger' } : e.witness_staff_name || e.witness_role ? { label: 'Witnessed', state: 'done' } : { label: 'No witness recorded', state: 'waiting' };
/**
 * Chip count. The server filters the register on the chosen chip, so under a filter only that chip's count is known.
 * Under All: all, Schedule H1 and discrepancies; no count for Schedule X (the server also puts narcotics there, which an entry does not mark).
 */
export const cdChipCount = (key: string, pill: string, entries: { medicine_schedule?: string | null; discrepancy_noted: boolean }[]): number | undefined => {
  if (pill !== 'all') return key === pill ? entries.length : undefined;
  if (key === 'all') return entries.length;
  if (key === 'disc') return entries.filter((e) => e.discrepancy_noted).length;
  if (key === 'H1') return entries.filter((e) => SCHED_H1.includes(e.medicine_schedule || '')).length;
  return undefined;
};
/** Vault stock of one medicine, from the server's flags (low = at or below the reorder level). */
export const vaultLevel = (v: { is_out_of_stock: boolean; is_low_stock: boolean }): { label: string; state: PillState } =>
  v.is_out_of_stock ? { label: 'Out of stock', state: 'danger' } : v.is_low_stock ? { label: 'Low stock', state: 'waiting' } : { label: 'In stock', state: 'done' };
