// Accounts · new look (docs/HEALTHRAY_GAP.md section 23, phase A1): the voucher's stage chips (All · Draft · Pending
// approval · Posted), its status pill, and a sentence-case tag for the old uppercase badge words that keeps accounting
// acronyms (GST, TDS, PO, DoFA …). Pure rules, no React.
import type { HmsState } from '../../components/hms/HmsParts';
import type { HmsTone } from '../../components/hms/HmsPrimitives';

/** A voucher: a journal, a vendor bill or an expense request (each has its own server statuses). */
export type VoucherKind = 'journal' | 'bill' | 'expense';
export type VoucherChip = 'all' | 'draft' | 'pending' | 'posted';

/** The one chip group. Approving an expense does not post to the ledger, so its last chip says Approved. */
export const voucherChips = (kind: VoucherKind): { key: VoucherChip; label: string }[] => [
  { key: 'all', label: 'All' },
  { key: 'draft', label: 'Draft' },
  { key: 'pending', label: 'Pending approval' },
  { key: 'posted', label: kind === 'expense' ? 'Approved' : 'Posted' },
];

const DRAFT = ['draft', 'returned'];
const PENDING = ['submitted', 'in_approval'];
/** Journals post only when the last approver decides (or the poster posts): "approved" still waits. Approving a bill posts it. */
const STAGES: Record<VoucherKind, { pending: string[]; posted: string[] }> = {
  journal: { pending: [...PENDING, 'approved'], posted: ['posted'] },
  bill: { pending: PENDING, posted: ['approved', 'on_hold', 'scheduled', 'paid'] },
  expense: { pending: PENDING, posted: ['approved'] },
};

/** The stage chip a server status belongs to; rejected, reversed and cancelled have none (they show only under All). */
export const voucherStage = (kind: VoucherKind, status: string): Exclude<VoucherChip, 'all'> | null => {
  const s = (status || '').toLowerCase();
  if (DRAFT.includes(s)) return 'draft';
  if (STAGES[kind].pending.includes(s)) return 'pending';
  if (STAGES[kind].posted.includes(s)) return 'posted';
  return null;
};
export const voucherInChip = (kind: VoucherKind, status: string, chip: VoucherChip | string) => chip === 'all' || voucherStage(kind, status) === chip;
export const voucherChipCounts = (kind: VoucherKind, list: { status: string }[]): Record<VoucherChip, number> => {
  const c: Record<VoucherChip, number> = { all: list.length, draft: 0, pending: 0, posted: 0 };
  list.forEach((x) => { const k = voucherStage(kind, x.status); if (k) c[k] += 1; });
  return c;
};

/** The chip a link into a voucher page opens. Links still carry the old page filters (open, review, approved …) and
 *  server statuses; vendor bills keep their extra "Duplicate risk" chip. Anything else opens All. */
export const voucherChipOf = (kind: VoucherKind, filter: string | undefined): VoucherChip | 'duplicates' => {
  const f = (filter || '').toLowerCase();
  if (kind === 'bill' && f === 'duplicates') return 'duplicates';
  if (f === 'draft' || f === 'pending' || f === 'posted') return f;
  if (f === 'open') return 'draft';
  if (f === 'review') return 'pending';
  return voucherStage(kind, f) || 'all';
};

const sentence = (s: string) => (s || '').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

const COMMON: Record<string, { label: string; state: HmsState }> = {
  draft: { label: 'Draft', state: 'neutral' },
  returned: { label: 'Returned to maker', state: 'waiting' },
  submitted: { label: 'Submitted', state: 'waiting' },
  in_approval: { label: 'In approval', state: 'waiting' },
  rejected: { label: 'Rejected', state: 'danger' },
  reversed: { label: 'Reversed', state: 'neutral' },
  cancelled: { label: 'Cancelled', state: 'neutral' },
};
const BY_KIND: Record<VoucherKind, Record<string, { label: string; state: HmsState }>> = {
  journal: { approved: { label: 'Approved · to post', state: 'engaged' }, posted: { label: 'Posted', state: 'done' } },
  bill: {
    approved: { label: 'Approved · posted', state: 'done' }, on_hold: { label: 'On hold', state: 'waiting' },
    scheduled: { label: 'Payment scheduled', state: 'checkout' }, paid: { label: 'Paid', state: 'done' },
  },
  expense: { approved: { label: 'Approved', state: 'done' } },
};
/** Status pill for a voucher; an unknown status shows the server's word in sentence case, grey. */
export const voucherPill = (kind: VoucherKind, status: string): { label: string; state: HmsState } => {
  const s = (status || '').toLowerCase();
  return BY_KIND[kind][s] || COMMON[s] || { label: sentence(status), state: 'neutral' };
};

/** Words that stay in capitals (or their own casing) when an uppercase badge becomes a sentence-case pill. */
const KEEP: Record<string, string> = {
  GST: 'GST', TDS: 'TDS', PO: 'PO', GL: 'GL', GRN: 'GRN', CFO: 'CFO', DOFA: 'DoFA', KPI: 'KPI', AR: 'AR', AP: 'AP',
  TPA: 'TPA', PAN: 'PAN', UPI: 'UPI', NEFT: 'NEFT', RTGS: 'RTGS', IPD: 'IPD', OPD: 'OPD', FY: 'FY', PBC: 'PBC', WORM: 'WORM', OK: 'OK', MSME: 'MSME',
};
const toneState: Record<HmsTone, HmsState> = { gray: 'neutral', green: 'done', amber: 'waiting', red: 'danger', blue: 'new', dark: 'occupied', orange: 'blocked' };

/** New-look pill for an old uppercase badge word ("FOLLOW UP" → "Follow up", "GST DUE" → "GST due"), same colour. */
export const accTag = (tone: HmsTone, text: string): { label: string; state: HmsState } => {
  // only a tag that starts with a word gets a capital ("90+ DAYS" → "90+ days", not "90+ Days")
  let first = /^[\s_]*[A-Za-z]/.test(text || '');
  const label = (text || '').replace(/_/g, ' ').replace(/[A-Za-z]+/g, (w) => {
    const keep = KEEP[w.toUpperCase()];
    const out = keep || (first ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase());
    first = false;
    return out;
  });
  return { label, state: toneState[tone] || 'neutral' };
};

/** New-look pill for a badge that holds a value, not a status word (an amount, a period, a name): the server's text as
 *  sent ("₹ 288 Cr revenue", "Nov vs Oct", "CapEx"), same colour. */
export const accValue = (tone: HmsTone, text: string): { label: string; state: HmsState } => ({ label: text || '', state: toneState[tone] || 'neutral' });
