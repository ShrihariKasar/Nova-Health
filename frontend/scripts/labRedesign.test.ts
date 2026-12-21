// Lab redesign (docs/HEALTHRAY_GAP.md section 15): stages on the bench, Collect sample, 4-item rails for technician,
// pathologist and admin, lists as tables. New look only; the old look and every server call stay the same.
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

console.log('🧪 LAB REDESIGN\n');

/* ---------- L1: rules in one pure file ---------- */
const R = await import('../src/pages/lab/labRules');
type O = Parameters<typeof R.labStageOf>[0];
const o = (p: Partial<O>) => ({ id: 'x', stage: 'ORDERED', priority: 'Routine', orderedAt: '09:00', billingStatus: 'PAID', isPaid: true, ...p }) as O;
assert(R.labStageOf(o({})) === 'ordered', 'ORDERED: Ordered');
assert(['COLLECTED', 'RECEIVED', 'ACCESSIONED'].every((s) => R.labStageOf(o({ stage: s as O['stage'] })) === 'collected'), 'collected, received, accessioned: Collected');
assert(R.labStageOf(o({ stage: 'PROCESSING' })) === 'analyzer', 'PROCESSING: On analyzer');
assert(R.labStageOf(o({ stage: 'RESULT_ENTERED' })) === 'entered' && R.labStageOf(o({ stage: 'PENDING_REVIEW' })) === 'entered', 'result entered / pending review: Result entered');
assert(R.labStageOf(o({ stage: 'SIGNED_OFF' })) === 'signed', 'SIGNED_OFF: Signed');
assert(R.LAB_STAGES.map((s) => `${s.label}:${s.state}`).join(',') === 'Ordered:waiting,Collected:new,On analyzer:engaged,Result entered:blocked,Signed:done', 'stages and colours');
assert(R.isUnpaid(o({ billingStatus: 'UNPAID' })) && R.isUnpaid(o({ billingStatus: undefined, isPaid: false })) && !R.isUnpaid(o({})), 'unpaid bill');
const list = [o({ id: 'a', orderedAt: '08:00' }), o({ id: 'b', priority: 'STAT', orderedAt: '09:30' }), o({ id: 'c', priority: 'STAT', billingStatus: 'UNPAID', orderedAt: '07:00' }), o({ id: 'd', stage: 'COLLECTED', priority: 'STAT' })];
assert(R.nextToCollect(list)?.id === 'b', 'Collect sample: STAT first, unpaid skipped, only samples still to collect');
assert(R.nextToCollect([o({ billingStatus: 'UNPAID' })]) === undefined, 'nothing collectable: nothing');
assert(!/^import (?!type)/m.test(read('src/pages/lab/labRules.ts')), 'rules file imports types only');
const ts = read('src/pages/lab/data/technicianStore.ts');
assert(/from '\.\.\/labRules'/.test(ts) && !/export const isUnpaid =/.test(ts) && !/export const intakeSort =/.test(ts), 'technicianStore uses the rules instead of keeping a copy');

/* ---------- L2: technician ---------- */
const tw = read('src/pages/lab/technician/TechnicianWorkspace.tsx');
assert(/const V2_SECTIONS = \['intake', 'ed-review', 'analyzers', 'stock'\] as const;/.test(tw), 'technician: 4 menu items (Bench, Emergency requests, Analyzers, Stock)');
assert(/label="Lab stages"/.test(tw) && /LAB_STAGES/.test(tw) && /<HmsCountChips/.test(tw), 'technician: stage chips on the bench');
assert(/label="Stock sections"/.test(tw), 'technician: stock sub-tabs');
assert(/label: 'Collect sample'[^}]*primary: true/.test(tw) && /nextToCollect\(/.test(tw), 'technician: Collect sample is the main button');
assert(/\{!v2 && \(\s*<HmsKpiRow/.test(tw), 'technician: KPI cards only in the old look');
assert(/inlab:/.test(read('src/pages/lab/technician/TechnicianIntakeView.tsx')), 'intake: a filter for samples already in the lab');

/* ---------- L3: pathologist ---------- */
const pw = read('src/pages/lab/pathologist/PathologistWorkspace.tsx');
assert(/const V2_SECTIONS = \['review', 'signed-reports', 'ed-review', 'catalog'\] as const;/.test(pw), 'pathologist: 4 menu items');
assert(/label="Review sections"/.test(pw) && /\{!v2 && \(\s*<HmsKpiRow/.test(pw), 'pathologist: review sub-tabs, KPI cards only in the old look');

/* ---------- L4: admin ---------- */
const aw = read('src/pages/lab/admin/LabAdminWorkspace.tsx');
assert(/const V2_SECTIONS = \['overview', 'staff', 'equipment', 'pricing'\] as const;/.test(aw), 'admin: 4 menu items (Today, Team, Equipment & stock, Fees & reports)');
for (const l of ['Team sections', 'Equipment sections', 'Fees sections']) assert(aw.includes(`label="${l}"`), `admin sub-tabs: ${l}`);
assert(/\{!v2 && \(\s*<HmsKpiRow/.test(aw), 'admin: KPI cards only in the old look');

/* ---------- L5: lists as tables ---------- */
const VIEWS = ['technician/TechnicianIntakeView', 'technician/TechnicianResultsView', 'technician/TechnicianSubmittedView', 'technician/TechnicianAnalyzersView',
  'pathologist/PathologistReviewView', 'pathologist/PathologistCallbacksView', 'pathologist/PathologistReportsView', 'pathologist/PathologistCatalogView',
  'admin/LabAdminOverviewView', 'admin/LabAdminStaffView', 'admin/LabAdminSchedulingView', 'admin/LabAdminEquipmentView', 'admin/LabAdminStockView',
  'admin/LabAdminPricingView', 'admin/LabAdminReportsView', 'admin/LabAdminSettingsView'];
for (const f of VIEWS) {
  const s = read(`src/pages/lab/${f}.tsx`);
  assert(/layout="table"/.test(s) && /tableHeaders=\{/.test(s), `${f}: table in the new look`);
}

/* ---------- safety net: same server calls ---------- */
const calls = (src: string) => [...new Set([...src.matchAll(/\b(\w+(?:Service|Store|Api|Actions)|api|LabApi)\.(\w+)\(/g)].map((m) => `${m[1]}.${m[2]}`))].sort().join(' ');
const before = (f: string) => execSync(`git show 4de3cd9:frontend/src/pages/lab/${f}`, { encoding: 'utf-8' });
for (const f of [...VIEWS.map((v) => `${v}.tsx`), 'technician/TechnicianWorkspace.tsx', 'pathologist/PathologistWorkspace.tsx', 'admin/LabAdminWorkspace.tsx', 'data/technicianStore.ts']) {
  assert(calls(before(f)) === calls(read(`src/pages/lab/${f}`)), `${f} makes the same server and store calls as before`);
}

/* ---------- Integration fixes (gap §30.5, 9 Dec 2026) ---------- */
const adminStore = read('src/pages/lab/data/labAdminStore.ts');
assert(/key: code \|\| t\.testName,/.test(adminStore) && /key: c\.code,/.test(adminStore) && /v\.code === code/.test(adminStore) && !/key: t\.testName,|key: c\.name,/.test(adminStore), 'L3: price rows keyed by test code (two tests may share a name); a draft or request counts only for its own code');
const dataStore = read('src/pages/lab/data/labDataStore.ts');
assert(/static getActivity\(\)[^{]*\{\s*if \(labApiMode\(\)\) return \[\];/.test(dataStore) && /!labApiMode\(\) &&[\s\S]{0,80}Recent activity/.test(read('src/pages/lab/technician/TechnicianAnalyzersView.tsx')), 'L1: signed in, the browser-only activity log is neither read nor shown');
const settingsView = read('src/pages/lab/admin/LabAdminSettingsView.tsx');
assert((settingsView.match(/\{NOT_IN_USE\}/g) || []).length === 3 && /Only the critical acknowledgement window is in use/.test(settingsView) && /Department settings saved\./.test(settingsView), 'L2: settings the server does not act on say so (hours, notifications, printing; only the critical window counts)');

/* ---------- D7 (12 Dec 2026): signed in, prices, drafts and Billing requests are keyed by test code ---------- */
const priceStore = read('src/pages/lab/data/labAdminStore.ts');
const pricingView = read('src/pages/lab/admin/LabAdminPricingView.tsx');
const reportsView = read('src/pages/lab/admin/LabAdminReportsView.tsx');
assert(/const v = \(code && byKey\[code\]\) \|\| byKey\[name\];/.test(priceStore), 'D7: a price row finds its price, draft and Billing request by its test code first (two tests may share a name)');
assert(/discardPriceDraft\(row: PriceRowRef, by: string\)/.test(priceStore) && /syncPrices\(rows: PriceRowRef\[\], by: string\)/.test(priceStore) && /rows\.map\(\(r\) => r\.code\)/.test(priceStore), 'D7: discard and send-to-Billing use the row\'s own test code (not a name lookup in a list that may not have refreshed)');
assert(/syncPrices\(\[r\], by\)/.test(pricingView) && /syncPrices\(pending, by\)/.test(pricingView) && /discardPriceDraft\(r, by\)/.test(pricingView), 'D7: the Fees page hands the whole row (name and code) to the store');
assert(/const priceOf = \(testName: string, testCode: string, stat: boolean\)/.test(reportsView) && /tariffs\[testCode\]/.test(reportsView), 'D7: revenue in reports reads each order\'s price by its test code');
// Step 19 U4: the demo price list is by name with its own codes (HEM-001), so a name match is not refused for a code mismatch
assert(/const t = byCode \|\| tariffs\[testName\];/.test(reportsView), 'Step 19: the demo still prices reports by test name');
const pjs = read('src/services/patientJourneyService.ts'), consult = read('src/pages/doctor/DocConsultView.tsx');
assert(/tariffs\[testName\] \|\| Object\.values\(tariffs\)\.find\(\(t: LabTariffItem\) => t\.testName === testName\)/.test(pjs) && /Object\.values\(patientJourneyService\.getLabTariffs\(\)\)\.map\(\(t\) => t\.testName\)/.test(consult), 'D7: the doctor\'s lab ordering finds a test\'s price and name in a list keyed by code');

console.log('\n✅ lab redesign OK');
