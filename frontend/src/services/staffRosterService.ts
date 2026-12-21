// Staff & roster (shared by department admins): /organization/roster. Maps the server's shape to what the screens read.
import api from './api';
import type { StaffMember } from '../pages/admin/setup/organization/hospitalStaffStore';
import { RosterStaffRow, rosterStaffToMembers } from './staffRosterMap';
import { selfRolesFromServer } from '../components/staff/selfJoin';
import type { SelfJoinPick, SelfRoleChoice } from '../components/staff/selfJoin';

export { serverMessage } from './inventoryService';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any;

export interface RosterCredential { id: string; kind: string; number: string; expiresOn: string | null; daysLeft: number | null }
export interface RosterStaff {
  id: string; name: string; email: string; role: string; roleLabel: string; lastLogin: string | null; today: string | null;
  credentials: RosterCredential[];
  phone: string; employeeCode: string; designation: string; qualification: string; registrationNo: string; joiningDate: string | null;
  emergencyContact: string; defaultShift: string; workArea: string; onLeave: boolean; profilePct: number; missing: string[];
  next7: { day: string; code: string }[];
  /** Added to the department by its admin (can be removed here); otherwise they belong by their role. */
  posted: boolean;
}
export interface RosterCandidate { id: string; name: string; email: string; role: string; roleLabel: string }
export interface StaffProfileFields {
  phone?: string; employee_code?: string; designation?: string; qualification?: string; registration_no?: string; joining_date?: string | null;
  emergency_contact?: string; default_shift?: string; work_area?: string; on_leave?: boolean;
}
export interface RosterRequest {
  id: string; userId: string; user: string; kind: 'LEAVE' | 'SWAP'; start: string; end: string; swapWith: string | null; reason: string;
  status: string; raisedAt: string; decidedBy: string | null; decidedAt: string | null; decisionNote: string;
}
export interface JoiningRequest {
  id: string; department: string; departmentName: string; name: string; firstName: string; lastName: string; email: string; phone: string;
  role: string; roleLabel: string; designation: string; employeeCode: string; joiningDate: string | null; defaultShift: string; workArea: string;
  qualification: string; emergencyContact: string; licenseNumber: string; specialty: string; note: string; status: string; raisedBy: string | null; raisedAt: string;
  decidedBy: string | null; decidedAt: string | null; decisionNote: string; createdUserId: string | null;
  /** DEPT: raised by a department admin or HR; SELF: the person asked from the sign-in page (no department or role yet) */
  source: 'DEPT' | 'SELF';
  /** a waiting self-asked request: the departments and roles the approver may choose (Step 19), else empty */
  selfRoles: SelfRoleChoice[];
}
export interface JoiningForm {
  first_name: string; last_name: string; email: string; phone: string; role: string; designation: string; employee_code: string;
  joining_date: string | null; default_shift: string; work_area: string; qualification: string; emergency_contact: string; note: string;
  license_number?: string; specialty?: string;
}
export const mapJoining = (j: Raw): JoiningRequest => ({
  id: j.id, department: j.department, departmentName: j.department_name, name: j.name, firstName: j.first_name, lastName: j.last_name || '',
  email: j.email, phone: j.phone || '', role: j.role, roleLabel: j.role_label, designation: j.designation || '', employeeCode: j.employee_code || '',
  joiningDate: j.joining_date || null, defaultShift: j.default_shift || '', workArea: j.work_area || '', qualification: j.qualification || '',
  emergencyContact: j.emergency_contact || '', licenseNumber: j.license_number || '', specialty: j.specialty || '', note: j.note || '', status: j.status, raisedBy: j.raised_by || null, raisedAt: j.raised_at,
  decidedBy: j.decided_by || null, decidedAt: j.decided_at || null, decisionNote: j.decision_note || '', createdUserId: j.created_user_id || null,
  source: j.source === 'SELF' ? 'SELF' : 'DEPT',
  selfRoles: selfRolesFromServer(j.self_roles),
});
export interface RosterGap { day: string; shift: string; need: number; have: number }
export interface RosterOverview {
  department: string; departmentName: string; weekStart: string; days: string[]; shifts: string[]; minimum: Record<string, number>;
  published: boolean; publishedBy: string | null; publishedAt: string | null; staff: RosterStaff[];
  cells: Record<string, Record<string, string>>; gaps: RosterGap[]; requests: RosterRequest[]; canManage: boolean; me: string;
  joining: JoiningRequest[]; requestableRoles: { role: string; label: string }[];
}

export const SHIFT_LABEL: Record<string, string> = { M: 'Morning', E: 'Evening', N: 'Night', G: 'General', O: 'Off', L: 'Leave' };

export const staffRosterService = {
  overview: async (department: string, week?: string): Promise<RosterOverview> => {
    const d: Raw = (await api.get('/organization/roster', { params: { department, ...(week ? { week } : {}) } })).data;
    Object.assign(SHIFT_LABEL, d.shift_names || {});   // shifts the hospital added (Hospital profile / HR) get their names
    return {
      department: d.department, departmentName: d.department_name, weekStart: d.week_start, days: d.days || [], shifts: d.shifts || [],
      minimum: d.minimum || {}, published: !!d.published, publishedBy: d.published_by || null, publishedAt: d.published_at || null,
      staff: (d.staff || []).map((s: Raw) => ({
        id: s.id, name: s.name, email: s.email || '', role: s.role, roleLabel: s.role_label, lastLogin: s.last_login || null, today: s.today || null,
        credentials: (s.credentials || []).map((c: Raw) => ({ id: c.id, kind: c.kind, number: c.number || '', expiresOn: c.expires_on || null, daysLeft: c.days_left ?? null })),
        phone: s.phone || '', employeeCode: s.employee_code || '', designation: s.designation || '', qualification: s.qualification || '',
        registrationNo: s.registration_no || '', joiningDate: s.joining_date || null, emergencyContact: s.emergency_contact || '',
        defaultShift: s.default_shift || '', workArea: s.work_area || '', onLeave: !!s.on_leave, profilePct: s.profile_pct ?? 0,
        missing: s.missing || [], next7: s.next7 || [], posted: !!s.posted,
      })),
      cells: d.cells || {}, gaps: d.gaps || [],
      requests: (d.requests || []).map((r: Raw) => ({
        id: r.id, userId: r.user_id, user: r.user, kind: r.kind, start: r.start, end: r.end, swapWith: r.swap_with || null, reason: r.reason,
        status: r.status, raisedAt: r.raised_at, decidedBy: r.decided_by || null, decidedAt: r.decided_at || null, decisionNote: r.decision_note || '' })),
      canManage: !!d.can_manage, me: d.me, joining: (d.joining || []).map(mapJoining), requestableRoles: d.requestable_roles || [],
    };
  },
  setShift: async (department: string, staffId: string, day: string, shift: string) =>
    (await api.post('/organization/roster/shift', { department, staff_id: staffId, day, shift })).data,
  publish: async (department: string, week: string): Promise<{ gaps: RosterGap[] }> =>
    (await api.post('/organization/roster/publish', { department, week })).data,
  copyPrevious: async (department: string, week: string) => (await api.post('/organization/roster/copy', { department, week })).data,
  raiseRequest: async (department: string, body: { staffId: string; kind: 'LEAVE' | 'SWAP'; start: string; end: string; reason: string; swapWith?: string }) =>
    (await api.post('/organization/roster/request', { department, staff_id: body.staffId, kind: body.kind, start: body.start, end: body.end,
      reason: body.reason, swap_with: body.swapWith || null })).data,
  decide: async (id: string, approve: boolean, note: string) => (await api.post('/organization/roster/decide', { id, approve, note })).data,
  addCredential: async (department: string, staffId: string, kind: string, number: string, expiresOn: string | null) =>
    (await api.post('/organization/roster/credential', { department, staff_id: staffId, kind, number, expires_on: expiresOn })).data,
  candidates: async (department: string): Promise<RosterCandidate[]> =>
    ((await api.get('/organization/roster/candidates', { params: { department } })).data || []).map((c: Raw) => ({
      id: c.id, name: c.name, email: c.email || '', role: c.role, roleLabel: c.role_label })),
  addStaff: async (department: string, staffId: string, fields: StaffProfileFields) =>
    (await api.post('/organization/roster/add-staff', { department, staff_id: staffId, fields })).data,
  removeStaff: async (department: string, staffId: string, reason: string) =>
    (await api.post('/organization/roster/remove-staff', { department, staff_id: staffId, reason })).data,
  /** Department admin: ask for a new joiner's login (the Hospital Admin approves). */
  raiseJoining: async (department: string, form: JoiningForm) => (await api.post('/organization/roster/joining', { department, ...form })).data,
  withdrawJoining: async (department: string, id: string) => (await api.post('/organization/roster/joining-withdraw', { department, id })).data,
  /** Hospital Admin: every joining request, and the decision (approval returns the temporary password once). */
  joiningRequests: async (): Promise<JoiningRequest[]> => ((await api.get('/organization/joining-requests')).data || []).map(mapJoining),
  /** A self-asked request (source SELF) is approved with the department, role (and a doctor's licence) the Hospital Admin chooses. */
  decideJoining: async (id: string, approve: boolean, note: string, choice?: SelfJoinPick): Promise<JoiningRequest & { temporaryPassword: string | null; passwordHandover?: string }> => {
    const d = (await api.post('/organization/joining-requests', { id, approve, note, ...(choice ? { department_code: choice.departmentCode, role: choice.role, license_number: choice.licenseNumber.trim() } : {}) })).data;
    return { ...mapJoining(d), temporaryPassword: d.temporary_password || null, passwordHandover: d.passwordHandover };
  },
  updateProfile: async (department: string, staffId: string, fields: StaffProfileFields) =>
    (await api.post('/organization/roster/profile', { department, staff_id: staffId, fields })).data,
  endCredential: async (department: string, id: string) => (await api.post('/organization/roster/end-credential', { department, id })).data,
};

/** Where each server department's staff sit in the department store (OPD is department '1' there). */
const STORE_DEPT: Record<string, { departmentId: string; departmentName: string }> = {
  OPD: { departmentId: '1', departmentName: 'OPD' },
  PHARMACY: { departmentId: 'pharmacy', departmentName: 'Pharmacy' },
  LAB: { departmentId: 'lab', departmentName: 'Laboratory' },
};

/**
 * A department's staff from the hospital server, in the staff-list shape the department screens use (integration plan
 * Task 7, 7 Dec 2026). Signed in, the screens list these people instead of this browser's staff master. A failure is
 * thrown to the screen, which says so; it never falls back to browser data.
 */
export async function loadServerStaff(code: string): Promise<StaffMember[]> {
  return (await loadServerStaffAndShifts(code)).staff;
}

/** The department's staff (with each person's saved shift and chamber) and the shift codes it works, from one read. */
export async function loadServerStaffAndShifts(code: string): Promise<{ staff: StaffMember[]; shifts: string[] }> {
  const d: Raw = (await api.get('/organization/roster', { params: { department: code } })).data;
  Object.assign(SHIFT_LABEL, d.shift_names || {});   // shifts the hospital added (Hospital profile / HR) get their names
  return {
    staff: rosterStaffToMembers((d.staff || []) as RosterStaffRow[], STORE_DEPT[code] || { departmentId: code.toLowerCase(), departmentName: code }, SHIFT_LABEL),
    shifts: (d.shifts || []) as string[],
  };
}
