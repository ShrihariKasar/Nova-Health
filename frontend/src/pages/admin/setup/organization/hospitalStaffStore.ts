export interface HospitalShift {
  id: string;
  code: string;
  name: string;
  startTime: string; // "08:00"
  endTime: string;   // "16:00"
  duration: string;  // "8h 00m"
  handoverMinutes: number; // 30 mins
  type: 'clinical' | 'opd' | 'emergency' | 'general';
  description: string;
  applicableDays: string;
  isDefault?: boolean;
}

export type StaffRole = 'doctor' | 'nurse' | 'technician' | 'paramedic' | 'admin' | 'support' | 'assistant' | 'pharmacist';
export type StaffStatus = 'ACTIVE' | 'ON_LEAVE' | 'SUSPENDED' | 'RESIGNED';
export type StaffOnboardingStage =
  | 'BASIC_CREATED'
  | 'DEPARTMENT_PENDING'
  | 'CLINICAL_PENDING'
  | 'DOCS_PENDING'
  | 'COMPLETE'
  | 'FULLY_CERTIFIED'
  | 'STATIONED_ACTIVE';

export interface StaffMemberAddress {
  street?: string;
  city?: string;
  state?: string;
  pincode?: string;
}

export interface StaffDocuments {
  aadhaarNumber?: string;
  aadhaarVerified?: boolean;
  panNumber?: string;
  medicalRegCertUploaded?: boolean;
  medicalRegistrationDocName?: string;
  educationDocName?: string;
  certificatesCount?: number;
  verified?: boolean;
}

export interface StaffBankDetails {
  bankName: string;
  accountNumber: string;
  ifscOrSwift: string;
  branchName?: string;
  salaryPaymentMode: 'DIRECT_DEPOSIT' | 'BANK_TRANSFER' | 'CHEQUE';
  panOrTaxId?: string;
}

export type EmploymentStatus =
  | 'FULL_TIME'
  | 'PART_TIME'
  | 'VISITING'
  | 'PROBATION'
  | 'ON_NOTICE'
  | 'INACTIVE';

export type ContractType =
  | 'PERMANENT'
  | 'PROBATION'
  | 'VISITING_CONSULTANT'
  | 'RESIDENT'
  | 'LOCUM';

export interface StaffMember {
  id: string;
  employeeCode: string;
  fullName: string;
  role: StaffRole;
  designation: string;

  // Multi-department assignment support
  departmentIds?: string[];
  departmentNames?: string[];
  // Legacy / primary department compatibility
  departmentId?: string;
  departmentName?: string;

  // Department Head (HOD) Assignment
  isDepartmentHead?: boolean;
  hodDepartmentId?: string;
  hodDepartmentName?: string;

  // Multi-shift assignment support
  shiftIds?: string[];
  shiftNames?: string[];
  shiftHoursList?: string[];
  // Legacy / primary shift compatibility
  shiftId: string;
  shiftName: string;
  shiftHours: string;

  // Workstation / Campus Location
  buildingId?: string;
  buildingName?: string;
  floorId?: string;
  floorName?: string;
  wardId?: string;
  wardName?: string;
  roomId?: string;
  roomName?: string;

  email: string;
  phone: string;
  status: StaffStatus;

  // Personal Information
  dob?: string;
  gender?: 'Male' | 'Female' | 'Other';
  bloodGroup?: string;
  address?: StaffMemberAddress | string;
  emergencyContact?: string;
  emergencyContactName?: string;
  emergencyContactRelation?: string;
  emergencyContactPhone?: string;

  // Professional Information
  qualification?: string;
  experienceYears?: number | string;
  registrationNumber?: string;
  licenseNumber?: string;

  // Doctor Details
  specialization?: string;
  consultationDurationMinutes?: number;
  dailyPatientCapacity?: number;
  consultationFee?: number;

  // Documents
  documents?: StaffDocuments;

  // Enterprise HR, Payroll & Reporting
  bankDetails?: StaffBankDetails;
  employmentStatus?: EmploymentStatus;
  contractType?: ContractType;
  probationPeriodMonths?: number;
  reportingManagerId?: string;
  reportingManagerName?: string;
  notes?: string;

  // Onboarding Lifecycle & Completion
  profileCompletion?: number; // 35 to 100
  onboardingStage?: StaffOnboardingStage;

  joiningDate?: string;
}

export interface DepartmentPersonnelStats {
  total: number;
  doctors: number;
  nurses: number;
  techs: number;
  admin: number;
  assignedStaff: StaffMember[];
  hodName?: string;
}

const SHIFTS_STORAGE_KEY = 'north_hospital_master_shifts';
const STAFF_STORAGE_KEY = 'north_hospital_master_staff';
const DEPARTMENTS_STORAGE_KEY = 'north_hospital_departments_master';

export const DEFAULT_HOSPITAL_SHIFTS: HospitalShift[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

export const DEFAULT_HOSPITAL_STAFF: StaffMember[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

// Helper: Calculate duration between HH:MM and HH:MM
export function calculateShiftDuration(startTime: string, endTime: string): string {
  if (!startTime || !endTime) return '8h 00m';
  const [startH, startM] = startTime.split(':').map(Number);
  const [endH, endM] = endTime.split(':').map(Number);
  let startMinutes = (startH || 0) * 60 + (startM || 0);
  let endMinutes = (endH || 0) * 60 + (endM || 0);

  if (endMinutes <= startMinutes) {
    endMinutes += 24 * 60; // Overnight
  }

  const diffMinutes = endMinutes - startMinutes;
  const hours = Math.floor(diffMinutes / 60);
  const mins = diffMinutes % 60;
  return `${hours}h ${mins > 0 ? `${mins}m` : '00m'}`;
}

// ----------------- PROFILE COMPLETION CALCULATOR -----------------
export function calculateStaffProfileCompletion(m: Partial<StaffMember>): {
  score: number;
  stage: StaffOnboardingStage;
} {
  let score = 0;

  // 1. Essential Information (Target 35%)
  if (m.fullName?.trim()) score += 6;
  if (m.employeeCode?.trim()) score += 5;
  if (m.phone?.trim()) score += 5;
  if (m.email?.trim()) score += 5;
  if (m.role) score += 4;
  if ((m.departmentIds && m.departmentIds.length > 0) || m.departmentId) score += 4;
  if ((m.shiftIds && m.shiftIds.length > 0) || m.shiftId) score += 3;
  if (m.status) score += 3;

  // 2. Personal Information (Target 20%)
  if (m.dob?.trim()) score += 4;
  if (m.gender) score += 4;
  if (m.bloodGroup?.trim()) score += 4;
  if (m.address) {
    if (typeof m.address === 'string' && m.address.trim()) score += 4;
    else if (typeof m.address === 'object' && (m.address.street || m.address.city)) score += 4;
  }
  if (m.emergencyContactPhone?.trim() || m.emergencyContact?.trim()) score += 4;

  // 3. Professional Information (Target 20%)
  if (m.qualification?.trim()) score += 5;
  if (m.experienceYears !== undefined && m.experienceYears !== '') score += 5;
  if (m.registrationNumber?.trim()) score += 5;
  if (m.licenseNumber?.trim()) score += 5;

  // 4. Doctor Specifics / Workstation (Target 15%)
  if (m.role === 'doctor') {
    if (m.specialization?.trim()) score += 4;
    if (m.consultationDurationMinutes) score += 4;
    if (m.dailyPatientCapacity) score += 3;
    if (m.consultationFee !== undefined && m.consultationFee > 0) score += 4;
  } else {
    if (m.buildingName || m.buildingId) score += 5;
    if (m.floorName || m.floorId) score += 5;
    if (m.roomName || m.roomId || m.wardName) score += 5;
  }

  // 5. Documents (Target 10%)
  if (m.documents?.aadhaarNumber?.trim()) score += 3;
  if (m.documents?.panNumber?.trim()) score += 3;
  if (m.documents?.medicalRegCertUploaded) score += 2;
  if (m.documents?.certificatesCount && m.documents.certificatesCount > 0) score += 2;

  score = Math.min(100, Math.max(0, score));

  let stage: StaffOnboardingStage = 'BASIC_CREATED';
  if (score >= 90) {
    stage = 'COMPLETE';
  } else if (score >= 35) {
    stage = 'DEPARTMENT_PENDING';
  }

  return { score, stage };
}

// ----------------- SHIFTS GETTERS / SETTERS -----------------
export function getHospitalShifts(): HospitalShift[] {
  try {
    const raw = localStorage.getItem(SHIFTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (err) {
    console.error('Failed to read hospital shifts from localStorage', err);
  }
  return DEFAULT_HOSPITAL_SHIFTS;
}

export function saveHospitalShifts(shifts: HospitalShift[]): void {
  try {
    localStorage.setItem(SHIFTS_STORAGE_KEY, JSON.stringify(shifts));
    window.dispatchEvent(new CustomEvent('north_hospital_shifts_updated', { detail: shifts }));
  } catch (err) {
    console.error('Failed to save hospital shifts to localStorage', err);
  }
}

export function addHospitalShift(shift: HospitalShift): void {
  const current = getHospitalShifts();
  const updated = [...current, shift];
  saveHospitalShifts(updated);
}

export function updateHospitalShift(shift: HospitalShift): void {
  const current = getHospitalShifts();
  const updated = current.map((s) => (s.id === shift.id ? shift : s));
  saveHospitalShifts(updated);
}

export function deleteHospitalShift(shiftId: string): void {
  const current = getHospitalShifts();
  const updated = current.filter((s) => s.id !== shiftId);
  saveHospitalShifts(updated);
}

export function resetDefaultHospitalShifts(): HospitalShift[] {
  saveHospitalShifts(DEFAULT_HOSPITAL_SHIFTS);
  return DEFAULT_HOSPITAL_SHIFTS;
}

// ----------------- TWO-WAY SYNCHRONIZATION WITH DEPARTMENTS -----------------
export function syncStaffToDepartments(staffList: StaffMember[]): void {
  try {
    const raw = localStorage.getItem(DEPARTMENTS_STORAGE_KEY);
    if (!raw) return;
    const departments = JSON.parse(raw);
    if (!Array.isArray(departments)) return;

    const updatedDepartments = departments.map((dept: any) => {
      // Find all staff who belong to this department (either via departmentIds or legacy departmentId/departmentName)
      const matchingStaff = staffList.filter((s) => {
        if (s.departmentIds && s.departmentIds.includes(dept.id)) return true;
        if (s.departmentNames && s.departmentNames.includes(dept.name)) return true;
        if (s.departmentId === dept.id || s.departmentName === dept.name) return true;
        return false;
      });

      // Find if an HOD is explicitly mapped
      const assignedHOD = staffList.find(
        (s) =>
          s.isDepartmentHead &&
          (s.hodDepartmentId === dept.id ||
            s.hodDepartmentName === dept.name ||
            (s.departmentIds && s.departmentIds.includes(dept.id)))
      );

      const docs = matchingStaff.filter((s) => s.role === 'doctor').length;
      const nurses = matchingStaff.filter((s) => s.role === 'nurse').length;
      const techs = matchingStaff.filter((s) => s.role === 'technician' || s.role === 'paramedic').length;
      const admin = matchingStaff.filter((s) => s.role === 'admin' || s.role === 'support').length;

      return {
        ...dept,
        staffCount: matchingStaff.length || dept.staffCount,
        doctorsCount: docs || dept.doctorsCount,
        nursesCount: nurses || dept.nursesCount,
        techsCount: techs || dept.techsCount,
        receptionistsCount: admin || dept.receptionistsCount,
        head: assignedHOD ? assignedHOD.fullName : dept.head,
      };
    });

    localStorage.setItem(DEPARTMENTS_STORAGE_KEY, JSON.stringify(updatedDepartments));
    window.dispatchEvent(new CustomEvent('north_hospital_departments_updated', { detail: updatedDepartments }));
  } catch (err) {
    console.error('Failed to synchronize staff to departments', err);
  }
}

// ----------------- STAFF GETTERS / SETTERS -----------------
export function getHospitalStaff(): StaffMember[] {
  try {
    const raw = localStorage.getItem(STAFF_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const hasCardio = parsed.some((s: any) => s.id === 'stf-cardio-101' || s.employeeCode === 'DOC-CARDIO-101');
        const listToMap = hasCardio ? parsed : [...DEFAULT_HOSPITAL_STAFF.filter((s) => s.id === 'stf-cardio-101'), ...parsed];
        return listToMap.map((m: any) => {
          const comp = calculateStaffProfileCompletion(m);
          return {
            ...m,
            departmentIds: m.departmentIds || (m.departmentId ? [m.departmentId] : []),
            departmentNames: m.departmentNames || (m.departmentName ? [m.departmentName] : []),
            shiftIds: m.shiftIds || (m.shiftId ? [m.shiftId] : []),
            shiftNames: m.shiftNames || (m.shiftName ? [m.shiftName] : []),
            shiftHoursList: m.shiftHoursList || (m.shiftHours ? [m.shiftHours] : []),
            status: m.status === 'INACTIVE' ? 'RESIGNED' : m.status || 'ACTIVE',
            profileCompletion: m.profileCompletion !== undefined ? m.profileCompletion : comp.score,
            onboardingStage: m.onboardingStage || comp.stage,
          };
        });
      }
    }
  } catch (err) {
    console.error('Failed to read hospital staff from localStorage', err);
  }
  return DEFAULT_HOSPITAL_STAFF.map((m) => {
    const comp = calculateStaffProfileCompletion(m);
    return {
      ...m,
      profileCompletion: m.profileCompletion !== undefined ? m.profileCompletion : comp.score,
      onboardingStage: m.onboardingStage || comp.stage,
    };
  });
}

export function saveHospitalStaff(staffList: StaffMember[]): void {
  try {
    localStorage.setItem(STAFF_STORAGE_KEY, JSON.stringify(staffList));
    window.dispatchEvent(new CustomEvent('north_hospital_staff_updated', { detail: staffList }));
    syncStaffToDepartments(staffList);
  } catch (err) {
    console.error('Failed to save hospital staff to localStorage', err);
  }
}

export function addHospitalStaff(member: StaffMember): void {
  const current = getHospitalStaff();
  const updated = [member, ...current];
  saveHospitalStaff(updated);
}

export function bulkAddHospitalStaff(newMembers: StaffMember[]): void {
  const current = getHospitalStaff();
  // Filter out any that already exist by employeeCode
  const existingCodes = new Set(current.map((s) => s.employeeCode.toUpperCase()));
  const filteredNew = newMembers.filter((m) => !existingCodes.has(m.employeeCode.toUpperCase()));
  const updated = [...filteredNew, ...current];
  saveHospitalStaff(updated);
}

export function updateHospitalStaff(member: StaffMember): void {
  const current = getHospitalStaff();
  const updated = current.map((s) => (s.id === member.id ? member : s));
  saveHospitalStaff(updated);
}

export function deleteHospitalStaff(staffId: string): void {
  const current = getHospitalStaff();
  const updated = current.filter((s) => s.id !== staffId);
  saveHospitalStaff(updated);
}

export function assignStaffMembersToDepartment(
  staffIds: string[],
  departmentId: string,
  departmentName: string
): void {
  const current = getHospitalStaff();
  const updated = current.map((member) => {
    if (staffIds.includes(member.id)) {
      const currentDeptIds = member.departmentIds || (member.departmentId ? [member.departmentId] : []);
      const currentDeptNames = member.departmentNames || (member.departmentName ? [member.departmentName] : []);
      const newDeptIds = Array.from(new Set([...currentDeptIds, departmentId]));
      const newDeptNames = Array.from(new Set([...currentDeptNames, departmentName]));

      return {
        ...member,
        departmentId: member.departmentId || departmentId,
        departmentName: member.departmentName || departmentName,
        departmentIds: newDeptIds,
        departmentNames: newDeptNames,
      };
    }
    return member;
  });
  saveHospitalStaff(updated);
}

export function unassignStaffFromDepartment(staffId: string, departmentId: string): void {
  const current = getHospitalStaff();
  const updated = current.map((member) => {
    if (member.id === staffId) {
      const currentDeptIds = member.departmentIds || (member.departmentId ? [member.departmentId] : []);
      const newDeptIds = currentDeptIds.filter((id) => id !== departmentId);
      const newPrimaryDeptId = newDeptIds[0] || '';

      return {
        ...member,
        departmentId: newPrimaryDeptId,
        departmentIds: newDeptIds,
      };
    }
    return member;
  });
  saveHospitalStaff(updated);
}

// ----------------- DEPARTMENT PERSONNEL STATS CALCULATION -----------------
export function getDepartmentPersonnelStats(
  deptId: string,
  deptName?: string
): DepartmentPersonnelStats {
  const allStaff = getHospitalStaff();
  const assigned = allStaff.filter((s) => {
    if (s.departmentIds && s.departmentIds.includes(deptId)) return true;
    if (deptName && s.departmentNames && s.departmentNames.includes(deptName)) return true;
    if (s.departmentId === deptId || (deptName && s.departmentName === deptName)) return true;
    return false;
  });

  const doctors = assigned.filter((s) => s.role === 'doctor').length;
  const nurses = assigned.filter((s) => s.role === 'nurse').length;
  const techs = assigned.filter((s) => s.role === 'technician' || s.role === 'paramedic').length;
  const admin = assigned.filter((s) => s.role === 'admin' || s.role === 'support').length;

  const hod = allStaff.find(
    (s) =>
      s.isDepartmentHead &&
      (s.hodDepartmentId === deptId || (deptName && s.hodDepartmentName === deptName))
  );

  return {
    total: assigned.length,
    doctors,
    nurses,
    techs,
    admin,
    assignedStaff: assigned,
    hodName: hod?.fullName,
  };
}

// ----------------- AUTOMATIC EMPLOYEE CODE GENERATOR -----------------
export function generateEmployeeCode(role: StaffRole, deptCode?: string): string {
  const rolePrefixMap: Record<StaffRole, string> = {
    doctor: 'DOC',
    nurse: 'NUR',
    technician: 'TEC',
    paramedic: 'PAR',
    admin: 'ADM',
    support: 'SUP',
    assistant: 'AST',
    pharmacist: 'PHM',
  };

  const prefix = rolePrefixMap[role] || 'EMP';

  // Normalize department tag (e.g. 'DEPT-CARDIO' -> 'CARDIO', 'Outpatient Department (OPD)' -> 'OPD')
  let deptTag = 'GEN';
  if (deptCode) {
    const cleaned = deptCode.replace(/^DEPT-/, '').trim().toUpperCase();
    if (cleaned.length > 0) {
      // Pick first 6 alphanumeric chars or acronym
      deptTag = cleaned.replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'GEN';
    }
  }

  const allStaff = getHospitalStaff();
  const pattern = new RegExp(`^${prefix}-${deptTag}-(\\d+)$`);
  let maxSeq = 100; // Start from 101

  allStaff.forEach((s) => {
    const code = (s.employeeCode || '').trim().toUpperCase();
    const match = code.match(pattern);
    if (match && match[1]) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  });

  return `${prefix}-${deptTag}-${maxSeq + 1}`;
}

export function getStaffReportingManagers(): StaffMember[] {
  const allStaff = getHospitalStaff();
  return allStaff.filter(
    (s) =>
      s.role === 'admin' ||
      s.role === 'doctor' ||
      s.isDepartmentHead ||
      /head|chief|director|senior|lead|supervisor|manager|hod/i.test(s.designation || '')
  );
}
