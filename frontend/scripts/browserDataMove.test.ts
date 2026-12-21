// All hospital data in the database (integration plan Job A, Task 8, 8 Dec 2026): records this browser kept before
// they were saved on the server (nurse handovers, outside patient documents, the chamber assistant's contact log) are
// moved to the hospital's server once, then removed from the browser. A record leaves the browser only after the
// server has saved it; anything the server does not take stays and is tried again at the next sign-in. No other
// browser key is touched.
import * as fs from 'fs';
import * as path from 'path';
import { moveBrowserData, MOVE_KEYS, type MoveSender } from '../src/services/browserDataMove';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ PASSED: ${message}`);
  }
}
const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf-8').replace(/\r\n/g, '\n');

console.log('🧪 OLD BROWSER RECORDS MOVE TO THE SERVER ONCE\n');

/* ---------- fakes: a browser store and the server ---------- */
const fakeStore = (init: Record<string, string>) => {
  const m = new Map(Object.entries(init));
  return {
    m,
    getItem: (k: string) => (m.has(k) ? (m.get(k) as string) : null),
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
};
type Call = { kind: 'handover' | 'document' | 'contact'; body: Record<string, unknown>; file?: File | null };
/** A server that saves everything unless `fail(call)` returns an error to throw. */
const fakeServer = (fail: (c: Call) => unknown = () => null, onCall: (c: Call) => void = () => {}) => {
  const calls: Call[] = [];
  const go = async (c: Call) => {
    calls.push(c);
    onCall(c);
    const err = fail(c);
    if (err) throw err;
    return { ok: true };
  };
  const send: MoveSender = {
    handover: (body) => go({ kind: 'handover', body }),
    document: (body, file) => go({ kind: 'document', body, file }),
    contact: (body) => go({ kind: 'contact', body }),
  };
  return { calls, send };
};
const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { response: { status } });
const networkError = () => new Error('Network Error');

const at1 = '2026-11-20T09:15:00.000Z';
const handover = (id: string) => ({
  id, at: at1, shift: 'MORNING', from: 'Nurse Asha', to: 'Nurse Bina', situation: 'Calm OPD', background: 'b', assessment: 'a',
  recommendation: 'r', checklist: { crashCart: true }, exceptions: '', counts: { triaged: 3, waiting: 1, onBeds: 0, specimensPending: 0, criticalOpen: 0 },
});
const png = 'data:image/png;base64,' + Buffer.from('PNGDATA').toString('base64');
const document = (id: string, extra: Record<string, unknown> = {}) => ({
  id, uhid: 'UHID-1', patientName: 'Asha Rao', title: 'CBC report', category: 'LAB', source: 'City Lab', reportDate: '2026-11-19',
  note: 'fasting', fileName: 'cbc.png', fileType: 'image/png', dataUrl: png, doctor: 'Dr Sen', uploadedBy: 'Reception Ravi',
  uploadedAt: at1, shownToDoctorAt: '2026-11-20T10:00:00.000Z', ...extra,
});
const contact = (id: string) => ({ id, kind: 'LAB_INFORMED', ref: 'LAB-9', uhid: 'UHID-1', at: at1, by: 'Assistant Dev', note: 'called' });
const OTHER = { nh_doctor_sessions: '{"Dr Sen":{}}', nh_opd_admin_log: '[{"id":"x"}]', token: 'abc', nh_department_workspaces: '{}' };
const full = () => fakeStore({
  [MOVE_KEYS.handovers]: JSON.stringify([handover('h1'), handover('h2')]),
  [MOVE_KEYS.documents]: JSON.stringify([document('d1'), document('d2', { dataUrl: undefined, fileName: undefined, fileType: undefined })]),
  [MOVE_KEYS.contacts]: JSON.stringify([contact('c1')]),
  ...OTHER,
});
const list = (s: ReturnType<typeof fakeStore>, k: string) => JSON.parse(s.getItem(k) || '[]') as { id: string }[];

/* ---------- everything moves, keeping who wrote it and when ---------- */
{
  const s = full();
  const { calls, send } = fakeServer();
  const r = await moveBrowserData(s, send);
  assert(r.moved === 5 && r.kept === 0, 'every old record is moved (5 moved, 0 kept)');
  assert(calls.map((c) => c.body.clientRef).join(',') === 'h1,h2,d1,d2,c1', 'each record goes up with its old browser id as its reference, so a repeat never makes a second copy');
  assert(calls.every((c) => c.body.imported === true || c.body.imported === 'true'), 'every record is sent as moved (imported), not as a new save');
  const h = calls[0].body;
  assert(h.from === 'Nurse Asha' && h.at === at1 && h.shift === 'MORNING' && h.to === 'Nurse Bina' && h.situation === 'Calm OPD'
    && (h.checklist as Record<string, boolean>).crashCart === true && (h.counts as Record<string, number>).triaged === 3, 'a handover keeps its nurse, time, shift and contents');
  const d = calls[2].body;
  assert(d.uploadedBy === 'Reception Ravi' && d.uploadedAt === at1 && d.shownToDoctorAt === '2026-11-20T10:00:00.000Z' && d.uhid === 'UHID-1'
    && d.title === 'CBC report' && d.category === 'LAB' && d.source === 'City Lab' && d.reportDate === '2026-11-19' && d.note === 'fasting' && d.doctor === 'Dr Sen',
  'a document keeps who filed it, when, when the doctor saw it, and its details');
  assert(!('dataUrl' in d) && !('patientName' in d) && !('id' in d), 'a document sends only the fields the server takes (the scan goes as a file)');
  const f = calls[2].file;
  assert(!!f && f.type === 'image/png' && f.name === 'cbc.png' && Buffer.from(await f.arrayBuffer()).toString() === 'PNGDATA', 'the scan kept in the browser goes up as the same file');
  assert(calls[3].file === null, 'a document without a scan goes up without a file');
  const c = calls[4].body;
  assert(c.by === 'Assistant Dev' && c.at === at1 && c.kind === 'LAB_INFORMED' && c.ref === 'LAB-9' && c.uhid === 'UHID-1' && c.note === 'called', 'a contact keeps who made it, when, and what it was about');
  assert(s.getItem(MOVE_KEYS.handovers) === null && s.getItem(MOVE_KEYS.documents) === null && s.getItem(MOVE_KEYS.contacts) === null, 'once a store is empty its browser key is removed');
  assert(Object.entries(OTHER).every(([k, v]) => s.getItem(k) === v), 'no other browser key is touched');
  const again = fakeServer();
  const r2 = await moveBrowserData(s, again.send);
  assert(again.calls.length === 0 && r2.moved === 0 && r2.kept === 0, 'a second run sends nothing (nothing is left to move)');
}

/* ---------- a record the server refuses stays; the rest move ---------- */
{
  const s = full();
  const { calls, send } = fakeServer((c) => (c.body.clientRef === 'h2' ? httpError(409) : c.body.clientRef === 'd1' ? httpError(400) : null));
  const r = await moveBrowserData(s, send);
  assert(calls.length === 5 && r.moved === 3 && r.kept === 2, 'a refused record (409, 400) does not stop the others');
  assert(list(s, MOVE_KEYS.handovers).map((x) => x.id).join() === 'h2' && list(s, MOVE_KEYS.documents).map((x) => x.id).join() === 'd1',
    'only the refused records stay in the browser, unchanged, for the next sign-in');
  assert((list(s, MOVE_KEYS.documents)[0] as unknown as { dataUrl: string }).dataUrl === png, 'a refused document keeps its scan in the browser');
}

/* ---------- the server cannot be reached: nothing is lost, nothing more is tried ---------- */
for (const [label, err] of [['cannot be reached', networkError()], ['fails (500)', httpError(500)]] as const) {
  const s = full();
  const before = new Map(s.m);
  const { calls, send } = fakeServer(() => err);
  const r = await moveBrowserData(s, send);
  assert(calls.length === 1 && r.moved === 0 && r.kept === 5, `when the server ${label}, the move stops at once and keeps everything`);
  assert([...before].every(([k, v]) => s.m.get(k) === v) && s.m.size === before.size, `when the server ${label}, the browser is left exactly as it was`);
}

/* ---------- this user may not save one kind: that kind waits for someone who may ---------- */
{
  const s = full();
  const { calls, send } = fakeServer((c) => (c.kind === 'handover' ? httpError(403) : null));
  const r = await moveBrowserData(s, send);
  assert(calls.filter((c) => c.kind === 'handover').length === 1, 'after one "not allowed" the other handovers are not sent (no repeat refusals)');
  assert(r.moved === 3 && r.kept === 2 && list(s, MOVE_KEYS.handovers).length === 2 && s.getItem(MOVE_KEYS.documents) === null,
    'the kinds this user may save still move; the rest stay for a user who may');
}

/* ---------- what cannot be read or sent faithfully is kept, never deleted ---------- */
{
  const s = fakeStore({
    [MOVE_KEYS.handovers]: '{not json',
    [MOVE_KEYS.documents]: JSON.stringify([document('d1', { dataUrl: 'data:image/png;base64,@@@' }), { title: 'no id' }]),
    [MOVE_KEYS.contacts]: JSON.stringify({ not: 'a list' }),
  });
  const { calls, send } = fakeServer();
  const r = await moveBrowserData(s, send);
  assert(calls.length === 0 && r.moved === 0, 'nothing is sent for unreadable stores, records without an id, or a scan that cannot be read');
  assert(s.getItem(MOVE_KEYS.handovers) === '{not json' && s.getItem(MOVE_KEYS.contacts) === JSON.stringify({ not: 'a list' }) && list(s, MOVE_KEYS.documents).length === 2,
    'those stay in the browser untouched');
  assert(r.kept === 2, 'records that stay are counted as kept');
}

/* ---------- a record added during the move is not lost ---------- */
{
  const s = fakeStore({ [MOVE_KEYS.contacts]: JSON.stringify([contact('c1')]) });
  const { send } = fakeServer(() => null, () => {
    const now = JSON.parse(s.getItem(MOVE_KEYS.contacts) || '[]');
    if (!now.some((x: { id: string }) => x.id === 'c9')) s.setItem(MOVE_KEYS.contacts, JSON.stringify([contact('c9'), ...now]));
  });
  await moveBrowserData(s, send);
  assert(list(s, MOVE_KEYS.contacts).map((x) => x.id).join() === 'c9', 'removing a moved record re-reads the store, so a record written meanwhile stays');
}

/* ---------- review fixes (8 Dec 2026) ---------- */
{ // old contact ids were `alog-<time>`: two made in the same millisecond share an id
  const a = contact('alog-1700');
  const b = { ...contact('alog-1700'), uhid: 'UHID-2', note: 'second' };
  const s = fakeStore({ [MOVE_KEYS.contacts]: JSON.stringify([a, b]) });
  const saved = new Map<string, string>();
  const { calls, send } = fakeServer((c) => { // the server: same reference + different content = 409
    const ref = String(c.body.clientRef);
    const content = JSON.stringify({ ...c.body, clientRef: undefined });
    if (saved.has(ref) && saved.get(ref) !== content) return httpError(409);
    saved.set(ref, content);
    return null;
  });
  const r = await moveBrowserData(s, send);
  assert(r.moved === 2 && s.getItem(MOVE_KEYS.contacts) === null, 'two old records sharing an id both move (neither is lost or refused)');
  assert(calls[0].body.clientRef !== calls[1].body.clientRef && String(calls[0].body.clientRef).length <= 64, 'records sharing an id get different references (at most 64 characters)');
  const again = fakeStore({ [MOVE_KEYS.contacts]: JSON.stringify([a, b]) });
  const twice = fakeServer();
  await moveBrowserData(again, twice.send);
  assert(twice.calls.map((c) => c.body.clientRef).join() === calls.map((c) => c.body.clientRef).join(), 'the same records get the same references every time (a repeat is still recognised)');
}
{ // removing a moved record removes only that record, not another with the same id
  const a = contact('alog-1');
  const b = { ...contact('alog-1'), note: 'other' };
  const s = fakeStore({ [MOVE_KEYS.contacts]: JSON.stringify([a, b]) });
  const { send } = fakeServer((c) => (c.body.note === 'other' ? httpError(400) : null));
  await moveBrowserData(s, send);
  assert(list(s, MOVE_KEYS.contacts).length === 1 && (list(s, MOVE_KEYS.contacts)[0] as unknown as { note: string }).note === 'other', 'only the record the server saved is removed (its twin stays)');
}
for (const code of [408, 429]) {
  const s = full();
  const { calls, send } = fakeServer(() => httpError(code));
  const r = await moveBrowserData(s, send);
  assert(calls.length === 1 && r.kept === 5 && r.stopped, `a ${code} (server busy) stops the move instead of sending the rest`);
}
{
  const s = full();
  const r1 = await moveBrowserData(s, fakeServer(() => networkError()).send);
  const r2 = await moveBrowserData(s, fakeServer((c) => (c.body.clientRef === 'h1' ? httpError(400) : null)).send);
  assert(r1.stopped === true && r2.stopped === false, 'the result says whether the move was stopped (server not answering) or finished');
}
{
  const s = fakeStore({ [MOVE_KEYS.documents]: JSON.stringify([document('d1', { dataUrl: 'data:image/png;name=cbc.png;base64,' + Buffer.from('PNGDATA').toString('base64') })]) });
  const { calls, send } = fakeServer();
  await moveBrowserData(s, send);
  assert(calls.length === 1 && calls[0].file?.type === 'image/png' && Buffer.from(await calls[0].file!.arrayBuffer()).toString() === 'PNGDATA', 'a scan whose data URL carries a name still goes up as the same file');
}

/* ---------- only into North Hospital (user decision, 8 Dec 2026) ---------- */
const { movesInto } = await import('../src/services/browserDataMove');
assert(movesInto('NORTH-01') && movesInto(' north-01 '), 'signed in to North Hospital (NORTH-01), old records move');
assert(!movesInto('ASHA-02') && !movesInto('') && !movesInto('NORTH-011'), 'signed in to any other hospital (or none), old records are left untouched');

/* ---------- wiring: signed in only, after sign-in, no browser-only fallback ---------- */
const move = read('src/services/browserDataMove.ts');
assert(!/from '\.\/api'|import api/.test(move), 'the move logic has no server import of its own (the caller passes the sender)');
const comp = read('src/config/BrowserDataMove.tsx');
assert(/signedInToServer\(\)/.test(comp) && /!movesInto\(hospitalCode\(\)\)/.test(comp) && /moveBrowserData\(/.test(comp) && /useAuth\(\)/.test(comp),'the move runs after sign-in to the hospital server only (never for the demo sign-in)');
assert(/imported: 'true'|imported: true/.test(comp + move) && /\/opd\/nurse-handovers\//.test(comp) && /\/opd\/patient-documents\//.test(comp) && /\/opd\/patient-contacts\//.test(comp),
  'the sender posts to the three server record lists');
assert(/<BrowserDataMove \/>/.test(read('src/App.tsx')), 'the app runs the move');
assert(/sessionStorage/.test(comp) && /stopped/.test(comp), 'the move runs once per sign-in in a tab (again only when the server did not answer), not on every reload');
assert(!/if \([^)]*running\) return/.test(comp) && /running = \(running \?\? Promise\.resolve\(\)\)/.test(comp), 'a sign-in during a running move waits for it, then runs its own (it is not skipped)');

console.log('\n✅ Old browser records move to the server once');
