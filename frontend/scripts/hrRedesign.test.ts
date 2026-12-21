// HR redesign (docs/HEALTHRAY_GAP.md section 24). Phase H1: the rules for the new look — six rail pages built from the
// sections the server lets this person open, sub-tabs and counts, the role's main button, the "Today's HR work" rows on
// the home page and the "needs attention" items.
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`PASSED: ${message}`);
  }
}

console.log('HR REDESIGN\n');

/* ---------- H1: rail pages, sub-tabs, counts ---------- */
const r = await import('../src/pages/hr/hrRules');
const { HR_PAGES, HR_PAGE_TITLE, hrPages, hrPageOf, hrFirstTab, hrSubTabs, hrPageCount, hrMainAction, hrWorkRows, hrAttention } = r;

const ALL = ['overview', 'directory', 'recruitment', 'onboarding', 'postings', 'leave', 'attendance', 'credentials', 'exits', 'payroll', 'appraisals', 'authority'];
const PAYROLL_OFFICER = ['overview', 'directory', 'leave', 'attendance', 'payroll'];
const FINANCE = ['overview', 'payroll'];
const HOSPITAL_ADMIN = ['overview', 'recruitment', 'exits', 'appraisals'];

assert(HR_PAGES.map((p) => HR_PAGE_TITLE[p]).join(' · ') === 'Overview · Workforce · Time & leave · Compliance & growth · Payroll · HR authority', 'six rail pages, the groups of today');
assert(hrPages(ALL).length === 6, 'the HR admin (all 12 sections) gets all six pages');
assert(hrPages(PAYROLL_OFFICER).join(',') === 'overview,workforce,time,payroll', 'the payroll officer only gets the pages the server opens for them');
assert(hrPages(FINANCE).join(',') === 'overview,payroll' && hrPages(HOSPITAL_ADMIN).join(',') === 'overview,workforce,compliance', 'finance and hospital admin: only their pages');
assert(hrPages([]).join(',') === 'overview', 'nothing loaded yet: the overview alone');

assert(hrPageOf('directory') === 'workforce' && hrPageOf('postings') === 'workforce' && hrPageOf('exits') === 'workforce' && hrPageOf('leave') === 'time'
  && hrPageOf('appraisals') === 'compliance' && hrPageOf('payroll') === 'payroll' && hrPageOf('authority') === 'authority' && hrPageOf('nonsense') === 'overview', 'every section sits under one rail page');

assert(hrFirstTab('workforce', ALL) === 'directory' && hrFirstTab('workforce', HOSPITAL_ADMIN) === 'recruitment', 'a page opens on the first section this person may open');
assert(hrFirstTab('compliance', HOSPITAL_ADMIN) === 'appraisals', 'hospital admin: Compliance & growth opens on appraisals (no credentials)');

const todo = { directory: { count: 52, alert: true }, onboarding: { count: 1, alert: true }, recruitment: { count: 2 }, attendance: { count: 3 }, credentials: { count: 4, alert: true } };
const wf = hrSubTabs('workforce', ALL, todo);
assert(wf.map((s) => s.label).join(',') === 'Employee master,Recruitment,Onboarding & joining,Posting requests,Exit & clearances', 'Workforce sub-tabs keep the old names, in today\'s order');
assert(wf[0].count === 52 && wf[0].alert === true && wf[1].count === 2 && !wf[1].alert && wf[3].count === undefined, 'sub-tabs carry the old counts and red flags');
assert(hrSubTabs('workforce', HOSPITAL_ADMIN, todo).map((s) => s.key).join(',') === 'recruitment,exits', 'sub-tabs show only the sections the server allows');
assert(hrSubTabs('time', PAYROLL_OFFICER, todo).map((s) => s.key).join(',') === 'attendance,leave', 'Time & leave: attendance first, then leave');
assert(hrSubTabs('payroll', ALL, todo).length === 0 && hrSubTabs('compliance', HOSPITAL_ADMIN, todo).length === 0, 'a page with one section (for this person) has no sub-tabs');
assert(hrPageCount('workforce', ALL, todo).count === 55 && hrPageCount('workforce', ALL, todo).alert === true, 'rail count = the allowed sections added up, red when any is red');
assert(hrPageCount('workforce', HOSPITAL_ADMIN, todo).count === 2 && hrPageCount('workforce', HOSPITAL_ADMIN, todo).alert === false, 'a section the person cannot open does not count');
assert(hrPageCount('authority', ALL, todo).count === undefined, 'nothing shows when nothing waits');

/* ---------- H1: the main button per role ---------- */
const caps = (...c: string[]) => c;
assert(hrMainAction('HR_ADMIN', ALL, caps('hr.edit_general'))?.label === 'Add worker' && hrMainAction('HR_EXECUTIVE', ALL, caps('hr.edit_general'))?.key === 'addWorker', 'HR admin and HR executive: Add worker');
assert(hrMainAction('HR_EXECUTIVE', ALL, caps())?.key !== 'addWorker', 'no edit right: no Add worker');
const run = hrMainAction('PAYROLL_OFFICER', PAYROLL_OFFICER, caps('hr.run_payroll'));
assert(run?.label === 'Run payroll' && run.tab === 'payroll' && run.filter === 'run', 'payroll officer: Run payroll (opens the run dialog on the Payroll page)');
const fin = hrMainAction('FINANCE_CONTROLLER', FINANCE, caps('hr.approve_payroll'));
assert(fin?.label === 'Payroll approvals' && fin.tab === 'payroll' && fin.filter === 'REVIEWED' && hrMainAction('CFO', FINANCE, caps('hr.approve_payroll'))?.key === 'approvePayroll',
  'finance controller and CFO: Payroll approvals (runs reviewed by HR, waiting for finance)');
const hc = hrMainAction('HOSPITAL_ADMIN', HOSPITAL_ADMIN, caps('hr.approve_headcount'));
assert(hc?.label === 'Headcount approvals' && hc.tab === 'recruitment' && hc.filter === 'PENDING_APPROVAL', 'hospital admin: Headcount approvals (requisitions waiting for sanction)');
assert(hrMainAction('DEPARTMENT_ADMIN', ['overview', 'directory', 'attendance'], caps())?.label === 'Attendance', 'department admin: Attendance');
assert(hrMainAction('DEPARTMENT_ADMIN', ['overview'], caps()) === null && hrMainAction('PAYROLL_OFFICER', ['overview'], caps('hr.run_payroll')) === null, 'the section is not open: no main button');
assert(hrMainAction('DOCTOR', ALL, caps('hr.edit_general')) === null, 'other roles: no main button');

/* ---------- H1: Today's HR work (home) ---------- */
const counts = { drafts: 52, joining: 1, leaveEscalations: 2, corrections: 0, credentialsToVerify: 3, credentialsExpired: 1, payrollToApprove: 1, requisitionsToSanction: 2, postingsWaiting: 1, exitsInClearance: 0 };
// capabilities as the server gives them (apps/hr/access.py ROLE_CAPABILITIES); the HR admin holds all of them
const HR_ADMIN_CAPS = caps('hr.view_general', 'hr.edit_general', 'hr.confirm_record', 'hr.manage_onboarding', 'hr.manage_leave', 'hr.manage_attendance', 'hr.view_credentials',
  'hr.verify_credentials', 'hr.approve_headcount', 'hr.approve_payroll', 'hr.manage_exits', 'hr.manage_grants');
const HR_EXEC_CAPS = caps('hr.view_general', 'hr.edit_general', 'hr.manage_onboarding', 'hr.view_leave_balances', 'hr.view_attendance', 'hr.view_credentials', 'hr.verify_credentials',
  'hr.manage_recruitment', 'hr.view_recruitment', 'hr.manage_exits', 'hr.sign_clearance');
const PAYROLL_CAPS = caps('hr.view_general', 'hr.view_bank', 'hr.manage_compensation', 'hr.view_compensation', 'hr.run_payroll', 'hr.view_attendance', 'hr.view_leave_balances');
const rows = hrWorkRows(counts, ALL, HR_ADMIN_CAPS);
assert(rows.map((x) => x.key).join(',') === 'credExpired,drafts,joining,leave,credVerify,requisitions,payroll,postings', 'work rows: only what waits (corrections and exits at 0 are left out), expired credentials first');
assert(rows[0].tone === 'red' && rows[0].label === '1 credential expired' && rows[0].go.tab === 'credentials' && rows[0].go.filter === 'EXPIRED', 'an expired credential is red and opens the expired filter');
assert(rows[1].label === '52 draft worker records to confirm' && rows[1].go.tab === 'directory' && rows[1].go.filter === 'draft', 'drafts open the employee master on Drafts');
assert(rows.find((x) => x.key === 'joining')?.label === '1 joining request to review' && rows.find((x) => x.key === 'leave')?.label === '2 leave requests to decide', 'singular and plural wording');
assert(rows.find((x) => x.key === 'payroll')?.go.filter === 'REVIEWED' && rows.find((x) => x.key === 'requisitions')?.go.filter === 'PENDING_APPROVAL', 'payroll and requisition rows open the matching filter');
assert(hrWorkRows({ ...counts, corrections: 4, exitsInClearance: 2 }, ALL, HR_ADMIN_CAPS).map((x) => x.key).join(',') === 'credExpired,drafts,joining,leave,corrections,credVerify,requisitions,payroll,postings,exits', 'corrections and exits show when they wait');
assert(hrWorkRows(counts, ALL, HR_EXEC_CAPS).map((x) => x.key).join(',') === 'credExpired,joining,credVerify,postings', 'HR executive: no drafts to confirm, leave, requisition sanction or payroll approval (no right to)');
assert(hrWorkRows(counts, FINANCE, caps('hr.approve_payroll', 'hr.view_compensation')).map((x) => x.key).join(',') === 'payroll', 'finance sees only payroll to approve');
assert(hrWorkRows(counts, HOSPITAL_ADMIN, caps('hr.approve_headcount', 'hr.view_recruitment', 'hr.approve_exit', 'hr.sign_clearance')).map((x) => x.key).join(',') === 'requisitions', 'hospital admin sees only requisitions to sanction');
assert(hrWorkRows({ ...counts, corrections: 4 }, PAYROLL_OFFICER, PAYROLL_CAPS).length === 0, 'payroll officer: read-only attendance and leave, cannot approve payroll: nothing to act on');

/* ---------- H2: the home table and the rail counts come from the same rows ---------- */
const { hrSectionLabel, hrTodoFromRows } = r;
assert(rows[0].count === 1 && rows[1].count === 52 && rows[0].status === 'Expired' && rows[1].status === 'To do', 'each work row carries its count and a status word');
const all10 = hrWorkRows({ ...counts, corrections: 4, exitsInClearance: 2 }, ALL, HR_ADMIN_CAPS);
assert(all10.find((x) => x.key === 'postings')?.status === 'Waiting' && all10.find((x) => x.key === 'exits')?.status === 'In clearance', 'posting requests wait on the Hospital Admin; exits are in clearance');
assert(hrSectionLabel('directory') === 'Employee master' && hrSectionLabel('credentials') === 'Credentials & compliance' && hrSectionLabel('nonsense') === 'Overview', 'section names as on the sub-tabs');
const td = hrTodoFromRows(all10);
assert(td.credentials?.count === 4 && td.credentials?.alert === true && td.directory?.count === 52 && !td.directory?.alert && td.attendance?.count === 4, 'rail and sub-tab counts: the waiting work per section, red when something expired');
assert(hrPageCount('compliance', ALL, td).count === 4 && hrPageCount('compliance', ALL, td).alert === true && hrPageCount('time', ALL, td).count === 6, 'page counts add the sections up');
assert(Object.keys(hrTodoFromRows([])).length === 0, 'no rows: no counts');

/* ---------- H3: employee master, onboarding, posting requests ---------- */
const { hrTag } = r;
assert(hrTag('amber', 'DRAFT').label === 'Draft' && hrTag('amber', 'DRAFT').state === 'waiting' && hrTag('green', 'CONFIRMED').state === 'done', 'pill words in sentence case, colour from the tone');
assert(hrTag('gray', 'HAS A RECORD').label === 'Has a record' && hrTag('blue', 'IDENTITY_PROOF').label === 'Identity proof' && hrTag('red', 'x').state === 'danger', 'underscores become spaces; red is danger');
assert(hrTag('blue', 'HR POLICY').label === 'HR policy' && hrTag('blue', 'PAN CARD').label === 'PAN card' && hrTag('gray', 'NOC FROM ICU').label === 'NOC from ICU', 'short forms stay in capitals');
assert(hrTag('blue', 'Approved · from 05 Dec 2026').label === 'Approved · from 05 Dec 2026' && hrTag('blue', 'Visiting consultant').label === 'Visiting consultant', 'text already in mixed case (server labels, dates) is kept as sent');
assert(hrTag('gray', '').label === '' && hrTag('dark', 'In progress').state === 'occupied', 'empty text and the dark tone');
assert(rows.find((x) => x.key === 'joining')?.go.filter === 'requests', 'the joining row opens the new joiner requests');
assert(rows.find((x) => x.key === 'postings')?.go.filter === 'waiting', 'the posting row opens the requests waiting for the Hospital Admin');

/* ---------- H4: recruitment ---------- */
const { hrSentence, hrStageGroup, HR_STAGE_GROUPS } = r;
assert(hrSentence('Pending Headcount Sanction') === 'Pending headcount sanction' && hrSentence('Joined & In Onboarding') === 'Joined & in onboarding', 'title-case labels in sentence case');
assert(hrSentence('HR Policy') === 'HR policy' && hrSentence('Sanctioned & Active') === 'Sanctioned & active' && hrSentence('') === '', 'short forms kept; empty stays empty');
assert(HR_STAGE_GROUPS.map((g) => g.label).join(',') === 'Screening,Interview,Offer,Joined,Closed', 'candidate stages in five chips');
assert(hrStageGroup('APPLIED') === 'screening' && hrStageGroup('SHORTLISTED') === 'screening' && hrStageGroup('INTERVIEW_SCHEDULED') === 'interview' && hrStageGroup('INTERVIEW_PASSED') === 'interview',
  'applied and shortlisted are screening; both interview stages are interview');
assert(hrStageGroup('OFFER_EXTENDED') === 'offer' && hrStageGroup('OFFER_ACCEPTED') === 'offer' && hrStageGroup('JOINED') === 'joined' && hrStageGroup('REJECTED') === 'closed' && hrStageGroup('WITHDRAWN') === 'closed' && hrStageGroup('X') === 'screening',
  'offers, joined, and rejected or withdrawn as closed');

/* ---------- H5: attendance and leave ---------- */
const { HR_ATTENDANCE_STATUSES, hrAttendanceTone } = r;
assert(HR_ATTENDANCE_STATUSES.join(',') === 'NOT_MARKED,PRESENT,LATE,HALF_DAY,ABSENT,ON_LEAVE,OFF,HOLIDAY,MISSED_CHECKOUT',
  'daily sheet status chips: not marked first (nothing recorded yet), then the old filter order, missed check-out last');
assert(hrAttendanceTone('PRESENT') === 'green' && hrAttendanceTone('LATE') === 'amber' && hrAttendanceTone('HALF_DAY') === 'amber' && hrAttendanceTone('ABSENT') === 'red',
  'present green, late and half day amber, absent red');
assert(hrAttendanceTone('ON_LEAVE') === 'blue' && hrAttendanceTone('OFF') === 'gray' && hrAttendanceTone('HOLIDAY') === 'gray' && hrAttendanceTone('X') === 'gray', 'on leave blue; off, holiday and unknown gray');

/* ---------- H6: credentials and exits ---------- */
const { hrCredentialFilter, hrComplianceTag, HR_EXIT_STATUSES, hrExitStage } = r;
assert(hrCredentialFilter('PENDING_VERIFICATION').tab === 'QUEUE' && hrCredentialFilter('PENDING_VERIFICATION').pill === 'ALL', 'credentials to verify open the verification queue');
assert(hrCredentialFilter('EXPIRED').tab === 'MATRIX' && hrCredentialFilter('EXPIRED').pill === 'EXPIRED', 'expired credentials open the matrix on the expired chip');
assert(hrCredentialFilter(undefined).tab === 'MATRIX' && hrCredentialFilter('x').pill === 'ALL', 'no filter: whole matrix');
assert(hrComplianceTag('COMPLIANT').tone === 'green' && hrComplianceTag('EXPIRING_SOON').label === 'Expiring soon' && hrComplianceTag('NON_COMPLIANT').tone === 'red' && hrComplianceTag('NON_COMPLIANT').label === 'Non-compliant',
  'compliance: green compliant, amber expiring soon, red non-compliant');
assert(HR_EXIT_STATUSES.join(',') === 'INITIATED,NOTICE_PERIOD,CLEARANCE_PENDING,CLEARANCE_COMPLETED,REVOKED_AND_CLOSED,WITHDRAWN', 'exit stages in lifecycle order');
assert(hrExitStage('NOTICE_PERIOD').label === 'Notice period' && hrExitStage('CLEARANCE_PENDING').label === 'In clearance' && hrExitStage('CLEARANCE_COMPLETED').label === 'Ready to revoke',
  'short exit words');
assert(hrExitStage('CLEARANCE_COMPLETED').tone === 'green' && hrExitStage('CLEARANCE_PENDING').tone === 'amber' && hrExitStage('REVOKED_AND_CLOSED').tone === 'gray' && hrExitStage('REVOKED_AND_CLOSED').label === 'Closed',
  'ready green, in clearance amber, closed gray');
assert(hrExitStage('ODD').label === 'ODD' && hrExitStage('ODD').tone === 'gray', 'unknown exit status shown as sent, gray');

/* ---------- H7: payroll ---------- */
const { HR_PAYROLL_STATUSES, hrPayrollStage, hrPayrollActions, hrPayrollPill } = r;
assert(HR_PAYROLL_STATUSES.join(',') === 'DRAFT,REVIEWED,FINANCE_APPROVED,POSTED_TO_GL,PAID,REVERSED', 'payroll stages in order');
assert(hrPayrollStage('DRAFT').label === 'Draft' && hrPayrollStage('REVIEWED').label === 'Checked, waiting for approval' && hrPayrollStage('REVIEWED').tone === 'amber',
  'plain stage words: draft, checked and waiting');
assert(hrPayrollStage('FINANCE_APPROVED').label === 'Sent to Accounts' && hrPayrollStage('POSTED_TO_GL').label === 'Posted to the ledger' && hrPayrollStage('PAID').tone === 'green',
  'after approval: sent to Accounts, posted, paid');
assert(hrPayrollStage('ODD').label === 'ODD' && hrPayrollStage('ODD').tone === 'gray', 'unknown stage as sent, gray');
assert(hrPayrollPill('REVIEWED') === 'REVIEWED' && hrPayrollPill(undefined) === 'all' && hrPayrollPill('x') === 'all', 'Payroll approvals opens the runs waiting for approval');
const draft = { status: 'DRAFT', preparedById: 'u1' };
const officer = ['hr.run_payroll'];
const cfo = ['hr.approve_payroll'];
assert(hrPayrollActions(draft, officer, 'u1').check && !hrPayrollActions(draft, officer, 'u1').approve, 'payroll officer: can mark a draft checked, cannot approve');
assert(hrPayrollActions(draft, cfo, 'u2').approve && hrPayrollActions(draft, cfo, 'u2').approveBlocked === null, 'finance controller approves a run someone else prepared');
assert(hrPayrollActions(draft, cfo, 'u1').approve && hrPayrollActions(draft, cfo, 'u1').approveBlocked !== null, 'the person who prepared a run cannot approve it (button shown, blocked with a reason)');
assert(!hrPayrollActions({ status: 'REVIEWED', preparedById: 'u1' }, officer, 'u9').check && hrPayrollActions({ status: 'REVIEWED', preparedById: 'u1' }, cfo, 'u9').approve,
  'checked run: no second check; still approvable');
assert(!hrPayrollActions({ status: 'FINANCE_APPROVED', preparedById: 'u1' }, ['hr.run_payroll', 'hr.approve_payroll'], 'u9').approve && !hrPayrollActions({ status: 'POSTED_TO_GL', preparedById: null }, cfo, 'u9').check,
  'sent or posted runs: no actions');
assert(!hrPayrollActions(draft, ['hr.view_compensation'], 'u9').check && !hrPayrollActions(draft, ['hr.view_compensation'], 'u9').approve, 'view only: no actions');

/* ---------- H8: appraisals, training, analytics, HR authority ---------- */
const { hrGrowthTabs, hrGrowthFilter, HR_APPRAISAL_STATUSES, hrAppraisalStage, hrCycleStage, hrGrantState, hrGrantPill } = r;
assert(hrGrowthTabs(undefined).join(',') === 'analytics,appraisals,sessions,programmes', 'capabilities not loaded yet: all four chips');
assert(hrGrowthTabs(['hr.view_appraisals', 'hr.view_training', 'hr.view_analytics']).join(',') === 'analytics,appraisals,sessions,programmes', 'hospital / department admin: all four, read only');
assert(hrGrowthTabs(['hr.manage_training']).join(',') === 'sessions,programmes' && hrGrowthTabs(['hr.view_appraisals']).join(',') === 'appraisals',
  'a chip only for what the server lets this person see');
assert(hrGrowthTabs([]).length === 0, 'no growth capability: no chips');
const tabs4 = hrGrowthTabs(undefined);
assert(hrGrowthFilter('sessions', tabs4) === 'sessions' && hrGrowthFilter(undefined, tabs4) === 'analytics' && hrGrowthFilter('odd', ['appraisals']) === 'appraisals',
  'filter opens its chip; unknown or missing opens the first chip');
assert(HR_APPRAISAL_STATUSES.join(',') === 'PENDING_SELF,SUBMITTED_SELF,REVIEWED,FINALIZED', 'appraisal stages in order');
assert(hrAppraisalStage('PENDING_SELF').label === 'Waiting for self-review' && hrAppraisalStage('SUBMITTED_SELF').label === 'Waiting for manager review'
  && hrAppraisalStage('REVIEWED').label === 'Ready to sign off' && hrAppraisalStage('FINALIZED').label === 'Signed off', 'plain appraisal stage words');
assert(hrAppraisalStage('REVIEWED').tone === 'amber' && hrAppraisalStage('FINALIZED').tone === 'green' && hrAppraisalStage('ODD').label === 'ODD' && hrAppraisalStage('ODD').tone === 'gray',
  'ready to sign off amber, signed off green, unknown as sent');
assert(hrCycleStage('ACTIVE') === 'Self-review open' && hrCycleStage('MANAGER_REVIEW') === 'Manager review open' && hrCycleStage('NORMALIZATION') === 'Committee review'
  && hrCycleStage('CLOSED') === 'Closed' && hrCycleStage('DRAFT') === 'Draft' && hrCycleStage('ODD') === 'ODD', 'plain cycle stage words');
assert(hrGrantState({ endedAt: null, interim: false }).key === 'active' && hrGrantState({ endedAt: null, interim: true }).key === 'interim'
  && hrGrantState({ endedAt: '2026-12-01', interim: true }).key === 'ended', 'grant: active, interim (not ended), ended');
assert(hrGrantState({ endedAt: null, interim: true }).tone === 'amber' && hrGrantState({ endedAt: '2026-12-01', interim: false }).label === 'Ended', 'interim amber; ended in words');
assert(hrGrantPill('interim') === 'interim' && hrGrantPill(undefined) === 'active' && hrGrantPill('x') === 'active', 'the interim-admin chip opens the interim grants');
assert(hrAttention({ credentialsExpired: 0, credentialsExpiring: 0, loginsWithoutWorker: 0, noDepartment: 0, interim: ['A'] }, ALL)[0].go.filter === 'interim', 'attention: interim admin opens interim grants');

/* ---------- Fix: Raise requisition department list ---------- */
const { hrRaiseDepartments } = r;
const org = [{ code: 'ED', name: 'Emergency' }, { code: 'OPD', name: 'Outpatients' }];
assert(hrRaiseDepartments(org, []).map((d) => d.code).join(',') === 'ED,OPD', 'no requisitions or plans yet: every hospital department is offered');
assert(hrRaiseDepartments([], [{ code: 'ICU', name: 'ICU' }]).map((d) => d.code).join(',') === 'ICU', 'department list not loaded: fall back to the ones already in use');
assert(hrRaiseDepartments(org, [{ code: 'ICU', name: 'ICU' }, { code: 'ED', name: 'Emergency' }]).map((d) => d.code).join(',') === 'ED,OPD',
  'hospital list wins when loaded (no duplicates)');

/* ---------- H1: needs attention ---------- */
const at = hrAttention({ credentialsExpired: 2, credentialsExpiring: 3, loginsWithoutWorker: 20, noDepartment: 9, interim: ['Neha Kapoor'] }, ALL);
assert(at.map((x) => x.tone).join(',') === 'red,amber,amber,amber,amber', 'attention: expired credentials (red); expiring credentials, unlinked logins, no department, interim admin (amber)');
assert(at[0].text === '2 credentials expired' && at[1].text === '3 credentials expire within 30 days' && at[2].text === '20 logins without a worker record'
  && at[3].text === '9 workers without a department' && at[4].text === 'Interim HR admin: Neha Kapoor', 'attention wording');
assert(at[0].go.tab === 'credentials' && at[0].go.filter === 'EXPIRED' && at[1].go.filter === 'EXPIRING_SOON' && at[2].go.tab === 'overview' && at[3].go.tab === 'directory' && at[3].go.filter === 'nodept' && at[4].go.tab === 'authority',
  'each attention item opens the right section and filter');
assert(hrAttention({ credentialsExpired: 2, credentialsExpiring: 0, loginsWithoutWorker: 0, noDepartment: 1, interim: ['A'] }, FINANCE).length === 0, 'items for sections the person cannot open are left out');
assert(hrAttention({ credentialsExpired: 0, credentialsExpiring: 0, loginsWithoutWorker: 0, noDepartment: 0, interim: [] }, ALL).length === 0, 'nothing wrong: no chip');

/* ---------- §30.10 backend integration: nothing assumed, actions follow the server ---------- */
{
  const { hrToday, hrCanActIn, hrCredentialFilter } = r;
  assert(/^\d{4}-\d{2}-\d{2}$/.test(hrToday()) && hrToday() === new Date().toLocaleDateString('en-CA'), 'today is the local date, not UTC');
  assert(hrCanActIn(['hr.manage_attendance'], 'hr.manage_attendance', [], 'ICU') && hrCanActIn([], 'hr.manage_attendance', ['ICU'], 'ICU')
    && !hrCanActIn([], 'hr.manage_attendance', ['ICU'], 'OPD') && !hrCanActIn(undefined, 'x', undefined, 'ICU'),
    "acting needs the capability or (department admin) the row's own department");
  assert(hrCredentialFilter('EXPIRING_SOON').pill === 'EXPIRING_SOON' && hrCredentialFilter('EXPIRING_SOON').tab === 'MATRIX', 'expiring-credentials attention opens the expiring chip');
  const { readFileSync } = await import('node:fs');
  const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const pay = src('pages/hr/PayrollManagementView.tsx');
  assert(!pay.includes("basicPay: '35000.00'") && !pay.includes("tdsMonthlyAmount: '500.00'") && pay.includes('pfApplicable: null'), 'a new salary starts blank, statutory choices unset');
  const appr = src('pages/hr/AppraisalTrainingAnalyticsView.tsx');
  assert(!appr.includes("'4.0'") && !appr.includes("'85.0'") && !appr.includes('Hospital Simulation Lab'), 'no assumed rating, scores or venue');
  const rec = src('pages/hr/RecruitmentWorkspaceView.tsx');
  assert(!rec.includes("useState<InterviewRecommendation>('RECOMMEND_HIRE')") && !rec.includes('setIvRating(4)') && rec.includes('canWorkOn('),
    'interview starts blank; candidacy actions follow the server');
  const ex = src('pages/hr/ExitClearanceView.tsx');
  assert(!ex.includes("status: c.status === 'PENDING' ? 'CLEARED'") && !ex.includes("initiationType: 'RESIGNATION' as"), 'exit and clearance decisions are chosen');
  const att = src('pages/hr/AttendanceTrackingView.tsx');
  assert(att.includes('key: r.workerId') && !att.includes('toISOString().slice(0, 10)'), 'attendance rows keyed by worker (unmarked days have no record); local date');
  const ws = src('pages/hr/HrWorkspace.tsx');
  assert(ws.includes('ask.canDecide') && ws.includes('myDepartments={ov?.myDepartments}'), 'joining decisions only for those who may decide; department scope passed down');
}

/* ---------- Step 19 B1 (13 Dec 2026): HR approves a self-asked request with department, role (and licence) ---------- */
{
  const { readFileSync } = await import('node:fs');
  const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const ws = src('pages/hr/HrWorkspace.tsx');
  assert(/<SelfJoinChoice /.test(ws) && /choices=\{selectedReq\.selfRoles\}/.test(ws) && /selfPickReady\(/.test(ws), 'HR joining dialog asks for department and role for a self-asked request');
  const svc = src('services/hrService.ts');
  assert(/departmentCode: choice\.departmentCode, role: choice\.role, licenseNumber: choice\.licenseNumber/.test(svc), 'HR service sends the chosen department, role and licence');
}

console.log('\nhr redesign OK');
