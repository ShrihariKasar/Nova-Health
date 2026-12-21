// Radiology redesign (docs/HEALTHRAY_GAP.md section 16): stage chips over the worklists, Start scan, a short rail per
// role, lists as tables. New look only; the old look stays, and the only new server calls are two existing lists read
// by the workspace for the stage counts.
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
const DIR = 'src/pages/radiology/admin';

console.log('🧪 RADIOLOGY REDESIGN\n');

/* ---------- R1: rules in one pure file ---------- */
const R = await import('../src/pages/radiology/radRules');
type O = Parameters<typeof R.nextToScan>[0][number];
const o = (p: Partial<O>) => ({ id: 'x', status: 'ARRIVED', priority: 'ROUTINE', orderedAt: '2026-12-03T08:00', arrivedAt: '2026-12-03T09:00', booking: null, ...p }) as O;
for (const s of ['ORDERED', 'SCHEDULED', 'QUEUED']) assert(R.radStageOf({ status: s as O['status'] }) === 'ordered', `${s}: Ordered`);
assert(R.radStageOf({ status: 'ARRIVED' }) === 'checkedin', 'ARRIVED: Checked in');
assert(R.radStageOf({ status: 'SCANNING' }) === 'scanning', 'SCANNING: Scanning');
assert(R.radStageOf({ status: 'SCANNED' }) === 'scanned' && R.radStageOf({ status: 'SCANNED', draft: true }) === 'reported', 'SCANNED: Scanned; with a draft report: Reported');
assert(R.radStageOf({ status: 'REPORTED' }) === 'signed' && R.radStageOf({ status: 'CANCELLED' }) === null, 'REPORTED: Signed; cancelled: no stage');
assert(R.RAD_STAGES.map((s) => `${s.label}:${s.state}`).join(',') === 'Ordered:waiting,Checked in:new,Scanning:engaged,Scanned:checkout,Reported:blocked,Signed:done', 'stages and colours');
assert(R.RAD_STAGES.every((s) => R.stageOfView(...R.STAGE_VIEW[s.key]) === s.key), 'each stage opens its own list, and that list lights its chip');
assert(R.STAGE_VIEW.checkedin.join('/') === 'technologist/todo' && R.STAGE_VIEW.reported.join('/') === 'reporting/draft', 'Checked in: scan room; Reported: drafts on the reporting list');
assert(R.stageOfView('overview', undefined) === '', 'other pages: no chip lit');
const list = [o({ id: 'a', arrivedAt: '2026-12-03T08:30' }), o({ id: 'b', priority: 'STAT', arrivedAt: '2026-12-03T09:40' }), o({ id: 'c', priority: 'STAT', status: 'SCANNING' }), o({ id: 'd', priority: 'URGENT', arrivedAt: '2026-12-03T07:00' })];
assert(R.nextToScan(list)?.id === 'b', 'Start scan: checked-in only, STAT first');
assert(R.nextToScan([o({ id: 'a', arrivedAt: '2026-12-03T09:30' }), o({ id: 'e', arrivedAt: '2026-12-03T08:10' })])?.id === 'e' && R.nextToScan([o({ status: 'QUEUED' })]) === undefined, 'then whoever arrived first; nobody checked in: nothing');
assert(R.primaryFor('RADIOGRAPHER') === 'start' && R.primaryFor('RADIOLOGIST') === 'report' && R.primaryFor('RADIOLOGY_FRONT_DESK') === 'walkin' && R.primaryFor('DEPARTMENT_ADMIN') === 'study', 'main button per role');
assert(R.workHome('RADIOGRAPHER') === 'technologist' && R.workHome('RADIOLOGIST') === 'reporting' && R.workHome('DEPARTMENT_ADMIN') === 'worklist', 'Worklist in the menu opens each role\'s own list');
assert(!/^import (?!type)/m.test(read('src/pages/radiology/radRules.ts')), 'rules file imports types only');

/* ---------- R2: workspace ---------- */
const ws = read(`${DIR}/RadiologyAdminWorkspace.tsx`);
assert(/const V2_SECTIONS = \['worklist', 'critical', 'protocol', 'studies', 'staff', 'overview'\] as const;/.test(ws), 'menu: Worklist, Critical findings, Safety, Catalogue & machines, Team (admin), Department');
assert(/label="Radiology stages"/.test(ws) && /RAD_STAGES/.test(ws) && /<HmsCountChips/.test(ws), 'stage chips over the worklists');
for (const l of ['Safety sections', 'Catalogue sections', 'Team sections', 'Department sections']) assert(ws.includes(`['${l}', [`), `sub-tabs: ${l}`);
assert(ws.includes('<HmsSubTabs label={subTabs[0]}'), 'sub-tabs drawn for the section you are in');
assert(/start: \{ label: 'Start scan'/.test(ws) && /\[primaryFor\(role\)\]/.test(ws) && /\.\.\.PRIMARY, primary: true/.test(ws) && /nextToScan\(/.test(ws), 'Start scan is the main button for the scan room');
assert(/\{!v2 && \(?\s*<HmsKpiRow/.test(ws), 'KPI cards only in the old look');

/* ---------- R3: the views take the chip's filter ---------- */
const sc = read(`${DIR}/RadiologyScanning.tsx`);
assert(/initialFilter/.test(sc) && /initialSelect/.test(sc) && /startOnOpen/.test(sc), 'scan room opens on a chip\'s filter, and Start scan opens the start dialog for the chosen patient');
const rp = read(`${DIR}/RadiologyReporting.tsx`);
assert(/draft:/.test(rp) && /initialFilter/.test(rp), 'reporting list: drafts apart from studies not yet reported');
assert(/initialFilter === 'walkin'/.test(read(`${DIR}/RadiologyDesk.tsx`)), 'front desk: Walk-in from the header opens the walk-in form');

/* ---------- R4: lists as tables ---------- */
for (const f of ['RadiologyDesk', 'RadiologyScanning', 'RadiologyReporting', 'RadiologyViews']) {
  const s = read(`${DIR}/${f}.tsx`);
  assert((s.match(/layout="table"/g) || []).length === (s.match(/<HmsMasterDetail/g) || []).length && /tableHeaders=\{/.test(s), `${f}: every list is a table in the new look`);
}

/* ---------- safety net: same server calls ---------- */
const calls = (src: string) => [...new Set([...src.matchAll(/\b(radiology\w*|api)\.(\w+)\(/g)].map((m) => `${m[1]}.${m[2]}`))].sort().join(' ');
const before = (f: string) => execSync(`git show f6908fb:frontend/${DIR}/${f}`, { encoding: 'utf-8' });
for (const f of ['RadiologyDesk', 'RadiologyScanning', 'RadiologyReporting', 'RadiologyViews']) {
  assert(calls(before(`${f}.tsx`)) === calls(read(`${DIR}/${f}.tsx`)), `${f} makes the same server calls as before`);
}
// 9 Dec 2026 (gap §30.7): no answer is filled in for staff, and no out-of-date "next phase" notes
const dl = read(`${DIR}/RadiologyDelivery.tsx`), sf = read(`${DIR}/RadiologySafety.tsx`), vw = read(`${DIR}/RadiologyViews.tsx`);
assert(/handedTo: '', relation: '',/.test(dl) && /useState\(''\);\s*const \[idChecked/.test(dl) && !/'SELF'\)/.test(dl), 'handover / portal link: who took it and the relation start blank');
assert(/contrastReaction: '',/.test(sc) && /!f\.contrastReaction\)/.test(sc), 'scan completion: the contrast reaction must be chosen');
assert(/userId: '',/.test(sf) && /severity: '',/.test(sf) && /!f\.severity/.test(sf), 'dosimetry / incident: staff member and severity must be chosen');
assert(/useState\(''\);\s*const \[note/.test(rp) && /: !outcome\)/.test(rp), 'critical call: the outcome must be chosen');
assert(!/next phase/i.test(rp + vw) && !/Foundation stage/.test(vw), 'no "next phase" notes on built screens');
const added = calls(ws).split(' ').filter((c) => !calls(before('RadiologyAdminWorkspace.tsx')).split(' ').includes(c));
assert(added.join(' ') === 'radiologyOrders.worklist radiologyReports.worklist', 'workspace: only adds the two existing lists it counts stages from');

console.log('\n✅ radiology redesign OK');
