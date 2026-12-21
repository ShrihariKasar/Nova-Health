// Billing redesign (docs/HEALTHRAY_GAP.md section 17): stage chips over the cashier's bills, Collect, the bill summary
// card with the To pay band, a refund voucher, a short rail per desk, lists as tables. New look only; the old look
// stays, and the only new server call is today's invoice list read by the cashier workspace for the stage counts.
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ PASSED: ${message}`);
  }
}
const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf-8');
const DIR = 'src/pages/billing';
const BASE = 'bd27444';

console.log('🧪 BILLING REDESIGN\n');

/* ---------- B1: rules in one pure file ---------- */
const R = await import('../src/pages/billing/billRules');
assert(R.BILL_STAGES.map((s) => `${s.label}:${s.state}`).join(',') === 'Due:waiting,Part-paid:checkout,Paid:done,Refund / Adjust:blocked', 'stages and colours');
assert(R.invoiceStage('UNPAID') === 'due' && R.invoiceStage('PARTIALLY_PAID') === 'part' && R.invoiceStage('PAID') === 'paid' && R.invoiceStage('REFUNDED') === 'refund', 'invoice status gives its stage');
assert(R.invoiceStage('CANCELLED') === null && R.invoiceStage('DRAFT') === null, 'cancelled and draft bills have no stage');
assert(R.BILL_STAGES.every((s) => R.stageOfView(...R.STAGE_VIEW[s.key]) === s.key), 'each stage opens its own list, and that list lights its chip');
assert(R.STAGE_VIEW.due.join('/') === 'queue/all' && R.STAGE_VIEW.part.join('/') === 'receipts/PARTIALLY_PAID' && R.STAGE_VIEW.paid.join('/') === 'receipts/PAID' && R.STAGE_VIEW.refund.join('/') === 'requests/all', 'Due: queue; Part-paid / Paid: receipts; Refund: my requests');
assert(R.stageOfView('shift', undefined) === '' && R.stageOfView('receipts', 'all') === '', 'other pages: no chip lit');
type Q = Parameters<typeof R.nextToCollect>[0][number];
const q = (p: Partial<Q>) => ({ uhid: 'x', is_stat: false, wait_minutes: 5, status: 'AWAITING_BILL', ...p }) as Q;
assert(R.nextToCollect([q({ uhid: 'a', wait_minutes: 40 }), q({ uhid: 'b', is_stat: true, wait_minutes: 2 }), q({ uhid: 'c', wait_minutes: 90 })])?.uhid === 'b', 'Collect: STAT first');
assert(R.nextToCollect([q({ uhid: 'a', wait_minutes: 40 }), q({ uhid: 'c', wait_minutes: 90 })])?.uhid === 'c', 'then the longest wait');
assert(R.nextToCollect([q({ uhid: 'l', status: 'LOOKUP', wait_minutes: 999 })]) === undefined && R.nextToCollect([]) === undefined, 'a looked-up patient or an empty queue: nobody to collect from');
const v = R.refundVoucherHtml({ hospital: 'North <H>', number: 'RF-1', patient: 'Asha & Co', uhid: 'U1', against: 'INV-9', paidBy: 'Cash', amount: '₹500.00', when: '04 Dec 2026' });
assert(v.includes('Refund voucher') && v.includes('RF-1') && v.includes('₹500.00') && v.includes('INV-9') && /signature/i.test(v), 'refund voucher: number, against, amount and a signature line');
assert(v.includes('North &lt;H&gt;') && v.includes('Asha &amp; Co') && !v.includes('<H>'), 'refund voucher escapes names');
assert(!/^import (?!type)/m.test(read(`${DIR}/billRules.ts`)), 'rules file imports types only');
const desks = (role: string) => R.desksFor(role).map((d) => d.key).join(',');
assert(desks('BILLING_ADMIN') === 'desk:admin,desk:supervisor,desk:ipd,desk:cashier', 'desk tabs: always Billing admin, Supervisor, IPD & TPA, Cashier in that order');
assert(desks('BILLING_SUPERVISOR') === 'desk:supervisor,desk:ipd,desk:cashier' && desks('CASHIER') === 'desk:ipd,desk:cashier', 'only the desks the role may open, order unchanged');

/* ---------- B2: cashier workspace ---------- */
const cw = read(`${DIR}/cashier/CashierDeskWorkspace.tsx`);
assert(/const V2_SECTIONS = \['queue', 'discharge', 'opd', 'shift'\] as const;/.test(cw), 'cashier menu: Bills, Discharges to settle, OPD visits, Counter shift');
assert(/label="Billing stages"/.test(cw) && /BILL_STAGES/.test(cw) && /<HmsCountChips/.test(cw), 'stage chips over the bills');
assert(/label: 'Collect'/.test(cw) && /nextToCollect\(/.test(cw) && /primary: true, shortcutKey: 'N'/.test(cw), 'Collect is the main button');

/* ---------- B3, B4: bill summary card, refund voucher ---------- */
const qv = read(`${DIR}/cashier/CashierQueueView.tsx`);
assert(/<HmsSummaryCard/.test(qv) && /'To pay'/.test(qv) && /'Refundable'/.test(qv), 'queue panel: bill summary card with the To pay band');
const rv = read(`${DIR}/cashier/CashierRequestsView.tsx`);
assert(/refundVoucherHtml\(/.test(rv) && /Print refund voucher/.test(rv), 'my requests: print the refund voucher');

/* ---------- B2, B5-B7: KPI cards only in the old look; short rails with sub-tabs ---------- */
const WS = { cashier: 'cashier/CashierDeskWorkspace', supervisor: 'supervisor/SupervisorDeskWorkspace', admin: 'admin/BillingAdminDeskWorkspace', ipd: 'ipd/IpdTpaWorkspace' };
for (const [k, f] of Object.entries(WS)) {
  const s = read(`${DIR}/${f}.tsx`);
  assert(/\{!v2 && \(?\s*<HmsKpiRow/.test(s), `${k}: KPI cards only in the old look`);
  assert(/navGroups=\{v2 \? v2Nav : navGroups\}/.test(s) && /activeKey=\{v2 \? parent : activeTab\}/.test(s), `${k}: short menu in the new look`);
}
const SUBS: Record<string, string[]> = {
  supervisor: ['Decision sections', 'Cash sections', 'Revenue sections', 'Record sections'],
  admin: ['Today sections', 'Escalation sections', 'Operation sections', 'Pricing sections', 'Payer sections', 'Governance sections'],
  ipd: ['Inpatient sections', 'Insurance sections'],
};
for (const [k, labels] of Object.entries(SUBS)) {
  const s = read(`${DIR}/${WS[k as keyof typeof WS]}.tsx`);
  for (const l of labels) assert(s.includes(`['${l}', [`), `${k} sub-tabs: ${l}`);
  assert(s.includes('<HmsSubTabs label={subTabs[0]}'), `${k}: sub-tabs drawn for the section you are in`);
}

// Moving between desks: named desk tabs above the page, never icons on the rail (the rail holds only this desk's pages)
const DESK = { cashier: 'desk:cashier', supervisor: 'desk:supervisor', admin: 'desk:admin', ipd: 'desk:ipd' };
for (const [k, f] of Object.entries(WS)) {
  const src = read(`${DIR}/${f}.tsx`);
  const nav = src.slice(src.indexOf('const v2Nav'), src.indexOf('];', src.indexOf('const v2Nav')));
  assert(!/billingDeskGroup|desk:/.test(nav) && !/navGroups\[navGroups\.length - 1\]/.test(src), `${k}: no desk icons on the rail, only this desk's pages`);
  assert(src.includes(`{v2 && <BillingDeskTabs current="${DESK[k as keyof typeof DESK]}"`), `${k}: desk tabs with this desk marked as current`);
}
const tabs = read(`${DIR}/BillingDeskTabs.tsx`);
assert(/<nav aria-label="Billing desks"/.test(tabs) && /aria-current=\{on \? 'page' : undefined\}/.test(tabs), 'desk tabs: a named navigation with the current desk marked');
assert(/desksFor\(/.test(tabs) && /moduleOn\(/.test(tabs) && /if \(desks\.length < 2\) return null/.test(tabs), 'desk tabs: only the desks the role may open, hidden when there is only one');
assert(/\{d\.label\}/.test(tabs), 'desk tabs: every desk is named in words, not just an icon');
assert(!fs.existsSync(path.join(process.cwd(), `${DIR}/billingDeskNav.ts`)), 'the old rail desk group is gone');

// Warnings: no stacked banners in the new look; one "need attention" chip with a tray (the counter-mode banner stays)
for (const [k, f] of Object.entries(WS)) {
  const lines = read(`${DIR}/${f}.tsx`).split('\n');
  const notices = lines.map((l, i) => (l.includes('<HmsNotice') ? i : -1)).filter((i) => i >= 0)
    .filter((i) => !/\{assist && \(/.test(lines[i - 1] || '') && !/<HmsModal/.test(lines.slice(Math.max(0, i - 12), i).join('\n')));
  assert(notices.every((i) => /\{!v2 && /.test(lines[i]) || /\{!v2 && /.test(lines[i - 1] || '')), `${k}: warning banners only in the old look`);
  assert(lines.some((l) => /v2 && <BillingAttention items=\{/.test(l)), `${k}: warnings go to the attention tray in the header`);
}
const tray = read(`${DIR}/BillingAttention.tsx`);
assert(/aria-expanded/.test(tray) && /Escape/.test(tray) && /need attention/.test(tray) && /if \(!items\.length\) return null/.test(tray), 'tray: a chip that opens and closes (Escape), hidden when nothing needs attention');

/* ---------- B8: lists as tables ---------- */
const lists = execSync(`git grep -l "<HmsMasterDetail" -- ${DIR}`, { encoding: 'utf-8' }).trim().split('\n').map((f) => f.replace(/^frontend\//, ''));
assert(lists.length === 34, `34 billing lists (found ${lists.length})`);
for (const f of lists) {
  const s = read(f);
  assert((s.match(/layout="table"/g) || []).length === (s.match(/<HmsMasterDetail/g) || []).length && /tableHeaders=\{/.test(s), `${path.basename(f)}: every list is a table in the new look`);
}

// Staff & credentials (admin > Operations) is the shared staff section: its list is a table in the new look too
const staffSec = read('src/components/staff/StaffRosterSections.tsx');
const credBlock = staffSec.slice(staffSec.indexOf('export const StaffCredentialsSection'), staffSec.indexOf('export const DutySchedulingSection'));
assert(/layout="table"/.test(credBlock) && /tableHeaders=\{\{ title: 'Name · role'/.test(credBlock), 'Staff & credentials: the staff list is a table in the new look');
const staffCalls = (src: string) => [...src.matchAll(/(staffRosterService)\.(\w+)\(/g)].map((m) => m[2]).sort().join(' ');
assert(staffCalls(execSync(`git show ${BASE}:frontend/src/components/staff/StaffRosterSections.tsx`, { encoding: 'utf-8' })) === staffCalls(staffSec), 'Staff & credentials makes the same server calls as before');

/* ---------- safety net: same server calls ---------- */
const calls = (src: string) => [...new Set([...src.matchAll(/\b(billing\w*|api)\.(\w+)\(/g)].map((m) => `${m[1]}.${m[2]}`))].sort().join(' ');
const before = (f: string) => execSync(`git show ${BASE}:frontend/${f}`, { encoding: 'utf-8' });
const changed = execSync(`git diff --name-only --diff-filter=M ${BASE} -- ${DIR}`, { encoding: 'utf-8' }).trim().split('\n').filter((f) => f.endsWith('.tsx')).map((f) => f.replace(/^frontend\//, ''));
for (const f of changed) {
  if (f.endsWith('CashierDeskWorkspace.tsx')) continue;
  // F9 (14 Dec 2026): the tariff screen added one deliberate call, the server's IPD price lines (beds, nursing, rounds)
  const added: Record<string, string[]> = { 'src/pages/billing/admin/AdmTariffsView.tsx': ['billingService.getIpdPriceLines'] };
  const expected = [...new Set([...calls(before(f)).split(' ').filter(Boolean), ...(added[f] || [])])].sort().join(' ');
  assert(expected === calls(read(f)), `${path.basename(f)} makes the same server calls as before`);
}
const cwPath = `${DIR}/cashier/CashierDeskWorkspace.tsx`;
const added = calls(cw).split(' ').filter((c) => !calls(before(cwPath)).split(' ').includes(c));
assert(added.join(' ') === 'billingService.getInvoices', 'cashier workspace: only adds today\'s invoice list it counts stages from');
assert(calls(before(cwPath)).split(' ').every((c) => calls(cw).includes(c)), 'cashier workspace: keeps every call it made');

/* ---------- Step 3 Billing (9 Dec 2026): BL1, BL2, BL3, BL5 ---------- */
// BL1: the receipt is the server's (/invoices/<id>/receipt/); a blank prints as blank, nothing is made up
const blank = R.thermalFromReceipt({ hospital: { name: 'LOTUS CARE', address: '', phone: '', gstin: '' }, invoice: { invoice_number: 'INV-1', total: 100, paid: 100, balance: 0 }, patient: { name: '', uhid: '' }, cashier: { name: '', counter_name: '' }, items: [], payments: [] } as never, 'inv-id', '09/12/2026, 10:00');
const made = JSON.stringify(blank);
for (const fake of ['108 Healthcare', '2847', 'General Patient', 'UHID-GEN', 'Counter 01', 'Cashier Desk', 'Excellence in Patient', 'SLIP-', 'OUTPATIENT'])
  assert(!made.includes(fake), `BL1: a receipt never makes up "${fake}"`);
assert(blank.hospital_name === 'LOTUS CARE' && blank.address === '' && blank.phone === '' && blank.patient_name === '' && blank.counter_name === '', 'BL1: blanks stay blank');
const full = R.thermalFromReceipt({
  hospital: { name: 'LOTUS CARE', address: '1 MG Road', phone: '080 1', gstin: '29ABC' },
  invoice: { invoice_number: 'INV-2', token_slip_number: 'TKN-7', encounter_type: 'OPD', subtotal: 120, discount: 20, tax: 0, total: 100, paid: 60, balance: 40 },
  patient: { name: 'Mira K', uhid: 'UHID-9', gender: 'FEMALE' }, cashier: { name: 'Pooja', counter_name: 'Desk 1' },
  items: [{ description: 'Consultation', qty: 1, total: 100 }], payments: [{ tender_mode: 'CASH', amount: 60, reference: 'R-1' }], verification_qr: 'LOTUS-01|INV-2|UHID-9|100|PAID',
} as never, 'inv-id', 'now');
assert(full.address === '1 MG Road' && full.counter_name === 'Desk 1' && full.cashier_name === 'Pooja' && full.patient_uhid === 'UHID-9' && full.token_slip_number === 'TKN-7', 'BL1: server values are printed as given');
assert(full.balance_due === 40 && full.tender_breakdown?.[0]?.reference === 'R-1' && full.verification_qr === 'LOTUS-01|INV-2|UHID-9|100|PAID', 'BL1: amounts, payment reference and the server QR text are kept');
assert(R.joinPresent(['Phone: ', ''], ['GSTIN: ', '29ABC']) === 'GSTIN: 29ABC' && R.joinPresent(['Phone: ', '']) === '', 'BL1: an empty field prints no label');
const svc = read('src/services/billingService.ts');
assert(!/thermal-receipt/.test(svc) && /thermalFromReceipt\(/.test(svc), 'BL1: the receipt comes from the server receipt, not a path the server does not have');
const rcpt = read(`${DIR}/cashier/CashierReceiptModal.tsx`);
assert(!/\|\| 'M'/.test(rcpt) && !/\|\| '35'/.test(rcpt), 'BL1: the receipt makes up no gender or age');
// BL2: the advance balance is the server ledger's; a failure is said, not shown as 0
assert(!/advance-ledger/.test(svc) && /\/billing\/patients\/\$\{[^}]+\}\/ledger\//.test(svc) && /available_deposit_balance/.test(svc), 'BL2: the advance balance is read from the patient ledger');
const settle = read(`${DIR}/cashier/MultiTenderSettlementModal.tsx`);
assert(/depositError/.test(settle) && !/fallback 0/.test(settle), 'BL2: an advance balance that cannot load is shown as such, not as 0');
// BL3: no target until the hospital sets one
assert(R.hasDailyTarget(25000) && !R.hasDailyTarget(0) && !R.hasDailyTarget(Number.NaN), 'BL3: a target is shown only when one is set');
for (const f of [`${DIR}/admin/AdmOverviewView.tsx`, `${DIR}/admin/BillingAdminDeskWorkspace.tsx`]) assert(/hasDailyTarget\(/.test(read(f)), `BL3: ${path.basename(f)} shows the target only when one is set`);
// BL5: the two old screens nothing opens are gone
for (const f of ['BillingDashboard.tsx', 'cashier/CashierWorkspace.tsx']) assert(!fs.existsSync(`${DIR}/${f}`), `BL5: ${f} deleted`);


/* ---------- D8 (12 Dec 2026): the unused old receipt pop-up is gone (receipts print from the server's receipt) ---------- */
assert(!fs.existsSync('src/pages/billing/cashier/PrintableReceiptModal.tsx'), 'D8: the unused PrintableReceiptModal is deleted');

/* ---------- F6 (14 Dec 2026): the cashier can open the counter in the new look ---------- */
// The counter panel (Open counter, Submit closing) lives in the table's side panel, which the new look shows only for a
// chosen row; a closed counter (or a new shift) has no rows, so the panel stands on its own above the register then.
{
  const shiftView = read('src/pages/billing/cashier/CashierShiftView.tsx');
  assert(/const v2 = useUiPrefs\(\)\.theme === 'v2'/.test(shiftView), 'F6: the shift page knows which look is on');
  assert(/const panelAlone = v2 && pill === 'register' && !loading && \(!isOpen \|\| rows\.length === 0\)/.test(shiftView),
    'F6: closed counter or empty shift: the counter panel shows without choosing a row');
  assert(shiftView.includes('{panelAlone && (') && shiftView.indexOf('{panelAlone && (') < shiftView.indexOf('<HmsMasterDetail'),
    'F6: the standalone counter panel sits above the register');
}

{
  // F8 (14 Dec 2026): the counter is run from the header chip; the closed page drops the counter list (the Open window lists them)
  const shiftView = read('src/pages/billing/cashier/CashierShiftView.tsx');
  const desk = read('src/pages/billing/cashier/CashierDeskWorkspace.tsx');
  assert(/actionRequest\?: 'open' \| 'pickup' \| null/.test(shiftView), 'F8: the shift page takes an open or pickup request from the header');
  assert(/\{!v2 && \(\s*<HmsSection title="Counters">/.test(shiftView), 'F8: the new look drops the counter list from the closed page');
  assert(desk.includes("'Counter closed · Open'"), 'F8: a closed counter chip says it opens the counter');
  assert(/setShiftAction\('open'\)/.test(desk) && /setShiftAction\('pickup'\)/.test(desk), 'F8: the chip opens the counter or asks for a pickup');
  assert(desk.includes('aria-label="Counter actions"') && ['Submit closing', 'Request pickup', 'View shift register'].every((l) => desk.includes(`>${l}<`) || desk.includes(`'${l}'`)), 'F8: the open counter chip has a menu with closing, pickup and the register');
}
{
  // F9 + F14 (14 Dec 2026): the IPD price list (beds, nursing care, rounds) comes from the server; Billing sees what is missing
  const tv = read('src/pages/billing/admin/AdmTariffsView.tsx');
  const bs = read('src/services/billingService.ts');
  assert(/getIpdPriceLines\(\)[^{]*\{\s*const res = await api\.get\('\/billing\/tariffs\/ipd-price-lines'\)/.test(bs), 'F9: the service reads the IPD price lines from the server');
  assert(!/const BED_TARIFFS = \[/.test(tv) && /billingService\.getIpdPriceLines\(\)/.test(tv), 'F9: the bed / IPD price dropdown is the server list, not a copy in the screen');
  assert(/<optgroup label="Beds">/.test(tv) && /<optgroup label="Daily care">/.test(tv), 'F14: nursing care and rounds are priced from the same list as beds');
  assert(/const missingIpd = ipdLines\.filter\(\(l\) => l\.price == null && l\.beds_in_use > 0\)/.test(tv), 'F9: Billing is told which IPD prices are missing for beds in use');
  // F15 (14 Dec 2026): a daily-care line can be "Not charged" (₹0 with a reason); beds never
  assert(tv.includes('What are you adding?') && />\s*A service\s*</.test(tv) && />\s*An IPD bed or daily charge\s*</.test(tv), 'F15: the Add form asks whether it is a service or an IPD charge');
  assert(tv.includes('Charge patients for this?') && tv.includes('Yes, per day') && tv.includes('No, not charged'), 'F15: daily care asks whether patients are charged');
  assert(/const careNo = .*kind === 'CARE'.*charge === 'no'/.test(tv) && tv.includes("'Save as not charged'"), 'F15: "No" saves the care line as not charged (beds never)');
  assert(/careNo \? 0 : parseFloat\(add\.price\)/.test(tv), 'F15: not charged is saved at ₹0');
  assert(/const ipdState = \(l: IpdPriceLine\)/.test(tv) && tv.includes("'Not charged'") && tv.includes("'Not set'"), 'F15: IPD lines show their price, Not charged or Not set');
  assert(/const pickIpd = \([\s\S]{0,200}if \(t\) \{\s*setAdd\(null\);\s*setEdit\(editOf\(t\)\)/.test(tv), 'F15: picking a line already decided opens its Edit price instead of a duplicate add');
  assert(/>\s*Set price\s*</.test(tv) && tv.includes(`{"Don't charge"}`), 'F15: an undecided line\'s panel has Set price and Don\'t charge');
  // F15b (14 Dec 2026): no banner on the page; the Add button turns amber with a count and the warning is in the popup
  assert(!/missingIpd\.map\(/.test(tv) && !tv.includes('IPD charges not decided for beds in use'), 'F15b: no warning banner on the page');
  assert(/const openAdd = \(\) => \(missingIpd\[0\] \? pickIpd\(missingIpd\[0\]\) : setAdd\(blankAdd\(\)\)\)/.test(tv) && /onClick=\{openAdd\}/.test(tv), 'F15b: Add opens the first undecided IPD line, else the service form');
  assert(/var\(--st-waiting-bg\)/.test(tv) && /missingIpd\.length \? ` · \$\{missingIpd\.length\}` : ''/.test(tv), 'F15b: the Add button turns amber with the count');
  assert(/add\.kind === 'ipd' && missingIpd\.length > 0 && \(\s*<div[^>]*>\s*<HmsNotice tone="amber">/.test(tv) && tv.includes('not decided'), 'F15b: the warning is shown inside the popup');
  assert(tv.includes("'Start charging'"), 'F15: a not-charged line can start charging again');
  assert(/key: `n:\$\{l\.code\}`/.test(tv), 'F15: undecided IPD lines are listed in the price list as Not set');
}
console.log('\n✅ billing redesign OK');
