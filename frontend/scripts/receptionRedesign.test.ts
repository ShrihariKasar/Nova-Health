// Reception redesign (docs/HEALTHRAY_GAP.md): stage mapping and colours, rail, menu, queue table, appointments,
// walk-in pop-up, token toast and the OPD case paper. Everything is new-look only; same actions and server calls.
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ PASSED: ${message}`);
  }
}
const h = React.createElement;
const root = process.cwd();
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf-8');
const store = new Map<string, string>();
(globalThis as unknown as { window: unknown }).window = {
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
  addEventListener: () => {}, removeEventListener: () => {},
};
const look = (theme: 'v1' | 'v2') => store.set('hms.ui.prefs', JSON.stringify({ theme, density: 'comfortable' }));

console.log('🧪 RECEPTION REDESIGN\n');

/* ---------- step 1: four stages, one colour each ---------- */
const { stageOf, STAGES, maskPhone } = await import('../src/pages/reception/stages');
type Tok = Parameters<typeof stageOf>[0];
const tok = (p: Partial<Tok>) => ({ token: 1, status: 'WAITING', feePaid: true, totalFee: 0, ...p }) as Tok;
assert(stageOf(tok({ status: 'TRIAGED' })) === 'waiting', 'triaged patient is Waiting');
assert(stageOf(tok({ status: 'READY_FOR_DOCTOR', callingStatus: 'CALLING' })) === 'engaged', 'called patient is Engaged');
assert(stageOf(tok({ status: 'IN_CONSULTATION' })) === 'engaged', 'in consultation is Engaged');
assert(stageOf(tok({ status: 'WAITING', awaitingReports: true })) === 'engaged', 'sent for tests is Engaged');
assert(stageOf(tok({ status: 'COMPLETED', feePaid: false, totalFee: 300 })) === 'checkout', 'seen but fee due is Checkout');
assert(stageOf(tok({ status: 'COMPLETED' })) === 'done', 'seen and paid is Done');
assert(stageOf(tok({ status: 'NO_SHOW' })) === 'done' && stageOf(tok({ status: 'CANCELLED' })) === 'done', 'no-show and cancelled sit under Done');
assert(STAGES.map((s) => s.label).join(',') === 'Waiting,Engaged,Checkout,Done', 'stage names: Waiting · Engaged · Checkout · Done');
assert(maskPhone('+91 9876543177') === '+91 98XXX XX177' && maskPhone('9876543177') === '98XXX XX177', 'phone masked as 98XXX XX177');
assert(maskPhone('') === '—' && maskPhone('123') === '123', 'short or missing phone left as is');

const { readTokens, contrastRatio } = await import('../src/styles/contrast');
const t = readTokens(read('src/styles/tokens.css'));
for (const s of ['engaged', 'checkout']) {
  const r = contrastRatio(t[`--st-${s}-text`], t[`--st-${s}-bg`]);
  assert(r >= 4.5, `--st-${s} text on bg is ${r}`);
}

if (process.argv.includes('--step1')) { console.log('\n✅ step 1 OK'); process.exit(0); }

/* ---------- step 2–3: rail, menu, sub-tabs, counter menu ---------- */
const shell = read('src/components/hms/HmsShell.tsx');
assert(/const rail = v2 && navOrder\.length <= 10;/.test(shell), 'icon rail only for menus of 10 items or fewer');
assert(/\{!rail && \(/.test(shell), 'no top bar in the rail layout');
assert(/aria-label=\{label\} title=\{label\}/.test(shell), 'rail icons carry their label for screen readers and on hover');
const { HmsSubTabs } = await import('../src/components/hms/HmsParts');
const tabs = renderToStaticMarkup(h(HmsSubTabs, { label: 'Queue sections', value: 'appointments', onChange: () => {}, items: [{ key: 'queue', label: 'Live queue', count: 4 }, { key: 'appointments', label: 'Appointments', count: 7 }, { key: 'followups', label: 'Follow-ups' }] }));
assert(tabs.includes('role="tablist"') && (tabs.match(/role="tab"/g) || []).length === 3, 'sub-tabs are a tablist of 3 tabs');
assert((tabs.match(/aria-selected="true"/g) || []).length === 1 && />7</.test(tabs), 'one selected tab, counts shown');
const ws = read('src/pages/reception/ReceptionDeskWorkspace.tsx');
assert(/const V2_SECTIONS = \['today', 'queue', 'patients', 'fees', 'beds'\]/.test(ws), 'new-look menu: Today, Queue & appointments, Patients, Fees, Beds');
assert(/<CounterMenu/.test(ws) && /v2 \? \(/.test(ws), 'counter, Lobby TV and refresh live in one Counter menu in the new look');
assert(/\{!v2 && \(\s*<HmsKpiRow/.test(ws), 'KPI cards only in the old look (Today has its dashboard in the new look)');

/* ---------- step 4: queue table + side panel ---------- */
const q = read('src/pages/reception/RecQueueView.tsx');
assert(/if \(v2\) \{/.test(q) && /<HmsMasterDetail/.test(q), 'queue: table in the new look, list + detail kept for the old look');
assert(/<HmsTable<SharedQueueToken>/.test(q) && /maskPhone\(t\.phone\)/.test(q) && /stageOf\(t\)/.test(q), 'table rows show the stage and a masked phone');
assert(/label="Filter by stage"/.test(q) && /STAGES\.map/.test(q), 'stage tabs with counts filter the table');
assert(/aria-label="Close patient panel"/.test(q) && /renderDetail\(selected\)/.test(q), 'row click opens the same detail (all actions) in a side panel');
assert(/e\.stopPropagation\(\)/.test(q), 'the row button does not also open the panel');

/* ---------- step 5: appointments — count tiles, cards, day calendar ---------- */
const parts = await import('../src/components/hms/HmsParts');
const tiles = renderToStaticMarkup(h(parts.HmsCountTiles, { label: 'Appointment counts', value: 'BOOKED', onChange: () => {}, items: [{ key: 'all', label: 'Today', count: 7 }, { key: 'BOOKED', label: 'To arrive', count: 3, state: 'waiting' }, { key: 'CHECKED_IN', label: 'Checked in', count: 4, state: 'done' }] }));
assert((tiles.match(/aria-pressed="true"/g) || []).length === 1 && />7</.test(tiles) && tiles.includes('var(--st-waiting-bg)'), 'count tiles: one pressed, counts shown, stage colours');
const card = renderToStaticMarkup(h(parts.HmsListCard, { title: 'Priya Mehta', time: '9:30 AM', tag: { label: 'First consultation', state: 'new' }, code: 'APT-0422', status: 'Waiting · Dr. Rao', big: '#07', state: 'waiting', selected: true, onClick: () => {} }));
assert(card.includes('Priya Mehta') && card.includes('>#07<') && card.includes('border-left:4px solid var(--st-waiting-text)'), 'list card: name, big token, stage edge');
assert(card.includes('aria-pressed="true"') && card.includes('var(--font-mono)'), 'list card: selectable, codes in mono');
const cal = renderToStaticMarkup(h(parts.HmsDayCalendar, { label: 'Monday', start: 540, end: 660, step: 30, onSlot: () => {}, onEvent: () => {}, events: [
  { key: 'a', minute: 545, label: 'Suresh Naik', state: 'waiting' }, { key: 'b', minute: 550, label: 'Neha Joshi', state: 'done' }, { key: 'c', minute: 630, label: 'Meena Iyer', state: 'new', selected: true },
] }));
assert((cal.match(/role="row"/g) || []).length === 4, 'calendar: one row per 30 minutes (9:00–11:00)');
assert(/9:00 AM[\s\S]*Suresh Naik[\s\S]*Neha Joshi[\s\S]*9:30 AM/.test(cal), 'calendar: events land in their slot row');
assert(cal.includes('aria-label="Book at 9:30 AM"') && cal.includes('aria-label="Book at 10:00 AM"'), 'calendar: empty rows offer booking');
assert((cal.match(/aria-pressed="true"/g) || []).length === 1, 'calendar: the selected appointment is marked');
const ap = read('src/pages/reception/RecAppointmentsView.tsx');
assert(/if \(v2\) \{/.test(ap) && /<HmsDayCalendar/.test(ap) && /<HmsListCard/.test(ap) && /<HmsCountTiles/.test(ap), 'appointments: tiles + cards + day calendar in the new look');
assert(/act\.book\(\{ date, doctor:/.test(ap), 'an empty calendar slot opens the same booking pop-up, pre-filled');

/* ---------- step 6: walk-in pop-up and the token toast ---------- */
const choice = renderToStaticMarkup(h(parts.HmsChoiceChips, { label: 'Visit type', value: 'WALK_IN', onChange: () => {}, items: [{ key: 'WALK_IN', label: 'New consultation' }, { key: 'FOLLOW_UP', label: 'Follow-up', disabled: true }, { key: 'EMERGENCY', label: 'Emergency' }] }));
assert(choice.includes('role="radiogroup"') && (choice.match(/role="radio"/g) || []).length === 3, 'choice chips are a radio group');
assert((choice.match(/aria-checked="true"/g) || []).length === 1 && choice.includes('disabled=""'), 'one choice checked; unavailable choice disabled');
const prim = await import('../src/components/hms/HmsPrimitives');
const toast = renderToStaticMarkup(h(prim.HmsToast, { toast: { id: 1, message: 'Token created · Priya Mehta', tone: 'success', badge: 'Token #07' }, onClose: () => {} }));
assert(toast.includes('Token created · Priya Mehta') && toast.includes('>Token #07<'), 'toast shows the token as a badge');
const modals = read('src/pages/reception/ReceptionModals.tsx');
assert(/<HmsChoiceChips[\s\S]{0,80}label="Visit type"/.test(modals) && /<HmsChoiceChips[\s\S]{0,80}label="Payment mode"/.test(modals), 'walk-in (new look): visit type and payment mode as chips');
assert(/Add a reason/.test(modals), 'walk-in (new look): reason tucked behind a link');
assert(/show\(`Token created · \$\{t\.patient\}`, 'success', `Token \$\{tokenLabel\(t\.token\)\}`\)/.test(read('src/pages/reception/ReceptionDeskWorkspace.tsx')), 'after a walk-in the toast names the patient and shows the token badge');

/* ---------- step 7: OPD case paper with a barcode ---------- */
const bc = await import('../src/lib/barcode');
assert(bc.CODE128.length === 107 && bc.CODE128.slice(0, 106).every((p: string) => [...p].reduce((n, d) => n + Number(d), 0) === 11), 'Code 128: 106 symbols of 11 modules each');
assert([...bc.CODE128[106]].reduce((n, d) => n + Number(d), 0) === 13 && new Set(bc.CODE128).size === 107, 'Code 128: 13-module stop, every pattern unique');
assert(bc.code128Values('PJJ123C').join(',') === '104,48,42,42,17,18,19,35,55,106', 'Code 128 B: start, data, checksum (879 mod 103 = 55), stop');
const svg = bc.code128Svg('UHID-000123', { height: 40 });
assert(svg.startsWith('<svg') && svg.includes('aria-label="UHID-000123"') && (svg.match(/<rect /g) || []).length > 20, 'barcode is an SVG with its text as the label');
const cp = await import('../src/pages/reception/casePaper');
const html = cp.buildCasePaperHtml({ hospital: 'Lotus <Hospital>', token: '#07', patient: 'Priya Mehta', age: 35, gender: 'FEMALE', weightKg: undefined, uhid: 'UHID-000123', phone: '+91 9876543177', aptNo: 'APT-20261203-0007', when: '03/12/2026 · 10:42', doctor: 'Dr. Manoj Rao' });
assert(html.includes('OPD case paper') && html.includes('#07') && html.includes('UHID-000123') && html.includes('Dr. Manoj Rao'), 'case paper: title, token box, UHID, doctor');
assert(html.includes('Lotus &lt;Hospital&gt;'), 'case paper: text is escaped');
assert(html.includes('+91 9876543177'), 'case paper: full phone (paper stays with the patient)');
assert(/Complaints[\s\S]*Diagnosis[\s\S]*Rx/.test(html) && html.includes('<svg'), 'case paper: blank Complaints / Diagnosis / Rx areas and the barcode');
assert(html.includes('35 y / Female / ____ kg'), 'case paper: age / gender / weight with a blank to fill');
assert(/printCasePaper\(/.test(read('src/pages/reception/RecQueueView.tsx')), 'queue panel offers "Case paper"');

/* ---------- step 8: one "New visit" pop-up ---------- */
const vf = await import('../src/pages/reception/visitForm');
assert(vf.splitName('  Priya   Mehta Shah ').first === 'Priya' && vf.splitName('Priya Mehta Shah').last === 'Mehta Shah', 'full name splits into first and last');
assert(vf.quickRegisterError({ name: '', gender: 'FEMALE', age: '35', phone: '9876543177' }) === 'Enter the patient name', 'quick register: name required');
assert(vf.quickRegisterError({ name: 'Priya', gender: '', age: '35', phone: '9876543177' }) === 'Choose a gender', 'quick register: gender required');
assert(vf.quickRegisterError({ name: 'Priya', gender: 'FEMALE', age: '', phone: '9876543177' }) === 'Enter the age', 'quick register: age required');
assert(vf.quickRegisterError({ name: 'Priya', gender: 'FEMALE', age: '35', phone: '98765' }) === 'Enter a 10-digit mobile number', 'quick register: 10-digit mobile');
assert(vf.quickRegisterError({ name: 'Priya', gender: 'FEMALE', age: '35', phone: '+91 98765 43177' }) === 'Enter the surname as well (first name and surname)', 'quick register: a one-word name asks for the surname (R8: the server refuses a blank surname)');
assert(vf.quickRegisterError({ name: 'Priya Sharma', gender: 'FEMALE', age: '35', phone: '+91 98765 43177' }) === '', 'quick register: valid');
const pats = [{ uhid: 'U1', firstName: 'Priya', lastName: 'Mehta', phone: '9876543177', age: 35 }, { uhid: 'U2', firstName: 'Amit', lastName: 'Desai', phone: '9000000000', age: 25 }];
// family mobile (18 Dec 2026): the same mobile is a family, not a duplicate — it is listed by the family list instead
assert(vf.possibleDuplicates(pats, { name: 'Someone', gender: 'F', age: '30', phone: '+91 98765 43177' }).length === 0, 'the same mobile alone is not a duplicate (a family may share it)');
assert(vf.possibleDuplicates(pats, { name: 'amit desai', gender: 'M', age: '26', phone: '' }).map((p: { uhid: string }) => p.uhid).join() === 'U2', 'duplicate by name and age');
assert(vf.prefillFromQuery('9876543177').phone === '9876543177' && vf.prefillFromQuery('Ravi Kumar').name === 'Ravi Kumar', 'search text pre-fills name or mobile');
const rm = read('src/pages/reception/ReceptionModals.tsx');
assert(/export const VisitWhen/.test(rm) && (rm.match(/<VisitWhen/g) || []).length === 2, 'both pop-ups carry the Now / Later choice');
assert((rm.match(/title=\{v2 (&& !existing )?\? 'New visit'/g) || []).length === 2, 'both pop-ups are titled "New visit" in the new look (a reschedule keeps its own title)');
assert(/export const QuickRegister/.test(rm) && /await patientJourneyService\.createPatient\(/.test(rm.slice(rm.indexOf('export const QuickRegister'), rm.indexOf('/* ---------------- patient picker'))), 'quick register uses the same registration call (the server gives the UHID, R10)');
assert(/More details/.test(rm), 'quick register can open the full form');
const ws8 = read('src/pages/reception/ReceptionDeskWorkspace.tsx');
assert(/label: 'New visit'/.test(ws8) && /v2 \? \[/.test(ws8), 'new look header: Call next + New visit');
assert(/KeyN: v2 \? \(\) => act\.walkIn\(\)/.test(ws8), 'Alt+N opens a new visit in the new look');
assert(/onSwitch=\{/.test(ws8), 'switching Now / Later keeps the patient and doctor');
assert(!/Register new patient/.test(read('src/pages/reception/RecTodayView.tsx')), 'Today card no longer has its own register button');

/* ---------- step 9: the detail panel in the new look (shared by every list + detail screen) ---------- */
look('v1');
const dh1 = renderToStaticMarkup(h(prim.HmsDetailHeader, { title: 'Dr. Nikhil', subtitle: 'ENT', badge: h('span', null, 'Free') }));
const ss1 = renderToStaticMarkup(h(prim.HmsStatStrip, { items: [{ label: 'Waiting', value: 0 }, { label: 'Fee', value: 'Rs. 600', note: 'Follow-up Rs. 600' }] }));
const sec1 = renderToStaticMarkup(h(prim.HmsSection, { title: 'Waiting · 0' }, 'Nobody waiting'));
look('v2');
const dh2 = renderToStaticMarkup(h(prim.HmsDetailHeader, { title: 'Dr. Nikhil', subtitle: 'ENT', badge: h('span', null, 'Free') }));
const ss2 = renderToStaticMarkup(h(prim.HmsStatStrip, { items: [{ label: 'Waiting', value: 0 }, { label: 'Fee', value: 'Rs. 600', note: 'Follow-up Rs. 600' }] }));
const sec2 = renderToStaticMarkup(h(prim.HmsSection, { title: 'Waiting · 0' }, 'Nobody waiting'));
const ft2 = renderToStaticMarkup(h(prim.HmsDetailFooter, null, 'x'));
assert(!dh1.includes('data-look="v2"') && !ss1.includes('data-look="v2"') && !sec1.includes('data-look="v2"'), 'old look: detail header, number strip and sections unchanged');
assert(dh2.includes('data-look="v2"') && dh2.includes('var(--fs-xl)'), 'new look: bigger title in the detail header');
assert(ss2.includes('data-look="v2"') && (ss2.match(/border:1px solid var\(--border-card\)/g) || []).length === 2 && !ss2.includes('text-transform:uppercase'), 'new look: numbers as small tiles with sentence-case labels');
assert(sec2.includes('data-look="v2"') && !sec2.includes('text-transform:uppercase') && sec2.includes('aria-expanded="true"'), 'new look: section titles in sentence case, still collapsible');
assert(ft2.includes('var(--surface-subtle)'), 'new look: footer sits on a light band');
const mdSrc = read('src/components/hms/HmsMasterDetail.tsx');
assert(/title=\{v2 \? description : undefined\}/.test(mdSrc), 'new look: the list description becomes a tooltip on its title');
const dv = read('src/pages/reception/RecDoctorsView.tsx');
assert(/doctorTitle\(d\.name\)/.test(dv) && /if \(v2\)/.test(dv), 'doctor panel: tidy name and one row of buttons in the new look');
const { doctorTitle } = await import('../src/pages/reception/stages');
assert(doctorTitle('Dr. Dr. Nikhil') === 'Dr. Nikhil' && doctorTitle('dr Rao') === 'Dr. Rao' && doctorTitle('Nikhil') === 'Nikhil', 'a repeated "Dr." is shown once');

const calls = (src: string) => [...new Set([...src.matchAll(/\b(opdActions|patientJourneyService)\.(\w+)\(/g)].map((m) => `${m[1]}.${m[2]}`))].sort().join(' ');
const before = (f: string) => execSync(`git show 2390ba7:frontend/src/pages/reception/${f}`, { encoding: 'utf-8' });
/* ---------- step 10: the other Reception screens — table + side panel, bed cards ---------- */
const MD = (await import('../src/components/hms/HmsMasterDetail')).HmsMasterDetail;
const mdProps = (sel: string | null) => ({
  listId: 'pt', title: 'Patient directory', description: 'All registered patients.', total: 2, search: '', onSearch: () => {}, searchPlaceholder: 'Search',
  rows: [{ key: 'p:1', title: 'Priya Mehta', sub: 'UHID-1 · F · 35 y', metaLeft: '98XXX XX177', metaRight: 'Self pay', badge: h('span', null, 'Active') }, { key: 'p:2', title: 'Amit Desai', sub: 'UHID-2', metaLeft: '90XXX XX000', metaRight: 'Insurance' }],
  selectedKey: sel, onSelect: () => {}, detailLabel: 'Patient', emptyText: 'none', renderDetail: (k: string | null) => h('div', null, `detail ${k}`),
  layout: 'table' as const, tableHeaders: { title: 'Patient', metaLeft: 'Mobile', metaRight: 'Payer', badge: 'Status' },
});
look('v1');
const t1 = renderToStaticMarkup(h(MD, mdProps('p:1')));
assert(!t1.includes('<table') && t1.includes('role="listbox"'), 'old look: the same list + detail as before');
look('v2');
const t2a = renderToStaticMarkup(h(MD, mdProps(null)));
assert(t2a.includes('<table') && /PATIENT|Patient<\/th>/.test(t2a) && t2a.includes('>Mobile<') && t2a.includes('>Payer<') && t2a.includes('>Status<'), 'new look: a table with named columns');
assert(t2a.includes('Priya Mehta') && t2a.includes('UHID-1 · F · 35 y') && !t2a.includes('detail '), 'rows show name and sub-line; no panel until a row is chosen');
const t2b = renderToStaticMarkup(h(MD, mdProps('p:1')));
assert(t2b.includes('detail p:1') && t2b.includes('aria-label="Close Patient panel"') && t2b.includes('aria-selected="true"'), 'choosing a row opens the same detail in a side panel');
for (const f of ['RecPatientsView', 'RecFeesView', 'RecNoShowFeesView', 'RecFollowUpsView', 'RecShiftView']) {
  assert(/layout="table"/.test(read(`src/pages/reception/${f}.tsx`)) && /tableHeaders=\{/.test(read(`src/pages/reception/${f}.tsx`)), `${f}: table layout in the new look`);
}
assert(/maskPhone\(p\.phone\)/.test(read('src/pages/reception/RecPatientsView.tsx')), 'patient list masks the mobile in the new look');
const beds = read('src/pages/reception/RecBedsView.tsx');
assert(/if \(v2\)|\{v2 \? \(/.test(beds) && /<HmsBedCard/.test(beds) && /<HmsCountTiles/.test(beds), 'day-care beds: bed cards with count tiles in the new look');
// integration R1 (gap doc 28.1) adds exactly one call to the patient directory: keep a server patient on this desk
// Task 6b (7 Dec 2026): signed in, a follow-up can be booked for any server patient, so the button asks opdActions.server()
const added: Record<string, string[]> = { 'RecPatientsView.tsx': ['patientJourneyService.rememberPatient'], 'RecFollowUpsView.tsx': ['opdActions.server'] };
const dropped: Record<string, string[]> = { 'RecShiftView.tsx': ['patientJourneyService.openCounterSession'] };   // D2: no browser-only reopen
for (const f of ['RecPatientsView.tsx', 'RecFeesView.tsx', 'RecNoShowFeesView.tsx', 'RecFollowUpsView.tsx', 'RecShiftView.tsx', 'RecBedsView.tsx']) {
  const expected = [...new Set([...calls(before(f)).split(' ').filter((c) => c && !(dropped[f] || []).includes(c)), ...(added[f] || [])])].sort().join(' ');
  assert(expected === calls(read(`src/pages/reception/${f}`)), `${f} makes the same server calls as before${added[f] ? ' plus ' + added[f].join(', ') : ''}`);
}

/* ---------- the safety net, every step ---------- */
// integration D2 (gap doc 28.1): the counter shift comes from the server, so the browser-only shift calls are gone (and nothing else)
const removed: Record<string, string[]> = {
  'ReceptionModals.tsx': ['patientJourneyService.closeCounterSession', 'patientJourneyService.getCounterSession', 'patientJourneyService.openCounterSession'],
};
for (const f of ['ReceptionDeskWorkspace.tsx', 'RecQueueView.tsx', 'RecAppointmentsView.tsx', 'ReceptionModals.tsx']) {
  // R10: new patients get the server's UHID; Task 6b: the picker keeps a server patient on this desk, and edits wait for the server
  const extra = f === 'ReceptionModals.tsx' ? ['patientJourneyService.createPatient', 'patientJourneyService.rememberPatient', 'patientJourneyService.updatePatient'] : [];
  const expected = [...new Set([...calls(before(f)).split(' ').filter((c) => c && !(removed[f] || []).includes(c)), ...extra])].sort().join(' ');
  assert(expected === calls(read(`src/pages/reception/${f}`)), `${f} makes the same server calls as before${removed[f] ? ' minus the browser-only shift' : ''}`);
}

/* ---------- integration R1 (gap doc 28.1): the patient directory also lists the hospital's patients from the server ---------- */
const sp = await import('../src/pages/reception/serverPatients');
const server = { id: 'u1', uhid: 'NH-0042', firstName: 'Asha', lastName: 'Rao', dateOfBirth: '1990-06-15', gender: 'FEMALE', bloodGroup: 'B+',
  phoneNumber: '9876543210', email: '', emergencyContactName: 'Ravi Rao', emergencyContactPhone: '9000000000', address: 'MG Road',
  allergies: ['Penicillin'], chronicConditions: [], createdAt: '2026-11-01T10:00:00Z' };
const asha = sp.fromServerPatient(server, new Date('2026-12-06'));
assert(asha.uhid === 'NH-0042' && asha.firstName === 'Asha' && asha.lastName === 'Rao' && asha.phone === '9876543210', 'R1: a server patient keeps UHID, name and mobile');
assert(asha.age === 36 && asha.dob === '1990-06-15' && asha.gender === 'FEMALE' && asha.bloodGroup === 'B+', 'R1: age is worked out from the date of birth');
assert(asha.emergencyContact === 'Ravi Rao · 9000000000' && asha.allergies?.join() === 'Penicillin', 'R1: emergency contact and allergies come across');
assert(asha.visitsCount === 0 && asha.outstandingDue === 0 && asha.insurance === '' && asha.idNumber === '', 'R1: desk-only fields start empty (no made-up dues or payer)');
assert(sp.fromServerPatient({ ...server, dateOfBirth: '' }, new Date('2026-12-06')).age === null && sp.fromServerPatient({ ...server, dateOfBirth: '1900-01-01' }, new Date('2026-12-06')).age === null, 'R1 + D6: no date of birth, or the unidentified placeholder, gives no age (shown as "age —")');

const local = [{ ...asha, outstandingDue: 250, visitsCount: 3 }];
const other = sp.fromServerPatient({ ...server, uhid: 'NH-0050', firstName: 'Vikram' }, new Date('2026-12-06'));
const merged = sp.mergePatients(local, [asha, other]);
assert(merged.length === 2 && merged.filter((p) => p.uhid === 'NH-0042').length === 1, 'R1: one row per UHID when the desk and the server both have the patient');
assert(merged[0].outstandingDue === 250 && merged[0].visitsCount === 3, "R1: this desk's row is kept (it holds dues and visits the server list does not)");
assert(merged[1].uhid === 'NH-0050', 'R1: patients only on the server are added after the desk ones');

assert(sp.serverQuery('') === '' && sp.serverQuery('   ') === '', 'R1: an empty search asks the server for its newest patients');
assert(sp.serverQuery('a') === null && sp.serverQuery(' a ') === null, 'R1: one letter does not ask the server');
assert(sp.serverQuery(' asha ') === 'asha', 'R1: two letters or more ask the server, trimmed');

assert(sp.directoryNote({ count: 30, query: '', failed: false }) === 'Showing the newest 30 patients from the hospital list. Search to find anyone else.', 'R1: says when only the newest 30 are shown');
assert(sp.directoryNote({ count: 12, query: '', failed: false }) === '' && sp.directoryNote({ count: 30, query: 'ra', failed: false }) === '', 'R1: no note for a short list or a search');
// Task 6b: there is no browser patient list any more, only the patients opened at this desk since sign-in
assert(sp.directoryNote({ count: 0, query: '', failed: true }) === 'Could not load patients from the hospital server. Only patients opened at this desk since sign-in are shown.', 'R1: says plainly when the server list could not be loaded');

const spSrc = read('src/pages/reception/useServerPatients.ts');
assert(/api\.get[^(]*\(\s*'\/patients\/'/.test(spSrc) && /setTimeout/.test(spSrc), 'R1: the directory asks GET /patients/, after a short pause in typing');
assert(/useServerPatients\(/.test(read('src/pages/reception/RecPatientsView.tsx')), 'R1: the patient directory uses the server list');
const pjs = read('src/services/patientJourneyService.ts');
const rememberAt = pjs.indexOf('  rememberPatient(');
const remember = rememberAt < 0 ? '' : pjs.slice(rememberAt, pjs.indexOf('\n  },', rememberAt));
assert(remember.includes("'nh_patients'") && !/api\./.test(remember), 'R1: a server patient used at the desk is kept on this desk only (no write back to the server)');

/* ---------- integration R6 (gap doc 28.1): a saved patient reaches the server with only what the desk filled in ---------- */
const { patientSyncBody } = await import('../src/services/patientSyncBody');
const today = new Date('2026-12-06');
const quick = { uhid: 'NH-0101', firstName: ' Meena ', lastName: 'Shah', phone: ' 9812345678 ', dob: '', age: 34, gender: '', bloodGroup: '',
  idType: 'Aadhaar', idNumber: '', emergencyContact: '', insurance: 'Self pay', visitsCount: 0, outstandingDue: 0, allergies: [], chronicConditions: [] };
const qb = patientSyncBody(quick, today);
assert(qb.uhid === 'NH-0101' && qb.firstName === 'Meena' && qb.lastName === 'Shah' && qb.phoneNumber === '9812345678', 'R6: UHID, name and mobile are sent, trimmed');
assert(qb.dateOfBirth === '1992-01-01', 'R6: only an age known: the birth date is 1 January of that year (not 1990-01-01)');
assert(!('bloodGroup' in qb), 'R6: an unknown blood group is not sent (was "O+")');
assert(!('gender' in qb), 'R6: an empty gender is not sent (was "MALE")');
assert(!('emergencyContactName' in qb) && !('emergencyContactPhone' in qb), "R6: no emergency contact is sent when none was entered (the patient's own mobile was sent)");
const full = { ...quick, dob: '1985-03-20', age: 41, gender: 'Female', bloodGroup: 'AB-', emergencyContact: 'Raj Shah 9000011111', allergies: ['Sulfa'], chronicConditions: ['Asthma'] };
const fb = patientSyncBody(full, today);
assert(fb.dateOfBirth === '1985-03-20' && fb.gender === 'FEMALE' && fb.bloodGroup === 'AB-', 'R6: a known birth date, gender and blood group are sent as entered');
assert(fb.emergencyContactName === 'Raj Shah 9000011111' && !('emergencyContactPhone' in fb), 'R6: the emergency contact text is sent as the contact, with no made-up phone');
assert(fb.allergies?.join() === 'Sulfa' && fb.chronicConditions?.join() === 'Asthma', 'R6: allergies and long-term conditions are sent');
assert(!('dateOfBirth' in patientSyncBody({ ...quick, age: 0 }, today)), 'R6: no birth date and no age: no birth date is sent');
assert(!('bloodGroup' in patientSyncBody({ ...full, bloodGroup: 'Unknown' }, today)), 'R6: blood group "Unknown" is not sent');
assert(!('dateOfBirth' in patientSyncBody({ ...quick, dob: '15/06/1990' }, today)), 'R6: a birth date in another format is not replaced by an age-based one');
const reg = pjs.slice(pjs.indexOf('  registerPatient('), pjs.indexOf('\n  },', pjs.indexOf('  registerPatient(')));
assert(/patientSyncBody\(patient\)/.test(reg) && !/'O\+'|1990-01-01|'MALE'/.test(reg), 'R6: registerPatient sends patientSyncBody, with no made-up defaults');

/* ---------- integration R8 (gap doc 28.1): the full Register / Edit form asks for the surname ---------- */
assert(/<HmsField label="Last name" htmlFor="rp-last" required>/.test(rm), 'R8: Register / Edit marks Last name as required');
assert(/!f\.lastName\.trim\(\) \? 'Last name is required'/.test(rm), 'R8: Register / Edit will not save without a last name');

/* ---------- integration D2 (gap doc 28.1): the desk works on the server's counter shift ---------- */
const ss = await import('../src/pages/reception/serverShift');
const none = { has_active_shift: false, shift_id: null, counter_code: null, counter_name: null, cashier_name: null, started_at: null, status: null,
  opening_float: 0, expected_cash_in_drawer: 0, cash_collected: 0, upi_collected: 0, card_collected: 0, counters: [] };
const loading = ss.deskSessionFrom(null, 'loading');
assert(loading.status === 'CLOSED' && loading.counterNumber === 'Checking counter…' && loading.openingFloat === 0, 'D2: while the server answers, no shift is invented (no "Desk #1", no float)');
assert(ss.deskSessionFrom(null, 'failed').counterNumber === 'Counter not confirmed' && ss.deskSessionFrom(null, 'failed').status === 'CLOSED', 'D2: an unreachable server never opens a made-up shift');
const noShift = ss.deskSessionFrom(none, 'ok');
assert(noShift.status === 'CLOSED' && noShift.counterNumber === 'No counter open', 'D2: no server shift means the counter is closed');
const openS = { ...none, has_active_shift: true, shift_id: 'sh-1', counter_code: 'RCP-01', counter_name: 'Reception counter 1', cashier_name: 'Emma Desk',
  started_at: '2026-12-06T09:05:00+05:30', status: 'OPEN', opening_float: 2000, expected_cash_in_drawer: 2500, cash_collected: 500 };
const o = ss.deskSessionFrom(openS, 'ok');
assert(o.status === 'OPEN' && o.id === 'sh-1' && o.counterNumber === 'Reception counter 1' && o.receptionistName === 'Emma Desk' && o.openingFloat === 2000, 'D2: an open server shift shows its counter, cashier and float');
assert(o.expectedCash === 2500 && /^\d{2}:\d{2}$/.test(o.openedAt), 'D2: the expected drawer is the server figure; opened at is a time');
assert(ss.deskSessionFrom(openS, 'failed').status === 'OPEN', 'D2: a failed refresh keeps the last shift the server confirmed');
const pend = { ...openS, has_active_shift: false, status: 'PENDING_APPROVAL', closing: { submitted_at: '2026-12-06T17:00:00+05:30', cashier_note: 'short by 20 · handed to Ravi',
  tenders: [{ tender: 'CASH', expected: 2500, counted: 2480, variance: -20 }, { tender: 'UPI', expected: 0, counted: 0, variance: 0 }] } };
const c = ss.deskSessionFrom(pend, 'ok');
assert(c.status === 'CLOSED' && c.countedCash === 2480 && c.expectedCash === 2500 && c.variance === -20 && c.notes === 'short by 20 · handed to Ravi' && !!c.closedAt, 'D2: a closed shift shows the server count, expected cash and difference');
assert(ss.shiftStatusNote('PENDING_APPROVAL') === 'Waiting for billing sign-off' && ss.shiftStatusNote('UNDER_INVESTIGATION') === 'Billing is looking into the difference' && ss.shiftStatusNote('OPEN') === '', 'D2: what happens after closing, in plain words');
assert(ss.closeNeedsNote(0) === false && ss.closeNeedsNote(0.5) === true && ss.closeNeedsNote(-20) === true, 'D2: any cash difference needs a note (the server refuses one without)');
assert(ss.MIN_NOTE === 5, 'D2: the note is at least 5 characters, as on the server');
assert(JSON.stringify(ss.openShiftBody('RCP-01', '2000')) === JSON.stringify({ counter_code: 'RCP-01', opening_float: 2000 }), 'D2: open sends the chosen counter and the float');
assert(JSON.stringify(ss.closeShiftBody('2480', 'short by 20', 'Ravi')) === JSON.stringify({ physical_cash_count: 2480, notes: 'short by 20 · handed over to Ravi' }), 'D2: close sends the count; the handover goes in the note');
assert(ss.closeShiftBody('2500', '', '').notes === '', 'D2: no note, no handover: an empty note');
assert(ss.serverError({ response: { data: { error: 'COUNTER-01 is in use' } } }, 'x') === 'COUNTER-01 is in use' && ss.serverError({ response: { data: { detail: 'No' } } }, 'x') === 'No' && ss.serverError(new Error('net'), 'Could not open') === 'Could not open', 'D2: the server reason is shown, else a plain message');
const rdD2 = read('src/pages/reception/receptionData.ts');
assert(!/getCounterSession/.test(rdD2) && /api\.get<ServerShiftSummary>\('\/billing\/shifts\/current\/'\)/.test(rdD2) && /deskSessionFrom\(/.test(rdD2), 'D2: the desk session comes from GET /billing/shifts/current/, not the browser');
assert(/api\.post\('\/billing\/shifts\/open\/', openShiftBody\(/.test(rdD2) && /api\.post\('\/billing\/shifts\/close\/', closeShiftBody\(/.test(rdD2), 'D2: open and close go to the server');
const smD2 = rm.slice(rm.indexOf('export const ShiftModal'), rm.indexOf('/* ---------------- day-care beds'));
assert(!/nh_counter_session|openCounterSession|closeCounterSession|localStorage/.test(smD2), 'D2: the shift pop-up keeps nothing in the browser');
assert(/<select id="sh-counter"/.test(smD2) && !/id="sh-desk"/.test(smD2) && /disabled=\{!!c\.occupied_by\}/.test(smD2), 'D2: the counter is chosen from the server list; a counter in use cannot be chosen');
const svD2 = read('src/pages/reception/RecShiftView.tsx');
assert(!/Reopen shift|openCounterSession/.test(svD2) && /shiftStatusNote\(/.test(svD2), 'D2: no browser-only reopen; a closed shift says what happens next');
assert(!/title: `\$\{s\.counterNumber\}/.test(svD2) && !/sub: `\$\{s\.receptionistName/.test(svD2) && /title: shiftLabel, badge:/.test(svD2) && /sub: who,/.test(svD2) && /const shiftLabel = s\.shift \?/.test(svD2) && /s\.id \?/.test(svD2), 'D2: with no server shift the row reads cleanly (no "No counter open ·", no "— · since —")');

/* ---------- integration R9 (gap doc 28.1): the registration wizard sends the patient to the server once ---------- */
const wiz = read('src/pages/reception/components/PatientRegistrationWizardModal.tsx');
const wizSave = wiz.slice(wiz.indexOf('const handleCompleteRegistration'), wiz.indexOf('  return (', wiz.indexOf('const handleCompleteRegistration')));
assert(!/api\.(post|put|patch)\(/.test(wiz) && !/import api from/.test(wiz), 'R9: the wizard makes no server call of its own');
assert((wizSave.match(/patientJourneyService\.createPatient\(/g) || []).length === 1 && !/registerPatient\(/.test(wizSave), 'R9: one server save (since R10 through createPatient: one POST /patients/, the server gives the UHID)');

/* ---------- integration R10 (gap doc 28.1): a new patient's UHID comes from the server, never from this browser ---------- */
const { newPatientBody, createPatientError } = await import('../src/services/patientSyncBody');
const nb = newPatientBody({ ...quick, uhid: 'UHID-202609-00001' }, today);
assert(!('uhid' in nb) && nb.firstName === qb.firstName && nb.phoneNumber === qb.phoneNumber && nb.dateOfBirth === qb.dateOfBirth, 'R10: a new patient is sent without a UHID (the server numbers it), with the same R6 fields');
assert(createPatientError({ code: 'ERR_NETWORK' }) === 'Could not register: cannot reach the hospital server. Nothing was saved.', 'R10: server down: nothing saved, said plainly');
assert(createPatientError({ response: { status: 400, data: { dateOfBirth: ['This field is required.'] } } }) === 'Could not register: dateOfBirth: This field is required.', 'R10: the server reason for a refused form is shown');
assert(createPatientError({ response: { status: 500, data: '<html>' } }) === 'Could not register the patient. Nothing was saved.', 'R10: any other failure: a plain message');
const createSrc = pjs.slice(pjs.indexOf('  async createPatient('), pjs.indexOf('\n  },', pjs.indexOf('  async createPatient(')));
assert(/await api\.post<[^>]*>\('\/patients\/', newPatientBody\(/.test(createSrc) && /res\.data\?\.uhid/.test(createSrc) && createSrc.indexOf('localStorage.setItem') > createSrc.indexOf('await api.post'), 'R10: createPatient saves in this browser only after the server answered, under the server UHID');
const rmSrc = read('src/pages/reception/ReceptionModals.tsx');
assert(!/nextUhid/.test(rmSrc) && !/export const nextUhid/.test(read('src/pages/reception/receptionData.ts')), 'R10: the desk no longer makes UHIDs (nextUhid is gone)');
const regSave = rmSrc.slice(rmSrc.indexOf('export const RegisterPatientModal'), rmSrc.indexOf('  return (', rmSrc.indexOf('export const RegisterPatientModal')));
// Task 6b: signed in, the edit waits for the server (updatePatient); only the demo sign-in edits this browser's copy
assert(/if \(e\) \{\s*if \(!opdActions\.server\(\)\) \{\s*patientJourneyService\.registerPatient\(p\);/.test(regSave) && /await patientJourneyService\.updatePatient\(p\);\s*onSaved\(p, next\);/.test(regSave) && /await patientJourneyService\.createPatient\(/.test(regSave), 'R10: Register: an edit updates the known UHID; a new patient is created on the server');
assert(/disabled=\{busy\}/.test(regSave + rmSrc.slice(rmSrc.indexOf('export const RegisterPatientModal'))) && /'Registering…'/.test(rmSrc), 'R10: the buttons wait while the server answers');
const wizR10 = read('src/pages/reception/components/PatientRegistrationWizardModal.tsx');
assert(!/UHID-202609|uhidNumber/.test(wizR10) && /await patientJourneyService\.createPatient\(/.test(wizR10) && /role="alert"/.test(wizR10), 'R10: the wizard gets the UHID from the server and shows why it could not register');

const earlyReturn = wizR10.indexOf('if (!isOpen) return null;');
const lastHook = Math.max(wizR10.lastIndexOf('useState'), wizR10.lastIndexOf('useEffect('));
assert(earlyReturn > lastHook, 'R10: every hook runs before "closed: render nothing" (the pharmacy keeps the wizard mounted and opens it by isOpen)');

// Step 3 O3 (9 Dec 2026): only the reception desk asks for its counter shift (others were refused 403 every 15 s)
const recData = read('src/pages/reception/receptionData.ts');
assert(/const deskShiftUser = /.test(recData) && /if \(!deskShiftUser\(\)\)/.test(recData), 'O3: only reception desk roles ask the server for a counter shift');

// D9b (13 Dec 2026): how the patient paid is chosen at the desk, never assumed to be cash
const deskModals = read('src/pages/reception/ReceptionModals.tsx');
assert(!/useState\('CASH'\)/.test(deskModals) && (deskModals.match(/const \[mode, setMode\] = useState\(''\);/g) || []).length === 2, 'D9b: both desk payment modes start empty');
assert(deskModals.includes("if (payNow && canCollect && fee.total > 0 && !mode) return notify('Choose how the patient paid.', 'error');"), 'D9b: a token with money taken needs the payment mode');
assert(deskModals.includes("setModeError('Choose how the patient paid.')"), 'D9b: Mark paid needs the payment mode');
assert(/id="wk-mode"[^\n]*\n\s*<option value="">Choose…<\/option>/.test(deskModals) && /id="cf-mode"[^\n]*\n\s*<option value="">Choose…<\/option>/.test(deskModals), 'D9b: payment mode selects start at "Choose…"');
const noShow = read('src/pages/reception/RecNoShowFeesView.tsx');
assert(!/mode: 'CASH'/.test(noShow) && (noShow.match(/mode: '' \}/g) || []).length === 4, 'D9b: no-show refund mode starts empty');
assert(/form\.decision !== 'REFUND' \|\| !!form\.mode/.test(noShow) && /id="ns-mode"[^\n]*\n\s*<option value="">Choose…<\/option>/.test(noShow), 'D9b: a refund needs "Refund by" chosen');

/* ---------- family mobile task 2 (18 Dec 2026): one mobile for a family; the register reason on screen ---------- */
{
  const fm = vf as unknown as { lastTen: (p: string) => string; sameMobile: <P extends { phone: string }>(ps: P[], phone: string) => P[] };
  assert(typeof fm.lastTen === 'function' && fm.lastTen('+91 95616-75700') === '9561675700' && fm.lastTen('95616') === '', 'family: a mobile is its last 10 digits');
  const family = Array.from({ length: 12 }, (_, i) => ({ uhid: `F${i}`, firstName: `K${i}`, lastName: 'Sonar', age: 10 + i,
    phone: ['9561675700', '+91 95616 75700', '095616-75700'][i % 3] }));
  assert(fm.sameMobile([...family, { uhid: 'X', firstName: 'Other', lastName: 'P', age: 30, phone: '9000000001' }], '95616 75700').length === 12,
    'family: everyone on the mobile, however typed, with no cap on the list');
  const vfSrc = read('src/pages/reception/visitForm.ts'), fam = read('src/pages/reception/useMobileFamily.ts');
  assert(fam.includes("api.get<MobileFamily>('/patients/mobile/', { params: { phone: key } })"), 'family: the list, the count and the limit come from the server');
  assert(!/FAMILY_MAX|of 10 used|already has 10|\b10 patients\b/.test(vfSrc + rm + fam), 'family: the screen keeps no copy of the limit (it is the server\'s)');
  for (const text of ['This mobile is used by ', 'Use this patient', 'A different person? Register them on the same number (', ' used).',
    'This mobile already has ${limit} patients. Use another number.', 'Same name and age: ', 'If it is the same person, use the existing record.'])
    assert(rm.includes(text), `family: the forms say "${text}"`);
  assert(!rm.includes('Already registered?') && !rm.includes('Possible duplicate:'), 'family: the old duplicate wording is gone');
  assert((rm.match(/<MobileFamilyNotice /g) || []).length === 2, 'family: both registration forms show the family list');
  assert(rm.includes('{showReason && reason && (') && rm.includes('role="status"'), 'register reason: shown as text under the button, not only as a tooltip');
  assert(read('scripts/api-routes.json').includes('"api/v1/patients/mobile/?"'), 'family: the route list knows /patients/mobile/');
}

/* ---------- panel task 1 (18 Dec 2026): which patient-panel action goes where, by stage ---------- */
{
  const has = fs.existsSync(path.join(process.cwd(), 'src/pages/reception/recPanelActions.ts'));
  assert(has, 'panel: the action rules exist');
  const PA = await import('../src/pages/reception/recPanelActions');
  const base = { stage: 'waiting' as const, ready: false, feeDue: false, feeLabel: 'Rs. 350', isPriority: false, triaged: false, demo: false, supervisor: false };
  const keys = (xs: { key: string }[]) => xs.map((x) => x.key).join(',');
  let a = PA.panelActions(base);
  assert(a.primary?.key === 'call' && a.primary.label === 'Waiting for nurse triage' && a.primary.disabled === true, 'waiting, not triaged: the main action waits for the nurse');
  assert(keys(a.quick) === 'printSlip,casePaper' && keys(a.more) === 'reassign,priority,noShow', 'waiting, fee paid: Print slip and Case paper quick; Change doctor, Priority, No-show in More');
  a = PA.panelActions({ ...base, ready: true, feeDue: true, supervisor: true });
  assert(a.primary?.label === 'Call to room' && !a.primary.disabled, 'waiting, ready: Call to room');
  assert(keys(a.quick) === 'collect,casePaper' && a.quick[0].label === 'Collect Rs. 350', 'waiting, fee due: Collect is quick');
  assert(keys(a.more) === 'reassign,priority,printSlip,noShow,cancelToken' && a.more.slice(-2).every((x) => x.danger) && !a.more[0].danger,
    'waiting: Print slip moves to More when Collect is quick; No-show and Cancel token are last and red');
  a = PA.panelActions({ ...base, demo: true, triaged: true, isPriority: true });
  const pri = a.more.find((x) => x.key === 'priority'), tri = a.more.find((x) => x.key === 'triaged');
  assert(pri?.disabled === true && pri.title === 'Already a priority patient' && tri?.disabled === true, 'waiting: Priority and Triaged keep their disabled rules (Triaged on a demo sign-in only)');
  a = PA.panelActions({ ...base, stage: 'reports' });
  assert(a.primary?.key === 'printSlip' && keys(a.quick) === 'casePaper' && a.more.length === 0, 'awaiting reports: Print slip, Case paper');
  a = PA.panelActions({ ...base, stage: 'withDoctor' });
  assert(a.primary?.key === 'checkout' && keys(a.quick) === 'callAgain,printSlip' && keys(a.more) === 'casePaper', 'with the doctor: Check out; Call again, Print slip; Case paper in More');
  a = PA.panelActions({ ...base, stage: 'withDoctor', feeDue: true });
  assert(keys(a.quick) === 'callAgain,collect' && keys(a.more) === 'casePaper,printSlip', 'with the doctor, fee due: Collect is quick, Print slip in More');
  a = PA.panelActions({ ...base, stage: 'done', feeDue: true });
  assert(a.primary?.key === 'collect' && keys(a.quick) === 'printVisitSlip,casePaper', 'done, fee due: Collect first');
  a = PA.panelActions({ ...base, stage: 'done' });
  assert(a.primary?.key === 'printVisitSlip' && keys(a.quick) === 'casePaper', 'done: Print visit slip');
  a = PA.panelActions({ ...base, stage: 'cancelled' });
  assert(a.primary?.key === 'reopen' && a.primary.label === 'Patient arrived — back to the queue' && !a.quick.length && !a.more.length, 'cancelled: only back to the queue');
  const stages = ['waiting', 'reports', 'withDoctor', 'done', 'cancelled'] as const;
  assert(stages.every((s) => [true, false].every((fee) => PA.panelActions({ ...base, stage: s, feeDue: fee, ready: true, supervisor: true, demo: true }).quick.length <= 2)),
    'never more than two quick actions');
}

/* ---------- panel task 2 (18 Dec 2026): one scroll, the summary line, a one-row action bar with More ---------- */
{
  const has = fs.existsSync(path.join(process.cwd(), 'src/pages/reception/RecMoreMenu.tsx'));
  assert(has, 'panel: the More menu exists');
  const menu = read('src/pages/reception/RecMoreMenu.tsx'), qv = read('src/pages/reception/RecQueueView.tsx');
  for (const s of ['aria-haspopup="menu"', 'role="menu"', 'role="menuitem"', "'Escape'", "bottom: '100%'", 'aria-expanded'])
    assert(menu.includes(s), `More menu: ${s}`);
  assert(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(menu), 'More menu: HMS tokens only, no raw colours');
  const scroll = qv.indexOf('data-panel-scroll'), strip = qv.indexOf('<HmsPatientStrip', scroll), summary = qv.indexOf('aria-label="Visit summary"', scroll),
    details = qv.indexOf('{details}', scroll), foot = qv.indexOf('<HmsDetailFooter>', scroll);
  assert(scroll > 0 && scroll < strip && strip < summary && summary < details && details < foot && /data-panel-scroll[^>]*overflowY: 'auto'/.test(qv),
    'panel (new look): the strip, the visit summary and the details scroll together; the action bar stays below');
  assert(qv.includes('panelActions(') && qv.includes('<RecMoreMenu'), 'panel (new look): main, quick, More');
  // 18 Dec 2026 (screenshot): the main label was clipped in one row — the main action has its own full-width line,
  // the quick actions and More share the line below in equal widths
  const bar = qv.slice(qv.indexOf('data-panel-actions'), qv.indexOf('</HmsDetailFooter>', qv.indexOf('data-panel-actions')));
  assert(bar.length > 0 && bar.indexOf('variant="primary"') < bar.indexOf('data-panel-secondary') && !/flex: 1, minWidth: 0 \}\}>\s*<HmsButton variant="primary"/.test(bar),
    'panel (new look): the main action is on its own full-width line, never squeezed');
  assert(/data-panel-secondary[^>]*gridTemplateColumns: `repeat\(\$\{actions\.quick\.length \+ \(actions\.more\.length \? 1 : 0\)\}, minmax\(0, 1fr\)\)`/.test(bar),
    'panel (new look): quick actions and More in equal widths on one line');
  for (const h of ['act.callToken(t)', 'act.collectFee(t)', 'act.reassign(t)', 'printToken(t)', 'printCase(t)', 'opdActions.prioritize(t)',
    "opdActions.saveTriage(t, { status: 'TRIAGED' }, false)", "opdActions.noShow(t, 'Not present at the desk when called')", 'setCancelling(t)',
    'opdActions.receptionCheckout(t, nowTime())', 'opdActions.reopen(t)'])
    assert(qv.slice(qv.indexOf('const runAction')).includes(h), `panel (new look): ${h} is still one of its actions`);
  assert(/<HmsStatStrip/.test(qv) && /Change doctor/.test(qv), 'panel (old look): its tiles and buttons are unchanged');
}

console.log('\n✅ reception redesign OK');
