// HR · new look (docs/HEALTHRAY_GAP.md section 24, phase H1): six rail pages in place of the 12-item sidebar (Overview,
// Workforce, Time & leave, Compliance & growth, Payroll, HR authority), built from the sections the server lets this
// person open (`mySections`, apps/hr/access.py sections()); the old menu pages sit under each as sub-tabs with the old
// counts. Also the role's one main button, the "Today's HR work" rows on the home page and the "needs attention" items.
// Pure rules, no React.

export type HrPage = 'overview' | 'workforce' | 'time' | 'compliance' | 'payroll' | 'authority';
/** Rail order. */
export const HR_PAGES: HrPage[] = ['overview', 'workforce', 'time', 'compliance', 'payroll', 'authority'];

export const HR_PAGE_TITLE: Record<HrPage, string> = {
  overview: 'Overview',
  workforce: 'Workforce',
  time: 'Time & leave',
  compliance: 'Compliance & growth',
  payroll: 'Payroll',
  authority: 'HR authority',
};

export const HR_PAGE_DESCRIPTION: Record<HrPage, string> = {
  overview: 'What waits for you today across HR, and the headcount at a glance.',
  workforce: 'The employee master, hiring, joining, posting requests and exits.',
  time: 'Attendance sheets, corrections and shifts; leave requests, holidays and balances.',
  compliance: 'Statutory credentials and their renewals; appraisals, training and workforce analytics.',
  payroll: 'Monthly payroll runs and salary structures. Payroll is approved by Accounts.',
  authority: 'Who holds HR authority, interim grants and handover.',
};

/** The old menu pages (tab values) under each rail page, in today's order. Labels as in the old menu. */
const SECTIONS: Record<HrPage, { key: string; label: string }[]> = {
  overview: [{ key: 'overview', label: 'Overview' }],
  workforce: [
    { key: 'directory', label: 'Employee master' },
    { key: 'recruitment', label: 'Recruitment' },
    { key: 'onboarding', label: 'Onboarding & joining' },
    { key: 'postings', label: 'Posting requests' },
    { key: 'exits', label: 'Exit & clearances' },
  ],
  time: [{ key: 'attendance', label: 'Attendance' }, { key: 'leave', label: 'Leave & holidays' }],
  compliance: [{ key: 'credentials', label: 'Credentials & compliance' }, { key: 'appraisals', label: 'Appraisals & training' }],
  payroll: [{ key: 'payroll', label: 'Payroll' }],
  authority: [{ key: 'authority', label: 'HR authority & handover' }],
};

const allowed = (page: HrPage, mySections: string[]) =>
  SECTIONS[page].filter((s) => s.key === 'overview' || mySections.includes(s.key));

/** Rail pages this person may open: the overview always, others when any of their sections is open to them. */
export const hrPages = (mySections: string[]): HrPage[] => HR_PAGES.filter((p) => allowed(p, mySections).length > 0);

/** The rail page an old page belongs to; anything unknown opens the overview. */
/** A section's name as on its sub-tab; anything unknown is the overview. */
export const hrSectionLabel = (tab: string): string =>
  SECTIONS[hrPageOf(tab)].find((s) => s.key === tab)?.label || 'Overview';

export const hrPageOf = (tab: string): HrPage => HR_PAGES.find((p) => SECTIONS[p].some((s) => s.key === tab)) || 'overview';

/** The section a rail page opens on: the first one this person may open. */
export const hrFirstTab = (page: HrPage, mySections: string[]): string => (allowed(page, mySections)[0] || SECTIONS[page][0]).key;

/** The old menu's count and red flag per page (tab value). */
export type HrTodo = Partial<Record<string, { count?: number; alert?: boolean }>>;
type SubTab = { key: string; label: string; count?: number; alert?: boolean };

const withCounts = (page: HrPage, mySections: string[], t: HrTodo): SubTab[] =>
  allowed(page, mySections).map((s) => {
    const c = t[s.key];
    const out: SubTab = { ...s };
    if (c?.count) out.count = c.count;
    if (c?.alert) out.alert = true;
    return out;
  });

/** Sub-tabs for a rail page (only when more than one of its sections is open to this person), with the old counts. */
export const hrSubTabs = (page: HrPage, mySections: string[], t: HrTodo): SubTab[] => {
  const tabs = withCounts(page, mySections, t);
  return tabs.length < 2 ? [] : tabs;
};

/** Count on a rail page: its open sections' counts added up, red when any is red. Nothing when nothing shows. */
export const hrPageCount = (page: HrPage, mySections: string[], t: HrTodo): { count?: number; alert?: boolean } => {
  const tabs = withCounts(page, mySections, t);
  const count = tabs.reduce((sum, s) => sum + (s.count || 0), 0);
  return count ? { count, alert: tabs.some((s) => !!s.alert) } : {};
};

/** The header's one main button for this role; null when the role has none or its section is not open. */
export interface HrMainAction { key: string; label: string; tab: string; filter?: string }
export const hrMainAction = (role: string, mySections: string[], caps: string[]): HrMainAction | null => {
  const open = (tab: string) => mySections.includes(tab);
  switch (role) {
    case 'HR_ADMIN':
    case 'HR_EXECUTIVE':
      return open('directory') && caps.includes('hr.edit_general') ? { key: 'addWorker', label: 'Add worker', tab: 'directory' } : null;
    case 'PAYROLL_OFFICER':
      return open('payroll') && caps.includes('hr.run_payroll') ? { key: 'runPayroll', label: 'Run payroll', tab: 'payroll', filter: 'run' } : null;
    case 'FINANCE_CONTROLLER':
    case 'CFO':
      return open('payroll') && caps.includes('hr.approve_payroll') ? { key: 'approvePayroll', label: 'Payroll approvals', tab: 'payroll', filter: 'REVIEWED' } : null;
    case 'HOSPITAL_ADMIN':
      return open('recruitment') && caps.includes('hr.approve_headcount')
        ? { key: 'headcount', label: 'Headcount approvals', tab: 'recruitment', filter: 'PENDING_APPROVAL' } : null;
    case 'DEPARTMENT_ADMIN':
      return open('attendance') ? { key: 'attendance', label: 'Attendance', tab: 'attendance' } : null;
    default:
      return null;
  }
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Counts for the home page's work table, from the existing list calls. */
export interface HrWorkCounts {
  drafts: number; joining: number; leaveEscalations: number; corrections: number; credentialsToVerify: number;
  credentialsExpired: number; payrollToApprove: number; requisitionsToSanction: number; postingsWaiting: number; exitsInClearance: number;
}
export interface HrWorkRow { key: string; tone: 'red' | 'amber' | 'blue'; status: string; count: number; label: string; go: { tab: string; filter?: string } }

/** "Today's HR work": one row per kind of waiting work this person can act on (section open and, where the work is a
 *  decision, the right to make it), left out at zero. Expired credentials first. */
export const hrWorkRows = (c: HrWorkCounts, mySections: string[], caps: string[]): HrWorkRow[] => {
  const can = (tab: string, cap?: string) => mySections.includes(tab) && (!cap || caps.includes(cap));
  const rows: (Omit<HrWorkRow, 'count' | 'status'> & { n: number; ok: boolean })[] = [
    { key: 'credExpired', n: c.credentialsExpired, ok: can('credentials'), tone: 'red', label: plural(c.credentialsExpired, 'credential expired', 'credentials expired'), go: { tab: 'credentials', filter: 'EXPIRED' } },
    { key: 'drafts', n: c.drafts, ok: can('directory', 'hr.confirm_record'), tone: 'amber', label: plural(c.drafts, 'draft worker record to confirm', 'draft worker records to confirm'), go: { tab: 'directory', filter: 'draft' } },
    { key: 'joining', n: c.joining, ok: can('onboarding', 'hr.manage_onboarding'), tone: 'amber', label: plural(c.joining, 'joining request to review', 'joining requests to review'), go: { tab: 'onboarding', filter: 'requests' } },
    { key: 'leave', n: c.leaveEscalations, ok: can('leave', 'hr.manage_leave'), tone: 'amber', label: plural(c.leaveEscalations, 'leave request to decide', 'leave requests to decide'), go: { tab: 'leave' } },
    { key: 'corrections', n: c.corrections, ok: can('attendance', 'hr.manage_attendance'), tone: 'amber', label: plural(c.corrections, 'attendance correction to review', 'attendance corrections to review'), go: { tab: 'attendance', filter: 'corrections' } },
    { key: 'credVerify', n: c.credentialsToVerify, ok: can('credentials', 'hr.verify_credentials'), tone: 'amber', label: plural(c.credentialsToVerify, 'credential to verify', 'credentials to verify'), go: { tab: 'credentials', filter: 'PENDING_VERIFICATION' } },
    { key: 'requisitions', n: c.requisitionsToSanction, ok: can('recruitment', 'hr.approve_headcount'), tone: 'amber', label: plural(c.requisitionsToSanction, 'requisition awaiting sanction', 'requisitions awaiting sanction'), go: { tab: 'recruitment', filter: 'PENDING_APPROVAL' } },
    { key: 'payroll', n: c.payrollToApprove, ok: can('payroll', 'hr.approve_payroll'), tone: 'amber', label: plural(c.payrollToApprove, 'payroll run to approve', 'payroll runs to approve'), go: { tab: 'payroll', filter: 'REVIEWED' } },
    { key: 'postings', n: c.postingsWaiting, ok: can('postings'), tone: 'blue', label: plural(c.postingsWaiting, 'posting request waiting', 'posting requests waiting'), go: { tab: 'postings', filter: 'waiting' } },
    { key: 'exits', n: c.exitsInClearance, ok: can('exits', 'hr.manage_exits'), tone: 'blue', label: plural(c.exitsInClearance, 'exit in clearance', 'exits in clearance'), go: { tab: 'exits' } },
  ];
  return rows.filter((r) => r.ok && r.n > 0).map(({ key, tone, label, go, n }) => ({ key, tone, status: STATUS_WORD[key] || 'To do', count: n, label, go }));
};
/** The status word on a work row: expired, a decision for this person (to do), or waiting on someone else. */
const STATUS_WORD: Record<string, string> = { credExpired: 'Expired', postings: 'Waiting', exits: 'In clearance' };

/** Rail and sub-tab counts from the work rows: what waits per section, red when something has expired. */
export const hrTodoFromRows = (rows: HrWorkRow[]): HrTodo => {
  const t: HrTodo = {};
  for (const r of rows) {
    const c = t[r.go.tab] || {};
    c.count = (c.count || 0) + r.count;
    if (r.tone === 'red') c.alert = true;
    t[r.go.tab] = c;
  }
  return t;
};

export interface HrAttentionItem {
  key: string;
  tone: 'red' | 'amber';
  text: string;
  go: { tab: string; filter?: string };
}

/** The header's "needs attention" chip: expired credentials (red), then credentials expiring soon, logins with no
 *  worker record, workers with no department and an interim HR admin in charge (amber). Only for sections this person
 *  may open (logins without a worker record show on the overview, so they need the employee master). */
export const hrAttention = (t: {
  credentialsExpired: number; credentialsExpiring: number; loginsWithoutWorker: number; noDepartment: number; interim: string[];
}, mySections: string[]): HrAttentionItem[] => {
  const open = (tab: string) => mySections.includes(tab);
  const items: HrAttentionItem[] = [];
  if (t.credentialsExpired && open('credentials'))
    items.push({ key: 'credExpired', tone: 'red', text: plural(t.credentialsExpired, 'credential expired', 'credentials expired'), go: { tab: 'credentials', filter: 'EXPIRED' } });
  if (t.credentialsExpiring && open('credentials'))
    items.push({ key: 'credExpiring', tone: 'amber', text: `${plural(t.credentialsExpiring, 'credential expires', 'credentials expire')} within 30 days`, go: { tab: 'credentials', filter: 'EXPIRING_SOON' } });
  if (t.loginsWithoutWorker && open('directory'))
    items.push({ key: 'unlinked', tone: 'amber', text: `${plural(t.loginsWithoutWorker, 'login', 'logins')} without a worker record`, go: { tab: 'overview' } });
  if (t.noDepartment && open('directory'))
    items.push({ key: 'nodept', tone: 'amber', text: `${plural(t.noDepartment, 'worker', 'workers')} without a department`, go: { tab: 'directory', filter: 'nodept' } });
  if (t.interim.length && open('authority'))
    items.push({ key: 'interim', tone: 'amber', text: `Interim HR admin: ${t.interim.join(', ')}`, go: { tab: 'authority', filter: 'interim' } });
  return items;
};

/** Pill colour per tone (the HMS status table). */
const TONE_STATE: Record<string, 'neutral' | 'done' | 'waiting' | 'danger' | 'new' | 'occupied' | 'blocked'> = {
  gray: 'neutral', green: 'done', amber: 'waiting', red: 'danger', blue: 'new', dark: 'occupied', orange: 'blocked',
};
/** Short forms that stay in capitals. */
const KEEP = new Set(['HR', 'ID', 'PAN', 'UAN', 'ESI', 'PF', 'ICU', 'OPD', 'IPD', 'OT', 'ED', 'CME', 'BLS', 'ACLS', 'NOC', 'GL', 'LOP', 'CTC', 'TDS', 'MBBS', 'MD']);

/** The new look's status pill for an old badge word: sentence case ("TO CONFIRM" → "To confirm"), short forms kept
 *  ("PAN CARD" → "PAN card"). Text already in mixed case (server labels, dates) is kept as sent. */
export const hrTag = (tone: string, text: string): { label: string; state: 'neutral' | 'done' | 'waiting' | 'danger' | 'new' | 'occupied' | 'blocked' } => {
  const state = TONE_STATE[tone] || 'neutral';
  const t = (text || '').replace(/_/g, ' ');
  if (/[a-z]/.test(t)) return { label: t, state };
  let first = true;
  const label = t.replace(/[A-Za-z]+/g, (w) => {
    const out = KEEP.has(w) ? w : first ? w.charAt(0) + w.slice(1).toLowerCase() : w.toLowerCase();
    first = false;
    return out;
  });
  return { label, state };
};

/** A Title Case label from the server ("Pending Headcount Sanction") in sentence case ("Pending headcount sanction");
 *  short forms in capitals stay ("HR policy"). */
export const hrSentence = (text: string): string => {
  let first = true;
  return (text || '').replace(/[A-Za-z]+/g, (w) => {
    const out = first || (w.length > 1 && w === w.toUpperCase()) ? w : w.toLowerCase();
    first = false;
    return out;
  });
};

/** Candidate stages grouped into the pipeline's filter chips. */
export const HR_STAGE_GROUPS: { key: string; label: string; stages: string[] }[] = [
  { key: 'screening', label: 'Screening', stages: ['APPLIED', 'SHORTLISTED'] },
  { key: 'interview', label: 'Interview', stages: ['INTERVIEW_SCHEDULED', 'INTERVIEW_PASSED'] },
  { key: 'offer', label: 'Offer', stages: ['OFFER_EXTENDED', 'OFFER_ACCEPTED'] },
  { key: 'joined', label: 'Joined', stages: ['JOINED'] },
  { key: 'closed', label: 'Closed', stages: ['REJECTED', 'WITHDRAWN'] },
];
export const hrStageGroup = (stage: string): string => HR_STAGE_GROUPS.find((g) => g.stages.includes(stage))?.key || 'screening';

/** Daily attendance statuses, in the order of the old status filter. */
export const HR_ATTENDANCE_STATUSES = ['NOT_MARKED', 'PRESENT', 'LATE', 'HALF_DAY', 'ABSENT', 'ON_LEAVE', 'OFF', 'HOLIDAY', 'MISSED_CHECKOUT'];
/** Today as yyyy-mm-dd in the hospital's local time (toISOString is UTC: before 05:30 IST it gives yesterday). */
export const hrToday = (): string => new Date().toLocaleDateString('en-CA');
/** Whether this person may act on a row of a department: the HR capability, or (Department Admin) their own department. */
export const hrCanActIn = (caps: string[] | undefined, cap: string, myDepartments: string[] | undefined, departmentCode?: string): boolean =>
  !!caps?.includes(cap) || (!!departmentCode && !!myDepartments?.includes(departmentCode));
/** Pill tone for an attendance status. */
export const hrAttendanceTone = (status: string): 'green' | 'amber' | 'red' | 'blue' | 'gray' =>
  (({ PRESENT: 'green', LATE: 'amber', HALF_DAY: 'amber', ABSENT: 'red', ON_LEAVE: 'blue' } as const)[status as 'PRESENT'] || 'gray');

/** Credentials (H6): where a ?f= from "Today's HR work" opens: the verification queue, or the matrix on a chip. */
export const hrCredentialFilter = (f?: string): { tab: 'MATRIX' | 'QUEUE'; pill: string } =>
  f === 'PENDING_VERIFICATION' ? { tab: 'QUEUE', pill: 'ALL' } : { tab: 'MATRIX', pill: f === 'EXPIRED' || f === 'EXPIRING_SOON' ? f : 'ALL' };
/** A staff member's compliance as a pill. */
export const hrComplianceTag = (status: string): { tone: 'green' | 'amber' | 'red'; label: string } =>
  status === 'COMPLIANT' ? { tone: 'green', label: 'Compliant' } : status === 'EXPIRING_SOON' ? { tone: 'amber', label: 'Expiring soon' } : { tone: 'red', label: 'Non-compliant' };
/** Exit stages, in lifecycle order. */
export const HR_EXIT_STATUSES = ['INITIATED', 'NOTICE_PERIOD', 'CLEARANCE_PENDING', 'CLEARANCE_COMPLETED', 'REVOKED_AND_CLOSED', 'WITHDRAWN'];
const EXIT_STAGE: Record<string, { tone: 'blue' | 'amber' | 'green' | 'gray'; label: string }> = {
  INITIATED: { tone: 'blue', label: 'Initiated' },
  NOTICE_PERIOD: { tone: 'amber', label: 'Notice period' },
  CLEARANCE_PENDING: { tone: 'amber', label: 'In clearance' },
  CLEARANCE_COMPLETED: { tone: 'green', label: 'Ready to revoke' },
  REVOKED_AND_CLOSED: { tone: 'gray', label: 'Closed' },
  WITHDRAWN: { tone: 'gray', label: 'Withdrawn' },
};
/** Short word and tone for an exit stage (unknown: as sent, gray). */
export const hrExitStage = (status: string): { tone: 'blue' | 'amber' | 'green' | 'gray'; label: string } => EXIT_STAGE[status] || { tone: 'gray', label: status };

/** Payroll (H7): run stages in order, with plain words in place of maker / checker / GL jargon. */
export const HR_PAYROLL_STATUSES = ['DRAFT', 'REVIEWED', 'FINANCE_APPROVED', 'POSTED_TO_GL', 'PAID', 'REVERSED'];
const PAYROLL_STAGE: Record<string, { tone: 'blue' | 'amber' | 'green' | 'gray'; label: string }> = {
  DRAFT: { tone: 'blue', label: 'Draft' },
  REVIEWED: { tone: 'amber', label: 'Checked, waiting for approval' },
  FINANCE_APPROVED: { tone: 'green', label: 'Sent to Accounts' },
  POSTED_TO_GL: { tone: 'green', label: 'Posted to the ledger' },
  PAID: { tone: 'green', label: 'Paid' },
  REVERSED: { tone: 'gray', label: 'Reversed' },
};
export const hrPayrollStage = (status: string): { tone: 'blue' | 'amber' | 'green' | 'gray'; label: string } => PAYROLL_STAGE[status] || { tone: 'gray', label: status };
/** "Payroll approvals" (?f=REVIEWED) opens the runs waiting for approval; otherwise all runs. */
export const hrPayrollPill = (f?: string) => (f === 'REVIEWED' ? 'REVIEWED' : 'all');
/** What a run offers this person, as the server allows: mark a draft checked (prepare or approve right); approve and send
 * to Accounts (approve right, draft or checked). The person who prepared the run may not approve it: the button shows,
 * blocked, with the reason. */
export const hrPayrollActions = (run: { status: string; preparedById: string | null }, caps: string[], me?: string | null) => {
  const check = run.status === 'DRAFT' && (caps.includes('hr.run_payroll') || caps.includes('hr.approve_payroll'));
  const approve = (run.status === 'DRAFT' || run.status === 'REVIEWED') && caps.includes('hr.approve_payroll');
  const approveBlocked = approve && !!me && run.preparedById === me ? 'You prepared this run, so someone else must approve it.' : null;
  return { check, approve, approveBlocked };
};

/* ---------- H8: appraisals, training, analytics, HR authority ---------- */
export type HrGrowthTab = 'analytics' | 'appraisals' | 'sessions' | 'programmes';
/** Chips on Appraisals & training, each only with a capability the server checks for it (capabilities not loaded: all). */
export const hrGrowthTabs = (caps?: string[]): HrGrowthTab[] => {
  if (!caps) return ['analytics', 'appraisals', 'sessions', 'programmes'];
  const has = (...k: string[]) => k.some((c) => caps.includes(c));
  return [
    ...(has('hr.view_analytics') ? ['analytics' as const] : []),
    ...(has('hr.view_appraisals', 'hr.manage_appraisals') ? ['appraisals' as const] : []),
    ...(has('hr.view_training', 'hr.manage_training') ? ['sessions' as const, 'programmes' as const] : []),
  ];
};
/** ?f= opens its chip; anything else the first chip. */
export const hrGrowthFilter = (f: string | undefined, tabs: HrGrowthTab[]): HrGrowthTab => (tabs.find((t) => t === f) || tabs[0]);
export const HR_APPRAISAL_STATUSES = ['PENDING_SELF', 'SUBMITTED_SELF', 'REVIEWED', 'FINALIZED'];
const APPRAISAL_STAGE: Record<string, { tone: 'blue' | 'amber' | 'green' | 'gray'; label: string }> = {
  PENDING_SELF: { tone: 'amber', label: 'Waiting for self-review' },
  SUBMITTED_SELF: { tone: 'blue', label: 'Waiting for manager review' },
  REVIEWED: { tone: 'amber', label: 'Ready to sign off' },
  FINALIZED: { tone: 'green', label: 'Signed off' },
};
export const hrAppraisalStage = (status: string): { tone: 'blue' | 'amber' | 'green' | 'gray'; label: string } => APPRAISAL_STAGE[status] || { tone: 'gray', label: status };
const CYCLE_STAGE: Record<string, string> = {
  DRAFT: 'Draft', ACTIVE: 'Self-review open', MANAGER_REVIEW: 'Manager review open', NORMALIZATION: 'Committee review', CLOSED: 'Closed',
};
export const hrCycleStage = (status: string): string => CYCLE_STAGE[status] || status;
/** An HR authority grant: ended, interim (an interim HR admin) or active. */
export const hrGrantState = (g: { endedAt: string | null; interim: boolean }): { key: 'active' | 'interim' | 'ended'; tone: 'green' | 'amber' | 'gray'; label: string } =>
  g.endedAt ? { key: 'ended', tone: 'gray', label: 'Ended' } : g.interim ? { key: 'interim', tone: 'amber', label: 'Interim' } : { key: 'active', tone: 'green', label: 'Active' };
/** The interim-admin attention chip (?f=interim) opens the interim grants; otherwise the active ones. */
export const hrGrantPill = (f?: string): 'interim' | 'active' => (f === 'interim' ? 'interim' : 'active');

/* ---------- Fix: Raise requisition department list ---------- */
/** Departments offered when raising a requisition: every hospital department (the server accepts any for HR and checks a
 *  department admin's own); until that list loads, the ones already in use by requisitions and plans. */
export const hrRaiseDepartments = (org: { code: string; name: string }[], inUse: { code: string; name: string }[]) => (org.length ? org : inUse);
