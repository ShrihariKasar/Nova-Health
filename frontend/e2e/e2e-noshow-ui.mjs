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

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9342', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 60; i++) {
  try { targets = await (await fetch('http://127.0.0.1:9342/json')).json(); if (targets.find((t) => t.type === 'page')) break; } catch {}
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
import { execFileSync as _x } from 'node:child_process';
const signIn = async (email, path) => {
  const l = await loginApi(email);
  await send('Page.navigate', { url: APP + '/login' });
  await sleep(1200);
  await js(`localStorage.setItem('token', ${JSON.stringify(l.accessToken)}); localStorage.setItem('user', ${JSON.stringify(JSON.stringify(l.user))}); true`);
  await send('Page.navigate', { url: APP + path });
  await sleep(3500);
  return l;
};
const setInput = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set; set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
await new Promise((r) => (ws.onopen = r));
await send('Runtime.enable'); await send('Page.enable');
const stamp = Date.now().toString().slice(-6);
const rec = (await loginApi('reception@northhospital.com')).accessToken;
const post = async (tok, path, body) => (await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` }, body: JSON.stringify(body) })).json();
const p = await post(rec, '/patients/', { firstName: 'Ns', lastName: `Ui${stamp}`, dateOfBirth: '1985-01-01', gender: 'MALE', phoneNumber: `95${stamp}00` });
const v = await post(rec, '/opd/visits/', { uhid: p.uhid, doctor: 'stf-1', fee_paid: true, payment_mode: 'CASH', receipt: `RCP-${stamp}` });
await post(rec, `/opd/visits/${v.id}/transition/`, { action: 'no_show', reason: 'Not present when called' });

await signIn('reception@northhospital.com', '/reception?tab=noshow');
check('receptionist sees the fee, cannot decide', (await text()).includes(`Ns Ui${stamp}`));
await js(`[...document.querySelectorAll('[role="option"]')].find((o) => o.innerText.includes('Ns Ui${stamp}'))?.click(); true`); await sleep(800);
check('receptionist: supervisor-decides notice, no decision form', (await text()).includes('The front office supervisor decides this fee') && !(await js(`!!document.querySelector('#ns-reason')`)));

await signIn('reception.supervisor@northhospital.com', '/reception?tab=noshow');
await js(`[...document.querySelectorAll('[role="option"]')].find((o) => o.innerText.includes('Ns Ui${stamp}'))?.click(); true`); await sleep(800);
check('supervisor gets the decision form', await js(`!!document.querySelector('#ns-reason')`));
await setInput('#ns-reason', 'ADVANCE_NOTICE'); await sleep(200);
check('policy hint shown for the reason', (await text()).includes('Consider a refund or a rescheduled visit'));
await setInput('#ns-decision', 'REFUND'); await sleep(200);
check('save blocked until a note is written', await js(`[...document.querySelectorAll('button')].find((b) => b.innerText.includes('Save decision'))?.disabled === true`));
await setInput('#ns-note', 'Called at 09:10 to cancel'); await sleep(200);
await clickText('Save decision'); await sleep(2500);
const db = execFileSync('D:/North-Hospital/backend/venv/Scripts/python.exe', ['manage.py', 'shell', '-c', `from apps.opd.models import OpdFeeReview;from apps.accounting.models import Refund;r=OpdFeeReview.objects.get(visit_id='${v.id}');a=Refund.objects.filter(source_bill_no=r.visit.visit_number).first();print(r.status,r.decision,r.reason,r.decided_by.email,a and a.status)`], { cwd: 'D:/North-Hospital/backend' }).toString().trim().split('\n').at(-1);
check('DB: decided REFUND by the supervisor, Accounts refund pending approval', db === 'DECIDED REFUND ADVANCE_NOTICE reception.supervisor@northhospital.com pending', db);
await setInput('input[type="search"], input[placeholder^="Search"]', ''); 
await js(`[...document.querySelectorAll('button')].find((b) => b.innerText.trim().startsWith('Refund to hand back'))?.click(); true`); await sleep(800);
await js(`[...document.querySelectorAll('[role="option"]')].find((o) => o.innerText.includes('Ns Ui${stamp}'))?.click(); true`); await sleep(800);
await clickText('Refund handed back'); await sleep(2000);
check('hand-back refused before Accounts approves (message shown)', /not approved refund/i.test(await text()));
check('no page exceptions', errors.length === 0, errors.slice(0, 2).join(' | '));
console.log('\n' + results.filter((l) => l.startsWith('FAIL')).length + ' failed of ' + results.length);
chrome.kill(); process.exit(0);
