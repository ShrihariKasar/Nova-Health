// Inventory · new look (docs/HEALTHRAY_GAP.md section 22, phase I1): the requisition's stage chips, its status pill, and
// the stock and expiry pills every inventory table uses. Pure rules, no React.
import type { HmsState } from '../../components/hms/HmsParts';
import type { HmsTone } from '../../components/hms/HmsPrimitives';

export type ReqChip = 'all' | 'requested' | 'approved' | 'issued' | 'received';
export const REQ_CHIPS: { key: ReqChip; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'requested', label: 'Requested' },
  { key: 'approved', label: 'Approved' },
  { key: 'issued', label: 'Issued' },
  { key: 'received', label: 'Received' },
];

const STAGE: Record<string, Exclude<ReqChip, 'all'>> = {
  SUBMITTED: 'requested',
  APPROVED: 'approved',
  SENT: 'issued',
  RECEIVED: 'received',
  RECEIVED_SHORT: 'received',
};
/** The stage chip a server status belongs to; rejected and cancelled have none (they show only under All). */
export const reqChip = (status: string): Exclude<ReqChip, 'all'> | null => STAGE[status] || null;
export const reqInChip = (status: string, chip: ReqChip | string) => chip === 'all' || reqChip(status) === chip;
export const reqChipCounts = (reqs: { status: string }[]): Record<ReqChip, number> => {
  const c: Record<ReqChip, number> = { all: reqs.length, requested: 0, approved: 0, issued: 0, received: 0 };
  reqs.forEach((x) => { const k = reqChip(x.status); if (k) c[k] += 1; });
  return c;
};

const STATUS: Record<string, { label: string; state: HmsState }> = {
  SUBMITTED: { label: 'Waiting for approval', state: 'waiting' },
  APPROVED: { label: 'Approved · to issue', state: 'engaged' },
  SENT: { label: 'Issued · on the way', state: 'checkout' },
  RECEIVED: { label: 'Received', state: 'done' },
  RECEIVED_SHORT: { label: 'Received short', state: 'danger' },
  REJECTED: { label: 'Rejected', state: 'neutral' },
  CANCELLED: { label: 'Cancelled', state: 'neutral' },
};
/** Status pill for a requisition; an unknown status shows the server's own label in grey. */
export const reqStatus = (status: string, serverLabel?: string): { label: string; state: HmsState } =>
  STATUS[status] || { label: serverLabel || status, state: 'neutral' };

/** Usable stock against the reorder level (0 = no level set). A page with its own low rule (location levels) passes it as `low`. */
export const stockPill = (onHand: number, reorderLevel: number, low?: boolean): { label: string; state: HmsState } => {
  if (onHand <= 0) return { label: 'Out of stock', state: 'danger' };
  if (low ?? (reorderLevel > 0 && onHand <= reorderLevel)) return { label: `Low · ${onHand} left`, state: 'waiting' };
  return { label: `In stock · ${onHand}`, state: 'done' };
};

/** Same window as the inventory KPIs and the storekeeper's expiry watch. */
export const INV_EXPIRY_SOON_DAYS = 30;
/** Expiry pill from the server's days-to-expiry; null when the batch has no expiry date. */
export const expiryPill = (daysToExpiry: number | null | undefined): { label: string; state: HmsState } | null => {
  if (daysToExpiry === null || daysToExpiry === undefined) return null;
  if (daysToExpiry < 0) return { label: `Expired ${-daysToExpiry} day${daysToExpiry === -1 ? '' : 's'} ago`, state: 'danger' };
  if (daysToExpiry === 0) return { label: 'Expires today', state: 'danger' };
  return { label: `${daysToExpiry} day${daysToExpiry === 1 ? '' : 's'} left`, state: daysToExpiry <= INV_EXPIRY_SOON_DAYS ? 'waiting' : 'done' };
};

/* ---------- I3: the manager's pages as tables ---------- */

/** Badge colour for an inventory status (the old badges and the new pills share this table). */
export const statusTone = (s: string): HmsTone => {
  const v = (s || '').toUpperCase();
  if (['REJECTED', 'CANCELLED', 'RECEIVED_SHORT', 'EXPIRED', 'WRITE-OFF', 'QUARANTINED', 'RECALLED'].includes(v)) return 'red';
  if (['SUBMITTED', 'PENDING', 'PENDING APPROVAL', 'PENDING QC', 'AWAITING_APPROVAL', 'IN_TRANSIT', 'ISSUED', 'PARTIALLY_RECEIVED', 'DRAFT'].includes(v)) return 'amber';
  if (['APPROVED', 'SENT', 'PO ISSUED', 'RECEIVING'].includes(v)) return 'blue';
  if (['RECEIVED', 'POSTED', 'CLOSED', 'COMPLETED', 'ACTIVE'].includes(v)) return 'green';
  return 'gray';
};
const TONE_STATE: Partial<Record<HmsTone, HmsState>> = { red: 'danger', amber: 'waiting', blue: 'engaged', green: 'done', gray: 'neutral' };
const sentence = (s: string) => (s || '').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

/** New-look pill for a status badge: the same colour as the old badge, in sentence case ("TO INSPECT" → "To inspect"). */
export const statusPill = (status: string, label?: string): { label: string; state: HmsState } =>
  ({ label: sentence(label || status), state: TONE_STATE[statusTone(status)] || 'neutral' });
/** New-look pill for a plain word badge (OVERDUE, DUPLICATE?, NO VENDOR …) with the old badge's colour. */
export const tagPill = (tone: HmsTone, text: string): { label: string; state: HmsState } => ({ label: sentence(text), state: TONE_STATE[tone] || 'neutral' });

/** Table layout: the side panel opens only for a row the person chose and can still see; otherwise the table keeps the width. */
export const pickedKey = (rows: { key: string }[], selected: string | null): string | null =>
  (selected && rows.some((x) => x.key === selected) ? selected : null);

/** The stage chip a link into requisitions opens (the KPI cards and the attention chip pass server statuses). */
export const reqChipOf = (filter: string | undefined): ReqChip => (filter === 'all' ? 'all' : (filter && reqChip(filter)) || 'requested');
