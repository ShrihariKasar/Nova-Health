// Server staff rows (GET /organization/roster?department=<code>, the department's Staff & roster) in the staff-list
// shape the department screens already use (integration plan Task 7, 7 Dec 2026). Signed in, these lists come from the
// hospital server, never from this browser's staff master. Type-only imports, so the tests can load it.
import type { StaffMember, StaffRole } from '../pages/admin/setup/organization/hospitalStaffStore';
import type { DepartmentRoom, DepartmentShift, DepartmentStaffAssignment } from '../types';

export interface RosterStaffRow {
  id: string;
  name: string | null;
  email?: string;
  role: string;
  role_label?: string;
  phone?: string;
  employee_code?: string;
  designation?: string;
  qualification?: string;
  registration_no?: string;
  on_leave?: boolean;
  /** The person's standing shift code in Staff & roster ('' = none set) */
  default_shift?: string;
  /** Where the person works (for OPD: the chamber's number), '' = none set */
  work_area?: string;
}

const ROLE: Record<string, StaffRole> = {
  DOCTOR: 'doctor',
  NURSE: 'nurse',
  DOCTOR_ASSISTANT: 'assistant',
  PHARMACIST: 'pharmacist',
  LAB_TECH: 'technician',
  RADIOGRAPHER: 'technician',
  RECEPTIONIST: 'admin',
  RECEPTION_SUPERVISOR: 'admin',
};

/** `shiftNames`: the department's shift names by code (built-in and the hospital's own), for the person's shift. */
export const rosterStaffToMembers = (rows: RosterStaffRow[], dept: { departmentId: string; departmentName: string }, shiftNames: Record<string, string> = {}): StaffMember[] =>
  rows.map((r) => ({
    id: r.id,
    employeeCode: r.employee_code || '',
    fullName: r.name || r.email || r.id,
    role: ROLE[r.role] || 'support',
    designation: r.designation || r.role_label || r.role,
    departmentId: dept.departmentId,
    departmentName: dept.departmentName,
    shiftId: r.default_shift || '',
    shiftName: r.default_shift ? shiftNames[r.default_shift] || r.default_shift : '',
    shiftHours: '',
    roomName: r.work_area || undefined,
    email: r.email || '',
    phone: r.phone || '',
    status: r.on_leave ? 'ON_LEAVE' : 'ACTIVE',
    qualification: r.qualification || undefined,
    registrationNumber: r.registration_no || undefined,
  }));

/**
 * Step 3 O1 (9 Dec 2026): signed in, a department's staff list shows the shift and chamber saved on the server, and
 * nothing in their place when none is saved (the department store otherwise fills in "Morning Shift" and hands out
 * chambers in turn). A saved chamber number is matched to the department's room.
 */
export const keepServerPlacement = (
  assignments: DepartmentStaffAssignment[],
  members: StaffMember[],
  rooms: Pick<DepartmentRoom, 'id' | 'roomNumber' | 'name'>[],
): DepartmentStaffAssignment[] =>
  assignments.map((a) => {
    const m = members.find((x) => x.id === a.staffId);
    if (!m) return a;
    const area = m.roomName || '';
    const room = area ? rooms.find((r) => r.roomNumber === area || r.id === area || r.name === area) : undefined;
    return { ...a, shiftId: m.shiftId, shiftName: m.shiftName, assignedRoomId: room?.id, assignedRoomName: room ? room.name || room.roomNumber : area || undefined };
  });

/** Step 3 O2: the shifts a department works on the server (Staff & roster), as the shift choices of its screens. */
export const serverShiftChoices = (codes: string[], names: Record<string, string>, departmentId: string): DepartmentShift[] =>
  codes.map((code) => ({
    id: code, departmentId, code, name: names[code] || code, startTime: '', endTime: '', duration: '',
    type: code === 'M' ? 'morning' : code === 'E' ? 'evening' : code === 'N' ? 'night' : 'general',   // a shift the hospital added counts as a day shift
  }));
