// OPD admin + template department (clinic) redesign (docs/HEALTHRAY_GAP.md section 14): Today dashboard with queue
// health, setup lists as tables, 4-item rail, Add doctor / room. New look only; the old look and every server call stay.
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

console.log('🧪 OPD ADMIN REDESIGN\n');

/* ---------- O1: rules in one pure file ---------- */
const R = await import('../src/pages/opd-admin/deptRules');
const h = (p: Partial<Parameters<typeof R.queueHealth>[0]>) => R.queueHealth({ patients: 10, capacity: 60, waitMins: [3, 5], longMin: 15, ...p });
assert(h({}).state === 'done' && h({}).label === 'Running smoothly', 'quiet day: Running smoothly (green)');
assert(h({ patients: 50 }).state === 'waiting' && h({ patients: 50 }).label === 'Busy', '80% of daily capacity: Busy (amber)');
assert(h({ patients: 60 }).state === 'danger' && h({ patients: 60 }).label === 'Capacity reached', 'capacity reached: red');
assert(h({ waitMins: [3, 22, 40] }).state === 'danger' && h({ waitMins: [3, 22, 40] }).long === 2 && h({ waitMins: [3, 22, 40] }).longest === 40, 'someone over 15 min: red, with how many and the longest');
assert(h({ waitMins: [] }).longest === -1 && h({ capacity: 0 }).loadPct === null && h({}).loadPct === 17, 'no queue: no longest; no capacity set: no load');
assert(R.addActionFor('rooms').label === 'Add room' && R.addActionFor('roster').label === 'Add duty', 'main button: Add room on rooms, Add duty on the roster');
assert(R.addActionFor('live').label === 'Add doctor' && R.addActionFor('doctors').label === 'Add doctor', 'main button: Add doctor everywhere else');
assert(!/^import (?!type)/m.test(read('src/pages/opd-admin/deptRules.ts')), 'rules file imports types only');

/* ---------- O2–O3: menu, header ---------- */
const ws = read('src/pages/opd-admin/OpdAdminWorkspace.tsx');
assert(/const V2_SECTIONS = \['live', 'doctors', 'tariff', 'reports'\] as const;/.test(ws), 'new look: 4 menu items (Today, Team, Fees & rules, Reports)');
for (const l of ['Team sections', 'Fees sections', 'Report sections']) assert(ws.includes(`label="${l}"`), `sub-tabs: ${l}`);
assert(/\{!v2 && \(\s*<HmsKpiRow/.test(ws), 'KPI cards only in the old look');
assert(/addActionFor\(/.test(ws) && /primary: true/.test(ws), 'new look primary button follows the section');

/* ---------- O4: Today ---------- */
assert(/aria-label="Queue health"/.test(ws) && /queueHealth\(/.test(ws), 'Today: queue-health band');

/* ---------- O5: lists as tables ---------- */
for (const f of ['OaLiveView', 'OaDoctorsView', 'OaRoomsView', 'OaStaffView', 'OaRosterView', 'OaTariffView', 'OaPoliciesView', 'OaReportsView', 'OaAuditView']) {
  const s = read(`src/pages/opd-admin/${f}.tsx`);
  assert(/layout="table"/.test(s) && /tableHeaders=\{/.test(s), `${f}: table in the new look`);
}

for (const f of ['OaDoctorsView', 'OaRoomsView', 'OaRosterView']) assert(/headerAction=\{!v2 && \(/.test(read(`src/pages/opd-admin/${f}.tsx`)), `${f}: no second Add button next to the header's in the new look`);

/* ---------- O6: template department (clinic) ---------- */
const cw = read('src/pages/clinic/ClinicWorkspace.tsx');
assert(/useUiPrefs\(\)/.test(cw) && /\{!v2 && \(?\s*<HmsKpiRow/.test(cw), 'clinic: KPI cards only in the old look');
assert(/<HmsPageHeader/.test(cw) && /label: 'Add service'/.test(cw), 'clinic: section header with Add service');
for (const c of ["Today's patients", 'Services', 'Rooms', 'Roles and staff']) assert(new RegExp(`<HmsTable(<[A-Za-z]+>)?[^>]*caption="${c}`).test(cw), `clinic: ${c} as a table`);

assert(/actions=\{state\?\.canManage && tab === 'services' \?/.test(cw), 'clinic: Add service only on the services page');
assert(/aria-label="Department details"/.test(cw) && !/HmsSection/.test(cw.slice(cw.indexOf("{v2 && tab === 'staff'"), cw.indexOf("{!v2 && tab === 'today'"))), 'clinic: department facts as a strip, no old collapsible section in the new look');
assert(!/HmsTable caption="Staff posted here"/.test(cw), 'clinic: one table for roles and the people in them');

/* ---------- D9a (12 Dec 2026): the TDS rate needs the doctor's PAN–Aadhaar answer, never assumed ---------- */
const dv = read('src/pages/opd-admin/OaDoctorsView.tsx');
assert(/label="PAN linked with Aadhaar" htmlFor="dm-pan"/.test(dv), 'doctor form: "PAN linked with Aadhaar" field');
assert(/<option value="">Choose…<\/option>\s*<option value="yes">Yes<\/option>\s*<option value="no">No<\/option>/.test(dv), 'PAN answer: Choose… / Yes / No');
assert(/panBefore === true \? 'yes' : panBefore === false \? 'no' : ''/.test(dv), 'PAN answer starts from what was recorded, else empty (nothing assumed)');
assert(/panAadhaarLinked: panAnswer/.test(dv) && /saveOpdConfig\('tariff'/.test(dv), 'PAN answer is saved with the doctor\'s fee row (the server keeps it on the doctor\'s record)');
assert(/panAadhaarLinked\?: boolean \| null;/.test(read('src/types/index.ts')), 'fee row type carries the PAN answer (null = not recorded)');
// Step 19 U1: the form and the save find the same fee row, and 'Choose…' never clears a recorded answer
assert(/const panRowOf = /.test(dv) && /panRowOf\(doctor\.id, doctor\.staffId\)/.test(dv) && /panRowOf\(next\.id, next\.staffId\)/.test(dv), 'PAN row found the same way in the form and the save (doctor first, then staff record)');
assert(/pan === 'no' \? false : \(panTarget\?\.panAadhaarLinked \?\? null\)/.test(dv), 'leaving PAN on Choose… keeps the recorded answer (adding a doctor never wipes it)');

/* ---------- safety net: same server calls ---------- */
const calls = (src: string) => [...new Set([...src.matchAll(/\b(\w+(?:Service|Actions)|api)\.(\w+)\(/g)].map((m) => `${m[1]}.${m[2]}`))].sort().join(' ');
const urls = (src: string) => [...new Set([...src.matchAll(/`\/organization\/clinics[^`]*`/g)].map((m) => m[0].replace(/\$\{[^}]*\}/g, '${}')))].sort().join(' ');
const before = (f: string) => execSync(`git show 9dcd69e:frontend/src/pages/${f}`, { encoding: 'utf-8' });
// Step 3 O1 (9 Dec 2026): signed in, the staff edit also saves shift, chamber and leave to the server roster profile.
const added: Record<string, string[]> = { OaStaffView: ['staffRosterService.updateProfile'] };
for (const f of ['OpdAdminWorkspace', 'OaLiveView', 'OaDoctorsView', 'OaRoomsView', 'OaStaffView', 'OaRosterView', 'OaTariffView', 'OaPoliciesView', 'OaReportsView', 'OaAuditView']) {
  const now = calls(read(`src/pages/opd-admin/${f}.tsx`)).split(' ');
  assert((added[f] ?? []).every((c) => now.includes(c)), `${f} has its new server calls`);
  assert(calls(before(`opd-admin/${f}.tsx`)) === now.filter((c) => !(added[f] ?? []).includes(c)).join(' '), `${f} makes the same server calls as before`);
}
assert(calls(before('clinic/ClinicWorkspace.tsx')) === calls(cw) && urls(before('clinic/ClinicWorkspace.tsx')) === urls(cw), 'ClinicWorkspace makes the same server calls as before');

console.log('\n✅ OPD admin redesign OK');
