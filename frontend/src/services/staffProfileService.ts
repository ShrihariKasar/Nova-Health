import { User, RoleType } from '../types';
import {
  StaffMember,
  getHospitalStaff,
  DEFAULT_HOSPITAL_STAFF
} from '../pages/admin/setup/organization/hospitalStaffStore';

export type StaffCategory =
  | 'DOCTOR'
  | 'NURSE'
  | 'PHARMACY'
  | 'ADMIN'
  | 'RECEPTION'
  | 'BILLING'
  | 'GENERAL';

export interface DoctorSpecificDetails {
  medicalRegNumber: string;
  licenseNumber: string;
  specialization: string;
  qualification: string;
  consultationFee: number;
  dailyPatientCapacity: number;
  consultationDurationMinutes: number;
}

export interface NurseSpecificDetails {
  nursingRegNumber: string;
  nursingDesignation: string;
  certifications: string[];
  wardAssignment: string;
  handoverProtocol: string;
}

export interface PharmacySpecificDetails {
  pharmacyRegNumber: string;
  pharmacyRole: string;
  assignedStore: string;
  scheduleXWitnessAuthorized: boolean;
  custodyClearance: string;
  coldChainAuthorized: boolean;
}

export interface AdminSpecificDetails {
  administrativeRank: string;
  executiveScope: string;
  governanceLevel: string;
  facilityOversight: string;
}

export interface ReceptionSpecificDetails {
  counterDesk: string;
  triageStation: string;
  visitorAuthority: string;
}

export interface BillingSpecificDetails {
  counterCode: string;
  discountLimit: number;
  refundApprovalLimit: number;
}

export interface ExtendedStaffProfile {
  id: string;
  staffCategory: StaffCategory;

  // 1. Personal Information
  personal: {
    fullName: string;
    initials: string;
    email: string;
    phone: string;
    dob: string;
    gender: string;
    bloodGroup: string;
    address: {
      street: string;
      city: string;
      state: string;
      pincode: string;
    };
    emergencyContact: {
      name: string;
      relation: string;
      phone: string;
    };
  };

  // 2. Employment Information
  employment: {
    employeeCode: string;
    designation: string;
    joiningDate: string;
    employmentStatus: string;
    contractType: string;
    probationPeriodMonths: number;
    reportingManagerName: string;
    experienceYears: string | number;
  };

  // 3. Department & Assignment
  assignment: {
    primaryDepartment: string;
    secondaryDepartments: string[];
    assignedRole: string;
    workLocation: {
      buildingName: string;
      floorName: string;
      roomOrCounter: string;
    };
    shift: {
      name: string;
      hours: string;
      type: string;
    };
  };

  // 4. Account Information
  account: {
    username: string;
    accountStatus: 'ACTIVE' | 'ON_LEAVE' | 'SUSPENDED' | 'RESIGNED';
    systemRole: string;
    clearanceLevel: string;
    lastLogin: string;
    twoFactorEnabled: boolean;
  };

  // 5. Role-Specific Details
  roleDetails: {
    doctor?: DoctorSpecificDetails;
    nurse?: NurseSpecificDetails;
    pharmacy?: PharmacySpecificDetails;
    admin?: AdminSpecificDetails;
    reception?: ReceptionSpecificDetails;
    billing?: BillingSpecificDetails;
  };
}

/**
 * Determine staff category from RoleType or StaffRole string
 */
export function getStaffCategory(role: RoleType | string): StaffCategory {
  const r = (role || '').toString().toUpperCase();
  if (r.includes('DOCTOR') || r.includes('SURGEON') || r.includes('ANESTHETIST') || r.includes('MEDICAL_SUPERINTENDENT')) {
    return 'DOCTOR';
  }
  if (r.includes('NURSE') || r.includes('WARD_MANAGER')) {
    return 'NURSE';
  }
  if (r.includes('PHARMAC') || r.includes('INVENTORY')) {
    return 'PHARMACY';
  }
  if (r.includes('RECEPTION') || r.includes('ASSISTANT')) {
    return 'RECEPTION';
  }
  if (r.includes('ADMIN') || r.includes('SUPER_ADMIN') || r.includes('DIRECTOR')) {
    return 'ADMIN';
  }
  if (r.includes('CASHIER') || r.includes('BILLING') || r.includes('ACCOUNT') || r.includes('FINANCE')) {
    return 'BILLING';
  }
  return 'GENERAL';
}

/**
 * Clean fallback helper for missing values
 */
export function cleanValue(val: any, fallback: string = 'Not Specified'): string {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'string' && val.trim() === '') return fallback;
  return String(val);
}

/**
 * Formats user's full initials (e.g. "Rajesh Kumar" -> "RK")
 */
export function getInitials(name: string): string {
  if (!name) return 'NH';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return parts[0].slice(0, 2).toUpperCase() || 'NH';
}

/**
 * Resolves a StaffMember record into the full ExtendedStaffProfile.
 * 17 Dec 2026: no made-up values. A field the record does not hold stays empty ('' / 0 / false / []); the screen shows
 * "Not Specified" (cleanValue). Before, every gap was filled with sample data (a birth date, an address, an emergency
 * contact, a joining date, licence numbers…), so every new staff member saw the same invented details.
 */
export function buildProfileFromStaff(staff: StaffMember, user?: User | null, role?: RoleType): ExtendedStaffProfile {
  const category = getStaffCategory(role || staff.role);
  const fullName = staff.fullName || (user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : '');
  const initials = getInitials(fullName);

  const addressObj = typeof staff.address === 'object' && staff.address !== null
    ? staff.address
    : { street: typeof staff.address === 'string' ? staff.address : '', city: '', state: '', pincode: '' };

  const profile: ExtendedStaffProfile = {
    id: staff.id || user?.id || '',
    staffCategory: category,

    // 1. Personal Information
    personal: {
      fullName,
      initials,
      email: staff.email || user?.email || '',
      phone: staff.phone || user?.phoneNumber || '',
      dob: staff.dob || '',
      gender: staff.gender || '',
      bloodGroup: staff.bloodGroup || '',
      address: {
        street: addressObj.street || '',
        city: addressObj.city || '',
        state: addressObj.state || '',
        pincode: addressObj.pincode || '',
      },
      emergencyContact: {
        name: staff.emergencyContactName || staff.emergencyContact || '',
        relation: staff.emergencyContactRelation || '',
        phone: staff.emergencyContactPhone || '',
      },
    },

    // 2. Employment Information
    employment: {
      employeeCode: staff.employeeCode || user?.employeeId || '',
      designation: staff.designation || user?.designation || '',
      joiningDate: staff.joiningDate || '',
      employmentStatus: staff.employmentStatus || '',
      contractType: staff.contractType || '',
      probationPeriodMonths: staff.probationPeriodMonths || 0,
      reportingManagerName: staff.reportingManagerName || '',
      experienceYears: staff.experienceYears || '',
    },

    // 3. Department & Assignment
    assignment: {
      primaryDepartment: staff.departmentName || staff.departmentNames?.[0] || user?.departmentName || '',
      secondaryDepartments: (staff.departmentNames || []).filter((d) => d !== staff.departmentName),
      assignedRole: staff.role || (role ? role.replace(/_/g, ' ') : ''),
      workLocation: {
        buildingName: staff.buildingName || '',
        floorName: staff.floorName || '',
        roomOrCounter: staff.roomName || '',
      },
      shift: {
        name: staff.shiftName || '',
        hours: staff.shiftHours || '',
        type: '',
      },
    },

    // 4. Account Information
    account: {
      username: user?.username || (staff.employeeCode || '').toLowerCase(),
      accountStatus: staff.status || 'ACTIVE',
      systemRole: role || (staff.role ? staff.role.toUpperCase() : ''),
      clearanceLevel: '',
      lastLogin: '',
      twoFactorEnabled: false,
    },

    // 5. Role-Specific Details
    roleDetails: {},
  };

  // Populate Role-Specific Details
  // Role details only from the record itself (17 Dec 2026: no invented licence numbers, certifications or authorities)
  if (category === 'DOCTOR') {
    profile.roleDetails.doctor = {
      medicalRegNumber: staff.registrationNumber || '',
      licenseNumber: staff.licenseNumber || user?.doctorProfile?.licenseNumber || '',
      specialization: staff.specialization || user?.doctorProfile?.department || '',
      qualification: staff.qualification || user?.doctorProfile?.qualification || '',
      consultationFee: staff.consultationFee || (user?.doctorProfile?.consultationFee ? Number(user.doctorProfile.consultationFee) : 0),
      dailyPatientCapacity: staff.dailyPatientCapacity || 0,
      consultationDurationMinutes: staff.consultationDurationMinutes || 0,
    };
  } else if (category === 'NURSE') {
    profile.roleDetails.nurse = {
      nursingRegNumber: staff.registrationNumber || '',
      nursingDesignation: staff.designation || '',
      certifications: [],
      wardAssignment: staff.wardName || '',
      handoverProtocol: '',
    };
  } else if (category === 'PHARMACY') {
    profile.roleDetails.pharmacy = {
      pharmacyRegNumber: staff.registrationNumber || '',
      pharmacyRole: staff.designation || '',
      assignedStore: '',
      scheduleXWitnessAuthorized: false,
      custodyClearance: '',
      coldChainAuthorized: false,
    };
  } else if (category === 'ADMIN') {
    profile.roleDetails.admin = {
      administrativeRank: staff.designation || '',
      executiveScope: '',
      governanceLevel: '',
      facilityOversight: '',
    };
  } else if (category === 'RECEPTION') {
    profile.roleDetails.reception = {
      counterDesk: staff.roomName || '',
      triageStation: '',
      visitorAuthority: '',
    };
  } else if (category === 'BILLING') {
    profile.roleDetails.billing = {
      counterCode: staff.roomName || '',
      discountLimit: 0,
      refundApprovalLimit: 0,
    };
  }

  return profile;
}

/**
 * Link logged-in account to correct staff record using stable identifiers
 */
export function getStaffProfileForUser(user: User | null, role: RoleType): ExtendedStaffProfile {
  const staffList = getHospitalStaff();

  let matchedStaff: StaffMember | undefined;

  if (user) {
    // 1. By exact ID or employeeId
    if (user.employeeId) {
      matchedStaff = staffList.find(
        (s) =>
          s.employeeCode?.toLowerCase() === user.employeeId?.toLowerCase() ||
          s.id === user.employeeId ||
          (user.employeeId?.toLowerCase() === 'emp-pharm-03' && s.employeeCode?.toLowerCase() === 'ph-4380')
      );
    }
    // 2. By username (e.g. rajesh.kumar, harsh.admin, pharmadmin)
    if (!matchedStaff && user.username) {
      const u = user.username.toLowerCase();
      matchedStaff = staffList.find(
        (s) =>
          s.email?.toLowerCase().includes(u) ||
          s.fullName?.toLowerCase().replace(/\s+/g, '_').includes(u) ||
          s.employeeCode?.toLowerCase() === u
      );
    }
    // 3. By email
    if (!matchedStaff && user.email) {
      matchedStaff = staffList.find((s) => s.email?.toLowerCase() === user.email.toLowerCase());
    }
    // 4. By First & Last Name
    if (!matchedStaff && (user.firstName || user.lastName)) {
      const name = `${user.firstName || ''} ${user.lastName || ''}`.trim().toLowerCase();
      if (name) {
        matchedStaff = staffList.find((s) => s.fullName?.toLowerCase().includes(name));
      }
    }
    // 17 Dec 2026: no "same role" guess any more — it showed another staff member's record as this person's own
  }

  if (matchedStaff) {
    return buildProfileFromStaff(matchedStaff, user, role);
  }

  // No staff record found: only what the sign-in record holds, every other field empty (never sample data)
  const fallbackStaff: StaffMember = {
    id: user?.id || '',
    employeeCode: user?.employeeId || '',
    fullName: user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username : '',
    role: (role ? role.toLowerCase() : '') as any,
    designation: user?.designation || '',
    email: user?.email || '',
    phone: user?.phoneNumber || '',
    departmentName: user?.departmentName || '',
    buildingName: '',
    floorName: '',
    roomName: '',
    shiftId: '',
    shiftName: '',
    shiftHours: '',
    status: 'ACTIVE',
    joiningDate: '',
  };

  return buildProfileFromStaff(fallbackStaff, user, role);
}

/**
 * Access-controlled lookup by ID / Employee Code
 * Stage 3 Requirement: Prevent regular users from accessing another employee's private profile by changing a URL or identifier.
 */
export function getStaffProfileById(
  targetIdOrCode: string,
  currentUser: User | null,
  currentRole: RoleType
): { profile: ExtendedStaffProfile | null; error?: string } {
  const myProfile = getStaffProfileForUser(currentUser, currentRole);

  if (!targetIdOrCode || targetIdOrCode === 'me' || targetIdOrCode === myProfile.id || targetIdOrCode === myProfile.employment.employeeCode) {
    return { profile: myProfile };
  }

  // Check if current user has administrative permissions to view other staff records
  const isAdmin = currentRole === RoleType.HOSPITAL_ADMIN || currentRole === RoleType.SUPER_ADMIN;

  if (!isAdmin) {
    return {
      profile: myProfile,
      error: 'Access Restricted: You are only authorized to view your own staff profile.',
    };
  }

  // Find target staff member
  const allStaff = getHospitalStaff();
  const found = allStaff.find(
    (s) => s.id === targetIdOrCode || s.employeeCode.toLowerCase() === targetIdOrCode.toLowerCase()
  );

  if (!found) {
    return {
      profile: null,
      error: `Staff record with ID or code "${targetIdOrCode}" was not found.`,
    };
  }

  return { profile: buildProfileFromStaff(found) };
}
