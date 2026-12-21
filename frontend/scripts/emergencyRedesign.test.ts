// Emergency redesign (docs/HEALTHRAY_GAP.md section 19): case stages Arrived → Triaged → Under treatment → Disposed in one
// chip group, the bed board by bay with triage colour bands, the patient as a side panel with tabs, a rail of pages
// (board, co-signs, command view, MLC register, ED bills, order sets) and an attention tray in place of stacked banners.
// New look only; the old look stays, and no server call is added.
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
const DIR = 'src/pages/emergency';
const BASE = '953eb71';

console.log('🧪 EMERGENCY REDESIGN\n');

/* ---------- E1: rules in one pure file ---------- */
const R = await import('../src/pages/emergency/edRules');
assert(!/^import (?!type)/m.test(read(`${DIR}/edRules.ts`)), 'rules file imports types only');

const visit = (state: string, p: Record<string, unknown> = {}) => ({
  id: `${state}-${Math.random()}`, state, triageCategory: null, isMlc: false, patient: { isTemporary: false },
  timers: { sinceArrival: 10 }, ...p,
}) as never;
assert(R.ED_STAGES.map((s) => `${s.key}:${s.label}:${s.state}`).join(',') === 'arrived:Arrived:new,triaged:Triaged:waiting,treatment:Under treatment:engaged,disposed:Disposed:checkout', 'four stages and colours');
assert(R.edStage(visit('ARRIVED')) === 'arrived' && R.edStage(visit('TRIAGED')) === 'triaged', 'ARRIVED → Arrived, TRIAGED → Triaged');
assert(R.edStage(visit('UNDER_TREATMENT')) === 'treatment' && R.edStage(visit('OBSERVATION')) === 'treatment', 'under treatment or observation → Under treatment');
assert(R.edStage(visit('DISPOSITION_DECIDED')) === 'disposed' && R.edStage(visit('BROUGHT_DEAD')) === 'disposed', 'decision made (admit / OT / discharge) or brought dead → Disposed');

// one chip group: All, the four stages, Unidentified, MLC
assert(R.ED_CHIPS.join(',') === 'all,arrived,triaged,treatment,disposed,unknown,mlc', 'one chip group: all, stages, unidentified, MLC');
const unknownMlc = visit('UNDER_TREATMENT', { isMlc: true, patient: { isTemporary: true } });
assert(R.edChipMatch('all', visit('TRIAGED')) && R.edChipMatch('treatment', unknownMlc) && !R.edChipMatch('arrived', unknownMlc), 'stage chips match by stage');
assert(R.edChipMatch('unknown', unknownMlc) && R.edChipMatch('mlc', unknownMlc) && !R.edChipMatch('mlc', visit('TRIAGED')), 'Unidentified and MLC chips');

// waiting patients: RED first, then not yet triaged, then ORANGE → BLUE; the longest wait first within each
const w = (c: string | null, m: number) => visit(c ? 'TRIAGED' : 'ARRIVED', { triageCategory: c, timers: { sinceArrival: m }, id: `${c}-${m}` });
const order = R.sortWaiting([w('NON_URGENT', 90), w(null, 5), w('URGENT', 20), w('IMMEDIATE', 3), w(null, 40), w('VERY_URGENT', 1)] as never[]).map((x: { id: string }) => x.id);
assert(order.join(',') === 'IMMEDIATE-3,null-40,null-5,VERY_URGENT-1,URGENT-20,NON_URGENT-90', 'waiting order: RED, not triaged, ORANGE … BLUE, longest wait first');

// band text colour readable on each triage colour (light on red and blue, dark on orange, yellow, green)
assert(['IMMEDIATE', 'NON_URGENT'].every((c) => R.bandInk(c as never) === 'light') && ['VERY_URGENT', 'URGENT', 'STANDARD'].every((c) => R.bandInk(c as never) === 'dark') && R.bandInk(null) === 'dark', 'band text colour per triage colour');

// patient tabs by role
const tabs = (role: string, temp = false) => R.recordTabs(role, temp).join(',');
assert(tabs('NURSE') === 'triage,orders,notes,decision,legal' && tabs('DOCTOR') === 'triage,orders,notes,decision,legal', 'nurse and doctor: Triage, Orders & tasks, Notes, Decision, Legal & bill');
assert(tabs('RECEPTIONIST') === 'legal' && tabs('RECEPTIONIST', true) === 'legal,identify', 'ED registration: Legal & bill (+ Identify for an unidentified patient)');
assert(tabs('CASHIER') === 'legal' && tabs('CASHIER', true) === 'legal', 'ED billing: Legal & bill only');
assert(tabs('DEPARTMENT_ADMIN', true) === 'triage,orders,notes,decision,legal,identify', 'ED in-charge: every tab');
assert(R.defaultTab('NURSE', false) === 'triage' && R.defaultTab('DOCTOR', false) === 'orders' && R.defaultTab('CASHIER', false) === 'legal'
  && R.defaultTab('RECEPTIONIST', true) === 'identify' && R.defaultTab('RECEPTIONIST', false) === 'legal' && R.defaultTab('DEPARTMENT_ADMIN', false) === 'triage', 'opening tab by role');
assert(R.RECORD_TAB_LABEL.legal === 'Legal & bill' && R.RECORD_TAB_LABEL.orders === 'Orders & tasks', 'tab names');

// rail pages by role
const rail = (role: string) => R.edPages(role).join(',');
assert(rail('NURSE') === 'board,mlc', 'nurse: board and MLC register');
assert(rail('DOCTOR') === 'board,cosign,mlc', 'doctor: board, co-signs and MLC register');
assert(rail('RECEPTIONIST') === 'board,mlc', 'registration: board and MLC register');
assert(rail('CASHIER') === 'board,bills', 'billing: board and ED bills');
assert(rail('DEPARTMENT_ADMIN') === 'board,cosign,command,mlc,bills,sets', 'in-charge: every page');

/* ---------- E2: board of bays with colour bands ---------- */
const board = read(`${DIR}/EdBoardV2.tsx`);
assert(/sortWaiting\(/.test(board) && /edChipMatch\(/.test(board) && /bandInk\(/.test(board), 'board uses the rules (waiting order, chip filter, band text)');
assert(/TRIAGE\[[^\]]+\]\.color/.test(board) && /until triaged/.test(board), 'each card has a triage colour band (grey until triaged)');
assert(/BAYS\.map|bays\.map/.test(board) && /aria-pressed=\{/.test(board), 'bays as sections; the open patient card is marked');
assert(/chip !== 'all'/.test(board), 'with a chip on, free bays and other patients are hidden');

/* ---------- E3: workspace wiring (new look only) ---------- */
const ws = read(`${DIR}/EmergencyWorkspace.tsx`);
assert(/const v2 = useUiPrefs\(\)\.theme === 'v2'/.test(ws), 'workspace reads the look');
assert(/HmsCountChips label="Case stage"/.test(ws) && /ED_CHIPS\.map/.test(ws), 'one chip group over the board');
assert(/<EdBoardV2\b/.test(ws), 'new look draws the new board');
assert(/!v2 && <HmsKpiRow/.test(ws), 'KPI cards only in the old look');
assert(/BillingAttention items=\{attention\}/.test(ws), 'attention tray in the header');
assert(/Register arrival/.test(ws), 'main button: Register arrival');
assert(/asPanel/.test(ws) && /HmsSubTabs label="Patient sections"/.test(ws), 'patient opens as a side panel with tabs');
assert(/edPages\(role\)/.test(ws), 'rail pages by role');
for (const [comp, f] of [['CosignDialog', 'EdClinical.tsx'], ['OrderSetEditor', 'EdClinical.tsx'], ['CommandDialog', 'EdCommand.tsx'], ['BillsDialog', 'EdBilling.tsx'], ['MlcRegisterDialog', 'EdBilling.tsx']]) {
  assert(new RegExp(`<${comp}[^>]*\\bpage\\b`).test(ws), `${comp} opens as a page in the new look`);
  assert(/EdFrame/.test(read(`${DIR}/${f}`)), `${f}: ${comp} can draw as a page`);
}
// old look keeps its stacked banners and the highlight chips
assert(/aria-label="Highlight"/.test(ws) && /HmsKpiRow/.test(ws), 'old look unchanged (highlight chips, KPI cards)');

/* ---------- safety net: same server calls ---------- */
const calls = (src: string) => [...new Set([...src.matchAll(/\b(emergencyService|api)\.(\w+)\(/g)].map((m) => `${m[1]}.${m[2]}`))].sort().join(' ');
const before = (f: string) => { try { return execSync(`git show ${BASE}:frontend/${f}`, { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'ignore'] }); } catch { return ''; } };
for (const f of ['EmergencyWorkspace.tsx', 'EdClinical.tsx', 'EdCommand.tsx', 'EdBilling.tsx']) {
  assert(calls(before(`${DIR}/${f}`)) === calls(read(`${DIR}/${f}`)), `${f} makes the same server calls as before`);
}
for (const f of ['EdBoardV2.tsx', 'edRules.ts', 'EdFrame.tsx']) {
  assert(calls(read(`${DIR}/${f}`)) === '', `${f} makes no server calls`);
}

console.log('\n✅ emergency redesign OK');
