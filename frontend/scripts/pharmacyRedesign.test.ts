// Pharmacy redesign (docs/HEALTHRAY_GAP.md section 21). Phase P0: the largest files are split into smaller files with
// no change in behaviour — the same server calls and exports, and the same screens (every tab was rendered before and
// after the split and the HTML compared).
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
const ROOT = 'src/pages/pharmacy';
const BASE = '78bae28';
const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf-8');
const before = (f: string) => { try { return execSync(`git show ${BASE}:frontend/${f}`, { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'ignore'] }); } catch { return ''; } };
const filesIn = (dir: string): string[] => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.tsx?$/.test(f)).map((f) => `${dir}/${f}`) : []);
const lines = (f: string) => read(f).split('\n').length;
/** every server call (service method or api verb) a set of sources makes */
const calls = (...srcs: string[]) => [...new Set(srcs.flatMap((s) => [...s.matchAll(/\b(pharmacy\w*Service|api)\.(\w+)\(/g)].map((m) => `${m[1]}.${m[2]}`)))].sort().join(' ');
const exportsOf = (s: string) => [...s.matchAll(/^export (?:const|interface|default|function|type) (\w+)/gm)].map((m) => m[1]);
const exportLines = (s: string) => s.split('\n').filter((l) => l.startsWith('export')).join('\n');

console.log('🧪 PHARMACY REDESIGN\n');

/* ---------- P0: the largest files split into a state hook and section files ---------- */
const SPLITS: { label: string; main: string; dir: string; hook: string; hookMax?: number; dropped?: string[] }[] = [
  { label: 'OPD counter', main: 'pharmacist/OPDPharmacistWorkspace.tsx', dir: 'pharmacist/opd', hook: 'useOpdWorkspace.tsx', hookMax: 1300 },
  { label: 'IPD ward supply', main: 'pharmacist/IPDPharmacistWorkspace.tsx', dir: 'pharmacist/ipd', hook: 'useIpdWorkspace.tsx' },
  { label: 'pharmacist workspace', main: 'pharmacist/UnifiedPharmacistWorkspace.tsx', dir: 'pharmacist/unified', hook: 'useUnifiedWorkspace.tsx' },
  { label: 'OTC sale', main: 'pharmacist/NewOTCSalePage.tsx', dir: 'pharmacist/otc', hook: 'useOtcSale.tsx' },
  { label: 'controlled-drug register', main: 'controlled/ControlledDrugRegisterWorkspace.tsx', dir: 'controlled/register', hook: 'useCdRegister.tsx' },
  // 9 Dec 2026 (gap §30.5 P4): the two admin lists with no server route are no longer asked for
  { label: 'pharmacy admin', main: 'admin/PharmacyAdminWorkspace.tsx', dir: 'admin/workspace', hook: 'usePharmacyAdmin.tsx', dropped: ['pharmacyAdminService.getControlledDrugMonitoring', 'pharmacyAdminService.getReports'] },
  { label: 'admin staff pop-up', main: 'admin/PharmacyStaffModal.tsx', dir: 'admin/staff', hook: 'useStaffForm.tsx' },
];
for (const sp of SPLITS) {
  const main = `${ROOT}/${sp.main}`;
  const dir = `${ROOT}/${sp.dir}`;
  const files = [main, ...filesIn(dir)];
  assert(lines(main) < 300, `${sp.label}: the workspace file is small (state and sections live under ${sp.dir}/)`);
  assert(files.every((f) => lines(f) < (f.endsWith(sp.hook) ? sp.hookMax || 800 : 800)), `${sp.label}: every file is under 800 lines (state hook under ${sp.hookMax || 800})`);
  assert(calls(before(main)).split(' ').filter((c) => !sp.dropped?.includes(c)).join(' ') === calls(...files.map(read)), `${sp.label}: the same server calls as before${sp.dropped ? ' (less the ones dropped on purpose)' : ''}`);
  const missing = exportsOf(before(main)).filter((n) => !new RegExp(`\\b${n}\\b`).test(exportLines(read(main))));
  assert(missing.length === 0, `${sp.label}: keeps every export${missing.length ? ` (missing ${missing.join(', ')})` : ''}`);
  // the state hook always hands back its state: an early `return` (e.g. "closed: return null") belongs in the component
  const hookSrc = read(`${dir}/${sp.hook}`);
  assert((hookSrc.match(/^ {2}return\b/gm) || []).length === 1 && !/^ {2}if \(.*\) return\b/m.test(hookSrc), `${sp.label}: the state hook has no early return`);
  const hooked = filesIn(dir).filter((f) => !f.endsWith(sp.hook) && /\buse[A-Z]\w*\(/.test(read(f)));
  assert(hooked.length === 0, `${sp.label}: no hooks outside the state hook${hooked.length ? ` (${hooked.join(', ')})` : ''}`);
}

/* ---------- P1: new-look shell for the pharmacist workspace (rail, one header row, attention tray, no KPI cards) ---------- */
const rules = await import('../src/pages/pharmacy/pharmacist/pharmacyRules');
const { NAV_GROUPS } = await import('../src/pages/pharmacy/pharmacist/unified/unifiedShared');
const { PHARMACY_PAGES, PHARMACY_PAGE_TITLE, pharmacyPageOf, pharmacyFirstModule, pharmacySubTabs, pharmacyPageCount, pharmacyAttention } = rules;
const oldModules = NAV_GROUPS.flatMap((g) => g.items.map((i) => i.key));
assert(PHARMACY_PAGES[0] === 'rx' && PHARMACY_PAGES[1] === 'ward', 'rail: Prescriptions is Alt+1 and Ward supply Alt+2, as before');
assert(oldModules.every((m) => PHARMACY_PAGES.filter((p) => pharmacySubTabs(p).some((t) => t.key === m) || pharmacyFirstModule(p) === m).length === 1), 'rail: every old menu page lives on exactly one rail page (nothing lost)');
assert(oldModules.every((m) => pharmacyPageOf(m) !== undefined && (pharmacyFirstModule(pharmacyPageOf(m)) === m || pharmacySubTabs(pharmacyPageOf(m)).some((t) => t.key === m))), 'rail: each old page opens under its own rail page');
assert(pharmacyPageOf('opd-done') === 'rx' && pharmacyPageOf('ipd-emergency') === 'ward' && pharmacyPageOf('dept-requisitions') === 'stock' && pharmacyPageOf('controlled-drugs') === 'cd', 'rail: completed today sits with prescriptions, STAT with ward supply, requisitions with stock');
assert(pharmacyPageOf('nonsense') === 'rx', 'rail: an unknown ?tab= opens Prescriptions');
assert(pharmacyFirstModule('rx') === 'opd-queue' && pharmacyFirstModule('ward') === 'ipd-requests' && pharmacyFirstModule('otc') === 'opd-otc', 'rail: each page opens on its first section');
assert(pharmacySubTabs('otc').length === 0 && pharmacySubTabs('rx').map((t) => t.key).join() === 'opd-queue,opd-done', 'sub-tabs only where a page has more than one section');
assert(PHARMACY_PAGES.every((p) => !!PHARMACY_PAGE_TITLE[p]), 'every rail page has a title');
const opd0 = { pending_verification: 0, dispensed_today: 0, stat_count: 0, otc_sales_today: 0, otc_revenue_today: 0, pending_returns: 0, refund_requests_due: 0, refund_amount_due: 0, cd_entries_today: 0, cd_overrides_today: 0 };
const ipd0 = { open_requests: 0, wards_count: 0, pending_issues: 0, awaiting_stock: 0, issued_today: 0, units_issued_today: 0, emergency_requests: 0, oldest_stat_wait: 0, ward_returns_count: 0 };
assert(pharmacyPageCount('rx', null, null).count === undefined, 'rail counts: none while the figures have not loaded (no made-up numbers)');
const rxCount = pharmacyPageCount('rx', { ...opd0, pending_verification: 7, stat_count: 2 }, ipd0);
assert(rxCount.count === 7 && rxCount.alert === true, 'rail counts: prescriptions waiting, red when one is STAT');
const wardCount = pharmacyPageCount('ward', opd0, { ...ipd0, open_requests: 3, pending_issues: 2 });
assert(wardCount.count === 5 && !wardCount.alert, 'rail counts: ward requests open + waiting to issue');
assert(pharmacyPageCount('ward', opd0, { ...ipd0, emergency_requests: 1 }).alert === true, 'rail counts: ward supply red when an emergency request waits');
assert(pharmacyPageCount('returns', { ...opd0, pending_returns: 4 }, ipd0).count === 4, 'rail counts: returns waiting for inspection');
assert(pharmacyAttention({ opd: opd0, ipd: ipd0, ipdOn: true }).length === 0, 'attention: nothing to show, no chip');
assert(pharmacyAttention({ opd: null, ipd: null, ipdOn: true }).length === 0, 'attention: nothing while the figures have not loaded');
const att = pharmacyAttention({ opd: { ...opd0, stat_count: 2, pending_returns: 1, refund_requests_due: 1, refund_amount_due: 250 }, ipd: { ...ipd0, emergency_requests: 3 }, ipdOn: true });
assert(att.map((a) => `${a.key}:${a.tone}:${a.go}`).join() === 'stat:red:stat,ward-emergency:red:ipd-emergency,returns:amber:opd-returns,refunds:amber:opd-returns', 'attention: STAT and emergency ward requests first (red), then returns and refunds (amber), each opening its page');
assert(/2 STAT/.test(att[0].text) && /3 emergency/.test(att[1].text) && /₹250/.test(att[3].text), 'attention: the wording carries the counts and the refund amount');
assert(/₹28\.80/.test(pharmacyAttention({ opd: { ...opd0, refund_requests_due: 1, refund_amount_due: 28.8 }, ipd: ipd0, ipdOn: true })[0].text), 'attention: money shows with two decimals (₹28.80)');
assert(pharmacySubTabs('ward', opd0, { ...ipd0, open_requests: 1 }).map((t) => t.count ?? '-').join() === '1,-,-,-,-', 'sub-tabs: a count only when something waits (no 0 badges)');
assert(!pharmacyAttention({ opd: opd0, ipd: { ...ipd0, emergency_requests: 3 }, ipdOn: false }).length, 'attention: no ward items when the hospital has no IPD module');

const U = `${ROOT}/pharmacist`;
const mainSrc = read(`${U}/UnifiedPharmacistWorkspace.tsx`);
const shellSrc = read(`${U}/unified/UnifiedShellV2.tsx`);
const hookSrcU = read(`${U}/unified/useUnifiedWorkspace.tsx`);
assert(/useUiPrefs\(\)\.theme === 'v2'/.test(mainSrc) && /if \(v2\)[\s\S]*<UnifiedShellV2 w=\{w\}/.test(mainSrc), 'new look: the workspace opens the new shell');
assert(/<UnifiedSidebar w=\{w\} \/>/.test(mainSrc) && /<UnifiedTopBar w=\{w\} \/>/.test(mainSrc) && /<UnifiedHeaderBanner w=\{w\} \/>/.test(mainSrc) && /<UnifiedKpiRow w=\{w\} \/>/.test(mainSrc), 'old look: sidebar, top bar, banner and KPI cards stay');
assert((mainSrc.match(/<UnifiedContent w=\{w\} \/>/g) || []).length === 2, 'both looks show the same pages (one content component)');
assert(/<HmsShell\b/.test(shellSrc) && /module: 'IPD'/.test(shellSrc), 'new look: HmsShell rail; Ward supply hidden without the IPD module');
assert(!/UnifiedKpiRow|UnifiedHeaderBanner|UnifiedSidebar|UnifiedTopBar/.test(shellSrc), 'new look: no KPI cards, banner or old menu');
assert(/label: 'Dispense'[^}]*onClick: handleGlobalCallNext[^}]*primary: true/.test(shellSrc), 'new look: the main button Dispense is the old Call next (same server call, STAT first)');
assert(/label: 'New OTC sale'[^}]*handleOpenNewOtcSale/.test(shellSrc) && /label: 'Search stock'[^}]*handleOpenStockSearch/.test(shellSrc), 'new look: New OTC sale and Search stock stay in the header');
assert(!/altShortcuts=\{[^}]*Key[NSO]/.test(shellSrc), 'new look: Alt+N/S/O stay with the workspace (not registered twice)');
assert(/Alt\+N or F2/.test(shellSrc), 'new look: the shortcut list names Alt+N / F2');
assert(/setDrawerSignal/.test(shellSrc) && /isOpdModule &&/.test(shellSrc), 'new look: the counter drawer chip stays on the OPD pages');
assert(/<BillingAttention items=/.test(shellSrc), 'new look: one attention chip instead of KPI cards');
assert(/<HmsSubTabs\b/.test(shellSrc), 'new look: sections of a rail page as sub-tabs');
assert(/!railNav && e\.altKey && e\.key === '1'/.test(hookSrcU) && /!railNav && e\.altKey && e\.key === '2'/.test(hookSrcU), 'new look: Alt+1/Alt+2 come from the rail (the old handler runs only in the old look)');

/* ---------- P2: prescription queue — stage chips, table, side panel with Check → Pay → Give ---------- */
const { RX_CHIPS, RX_CHIP_LABEL, RX_STATUS, rxStatus, rxInChip, rxRows, rxWait, localDay } = rules;
assert(RX_CHIPS.map((c) => RX_CHIP_LABEL[c]).join(' · ') === 'All · New · Billed · Dispensed · On hold', 'queue chips: All · New · Billed · Dispensed · On hold');
const o = (status: string, extra: Record<string, unknown> = {}) => ({ id: Math.random().toString(36).slice(2), status, payment_status: 'UNPAID', step: 1, dispensed_at: null, patient: 'p1', created_at: '2026-12-04T09:00:00', ...extra });
assert(rxStatus(o('PENDING')) === 'new' && rxStatus(o('UNDER_REVIEW')) === 'checking', 'status: a new prescription, then "being checked" once a pharmacist opens it');
assert(rxStatus(o('UNDER_REVIEW', { step: 3 })) === 'awaiting-payment' && rxStatus(o('UNDER_REVIEW', { step: 4, payment_status: 'PAID' })) === 'to-give' && rxStatus(o('UNDER_REVIEW', { step: 5 })) === 'to-give', 'status: past the check it waits for payment; paid (or at the give steps) it is to give');
assert(rxStatus(o('UNDER_REVIEW', { step: 2, payment_status: 'PAID' })) === 'checking', 'status: paid at reception but not yet checked is still being checked');
assert(rxStatus(o('PARTIALLY_DISPENSED')) === 'partly-given' && rxStatus(o('DISPENSED')) === 'dispensed' && rxStatus(o('AWAITING_STOCK')) === 'hold' && rxStatus(o('PURCHASED_OUTSIDE')) === 'outside' && rxStatus(o('CANCELLED')) === 'cancelled', 'status: partly given, dispensed, on hold, bought outside, cancelled');
assert(Object.values(RX_STATUS).every((s) => s.label && s.state), 'every status has a label and a colour');
const TODAY = localDay(new Date().toISOString());
const yesterday = new Date(Date.now() - 86400000).toISOString();
assert(rxInChip('new', o('PENDING'), TODAY) && rxInChip('new', o('UNDER_REVIEW'), TODAY) && !rxInChip('new', o('UNDER_REVIEW', { step: 3 }), TODAY), 'chip New: new and being checked');
assert(['awaiting-payment', 'to-give', 'partly-given'].every((s) => rxInChip('billed', s === 'partly-given' ? o('PARTIALLY_DISPENSED') : o('UNDER_REVIEW', { step: s === 'to-give' ? 5 : 3 }), TODAY)), 'chip Billed: awaiting payment, paid to give and partly given');
assert(rxInChip('dispensed', o('DISPENSED', { dispensed_at: new Date().toISOString() }), TODAY) && !rxInChip('dispensed', o('DISPENSED', { dispensed_at: yesterday }), TODAY), 'chip Dispensed: today only (older ones stay under All)');
assert(rxInChip('hold', o('AWAITING_STOCK'), TODAY) && !rxInChip('new', o('PURCHASED_OUTSIDE'), TODAY) && rxInChip('all', o('PURCHASED_OUTSIDE'), TODAY), 'chip On hold; bought-outside and cancelled only under All');
const a1 = o('PENDING', { patient: 'A' }), a2 = o('PENDING', { patient: 'A' }), b1 = o('PENDING', { patient: 'B' });
assert(rxRows([a1, b1, a2], {}).map((r) => `${r.order.patient}:${r.more}:${r.first}`).join() === 'A:1:true,B:0:true', 'table: one row per patient, the others folded under "+1 more"');
assert(rxRows([a1, b1, a2], { A: true }).map((r) => `${r.order.id === a2.id ? 'a2' : r.order.patient}:${r.first}`).join() === 'A:true,B:true,a2:false', 'table: "+1 more" opens the patient\'s other prescriptions');
const t0 = new Date('2026-12-04T10:00:00').getTime();
assert(rxWait('2026-12-04T09:48:00', t0) === '12 min' && rxWait('2026-12-04T07:00:00', t0) === '3 h' && rxWait('2026-12-01T10:00:00', t0) === '3 d' && rxWait('2026-12-04T10:00:00', t0) === '0 min', 'table: waiting time in min, h or d');

const O = `${ROOT}/pharmacist/opd`;
const tabSrc = read(`${O}/OpdQueueTab.tsx`);
const qv2 = fs.existsSync(`${O}/OpdQueueV2.tsx`) ? read(`${O}/OpdQueueV2.tsx`) : '';
const panelSrc = read(`${O}/OpdQueuePanel.tsx`);
const opdHook = read(`${O}/useOpdWorkspace.tsx`);
assert(/const v2 = useUiPrefs\(\)\.theme === 'v2' && isEmbedded/.test(opdHook) && /\[rxChip, setRxChip\] = useState/.test(opdHook), 'new look: the counter knows the look (inside the pharmacist workspace) and keeps the chip');
assert(/v2 \? <OpdQueueV2 w=\{w\} \/>/.test(tabSrc) && /<OpdQueueList w=\{w\} \/>/.test(tabSrc) && /<OpdQueuePanel w=\{w\} \/>/.test(tabSrc), 'queue: new look = chips + table + panel; old look keeps its list');
assert(/<HmsCountChips\b/.test(qv2) && /<HmsTable\b/.test(qv2) && /<OpdQueuePanel w=\{w\} \/>/.test(qv2), 'new look: stage chips, a table and the same side panel');
assert(/id="rx-queue-search"/.test(qv2) && /data-hms-search/.test(qv2), 'new look: the same search box ("/" focuses it)');
assert(['verify', 'dispensing', 'partially_dispensed', 'stat', 'cd', 'expired'].every((k) => qv2.includes(`value="${k}"`)), 'new look: "More filters" keeps every other filter (being checked, paid to give, partly given, STAT, controlled, not collected)');
assert(/r\.order\.id !== activeOrder\?\.id\) handleOpenOrder\(r\.order\)/.test(qv2), 'new look: clicking a row opens it (claims a new one, as before); it never runs a step by accident');
assert(!/'Continue' : 'Open'/.test(qv2) && ['handleStep1Verify', 'handleStep2Continue', 'handleStep3Continue', 'handleStep4Continue', 'handleStep5Continue', 'handleStep6Continue', 'handleDispenseAndComplete'].every((h) => panelSrc.includes(h)), 'new look: no step button in the list; each step runs from the panel\'s own button, as before');
assert(/key: 'patient'[\s\S]*priority === 'STAT'[\s\S]*key: 'medicines'/.test(qv2) && !/key: 'priority'/.test(qv2), 'new look: STAT / urgent sits next to the name (no separate priority column), so the table fits beside the panel at 1366');
assert(/setExpandedPatients/.test(qv2), 'new look: "+N more" for a patient\'s other prescriptions');
assert(!/handleCallNext|Call Next/.test(qv2), 'new look: no second Call Next (the header Dispense does it)');
assert(/w\.v2 \?/.test(panelSrc) && panelSrc.includes('{w.v2 ? (') && /Find a substitute/.test(panelSrc.slice(panelSrc.indexOf('{w.v2 ? ('), panelSrc.indexOf(') : (', panelSrc.indexOf('{w.v2 ? (')))) && /aria-label="Prescription steps"/.test(panelSrc), 'side panel: new-look header with the Check → Pay → Give step bar and Find a substitute');
assert((panelSrc.match(/<OpdStep(Verify|Safety|PaySource|Payment|Pick|Counsel|Dispense) w=\{w\} \/>/g) || []).length === 7, 'side panel: all seven steps stay');

/* ---------- P3: medicine items with expiry pills, and the bill print ---------- */
const { EXPIRY_SOON_DAYS, expiryState, expiryLabel, stockState } = rules;
assert(EXPIRY_SOON_DAYS === 90, 'expiry: amber inside 90 days');
assert(expiryState('2026-12-01', '2026-12-05') === 'expired' && expiryState('2026-12-05', '2026-12-05') === 'soon', 'expiry: past = expired (red); expiring today is still usable, amber');
assert(expiryState('2027-03-05', '2026-12-05') === 'soon' && expiryState('2027-03-06', '2026-12-05') === 'ok', 'expiry: 90 days ahead amber, 91 green');
assert(expiryState(null, '2026-12-05') === 'none' && expiryState('', '2026-12-05') === 'none' && expiryState('not a date', '2026-12-05') === 'none', 'expiry: no batch / no date says so (no made-up date)');
assert(expiryLabel('2027-03-12') === '12 Mar 2027' && expiryLabel(null) === '', 'expiry: shown as 12 Mar 2027');
assert(stockState(undefined, 5) === null && stockState(0, 5)?.state === 'out' && stockState(3, 5)?.state === 'low' && stockState(10, 5)?.state === 'ok' && stockState(10, 5)?.label === 'In stock · 10', 'stock: out (red), less than needed (amber), in stock with the real count; nothing when the server did not say');

const { buildPharmacyBillHtml, billLines } = await import('../src/pages/pharmacy/pharmacist/pharmacyBill');
const billRows = billLines([
  { medicine_name: 'Paracetamol 500 mg', batch_number: 'B1', expiry_date: '2027-03-12', dispensed_quantity: 10, prescribed_quantity: 10, unit_price: '2.50' },
  { medicine_name: 'Not given', batch_number: null, expiry_date: null, dispensed_quantity: 0, prescribed_quantity: 5, unit_price: 9 },
  { medicine_name: '<script>x</script>', batch_number: 'B2', expiry_date: null, dispensed_quantity: 1, prescribed_quantity: 1, unit_price: 100 },
] as never);
assert(billRows.length === 2 && billRows[0].amount === 25 && billRows[1].amount === 100, 'bill: only what was given, quantity × rate');
const bill = buildPharmacyBillHtml({ hospital: 'Test Hospital', title: 'Tax invoice', number: 'INV-1', when: '05 Dec 2026, 10:00', patient: 'Asha Rao', uhid: 'UHID-1', doctor: 'Dr X', pharmacist: 'Pooja Shah', lines: billRows, payment: [['Paid by', 'CASH'], ['Change', '₹0.00']] });
assert(bill.includes('Paracetamol 500 mg') && bill.includes('B1') && bill.includes('12 Mar 2027') && bill.includes('₹125.00') && bill.includes('INV-1') && bill.includes('Pooja Shah') && bill.includes('Paid by'), 'bill: medicines, batch, expiry, total, number, pharmacist and payment');
assert(!bill.includes('<script>x') && bill.includes('&lt;script&gt;'), 'bill: names are escaped');
assert(/window\.print\(\)/.test(bill) && !/Arjun Varma|DL-8812|Counter 2/.test(bill), 'bill: prints itself; no fixed pharmacist or counter');

const checkSrc = read(`${O}/OpdStepsCheck.tsx`);
const giveSrc = read(`${O}/OpdStepsGive.tsx`);
const itemsV2 = fs.existsSync(`${O}/OpdItemsV2.tsx`) ? read(`${O}/OpdItemsV2.tsx`) : '';
const modalsSrc = read(`${O}/OpdModals.tsx`);
assert(/w\.v2 \? <OpdRxItemsV2 w=\{w\} \/>/.test(checkSrc) && /'B-ACTIVE-24'/.test(checkSrc), 'check step: new look = medicines table; old look unchanged');
assert(['handleToggleDispenseItem', 'setSubstituting', 'setQty', 'qtyOf', 'owedOf', 'Give another brand', 'billableTotal'].every((k) => itemsV2.includes(k)), 'medicines table: partial selection, Give another brand, quantity −/+ and the selected total all stay');
assert(/<ExpiryPill\b/.test(itemsV2) && /<StockPill\b/.test(itemsV2) && !/B-ACTIVE-24|2027-08|>\s*In stock\s*</.test(itemsV2), 'medicines table: real batch, expiry pill and stock (no made-up batch, date or "In stock")');
assert(/w\.v2 \? <OpdPickItemsV2 w=\{w\} \/>/.test(giveSrc) && /setPickedLines/.test(itemsV2), 'pick step: the same rows with expiry pills, ticking each pack picked');
assert(/\[receiptOrder, setReceiptOrder\] = useState/.test(opdHook) && /setReceiptOrder\(dispensed\)/.test(opdHook), 'bill: keeps the dispensed prescription (the list reloads after dispensing)');
assert(/if \(w\.v2 && receiptModalOpen && completedReceiptData\) return <OpdBillModalV2 w=\{w\} \/>/.test(modalsSrc) && /given\.map/.test(modalsSrc) && /printPharmacyBill\(/.test(modalsSrc) && !/OpdBillModalV2[\s\S]*window\.print\(\)[\s\S]*export const OpdReceiptModal/.test(modalsSrc) && /Print bill/.test(modalsSrc), 'bill pop-up: new look lists the medicines and prints only the bill');

const opdMain = read(`${ROOT}/pharmacist/OPDPharmacistWorkspace.tsx`);
assert(/notification && !v2 &&/.test(opdMain) && (opdMain.match(/notification && \(/g) || []).length === 1, 'new look: each message shows once (the old look drew it twice)');

/* ---------- P4: IPD ward supply — table with status pills, filter chips, side panel ---------- */
const { WARD_STATUS, wardStatus, PENDING_CHIP_LABEL, RETURN_STATUS, returnStatus, wardOptions, wardWait } = rules;
const wr = (extra: Record<string, unknown> = {}) => ({ id: 'r', status: 'PENDING', step: 1, is_cancelled: false, hold_reason: '', any_shortage: false, ward: 'ICU', ...extra }) as never;
assert(wardStatus(wr()) === 'review' && wardStatus(wr({ step: 2 })) === 'allocated' && wardStatus(wr({ step: 3 })) === 'pickup' && wardStatus(wr({ step: 4 })) === 'pickup', 'ward status: to review, stock allocated, ready for pickup (same as the old "Waiting to issue" pills)');
assert(wardStatus(wr({ status: 'DISPENSED', any_shortage: true })) === 'issued' && wardStatus(wr({ any_shortage: true, step: 3 })) === 'partly', 'ward status: issued wins; a shortage is "partly issued", as before');
assert(wardStatus(wr({ is_cancelled: true, status: 'DISPENSED' })) === 'cancelled' && wardStatus(wr({ hold_reason: 'query', step: 2 })) === 'hold', 'ward status: cancelled and on hold (the old list showed these as Review / Allocated)');
assert(Object.values(WARD_STATUS).every((s) => s.label && s.state), 'every ward status has a label and a colour');
assert(PENDING_CHIP_LABEL['All Pending'] === 'All' && Object.keys(PENDING_CHIP_LABEL).join() === 'All Pending,Reviewing,Allocated,Awaiting Pickup,Issued,Partially Issued', 'waiting-to-issue chips keep the old filter values (the server filters on them)');
assert(returnStatus('Requested').state === 'waiting' && returnStatus('Received').state === 'engaged' && returnStatus('Credited').state === 'done' && returnStatus('Quarantined').state === 'danger' && returnStatus('Something new').label === 'Something new', 'return status: sent by ward, received, credited, quarantined; unknown shown as it is');
assert(wardOptions([wr({ ward: 'ICU' }), wr({ ward: 'Ward 2A' }), wr({ ward: 'ICU' })] as never, 'All').join() === 'All,ICU,Ward 2A' && wardOptions([] as never, 'HDU').join() === 'All,HDU', 'ward filter: only wards that have requests (no made-up ward list), and the chosen ward stays');
assert(wardWait(12) === '12 min' && wardWait(1124) === '18 h' && wardWait(90720) === '63 d' && wardWait(-1) === '0 min', 'waiting time: min, h or d, the same in the table and the panel');

const I = `${ROOT}/pharmacist/ipd`;
const ipdHook = read(`${I}/useIpdWorkspace.tsx`);
const ipdMain = read(`${ROOT}/pharmacist/IPDPharmacistWorkspace.tsx`);
const ipdV2 = fs.existsSync(`${I}/IpdListV2.tsx`) ? read(`${I}/IpdListV2.tsx`) : '';
const ipdPanel = read(`${I}/IpdPanel.tsx`);
assert(/const v2 = useUiPrefs\(\)\.theme === 'v2' && isEmbedded/.test(ipdHook) && /\bv2,/.test(ipdHook), 'new look: ward supply knows the look (inside the pharmacist workspace)');
assert(/w\.v2 \? <IpdListV2 w=\{w\} \/> : <IpdList w=\{w\} \/>/.test(ipdMain), 'ward supply: new look = table; old look keeps its card list');
assert(/<HmsTable\b/.test(ipdV2) && /<HmsCountChips\b/.test(ipdV2) && /<HmsStatusPill\b/.test(ipdV2), 'new look: table with status pills and filter chips');
assert(/setCompletedOrder\(null\);\s*setSelectedOrderId\(r\.id\)/.test(ipdV2) && /setSelectedReturnId\(r\.id\)/.test(ipdV2), 'new look: clicking a row selects it, exactly as the old list (nothing is saved)');
assert(/setPendingStatusFilter/.test(ipdV2) && /setReturnClassificationFilter/.test(ipdV2) && /WARD_RETURN_CLASSIFICATIONS/.test(ipdV2) && /setSelectedWard/.test(ipdV2) && /setSearchQuery/.test(ipdV2), 'new look: search, ward, waiting-to-issue status and return reason filters all stay');
assert(/wardOptions\(/.test(ipdV2) && !/'Ward 4B'|'Ward 3C'/.test(ipdV2), 'new look: ward filter lists real wards only');
assert(/has_cd/.test(ipdV2) && /has_cold_chain/.test(ipdV2) && /allergy_conflict/.test(ipdV2) && /wait_minutes/.test(ipdV2) && /total_refund_amount/.test(ipdV2), 'new look: CD, cold chain, allergy, waiting time and credit amount stay in the table');
assert(!/handleCallNext|Call Next/.test(ipdV2), 'new look: no second Call Next in the list (the header Dispense does it)');
assert(/r\.status !== 'DISPENSED' && !r\.is_cancelled && <span title="Waiting/.test(ipdV2), 'new look: waiting time only while a request is open (not on issued or cancelled ones)');
const panelV2 = ipdPanel.slice(ipdPanel.indexOf('{w.v2 ? ('), ipdPanel.indexOf(') : (', ipdPanel.indexOf('{w.v2 ? (')));
assert(panelV2.length > 0 && /aria-label="Ward issue steps"/.test(panelV2) && /STAT Fast-Track/.test(panelV2) && !/handleCallNext/.test(panelV2), 'side panel: new-look header with the five-step bar; STAT Fast-Track stays, no second Call Next');
assert(/Call Next/.test(ipdPanel) && /4-Box Overview Strip/.test(ipdPanel), 'side panel: the old look keeps its header, Call Next and overview strip');
assert(/\{!w\.v2 && \(\s*<div style=\{\{ padding: '20px 20px 16px'/.test(ipdPanel) && (ipdPanel.match(/\{!w\.v2 && \(/g) || []).length === 2 && /IPD ledger<\/HmsBadge>/.test(panelV2) && /lines\.length\} item/.test(panelV2), 'side panel: the new look shows patient, steps and badges once (the repeat in the body is old look only), with item count and IPD ledger');
assert(['IpdStepReview', 'IpdStepAllocate', 'IpdStepIssue', 'IpdStepHandover', 'IpdStepComplete', "handleProcessReturn('receive')", "handleProcessReturn('complete', 'restock')"].every((k) => ipdPanel.includes(k)), 'side panel: all five steps and the return actions stay');

/* ---------- P5: OTC sales, completed today, returns & refunds, stock lookup as tables ---------- */
const { OTC_MODE_CHIPS, otcInMode, COMP_CHIPS, compInChip, OPD_RETURN_CHIPS, opdReturnStatus, stockLevel, isNearExpiry, otcBillLines, completedBillLines } = rules;
assert(OTC_MODE_CHIPS.map((c) => c.label).join() === 'All,Cash,Card,UPI' && otcInMode({ payment_mode: 'upi' }, 'UPI') && !otcInMode({ payment_mode: 'CASH' }, 'Card') && otcInMode({ payment_mode: '' }, 'all'), 'OTC chips: all, cash, card, UPI (same match as the old pills)');
assert(COMP_CHIPS.map((c) => c.label).join() === 'All,Cash,Card,Insurance' && compInChip('CASH + CARD', 'cash') && compInChip('CASH + CARD', 'card') && compInChip('TPA cashless', 'tpa') && !compInChip('UPI', 'cash') && compInChip('', 'all'), 'completed chips: all, cash, card, insurance (same match as the old pills)');
assert(OPD_RETURN_CHIPS.map((c) => c.key).join() === 'all,Requested,Inspected,Refunded,Rejected', 'return chips keep the old server filter values');
assert(opdReturnStatus('Requested').state === 'waiting' && opdReturnStatus('Inspected').label === 'Refund due' && opdReturnStatus('Refunded').state === 'done' && opdReturnStatus('Rejected').state === 'neutral' && opdReturnStatus('Odd').label === 'Odd', 'return status: to inspect, refund due, refunded, rejected');
assert(stockLevel({ in_stock: 0, reorder_level: 10 }).state === 'danger' && stockLevel({ in_stock: 4, reorder_level: 10 }).state === 'waiting' && stockLevel({ in_stock: 10, reorder_level: 10 }).state === 'done', 'stock level: out (red), below reorder (amber), in stock (green), same as the old filters');
assert(isNearExpiry('Near expiry') && isNearExpiry('EXPIRING') && !isNearExpiry('In stock') && !isNearExpiry(undefined), 'near expiry: from the server status, as the old filter');
const ob = otcBillLines([{ medicine_name: 'Cetirizine', batch_number: 'C1', quantity: 2, unit_price: 5, line_total: 9.5 }, { medicine_name: 'ORS', quantity: 3, unit_price: '4', line_total: 0 }] as never);
assert(ob.length === 2 && ob[0].amount === 9.5 && ob[0].batch === 'C1' && ob[1].amount === 12 && ob[1].batch === '', 'OTC bill: line total from the sale (or quantity × rate); no made-up batch');
const cb = completedBillLines([{ name: 'Amoxicillin', batch: 'A1', qty: 10, unit_price: 3, amt: 30 }] as never);
assert(cb.length === 1 && cb[0].amount === 30 && cb[0].qty === 10, 'completed bill: the dispensed lines and amounts');

const otcTab = read(`${O}/OpdOtcTab.tsx`), compTab = read(`${O}/OpdCompletedTab.tsx`), retTab = read(`${O}/OpdReturnsTab.tsx`), stockTab = read(`${O}/OpdStockTab.tsx`);
const salesV2 = fs.existsSync(`${O}/OpdSalesV2.tsx`) ? read(`${O}/OpdSalesV2.tsx`) : '';
const retV2 = fs.existsSync(`${O}/OpdReturnsV2.tsx`) ? read(`${O}/OpdReturnsV2.tsx`) : '';
const stockV2 = fs.existsSync(`${O}/OpdStockV2.tsx`) ? read(`${O}/OpdStockV2.tsx`) : '';
assert(/<NewOTCSalePage\b/.test(otcTab) && /w\.v2 \? <OpdOtcV2 w=\{w\} \/>/.test(otcTab) && /BAT-2026-X/.test(otcTab), 'OTC: new look = table; the sale wizard and the old look stay');
assert(/if \(currentTab === 'done' && w\.v2\) return <OpdCompletedV2 w=\{w\} \/>/.test(compTab) && /printSlip\(/.test(compTab), 'completed today: new look = table; old look unchanged');
assert(/if \(currentTab === 'returns' && w\.v2\) return <OpdReturnsV2 w=\{w\} \/>/.test(retTab) && /if \(currentTab === 'stock' && w\.v2\) return <OpdStockV2 w=\{w\} \/>/.test(stockTab), 'returns and stock: new look = table; old look unchanged');
for (const [name, src] of [['OTC / completed', salesV2], ['returns', retV2], ['stock', stockV2]] as const) {
  assert(/<HmsTable\b/.test(src) && /<HmsCountChips\b/.test(src) && /<HmsStatusPill\b/.test(src), `${name}: table with chips and status pills`);
}
assert(['setIsCreatingOtcSale(true)', 'setNewReturnOpen(true)', 'setNewReturnSearch(', 'setOtcModeFilter', 'setOtcSearch', 'setSelectedOtcId', 'setCompFilter', 'setCompSearch', 'setSelectedCompId', "setTab('returns')"].every((k) => salesV2.includes(k)), 'OTC / completed: search, filters, new sale and start-a-return all stay');
assert((salesV2.match(/printPharmacyBill\(/g) || []).length === 2 && /otcBillLines\(/.test(salesV2) && /completedBillLines\(/.test(salesV2), 'OTC / completed: Print bill prints a real bill (the old OTC buttons only showed a message)');
assert(!/BAT-2026-X|POS-CASH-OK|Counter 2|Paracetamol 650|PCM-2026|None Critical|Screen: Negative|202610-0012|Desk 2|DISP-RECORD|10:31/.test(salesV2), 'OTC / completed: no made-up batch, payment reference, counter, medicine or clinical checklist');
assert(["handleInspectReturnConfirm('quarantine')", "handleInspectReturnConfirm('restock')", 'handleProcessRefundConfirm', 'handleRejectReturnConfirm', 'setRetInspectChecks', 'setNewReturnOpen(true)', 'setReturnPill', 'setReturnSearch', 'setSelectedReturnId', 'non_returnable_note'].every((k) => retV2.includes(k)), 'returns: inspection checklist, restock, quarantine, refund, reject, new return and filters all stay');
assert(/const r = activeReturn;/.test(retV2) && /r\.items\.map\(/.test(retV2) &&!/BAT-MATCHED|DISP-ORIGINAL|Original Card/.test(retV2), 'returns: every returned medicine is listed (the old panel showed only the first); no made-up batch or route');
assert(['handleStockListKey(e, true)', 'pharmacyInventoryService.createTransfer', "destination: 'OPD Counter 2'", 'setIsCreatingOtcSale(true)', 'stockView.batches', 'stockView.sameGeneric', 'setStockPill', 'setStockSearch', 'setSelectedStockId', 'id={`stock-row-${'].every((k) => stockV2.includes(k)), 'stock: arrow keys from search, transfer request (same server call), new OTC sale, batches, same-generic alternatives and filters all stay');
assert(/<ExpiryPill\b/.test(stockV2) && /batchTotal !== stockView\.total/.test(stockV2), 'stock: batches with expiry pills and the ledger mismatch warning');
assert(/stockPill === 'all' \? counts\[c\.key\] : c\.key === stockPill \? filteredStockItems\.length : undefined/.test(stockV2) && /returnPill === 'all' \?/.test(retV2), 'stock and returns: the server filters on the chip, so chip counts show for every chip only under All (no wrong totals)');

/* ---------- P6: controlled-drug register ---------- */
const { CD_CHIPS, cdScheduleLabel, cdEntryStatus, cdChipCount, vaultLevel } = rules;
assert(CD_CHIPS.map((c) => c.key).join() === 'all,X,H1,disc' && CD_CHIPS.map((c) => c.label).join() === 'All,Schedule X,Schedule H1,Discrepancies', 'CD chips keep the old server filter values (all, X, H1, discrepancies)');
assert(cdScheduleLabel('X') === 'Schedule X' && cdScheduleLabel('Schedule X') === 'Schedule X' && cdScheduleLabel('H1') === 'Schedule H1' && cdScheduleLabel('NDPS') === 'NDPS' && cdScheduleLabel('') === 'No schedule', 'CD schedule: the medicine schedule as the server sends it (the old rows called everything not X "Sched H1")');
assert(cdEntryStatus({ discrepancy_noted: true, witness_staff_name: 'A' }).state === 'danger' && cdEntryStatus({ discrepancy_noted: false, witness_staff_name: 'A' }).label === 'Witnessed' && cdEntryStatus({ discrepancy_noted: false, witness_staff_name: '', witness_role: '' }).state === 'waiting', 'CD entry status: discrepancy (red), witnessed (green), no witness recorded (amber)');
const cdRows = [{ medicine_schedule: 'Schedule X', discrepancy_noted: false }, { medicine_schedule: 'H1', discrepancy_noted: true }, { medicine_schedule: 'Schedule H1', discrepancy_noted: false }];
assert(cdChipCount('all', 'all', cdRows) === 3 && cdChipCount('H1', 'all', cdRows) === 2 && cdChipCount('disc', 'all', cdRows) === 1 && cdChipCount('X', 'all', cdRows) === undefined, 'CD chip counts under All: all, H1 and discrepancies; none for X (the server also counts narcotics there, which an entry does not mark)');
assert(cdChipCount('X', 'X', cdRows) === 3 && cdChipCount('all', 'X', cdRows) === undefined && cdChipCount('disc', 'X', cdRows) === undefined, 'CD chip counts under a filter: only the chosen chip (the server filters on it)');
assert(vaultLevel({ is_out_of_stock: true, is_low_stock: true }).state === 'danger' && vaultLevel({ is_out_of_stock: false, is_low_stock: true }).state === 'waiting' && vaultLevel({ is_out_of_stock: false, is_low_stock: false }).label === 'In stock', 'vault level: out (red), at or below reorder (amber), in stock (green), from the server flags');

const cdPrint = await import('../src/pages/pharmacy/controlled/register/cdPrint');
const cdEntry = { entry_number: 'CDR-1', created_at: '2026-12-05T10:00:00Z', medicine_name: 'Morphine <10mg>', medicine_strength: '10 mg', medicine_schedule: 'X', batch_number: 'B1', batch_expiry: '2027-03-12', vault_location: 'Safe A', patient_name: 'Asha', patient_uhid: 'U1', rx_number: null, order_number: '', prescribing_doctor_name: 'Dr R', doctor_license_number: 'L1', quantity_dispensed: 2, balance_stock_after: 8, primary_pharmacist_name: 'Ph', witness_staff_name: 'Wit', witness_role: 'Nurse', remarks: '', discrepancy_noted: false, discrepancy_notes: null };
const entryHtml = cdPrint.buildCdEntryHtml(cdEntry as never, 'Test Hospital');
assert(/CDR-1/.test(entryHtml) && /Morphine &lt;10mg&gt;/.test(entryHtml) && /Wit/.test(entryHtml) && /12 Mar 2027/.test(entryHtml) && !/RX-VAULT|State Medical Council/.test(entryHtml), 'entry print: entry, medicine (escaped), witness and batch expiry; no made-up Rx number or council check');
const regHtml = cdPrint.buildCdRegisterHtml({ hospital_name: 'X', facility_code: 'F', drug_license_number: 'D', ndps_possession_permit: 'N', generated_at: '2026-12-05T10:00:00Z', period_start: null, period_end: '2026-12-05', summary: {}, entries: [{ entry_number: 'E1', timestamp: 't', medicine_name: 'M', schedule: 'X', batch_number: 'B', patient_uhid: 'U', patient_name: 'P', prescribing_doctor: 'D', doctor_license: 'L', rx_number: '', quantity_dispensed: 1, balance_stock_after: 2, primary_pharmacist: 'Ph', witness_staff: 'W', witness_role: 'R', remarks: '', discrepancy_noted: true }] } as never, 'Test Hospital');
assert((regHtml.match(/<tr class="e/g) || []).length === 1 && /Test Hospital/.test(regHtml) && /size: A4 landscape/.test(regHtml) && !/compliance|Dual Verification/i.test(regHtml), 'register print: one row per entry, the hospital name, A4 landscape; no made-up compliance rate');

const CD = `${ROOT}/controlled`;
const cdMain = read(`${CD}/ControlledDrugRegisterWorkspace.tsx`), cdHook = read(`${CD}/register/useCdRegister.tsx`);
const cdV2 = ['CdRegisterV2.tsx', 'CdVaultV2.tsx', 'CdModalsV2.tsx'].map((f) => (fs.existsSync(`${CD}/register/${f}`) ? read(`${CD}/register/${f}`) : '')).join('\n');
assert(/if \(w\.v2\) return <CdRegisterV2 w=\{w\} \/>;/.test(cdMain) && /<CdSidebar w=\{w\} \/>/.test(cdMain) && /<CdEntryPanel w=\{w\} \/>/.test(cdMain), 'CD register: new look in the pharmacist workspace; the old look (and the stand-alone page) unchanged');
assert(/const v2 = useUiPrefs\(\)\.theme === 'v2' && isEmbedded;/.test(cdHook), 'CD register: the new look only inside the new-look workspace');
assert(/<HmsTable\b/.test(cdV2) && /<HmsCountChips\b/.test(cdV2) && /<HmsStatusPill\b/.test(cdV2) && /<HmsModal\b/.test(cdV2), 'CD register: tables, chips, status pills and pop-ups from the HMS kit');
assert(['setActivePill', 'setSearchQuery', 'setSelectedEntry', 'openReconcile(', 'handleOpenExport', 'handleVerifyReconcileWitness', 'handleSubmitReconciliation', 'setPhysicalCount', 'setReconcileBatchId', 'setReconcileDiscrepancyNotes', 'setReconcileWitnessId', 'setReconcileWitnessPin', 'setReconcileWitnessVerified(false)', 'setIsReconcileOpen(false)', 'setIsExportOpen(false)', 'setCdView', 'setSelectedVaultId'].every((k) => cdV2.includes(k)), 'CD register: search, filters, entry detail, shelf count with witness PIN, inspection report and vault balances all there');
assert(/printCdEntry\(/.test(cdV2) && /printCdRegister\(/.test(cdV2) && !/window\.print\(\)/.test(cdV2), 'CD register: Print entry and Print register print their own sheet (the old buttons printed the whole screen)');
assert(!/RX-VAULT-2026|100\.0%|100% Dual|Safes Locked|Dual Key Protocol|State Medical Council|4412|'Vault Safe A'|'Standard'|DL-20B|REG-2026/.test(cdV2), 'CD register: no made-up figures (compliance rate, safes locked, council check, Rx number, demo PIN, permits)');
assert(/cdChipCount\(c\.key, activePill, entries\)/.test(cdV2), 'CD register: chip counts follow the server filter rule');
assert(/Print Certificate/.test(read(`${CD}/register/CdEntryPanel.tsx`)) && /Commit Reconciliation/.test(read(`${CD}/register/CdReconcileModal.tsx`)) && /Print Inspection Ledger/.test(read(`${CD}/register/CdExportModal.tsx`)), 'CD register: old-look panels and pop-ups unchanged');

/* ---------- P7: pharmacy admin on the HMS shell with a short rail ---------- */
const ar = await import('../src/pages/pharmacy/admin/workspace/adminRules');
const { ADMIN_PAGES, ADMIN_PAGE_TITLE, adminPageOf, adminFirstTab, adminSubTabs, adminPageCount, adminAttention } = ar;
const oldAdminTabs = ['overview', 'staff', 'schedule', 'joiners', 'ops', 'inv', 'cd', 'supp', 'stock', 'requisitions', 'audit', 'settings', 'reports'].filter(ar.adminTabOn);
assert(ADMIN_PAGES.length === 5 && ADMIN_PAGES[0] === 'overview' && !ADMIN_PAGES.includes('cd'), 'admin rail: five pages, Overview first (controlled-drug monitoring hidden until the server has it)');
assert(oldAdminTabs.every((t) => ADMIN_PAGES.filter((p) => adminFirstTab(p) === t || adminSubTabs(p, {}).some((s) => s.key === t)).length === 1), 'admin rail: every old menu page lives on exactly one rail page (nothing lost)');
assert(oldAdminTabs.every((t) => adminFirstTab(adminPageOf(t)) === t || adminSubTabs(adminPageOf(t), {}).some((s) => s.key === t)), 'admin rail: each old page opens under its own rail page');
assert(adminPageOf('nonsense') === 'overview' && adminPageOf('schedule') === 'staff' && adminPageOf('supp') === 'stock' && adminPageOf('audit') === 'gov', 'admin rail: scheduling with staff, suppliers with stock, audit with governance; unknown opens Overview');
assert(ADMIN_PAGES.every((p) => !!ADMIN_PAGE_TITLE[p]) && adminSubTabs('ops', {}).length === 0 && adminSubTabs('staff', {}).map((s) => s.key).join() === 'staff,schedule,joiners', 'admin rail: sub-tabs only where a page has more than one section');
const z = { shiftGaps: 0, stockoutCount: 0, discCount: 0, awaitingPoCount: 0 };
assert(ADMIN_PAGES.every((p) => adminPageCount(p, z).count === undefined) && adminAttention(z).length === 0, 'admin rail: no counts and no attention chip when nothing waits (no 0 badges)');
assert(adminPageCount('staff', { ...z, shiftGaps: 2 }).count === 2 && adminPageCount('staff', { ...z, shiftGaps: 2 }).alert === true && adminPageCount('cd', { ...z, discCount: 1 }).alert === true, 'admin rail counts: shift gaps (red), controlled-drug issues (red)');
const sc = adminPageCount('stock', { ...z, stockoutCount: 1, awaitingPoCount: 3 });
assert(sc.count === 4 && sc.alert === true && adminPageCount('stock', { ...z, awaitingPoCount: 3 }).alert === false, 'admin rail counts: stock = out of stock + orders waiting, red only when something is out');
assert(adminSubTabs('stock', { ...z, stockoutCount: 1, awaitingPoCount: 3 }).filter((s) => s.count).map((s) => `${s.key}:${s.count}`).join() === 'inv:1,supp:3', 'admin sub-tabs carry their own to-do counts');
assert(adminAttention({ shiftGaps: 1, stockoutCount: 2, discCount: 1, awaitingPoCount: 1 }).map((a) => `${a.go}:${a.tone}`).join() === 'inv:red,schedule:amber,supp:amber', 'admin attention: stock-outs first (red), then shift gaps and orders (amber), each opening its page; no chip for the hidden controlled-drug page');

const AD = `${ROOT}/admin`;
const adMain = read(`${AD}/PharmacyAdminWorkspace.tsx`), adHook = read(`${AD}/workspace/usePharmacyAdmin.tsx`);
const adShell = fs.existsSync(`${AD}/workspace/AdmShellV2.tsx`) ? read(`${AD}/workspace/AdmShellV2.tsx`) : '';
assert(/if \(w\.v2\)/.test(adMain) && /<AdmShellV2 w=\{w\}>/.test(adMain) && /<AdmSidebar w=\{w\} \/>/.test(adMain) && /<AdmKpiRow w=\{w\} \/>/.test(adMain) && /<AdmBanner w=\{w\} \/>/.test(adMain), 'admin: new look on the HMS shell; the old look keeps its sidebar, banner and KPI cards');
assert(/const v2 = useUiPrefs\(\)\.theme === 'v2';/.test(adHook) && /if \(digit && !v2\)/.test(adHook), 'admin: in the new look the shell owns Alt+1…6 (rail), Alt+P and ?; the old look keeps its own');
assert(/<HmsShell\b/.test(adShell) && /<HmsPageHeader\b/.test(adShell) && /<HmsSubTabs\b/.test(adShell) && /<BillingAttention\b/.test(adShell) && /<HmsKpiRow\b/.test(adShell), 'admin new look: shell, one header row, sub-tabs, attention chip, KPI row on Overview');
assert(["handleNav('audit')", 'handleNav(adminFirstTab(', 'onChange={handleNav}'].every((k) => adShell.includes(k)) && !/handleNav\('reports'\)|Daily report/.test(adShell), 'admin new look: Audit logs button, rail and sub-tabs open the same pages; no Daily report button (no server report yet)');
assert(['<AdmOverview w={w} />', '<DepartmentStockSection department="PHARMACY" batchActions />', '<DepartmentRequisitions department="PHARMACY" />', '<NewJoinersSection department="PHARMACY" />', '<AdmList w={w} />', '<AdmDetailPanel w={w} />', '<AdmAssignShiftModal w={w} />', '<PharmacyStaffModal'].every((k) => adMain.includes(k)), 'admin: every page and pop-up is there in both looks');
assert(!/Read-only|Clinical Enterprise HMS/.test(adShell), 'admin new look: no "Read-only" chip (the admin adds staff and assigns shifts)');

/* ---------- Integration fixes (gap §30.5, 9 Dec 2026): only real details, hidden pages with no server list ---------- */
assert(ar.ADMIN_TABS_OFF.join() === 'cd,reports' && adminPageOf('cd') === 'overview' && adminPageOf('reports') === 'overview' && adminSubTabs('gov', {}).map((s) => s.key).join() === 'audit,settings', 'P4: controlled-drug monitor and reports hidden (no server route); opening them falls back to Overview');
const adSvc = read('src/services/pharmacyAdminService.ts'), adChrome = read(`${AD}/workspace/AdmChrome.tsx`), adShared = read(`${AD}/workspace/adminShared.tsx`);
assert(!/controlled-drug-monitor|admin\/reports|getControlledDrugMonitoring|getReports/.test(adSvc + adHook) && !/Daily report|Alt\+R/.test(adChrome + read(`${AD}/workspace/AdmModals.tsx`) + adShell) && /\.filter\(adminTabOn\)/.test(adShared), 'P4: no calls to the two missing admin routes; old look loses the Daily report button and the hidden menu items');
assert(/inUse: s\.in_use !== false/.test(adSvc) && /Not in use yet/.test(adHook) && /Not changed yet/.test(adHook) && /Not in use yet/.test(read(`${AD}/workspace/AdmDetailsGovernance.tsx`)), 'P5: settings the server does not act on say "Not in use yet"; unchanged settings name nobody');
const cdEntryNow = read(`${CD}/register/CdEntryPanel.tsx`);
assert(/doctor_license_number \|\| 'Not recorded'/.test(cdEntryNow) && /doctor_license_number \|\| 'Not recorded'/.test(cdV2) && !/MCI-REG|DL-20B|NDPS-/.test(cdEntryNow + cdV2 + read(`${CD}/register/CdExportModal.tsx`) + read(`${CD}/register/CdChrome.tsx`)), 'P1/P2: CD register shows "Not recorded" for a missing registration number; no made-up licences or permits');
const PH = `${ROOT}/pharmacist`;
const ipdSrc = read(`${PH}/ipd/useIpdWorkspace.tsx`) + read(`${PH}/ipd/IpdStepsIssueHandover.tsx`);
assert(!/Rina Thomas|Anita Joseph|Sneha Nair|PH-4380|Ward 4B|'ICU', 'HDU'/.test(ipdSrc) && /new Set\(queue\.map\(\(q\) => q\.ward\)\.filter\(Boolean\)\)/.test(ipdSrc), 'P6: IPD issue names no made-up nurses or pharmacist; ward filter lists only wards in the queue');
assert(/if \(!emergencyNurseInput\.trim\(\)\)/.test(ipdSrc), 'P6: an emergency release needs the receiving nurse named (no name filled in for them)');
const opdSrc = read(`${PH}/opd/useOpdWorkspace.tsx`) + read(`${PH}/opd/OpdChrome.tsx`) + read(`${PH}/opd/OpdStepsPay.tsx`) + read(`${PH}/opd/OpdModals.tsx`);
assert(!/Arjun Varma|HDFC 8812|Main OPD block/.test(opdSrc) && /brandName\('North Hospital'\)/.test(read(`${PH}/opd/OpdModals.tsx`)), 'P3/P6: OPD counter names no made-up pharmacist, card machine or block; the slip carries the hospital name');
assert(!['inventory/InventoryManagerWorkspace.tsx', 'PharmacyDashboard.tsx', 'inventory/modals/AddEditMedicineModal.tsx', 'inventory/modals/ExpiryActionModal.tsx'].some((f) => fs.existsSync(`${ROOT}/${f}`)) && fs.existsSync(`${ROOT}/inventory/modals/MyProfileModal.tsx`), 'P7: unused old inventory screen and dashboard removed; shared profile pop-ups kept');

/* ---------- D3 (12 Dec 2026): signed in, Add staff is a joining request to the Hospital Admin ---------- */
const staffHook = read(`${AD}/staff/useStaffForm.tsx`), staffTop = read(`${AD}/staff/StaffFormTop.tsx`);
const serverBranch = staffHook.slice(staffHook.indexOf('if (serverMode) {'), staffHook.indexOf('if (!employeeCode.trim())'));
assert(["first_name: firstName", "last_name: rest.join(' ')", "email: email.trim()", "phone: phone.trim()", "role: 'PHARMACIST'", 'joining_date: joiningDate', 'default_shift: SERVER_SHIFT[assignedShift]'].every((k) => serverBranch.includes(k)) && /pharmacyAdminService\.addOrUpdateStaff<StaffRequestResult>\(/.test(serverBranch), 'D3: signed in, a new pharmacist is sent as a joining request (name, email, phone, PHARMACIST, joining date, shift)');
// Step 19 U3: what the admin typed on the other tabs goes with the request (licence, qualification, designation, code, area, emergency contact)
assert(['designation: designation.trim()', 'employee_code: employeeCode.trim()', 'qualification: qualification.trim()', 'license_number: licenseNumber.trim()', 'work_area: assignedArea.trim()', "emergency_contact: [emergencyContact.trim(), emergencyPhone.trim()].filter(Boolean).join(' ')"].every((k) => serverBranch.includes(k)), 'Step 19: the joining request carries the licence number, qualification, designation, employee code, area and emergency contact');
assert(/export const STAFF_REQUESTED = 'Request sent to Hospital Admin\.';/.test(staffHook) && /setNoticeMessage\(STAFF_REQUESTED\)/.test(serverBranch) && /\{noticeMessage && \(/.test(staffTop), 'D3: success says "Request sent to Hospital Admin." in the form');
assert(!/onStaffSaved|addHospitalStaff|updateHospitalStaff/.test(serverBranch) && /if \(editingStaff\) \{\s*setErrorMessage\(STAFF_ON_SERVER\);/.test(serverBranch), 'D3: a request adds no row to the list and nothing to the browser staff master; changes to existing staff stay with HR / Hospital Admin');
assert(/response\?\.data\?\.detail/.test(serverBranch) && /Nothing was saved\./.test(serverBranch), 'D3: a refused request shows the server reason plainly');

console.log('\n✅ pharmacy redesign OK');
