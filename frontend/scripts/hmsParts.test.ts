// UI redesign Phase 2b: the new shared parts from the reference screens render what they promise.
import * as fs from 'fs';
import * as path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  HmsStatusPill, HmsPatientStrip, HmsCountChips, HmsTable, HmsSummaryCard, HmsSteps, HmsBand, HmsBedCard, HmsSkeleton, HmsComingSoon,
} from '../src/components/hms/HmsParts';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ PASSED: ${message}`);
  }
}
const h = React.createElement;
const html = (el: React.ReactElement) => renderToStaticMarkup(el);

console.log('🧪 HMS PARTS\n');

// status pill: a state, never a colour; the word is always shown
const pill = html(h(HmsStatusPill, { state: 'done', label: 'Report ready' }));
assert(pill.includes('Report ready') && pill.includes('var(--st-done-text)') && pill.includes('var(--st-done-bg)'), 'pill shows its word in the done colours');

// patient strip
const strip = html(h(HmsPatientStrip, { name: 'Sunita Verma', chips: ['UHID-000123', '42 F', 'Token 7'], status: { state: 'waiting', label: 'Waiting' }, meta: 'Dr. Rao' }));
assert(strip.includes('Sunita Verma') && strip.includes('>SV<'), 'strip shows the name and initials');
assert(strip.includes('UHID-000123') && strip.includes('var(--font-mono)'), 'codes use the mono font');
assert(strip.includes('Waiting') && strip.includes('Dr. Rao'), 'strip shows status and doctor');
// 18 Dec 2026 (screenshot): in a narrow panel the status column drops to its own line; it keeps to the right edge so
// the pill and the doctor line align, instead of the pill floating mid-way
assert(/margin-left:auto;[^"]*align-items:flex-end|align-items:flex-end;[^"]*margin-left:auto/.test(strip), 'strip: the status column keeps to the right edge, also when it wraps');

// onboarding coming-soon task 1 (18 Dec 2026): a locked card for an item that will be built later
assert(typeof HmsComingSoon === 'function', 'coming soon: the shared card exists');
const soon = html(h(HmsComingSoon, { title: 'Registrations & IDs', items: ['ABDM Health Facility ID', 'ROHINI ID', 'TAN'], note: 'Used on insurance claims and letterheads.' }));
assert(soon.includes('aria-label="Registrations &amp; IDs"') && soon.startsWith('<section'), 'coming soon: a region named by its title');
assert(soon.includes('>Registrations &amp; IDs<') && soon.includes('Coming soon'), 'coming soon: the title and the "Coming soon" badge');
assert(['ABDM Health Facility ID', 'ROHINI ID', 'TAN'].every((x) => soon.includes(`<li>${x}</li>`)), 'coming soon: each item in a list');
assert(soon.includes('Used on insurance claims and letterheads.'), 'coming soon: the one-line purpose');
assert(!/<input|<select|<textarea|<button/.test(soon), 'coming soon: nothing to fill in or press');

// count chips filter the list
const chips = html(h(HmsCountChips, { label: 'Filter queue', value: 'waiting', onChange: () => {}, items: [
  { key: 'all', label: 'All', count: 12 }, { key: 'waiting', label: 'Waiting', count: 5, state: 'waiting' }, { key: 'done', label: 'Done', count: 0, state: 'done' },
] }));
assert(chips.includes('aria-label="Filter queue"') && (chips.match(/aria-pressed="true"/g) || []).length === 1, 'exactly one chip is pressed');
assert(/Waiting[\s\S]*?>5</.test(chips) && />12</.test(chips), 'chips show their counts');

// table: headers, rows, empty, loading, selection
type Row = { id: string; name: string; amount: string };
const cols = [{ key: 'name', header: 'Patient' }, { key: 'amount', header: 'Amount', align: 'right' as const, mono: true }];
const table = html(h(HmsTable<Row>, { caption: 'Bills', columns: cols, rows: [{ id: '1', name: 'Asha', amount: '₹1,200' }, { id: '2', name: 'Ravi', amount: '₹300' }], rowKey: (r: Row) => r.id, selectedKey: '2', onRowClick: () => {}, empty: 'No bills' }));
assert((table.match(/<th[ >]/g) || []).length === 2 && table.includes('<caption'), 'table has a caption and 2 headers');
assert(table.includes('Asha') && table.includes('₹300'), 'table shows the rows');
assert((table.match(/aria-selected="true"/g) || []).length === 1 && table.includes('tabindex="0"'), 'clickable rows are focusable and one is selected');
const empty = html(h(HmsTable<Row>, { caption: 'Bills', columns: cols, rows: [], rowKey: (r: Row) => r.id, empty: 'No bills today' }));
assert(empty.includes('No bills today'), 'empty table says so');
const loading = html(h(HmsTable<Row>, { caption: 'Bills', columns: cols, rows: [], rowKey: (r: Row) => r.id, empty: 'No bills', loading: true }));
assert(loading.includes('aria-busy="true"') && !loading.includes('No bills') && loading.includes('hms-skel'), 'loading table shows skeleton rows, not the empty message');

// summary card: the total carries its state
const sum = html(h(HmsSummaryCard, { title: 'Bill summary', lines: [{ label: 'Bed charges', value: '₹4,000' }, { label: 'Deposit', value: '− ₹2,000' }], total: { label: 'To pay', value: '₹2,000', state: 'danger' } }));
assert(sum.includes('Bed charges') && sum.includes('To pay') && sum.includes('var(--st-danger-bg)'), 'summary total sits on the danger band');

// steps: done steps show who and when; the current step is marked
const steps = html(h(HmsSteps, { steps: [
  { label: 'Sample collected', done: true, by: 'Rajesh', at: '10:42' }, { label: 'Result entered', current: true }, { label: 'Report signed' },
] }));
assert(steps.includes('<ol') && steps.includes('Rajesh · 10:42'), 'done step shows who and when');
assert((steps.match(/aria-current="step"/g) || []).length === 1, 'one current step');

// band: neutral background, coloured edge
const band = html(h(HmsBand, { label: 'Vitals', state: 'done' }, 'BP 120/80'));
assert(band.includes('Vitals') && band.includes('var(--surface-subtle)') && band.includes('var(--st-done-text)'), 'band is neutral with a coloured edge');

// bed card: the state is written, not only coloured
const bed = html(h(HmsBedCard, { bed: 'GW-04', state: 'cleaning', patient: undefined }));
assert(bed.includes('GW-04') && bed.includes('Cleaning') && bed.includes('var(--st-blocked-solid)'), 'cleaning bed says Cleaning on an orange band');
const occ = html(h(HmsBedCard, { bed: 'GW-05', state: 'occupied', patient: 'Mohan Lal', selected: true }));
assert(occ.includes('Occupied') && occ.includes('Mohan Lal') && occ.includes('aria-pressed="true"') === false, 'occupied bed shows the patient (not a button without onClick)');

// skeleton
assert(html(h(HmsSkeleton, { width: 80, height: 12 })).includes('hms-skel'), 'skeleton uses the shimmer class');

// tokens only
const src = fs.readFileSync(path.join(process.cwd(), 'src/components/hms/HmsParts.tsx'), 'utf-8');
const raw = (src.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) || []).length;
assert(raw === 0, `HmsParts.tsx has ${raw} colour literals (needs 0)`);

/* ---------- 17 Dec 2026: the profile card shows only the person's real details, never sample data ---------- */
{
  const card = fs.readFileSync(path.join(process.cwd(), 'src/pages/pharmacy/inventory/modals/MyProfileModal.tsx'), 'utf-8');
  const svc = fs.readFileSync(path.join(process.cwd(), 'src/services/staffProfileService.ts'), 'utf-8');
  const SAMPLE = ['1988-06-14', 'B+ (Positive)', '100 Medical Center Boulevard', 'Family Caregiver', '+91 98765 43210', '+91 98110 24892',
    '2019-02-15', 'Medical Director Office', '7+ Years', 'Pharmacy & Central Medical Store', 'North Hospital Main Block B',
    'Hospital Staff Quarters', 'Metro City', 'EMP-NH-', 'r.kumar@northhospital.org', 'staff@northhospital.com', 'synchronized with Hospital Enterprise Master HR'];
  for (const s of SAMPLE) {
    assert(!card.includes(s), `profile card: no sample value "${s}"`);
    assert(!svc.includes(s), `staff profile service: no sample value "${s}"`);
  }
  assert(!card.includes('getStaffProfileForUser'), 'profile card: reads the signed-in record, not the browser staff list');
  assert(card.includes('<HmsModal') && card.includes('<HmsSection title="Sign-in"'), 'profile card: HMS parts, a Sign-in section like the profile page');
  for (const label of ['Full name', 'Email (sign-in)', 'Username', 'Mobile', 'Role', 'Departments', 'Designation', 'Employee ID'])
    assert(card.includes(`label="${label}"`), `profile card: shows ${label}`);
  assert(card.includes("const NOT_RECORDED = 'Not recorded'"), 'profile card: a missing value says Not recorded');
  assert(card.includes('Joining date, contract and leave are on your profile page under Self service.'), 'profile card: points to the HR record on the profile page');
  assert(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(card), 'profile card: HMS tokens only, no raw colours');
}

console.log('\n✅ hms parts OK');
