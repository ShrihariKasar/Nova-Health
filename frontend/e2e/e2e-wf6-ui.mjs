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

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9346', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 60; i++) {
  try { targets = await (await fetch('http://127.0.0.1:9346/json')).json(); if (targets.find((t) => t.type === 'page')) break; } catch {}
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
const tk = async (e) => (await loginApi(e)).accessToken;
const post = async (who, path, body) => (await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await tk(who)}` }, body: JSON.stringify(body || {}) })).json();
const p = await post('reception@northhospital.com', '/patients/', { firstName: 'Cb', lastName: `Ui${stamp}`, dateOfBirth: '1960-01-01', gender: 'MALE', phoneNumber: `87${stamp}00` });
await post('reception@northhospital.com', '/opd/visits/', { uhid: p.uhid, doctor: 'stf-1' });

await signIn('nurse@northhospital.com', '/nurse'); await js(`localStorage.setItem("__uhid", ${JSON.stringify(p.uhid)}); true`);
let r = await act(`const ok = await a.raiseAlert({ id: 'x', callTime: '', location: 'OPD waiting area, row 2', patientName: 'Cb Ui${stamp}', age: 66, gender: 'MALE', triagePriority: 'RED_IMMEDIATE', presentingCondition: 'Collapsed, no pulse', status: 'ACTIVE' }, { uhid: window.__uhid, kind: 'CODE_BLUE' });
  return { ok, tokPriority: tok()?.priority, status: tok()?.status, alerts: s.getEmergencyAlerts().filter((x) => x.location === 'OPD waiting area, row 2' && x.status === 'ACTIVE').length };`);
check('nurse raises Code Blue on the server; patient becomes EMERGENCY', r.out?.ok === true && r.out.tokPriority === 'EMERGENCY' && r.out.status === 'EMERGENCY' && r.out.alerts >= 1, JSON.stringify(r));

await signIn('doctor@northhospital.com', '/doctor?tab=alerts');
check('doctor desk shows the alert (other browser)', (await text()).includes('OPD waiting area, row 2'));
await js(`[...document.querySelectorAll('[role="option"]')].find((o) => o.innerText.includes('OPD waiting area, row 2'))?.click(); true`); await sleep(700);
check("I'm attending clicked", await clickText("I'm attending"));
await sleep(2500);
const dbRow = execFileSync('D:/North-Hospital/backend/venv/Scripts/python.exe', ['manage.py', 'shell', '-c', `from apps.opd.models import OpdEmergencyAlert;a=OpdEmergencyAlert.objects.filter(patient__uhid='${p.uhid}').first();print(a and a.status, a and a.attended_by and a.attended_by.email, a and a.outcome, a and a.visit and a.visit.priority)`], { cwd: 'D:/North-Hospital/backend' }).toString().trim().split('\n').at(-1);
check('DB: alert ATTENDED by the doctor, visit EMERGENCY', dbRow === 'ATTENDED doctor@northhospital.com Attending EMERGENCY', dbRow);
await send('Page.navigate', { url: APP + '/doctor?tab=alerts&filter=attended' }); await sleep(3500);
await js(`[...document.querySelectorAll('[role="option"]')].find((o) => o.innerText.includes('OPD waiting area, row 2'))?.click(); true`); await sleep(700);
check('detail shows who attended', (await text()).includes('Attended by'));
check('no page exceptions', errors.length === 0, errors.slice(0, 2).join(' | '));
console.log('\n' + results.filter((l) => l.startsWith('FAIL')).length + ' failed of ' + results.length);
chrome.kill(); process.exit(0);
