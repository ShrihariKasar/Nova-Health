// Billing: the stages of the bill in the new look, which list each stage opens, the next patient to collect from and the
// refund voucher (docs/HEALTHRAY_GAP.md section 17). Types only, so it can be tested.
import type { CashierQueueRow, ThermalReceiptPayload } from '../../services/billingService';
import type { HmsState } from '../../components/hms/HmsParts';

export type BillStage = 'due' | 'part' | 'paid' | 'refund';
export const BILL_STAGES: { key: BillStage; label: string; state: HmsState }[] = [
  { key: 'due', label: 'Due', state: 'waiting' },
  { key: 'part', label: 'Part-paid', state: 'checkout' },
  { key: 'paid', label: 'Paid', state: 'done' },
  { key: 'refund', label: 'Refund / Adjust', state: 'blocked' },
];

/** An issued invoice's stage; drafts and cancelled bills have none. */
export const invoiceStage = (status: string): BillStage | null =>
  status === 'UNPAID' ? 'due' : status === 'PARTIALLY_PAID' ? 'part' : status === 'PAID' ? 'paid' : status === 'REFUNDED' ? 'refund' : null;

/** The page (tab) and its filter each stage chip opens. */
export const STAGE_VIEW: Record<BillStage, [string, string]> = {
  due: ['queue', 'all'], part: ['receipts', 'PARTIALLY_PAID'], paid: ['receipts', 'PAID'], refund: ['requests', 'all'],
};
export const stageOfView = (tab: string, filter: string | undefined): BillStage | '' =>
  (Object.keys(STAGE_VIEW) as BillStage[]).find((k) => STAGE_VIEW[k][0] === tab && STAGE_VIEW[k][1] === filter) || '';

type Collectable = Pick<CashierQueueRow, 'uhid' | 'is_stat' | 'wait_minutes' | 'status'>;
/** "Collect": the patient to bill next, STAT first, then the longest wait. A patient only looked up is not waiting. */
export const nextToCollect = <T extends Collectable>(rows: T[]): T | undefined =>
  rows.filter((r) => r.status !== 'LOOKUP').sort((a, b) => Number(b.is_stat) - Number(a.is_stat) || b.wait_minutes - a.wait_minutes)[0];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
/** The refund voucher the patient signs when the money goes back (printed from the browser). */
export const refundVoucherHtml = (v: { hospital: string; number: string; patient: string; uhid: string; against: string; paidBy: string; amount: string; when: string }) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>Refund voucher · ${esc(v.number)}</title><style>
  body{font:14px system-ui,sans-serif;margin:40px;color:black}h1{font-size:18px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin:18px 0}
  td{padding:8px;border-bottom:1px solid gainsboro}td.r{text-align:right;font-weight:600}.sig{display:flex;gap:40px;margin-top:60px}
  .sig div{flex:1;border-top:1px solid black;padding-top:6px;font-size:12px}</style></head><body>
  <h1>${esc(v.hospital)} · Refund voucher</h1><div>${esc(v.number)} · ${esc(v.when)}</div>
  <table>
    <tr><td>Patient</td><td class="r">${esc(v.patient)} · ${esc(v.uhid)}</td></tr>
    <tr><td>Against</td><td class="r">${esc(v.against)}</td></tr>
    <tr><td>Paid back by</td><td class="r">${esc(v.paidBy)}</td></tr>
    <tr><td><strong>Amount refunded</strong></td><td class="r">${esc(v.amount)}</td></tr>
  </table>
  <div>Received the above amount as a refund.</div>
  <div class="sig"><div>Patient / attendant signature &amp; name</div><div>Cashier</div></div>
  <script>window.print()</script></body></html>`;

/** The billing desk tabs, senior desk first (a role's own desk leads), always in this order on every desk. */
export type BillingDesk = { key: 'desk:cashier' | 'desk:supervisor' | 'desk:admin' | 'desk:ipd'; label: string; path: string };
const SUPERVISOR_ROLES = ['BILLING_SUPERVISOR', 'BILLING_ADMIN', 'BILLING_MANAGER', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'];
const ADMIN_ROLES = ['BILLING_ADMIN', 'DEPARTMENT_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'];
const DESKS: BillingDesk[] = [
  { key: 'desk:admin', label: 'Billing admin', path: '/billing/admin' },
  { key: 'desk:supervisor', label: 'Supervisor desk', path: '/billing/supervisor' },
  { key: 'desk:ipd', label: 'IPD & TPA desk', path: '/billing/ipd' },
  { key: 'desk:cashier', label: 'Cashier desk', path: '/billing' },
];
/** The desks a role may open; the list depends on the role only, never on the desk you are on. */
export const desksFor = (role: string): BillingDesk[] =>
  DESKS.filter((d) => (d.key === 'desk:supervisor' ? SUPERVISOR_ROLES.includes(role) : d.key === 'desk:admin' ? ADMIN_ROLES.includes(role) : true));

/* ---------- Step 3 Billing (9 Dec 2026) ---------- */

/** The receipt as the server gives it (GET /billing/invoices/<id>/receipt/). Every field may be missing. */
export interface ServerReceipt {
  hospital?: { name?: string; tagline?: string; address?: string; phone?: string; gstin?: string; pan?: string };
  invoice?: { invoice_number?: string; token_slip_number?: string; encounter_type?: string; subtotal?: number; discount?: number; tax?: number; total?: number; paid?: number; balance?: number };
  patient?: { name?: string; uhid?: string; gender?: string };
  cashier?: { name?: string; counter_name?: string };
  assisted_by?: string | null;
  assisted_on_shift_of?: string | null;
  items?: Array<{ description: string; qty: number; total: number }>;
  payments?: Array<{ tender_mode: string; amount: number; reference?: string; transaction_reference?: string }>;
  verification_qr?: string;
}

/** BL1: the thermal receipt from the server's receipt. A blank prints as blank: no made-up address, phone, patient,
 *  counter or cashier (a hospital that has not filled its address no longer prints another hospital's). */
export function thermalFromReceipt(r: ServerReceipt, invoiceId: string, printedAt: string): ThermalReceiptPayload {
  const h = r.hospital || {};
  const inv = r.invoice || {};
  return {
    hospital_name: h.name || '',
    tagline: h.tagline || '',
    address: h.address || '',
    phone: h.phone || '',
    gstin: h.gstin || '',
    pan: h.pan || '',
    token_slip_number: inv.token_slip_number || '',
    invoice_number: inv.invoice_number || invoiceId,
    timestamp: printedAt,
    counter_name: r.cashier?.counter_name || '',
    cashier_name: r.cashier?.name || '',
    assisted_note: r.assisted_by ? `Assisted by ${r.assisted_by}${r.assisted_on_shift_of ? ` on ${r.assisted_on_shift_of}'s shift` : ''}` : undefined,
    patient_name: r.patient?.name || '',
    patient_uhid: r.patient?.uhid || '',
    gender: r.patient?.gender || '',
    encounter_type: inv.encounter_type || '',
    items: (r.items || []).map((i) => ({ description: i.description, quantity: i.qty, total: Number(i.total) })),
    gross_total: Number(inv.subtotal || 0),
    discount: Number(inv.discount || 0),
    tax_amount: Number(inv.tax || 0),
    net_total: Number(inv.total || 0),
    amount_paid: Number(inv.paid || 0),
    balance_due: Number(inv.balance || 0),
    tender_breakdown: (r.payments || []).map((p) => ({ mode: p.tender_mode, amount: Number(p.amount), reference: p.reference ?? p.transaction_reference })),
    verification_qr: r.verification_qr || inv.invoice_number || invoiceId,
  };
}

/** BL1: labelled receipt fields joined with " | ", leaving out the empty ones (no "Phone: " with nothing after it). */
export const joinPresent = (...parts: Array<[label: string, value: string | number | null | undefined]>): string =>
  parts.filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([l, v]) => `${l}${v}`).join(' | ');

/** BL3: the hospital has set a daily revenue target (the server sends 0 until the Billing Admin sets one). */
export const hasDailyTarget = (budget: number): boolean => Number.isFinite(budget) && budget > 0;
