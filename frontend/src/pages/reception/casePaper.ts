// OPD case paper (docs/HEALTHRAY_GAP.md, item 17): an A4/A5 sheet the patient carries to the doctor.
// Token box, patient block, blank Complaints / Diagnosis / Rx areas and a UHID barcode.
// Print window: tokens.css is not loaded there, so colours are plain named colours.
// Hospital address and patient address are blank lines until the backend stage provides them.
import { code128Svg } from '../../lib/barcode';
import { esc } from '../../lib/format';

export interface CasePaperInput {
  hospital: string;
  logoUrl?: string;
  token: string;
  patient: string;
  age?: number;
  gender?: string;
  weightKg?: number;
  uhid: string;
  phone?: string;
  aptNo?: string;
  when: string;
  doctor: string;
}

const cap = (s?: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : '—');

export function buildCasePaperHtml(c: CasePaperInput): string {
  const rows: [string, string][] = [
    ['Patient name', esc(c.patient)],
    ['Age / Gender / Weight', `${c.age ? `${c.age} y` : '____ y'} / ${esc(cap(c.gender))} / ${c.weightKg ? `${c.weightKg} kg` : '____ kg'}`],
    ['UHID', esc(c.uhid)],
    ['Mobile', esc(c.phone || '—')],
    ['Address', '<span class="blank"></span>'],
    ['Appointment no.', esc(c.aptNo || '—')],
    ['Date / Time', esc(c.when)],
    ['Doctor', esc(c.doctor)],
  ];
  const area = (title: string, lines: number) =>
    `<section class="area"><h3>${title}</h3>${'<div class="line"></div>'.repeat(lines)}</section>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>OPD case paper · ${esc(c.uhid)}</title><style>
  @page { size: A4; margin: 14mm; }
  body { font: 13px/1.45 system-ui, -apple-system, 'Segoe UI', sans-serif; color: black; margin: 0; }
  header { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid black; padding-bottom: 8px; }
  header img { height: 44px; }
  header h1 { font-size: 20px; margin: 0; }
  header .addr { color: dimgray; font-size: 12px; min-height: 14px; border-bottom: 1px dotted silver; width: 260px; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; margin: 14px 0 8px; }
  .top h2 { font-size: 14px; letter-spacing: 0.12em; text-transform: uppercase; margin: 6px 0 0; }
  .token { border: 2px solid black; border-radius: 8px; padding: 6px 14px; text-align: center; }
  .token small { display: block; font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; }
  .token b { font-size: 28px; font-variant-numeric: tabular-nums; }
  table { border-collapse: collapse; width: 100%; }
  td { padding: 3px 0; vertical-align: top; }
  td.k { width: 170px; font-weight: 600; }
  td.k::after { content: ' :'; }
  .blank { display: inline-block; width: 70%; border-bottom: 1px dotted silver; height: 1em; }
  .area { margin-top: 14px; }
  .area h3 { font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: dimgray; margin: 0 0 4px; }
  .line { border-bottom: 1px dotted silver; height: 26px; }
  footer { margin-top: 18px; display: flex; justify-content: space-between; align-items: flex-end; }
  footer .sig { border-top: 1px solid black; padding-top: 4px; width: 200px; text-align: center; font-size: 12px; }
</style></head><body>
<header>${c.logoUrl ? `<img src="${esc(c.logoUrl)}" alt="">` : ''}<div><h1>${esc(c.hospital)}</h1><div class="addr"></div></div></header>
<div class="top"><h2>OPD case paper</h2><div class="token"><small>Token no.</small><b>${esc(c.token)}</b></div></div>
<table>${rows.map(([k, v]) => `<tr><td class="k">${k}</td><td>${v}</td></tr>`).join('')}</table>
${area('Complaints', 3)}${area('Diagnosis', 2)}${area('Rx', 8)}
<footer><div>${code128Svg(c.uhid, { height: 44 })}<div style="font-size:11px;letter-spacing:0.1em">${esc(c.uhid)}</div></div><div class="sig">Doctor's signature</div></footer>
<script>window.onload = function () { window.print(); };</script>
</body></html>`;
}

/** Opens the case paper in a print window. False when the browser blocked the pop-up. */
export function printCasePaper(c: CasePaperInput): boolean {
  const w = window.open('', '_blank', 'width=820,height=1000');
  if (!w) return false;
  w.document.write(buildCasePaperHtml(c));
  w.document.close();
  return true;
}
