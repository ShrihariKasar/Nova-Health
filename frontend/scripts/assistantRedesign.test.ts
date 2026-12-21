// OPD assistant redesign (docs/HEALTHRAY_GAP.md section 12): four stages on a board, doctor tabs, 4-item rail,
// Call in as the main button. New look only; the old look and every server call stay the same.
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

console.log('🧪 OPD ASSISTANT REDESIGN\n');

/* ---------- A1: chamber rules in one pure file ---------- */
const R = await import('../src/pages/assistant/chamberRules');
type Tok = Parameters<typeof R.chamberStageOf>[0];
const tok = (p: Partial<Tok>) => ({ id: `id${p.token ?? 1}`, token: 1, patient: 'P', uhid: 'U', doctor: 'Dr. Rao (Medicine)', room: 'Room 2', status: 'WAITING', ...p }) as Tok;
assert(['WAITING', 'READY_FOR_DOCTOR', 'IN_TRIAGE', 'EMERGENCY'].every((s) => R.chamberStageOf(tok({ status: s as Tok['status'] })) === 'ready'), 'not yet with the doctor and not held: Ready');
assert(R.chamberStageOf(tok({ status: 'IN_CONSULTATION', callingStatus: 'CALLING' })) === 'called', 'being called in: Called');
assert(R.chamberStageOf(tok({ status: 'IN_CONSULTATION', callingStatus: 'ACCEPTED' })) === 'with', 'seated: With doctor');
assert(R.chamberStageOf(tok({ status: 'READY_FOR_DOCTOR', chamberHold: 'Gone for a test / X-ray' })) === 'tests', 'held for a test: Sent for tests');
assert(R.chamberStageOf(tok({ status: 'WAITING', chamberHold: 'Gone to the cash counter' })) === 'tests', 'every hold sits in Sent for tests (decision 3 Dec)');
assert(['COMPLETED', 'NO_SHOW', 'CANCELLED'].every((s) => R.chamberStageOf(tok({ status: s as Tok['status'] })) === null), 'seen / no-show / cancelled leave the board');
assert(R.CHAMBER_STAGES.map((s) => `${s.label}:${s.state}`).join(',') === 'Ready:waiting,Called:new,With doctor:engaged,Sent for tests:blocked', 'stages and colours');

const q = [tok({ token: 5 }), tok({ token: 3, status: 'READY_FOR_DOCTOR' }), tok({ token: 7, priority: 'EMERGENCY' }), tok({ token: 2, chamberHold: 'x' })];
assert(R.nextToCall(q)?.token === 7, 'Call in: emergency first');
assert(R.nextToCall(q.filter((t) => t.token !== 7))?.token === 3, 'then triaged and ready');
assert(R.nextToCall([...q, tok({ token: 9, status: 'IN_CONSULTATION', callingStatus: 'ACCEPTED' })]) === undefined, 'nobody is called while the doctor has a patient');
assert(R.nextToCall([tok({ chamberHold: 'x' })]) === undefined, 'held patients are not called');
assert(R.busyOf(q) === undefined && R.busyOf([tok({ token: 4, status: 'IN_CONSULTATION', callingStatus: 'CALLING' })])?.token === 4, 'who is in or being called into the chamber');

assert(typeof R.readiness === 'function' && typeof R.byChamberOrder === 'function' && typeof R.chamberStatus === 'function', 'existing rules moved with no change of name');
const ad = read('src/pages/assistant/assistantData.ts');
// Step 19 U2: a printed prescription with no known age says so, never ' y'
assert(!/\$\{esc\(rx\.age\)\} y/.test(ad) && /esc\(ageLabel\(rx\.age\)\)/.test(ad), 'printed prescription shows "Age not known" when the age is unknown');
assert(/from '\.\/chamberRules'/.test(ad) && !/export const isInChamber =/.test(ad) && !/export const readiness =/.test(ad), 'assistantData re-exports the rules instead of keeping a copy');
assert(!/from '\.\.\/\.\.\/services/.test(read('src/pages/assistant/chamberRules.ts').replace(/import type[^\n]*\n/g, '')), 'rules file imports no services');

/* ---------- A2–A3: menu, header ---------- */
const ws = read('src/pages/assistant/AssistantWorkspace.tsx');
assert(/const V2_SECTIONS = \['queue', 'documents', 'checkout', 'ward'\] as const;/.test(ws), 'new look: 4 menu items (Chamber, Reports, Checkout, Ward)');
assert(/<HmsSubTabs/.test(ws) && /label="Chamber sections"/.test(ws) && /label="Report sections"/.test(ws) && /label="Checkout sections"/.test(ws), 'the other pages are sub-tabs');
assert(/\{!v2 && \(\s*<HmsKpiRow/.test(ws), 'KPI cards only in the old look');
assert(/label: 'Call in', icon: Megaphone, onClick: callNext, primary: true/.test(ws), 'new look primary button: Call in');
assert(/<CounterMenu/.test(ws) && /label: 'Book visit'/.test(ws) && /label: 'Attach report'/.test(ws), 'book and attach in one menu');
assert(/nextToCall\(/.test(ws) && /busyOf\(/.test(ws), 'header button uses the shared rules');

/* ---------- A4: board + panel ---------- */
const qv = read('src/pages/assistant/AstQueueView.tsx');
assert(/if \(v2\)/.test(qv) && /CHAMBER_STAGES\.map/.test(qv) && /aria-label="Chamber board"/.test(qv), 'new look: one column per stage');
assert(/label="Doctors"/.test(qv) && /setDoctorId/.test(qv), 'doctor tabs when the assistant works for more than one doctor');
assert(/<HmsPatientStrip/.test(qv) && /aria-label="Patient panel"/.test(qv), 'card opens the patient panel');
assert(/aria-pressed=\{/.test(qv), 'cards are buttons that show which is open');
assert(/Send for test/.test(qv), 'hold is named Send for test in the new look');

/* ---------- A5: other screens as tables ---------- */
for (const f of ['AstAppointmentsView.tsx', 'AstDayView.tsx', 'AstDocumentsView.tsx', 'AstLabsView.tsx', 'AstFollowUpsView.tsx', 'AstCheckoutView.tsx']) {
  assert(/layout="table"/.test(read(`src/pages/assistant/${f}`)) && /tableHeaders=\{/.test(read(`src/pages/assistant/${f}`)), `${f}: table in the new look`);
}

/* ---------- review fixes (3 Dec): no doubled header, doctor menu, wider panel ---------- */
const prim = read('src/components/hms/HmsPrimitives.tsx');
assert(/sub\?: boolean/.test(prim) && /sub \? null : top/.test(prim), 'a section header inside a page does not repeat the top chips');
assert(/<HmsPageHeader\s+sub\b/.test(read('src/pages/doctor/MyPatientsView.tsx')), 'Ward (my patients) uses the section header');
assert(/v2 \? \(\s*<CounterMenu\s+icon=\{Stethoscope\}/.test(ws), 'new look: doctor picker is a menu, not a browser dropdown');
const md = read('src/components/hms/HmsMasterDetail.tsx');
assert(md.includes("'minmax(0, 1fr) minmax(460px, 1.1fr)'"), 'panel takes about half the width when open');
assert(/if \(hd\.metaLeft && !chosen\)/.test(md) && /if \(hd\.metaRight && !chosen\)/.test(md), 'list drops its side columns while the panel is open');

/* ---------- F17 (15 Dec 2026): the vitals read clearly in the patient panel ---------- */
type Vit = NonNullable<Tok['vitals']>;
const vt = (v: Partial<Vit>) => R.vitalTiles({ bp: '', pulse: 0, temp: 0, spo2: 0, height: 0, weight: 0, bmi: 0, ...v } as Vit);
const one = (v: Partial<Vit>) => vt(v)[0];
assert(R.vitalTiles(undefined).length === 0, 'vitals: none recorded, no tiles');
const fullV = vt({ bp: '120/80', pulse: 78, temp: 98.6, spo2: 98, respiratoryRate: 16, weight: 58, height: 160, bmi: 22.7 });
assert(fullV.map((t) => t.label).join() === 'BP,Pulse,Temp,SpO₂,Resp,Weight,Height,BMI', 'vitals: eight tiles in the nurse order');
assert(fullV.map((t) => `${t.value} ${t.unit}`.trim()).join('|') === '120/80 mmHg|78 /min|98.6 °F|98 %|16 /min|58 kg|160 cm|22.7', 'vitals: values with their units');
assert(fullV.every((t) => t.tone === 'normal'), 'vitals: normal values are not coloured');
assert(vt({ bp: '120/80' }).length === 1, 'vitals: values not recorded (0) are left out');
assert(one({ spo2: 94 }).tone === 'amber' && one({ spo2: 90 }).tone === 'red', 'vitals: SpO₂ uses the NEWS2 limits');
assert(one({ pulse: 115 }).tone === 'amber' && one({ pulse: 135 }).tone === 'red' && one({ pulse: 45 }).tone === 'amber', 'vitals: pulse uses the NEWS2 limits');
assert(one({ bp: '105/70' }).tone === 'amber' && one({ bp: '85/60' }).tone === 'red' && one({ bp: '230/120' }).tone === 'red', 'vitals: BP (systolic) uses the NEWS2 limits');
assert(one({ temp: 101.5 }).tone === 'amber' && one({ temp: 94 }).tone === 'red', 'vitals: temperature uses the NEWS2 limits');
assert(one({ respiratoryRate: 22 }).tone === 'amber' && one({ respiratoryRate: 26 }).tone === 'red', 'vitals: breathing rate uses the NEWS2 limits');
assert(vt({ rbs: 110, painScale: 0 }).map((t) => `${t.label}:${t.value}`).join() === 'Sugar (RBS):110,Pain:0/10', 'vitals: sugar and pain shown when recorded');
assert(one({ onOxygen: true }).tone === 'amber' && one({ onOxygen: true }).value === 'On oxygen', 'vitals: on oxygen is flagged');
assert(one({ avpu: 'A' }).tone === 'normal' && one({ avpu: 'V' }).tone === 'red' && one({ avpu: 'V' }).value === 'Voice', 'vitals: alertness flags anything but Alert');
assert(/vitalTiles\(t\.vitals\)/.test(qv) && /aria-label="Vitals"/.test(qv) && /Not recorded yet/.test(qv), 'panel: vitals section with every recorded vital');
assert(/aria-label="Visit summary"/.test(qv), 'panel: waited, priority and token time on one line instead of four tiles');
assert(/v2 \? \(\s*<p aria-label="Visit summary"[\s\S]*?\) : \(\s*<HmsStatStrip/.test(qv), 'panel: the old look keeps its four tiles');
assert(/variant="ghost"[^>]*onClick=\{\(\) => setNoShow\(t\)\}/.test(qv), 'panel: No-show is a red text link in the new look');

/* ---------- F18 task 4 (15 Dec 2026): the assistant writes the consultation, the doctor signs ---------- */
assert(/'consult'\] as const/.test(ws) && /consult: 'Consultation'/.test(ws), 'F18: a Consultation page in the chamber desk');
assert(/raw === 'consult' && !v2 \? 'queue'/.test(ws), 'F18: the old look has no consultation page (it opens the queue)');
assert(/<DocConsultView[^>]*writer="assistant"/.test(ws), 'F18: the doctor\'s consultation screen, opened as the assistant');
assert(/alerts: \[\], beds: \[\], roundNotes: \[\], blocks: \[\], chart: \[\], prescriptionsNote: null/.test(ws), 'F18: the doctor-only lists stay empty on the chamber desk');
assert(/startConsult: \(t\) => \{\s*void opdActions\.seat\(t, t\.room\)/.test(ws), 'F18: "Patient is here — start" seats the patient, as the panel does');
assert(/act\.goTo\('consult', undefined, String\(t\.token\)\)/.test(qv) && />\s*Write consultation\s*</.test(qv), 'F18: the panel opens the consultation for this patient');
assert(/v2 && !isSeen\(t\) && \(isInChamber\(t\) \|\| !!t\.draftAt\)/.test(qv), 'F18: Write consultation once the patient is with the doctor, or a draft is already started');
assert(/t\.readyForSign && <HmsStatusPill state="waiting" label="Waiting for doctor's signature" \/>/.test(qv), 'F18: the board shows a draft waiting for the doctor\'s signature');

/* ---------- safety net: same server calls ---------- */
// integration Job A (7 Dec 2026): these browser stores moved to the hospital server; scripts/browserData.test.ts keeps them out
const MOVED = /^patientJourneyService\.(addNurseHandover|getNurseHandovers|addPatientDocument|updatePatientDocument|getPatientDocuments|addAssistantLog|getAssistantLog)$/;
const calls = (src: string) => [...new Set([...src.matchAll(/\b(opdActions|patientJourneyService|resultsService|api)\.(\w+)\(/g)].map((m) => `${m[1]}.${m[2]}`).filter((c) => !MOVED.test(c)))].sort().join(' ');
const before = (f: string) => execSync(`git show 87c3763:frontend/src/pages/assistant/${f}`, { encoding: 'utf-8' });
// Task 6b (7 Dec 2026): signed in, a follow-up can be booked for any server patient, so the row asks opdActions.server()
// F18 task 4 (15 Dec 2026): the consultation page seats the patient ("Patient is here — start"), as the panel does
const added: Record<string, string[]> = { 'AstFollowUpsView.tsx': ['opdActions.server'], 'AssistantWorkspace.tsx': ['opdActions.seat'] };
for (const f of ['AssistantWorkspace.tsx', 'AstQueueView.tsx', 'AstAppointmentsView.tsx', 'AstDayView.tsx', 'AstDocumentsView.tsx', 'AstLabsView.tsx', 'AstFollowUpsView.tsx', 'AstCheckoutView.tsx', 'AssistantModals.tsx', 'assistantData.ts']) {
  const expected = [...new Set([...calls(before(f)).split(' ').filter(Boolean), ...(added[f] || [])])].sort().join(' ');
  assert(expected === calls(read(`src/pages/assistant/${f}`)), `${f} makes the same server calls as before${added[f] ? ' plus ' + added[f].join(', ') : ''}`);
}

console.log('\n✅ assistant redesign OK');
