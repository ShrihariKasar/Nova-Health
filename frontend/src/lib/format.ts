// Shared formatting (UI redesign Phase 2c). One copy for every screen: money, dates, times and safe printed text.
// Money goes through the hospital's currency rules (config/currency.tsx); dates and times are India time.
import { formatCurrency } from '../config/currency';

const DASH = '—';

/** ₹ amount with Indian grouping (Rs. 1,92,400); a dash when there is no amount. */
export const money = (amount: number | string | null | undefined): string => {
  if (amount === null || amount === undefined || amount === '' || Number.isNaN(Number(amount))) return DASH;
  return formatCurrency(amount);
};

/** Text that is safe inside printed / written HTML. */
export const esc = (v: unknown): string =>
  v === null || v === undefined
    ? ''
    : String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const parse = (v: string | number | Date | null | undefined): Date | null => {
  if (v === null || v === undefined || v === '') return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

const IST = 'Asia/Kolkata';
const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: IST, day: '2-digit', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit', hour12: false });

/** 28 Nov 2026 */
export const formatDate = (v: string | number | Date | null | undefined): string => {
  const d = parse(v);
  return d ? dateFmt.format(d) : DASH;
};

/** 14:42 (24-hour, India time) */
export const formatTime = (v: string | number | Date | null | undefined): string => {
  const d = parse(v);
  return d ? timeFmt.format(d) : DASH;
};

/** 28 Nov 2026, 14:42 */
export const formatDateTime = (v: string | number | Date | null | undefined): string => {
  const d = parse(v);
  return d ? `${dateFmt.format(d)}, ${timeFmt.format(d)}` : DASH;
};
