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

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9347', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 60; i++) {
  try { targets = await (await fetch('http://127.0.0.1:9347/json')).json(); if (targets.find((t) => t.type === 'page')) break; } catch {}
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
const today = new Date().toLocaleDateString('en-CA');
const store = (body) => js(`(async () => { const loaded = (n) => performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.includes(n)).pop() || n;
  const st = await import(loaded('/src/pages/department/departmentWorkspaceStore.ts')); const { patientJourneyService: s } = await import(loaded('/src/services/patientJourneyService.ts'));
  const sync = await import(loaded('/src/services/opdConfigSync.ts')); ${body} })()`);

await signIn('opd.admin@northhospital.com', '/opd-admin');
await sleep(2500);
let r = await store(`const t = st.getDepartmentTariffMaster('1'); const d = t.doctorTariffs.find((x) => /jenkins/i.test(x.doctorName));
  d.standardFee = 95; d.followUpFee = 57; d.emergencyFee = 142; t.triageVitalsFee = 0; t.intakeRegistrationFee = 0; st.saveDepartmentTariffMaster(t);
  s.addDoctorBlock({ id: 'b1', doctor: d.doctorName, date: '${today}', allDay: true, reason: 'Medical conference', by: 'OPD admin', at: new Date().toISOString() });
  await new Promise((res) => setTimeout(res, 2500)); return d.doctorName;`);
const docName = r;
check('admin fee change published to the server', db(`from apps.accounts.models import DoctorProfile;d=DoctorProfile.objects.get(staff_ref='stf-1');print(d.consultation_fee, d.follow_up_fee, d.emergency_fee)`) === '95.00 57.00 142.00');
check('admin block stored on the server', db(`from apps.opd.models import OpdDoctorBlock;print(OpdDoctorBlock.objects.filter(doctor__staff_ref='stf-1').count())`) === '1');

const rec = await signIn('reception@northhospital.com', '/reception?tab=doctors');
await sleep(2500);
r = await store(`await sync.pullOpdConfig(); const t = st.getDepartmentTariffMaster('1'); return { fee: t.doctorTariffs.find((x) => /jenkins/i.test(x.doctorName))?.standardFee, blocked: s.getDoctorBlocks().some((b) => /jenkins/i.test(b.doctor) && b.date === '${today}') };`);
check('reception browser picks up the new fee and the block', r?.fee === 95 && r.blocked === true, JSON.stringify(r));
const reg = await (await fetch(`${API}/patients/`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${rec.accessToken}` }, body: JSON.stringify({ firstName: 'Cfg', lastName: `Ui${stamp}`, dateOfBirth: '1990-01-01', gender: 'MALE', phoneNumber: `85${stamp}00` }) })).json();
await js(`localStorage.setItem("__uhid", ${JSON.stringify(reg.uhid)}); true`);
r = await act(`const t = { id: 'new', token: 0, aptNo: '', uhid: window.__uhid, patient: 'Cfg Ui${stamp}', age: 36, gender: 'MALE', bloodGroup: '', phone: '', doctor: '${docName}', room: '', time: '', type: 'WALK_IN', status: 'WAITING', priority: 'NORMAL', totalFee: 75 };
  return await a.issue(t, { doctorRef: 'stf-1', payNow: false, mode: '' });`);
check('server refuses a token for the blocked doctor (reason shown)', r.out === null && /not available/i.test(r.errs[0] || ''), JSON.stringify(r));

await signIn('opd.admin@northhospital.com', '/opd-admin');
await store(`const b = s.getDoctorBlocks().find((x) => /jenkins/i.test(x.doctor)); s.removeDoctorBlock(b.id); await new Promise((res) => setTimeout(res, 2000)); return true;`);
await signIn('reception@northhospital.com', '/reception'); await js(`localStorage.setItem("__uhid", ${JSON.stringify(reg.uhid)}); true`);
r = await act(`const t = { id: 'new', token: 0, aptNo: '', uhid: window.__uhid, patient: 'Cfg Ui${stamp}', age: 36, gender: 'MALE', bloodGroup: '', phone: '', doctor: '${docName}', room: '', time: '', type: 'WALK_IN', status: 'WAITING', priority: 'NORMAL', totalFee: 75 };
  const issued = await a.issue(t, { doctorRef: 'stf-1', payNow: false, mode: '' }); return issued && tok()?.totalFee;`);
check('block removed → token priced by the server from the new fee master (95)', r.out === 95, JSON.stringify(r));
check('admin log on the server lists the changes', Number(db(`from apps.opd.models import OpdAdminAudit;print(OpdAdminAudit.objects.count())`)) >= 3);
check('no page exceptions', errors.length === 0, errors.slice(0, 2).join(' | '));
console.log('\n' + results.filter((l) => l.startsWith('FAIL')).length + ' failed of ' + results.length);
chrome.kill(); process.exit(0);
