// Procurement helpers (no components here, so fast refresh keeps working).

/** The server's tolerance: an order may cost at most this much more than its approved request (provisional, plan §19). */
export const PO_TOLERANCE = 0.1;

export const inr = (v: string | number | null | undefined) => {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n) ? `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—';
};

/** Today plus `n` days as YYYY-MM-DD (local date). */
export const plusDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Whole days from today to an ISO date (negative = past), or null. */
export const daysUntil = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - t.getTime()) / 86400000);
};

/** The departments a purchase can be raised for: each is received at its own store (Inventory at the Central Store). */
export const DEPARTMENTS: [string, string][] = [['INVENTORY', 'Central Store (Inventory)'], ['PHARMACY', 'Pharmacy'], ['LAB', 'Laboratory']];
