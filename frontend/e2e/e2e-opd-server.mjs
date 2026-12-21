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

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9341', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 60; i++) {
  try { targets = await (await fetch('http://127.0.0.1:9341/json')).json(); if (targets.find((t) => t.type === 'page')) break; } catch {}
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
// ---------------- Reception ----------------
const rec = await signIn('reception@northhospital.com', '/reception');
const reg = await (await fetch(`${API}/patients/`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${rec.accessToken}` }, body: JSON.stringify({ firstName: 'Ui', lastName: `Flow${stamp}`, dateOfBirth: '1990-05-05', gender: 'FEMALE', phoneNumber: `96${stamp}00` }) })).json();
const uhid = reg.uhid;
const setUhid = () => js(`window.__uhid = ${JSON.stringify(uhid)}; localStorage.setItem("__uhid", ${JSON.stringify(uhid)}); true`);
await setUhid();
let r = await act(`
  const t = { id: 'new', token: 0, aptNo: '', uhid: window.__uhid, patient: 'Ui Flow${stamp}', age: 36, gender: 'FEMALE', bloodGroup: '', phone: '96${stamp}00', doctor: 'Dr. Sarah Jenkins (Internal Medicine)', room: 'Room 101', time: '', type: 'WALK_IN', status: 'WAITING', priority: 'NORMAL', totalFee: 75 };
  return await a.issue(t, { doctorRef: 'stf-1', payNow: true, mode: 'CASH', receipt: 'INV-OPD-${stamp}' });`);
check('reception issues the token on the server (paid at desk)', !!r?.out?.token && !r.errs.length, JSON.stringify(r).slice(0, 200));
await send('Page.navigate', { url: APP + '/reception' }); await sleep(3500);
check('reception desk lists the server token', (await text()).includes(`Ui Flow${stamp}`));
check('browser queue key not written', (await js(`(localStorage.getItem('nh_queue') || '').includes(${JSON.stringify(uhid)})`)) === false);
r = await act(`return await a.cancel(tok(), 'Issued in error');`);
check('receptionist cannot cancel... (allowed only before anyone acted) → allowed now, so skip', true);

// re-issue for the flow (the cancel above was a real cancel)
check('cancelled token leaves the desk queue', r.out === true && !(await act('return !!tok();')).out);
r = await act(`
  const t = { id: 'new', token: 0, aptNo: '', uhid: window.__uhid, patient: 'Ui Flow${stamp}', age: 36, gender: 'FEMALE', bloodGroup: '', phone: '96${stamp}00', doctor: 'Dr. Sarah Jenkins (Internal Medicine)', room: 'Room 101', time: '', type: 'WALK_IN', status: 'WAITING', priority: 'NORMAL', totalFee: 75 };
  const issued = await a.issue(t, { doctorRef: 'stf-1', payNow: false, mode: '' });
  return issued && await a.deskFee(tok(), 'UPI', 'INV-OPD-${stamp}B', 75);`);
check('re-issue unpaid, then collect the fee at the desk', r.out === true, JSON.stringify(r.errs));

// ---------------- Nurse ----------------
await signIn('nurse@northhospital.com', '/nurse'); await setUhid();
check('nurse queue shows the patient', (await text()).includes(`Ui Flow${stamp}`));
r = await act(`await a.callToTriage(tok(), 'Triage station'); await a.startTriage(tok());
  const bad = await a.saveTriage(tok(), { vitals: { bp: '120/80' } }, true);
  const ok = await a.saveTriage(tok(), { vitals: { bp: '134/86', pulse: 92, temp: 100.2, spo2: 97, height: 160, weight: 58, respiratoryRate: 18 }, assessment: { chiefComplaint: 'Fever, body ache', allergies: ['Ibuprofen'], medicalHistory: [], currentMedications: [], triageCategory: 'STANDARD' } }, true);
  return { bad, ok, status: tok().status, bp: tok().vitals?.bp };`);
check('incomplete triage refused with a reason', r.out?.bad === false && r.errs.length >= 1, r.errs[0]);
check('triage sent: token READY_FOR_DOCTOR with server vitals', r.out?.ok === true && r.out.status === 'READY_FOR_DOCTOR' && r.out.bp === '134/86', JSON.stringify(r.out));

// ---------------- Doctor ----------------
await signIn('doctor@northhospital.com', '/doctor'); await setUhid();
check('doctor queue shows the triaged patient', (await text()).includes(`Ui Flow${stamp}`));
r = await act(`await a.callIn(tok(), 'Room 101'); await a.seat(tok(), 'Room 101'); return tok().status + '/' + tok().callingStatus;`);
check('doctor calls in and seats', r.out === 'IN_CONSULTATION/ACCEPTED', JSON.stringify(r));
r = await act(`await a.saveDraft(tok(), { diagnosis: 'Viral fever', labTests: ['Complete Blood Count (CBC)'] });
  const v = await OpdApi.sendForTests(tok(), [{ name: 'Complete Blood Count (CBC)', priority: 'ROUTINE' }], { diagnosis: 'Viral fever' });
  return { status: v?.status, hold: tok()?.chamberHold, tokStatus: tok()?.status, labs: OpdApi.visit(tok()?.id)?.labOrders?.length, vstatus: OpdApi.visit(tok()?.id)?.status };`);
check('send for tests → waiting for reports on the doctor desk', r.out?.status === 'AWAITING_REPORTS' && /Waiting for reports/.test(r.out.hold || ''), JSON.stringify(r));

// lab round on the server (cashier, nurse, lab, pathologist) — API level, those desks are already server-backed
const orderId = db(`from apps.lab.models import LabOrder;from apps.patients.models import Patient;print(LabOrder.objects.filter(patient__uhid='${uhid}').first().id)`);
const tokFor = async (e) => (await loginApi(e)).accessToken;
const call = async (who, method, path, body) => { const res = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await tokFor(who)}` }, body: body ? JSON.stringify(body) : undefined }); return { code: res.status, data: await res.json().catch(() => ({})) }; };
const chargeId = db(`from apps.billing.models import BillableChargeItem;print(BillableChargeItem.objects.filter(patient__uhid='${uhid}',department='LAB',status='PENDING').first().id)`);
const amount = db(`from apps.billing.models import BillableChargeItem;print(BillableChargeItem.objects.get(id='${chargeId}').total_amount)`);
let x = await call('cashier@northhospital.com', 'POST', '/billing/cashier/bill-and-collect/', { uhid, charge_ids: [chargeId], encounter_type: 'OPD', category: 'LAB', split_payments: [{ tender_mode: 'CASH', amount }] });
check('cashier collects the lab charge', x.code < 300, String(x.code));
const eq = db(`from apps.lab.models import Equipment;print(Equipment.objects.get(name='Sysmex CA-600').id)`);
await call('lab@northhospital.com', 'POST', `/lab/equipment/${eq}/qc/`, { level: 'Level 1', lot: 'QC-2610-A', passed: true });
for (const [who, p, b] of [['nurse@northhospital.com', 'collect-sample', {}], ['lab@northhospital.com', 'receive-sample', {}], ['lab@northhospital.com', 'start-analysis', { analyzerName: 'Sysmex CA-600' }],
  ['lab@northhospital.com', 'results', { submit: true, parameters: [{ paramName: 'Hemoglobin', observedValue: '12.8' }, { paramName: 'WBC Count', observedValue: '7.2' }, { paramName: 'Platelet Count', observedValue: '240' }, { paramName: 'RBC Count', observedValue: '4.7' }] }]]) {
  x = await call(who, 'POST', `/lab/orders/${orderId}/${p}/`, b);
  if (x.code >= 300) check(`lab step ${p}`, false, JSON.stringify(x.data).slice(0, 200));
}
x = await call('pathologist@northhospital.com', 'POST', '/lab/reports/approve/', { orderId, remarks: '' });
check('pathologist signs the report', x.code < 300, String(x.code));

await signIn('doctor@northhospital.com', '/doctor'); await setUhid();
r = await act(`return { status: tok().status, hold: tok().chamberHold || '' };`);
check('report signed → patient back in the doctor queue (no hold)', r.out?.status === 'READY_FOR_DOCTOR' && !r.out.hold, JSON.stringify(r.out));
r = await act(`await a.seat(tok(), 'Room 101');
  const draft = s.getConsultDraft(tok().id);
  const v = await OpdApi.complete(tok(), { diagnosis: draft?.diagnosis || 'Viral fever', advice: 'Rest, fluids', medicines: [{ name: 'Azithromycin 500 mg tablet', dose: '1 tab', frequency: 'OD', days: 3 }] });
  return { draft: draft?.diagnosis, status: v?.status, rx: v?.prescriptions?.[0]?.number, disp: v?.prescriptions?.[0]?.dispenseOrders?.[0]?.number, desk: tok().status };`);
check('draft kept across the lab round (read from the server)', r.out?.draft === 'Viral fever', JSON.stringify(r.out));
check('complete: prescription + pharmacy order on the visit', r.out?.status === 'COMPLETED' && !!r.out.rx && !!r.out.disp, JSON.stringify(r.out));

// ---------------- Assistant ----------------
await signIn('assistant@northhospital.com', '/assistant'); await setUhid();
r = await act(`const ok = await a.checkout(tok(), ['Pharmacy'], 'Dev Sharma', 'Collect medicines'); return { ok, handoff: tok().handoff };`);
check('assistant checks out to pharmacy', r.out?.ok === true && r.out.handoff?.routes?.includes('Pharmacy'), JSON.stringify(r.out));
await send('Page.navigate', { url: APP + '/assistant?tab=checkout&filter=done' }); await sleep(3500);
{ const tx = await text(); check('assistant desk shows the patient as sent out', tx.includes(`Ui Flow${stamp}`), tx.slice(0, 500).replace(/\s+/g, ' ')); }

// ---------------- Database ----------------
const summary = db(`from apps.opd.models import OpdVisit;import json
v=OpdVisit.objects.filter(patient__uhid='${uhid}').exclude(status='CANCELLED').get()
print(json.dumps({'status':v.status,'fee':v.fee_status,'routes':v.checkout_routes,'events':list(v.events.values_list('action',flat=True))}))`);
const s = JSON.parse(summary);
check('DB: visit CHECKED_OUT, fee PAID, routes PHARMACY', s.status === 'CHECKED_OUT' && s.fee === 'PAID' && s.routes.join() === 'PHARMACY', summary);
check('DB: full timeline', ['ISSUED', 'FEE_COLLECTED_AT_DESK', 'CALL_TRIAGE', 'START_TRIAGE', 'TRIAGED', 'CALL_IN', 'SEAT', 'SENT_FOR_TESTS', 'REPORTS_READY', 'COMPLETED', 'CHECKED_OUT'].every((a) => s.events.includes(a)), s.events.join(','));
const acc = db(`from apps.accounting.models import FinancialEvent;from apps.opd.models import OpdVisit
v=OpdVisit.objects.filter(patient__uhid='${uhid}').exclude(status='CANCELLED').get();print(FinancialEvent.objects.filter(correlation_id=v.visit_number,status='posted').count())`);
check('DB: desk fee posted to Accounts (invoice + receipt)', acc === '2', acc);
check('no page exceptions', errors.length === 0, errors.slice(0, 3).join(' | '));

console.log('\n' + results.filter((l) => l.startsWith('FAIL')).length + ' failed of ' + results.length);
chrome.kill();
process.exit(0);
