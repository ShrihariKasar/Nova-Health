// OT redesign (docs/HEALTHRAY_GAP.md section 20): surgery stages Scheduled → In theatre → Recovery → Done in one chip
// group (with Requests), a day calendar of theatres × hours, the surgery as a side panel with a step bar and tabs,
// "Schedule surgery" opening the next request, a short rail and an attention tray. New look only; the old look stays,
// and no server call is added.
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
const DIR = 'src/pages/ot';
const BASE = '12a503e';

console.log('🧪 OT REDESIGN\n');

/* ---------- O1: rules in one pure file ---------- */
const R = await import('../src/pages/ot/otRules');
assert(!/^import (?!type)/m.test(read(`${DIR}/otRules.ts`)), 'rules file imports types only');

assert(R.OT_STAGES.map((s) => `${s.key}:${s.label}:${s.state}`).join(',') === 'scheduled:Scheduled:new,theatre:In theatre:engaged,recovery:Recovery:waiting,done:Done:done', 'four stages and colours');
assert(R.otStage('SCHEDULED') === 'scheduled', 'SCHEDULED → Scheduled');
assert(R.otStage('RECEIVED_IN_OT') === 'theatre' && R.otStage('IN_SURGERY') === 'theatre', 'received in OT or in surgery → In theatre');
assert(R.otStage('IN_RECOVERY') === 'recovery', 'IN_RECOVERY → Recovery');
assert(R.otStage('RETURNED_TO_WARD') === 'done' && R.otStage('CLOSED') === 'done', 'back on ward or closed → Done');
assert(R.otStage('REQUESTED') === null && R.otStage('CANCELLED') === null && R.otStage('ABANDONED') === null, 'requests, cancelled and abandoned have no stage');
assert(R.OT_CHIPS.join(',') === 'all,requests,scheduled,theatre,recovery,done', 'one chip group: all, requests, the four stages');
assert(R.OT_CALENDAR_CHIPS.join(',') === 'all,scheduled,theatre', 'all, scheduled and in theatre show the calendar; the rest are tables');

// Schedule surgery: the next request (emergency, then urgent, then the oldest)
const rq = (id: string, urgency: string, requestedAt: string) => ({ id, urgency, requestedAt }) as never;
assert(R.nextRequest([rq('a', 'ELECTIVE', '2026-12-01T08:00:00Z'), rq('b', 'URGENT', '2026-12-03T08:00:00Z'), rq('c', 'EMERGENCY', '2026-12-04T08:00:00Z'), rq('d', 'URGENT', '2026-12-02T08:00:00Z')])?.id === 'c', 'emergency first');
assert(R.nextRequest([rq('a', 'ELECTIVE', '2026-12-01T08:00:00Z'), rq('b', 'URGENT', '2026-12-03T08:00:00Z'), rq('d', 'URGENT', '2026-12-02T08:00:00Z')])?.id === 'd', 'then urgent, oldest first');
assert(R.nextRequest([]) === null, 'nothing waiting: none');

// the step bar
const steps = (status: string, preop: { done: number; required: number } | null = null) =>
  R.caseSteps({ status, preop } as never).map((s: { key: string; state: string }) => `${s.key}:${s.state}`).join(',');
assert(steps('REQUESTED', { done: 2, required: 7 }) === 'requested:current,scheduled:todo,preop:todo,theatre:todo,recovery:todo,done:todo', 'requested: waiting to be scheduled');
assert(steps('SCHEDULED', { done: 3, required: 7 }) === 'requested:done,scheduled:done,preop:current,theatre:todo,recovery:todo,done:todo', 'scheduled, checklist incomplete: on the pre-op step');
assert(steps('SCHEDULED', { done: 7, required: 7 }) === 'requested:done,scheduled:done,preop:done,theatre:current,recovery:todo,done:todo', 'checklist complete: next is theatre');
assert(steps('IN_SURGERY') === 'requested:done,scheduled:done,preop:done,theatre:current,recovery:todo,done:todo', 'in surgery');
assert(steps('IN_RECOVERY') === 'requested:done,scheduled:done,preop:done,theatre:done,recovery:current,done:todo', 'in recovery');
assert(steps('RETURNED_TO_WARD') === 'requested:done,scheduled:done,preop:done,theatre:done,recovery:done,done:current', 'back on ward: notes to close');
assert(steps('CLOSED') === 'requested:done,scheduled:done,preop:done,theatre:done,recovery:done,done:done', 'closed: every step done');
assert(R.caseSteps({ status: 'CANCELLED', preop: null } as never).length === 0, 'cancelled: no step bar');
assert(R.CASE_STEP_LABEL.preop === 'Pre-op checklist' && R.CASE_STEP_LABEL.theatre === 'In theatre', 'step names');

// tabs
assert(R.caseTabs('SCHEDULED').join(',') === 'details,preop,charges,history', 'before theatre: no In theatre tab');
assert(R.caseTabs('IN_SURGERY').join(',') === 'details,theatre,preop,charges,history', 'in theatre and after: In theatre tab');
assert(R.caseTabs('CANCELLED').join(',') === 'details,history', 'cancelled: details and history');
assert(R.defaultCaseTab('SCHEDULED') === 'preop' && R.defaultCaseTab('REQUESTED') === 'preop' && R.defaultCaseTab('IN_SURGERY') === 'theatre'
  && R.defaultCaseTab('IN_RECOVERY') === 'theatre' && R.defaultCaseTab('CLOSED') === 'details', 'opening tab by status');

// calendar geometry: minutes from the list day's midnight, hours shown widen to fit every case
assert(R.minuteOfDay('2026-12-04T09:30:00', '2026-12-04') === 570, 'minute of the day');
assert(R.minuteOfDay('2026-12-03T23:00:00', '2026-12-04') === 0 && R.minuteOfDay('2026-12-05T01:00:00', '2026-12-04') === 1440, 'clipped to the day');
assert(JSON.stringify(R.calendarHours([], '2026-12-04')) === '[7,21]', 'default 7 AM to 9 PM');
assert(JSON.stringify(R.calendarHours([{ scheduledStart: '2026-12-04T05:15:00', scheduledEnd: '2026-12-04T06:00:00' }, { scheduledStart: '2026-12-04T21:00:00', scheduledEnd: '2026-12-04T22:30:00' }] as never, '2026-12-04')) === '[5,23]', 'widened to fit early and late cases');

// cases that overlap in one theatre sit side by side (none hides another)
const lanes = R.layoutLanes([{ id: 'a', from: 480, to: 600 }, { id: 'b', from: 480, to: 600 }, { id: 'c', from: 540, to: 660 }, { id: 'd', from: 660, to: 720 }, { id: 'e', from: 600, to: 660 }]);
assert(lanes.a.lane === 0 && lanes.b.lane === 1 && lanes.c.lane === 2 && lanes.a.lanes === 3 && lanes.c.lanes === 3, 'three overlapping cases: three lanes');
assert(lanes.e.lane === 0 && lanes.e.lanes === 3, 'a case in the same overlap group reuses a free lane');
assert(lanes.d.lane === 0 && lanes.d.lanes === 1, 'a case after the group has the full width');

// rail
assert(R.otPages({ manage: true, doctor: false }).join(',') === 'list,command,reviews', 'manager: list, command view, consent reviews');
assert(R.otPages({ manage: false, doctor: true }).join(',') === 'list,mine', 'surgeon: list and my patients');
assert(R.otPages({ manage: false, doctor: false }).join(',') === 'list', 'nurse / anaesthetist: list');

// many theatres: a picker (remembered per user) and a rows layout past six theatres
const th = [{ id: 't1' }, { id: 't2' }, { id: 't3' }];
assert(R.pickTheatres(th, null).map((t: { id: string }) => t.id).join(',') === 't1,t2,t3', 'no choice saved: every theatre');
assert(R.pickTheatres(th, ['t3', 't1']).map((t: { id: string }) => t.id).join(',') === 't1,t3', 'picked theatres, in the board order');
assert(R.pickTheatres(th, ['gone']).length === 3 && R.pickTheatres(th, []).length === 3, 'a saved choice that no longer matches: every theatre');
assert(R.defaultLayout(6) === 'columns' && R.defaultLayout(7) === 'rows', 'columns up to six theatres, rows past six');
assert(R.theatrePickerLabel(12, 12) === 'All 12' && R.theatrePickerLabel(4, 12) === '4 of 12', 'picker label');
assert(R.calendarPrefsKey('42') === 'hms.ot.calendar.42', 'choice remembered per user');
assert(JSON.stringify(R.readCalendarPrefs('{"theatres":["t1"],"layout":"rows"}')) === '{"theatres":["t1"],"layout":"rows"}', 'saved choice read back');
assert(JSON.stringify(R.readCalendarPrefs('not json')) === '{"theatres":null,"layout":null}' && JSON.stringify(R.readCalendarPrefs(null)) === '{"theatres":null,"layout":null}'
  && JSON.stringify(R.readCalendarPrefs('{"theatres":"x","layout":"diagonal"}')) === '{"theatres":null,"layout":null}', 'a broken saved choice is ignored');

/* ---------- O2: the calendar ---------- */
const cal = read(`${DIR}/OtCalendar.tsx`);
assert(/calendarHours\(/.test(cal) && /minuteOfDay\(/.test(cal) && /otStage\(/.test(cal), 'calendar uses the rules');
assert(/theatres\.map/.test(cal) && /role="grid"|aria-label=\{`\$\{t\.code\}/.test(cal), 'one column per theatre');
assert(/onSlot/.test(cal) && /releases/.test(cal), 'free hours can be booked; released windows shaded');
assert(/layoutLanes\(/.test(cal), 'overlapping cases side by side');
assert(/position: 'sticky'[^}]*top: 0/.test(cal) && /position: 'sticky'[^}]*left: 0/.test(cal), 'theatre names and hours stay pinned while scrolling');
assert(/pickTheatres\(/.test(cal) && /aria-label="Choose theatres"/.test(cal) && /aria-expanded=/.test(cal), 'theatre picker');
assert(/aria-label="Calendar layout"/.test(cal) && /defaultLayout\(/.test(cal) && />Rows</.test(cal) && />Columns</.test(cal), 'columns | rows switch');
assert(/calendarPrefsKey\(/.test(cal) && /localStorage/.test(cal), 'the choice is remembered on this computer per user');
assert(/<OtCalendar[^>]*userId=\{userId\}/.test(read(`${DIR}/OtDashboard.tsx`)), 'workspace passes the user');

/* ---------- O3: workspace wiring (new look only) ---------- */
const ws = read(`${DIR}/OtDashboard.tsx`);
assert(/const v2 = useUiPrefs\(\)\.theme === 'v2'/.test(ws), 'workspace reads the look');
assert(/HmsCountChips label="Surgery stage"/.test(ws) && /OT_CHIPS\.map/.test(ws), 'one chip group');
assert(/<OtCalendar\b/.test(ws), 'new look draws the calendar');
assert(/!v2 && <HmsKpiRow/.test(ws), 'KPI cards only in the old look');
assert(/BillingAttention items=\{attention\}/.test(ws), 'attention tray');
assert(/Schedule surgery/.test(ws) && /nextRequest\(/.test(ws), 'main button: Schedule surgery opens the next request');
assert(/asPanel/.test(ws) && /HmsSubTabs label="Surgery sections"/.test(ws) && /caseSteps\(/.test(ws), 'surgery opens as a side panel with steps and tabs');
assert(/otPages\(/.test(ws), 'rail pages');
assert(/<ReviewDialog[^>]*\bpage\b/.test(ws), 'consent reviews as a page');
assert(/initialTheatreId/.test(ws) && /initialStart/.test(ws), 'a free hour pre-fills theatre and time in the booking');
// command view as a rail page: one header (the page's), working KPI cards
const cmd = read(`${DIR}/OtCommand.tsx`);
assert(/view === 'command' \? <OtCommand embedded\b/.test(ws), 'new look: command view drawn inside the page (no second header)');
assert(/!embedded && <HmsPageHeader/.test(cmd), 'command view keeps its own header only when it stands alone (old look)');
assert(/refreshTick/.test(cmd) && /refreshTick=\{cmdTick\}/.test(ws), 'the page Refresh reloads the command view');
assert(/PAGE_DESCRIPTION\[view\]/.test(ws), 'page description matches the page');
assert(!/onOpen: (embedded \? [^,]*: )?\(\) => undefined/.test(cmd) && (cmd.match(/onOpen: jump\(|onOpen: openNotes/g) || []).length === 4, 'both looks: every KPI card opens something');
assert((ws.match(/<OtCommand [^>]*onOpenNotes=\{/g) || []).length === 2, 'both looks: Notes overdue opens the theatre list');
assert(/onOpenNotes/.test(cmd) && /onOpenNotes=\{/.test(ws), 'Notes overdue opens the theatre list on Done');
assert(/scrollIntoView/.test(cmd), 'other cards jump to their detail section');
assert(/id="ot-to-close"/.test(ws) && /onOpenNotes=\{\(\) => \{ setView\('list'\); setJumpTo\('ot-to-close'\); \}\}/.test(ws) && /scrollIntoView/.test(ws), 'old look: Notes overdue scrolls to the To close panel');
// old look keeps its panels
assert(/Recovery bay \(/.test(ws) && /To close · back on the ward/.test(ws), 'old look unchanged (recovery bay, to close)');

/* ---------- safety net: same server calls ---------- */
const calls = (src: string) => [...new Set([...src.matchAll(/\b(otService|api)\.(\w+)\(/g)].map((m) => `${m[1]}.${m[2]}`))].sort().join(' ');
const before = (f: string) => { try { return execSync(`git show ${BASE}:frontend/${f}`, { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'ignore'] }); } catch { return ''; } };
assert(calls(before(`${DIR}/OtDashboard.tsx`)) === calls(ws), 'OtDashboard.tsx makes the same server calls as before');
for (const f of ['OtCalendar.tsx', 'otRules.ts']) assert(calls(read(`${DIR}/${f}`)) === '', `${f} makes no server calls`);

console.log('\n✅ ot redesign OK');
