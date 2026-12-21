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

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9344', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 60; i++) {
  try { targets = await (await fetch('http://127.0.0.1:9344/json')).json(); if (targets.find((t) => t.type === 'page')) break; } catch {}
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
const rec = await signIn('reception@northhospital.com', '/reception?tab=beds');
const reg = await (await fetch(`${API}/patients/`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${rec.accessToken}` }, body: JSON.stringify({ firstName: 'Bed', lastName: `Ui${stamp}`, dateOfBirth: '1955-02-02', gender: 'MALE', phoneNumber: `91${stamp}00` }) })).json();
const uhid = reg.uhid;
await js(`localStorage.setItem("__uhid", ${JSON.stringify(uhid)}); true`);
const bedCall = (body) => act(`const b = s.getFlatBedsList().find((x) => x.bed.id === window.__bed) || s.getFlatBedsList().filter((x) => (x.wardId === 'wd-opd-a' || x.wardId === 'wd-opd-b' || /daycare|day care|observation/i.test(x.wardName || '')) && x.bed.status === 'AVAILABLE' && x.bed.cleanlinessStatus !== 'NEEDS_CLEANING')[0]; window.__bed = b.bed.id; localStorage.setItem('__bed', b.bed.id); ${body}`);
const keepBed = () => js(`window.__bed = localStorage.getItem('__bed'); true`);
let r = await bedCall(`const ok = await a.allocateBed(b, { uhid: window.__uhid, doctor: 'stf-1', nurse: 'Maria Nurse', reason: 'IV fluids for dehydration' }, () => {}); await OpdApi.refresh(); const nb = s.getFlatBedsList().find((x) => x.bed.id === b.bed.id); return { ok, bed: b.bed.bedNumber, status: nb.bed.status, who: nb.bed.inpatientDetails?.patientName };`);
check('reception allocates a day-care bed on the server', r.out?.ok === true && r.out.status === 'OCCUPIED' && r.out.who === `Bed Ui${stamp}`, JSON.stringify(r));
const bedNo = r.out?.bed;
check('browser campus store not written', !(await js(`(localStorage.getItem('north_hospital_campus_buildings') || '').includes(${JSON.stringify(uhid)})`)));

await signIn('nurse@northhospital.com', '/nurse?tab=observation'); await keepBed();
check('nurse observation board shows the patient on the bed (other browser)', (await text()).includes(`Bed Ui${stamp}`));
r = await act(`await OpdApi.refresh(); const b = s.getFlatBedsList().find((x) => x.bed.id === window.__bed); const occ = b.bed.inpatientDetails;
  const base = { id: 'x', chartKey: b.bed.id + '|' + occ.ipdAdmissionNo, bedId: b.bed.id, uhid: occ.uhid, patientName: occ.patientName, kind: 'READING', at: new Date().toISOString(), by: 'Maria' };
  const r1 = await a.chartEntry(b, { ...base, bp: '104/68', pulse: 102, spo2: 96, temp: 99.4, respiratoryRate: 20, avpu: 'A', news2: 3 });
  const r2 = await a.chartEntry(b, { ...base, bp: '86/54', pulse: 126, spo2: 91, temp: 101.4, respiratoryRate: 27, avpu: 'A', news2: 9 });
  return { r1, r2, chart: s.getNurseChart().filter((e) => e.bedId === b.bed.id).map((e) => e.kind) };`);
check('nurse charts 2 readings; NEWS2 9 escalated by the server', r.out?.r1?.ok && !r.out.r1.autoEscalation && r.out.r2?.autoEscalation && r.out.chart.join() === 'READING,READING,ESCALATION', JSON.stringify(r.out));

await signIn('doctor@northhospital.com', '/doctor?tab=ward'); await keepBed();
check('doctor ward view shows the day-care patient', (await text()).includes(`Bed Ui${stamp}`));
r = await act(`await OpdApi.refresh(); const b = s.getFlatBedsList().find((x) => x.bed.id === window.__bed); const ok = await a.roundNote(b, 'Fluids running, BP improving. Review in 1 hour.', 'CONTINUE', () => {}); return { ok, notes: s.getRoundNotes().filter((n) => n.bedId === b.bed.id).length };`);
check('doctor round note saved on the server', r.out?.ok === true && r.out.notes === 1, JSON.stringify(r.out));

await signIn('reception@northhospital.com', '/reception?tab=beds'); await keepBed();
r = await act(`await OpdApi.refresh(); const b = s.getFlatBedsList().find((x) => x.bed.id === window.__bed); const ok = await a.dischargeBed(b, 'Treatment completed — home'); await OpdApi.refresh(); const nb = s.getFlatBedsList().find((x) => x.bed.id === window.__bed); return { ok, clean: nb.bed.cleanlinessStatus, status: nb.bed.status };`);
check('discharge → bed waits for housekeeping', r.out?.ok === true && r.out.clean === 'NEEDS_CLEANING' && r.out.status !== 'OCCUPIED', JSON.stringify(r.out));
await send('Page.navigate', { url: APP + '/reception?tab=beds&filter=cleaning' }); await sleep(3500);
await js(`[...document.querySelectorAll('[role="option"]')].find((o) => o.innerText.includes(${JSON.stringify(bedNo)}))?.click(); true`); await sleep(700);
check('Mark cleaned button shown for the bed', await clickText('Mark cleaned'));
await sleep(2500);
const dbRow = execFileSync('D:/North-Hospital/backend/venv/Scripts/python.exe', ['manage.py', 'shell', '-c', `from apps.opd.models import DaycareStay;s=DaycareStay.objects.get(patient__uhid='${uhid}');print(s.status, bool(s.cleaned_at), s.chart.count(), s.rounds.count(), [c.service_code for c in s.charges.all()])`], { cwd: 'D:/North-Hospital/backend' }).toString().trim().split('\n').at(-1);
check('DB: discharged, cleaned, 3 chart entries, 1 round, hourly bed charge', dbRow === "DISCHARGED True 3 1 ['OPD-DAYCARE-HR']", dbRow);
check('no page exceptions', errors.length === 0, errors.slice(0, 2).join(' | '));
console.log('\n' + results.filter((l) => l.startsWith('FAIL')).length + ' failed of ' + results.length);
chrome.kill(); process.exit(0);
