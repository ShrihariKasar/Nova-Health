// OPD nurse redesign (docs/HEALTHRAY_GAP.md section 11): three stages, 4-item rail, triage table + patient panel
// with the vitals typed in as a band. New look only; the old look and every server call stay the same.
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
const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf-8');
(globalThis as unknown as { window: unknown }).window = { localStorage: { getItem: () => null, setItem: () => {} }, addEventListener: () => {}, removeEventListener: () => {} };

console.log('🧪 OPD NURSE REDESIGN\n');

/* ---------- N1: queue rules in one pure file ---------- */
const R = await import('../src/pages/nurse/triageRules');
type Tok = Parameters<typeof R.triageStageOf>[0];
const tok = (p: Partial<Tok>) => ({ id: `id${p.token ?? 1}`, token: 1, patient: 'P', uhid: 'U', doctor: 'Dr. Rao (Medicine)', room: 'Room 2', status: 'WAITING', ...p }) as Tok;
assert(['WAITING', 'HOLD', 'EMERGENCY'].every((s) => R.triageStageOf(tok({ status: s as Tok['status'] })) === 'waiting'), 'waiting, on hold and emergency tokens are Waiting');
assert(R.triageStageOf(tok({ status: 'IN_TRIAGE' })) === 'triage', 'in triage is In triage');
assert(R.triageStageOf(tok({ status: 'READY_FOR_DOCTOR' })) === 'ready' && R.triageStageOf(tok({ status: 'TRIAGED' })) === 'ready', 'triaged is Ready for doctor');
assert(R.triageStageOf(tok({ status: 'IN_CONSULTATION' })) === null, 'with the doctor: not on the nurse list');
assert(R.TRIAGE_STAGES.map((s) => `${s.label}:${s.state}`).join(',') === 'Waiting:waiting,In triage:engaged,Ready for doctor:done', 'stages and colours: Waiting amber · In triage teal · Ready green');

const q = [tok({ token: 1 }), tok({ token: 2, priority: 'EMERGENCY' }), tok({ token: 3, status: 'IN_TRIAGE' }), tok({ token: 4, status: 'READY_FOR_DOCTOR' })];
assert(R.nextForTriage(q)?.token === 3, 'Start triage: the patient already in triage comes first');
assert(R.nextForTriage(q.filter((t) => t.token !== 3))?.token === 2, 'then emergencies');
assert(R.nextForTriage([tok({ token: 9 }), tok({ token: 5 })])?.token === 5, 'then token order');
assert(R.nextForTriage([tok({ status: 'READY_FOR_DOCTOR' })]) === undefined, 'nobody left: nothing to start');

assert(R.rowActionOf(tok({}))?.label === 'Start' && R.rowActionOf(tok({}))?.primary === true, 'row button: Start for a waiting patient');
assert(R.rowActionOf(tok({ status: 'IN_TRIAGE' }))?.label === 'Continue', 'row button: Continue while in triage');
assert(R.rowActionOf(tok({ status: 'READY_FOR_DOCTOR' }))?.label === 'Amend' && !R.rowActionOf(tok({ status: 'READY_FOR_DOCTOR' }))?.primary, 'row button: Amend (outline) once sent');

const v = { bp: '150/95', pulse: 88, spo2: 97, news2: 3 } as Tok['vitals'];
assert(R.vitalsSummary(tok({ vitals: v })) === 'BP 150/95 · SpO₂ 97% · NEWS2 3', `vitals in one line (${R.vitalsSummary(tok({ vitals: v }))})`);
assert(R.vitalsSummary(tok({})) === '', 'no vitals → empty');
assert(R.news2({ rr: 16, spo2: 98, sbp: 120, pulse: 72, tempF: 98.6, avpu: 'A' }, 40)?.score === 0, 'NEWS2 lives with the rules');

const nd = read('src/pages/nurse/nurseData.ts');
assert(/from '\.\/triageRules'/.test(nd) && !/export const isToTriage =/.test(nd) && !/export function news2/.test(nd), 'nurseData re-exports the rules instead of keeping a copy');
assert(!/from '\.\.\/\.\.\/services/.test(read('src/pages/nurse/triageRules.ts').replace(/import type[^\n]*\n/g, '')), 'rules file imports no services');

/* ---------- N5: vitals band ---------- */
const { VitalsBand } = await import('../src/pages/nurse/VitalsBand');
const obs = { sys: '120', dia: '80', pulse: '72', temp: '98.6', spo2: '98', rr: '16', avpu: 'A' as const, onOxygen: false };
const band = renderToStaticMarkup(h(VitalsBand, { value: obs, extra: { weight: '62', height: '160', rbs: '' }, onChange: () => {}, onExtra: () => {}, age: 40, idPrefix: 'tb' }));
for (const l of ['BP', 'Pulse', 'Temp', 'SpO₂', 'RR', 'Weight', 'Height', 'Sugar']) assert(band.includes(`>${l}`), `band has ${l}`);
assert(/<label[^>]*for="tb-sys"/.test(band) && band.includes('id="tb-sys"') && band.includes('aria-label="Diastolic"'), 'every input has a label');
assert(band.includes('role="radiogroup"') && band.includes('aria-label="Consciousness"'), 'consciousness as chips');
assert(band.includes('type="checkbox"') && band.includes('On oxygen'), 'oxygen as a checkbox');
assert(band.includes('NEWS2 0') && band.includes('Low'), 'live NEWS2 on the band');
assert(band.includes('BMI 24.2'), 'BMI worked out from height and weight');
const high = renderToStaticMarkup(h(VitalsBand, { value: { ...obs, sys: '85', spo2: '89', pulse: '135' }, extra: { weight: '', height: '', rbs: '' }, onChange: () => {}, onExtra: () => {}, age: 40, idPrefix: 'tb' }));
assert(high.includes('var(--st-danger-text)') && /NEWS2 \d+/.test(high), 'high score shown in red');
const empty = renderToStaticMarkup(h(VitalsBand, { value: { sys: '', dia: '', pulse: '', temp: '', spo2: '', rr: '', avpu: '' as const, onOxygen: false }, extra: { weight: '', height: '', rbs: '' }, onChange: () => {}, onExtra: () => {}, age: 40, idPrefix: 'tb' }));
assert(empty.includes('NEWS2 —'), 'incomplete vitals: score shows a dash');
const bandSrc = read('src/pages/nurse/VitalsBand.tsx');
assert((bandSrc.match(/#[0-9a-fA-F]{6}\b|rgba?\(/g) || []).length === 0, 'band uses tokens only');

/* ---------- N2–N3: menu, header ---------- */
const ws = read('src/pages/nurse/NurseWorkspace.tsx');
assert(/const V2_SECTIONS = \['queue', 'observation', 'specimens', 'handover'\] as const;/.test(ws), 'new look: 4 menu items (Triage, Care, Lab, Shift)');
assert(/<HmsSubTabs/.test(ws) && /label="Care sections"/.test(ws) && /label="Lab sections"/.test(ws) && /label="Shift sections"/.test(ws), 'the other pages are sub-tabs');
assert(/\{!v2 && \(\s*<HmsKpiRow/.test(ws), 'KPI cards only in the old look');
assert(/label: 'Start triage', icon: PlayCircle, onClick: triageNext, primary: true/.test(ws), 'new look primary button: Start triage');
assert(/<CounterMenu/.test(ws) && /icon=\{Clock\}/.test(ws), 'shift and refresh in one menu');
assert(/if \(v2\) goTo\('queue'/.test(ws), 'new look: Start triage opens the form in the queue panel, no page jump');
assert(/nextForTriage\(/.test(ws), 'header button uses the shared rule');

/* ---------- N4–N5: triage table + panel ---------- */
const qv = read('src/pages/nurse/NurseQueueView.tsx');
assert(/if \(v2\)/.test(qv) && /<HmsTable/.test(qv) && /<HmsCountChips/.test(qv), 'new look: table with stage chips');
for (const c of ["header: 'No.'", "header: 'Patient'", "header: 'UHID'", "header: 'Doctor'", "header: 'Stage'", "header: 'Vitals'"]) assert(qv.includes(c), `column ${c.replace('header: ', '')}`);
assert(/maskPhone\(t\.phone\)/.test(qv), 'mobile masked');
assert(/<TriageForm/.test(qv) && /band/.test(qv), 'triage form opens in the panel with the vitals band');
assert(/<HmsPatientStrip/.test(qv), 'one patient header');
const vv = read('src/pages/nurse/NurseVitalsView.tsx');
assert(/export const TriageForm/.test(vv) && /band \? \(\s*<VitalsBand/.test(vv), 'the same form, vitals as a band when asked');

/* ---------- N6: other screens as tables ---------- */
for (const f of ['NurseObservationView.tsx', 'NurseTreatmentView.tsx', 'NurseSpecimensView.tsx', 'NurseResultsView.tsx', 'NurseHandoverView.tsx', 'NurseRegisterView.tsx']) {
  assert(/layout="table"/.test(read(`src/pages/nurse/${f}`)) && /tableHeaders=\{/.test(read(`src/pages/nurse/${f}`)), `${f}: table in the new look`);
}

/* ---------- safety net: same server calls ---------- */
// integration Job A (7 Dec 2026): these browser stores moved to the hospital server; scripts/browserData.test.ts keeps them out
const MOVED = /^patientJourneyService\.(addNurseHandover|getNurseHandovers|addPatientDocument|updatePatientDocument|getPatientDocuments|addAssistantLog|getAssistantLog)$/;
const calls = (src: string) => [...new Set([...src.matchAll(/\b(opdActions|patientJourneyService)\.(\w+)\(/g)].map((m) => `${m[1]}.${m[2]}`).filter((c) => !MOVED.test(c)))].sort().join(' ');
const before = (f: string) => execSync(`git show 0bcdc83:frontend/src/pages/nurse/${f}`, { encoding: 'utf-8' });
for (const f of ['NurseWorkspace.tsx', 'NurseQueueView.tsx', 'NurseVitalsView.tsx', 'NurseObservationView.tsx', 'NurseTreatmentView.tsx', 'NurseSpecimensView.tsx', 'NurseResultsView.tsx', 'NurseHandoverView.tsx', 'NurseRegisterView.tsx', 'nurseData.ts']) {
  assert(calls(before(f)) === calls(read(`src/pages/nurse/${f}`)), `${f} makes the same server calls as before`);
}

console.log('\n✅ nurse redesign OK');
