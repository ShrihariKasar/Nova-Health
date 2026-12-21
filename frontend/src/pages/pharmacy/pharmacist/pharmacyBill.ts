// Pharmacy · the bill a patient takes home (docs/HEALTHRAY_GAP.md section 21, phase P3): an A5 sheet with the medicines
// given (batch, expiry, quantity, rate, amount), the total, how it was paid and the pharmacist who gave them.
// It prints in its own window, so only the bill prints (not the screen). tokens.css is not loaded there: plain named colours.
import { esc } from '../../../lib/format';
import { expiryLabel } from './pharmacyRules';

export interface BillLine {
  name: string;
  batch: string;
  expiry: string;
  qty: number;
  rate: number;
  amount: number;
}

export interface PharmacyBillInput {
  hospital: string;
  /** e.g. "Tax invoice", "Reception token slip" */
  title: string;
  /** invoice, token or slip number */
  number: string;
  when: string;
  patient: string;
  uhid: string;
  doctor: string;
  pharmacist: string;
  lines: BillLine[];
  /** label / value rows under the total, e.g. ["Paid by", "UPI"] */
  payment: [string, string][];
}

type ItemLike = {
  medicine_name: string;
  batch_number: string | null;
  expiry_date: string | null;
  dispensed_quantity: number;
  unit_price: number | string;
};

/** The bill's lines: only medicines actually given, amount = quantity given × rate. */
export const billLines = (items: ItemLike[]): BillLine[] =>
  items
    .filter((it) => Number(it.dispensed_quantity) > 0)
    .map((it) => {
      const qty = Number(it.dispensed_quantity);
      const rate = Number(it.unit_price || 0);
      return { name: it.medicine_name, batch: it.batch_number || '', expiry: expiryLabel(it.expiry_date), qty, rate, amount: Math.round(qty * rate * 100) / 100 };
    });

const money = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function buildPharmacyBillHtml(b: PharmacyBillInput): string {
  const total = b.lines.reduce((s, l) => s + l.amount, 0);
  const rows = b.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.name)}</td><td class="m">${esc(l.batch || '—')}</td><td class="m">${esc(l.expiry || '—')}</td><td class="r">${l.qty}</td><td class="r">${money(l.rate)}</td><td class="r">${money(l.amount)}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(b.title)} · ${esc(b.number)}</title><style>
  @page { size: A5; margin: 10mm; }
  body { font: 12px/1.45 system-ui, -apple-system, 'Segoe UI', sans-serif; color: black; margin: 0; }
  header { border-bottom: 2px solid black; padding-bottom: 6px; display: flex; justify-content: space-between; align-items: flex-end; }
  header h1 { font-size: 16px; margin: 0; }
  header small { color: dimgray; letter-spacing: 0.08em; text-transform: uppercase; }
  h2 { font-size: 13px; margin: 10px 0 6px; text-transform: uppercase; letter-spacing: 0.08em; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 16px; margin-bottom: 8px; }
  .meta b { font-weight: 600; }
  table { border-collapse: collapse; width: 100%; }
  th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 1px solid black; padding: 4px 3px; }
  td { padding: 4px 3px; border-bottom: 1px dotted silver; vertical-align: top; }
  .r { text-align: right; font-variant-numeric: tabular-nums; }
  .m { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 11px; }
  .total td { border-bottom: none; border-top: 1px solid black; font-weight: 700; font-size: 13px; }
  .pay { margin-top: 8px; }
  .pay div { display: flex; justify-content: space-between; }
  footer { margin-top: 18px; display: flex; justify-content: space-between; align-items: flex-end; font-size: 11px; color: dimgray; }
  footer .sig { border-top: 1px solid black; padding-top: 4px; width: 160px; text-align: center; color: black; }
</style></head><body>
<header><div><small>Pharmacy</small><h1>${esc(b.hospital)}</h1></div><div class="m">${esc(b.number)}</div></header>
<h2>${esc(b.title)}</h2>
<div class="meta">
  <div>Patient: <b>${esc(b.patient)}</b></div><div>Date: <b>${esc(b.when)}</b></div>
  <div>UHID: <b class="m">${esc(b.uhid)}</b></div><div>Doctor: <b>${esc(b.doctor || '—')}</b></div>
</div>
<table>
  <thead><tr><th>#</th><th>Medicine</th><th>Batch</th><th>Expiry</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead>
  <tbody>${rows || '<tr><td colspan="7">No medicines given.</td></tr>'}</tbody>
  <tfoot><tr class="total"><td colspan="6">Total</td><td class="r">${money(total)}</td></tr></tfoot>
</table>
<div class="pay">${b.payment.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
<footer><div>Pharmacist: ${esc(b.pharmacist || '—')}</div><div class="sig">Signature</div></footer>
<script>window.onload = function () { window.print(); };</script>
</body></html>`;
}

/** Opens the bill in a print window. False when the browser blocked the pop-up. */
export function printPharmacyBill(b: PharmacyBillInput): boolean {
  const w = window.open('', '_blank', 'width=640,height=860');
  if (!w) return false;
  w.document.write(buildPharmacyBillHtml(b));
  w.document.close();
  return true;
}
