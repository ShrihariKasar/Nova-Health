// Hospital Admin workspace data — maps the server's admin overview into the shape the screens read (HMS bible 19.9).
import api from './api';

export interface AdminDeptRow {
  id: string;
  code: string;
  name: string;
  type: string;
  active: boolean;
  head: string;
  assignedStaff: number;
  /** doctor-access Phase 3: what a person can be posted here as, and which roles may hold each job */
  jobs: DepartmentJob[];
  /** A template department: the roles switched on (Add staff offers only these); null for a built-in department */
  roles: string[] | null;
}

export interface DepartmentJob { job: string; label: string; roles: string[] }

export interface AdminActivity {
  id: string;
  action: string;
  entity: string;
  entityId: string;
  by: string;
  byRole: string;
  at: string;
  details: Record<string, unknown>;
}

/** null on a block means that department's figures couldn't be read — show "—", never 0. */
export interface AdminOverview {
  date: string;
  generatedAt: string;
  patients: { total: number; registeredToday: number } | null;
  opd: { visitsToday: number; completed: number; inQueue: number; noShowOrCancelled: number } | null;
  billing: { paymentsToday: number; collectedToday: number; unpaidInvoices: number } | null;
  lab: { ordersToday: number; awaitingSignoff: number; criticalUnacknowledged: number } | null;
  pharmacy: { dispensedToday: number; openOrders: number } | null;
  ipd: {
    admittedNow: number; inTheatreOrRecovery: number; dischargeInProgress: number; admittedToday: number; dischargedToday: number;
    referralsWaiting: number; gateOverrides7d: number;
  } | null;
  ot: {
    requestsWaiting: number; onListToday: number; inTheatreNow: number; inRecovery: number; lateStarts: number; cancelledToday: number;
    emergencyTheatreReleased: number;
  } | null;
  /** Workforce status only: no salary figures reach the Hospital Admin. */
  hr: {
    onLeaveToday: number; leaveRequestsWaiting: number; joiningRequestsWaiting: number; exitsInProgress: number;
    presentToday: number; absentToday: number; missedCheckout: number; payrollStatus: string | null;
  } | null;
  radiology: { orderedToday: number; waitingScan: number; waitingReport: number; reportedToday: number; criticalToday: number } | null;
  auditors: { auditor: string; email: string; engagement: string; until: string; grantedBy: string }[];
  clinics: { code: string; name: string; active: boolean; surgical: boolean; visitsToday: number; done: number; staff: number; pricesWaiting: number }[];
  emergency: {
    openNow: number; waitingDoctor: number; breachesNow: number; bedsFree: number; bedsTotal: number; awaitingBed: number;
    mlcPending: number; arrivalsToday: number; admittedToday: number; deathsToday: number; doorToDoctorMedian: number | null;
    divert: { reason: string; since: string } | null; massCasualty: { code: string; title: string; registered: number; stillInEd: number } | null;
  } | null;
  reception: { registeredToday: number; appointmentsToday: number; waiting: number; cancelled: number } | null;
  accounts: {
    journalsWaiting: number; billsOverdue: number; billsOverdueAmount: number; billsDue7d: number; billsDue7dAmount: number;
    receivablesOutstanding: number; receivables90Plus: number; exceptionsOpen: number; exceptionsCritical: number;
    lastMonth: string; lastMonthStatus: string;
  } | null;
  inventory: {
    stockValue: number; batches: number; expiredBatches: number; expiredValue: number; expiring90d: number; belowMinimum: number;
    openPurchaseOrders: number; latePurchaseOrders: number; requisitionsWaiting: number;
  } | null;
  beds: { total: number; occupied: number; available: number; reserved: number; maintenance: number } | null;
  staff: {
    activeAccounts: number;
    inactiveAccounts: number;
    departmentAssignments: number;
    byRole: { role: string; label: string; count: number }[];
  } | null;
  departments: AdminDeptRow[];
  recentActivity: AdminActivity[];
}

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const num = (v: unknown) => (typeof v === 'number' ? v : Number(v ?? 0) || 0);

export const mapOverview = (d: Raw): AdminOverview => ({
  date: String(d.date || ''),
  generatedAt: String(d.generated_at || ''),
  patients: d.patients ? { total: num(d.patients.total), registeredToday: num(d.patients.registered_today) } : null,
  opd: d.opd
    ? { visitsToday: num(d.opd.visits_today), completed: num(d.opd.completed), inQueue: num(d.opd.in_queue), noShowOrCancelled: num(d.opd.no_show_or_cancelled) }
    : null,
  billing: d.billing
    ? { paymentsToday: num(d.billing.payments_today), collectedToday: num(d.billing.collected_today), unpaidInvoices: num(d.billing.unpaid_invoices) }
    : null,
  lab: d.lab
    ? { ordersToday: num(d.lab.orders_today), awaitingSignoff: num(d.lab.awaiting_signoff), criticalUnacknowledged: num(d.lab.critical_unacknowledged) }
    : null,
  pharmacy: d.pharmacy ? { dispensedToday: num(d.pharmacy.dispensed_today), openOrders: num(d.pharmacy.open_orders) } : null,
  ipd: d.ipd
    ? {
        admittedNow: num(d.ipd.admitted_now), inTheatreOrRecovery: num(d.ipd.in_theatre_or_recovery), dischargeInProgress: num(d.ipd.discharge_in_progress),
        admittedToday: num(d.ipd.admitted_today), dischargedToday: num(d.ipd.discharged_today), referralsWaiting: num(d.ipd.referrals_waiting),
        gateOverrides7d: num(d.ipd.gate_overrides_7d),
      }
    : null,
  ot: d.ot
    ? {
        requestsWaiting: num(d.ot.requests_waiting), onListToday: num(d.ot.on_list_today), inTheatreNow: num(d.ot.in_theatre_now),
        inRecovery: num(d.ot.in_recovery), lateStarts: num(d.ot.late_starts), cancelledToday: num(d.ot.cancelled_today),
        emergencyTheatreReleased: num(d.ot.emergency_theatre_released),
      }
    : null,
  hr: d.hr
    ? {
        onLeaveToday: num(d.hr.on_leave_today), leaveRequestsWaiting: num(d.hr.leave_requests_waiting), joiningRequestsWaiting: num(d.hr.joining_requests_waiting),
        exitsInProgress: num(d.hr.exits_in_progress), presentToday: num(d.hr.present_today), absentToday: num(d.hr.absent_today),
        missedCheckout: num(d.hr.missed_checkout), payrollStatus: d.hr.payroll_status || null,
      }
    : null,
  radiology: d.radiology
    ? {
        orderedToday: num(d.radiology.ordered_today), waitingScan: num(d.radiology.waiting_scan), waitingReport: num(d.radiology.waiting_report),
        reportedToday: num(d.radiology.reported_today), criticalToday: num(d.radiology.critical_today),
      }
    : null,
  auditors: (d.auditors || []).map((a: Raw) => ({ auditor: a.auditor, email: a.email, engagement: a.engagement, until: a.until, grantedBy: a.granted_by })),
  clinics: (d.clinics || []).map((c: Raw) => ({
    code: c.code, name: c.name, active: !!c.active, surgical: !!c.surgical, visitsToday: num(c.visits_today), done: num(c.done),
    staff: num(c.staff), pricesWaiting: num(c.prices_waiting),
  })),
  emergency: d.emergency
    ? {
        openNow: num(d.emergency.open_now), waitingDoctor: num(d.emergency.waiting_doctor), breachesNow: num(d.emergency.breaches_now),
        bedsFree: num(d.emergency.beds_free), bedsTotal: num(d.emergency.beds_total), awaitingBed: num(d.emergency.awaiting_bed),
        mlcPending: num(d.emergency.mlc_pending), arrivalsToday: num(d.emergency.arrivals_today), admittedToday: num(d.emergency.admitted_today),
        deathsToday: num(d.emergency.deaths_today),
        doorToDoctorMedian: d.emergency.door_to_doctor_median == null ? null : num(d.emergency.door_to_doctor_median),
        divert: d.emergency.divert ? { reason: String(d.emergency.divert.reason), since: String(d.emergency.divert.since) } : null,
        massCasualty: d.emergency.mass_casualty
          ? { code: String(d.emergency.mass_casualty.code), title: String(d.emergency.mass_casualty.title),
              registered: num(d.emergency.mass_casualty.registered), stillInEd: num(d.emergency.mass_casualty.still_in_ed) }
          : null,
      }
    : null,
  reception: d.reception
    ? { registeredToday: num(d.reception.registered_today), appointmentsToday: num(d.reception.appointments_today), waiting: num(d.reception.waiting), cancelled: num(d.reception.cancelled) }
    : null,
  accounts: d.accounts
    ? {
        journalsWaiting: num(d.accounts.journals_waiting), billsOverdue: num(d.accounts.bills_overdue), billsOverdueAmount: num(d.accounts.bills_overdue_amount),
        billsDue7d: num(d.accounts.bills_due_7d), billsDue7dAmount: num(d.accounts.bills_due_7d_amount),
        receivablesOutstanding: num(d.accounts.receivables_outstanding), receivables90Plus: num(d.accounts.receivables_90_plus),
        exceptionsOpen: num(d.accounts.exceptions_open), exceptionsCritical: num(d.accounts.exceptions_critical),
        lastMonth: String(d.accounts.last_month || ''), lastMonthStatus: String(d.accounts.last_month_status || 'open'),
      }
    : null,
  inventory: d.inventory
    ? {
        stockValue: num(d.inventory.stock_value), batches: num(d.inventory.batches), expiredBatches: num(d.inventory.expired_batches),
        expiredValue: num(d.inventory.expired_value), expiring90d: num(d.inventory.expiring_90d), belowMinimum: num(d.inventory.below_minimum),
        openPurchaseOrders: num(d.inventory.open_purchase_orders), latePurchaseOrders: num(d.inventory.late_purchase_orders),
        requisitionsWaiting: num(d.inventory.requisitions_waiting),
      }
    : null,
  beds: d.beds
    ? { total: num(d.beds.total), occupied: num(d.beds.occupied), available: num(d.beds.available), reserved: num(d.beds.reserved), maintenance: num(d.beds.maintenance) }
    : null,
  staff: d.staff
    ? {
        activeAccounts: num(d.staff.active_accounts),
        inactiveAccounts: num(d.staff.inactive_accounts),
        departmentAssignments: num(d.staff.department_assignments),
        byRole: (d.staff.by_role || []).map((r: Raw) => ({ role: String(r.role), label: String(r.label || r.role), count: num(r.count) })),
      }
    : null,
  departments: (d.departments || []).map((x: Raw) => ({
    id: String(x.id),
    code: String(x.code || ''),
    name: String(x.name || x.code || ''),
    type: String(x.type || ''),
    active: Boolean(x.active),
    head: String(x.head || ''),
    assignedStaff: num(x.assigned_staff),
    jobs: (x.jobs || []).map((j: Raw) => ({ job: String(j.job), label: String(j.label), roles: (j.roles || []).map(String) })),
    roles: Array.isArray(x.roles) ? x.roles.map(String) : null,
  })),
  recentActivity: (d.recent_activity || []).map((a: Raw) => ({
    id: String(a.id),
    action: String(a.action || ''),
    entity: String(a.entity || ''),
    entityId: String(a.entity_id || ''),
    by: String(a.by || 'System'),
    byRole: String(a.by_role || ''),
    at: String(a.at || ''),
    details: (a.details as Record<string, unknown>) || {},
  })),
});

export const hospitalAdminService = {
  async getOverview(): Promise<AdminOverview> {
    const res = await api.get('/organization/admin-overview');
    return mapOverview(res.data);
  },
};

// ---------------------------------------------------------------------------------------------
// Staff logins and department assignments (server records; Hospital Admin only)
// ---------------------------------------------------------------------------------------------

export interface StaffLogin {
  id: string;
  username: string;
  email: string;
  firstName: string;
  lastName: string;
  name: string;
  role: string;
  roleLabel: string;
  phone: string;
  active: boolean;
  mustChangePassword: boolean;
  lastLogin: string | null;
  joined: string;
  passwordChangedAt: string | null;
  departments: { code: string; name: string; since: string; assignedBy: string; job: string; jobLabel: string; jobOptions: { job: string; label: string }[] }[];
  doctorProfile: { licenseNumber: string; qualification: string; department: string; clinics: { code: string; name: string; fee: number }[] } | null;
  /** Doctor Assistant only (20 Nov 2026): the doctors they work for; ended links stay with active=false */
  assistsDoctors?: { doctorId: string; name: string; department: string; active: boolean; since: string }[];
}

export interface NewStaffInput {
  firstName: string;
  lastName: string;
  email: string;
  username?: string;
  role: string;
  phone?: string;
  licenseNumber?: string;
  qualification?: string;
  specialty?: string;
  /** Posts the new login to this department in the same step */
  department?: string;
}

const mapStaff = (s: Raw): StaffLogin => ({
  id: String(s.id),
  username: String(s.username || ''),
  email: String(s.email || ''),
  firstName: String(s.firstName || ''),
  lastName: String(s.lastName || ''),
  name: String(s.name || s.username || ''),
  role: String(s.role || ''),
  roleLabel: String(s.roleLabel || s.role || ''),
  phone: String(s.phone || ''),
  active: Boolean(s.active),
  mustChangePassword: Boolean(s.mustChangePassword),
  lastLogin: s.lastLogin ? String(s.lastLogin) : null,
  joined: String(s.joined || ''),
  passwordChangedAt: s.passwordChangedAt ? String(s.passwordChangedAt) : null,
  departments: (s.departments || []).map((d: Raw) => ({
    code: String(d.code),
    name: String(d.name || d.code),
    since: String(d.since || ''),
    assignedBy: String(d.assignedBy || ''),
    job: String(d.job || ''),
    jobLabel: String(d.jobLabel || ''),
    jobOptions: (d.jobOptions || []).map((o: Raw) => ({ job: String(o.job), label: String(o.label) })),
  })),
  assistsDoctors: Array.isArray(s.assistsDoctors)
    ? s.assistsDoctors.map((a: Raw) => ({ doctorId: String(a.doctorId), name: String(a.name || ''), department: String(a.department || ''), active: !!a.active, since: String(a.since || '') }))
    : undefined,
  doctorProfile: s.doctorProfile
    ? { licenseNumber: String(s.doctorProfile.licenseNumber || ''), qualification: String(s.doctorProfile.qualification || ''), department: String(s.doctorProfile.department || ''),
        clinics: (s.doctorProfile.clinics || []).map((c: Raw) => ({ code: String(c.code), name: String(c.name), fee: num(c.fee) })) }
    : null,
});

/** The server's refusal message, so the screen shows exactly why something was refused. */
export const serverError = (e: unknown, fallback: string) => {
  const d = (e as { response?: { data?: Record<string, unknown> } })?.response?.data;
  return (d && String(d.error || d.detail || '')) || fallback;
};

type StaffResult = { staff: StaffLogin; temporaryPassword?: string };
const mapResult = (d: Raw): StaffResult => ({ staff: mapStaff(d.staff), temporaryPassword: d.temporaryPassword ? String(d.temporaryPassword) : undefined });

export const staffService = {
  async list(): Promise<StaffLogin[]> {
    const res = await api.get('/organization/staff');
    return (res.data || []).map(mapStaff);
  },
  async create(input: NewStaffInput): Promise<StaffResult> {
    return mapResult((await api.post('/organization/staff', input)).data);
  },
  async update(id: string, changes: Partial<Pick<StaffLogin, 'firstName' | 'lastName' | 'email' | 'phone' | 'role'>>): Promise<StaffResult> {
    return mapResult((await api.patch(`/organization/staff/${id}`, changes)).data);
  },
  async action(id: string, action: 'deactivate' | 'reactivate' | 'reset-password', reason: string): Promise<StaffResult> {
    return mapResult((await api.post(`/organization/staff/${id}/${action}`, { reason })).data);
  },
  async assign(id: string, department: string, reason: string, job?: string): Promise<StaffResult> {
    return mapResult((await api.post(`/organization/staff/${id}/assign`, { department, reason, job: job || undefined })).data);
  },
  async setJob(id: string, department: string, job: string, reason: string): Promise<StaffResult> {
    return mapResult((await api.post(`/organization/staff/${id}/set-job`, { department, job, reason })).data);
  },
  async endAssignment(id: string, department: string, reason: string): Promise<StaffResult> {
    return mapResult((await api.post(`/organization/staff/${id}/end-assignment`, { department, reason })).data);
  },
  /** Link a Doctor Assistant to a doctor (the doctor's login id): opens that doctor's OPD desk and IPD round notes */
  async linkDoctor(id: string, doctor: string, reason: string): Promise<StaffResult> {
    return mapResult((await api.post(`/organization/staff/${id}/link-doctor`, { doctor, reason })).data);
  },
  async endDoctorLink(id: string, doctor: string, reason: string): Promise<StaffResult> {
    return mapResult((await api.post(`/organization/staff/${id}/end-doctor-link`, { doctor, reason })).data);
  },
};

// ---------------------------------------------------------------------------------------------
// Approvals inbox (hospital-admin plan, phase 1): every open request across departments, decided through each
// department's own rules on the server
// ---------------------------------------------------------------------------------------------

export interface ApprovalRow {
  kind: string;
  kindLabel: string;
  id: string;
  number: string;
  department: string;
  departmentName: string;
  title: string;
  amount: number | null;
  requestedBy: string | null;
  requestedAt: string | null;
  reason: string;
  level: string;
  escalated: boolean;
  why: string;
  overdue: boolean;
  canDecide: boolean;
  blocked: string;
  canReject: boolean;
  lines: { label: string; detail: string }[];
  note: string;
}

export interface ApprovalsInbox {
  rows: ApprovalRow[];
  unavailable: string[];
  counts: { escalated: number; department: number; overdue: number; all: number };
}

const mapApproval = (r: Raw): ApprovalRow => ({
  kind: r.kind, kindLabel: r.kind_label, id: r.id, number: r.number, department: r.department, departmentName: r.department_name,
  title: r.title, amount: r.amount == null ? null : Number(r.amount), requestedBy: r.requested_by || null, requestedAt: r.requested_at || null,
  reason: r.reason || '', level: r.level || '', escalated: !!r.escalated, why: r.why || '', overdue: !!r.overdue,
  canDecide: !!r.can_decide, blocked: r.blocked || '', canReject: !!r.can_reject, lines: r.lines || [], note: r.note || '',
});

export const approvalsService = {
  async inbox(): Promise<ApprovalsInbox> {
    const d = (await api.get('/organization/approvals')).data;
    return { rows: (d.rows || []).map(mapApproval), unavailable: d.unavailable || [], counts: d.counts };
  },
  async decide(row: ApprovalRow, approve: boolean, note: string): Promise<{ temporaryPassword: string | null; passwordHandover?: string }> {
    const d = (await api.post('/organization/approvals', { kind: row.kind, id: row.id, approve, note })).data;
    // finance and payroll logins: the HR Admin issues the password (Batch A Task 7)
    return { temporaryPassword: d.temporary_password || null, passwordHandover: d.passwordHandover };
  },
};

// ---------------------------------------------------------------------------------------------
// Departments on the server (hospital-admin plan, phase 3)
// ---------------------------------------------------------------------------------------------

export interface DeptAdmin { id: string; name: string; email: string; kind: string; since: string | null; removable: boolean }
export interface DeptRecord {
  id: string; code: string; name: string; type: string; active: boolean; head: string; room: string; floor: number;
  /** The head is one of the department's staff; headLinked false = an old typed name, not a person */
  headId: string | null; headLinked: boolean; people: { id: string; name: string; role: string }[]; linkedRooms: string[];
  /** A follow-up is allowed within this many days of an earlier visit in this department */
  followUpDays: number;
  admins: DeptAdmin[]; staffCount: number; staffByRole: { label: string; count: number }[];
  onDutyToday: number | null; onDutyByShift: Record<string, number>; waiting: number | null; workspace: string; createdAt: string;
  /** Set for a department created from the OPD-style template (organization/clinics.py). */
  clinic: DeptClinic | null;
}
export interface DeptClinic {
  surgical: boolean; description: string;
  roles: { role: string; label: string; count: number }[];
  rolesOff: string[]; labels: Record<string, string>;
  /** the department's own OPD prices and their Billing state (12 Nov 2026) */
  fees?: Record<'CONSULT' | 'FOLLOWUP' | 'TRIAGE', { price: string; status: string } | null>;
  services: Record<string, number>;   // {PENDING: n, APPROVED: n, REJECTED: n}
}
export interface DeptListing { departments: DeptRecord[]; adminCandidates: { id: string; name: string; email: string; departments: string[] }[]; types: string[] }
export interface DeptInput {
  code?: string; name?: string; type?: string; room?: string; floor?: number; head_id?: string; followUpDays?: number;
  /** bed-management Phase 7 (G1): a campus room; the server posts it to the department and takes room and floor from it */
  room_id?: string;
  // template departments only
  surgical?: boolean; description?: string; roleLabels?: Record<string, string>; rolesOff?: string[]; consultationFee?: string;
  followUpFee?: string; triageFee?: string;
  services?: { name: string; price: string }[];
}

const mapDept = (d: Raw): DeptRecord => ({
  id: d.id, code: d.code, name: d.name, type: d.type, active: !!d.active, head: d.head || '', room: d.room || '', floor: num(d.floor),
  headId: d.head_id || null, headLinked: !!d.head_linked, people: d.people || [], linkedRooms: d.linked_rooms || [],
  followUpDays: num(d.follow_up_days) || 15,
  admins: d.admins || [], staffCount: num(d.staff_count), staffByRole: d.staff_by_role || [],
  onDutyToday: d.on_duty_today == null ? null : num(d.on_duty_today), onDutyByShift: d.on_duty_by_shift || {},
  waiting: d.waiting == null ? null : num(d.waiting), workspace: d.workspace || '', createdAt: d.created_at,
  clinic: d.clinic ? { ...d.clinic, rolesOff: d.clinic.rolesOff || [], labels: d.clinic.labels || {} } : null,
});

const deptPost = async (body: Raw): Promise<DeptRecord> => mapDept((await api.post('/organization/departments/admin', body)).data);

export const departmentsService = {
  async list(): Promise<DeptListing> {
    const d = (await api.get('/organization/departments/admin')).data;
    return { departments: (d.departments || []).map(mapDept), adminCandidates: d.admin_candidates || [], types: d.types || [] };
  },
  create: (input: DeptInput) => deptPost({ action: 'create', ...input }),
  update: (id: string, input: DeptInput) => deptPost({ action: 'update', id, ...input }),
  setActive: (id: string, active: boolean, reason: string) => deptPost({ action: active ? 'reactivate' : 'deactivate', id, reason }),
  setAdmin: (id: string, userId: string, reason: string) => deptPost({ action: 'set-admin', id, user_id: userId, reason }),
  endAdmin: (id: string, userId: string, reason: string) => deptPost({ action: 'end-admin', id, user_id: userId, reason }),
  /** Template department: rename roles, switch surgical, describe (Hospital Admin). */
  updateClinic: (code: string, input: { surgical?: boolean; roleLabels?: Record<string, string>; rolesOff?: string[]; description?: string;
    consultationFee?: string; followUpFee?: string; triageFee?: string }) =>
    api.patch(`/organization/clinics/${code}`, input),
};

// ---------------------------------------------------------------------------------------------
// Staff board (hospital-admin plan, phase 4): every department's staff, today's duty, leave and credentials
// ---------------------------------------------------------------------------------------------

export interface BoardPerson {
  id: string; name: string; email: string; role: string; roleLabel: string; department: string; departmentName: string;
  shiftToday: string | null; onLeave: boolean; credential: { state: 'expired' | 'due' | 'ok'; kind: string; expiresOn: string; days: number } | null;
  phone: string; designation: string; lastLogin: string | null;
}
export interface BoardDept {
  code: string; name: string; exists: boolean; staff: number; onRoster: boolean; onDuty: Record<string, number> | null;
  minimum: Record<string, number>; gaps: { shift: string; have: number; need: number }[]; onLeave: number; leaveOpen: number; credentialsDue: number;
}
export interface StaffBoard {
  date: string; departments: BoardDept[]; people: BoardPerson[];
  counts: { staff: number; onLeaveToday: number; leaveOpen: number; credentialsExpired: number; credentialsDue: number; gaps: number; joining: number; notOnRoster: number };
}

export const staffBoardService = {
  async get(): Promise<StaffBoard> {
    const d = (await api.get('/organization/staff-board')).data;
    const c = d.counts || {};
    return {
      date: d.date,
      departments: (d.departments || []).map((x: Raw) => ({
        code: x.code, name: x.name, exists: !!x.exists, staff: num(x.staff), onRoster: !!x.on_roster, onDuty: x.on_duty || null,
        minimum: x.minimum || {}, gaps: x.gaps || [], onLeave: num(x.on_leave), leaveOpen: num(x.leave_open), credentialsDue: num(x.credentials_due),
      })),
      people: (d.people || []).map((p: Raw) => ({
        id: p.id, name: p.name, email: p.email, role: p.role, roleLabel: p.role_label, department: p.department, departmentName: p.department_name,
        shiftToday: p.shift_today || null, onLeave: !!p.on_leave, phone: p.phone || '', designation: p.designation || '', lastLogin: p.last_login || null,
        credential: p.credential ? { state: p.credential.state, kind: p.credential.kind, expiresOn: p.credential.expires_on, days: num(p.credential.days) } : null,
      })),
      counts: {
        staff: num(c.staff), onLeaveToday: num(c.on_leave_today), leaveOpen: num(c.leave_open), credentialsExpired: num(c.credentials_expired),
        credentialsDue: num(c.credentials_due), gaps: num(c.gaps), joining: num(c.joining), notOnRoster: num(c.not_on_roster),
      },
    };
  },
};
