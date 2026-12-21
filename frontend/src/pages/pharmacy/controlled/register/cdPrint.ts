// Pharmacy · controlled-drug register · print sheets, new look (docs/HEALTHRAY_GAP.md section 21, phase P6): one register entry
// (A5) and the inspection register (A4 landscape). Each prints in its own window, so only the sheet prints (the old buttons
// printed the whole screen). Only what the records hold: no made-up Rx number, council check or compliance rate.
// tokens.css is not loaded in the print window: plain named colours.
import { esc } from '../../../../lib/format';
import { cdScheduleLabel, expiryLabel } from '../../pharmacist/pharmacyRules';
import type { ControlledDrugRegisterEntry, InspectionReportData } from '../../../../services/pharmacyControlledDrugService';

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso || '' : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const dash = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : esc(v));

const STYLE = `
  body { font: 12px/1.45 system-ui, -apple-system, 'Segoe UI', sans-serif; color: black; margin: 0; }
  header { border-bottom: 2px solid black; padding-bottom: 6px; display: flex; justify-content: space-between; align-items: flex-end; }
  header h1 { font-size: 16px; margin: 0; }
  header small { color: dimgray; letter-spacing: 0.08em; text-transform: uppercase; }
  h2 { font-size: 13px; margin: 10px 0 6px; text-transform: uppercase; letter-spacing: 0.08em; }
  .m { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 11px; }
  .r { text-align: right; font-variant-numeric: tabular-nums; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 3px 14px; margin: 0; }
  dt { color: dimgray; }
  dd { margin: 0; font-weight: 600; }
  table { border-collapse: collapse; width: 100%; }
  th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 1px solid black; padding: 4px 3px; }
  td { padding: 4px 3px; border-bottom: 1px dotted silver; vertical-align: top; }
  .flag { font-weight: 700; }
  footer { margin-top: 22px; display: flex; justify-content: space-between; gap: 24px; font-size: 11px; }
  footer .sig { border-top: 1px solid black; padding-top: 4px; flex: 1; text-align: center; }
`;

/** One register entry: medicine, batch, patient, prescriber, quantity and balance, pharmacist and witness. */
export function buildCdEntryHtml(e: ControlledDrugRegisterEntry, hospital: string): string {
  const rows: [string, string][] = [
    ['Logged', esc(when(e.created_at))],
    ['Medicine', `${esc(e.medicine_name)}${e.medicine_strength ? ` · ${esc(e.medicine_strength)}` : ''}`],
    ['Schedule', esc(cdScheduleLabel(e.medicine_schedule))],
    ['Batch', `<span class="m">${dash(e.batch_number)}</span>${e.batch_expiry ? ` · exp ${esc(expiryLabel(e.batch_expiry) || e.batch_expiry)}` : ''}`],
    ['Vault', dash(e.vault_location)],
    ['Quantity', `${esc(e.quantity_dispensed)} · balance after ${esc(e.balance_stock_after)}`],
    ['Patient', e.patient_name ? `${esc(e.patient_name)}${e.patient_uhid ? ` · <span class="m">${esc(e.patient_uhid)}</span>` : ''}` : '—'],
    ['Rx / order', dash(e.rx_number || e.order_number)],
    ['Prescriber', `${dash(e.prescribing_doctor_name)}${e.doctor_license_number ? ` · reg. ${esc(e.doctor_license_number)}` : ''}`],
    ['Pharmacist', dash(e.primary_pharmacist_name)],
    ['Witness', `${dash(e.witness_staff_name || e.witness_role)}${e.witness_staff_name && e.witness_role ? ` · ${esc(e.witness_role)}` : ''}`],
  ];
  if (e.remarks) rows.push(['Remarks', esc(e.remarks)]);
  if (e.discrepancy_noted) rows.push(['Discrepancy', `<span class="flag">${dash(e.discrepancy_notes)}</span>`]);
  return `<!doctype html><html><head><meta charset="utf-8"><title>Controlled-drug register · ${esc(e.entry_number)}</title><style>
  @page { size: A5; margin: 10mm; }${STYLE}</style></head><body>
<header><div><small>Pharmacy · controlled-drug register</small><h1>${esc(hospital)}</h1></div><div class="m">${esc(e.entry_number)}</div></header>
<h2>Register entry</h2>
<dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>
<footer><div class="sig">Pharmacist</div><div class="sig">Witness</div></footer>
<script>window.onload = function () { window.print(); };</script>
</body></html>`;
}

/** The inspection register: licence details and one row per entry, as the server assembled it. */
export function buildCdRegisterHtml(r: InspectionReportData, hospital: string): string {
  const rows = r.entries.map((e) => `<tr class="e"><td class="m">${esc(e.entry_number)}</td><td>${esc(e.timestamp)}</td><td>${esc(e.medicine_name)}<br><small>${esc(cdScheduleLabel(e.schedule))}</small></td><td class="m">${dash(e.batch_number)}</td><td>${dash(e.patient_name)}<br><span class="m">${dash(e.patient_uhid)}</span></td><td>${dash(e.prescribing_doctor)}${e.doctor_license ? `<br><small>reg. ${esc(e.doctor_license)}</small>` : ''}</td><td class="r">${esc(e.quantity_dispensed)}</td><td class="r">${esc(e.balance_stock_after)}</td><td>${dash(e.primary_pharmacist)}<br><small>Witness: ${dash(e.witness_staff)}</small></td><td>${e.discrepancy_noted ? '<span class="flag">Discrepancy</span>' : ''}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Controlled-drug inspection register</title><style>
  @page { size: A4 landscape; margin: 10mm; }${STYLE}</style></head><body>
<header><div><small>Pharmacy · controlled-drug inspection register</small><h1>${esc(hospital)}</h1></div><div>Printed ${esc(when(r.generated_at))}</div></header>
<dl style="margin-top:8px">
  <dt>Facility code</dt><dd>${dash(r.facility_code)}</dd>
  <dt>Drug licence</dt><dd>${dash(r.drug_license_number)}</dd>
  <dt>NDPS permit</dt><dd>${dash(r.ndps_possession_permit)}</dd>
  <dt>Period</dt><dd>${r.period_start ? esc(r.period_start) : 'From the first entry'} to ${dash(r.period_end)}</dd>
</dl>
<h2>Entries (${r.entries.length})</h2>
<table>
  <thead><tr><th>Entry</th><th>Date / time</th><th>Medicine</th><th>Batch</th><th>Patient</th><th>Prescriber</th><th class="r">Qty</th><th class="r">Balance</th><th>Signed by</th><th></th></tr></thead>
  <tbody>${rows || '<tr><td colspan="10">No entries.</td></tr>'}</tbody>
</table>
<footer><div class="sig">Pharmacist in charge</div><div class="sig">Inspector</div></footer>
<script>window.onload = function () { window.print(); };</script>
</body></html>`;
}

const openPrint = (html: string, size: string): boolean => {
  const w = window.open('', '_blank', size);
  if (!w) return false;
  w.document.write(html);
  w.document.close();
  return true;
};
/** Print one entry in its own window. False when the browser blocked the pop-up. */
export const printCdEntry = (e: ControlledDrugRegisterEntry, hospital: string): boolean => openPrint(buildCdEntryHtml(e, hospital), 'width=640,height=860');
/** Print the inspection register in its own window. False when the browser blocked the pop-up. */
export const printCdRegister = (r: InspectionReportData, hospital: string): boolean => openPrint(buildCdRegisterHtml(r, hospital), 'width=1100,height=800');
