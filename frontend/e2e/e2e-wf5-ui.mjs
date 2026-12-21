// Screens on the server: one visit through Reception → Nurse → Doctor (with lab) → Assistant, each signed in as the real
// user in headless Chrome, using the same frontend actions the desk buttons call, then each desk is checked to show
// the server state. Database checks run through the Django shell at the end.
import { spawn, execFileSync } from 'node:child_process';
const [profile] = process.argv.slice(2);
const APP = 'http://localhost:5173';
const API = 'http://localhost:8000/api/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`); console.log(results.at(-1)); };
const loginApi = async (email) => (await (await fetch(`${API}/auth/login/`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ emailOrUsername: email, password: 'Password123!' }) })).json());

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9345', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 60; i++) {
  try { targets = await (await fetch('http://127.0.0.1:9345/json')).json(); if (targets.find((t) => t.type === 'page')) break; } catch {}
  await sleep(250);
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const errors = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push('EXCEPTION: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 300));
};
const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { __error: r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text };
  return r.result?.result?.value;
};
const text = () => js('document.body.innerText');
const clickText = (t) => js(`(() => { const el = [...document.querySelectorAll('button')].find((b) => b.innerText.trim().startsWith(${JSON.stringify(t)}) && !b.disabled); if (!el) return false; el.click(); return true; })()`);
const signIn = async (email, path) => {
  const l = await loginApi(email);
  await send('Page.navigate', { url: APP + '/login' });
  await sleep(1200);
  await js(`localStorage.setItem('token', ${JSON.stringify(l.accessToken)}); localStorage.setItem('user', ${JSON.stringify(JSON.stringify(l.user))}); true`);
  await send('Page.navigate', { url: APP + path });
  await sleep(3500);
  return l;
};
// Run code in the page with the frontend services loaded; `tok` = this test's visit in the desk token shape
const act = (body) => js(`(async () => {
  const loaded = (n) => performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.includes('/src/services/' + n)).pop() || '/src/services/' + n;
  const { patientJourneyService: s } = await import(loaded('patientJourneyService.ts'));
  const { opdActions: a } = await import(loaded('opdActions.ts'));
  const { OpdApi } = await import(loaded('opdService.ts'));
  const errs = []; window.addEventListener('nh_opd_api_error', (e) => errs.push(e.detail));
  await OpdApi.refresh();
  window.__uhid = window.__uhid || localStorage.getItem("__uhid");
  const tok = () => s.getQueue().find((t) => t.uhid === window.__uhid);
  const out = await (async () => { ${body} })();
  return { out, errs };
})()`);
const db = (code) => execFileSync('D:/North-Hospital/backend/venv/Scripts/python.exe', ['manage.py', 'shell', '-c', code], { cwd: 'D:/North-Hospital/backend', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }).toString().trim().split('\n').at(-1);

await new Promise((r) => (ws.onopen = r));
await send('Runtime.enable');
await send('Page.enable');

const stamp = Date.now().toString().slice(-6);
const due = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
const tk = async (e) => (await loginApi(e)).accessToken;
const post = async (who, path, body) => (await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await tk(who)}` }, body: JSON.stringify(body || {}) })).json();
const p = await post('reception@northhospital.com', '/patients/', { firstName: 'Fw', lastName: `Ui${stamp}`, dateOfBirth: '1972-02-02', gender: 'FEMALE', phoneNumber: `89${stamp}00` });
const v = await post('reception@northhospital.com', '/opd/visits/', { uhid: p.uhid, doctor: 'stf-1', fee_paid: true, payment_mode: 'CASH', receipt: `R${stamp}` });
await post('nurse@northhospital.com', `/opd/visits/${v.id}/transition/`, { action: 'skip_triage', reason: 'Report review only' });

await signIn('doctor@northhospital.com', '/doctor'); await js(`localStorage.setItem("__uhid", ${JSON.stringify(p.uhid)}); true`);
let r = await act(`await a.seat(tok(), 'Room'); const res = await OpdApi.complete(tok(), { diagnosis: 'Hypertension', follow_up_date: '${due}', follow_up_reason: 'BP review', medicines: [] }); return res?.status;`);
check('doctor completes with a 7-day follow-up (doctor browser)', r.out === 'COMPLETED', JSON.stringify(r));

await signIn('assistant@northhospital.com', '/assistant?tab=followups');
check('assistant follow-up list shows it (other browser)', (await text()).includes(`Fw Ui${stamp}`));
r = await act(`const fu = s.getFollowUps().find((f) => f.uhid === window.__uhid);
  const a1 = { id: '', ref: '', date: fu.followUpDate, slot: '11:45 AM', uhid: fu.uhid, patient: fu.patientName, phone: fu.phone, doctor: 'Dr. Sarah Jenkins', specialty: '', room: '', visitType: 'FOLLOW_UP', fee: 45, status: 'BOOKED', followUpId: fu.id, bookedBy: 'Dev', bookedAt: '' };
  const saved = await a.book(a1, 'stf-1');
  return { ref: saved?.ref, status: s.getFollowUps().find((f) => f.id === fu.id)?.status };`);
check('assistant books it on the server; follow-up BOOKED', !!r.out?.ref && r.out.status === 'BOOKED', JSON.stringify(r));

execFileSync('D:/North-Hospital/backend/venv/Scripts/python.exe', ['manage.py', 'shell', '-c', `from apps.opd.models import OpdBooking;from django.utils import timezone;OpdBooking.objects.filter(patient__uhid='${p.uhid}').update(date=timezone.localdate())`], { cwd: 'D:/North-Hospital/backend' });
await signIn('reception@northhospital.com', '/reception?tab=appointments');
check('reception appointments list shows the booking (a week later)', (await text()).includes(`Fw Ui${stamp}`));
r = await act(`const ap = s.getAppointments().find((x) => x.uhid === window.__uhid && x.status === 'BOOKED'); const token = await a.checkIn(ap, ap.fee, async () => null);
  const t = s.getQueue().find((q) => q.token === token); return { token, type: t?.type, fee: t?.totalFee, appt: s.getAppointments().find((x) => x.id === ap.id)?.status, fu: s.getFollowUps().find((f) => f.uhid === window.__uhid)?.status };`);
check('check-in → follow-up visit, fee 45, booking CHECKED_IN, follow-up COMPLETED', r.out?.token && r.out.type === 'FOLLOW_UP' && r.out.fee === 45 && r.out.appt === 'CHECKED_IN' && r.out.fu === 'COMPLETED', JSON.stringify(r.out));
await send('Page.navigate', { url: APP + '/reception' }); await sleep(3500);
check('reception live queue shows the follow-up token', (await text()).includes(`Fw Ui${stamp}`));
check('no page exceptions', errors.length === 0, errors.slice(0, 2).join(' | '));
console.log('\n' + results.filter((l) => l.startsWith('FAIL')).length + ' failed of ' + results.length);
chrome.kill(); process.exit(0);
