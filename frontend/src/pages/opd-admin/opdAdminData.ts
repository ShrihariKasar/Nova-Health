// OPD Department Admin data. The front-desk data (today's tokens, patients, desk invoices, OPD doctors with fees
// and chambers, appointments) plus the department masters the admin owns: doctor roster, chambers, staff from the
// hospital staff master, shifts, the duty roster (saved assignments only — nothing is generated), the fee tariff,
// department policies, doctor status / leave blocks and the admin audit log. Every count is derived from this hook.
import { useCallback, useEffect, useRef, useState } from 'react';
import { patientJourneyService, DoctorBlock, DoctorSession, OpdAdminLogEntry, SharedQueueToken } from '../../services/patientJourneyService';
import { DepartmentDoctor, DepartmentScheduleSlot, DepartmentShift, DepartmentStaffAssignment, DepartmentWorkspace } from '../../types';
import { getDepartmentDoctors, getDepartmentRooms, getDepartmentShifts, getDepartmentStaffAssignments, getDepartmentWorkspaceById } from '../department/departmentWorkspaceStore';
import { getHospitalStaff, StaffMember } from '../admin/setup/organization/hospitalStaffStore';
import { useReceptionData, ReceptionData, DeskDoctor, OPD_DEPT, sameDoctor, issuedAt, todayIso } from '../reception/receptionData';
import { opdApiMode } from '../../services/opdService';
import { saveOpdConfig } from '../../services/opdConfigSync';
import { upsertById } from '../../services/opdConfigDocs';
import { SHIFT_LABEL, loadServerStaffAndShifts } from '../../services/staffRosterService';
import { keepServerPlacement, serverShiftChoices } from '../../services/staffRosterMap';

const SCHEDULES_KEY = 'north_hospital_dept_schedules';

export interface OpdAdminData extends ReceptionData {
  deptDoctors: DepartmentDoctor[];
  staff: DepartmentStaffAssignment[];
  staffMaster: StaffMember[];
  shifts: DepartmentShift[];
  roster: DepartmentScheduleSlot[];
  workspace: DepartmentWorkspace;
  sessions: Record<string, DoctorSession>;
  blocks: DoctorBlock[];
  log: OpdAdminLogEntry[];
  /** Signed in: why the OPD staff list from the hospital server is empty (could not be loaded), else '' */
  staffNote: string;
  /** Signed in: read the OPD staff from the hospital server again (after a change was saved there) */
  reloadStaff: () => void;
}

/** Saved duty-roster assignments only (the department store invents a rotation when none are saved). */
const readRoster = (): DepartmentScheduleSlot[] => {
  try {
    const all = JSON.parse(localStorage.getItem(SCHEDULES_KEY) || '[]');
    return Array.isArray(all) ? all.filter((s: DepartmentScheduleSlot) => s.departmentId === OPD_DEPT) : [];
  } catch {
    return [];
  }
};

// Signed in, the OPD staff are the hospital server's OPD roster (Staff & roster); the demo sign-in keeps this
// browser's staff master (integration plan Task 7, 7 Dec 2026). Step 3 O1/O2 (9 Dec 2026): signed in, each person's
// shift and chamber are the ones saved on the server (none made up) and the shifts are the department's server shifts.
const readExtra = (serverStaff: StaffMember[] | null, serverShifts: string[] | null) => {
  const server = opdApiMode();
  const staffMaster = server ? (serverStaff ?? []) : getHospitalStaff();
  const assigned = getDepartmentStaffAssignments(OPD_DEPT, staffMaster).filter((s) => s.role !== 'doctor');
  return {
    deptDoctors: getDepartmentDoctors(OPD_DEPT),
    staff: server ? keepServerPlacement(assigned, staffMaster, getDepartmentRooms(OPD_DEPT)) : assigned,
    staffMaster,
    shifts: server ? serverShiftChoices(serverShifts ?? [], SHIFT_LABEL, OPD_DEPT) : getDepartmentShifts(OPD_DEPT),
    roster: readRoster(),
    workspace: getDepartmentWorkspaceById(OPD_DEPT),
    sessions: patientJourneyService.getDoctorSessions(),
    blocks: patientJourneyService.getDoctorBlocks(),
    log: patientJourneyService.getOpdAdminLog(),
  };
};

export const useOpdAdminData = (): OpdAdminData => {
  const base = useReceptionData();
  // the latest server staff list (null until it arrives), read by the change handlers below
  const serverStaff = useRef<StaffMember[] | null>(null);
  const serverShifts = useRef<string[] | null>(null);
  const [staffNote, setStaffNote] = useState('');
  const [extra, setExtra] = useState(() => readExtra(null, null));
  const { reload: baseReload } = base;
  // signed in: the OPD roster from the hospital server, once on opening and again after a failed load
  const loadStaff = useCallback(() => {
    if (!opdApiMode()) return;
    loadServerStaffAndShifts('OPD')
      .then(({ staff: list, shifts }) => {
        serverStaff.current = list;
        serverShifts.current = shifts;
        setExtra(readExtra(list, shifts));
        setStaffNote('');
      })
      .catch(() => setStaffNote('Could not load the OPD staff from the hospital server. Reload to try again.'));
  }, []);
  const reload = useCallback(() => {
    baseReload();
    setExtra(readExtra(serverStaff.current, serverShifts.current));
    if (staffNote) loadStaff();
  }, [baseReload, staffNote, loadStaff]);

  useEffect(() => {
    loadStaff();
  }, [loadStaff]);

  useEffect(() => {
    const onSync = () => setExtra(readExtra(serverStaff.current, serverShifts.current));
    const events = ['nh_data_sync', 'storage', 'focus', 'north_hospital_dept_doctors_updated', 'north_hospital_dept_rooms_updated', 'north_hospital_dept_schedules_updated', 'north_hospital_dept_tariffs_updated', 'north_hospital_staff_updated', 'north_hospital_workspaces_updated'];
    events.forEach((e) => window.addEventListener(e, onSync));
    return () => events.forEach((e) => window.removeEventListener(e, onSync));
  }, []);

  return { ...base, reload, ...extra, staffNote, reloadStaff: loadStaff };
};

/* ---------------- roster store helpers ---------------- */

/** Take one duty off the OPD roster: saved on the hospital server first (a refusal is thrown to the screen). */
export const removeRosterSlot = (roster: DepartmentScheduleSlot[], id: string) =>
  saveOpdConfig('schedules', roster.filter((s) => s.id !== id));

/** Add duties to the OPD roster (a duty with the same id is replaced): saved on the hospital server first. */
export const addRosterSlots = (roster: DepartmentScheduleSlot[], slots: DepartmentScheduleSlot[]) =>
  saveOpdConfig('schedules', slots.reduce((list, s) => upsertById(list, s), roster));

/* ---------------- dates ---------------- */

export const DAY3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const isoDay = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const dowOf = (iso: string) => new Date(`${iso}T00:00:00`).getDay();
export const isTodayTok = (t: SharedQueueToken) => {
  const d = issuedAt(t);
  return !d || `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` === todayIso();
};
export const inRange = (t: SharedQueueToken, fromIso: string) => {
  const d = issuedAt(t);
  if (!d) return fromIso === todayIso();
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return iso >= fromIso;
};

/* ---------------- doctors ---------------- */

export const recordOf = (data: OpdAdminData, d: DeskDoctor) => data.deptDoctors.find((x) => x.id === d.id || sameDoctor(x.fullName, d.name));
export const deskOf = (data: OpdAdminData, r: DepartmentDoctor) => data.doctors.find((x) => x.id === r.id || sameDoctor(x.name, r.fullName));
export const tokensOf = (data: OpdAdminData, name: string) => data.queue.filter((t) => sameDoctor(t.doctor, name) && isTodayTok(t));

export type DoctorState = { key: 'IN' | 'BUSY' | 'AWAY' | 'LATE' | 'LEAVE' | 'OFF' | 'NOT_TODAY'; label: string; tone: 'green' | 'blue' | 'amber' | 'red' | 'gray' };
/** Today's state of a doctor from the roster record, leave blocks, the chamber-desk status and the live queue. */
export const doctorState = (data: OpdAdminData, name: string): DoctorState => {
  const rec = data.deptDoctors.find((x) => sameDoctor(x.fullName, name));
  const today = todayIso();
  const block = data.blocks.find((b) => b.date === today && b.allDay && sameDoctor(b.doctor, name));
  const s = data.sessions[name];
  const sToday = s && new Date(s.since).toDateString() === new Date().toDateString() ? s : null;
  if (rec?.status === 'ON_LEAVE' || block) return { key: 'LEAVE', label: block ? `Unavailable · ${block.reason}` : 'On leave', tone: 'red' };
  if (rec?.status === 'OFF_DUTY') return { key: 'OFF', label: 'Off duty', tone: 'gray' };
  if (rec && rec.workingDays?.length && !rec.workingDays.includes(DAY3[new Date().getDay()])) return { key: 'NOT_TODAY', label: 'Not an OPD day', tone: 'gray' };
  if (sToday?.status === 'LATE') return { key: 'LATE', label: `Running late${sToday.until ? ` · ${sToday.until}` : ''}`, tone: 'red' };
  if (sToday && sToday.status !== 'IN') return { key: 'AWAY', label: `${sToday.status === 'BREAK' ? 'On a break' : sToday.status === 'ROUNDS' ? 'On rounds' : sToday.status === 'OT' ? 'In OT' : 'Left for the day'}${sToday.until ? ` · ${sToday.until}` : ''}`, tone: 'amber' };
  if (tokensOf(data, name).some((t) => t.status === 'IN_CONSULTATION')) return { key: 'BUSY', label: 'Seeing a patient', tone: 'green' };
  return { key: 'IN', label: 'In clinic', tone: 'blue' };
};

/* ---------------- roster coverage ---------------- */

/** OPD runs on the day shifts; each needs a nurse and a front-desk person. */
export const OPD_SHIFT_TYPES: DepartmentShift['type'][] = ['morning', 'evening', 'general'];
export const ROLE_NEEDS: { role: string; label: string; match: (r: string) => boolean }[] = [
  { role: 'nurse', label: 'Nurse', match: (r) => r === 'nurse' },
  { role: 'receptionist', label: 'Front desk', match: (r) => r === 'receptionist' || r === 'admin' || r === 'supervisor' },
];
export const coverage = (data: OpdAdminData, date: string) => {
  const day = data.roster.filter((s) => s.date === date);
  return data.shifts
    .filter((sh) => OPD_SHIFT_TYPES.includes(sh.type))
    .map((sh) => {
      const on = day.filter((s) => s.shiftName === sh.name);
      const missing = ROLE_NEEDS.filter((n) => !on.some((s) => n.match(s.role)));
      return { shift: sh, on, missing };
    });
};

/* ---------------- audit ---------------- */

export const logChange = (by: string, kind: OpdAdminLogEntry['kind'], subject: string, change: string, before?: string, after?: string) =>
  patientJourneyService.addOpdAdminLog({ id: `oal-${new Date().getTime()}-${Math.random().toString(36).slice(2, 6)}`, at: new Date().toISOString(), by, kind, subject, change, before, after });

/* ---------------- actions the views share ---------------- */

export interface OpdAdminActions {
  notify: (msg: string, tone?: 'success' | 'error') => void;
  goTo: (tab: string, filter?: string, select?: string) => void;
  userName: string;
}
