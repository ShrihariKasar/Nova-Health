// L1 role smoke (plan §15.3 step 1): every login opens its workspace and every side-navigation section.
// Fails a section on a page exception, a console error, an error screen, or "undefined / NaN / Invalid Date /
// [object Object]" on screen, or any of its own API calls refused (401/403/5xx). Read-only: it only navigates and clicks navigation items.
//   node e2e/e2e-l1-smoke.mjs <chrome-profile-dir> [role-filter]
import { spawn } from 'node:child_process';

const [profile, only] = process.argv.slice(2);
const APP = 'http://localhost:5173';
const API = 'http://localhost:8000/api/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Start paths are where the real login sends each role (LoginPage role routes), not just the department root.
const LOGINS = [
  ['RECEPTIONIST', 'reception@northhospital.com', ['/reception']],
  ['RECEPTION_SUPERVISOR', 'reception.supervisor@northhospital.com', ['/reception']],
  ['NURSE', 'nurse@northhospital.com', ['/nurse']],
  ['DOCTOR', 'doctor@northhospital.com', ['/doctor']],
  ['DOCTOR_ASSISTANT', 'assistant@northhospital.com', ['/assistant']],
  ['OPD_ADMIN (DEPARTMENT_ADMIN)', 'opd.admin@northhospital.com', ['/']],
  ['LAB_TECH', 'lab@northhospital.com', ['/lab/technician']],
  ['PATHOLOGIST', 'pathologist@northhospital.com', ['/lab/pathologist']],
  ['LAB_ADMIN (DEPARTMENT_ADMIN)', 'lab.admin@northhospital.com', ['/']],
  ['PHARMACY_ADMIN (DEPARTMENT_ADMIN)', 'dr.pooja.shah@northhospital.com', ['/', '/pharmacy/admin']],  // F16 / L1.4
  ['PHARMACIST', 'pharmacy@northhospital.com', ['/pharmacy/opd', '/pharmacy/ipd', '/pharmacy/controlled']],
  ['INVENTORY_MANAGER', 'rajesh.kumar@northhospital.com', ['/pharmacy/inventory']],
  ['CASHIER', 'billing@northhospital.com', ['/billing']],
  ['BILLING_SUPERVISOR', 'billing.supervisor@northhospital.com', ['/billing/supervisor']],
  ['BILLING_ADMIN', 'billing.admin@northhospital.com', ['/billing/admin']],
  ['ACCOUNTS_EXECUTIVE', 'priya.nair@northhospital.com', ['/accounts']],
  ['ACCOUNTS_SUPERVISOR', 'rahul.menon@northhospital.com', ['/accounts']],
  ['ACCOUNTS_MANAGER', 'kavita.shah@northhospital.com', ['/accounts']],
  ['FINANCE_CONTROLLER', 'anil.verma@northhospital.com', ['/accounts']],
  ['CFO', 'meera.rao@northhospital.com', ['/accounts']],
  ['AUDITOR', 'rohan.deshmukh@northhospital.com', ['/accounts']],
  ['INTERNAL_AUDITOR', 'auditor@northhospital.com', ['/accounts']],
  ['FINANCE_MANAGER', 'accounts.admin@northhospital.com', ['/', '/accounts']],
  ['HOSPITAL_ADMIN', 'admin@northhospital.com', ['/', '/pharmacy/admin']],
].filter(([r]) => !only || r.includes(only.toUpperCase()));

const BAD = /\bundefined\b|\bNaN\b|Invalid Date|\[object Object\]|Something went wrong/;

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9360', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 60; i++) {
  try { targets = await (await fetch('http://127.0.0.1:9360/json')).json(); if (targets.find((t) => t.type === 'page')) break; } catch {}
  await sleep(250);
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
let errors = [];
let refused = [];  // L1.2: API calls on a role's own desk that come back 401/403/5xx
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Network.responseReceived') {
    const { url, status } = m.params.response;
    if (url.includes('/api/') && (status === 401 || status === 403 || status >= 500)) refused.push(`${status} ${(url.split('/api/v1')[1] || url).split('?')[0]}`);
  }
  if (m.method === 'Runtime.exceptionThrown') errors.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).split('\n')[0].slice(0, 160));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    const msg = m.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
    if (!/Download the React DevTools|favicon|401 \(Unauthorized\)/.test(msg)) errors.push('CONSOLE ' + msg.split('\n')[0].slice(0, 160));
  }
};
const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
await new Promise((r) => (ws.onopen = r));
await send('Runtime.enable');
await send('Page.enable');
await send('Network.enable');

const login = async (email) => (await (await fetch(`${API}/auth/login/`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ emailOrUsername: email, password: 'Password123!' }) })).json());

// Auditors only see their workspace while a Finance Controller has granted them access to an engagement
// (without a grant /auditor/me is refused by design), so grant one day first, as the real process does.
{
  const fc = await login('anil.verma@northhospital.com');
  const h = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + fc.accessToken };
  const engs = await (await fetch(API + '/accounts/audit/engagements/', { headers: h })).json();
  const list = Array.isArray(engs) ? engs : engs.engagements || [];
  const eng = list.find((e) => !['closed', 'completed'].includes(e.status)) || list[0];
  for (const u of ['auditor_ext', 'internal_auditor'])
    await fetch(API + '/accounts/audit/engagements/' + eng.engagement_no + '/grants/', { method: 'POST', headers: h, body: JSON.stringify({ auditor_username: u, days: 1 }) });
}

const report = [];
for (const [role, email, starts] of LOGINS) {
  const l = await login(email);
  if (!l.accessToken) { report.push({ role, section: '(login)', ok: false, issue: 'login failed' }); continue; }
  await send('Page.navigate', { url: APP + '/login' });
  await sleep(1000);
  await js(`localStorage.clear(); localStorage.setItem('token', ${JSON.stringify(l.accessToken)}); localStorage.setItem('user', ${JSON.stringify(JSON.stringify(l.user))}); true`);
  for (const start of starts) {
    errors = []; refused = [];
    await send('Page.navigate', { url: APP + start });
    await sleep(3500);
    const where = await js('location.pathname');
    const labels = (await js(`[...document.querySelectorAll('aside nav button, aside nav a')].map((b) => b.innerText.trim().split('\\n')[0]).filter(Boolean)`)) || [];
    const sections = labels.length ? labels : ['(no side navigation)'];
    for (let i = 0; i < sections.length; i++) {
      if (labels.length) {
        errors = []; if (i > 0) refused = [];
        await js(`(() => { const el = [...document.querySelectorAll('aside nav button, aside nav a')][${i}]; if (el) el.click(); return true; })()`);
        await sleep(1400);
      }
      const text = (await js('document.body.innerText')) || '';
      const bad = text.match(BAD);
      const blank = text.trim().length < 40;
      const issues = [...new Set(errors)].slice(0, 2);
      if (bad) issues.push(`on screen: "${text.slice(Math.max(0, bad.index - 40), bad.index + 30).replace(/\s+/g, ' ')}"`);
      if (blank) issues.push('blank page');
      if (refused.length) issues.push('API refused: ' + [...new Set(refused)].slice(0, 4).join(', '));
      if (where === '/unauthorized' || where === '/login') issues.push(`redirected to ${where}`);
      report.push({ role, section: `${start} › ${sections[i]}`, ok: issues.length === 0, issue: issues.join(' | ') });
    }
  }
}

const fails = report.filter((r) => !r.ok);
for (const r of report) if (!r.ok) console.log(`FAIL  ${r.role.padEnd(30)} ${r.section.padEnd(48)} ${r.issue}`);
const byRole = {};
for (const r of report) (byRole[r.role] ||= [0, 0])[r.ok ? 0 : 1]++;
console.log('\nper role (sections passed / failed):');
for (const [role, [p, f]] of Object.entries(byRole)) console.log(`  ${role.padEnd(30)} ${p} passed · ${f} failed`);
console.log(`\n${report.length - fails.length} of ${report.length} sections passed across ${Object.keys(byRole).length} logins`);
chrome.kill();
process.exit(0);
