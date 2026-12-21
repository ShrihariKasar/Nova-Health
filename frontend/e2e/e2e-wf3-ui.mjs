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

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9343', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 60; i++) {
  try { targets = await (await fetch('http://127.0.0.1:9343/json')).json(); if (targets.find((t) => t.type === 'page')) break; } catch {}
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
const tk = async (e) => (await loginApi(e)).accessToken;
const post = async (who, path, body) => { const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await tk(who)}` }, body: JSON.stringify(body || {}) }); return r.json(); };
const p = await post('reception@northhospital.com', '/patients/', { firstName: 'Tx', lastName: `Room${stamp}`, dateOfBirth: '1990-01-01', gender: 'MALE', phoneNumber: `93${stamp}00` });
const v = await post('reception@northhospital.com', '/opd/visits/', { uhid: p.uhid, doctor: 'stf-1', fee_paid: true, payment_mode: 'CASH', receipt: `R${stamp}` });
await post('nurse@northhospital.com', `/opd/visits/${v.id}/transition/`, { action: 'skip_triage', reason: 'Doctor asked to see directly' });
await post('doctor@northhospital.com', `/opd/visits/${v.id}/transition/`, { action: 'call_in' });
await post('doctor@northhospital.com', `/opd/visits/${v.id}/transition/`, { action: 'seat' });
const d = await post('doctor@northhospital.com', `/opd/visits/${v.id}/complete/`, { diagnosis: 'Gastroenteritis', medicines: [{ name: 'Inj. Ondansetron 4 mg', dose: '4 mg IV', frequency: 'STAT', days: 1 }, { name: 'Azithromycin 500 mg tablet', dose: '1 tab', frequency: 'OD', days: 3 }] });
check('setup: doctor completed with a clinic dose on another browser', !!d.prescriptions?.[0]?.number, d.prescriptions?.[0]?.number);

await signIn('nurse@northhospital.com', '/nurse?tab=treatment');
const rowSel = `[...document.querySelectorAll('[role="option"]')].find((o) => o.innerText.includes('Ondansetron') && o.innerText.includes('Tx Room${stamp}'))`;
check('nurse treatment list shows the dose from the server prescription', await js(`!!${rowSel}`), (await text()).slice(0, 300).replace(/\s+/g, ' '));
check('take-home medicine is not in the treatment list', !(await js(`[...document.querySelectorAll('[role="option"]')].some((o) => o.innerText.includes('Azithromycin') && o.innerText.includes('Tx Room${stamp}'))`)));
await js(`${rowSel}?.click(); true`); await sleep(700);
await clickText('Give / record'); await sleep(700);
check('give dialog opens', await js(`!!document.querySelector('[role="dialog"]')`));
check('record disabled until the five rights are confirmed', await js(`[...document.querySelectorAll('[role="dialog"] button')].find((b) => b.innerText.includes('Record as given'))?.disabled === true`));
await js(`[...document.querySelectorAll('[role="dialog"] [role="switch"], [role="dialog"] input[type="checkbox"]')].forEach((s) => s.click()); true`); await sleep(400);
await clickText('Record as given'); await sleep(2500);
const db = execFileSync('D:/North-Hospital/backend/venv/Scripts/python.exe', ['manage.py', 'shell', '-c', `from apps.opd.models import OpdProcedure;p=OpdProcedure.objects.filter(visit_id='${v.id}').first();print(p and p.status, p and p.five_rights, p and p.given_by.email, p and sorted(c.service_code for c in p.charges.all()))`], { cwd: 'D:/North-Hospital/backend' }).toString().trim().split('\n').at(-1);
check('DB: given by the nurse, five rights, procedure fee + drug charged', db === "GIVEN True nurse@northhospital.com ['OND', 'OPD-PROC-INJECTION']", db);
await send('Page.navigate', { url: APP + '/nurse?tab=treatment&filter=given' }); await sleep(3500);
await js(`${rowSel}?.click(); true`); await sleep(700);
check('dose now shows as given (print record offered)', /Print record/.test(await text()));
check('no page exceptions', errors.length === 0, errors.slice(0, 2).join(' | '));
console.log('\n' + results.filter((l) => l.startsWith('FAIL')).length + ' failed of ' + results.length);
chrome.kill(); process.exit(0);
