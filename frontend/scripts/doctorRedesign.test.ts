// Doctor redesign (docs/HEALTHRAY_GAP.md section 13): four stages, patient cards, consultation as a record with
// bands and a prescription table, 4-item rail. New look only; the old look and every server call stay the same.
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

console.log('🧪 DOCTOR REDESIGN\n');

/* ---------- D1: consultation rules in one pure file ---------- */
const R = await import('../src/pages/doctor/consultRules');
type Tok = Parameters<typeof R.consultStageOf>[0];
const tok = (p: Partial<Tok>) => ({ id: `id${p.token ?? 1}`, token: 1, patient: 'P', uhid: `U${p.token ?? 1}`, doctor: 'Dr. Rao', room: 'Room 2', status: 'WAITING', ...p }) as Tok;
const SENT = 'Sent for tests · CBC';
assert(R.consultStageOf(tok({ status: 'READY_FOR_DOCTOR' })) === 'waiting' && R.consultStageOf(tok({ status: 'WAITING' })) === 'waiting', 'not yet seen: Waiting');
assert(R.consultStageOf(tok({ status: 'WAITING', chamberHold: 'Gone to the cash counter' })) === 'waiting', 'an assistant hold stays in Waiting (flagged)');
assert(R.consultStageOf(tok({ status: 'IN_CONSULTATION', callingStatus: 'ACCEPTED' })) === 'consult' && R.consultStageOf(tok({ status: 'IN_CONSULTATION', callingStatus: 'CALLING' })) === 'consult', 'in the room or called in: In consultation');
assert(R.consultStageOf(tok({ status: 'READY_FOR_DOCTOR', chamberHold: SENT })) === 'tests', 'sent for tests: Tests pending');
assert(R.consultStageOf(tok({ status: 'COMPLETED' })) === 'done', 'seen: Done');
assert(R.consultStageOf(tok({ status: 'NO_SHOW' })) === null && R.consultStageOf(tok({ status: 'CANCELLED' })) === null, 'no-show and cancelled are not on the list');
assert(R.CONSULT_STAGES.map((s) => `${s.label}:${s.state}`).join(',') === 'Waiting:waiting,In consultation:engaged,Tests pending:blocked,Done:done', 'stages and colours');

const labs = [{ uhid: 'U4', stage: 'SAMPLE_COLLECTED', cancelled: false }, { uhid: 'U5', stage: 'REPORT_GENERATED', cancelled: false }];
assert(!R.reportsBack(tok({ token: 4, chamberHold: SENT }), labs) && R.reportsBack(tok({ token: 5, chamberHold: SENT }), labs), 'reports back once nothing is pending in the lab');
const q = [tok({ token: 2 }), tok({ token: 3, status: 'READY_FOR_DOCTOR' }), tok({ token: 4, chamberHold: SENT }), tok({ token: 5, chamberHold: SENT })];
assert(R.nextForConsult(q, labs)?.token === 5, 'Start consultation: reports back first');
assert(R.nextForConsult([...q, tok({ token: 9, priority: 'EMERGENCY' })], labs)?.token === 9, 'emergency before everything');
assert(R.nextForConsult(q.filter((t) => t.token !== 5), labs)?.token === 3, 'then triaged, in chamber order; still at the lab is skipped');
assert(R.nextForConsult([tok({ token: 4, chamberHold: SENT })], labs) === undefined, 'nobody ready: nothing to start');
assert(R.cardActionOf(tok({})).label === 'Start' && R.cardActionOf(tok({ status: 'IN_CONSULTATION', callingStatus: 'ACCEPTED' })).label === 'Open', 'card button: Start / Open');
assert(R.cardActionOf(tok({ token: 5, chamberHold: SENT }), labs).label === 'Review' && R.cardActionOf(tok({ token: 4, chamberHold: SENT }), labs).label === 'Open notes', 'card button: Review when reports are back, else Open notes');
assert(R.cardActionOf(tok({ status: 'COMPLETED' })).label === 'Print prescription', 'card button: Print prescription when done');
assert(!/from '\.\.\/\.\.\/services/.test(read('src/pages/doctor/consultRules.ts').replace(/import type[^\n]*\n/g, '')), 'rules file imports no services');

/* ---------- D2–D3: menu, header ---------- */
const ws = read('src/pages/doctor/DoctorWorkspace.tsx');
assert(/const V2_SECTIONS = \['queue', 'results', 'ward', 'availability'\] as const;/.test(ws), 'new look: 4 menu items (Clinic, Results, Ward, Schedule)');
for (const l of ['Clinic sections', 'Results sections', 'Ward sections', 'Schedule sections']) assert(ws.includes(`label="${l}"`), `sub-tabs: ${l}`);
assert(/\{!v2 && \(\s*<HmsKpiRow/.test(ws), 'KPI cards only in the old look');
assert(/label: 'Start consultation', icon: Stethoscope, onClick: nextPatient, primary: true/.test(ws), 'new look primary button: Start consultation');
assert(/<CounterMenu[\s\S]*label: 'Block time'/.test(ws) && /v2 \? \(\s*<CounterMenu\s+icon=\{Stethoscope\}/.test(ws), 'status / block / refresh in one menu; doctor picker as a menu');
assert(/nextForConsult\(/.test(ws), 'header button uses the shared rule');

/* ---------- D4: patient cards ---------- */
const qv = read('src/pages/doctor/DocQueueView.tsx');
assert(/if \(v2\)/.test(qv) && /aria-label="Today's patients"/.test(qv) && /<HmsCountChips/.test(qv) && /CONSULT_STAGES/.test(qv), 'new look: patient cards with stage chips');
assert(/cardActionOf\(/.test(qv) && /printRx\(/.test(qv), 'one button per card; Done prints the prescription');

/* ---------- D5: the consultation record ---------- */
const cv = read('src/pages/doctor/DocConsultView.tsx');
assert(/<HmsPatientStrip/.test(cv) && /aria-label="Vital signs"/.test(cv), 'patient strip and vitals band on top');
assert(/aria-label="Patient file"/.test(cv), 'one side column for the patient file');
assert(/<table[^>]*aria-label="Prescription"/.test(cv) && /<th[^>]*>Medicine<\/th>/.test(cv) && /<th[^>]*>Days<\/th>/.test(cv), 'prescription as a table you type into');

/* ---------- F18 task 3 (15 Dec 2026): one consultation screen for the doctor and their assistant ---------- */
assert(/writer\?: 'doctor' \| 'assistant'/.test(cv) && /writer = 'doctor'/.test(cv), 'F18: the screen is the doctor\'s unless opened as the assistant');
assert(/Writing for \{doctor\.name\}\. The doctor signs and closes\./.test(cv), 'F18: the assistant sees whom they write for');
assert(/opdActions\.saveDraft\(t, d, \{ readyForSign: true \}\)/.test(cv) && />\s*Send to doctor to sign\s*</.test(cv), 'F18: the assistant sends the draft to the doctor to sign');
const footer = cv.slice(cv.indexOf("position: 'sticky', bottom: 0"), cv.indexOf('{confirmTests && ('));
assert(/asAssistant \? \(/.test(footer) && /onClick=\{complete\}/.test(footer), 'F18: the assistant has no close button (the doctor\'s Complete stays for the doctor)');
assert(/!asAssistant && moduleOn\('EMERGENCY'\)/.test(cv), 'F18: Send to Emergency stays the doctor\'s');
assert(/Last saved \{clock\(t\.draftAt\)\} by \{t\.draftBy/.test(cv), 'F18: who saved the shared draft last, and when');
assert(/setLastSent\(JSON\.stringify\(d\)\)/.test(cv) && /text !== lastSent/.test(cv) && /if \(!dirty\) \{/.test(cv) && /Load theirs/.test(cv) && /Keep mine/.test(cv), 'F18: the other person\'s save loads by itself, or asks when this screen has unsaved changes');
assert(/Prepared by \{ready\.by\}/.test(cv) && /ready \? 'Sign & close' : 'Complete consultation'/.test(cv), 'F18: a draft sent by the assistant shows ready to sign, and the doctor signs and closes it');
assert(/const live = v2/.test(cv), 'F18: the shared-draft additions are new look only (the old look is unchanged)');
assert(/const ready = sg !== 'done' && !!t\.readyForSign;/.test(qv) && /<HmsStatusPill state="waiting" label=\{`Ready to sign · \$\{t\.readyForSign!\.by\}`\} \/>/.test(qv), 'F18 task 5: the doctor\'s queue card shows a draft ready to sign, and who prepared it');

/* ---------- D6: other lists as tables ---------- */
for (const f of ['DocResultsView.tsx', 'DocPatientsView.tsx', 'DocAlertsView.tsx', 'DocAvailabilityView.tsx', 'DocReportsView.tsx']) {
  assert(/layout="table"/.test(read(`src/pages/doctor/${f}`)) && /tableHeaders=\{/.test(read(`src/pages/doctor/${f}`)), `${f}: table in the new look`);
}

/* ---------- Ward (my patients) in the new look ---------- */
const mp = read('src/pages/doctor/MyPatientsView.tsx');
assert(/if \(v2\)/.test(mp) && /<HmsCountChips/.test(mp) && /<HmsTable/.test(mp), 'Ward: one group at a time (chips) shown as a table');
assert(/label="Patient groups"/.test(mp) && /key: 'admitted'/.test(mp) && /key: 'surgery'/.test(mp) && /key: 'past'/.test(mp), 'groups: Admitted, Surgery, Discharged');
assert(/!onOpenOpd && \{ key: 'opd'/.test(mp), 'OPD today only where the Clinic tab is not next door');
const v2block = mp.indexOf('if (v2)') > 0 ? mp.slice(mp.indexOf('if (v2)'), mp.indexOf('<HmsPageHeader')) : '';
assert(v2block.length > 0 && !/<HmsStatStrip/.test(v2block), 'no stat boxes and no second title in the new look (its branch returns before them)');

/* ---------- patient-history plan task 3 (17 Dec 2026): one Patient history timeline on the consult screen ---------- */
{
  const has = (f: string) => fs.existsSync(path.join(process.cwd(), f));
  const svcFile = 'src/services/patientHistoryService.ts', compFile = 'src/components/opd/PatientHistory.tsx';
  assert(has(svcFile) && has(compFile), 'history: the patient-history service and section exist');
  const svc = read(svcFile), comp = read(compFile);
  assert(svc.includes('api.get<{ entries: HistoryEntry[]; more: boolean }>(`/opd/patients/${encodeURIComponent(uhid)}/history/`)'),
    'history: the timeline comes from /opd/patients/<uhid>/history/');
  assert(svc.includes("kind: 'OPD_VISIT' | 'STAY' | 'ED_VISIT' | 'SURGERY' | 'TEST' | 'MEDICINES' | 'OTC' | 'PROCEDURE';"), 'history: an entry is one of the eight kinds');
  assert(svc.includes('export interface PastStay') && svc.includes('export interface StaySummary'), 'history: the stay and discharge-summary types moved here');
  for (const text of ['Patient history · ${shown.length}', 'No history at this hospital yet.', 'Patient history could not be loaded.', 'Showing the latest 500 entries.',
    'Read report', 'Hide report', 'Discharge summary not signed yet.', 'Final diagnosis', 'Hospital course', 'Condition at discharge', 'Discharge medicines',
    'Post-op notes', 'Disposition', 'Triage', 'Advice', 'Complaint'])
    assert(comp.includes(text), `history: the section says "${text}"`);
  assert(comp.includes('resultsService.read(') && comp.includes('<ReportText'), 'history: a test opens its report');
  // grouping plan task 2: Group by (Department · Month · Year) and Show (All departments or one); stays as folders
  assert(svc.includes('department: string;') && svc.includes('stayId: string | null;'), 'grouping: an entry carries its department and stay');
  assert(!comp.includes('HmsCountChips'), 'grouping: the type chips are gone');
  assert(comp.includes('<select aria-label="Group by"') && comp.includes('<select aria-label="Show"'), 'grouping: Group by and Show dropdowns');
  for (const text of ['>Department<', '>Month<', '>Year<', 'All departments (', 'entries in this stay', 'Hide entries', 'aria-expanded'])
    assert(comp.includes(text), `grouping: the section has "${text}"`);
  assert(comp.includes("useState<GroupBy>('department')") && comp.includes("useState('all')"), 'grouping: opens grouped by department, all departments');
  assert(comp.includes("style={{ ...INPUT, width: 'auto' }}"), 'grouping: the dropdowns use the shared input style (side by side)');
  assert(!comp.includes("all: 'unset'") && /aria-expanded=\{isOpen\}[\s\S]{0,200}background: 'transparent', border: 'none', font: 'inherit'/.test(comp),
    'grouping: group headings keep the keyboard focus outline (no all: unset; only background, border and font are reset)');
  const G = await import('../src/components/opd/historyGroups');
  const at = (d: string) => `${d}T06:30:00+00:00`;
  const E = (id: string, kind: string, d: string, department: string, stayId: string | null = null, extra: Record<string, unknown> = {}) =>
    ({ id, kind, at: at(d), title: id, detail: '', by: '', place: '', status: '', department, stayId, extra });
  const sample = [
    E('stay', 'STAY', '2026-12-18', 'Hospital stays', null, { admissionId: 'A1' }),
    E('ward-med', 'MEDICINES', '2026-12-20', 'Hospital stays', 'A1'),
    E('ward-test', 'TEST', '2026-12-19', 'Hospital stays', 'A1'),
    E('ward-op', 'SURGERY', '2026-12-19', 'Hospital stays', 'A1'),
    E('ent', 'OPD_VISIT', '2026-12-17', 'ENT'),
    E('orphan', 'TEST', '2026-12-05', 'Hospital stays', 'A9'),
    E('dental', 'OPD_VISIT', '2026-11-12', 'Dental'),
  ] as unknown as Parameters<typeof G.groupEntries>[0];
  const byDep = G.groupEntries(sample, 'department', 'all');
  assert(byDep.map((g) => g.label).join(' | ') === 'Hospital stays | ENT | Dental', 'grouping: department groups, newest first');
  const stays = byDep[0];
  const stayNode = stays.items.find((n) => n.entry.id === 'stay');
  assert(!!stayNode && stayNode.children.map((c) => c.id).join(',') === 'ward-med,ward-test,ward-op', "grouping: a stay holds its three entries, newest first");
  assert(stays.items.map((n) => n.entry.id).join(',') === 'stay,orphan' && stays.count === 5, 'grouping: the children are not on their own; an orphan stands alone; the count includes the children');
  const show = (g: { label: string; count: number }[]) => g.map((x) => `${x.label} · ${x.count}`).join(' | ');
  assert(show(G.groupEntries(sample, 'month', 'all')) === 'December 2026 · 6 | November 2026 · 1', 'grouping: by month');
  assert(show(G.groupEntries(sample, 'year', 'all')) === '2026 · 7', 'grouping: by year');
  assert(show(G.groupEntries(sample, 'month', 'Dental')) === 'November 2026 · 1', 'grouping: Show one department, still month by month');
  assert(G.departmentCounts(sample).map((d) => `${d.name} (${d.count})`).join(', ') === 'Hospital stays (5), ENT (1), Dental (1)', 'grouping: the Show list counts each department, newest first');
  assert(!/#[0-9a-fA-F]{3,8}\b/.test(comp) && comp.includes('HMS.textSecondary'), 'history: HMS tokens only, no raw colours');
  assert(/useEffect\(\(\) => \{[\s\S]{0,400}patientHistoryService\.forPatient\(uhid\)[\s\S]{0,300}\}, \[uhid\]\);/.test(comp), 'history: loads once per patient');
  const consult = read('src/pages/doctor/DocConsultView.tsx');
  assert(consult.includes('{v2 ? <PatientHistory uhid={t.uhid} /> : (') && consult.includes("import { PatientHistory } from '../../components/opd/PatientHistory';"),
    'history: the new look shows Patient history in place of Past visits');
  assert(consult.includes('{!v2 && <ReportsHistory uhid={t.uhid} />}'), 'history: the separate reports list stays in the old look only');
  assert(!has('src/components/opd/HospitalStays.tsx') && !has('src/services/pastStaysService.ts'), 'history: the separate Hospital stays section is gone');
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  assert(!walk(path.join(process.cwd(), 'src')).some((f) => /\.(ts|tsx)$/.test(f) && /HospitalStays|pastStaysService/.test(fs.readFileSync(f, 'utf-8'))),
    'history: nothing imports the removed files');
  const rs = read('src/services/resultsService.ts'), rw = read('src/components/opd/ResultsWaiting.tsx');
  assert(rs.includes("source?: 'OPD' | 'IPD' | 'ED' | 'WALK_IN';") && /admission\?: string;/.test(rs), 'a report row carries its source (OPD, IPD, Emergency, walk-in)');
  assert(rs.includes("read: async (r: Pick<WaitingResult, 'kind' | 'id'>)") && rw.includes("export const ReportText: React.FC<{ r: Pick<WaitingResult, 'report'> }>"),
    'opening a report needs only its kind and id');
  assert(rw.includes(`{r.source && r.source !== 'OPD' ? <HmsBadge tone="blue">{SOURCE_LABEL[r.source]}</HmsBadge> : r.reviewed ? <HmsBadge tone="green">Reviewed</HmsBadge> : <HmsBadge tone="amber">To review</HmsBadge>}`),
    'old look: a stay, Emergency or walk-in report shows its source, never Reviewed / To review');
  assert(rw.includes("{r.source && r.source !== 'OPD' && `${SOURCE_LABEL[r.source]}${r.admission ? ` · ${r.admission}` : ''} · `}"), 'old look: such a report line starts with its source');
  assert(read('scripts/api-routes.json').includes('"api/v1/opd/patients/(?P<uhid>[^/]+)/history/?"'), 'the route list knows the history address');
}

/* ---------- dates plan task 2 (17 Dec 2026): Past consultations by date, correction form in a pop-up ---------- */
{
  const has = (f: string) => fs.existsSync(path.join(process.cwd(), f));
  assert(has('src/components/opd/consultDates.ts'), 'dates: the date helper exists');
  const D = await import('../src/components/opd/consultDates');
  const today = new Date(2026, 11, 17, 10, 0);   // 17 Dec 2026, 10 am on this computer's clock
  assert(JSON.stringify(D.rangeFor('week', today)) === '{"from":"2026-12-11","to":"2026-12-17"}', 'dates: Last 7 days is today and the 6 days before');
  assert(JSON.stringify(D.rangeFor('today', today)) === '{"from":"2026-12-17","to":"2026-12-17"}', 'dates: Today');
  assert(D.rangeFor('month', today).from === '2026-11-18', 'dates: Last 30 days');
  assert(D.rangeError('2026-12-17', '2026-12-01') === 'From is after To.' && D.rangeError('', '2026-12-01') === 'Choose both dates.'
    && D.rangeError('2026-01-01', '2026-12-31') === '', 'dates: missing or reversed Custom dates are caught before asking the server');
  // one place for the range limit: the server (opd/corrections.py MAX_SPAN); the screen shows the server's message
  const cd = read('src/components/opd/consultDates.ts'), pcv = read('src/components/opd/PastConsultationsView.tsx');
  assert(D.rangeError('2025-01-01', '2026-02-05') === '' && !cd.includes('MAX_SPAN') && !cd.includes('At most a year'),
    'dates: the screen does not keep its own copy of the one-year limit');
  assert(pcv.includes("resultError(e, 'Past consultations could not be loaded.')") && pcv.includes('{loaded?.key === key && loaded.error && <HmsNotice tone="amber">{loaded.error}</HmsNotice>}'),
    "dates: the server's message (e.g. At most a year at a time.) is shown under the dates");
  const svc = read('src/services/correctionsService.ts');
  assert(svc.includes('mine: async (range?: { from: string; to: string }): Promise<{ consultations: PastConsultation[]; more: boolean }>')
    && svc.includes("params: range ? { from: range.from, to: range.to } : undefined"), 'dates: the list asks the server for the chosen dates');
  const pc = read('src/components/opd/PastConsultationsView.tsx');
  assert(pc.includes('<HmsChoiceChips label="Dates"') && pc.includes("useState<DateChoice>('week')"), 'dates: date chips, Last 7 days first');
  for (const text of ["'Today'", "'Last 7 days'", "'Last 30 days'", "'Custom'", 'aria-label="From"', 'aria-label="To"', 'type="date"',
    'No consultations in these dates.', 'Showing the newest 300 — narrow the dates to see the rest.', '<HmsDetailFooter>', 'title="Add a correction"',
    'Only the treating doctor or the head of the department adds a correction.'])
    assert(pc.includes(text), `dates: the screen has ${text}`);
  assert(/<HmsSection title="Consultation \(as signed\)" defaultOpen/.test(pc), 'dates: the signed consultation is open first');
  assert(pc.includes('correctionsService.mine(v2 ? range : undefined)'), 'dates: the old look asks without dates (last 90 days, as before)');
  assert(pc.includes('{!v2 && c.canAdd && fields}') || pc.includes('!v2 && c.canAdd'), 'dates: the old look keeps its inline form');
}

/* ---------- safety net: same server calls ---------- */
// integration Job A (7 Dec 2026): these browser stores moved to the hospital server; scripts/browserData.test.ts keeps them out
const MOVED = /^patientJourneyService\.(addNurseHandover|getNurseHandovers|addPatientDocument|updatePatientDocument|getPatientDocuments|addAssistantLog|getAssistantLog)$/;
const calls = (src: string) => [...new Set([...src.matchAll(/\b(\w+(?:Service|Actions|Api)|api|LabApi)\.(\w+)\(/g)].map((m) => `${m[1]}.${m[2]}`).filter((c) => !MOVED.test(c)))].sort().join(' ');
const before = (f: string) => execSync(`git show c99c407:frontend/src/pages/doctor/${f}`, { encoding: 'utf-8' });
for (const f of ['DoctorWorkspace.tsx', 'DocQueueView.tsx', 'DocConsultView.tsx', 'DocResultsView.tsx', 'DocPatientsView.tsx', 'DocAlertsView.tsx', 'DocAvailabilityView.tsx', 'DocReportsView.tsx', 'DocWardView.tsx', 'doctorData.ts', 'MyPatientsView.tsx']) {
  assert(calls(before(f)) === calls(read(`src/pages/doctor/${f}`)), `${f} makes the same server calls as before`);
}

console.log('\n✅ doctor redesign OK');
