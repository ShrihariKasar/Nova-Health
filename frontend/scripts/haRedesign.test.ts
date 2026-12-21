// Hospital Admin redesign (docs/HEALTHRAY_GAP.md section 25). Phase HA1: the rules for the new look — six rail pages
// with the old menu pages as sub-tabs, counts, the one main button (Approvals), the "Today's work" rows on Home, the
// "needs attention" items, sentence-case pills, the building pill and the bed cards on Campus & beds.
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`PASSED: ${message}`);
  }
}

console.log('HOSPITAL ADMIN REDESIGN\n');

const r = await import('../src/pages/admin/haRules');
const {
  HA_PAGES, HA_PAGE_TITLE, HA_PAGE_DESCRIPTION, haPageOf, haFirstTab, haSectionLabel, haSubTabs, haPageCount, haMainAction,
  haWorkRows, haTodoFromRows, haAttention, haTag, haBuildingPill, haBedCard, haWords, haBudgetPill, haChainText,
} = r;

/* ---------- rail pages and sub-tabs ---------- */
assert(HA_PAGES.map((p) => HA_PAGE_TITLE[p]).join(' · ') === 'Home · Approvals · People & access · Hospital setup · Finance & reports · Governance',
  'six rail pages, in the order decided');
assert(HA_PAGES.every((p) => !!HA_PAGE_DESCRIPTION[p]), 'every rail page has a description (the page header needs one)');

const OLD_TABS = ['overview', 'approvals', 'limits', 'finance', 'reports', 'accounts', 'access', 'invperm', 'joining', 'onboarding', 'profile', 'campus', 'departments', 'staff', 'messaging', 'audit'];
const homes = OLD_TABS.map((t) => haPageOf(t));
assert(OLD_TABS.every((t, i) => HA_PAGES.includes(homes[i])), 'all 16 old menu pages sit under a rail page (nothing lost)');
assert(haPageOf('overview') === 'home' && haPageOf('approvals') === 'approvals' && haPageOf('accounts') === 'people' && haPageOf('invperm') === 'people'
  && haPageOf('campus') === 'setup' && haPageOf('staff') === 'setup' && haPageOf('reports') === 'finance' && haPageOf('messaging') === 'governance'
  && haPageOf('audit') === 'governance', 'each old page under the rail page decided');
assert(haPageOf('nonsense') === 'home', 'an unknown page opens Home');

assert(haFirstTab('home') === 'overview' && haFirstTab('people') === 'accounts' && haFirstTab('setup') === 'onboarding' && haFirstTab('finance') === 'finance'
  && haFirstTab('governance') === 'audit', 'each rail page opens on its first section');
assert(haSectionLabel('accounts') === 'Staff & logins' && haSectionLabel('campus') === 'Campus & beds' && haSectionLabel('onboarding') === 'Onboarding'
  && haSectionLabel('nonsense') === 'Hospital overview', 'section names as on the sub-tabs');

const todo = { joining: { count: 2 }, campus: { count: 3 }, profile: { count: 1, alert: true } };
const people = haSubTabs('people', todo);
assert(people.map((s) => s.label).join(',') === 'Staff & logins,Joining requests,Roles & permissions,Approval limits,Inventory permissions',
  'People & access sub-tabs keep the old names, in today\'s order');
assert(people[1].count === 2 && people[0].count === undefined && !people[1].alert, 'sub-tabs carry the waiting counts, none when nothing waits');
const setup = haSubTabs('setup', todo);
assert(setup.map((s) => s.key).join(',') === 'onboarding,profile,campus,departments,staff' && setup[1].alert === true && setup[2].count === 3,
  'Hospital setup sub-tabs, red flag on the licence page');
assert(haSubTabs('finance', todo).map((s) => s.key).join(',') === 'finance,reports' && haSubTabs('governance', todo).map((s) => s.key).join(',') === 'audit,messaging',
  'Finance & reports and Governance have their two sub-tabs each');
assert(haSubTabs('home', todo).length === 0 && haSubTabs('approvals', todo).length === 0, 'a page with one section has no sub-tabs');
assert(haPageCount('setup', todo).count === 4 && haPageCount('setup', todo).alert === true, 'rail count = the sections added up, red when any is red');
assert(haPageCount('people', todo).count === 2 && haPageCount('people', todo).alert === false, 'rail count without red');
assert(haPageCount('governance', todo).count === undefined, 'nothing shows when nothing waits');

/* ---------- the main button ---------- */
const m = haMainAction({ forYou: 4, overdue: 0 });
assert(m.label === 'Approvals' && m.count === 4 && !m.alert && m.tab === 'approvals' && m.filter === 'escalated', 'main button: Approvals with the count waiting for you');
assert(haMainAction({ forYou: 4, overdue: 1 }).alert === true, 'red when an approval is overdue');
assert(haMainAction({ forYou: 0, overdue: 0 }).count === undefined && haMainAction({ forYou: 0, overdue: 0 }).label === 'Approvals',
  'nothing waiting: the button stays, without a number');

/* ---------- Today's work ---------- */
const zero = { approvalsForYou: 0, approvalsOverdue: 0, joiningPending: 0, criticalUnread: 0, licencesExpired: 0, licencesExpiring: 0, fireNocNotApproved: 0, bedsNotInWard: 0 };
assert(haWorkRows(zero).length === 0, 'nothing waiting: no rows');
const rows = haWorkRows({ approvalsForYou: 3, approvalsOverdue: 1, joiningPending: 2, criticalUnread: 1, licencesExpired: 1, licencesExpiring: 2, fireNocNotApproved: 1, bedsNotInWard: 5 });
assert(rows.map((x) => x.key).join(',') === 'critical,overdue,licExpired,forYou,joining,licExpiring,fireNoc,unplaced', 'rows in order: red first, then to do, then setup');
const by = (k: string) => rows.find((x) => x.key === k)!;
assert(by('critical').label === '1 critical result not read back' && by('critical').tone === 'red' && by('critical').go.tab === 'overview' && by('critical').go.filter === 'lab',
  'critical results open the Laboratory in the hospital overview');
assert(by('overdue').label === '1 approval overdue' && by('overdue').go.filter === 'overdue' && by('forYou').label === '3 approvals waiting for you'
  && by('forYou').go.filter === 'escalated' && by('forYou').status === 'To do', 'approvals rows open the matching approvals pill');
assert(by('joining').label === '2 joining requests to review' && by('joining').go.tab === 'joining' && by('joining').go.filter === 'PENDING', 'joining requests open the pending list');
assert(by('licExpired').status === 'Expired' && by('licExpired').go.tab === 'profile' && by('licExpiring').label === '2 licences expire within 30 days',
  'licences open the hospital profile');
assert(by('fireNoc').label === '1 building without an approved Fire NOC' && by('fireNoc').go.tab === 'campus' && by('fireNoc').go.filter === 'noc',
  'Fire NOC opens the Fire NOC pill on Campus & beds');
assert(by('unplaced').label === '5 beds not in a ward' && by('unplaced').tone === 'blue' && by('unplaced').go.tab === 'campus', 'beds not in a ward open Campus & beds');
assert(rows.every((x) => x.count > 0 && !!x.status), 'every row has a count and a status word');

const t = haTodoFromRows(rows);
assert(t.approvals?.count === 3 && t.approvals?.alert === true, 'Approvals count = waiting for you (overdue only turns it red, not counted twice)');
assert(t.overview?.count === 1 && t.overview?.alert === true, 'Home count = critical results, red');
assert(t.campus?.count === 6 && !t.campus?.alert && t.profile?.count === 3 && t.profile?.alert === true && t.joining?.count === 2, 'setup counts per section');

/* ---------- needs attention ---------- */
assert(haAttention(zero).length === 0, 'all clear: no attention items');
const att = haAttention({ ...zero, criticalUnread: 2, licencesExpired: 1, licencesExpiring: 1, approvalsOverdue: 1, fireNocNotApproved: 2, bedsNotInWard: 1 });
assert(att.map((a) => a.key).join(',') === 'critical,licExpired,overdue,licExpiring,fireNoc,unplaced' && att.slice(0, 3).every((a) => a.tone === 'red')
  && att.slice(3).every((a) => a.tone === 'amber'), 'red items first, then amber');
assert(att[0].text === '2 critical results not read back' && att[4].text === '2 buildings without an approved Fire NOC' && att[5].go.tab === 'campus',
  'attention items in plain words, each opening its page');

/* ---------- pills ---------- */
assert(haTag('amber', 'FOR YOU').label === 'For you' && haTag('amber', 'FOR YOU').state === 'waiting', 'old capitals become sentence case');
assert(haTag('blue', 'DEPT').label === 'Department level' && haTag('gray', 'VIEW ONLY').label === 'View only', 'short badge words spelled out');
assert(haTag('red', 'NO ADMIN').label === 'No admin' && haTag('red', 'NO ADMIN').state === 'danger' && haTag('green', 'ACTIVE').state === 'done', 'tones map to the HMS states');
assert(haTag('gray', 'OPD').label === 'OPD' && haTag('gray', 'ICU STEP DOWN').label === 'ICU step down', 'short forms stay in capitals');
assert(haTag('gray', 'Head not set').label === 'Head not set' && haTag('amber', '2 waiting for Billing').label === '2 waiting for Billing', 'mixed-case text kept as sent');
assert(haTag('amber', '3 WAITING').label === '3 waiting', 'counts in badges kept');

assert(haBuildingPill({ active: true, fireNocStatus: 'APPROVED' }).label === 'Active' && haBuildingPill({ active: true, fireNocStatus: 'APPROVED' }).state === 'done', 'building: active');
assert(haBuildingPill({ active: true, fireNocStatus: 'RENEWAL_DUE' }).label === 'Fire NOC renewal due' && haBuildingPill({ active: true, fireNocStatus: 'INSPECTION_PENDING' }).label === 'Fire NOC inspection pending'
  && haBuildingPill({ active: true, fireNocStatus: 'RENEWAL_DUE' }).state === 'waiting', 'building: Fire NOC not approved, in words');
assert(haBuildingPill({ active: false, fireNocStatus: 'RENEWAL_DUE' }).label === 'Inactive' && haBuildingPill({ active: false, fireNocStatus: 'APPROVED' }).state === 'neutral', 'building: inactive comes first');

/* ---------- bed cards ---------- */
assert(haBedCard('AVAILABLE').state === 'vacant' && haBedCard('AVAILABLE').removable === true, 'a free bed is vacant and may be removed');
assert(haBedCard('OCCUPIED').state === 'occupied' && haBedCard('RESERVED').state === 'reserved' && haBedCard('DIRTY_CLEANING').state === 'cleaning',
  'occupied, reserved and cleaning beds');
assert(haBedCard('MAINTENANCE').state === 'blocked' && haBedCard('MAINTENANCE').note === 'Maintenance', 'a bed under maintenance is blocked, with the reason');
assert(['OCCUPIED', 'RESERVED', 'DIRTY_CLEANING', 'MAINTENANCE', 'ODD'].every((s) => !haBedCard(s).removable), 'only a free bed may be removed');
assert(haBedCard('ODD').state === 'blocked' && haBedCard('ODD').note === 'Odd', 'an unknown status shows as blocked, with its name');

/* ---------- finance, reports, audit trail (HA6) ---------- */
assert(haWords('PHARMACY') === 'Pharmacy' && haWords('bank_transfer') === 'Bank transfer' && haWords('ICU STEP DOWN') === 'ICU step down',
  'server codes in plain words (department names, payment modes)');
assert(haWords('UPI') === 'UPI' && haWords('IT') === 'IT' && haWords('') === '—', 'short forms kept, nothing becomes an empty cell');
assert(haBudgetPill(45).label === '45% used' && haBudgetPill(45).state === 'done' && haBudgetPill(92).state === 'waiting' && haBudgetPill(100).state === 'danger',
  'budget pill: green under 90%, amber from 90%, red from 100% (as the old badge)');
assert(haBudgetPill(null).label === 'No figure' && haBudgetPill(null).state === 'neutral', 'budget without a figure says so');
assert(haChainText('Accounts', { valid: true, checked: 1178 }) === 'Accounts log intact (1178 entries checked)'
  && haChainText('Billing', { valid: false, checked: 9, brokenAt: 12 }) === 'Billing log broken at entry 12'
  && haChainText('Billing', null) === 'Billing log could not be checked', 'tamper check in plain words, no capitals');

// Sign-in plan Task 7 (gap doc section 27): a staff member who asked for access themselves (from the sign-in page)
const { haJoiningSource, haJoinRoles } = r;
const self = haJoiningSource('SELF');
assert(self !== null && self.label === 'Asked by themselves' && self.state === 'new', 'joining: a self-asked request shows "Asked by themselves"');
assert(haJoiningSource('DEPT') === null && haJoiningSource(undefined) === null, 'joining: department requests unchanged (no extra pill)');
const deptRows = [
  { code: 'OPD', active: true, roles: null, jobs: [{ job: 'DOCTOR', label: 'Doctor', roles: ['DOCTOR'] }, { job: 'NURSE', label: 'Nurse', roles: ['NURSE', 'OPD_ASSISTANT'] }] },
  { code: 'CLIN', active: true, roles: ['DOCTOR', 'RECEPTIONIST'], jobs: [] },
  { code: 'OLD', active: false, roles: null, jobs: [] },
  { code: 'GEN', active: true, roles: null, jobs: [] },
];
const STAFF = ['DOCTOR', 'NURSE', 'RECEPTIONIST'];
assert(haJoinRoles(deptRows, 'OPD', STAFF).join() === 'DOCTOR,NURSE,OPD_ASSISTANT', 'joining: roles offered come from the department jobs');
assert(haJoinRoles(deptRows, 'CLIN', STAFF).join() === 'DOCTOR,RECEPTIONIST', 'joining: a template department offers only its roles');
assert(haJoinRoles(deptRows, '', STAFF).length === 0 && haJoinRoles(deptRows, 'NOPE', STAFF).length === 0 && haJoinRoles(deptRows, 'OLD', STAFF).length === 0, 'joining: no (active) department chosen, no roles');
assert(haJoinRoles(deptRows, 'GEN', STAFF).join() === 'DOCTOR,NURSE,RECEPTIONIST', 'joining: a department with no job list offers the staff roles, as Add login does');

/* ---------- §30.11 backend integration: nothing assumed, a failed load never reads as "nothing to do" ---------- */
{
  const zero = { approvalsForYou: 0, approvalsOverdue: 0, joiningPending: 0, criticalUnread: 0, licencesExpired: 0, licencesExpiring: 0, fireNocNotApproved: 0, bedsNotInWard: 0 };
  const nl = haWorkRows({ ...zero, notLoaded: ['joining', 'campus'] });
  assert(nl.length === 2 && nl.every((x) => x.status === 'Not loaded'), 'a count that could not be loaded shows a "Not loaded" row, not nothing');
  assert(nl.find((x) => x.key === 'nl-joining')?.go.tab === 'joining' && nl.find((x) => x.key === 'nl-campus')?.go.tab === 'campus', 'a Not loaded row opens its page');
  assert(haWorkRows(zero).length === 0, 'all loaded and nothing waiting: no rows');
  assert(!haTodoFromRows(nl).joining?.count, 'a Not loaded row adds no number to the rail');
  const { readFileSync } = await import('node:fs');
  const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const ws = src('pages/admin/HospitalAdminWorkspace.tsx');
  assert(!ws.includes('.catch(() => 0)') && ws.includes('notLoaded'), 'Home counts: a failed call is marked not loaded, never 0');
  const inv = src('pages/admin/views/AdminInventoryPermissionsView.tsx');
  assert(!inv.includes("useState('REQUESTER')") && !inv.includes("useState('PHARMACY')") && !inv.includes('p[0]?.id'), 'inventory permission, department and person are chosen');
  const staff = src('pages/admin/views/AdminStaffView.tsx');
  assert(!staff.includes('departments[0]?.code') && !staff.includes('doctors[0]?.id') && !staff.includes('dept.jobOptions[0]?.job')
    && !staff.includes(': RoleType.RECEPTIONIST)'), "department, doctor, job and a new login's role are chosen");
  const wiz = src('pages/admin/views/CampusBuildingWizard.tsx');
  assert(!wiz.includes("o.buildingTypes[0] || 'Other'") && !wiz.includes("fire_noc_status: 'INSPECTION_PENDING'") && !wiz.includes("power_backup_kva: '0'")
    && !wiz.includes("type: 'General Ward', department: '', nurse: '', bedType: '', rooms: 0, beds: 4"), 'building wizard: type, Fire NOC, power, lifts, ward type and beds typed or chosen');
  const camp = src('pages/admin/views/AdminCampusView.tsx');
  assert(!camp.includes("type: 'Private Inpatient Room', capacity") && !camp.includes("type: 'Consultation Room', capacity")
    && !camp.includes("type: 'General Ward', department: '', nurse_in_charge: '', bed_type: '', rooms: 0, beds: 4")
    && !camp.includes('ward_id: wards[0].id') && !camp.includes("type: b.type || 'Other'"), 'campus forms: ward, room and building types, beds and the ward for a bed are chosen');
  const dep = src('pages/admin/views/AdminDepartmentsView.tsx');
  assert(!dep.includes("followUpDays: '15'"), "a new department's follow-up window is typed");
}

/* ---------- Step 19 S1/B1/B2 (13 Dec 2026): a self-asked joiner gets only what the server accepts ---------- */
{
  const { readFileSync } = await import('node:fs');
  const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const sj = await import('../src/components/staff/selfJoin');
  const choices = [{ department: 'BILLING', departmentName: 'Billing', roles: [{ role: 'CASHIER', label: 'Cashier' }] },
    { department: 'OPD', departmentName: 'OPD', roles: [{ role: 'DOCTOR', label: 'Doctor' }, { role: 'NURSE', label: 'Nurse' }] }];
  assert(sj.rolesFor(choices, 'OPD').map((x) => x.role).join() === 'DOCTOR,NURSE' && sj.rolesFor(choices, '').length === 0 && sj.rolesFor(choices, 'HR').length === 0, 'self-asked: roles come from the server list for the chosen department only');
  const pick = (departmentCode: string, role: string, licenseNumber = '') => ({ departmentCode, role, licenseNumber });
  assert(!sj.selfPickReady(pick('', '')) && !sj.selfPickReady(pick('OPD', '')) && sj.selfPickReady(pick('BILLING', 'CASHIER')), 'self-asked: department and role both chosen');
  assert(!sj.selfPickReady(pick('OPD', 'DOCTOR')) && !sj.selfPickReady(pick('OPD', 'DOCTOR', '  ')) && sj.selfPickReady(pick('OPD', 'DOCTOR', 'MCI-1')), 'self-asked: a doctor needs the licence number');
  const jv = src('pages/admin/views/AdminJoiningRequestsView.tsx');
  assert(/<SelfJoinChoice /.test(jv) && /choices=\{j\.selfRoles\}/.test(jv) && !/SELF_ROLES/.test(jv), 'HA joining dialog uses the shared picker fed by the server list (no all-roles list)');
  const svc = src('services/staffRosterService.ts');
  assert(/license_number: choice\.licenseNumber/.test(svc) && /selfRoles: /.test(svc), 'HA service sends the licence and reads the server choices');
}

/* ---------- Onboarding coming-soon task 2 (18 Dec 2026): items still to come shown where they will live ---------- */
{
  const { readFileSync } = await import('node:fs');
  const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const hp = src('pages/setup/HospitalProfilePage.tsx');
  const branch = (from: string, to: string) => hp.slice(hp.indexOf(from), hp.indexOf(to, hp.indexOf(from)));
  const card = (title: string, items: string[], note: string) =>
    `<HmsComingSoon title="${title}" items={[${items.map((x) => `'${x}'`).join(', ')}]} note="${note}" />`;
  const general = branch("case 'general':", "case 'contact':");
  const branding = branch("case 'branding':", "case 'operational':");
  const licences = branch("case 'licences':", "case 'shifts':");
  assert((hp.match(/<HmsComingSoon/g) ?? []).length === 4, 'hospital profile: four "Coming soon" cards');
  assert(general.includes(card('Registrations & IDs', ['ABDM Health Facility ID', 'ROHINI ID', 'TAN', 'PM-JAY / scheme empanelment', 'NABL'], 'Used on insurance claims and letterheads.')), 'General: Registrations & IDs');
  assert(licences.includes(card('Licence documents & expiry reminders', ['Clinical Establishments registration', 'Fire NOC', 'Biomedical waste authorisation', 'Pharmacy drug licence', 'PCPNDT'], 'Upload each certificate; reminders before it expires.')), 'Licences: documents and expiry reminders');
  assert(licences.indexOf('<HmsComingSoon') > licences.indexOf('Licence register'), 'Licences: the card comes after the licence rows');
  assert(branding.includes(card('Bank details & authorised signatory', ['Bank account for invoices', 'Signatory name', 'Signature / seal image', 'Footer terms'], 'Printed on bills and receipts.')), 'Branding: bank details and signatory');
  assert(branding.includes(card('Letterhead extras & print previews', ['Tagline', 'NABH / NABL logos', 'Prescription preview', 'Lab report preview', 'Discharge summary preview'], 'See every printout before going live.')), 'Branding: letterhead extras and previews');
  const staff = src('pages/admin/views/AdminStaffView.tsx');
  const doc = staff.slice(staff.indexOf('{active.doctorProfile && ('), staff.indexOf('</HmsDetailBody>'));
  assert(doc.includes(card('Prescription header', ['Qualification and medical licence printed on every prescription'], 'Printed on every prescription.')), 'Staff: Prescription header card, only for a doctor');
  assert(doc.indexOf('<HmsComingSoon') > doc.indexOf('title="Doctor profile"'), 'Staff: the card comes after the Doctor profile section');
}

console.log('\nALL HOSPITAL ADMIN REDESIGN CHECKS PASSED');
