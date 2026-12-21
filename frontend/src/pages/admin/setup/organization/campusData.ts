// The campus shapes (building, floor, ward, room, bed), their code and count helpers, the demo hospital's sample campus
// and the demo's campus store (step 20, 13 Dec 2026). Moved unchanged out of the old CampusInfrastructureSection.tsx,
// whose ~4,800-line campus screen was never shown (the live page is views/AdminCampusView.tsx, on the server). On a
// client hospital getCampusBuildings() is empty and saveCampusBuildings() refuses when signed in.
import { isClientCopy } from '../../../../components/onboarding/useHospitalBrand';
import { signedInToServer } from '../../../../services/signedIn';
import { ageShort } from '../../../../lib/age';

// ============================================================================
// DATA MODELS
// ============================================================================

export interface InpatientCareDetails {
  patientName: string;
  uhid: string;
  ipdAdmissionNo: string;
  admissionDate: string;
  age: number;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  diagnosis: string;
  acuity: 'STABLE' | 'GUARDED' | 'CRITICAL' | 'OBSERVATION';

  // Attending Doctors (Primary + Cross-Consultants)
  primaryDoctor: { id: string; name: string; specialty: string; phone?: string };
  consultingDoctors: Array<{ id: string; name: string; specialty: string; role: string }>;

  // Nursing & Compounder Staff
  primaryNurse: { id: string; name: string; shift: 'Morning' | 'Evening' | 'Night' };
  compounder?: { id: string; name: string; duty: string };

  // Sanitation & Housekeeping Staff
  assignedCleaner?: { id: string; name: string; shift: string };
  cleanlinessStatus: 'SANITIZED' | 'NEEDS_CLEANING' | 'CLEANING_IN_PROGRESS';
  lastCleanedAt?: string;

  // Vitals
  vitals?: { bp: string; pulse: string; spo2: string; temp: string };

  // Patient In-Hospital Journey
  hospitalJourney?: PatientHospitalJourney;
}

export interface PatientHospitalJourney {
  opdArrival: {
    dateTime: string;
    department: string;
    doctorName: string;
    chiefComplaint: string;
    initialAssessment: string;
  };
  ipdAdmission: {
    decisionTime: string;
    admittingDoctor: string;
    admissionReason: string;
    admissionType: string;
    urgentOrders: string[];
  };
  clinicalCourse: {
    currentStatus: string;
    investigationsDone: string[];
    medicationsActive: string[];
    allergies: string[];
  };
}

export interface BedHistoryLogEntry {
  id: string;
  stage: 'CURRENT_OCCUPANT' | 'CLEANING' | 'MAINTENANCE' | 'PAST_PATIENT';
  title: string;
  timestamp: string;
  duration?: string;
  actorOrPatient: string;
  metaBadge: string;
  badgeVariant: 'active' | 'success' | 'warning' | 'purple' | 'neutral';
  details: string;
  admittedAt?: string;
  dischargedAt?: string;
  formNumber?: string;
}

export interface BedNode {
  id: string;
  bedNumber: string;
  bedType:
  | 'Standard Ward Bed'
  | 'Motorized ICU Ventilator'
  | 'Semi-Fowler'
  | 'Deluxe Suite'
  | 'Pediatric Crib'
  | 'Emergency Stretcher';
  dailyTariff: number;
  status: 'AVAILABLE' | 'OCCUPIED' | 'RESERVED' | 'MAINTENANCE';
  notes?: string;
  roomNumber?: string;
  roomType?: string;

  inpatientDetails?: InpatientCareDetails;
  cleanlinessStatus?: 'SANITIZED' | 'NEEDS_CLEANING' | 'CLEANING_IN_PROGRESS';
  lastCleanedAt?: string;
  assignedCleaner?: string;
  bedHistory?: BedHistoryLogEntry[];
}

export interface RoomNode {
  id: string;
  roomNumber: string;
  roomType:
  | 'Consultation Room'
  | 'Procedure Room'
  | 'Doctor Chamber'
  | 'Private Inpatient Room'
  | 'OT Suite'
  | 'Daycare Unit';
  capacity: number;
  departmentName?: string;
  status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE';
  attendingStaff?: {
    doctorName?: string;
    nurseOrCompounder?: string;
    statusNote?: string;
  };
}

export interface WardStaffRoster {
  supervisorNurse: string;
  onDutyNurses: Array<{ name: string; shift: string; grade: string }>;
  compounders: Array<{ name: string; duty: string; contact?: string }>;
  cleaners: Array<{ name: string; shift: string; lastRound: string }>;
  roundingDoctors: Array<{ name: string; department: string; roundTime: string }>;
}

export interface WardNode {
  id: string;
  code?: string;
  name: string;
  wardType:
  | 'General Ward'
  | 'ICU Ward'
  | 'NICU Ward'
  | 'Pediatric Ward'
  | 'Male Ward'
  | 'Female Ward'
  | 'Maternity Ward'
  | 'Isolation Ward'
  | 'VIP Suite Ward';
  supervisorNurse: string;
  nursingStation: string;
  departmentName?: string;
  beds: BedNode[];
  staffRoster?: WardStaffRoster;
}

// Utility to generate automatic standard Ward Code: building code - ward code - floor code - index
// Helper to clean and abbreviate floor codes into concise form (e.g. "FL-0" -> "F0", "FL-1" -> "F1", "FL-ER" -> "FER")
export const cleanFloorCode = (floorCode: string): string => {
  const upper = (floorCode || 'F0').trim().toUpperCase().replace(/\s+/g, '');
  if (upper.startsWith('FL-')) {
    return 'F' + upper.slice(3);
  }
  if (upper.startsWith('FL') && upper.length > 2 && !isNaN(Number(upper.slice(2)))) {
    return 'F' + upper.slice(2);
  }
  return upper.startsWith('F') ? upper : `F${upper}`;
};

// Utility to generate concise standard Ward Code: [BuildingCode]-[FloorCode]-[WardPrefix][Index]
// e.g. BLD2-F0-W1
export const generateWardCode = (
  buildingCode: string,
  floorCode: string,
  wardIndex: number,
  wardPrefix: string = 'W'
): string => {
  const cleanBuilding = (buildingCode || 'BLD').trim().toUpperCase().replace(/\s+/g, '');
  const cleanFloor = cleanFloorCode(floorCode);
  const prefix = (wardPrefix || 'W').trim().toUpperCase().replace(/\s+/g, '');
  return `${cleanBuilding}-${cleanFloor}-${prefix}${wardIndex}`;
};

// Utility to generate concise standard Room Code: [WardCode]-[RoomPrefix][Index]
// e.g. BLD2-F0-W1-R1
export const generateRoomCode = (
  wardCode: string,
  roomIndex: number,
  roomPrefix: string = 'R'
): string => {
  const cleanWard = (wardCode || 'WD').trim().toUpperCase();
  const prefix = (roomPrefix || 'R').trim().toUpperCase().replace(/\s+/g, '');
  return `${cleanWard}-${prefix}${roomIndex}`;
};

// Utility to generate concise standard Bed Code: [RoomCode]-[BedPrefix][Index]
// e.g. BLD2-F0-W1-R1-B01
export const generateBedCode = (
  roomCode: string,
  bedIndex: number,
  prefix: string = 'B'
): string => {
  const cleanRoom = (roomCode || 'RM').trim().toUpperCase();
  const bedPadded = bedIndex.toString().padStart(2, '0');
  return `${cleanRoom}-${prefix}${bedPadded}`;
};

// Formula to locate the bed:
// formula = building code - Ward Code - Floor Code - Ward Index - Bed Code
// e.g. BLD1-WD1-F0-W1-B01
export const generateBedLocatorCode = (
  buildingCode: string,
  wardCode: string,
  floorCode: string,
  wardIndex: number,
  bedIndex: number,
  bedPrefix: string = 'B'
): string => {
  const cleanBuilding = (buildingCode || 'BLD').trim().toUpperCase().replace(/\s+/g, '');
  const cleanWard = (wardCode || 'WD').trim().toUpperCase().replace(/\s+/g, '');
  const cleanFloor = cleanFloorCode(floorCode);
  const cleanWardIndex = `W${wardIndex}`;
  const bedPadded = bedIndex.toString().padStart(2, '0');
  return `${cleanBuilding}-${cleanWard}-${cleanFloor}-${cleanWardIndex}-${bedPrefix}${bedPadded}`;
};

// Helper to distribute beds across rooms in a ward
export interface RoomBedGroup {
  roomIndex: number;
  roomCode: string;
  beds: Array<{
    bedIndex: number;
    globalBedIndex: number;
    bedCode: string;
  }>;
}

export const getRoomBedCounts = (
  roomCount: number,
  bedCount: number,
  storedAllocations?: Record<number, number>
): Record<number, number> => {
  const safeRooms = Math.max(1, Number(roomCount) || 1);
  const totalBeds = Math.max(0, Number(bedCount) || 0);

  // If storedAllocations exists, validate whether it matches the current roomCount and bedCount
  if (storedAllocations) {
    const currentSum = Object.entries(storedAllocations)
      .filter(([r]) => Number(r) >= 1 && Number(r) <= safeRooms)
      .reduce((sum, [, count]) => sum + (Number(count) || 0), 0);

    if (currentSum === totalBeds) {
      const result: Record<number, number> = {};
      for (let r = 1; r <= safeRooms; r++) {
        result[r] = Number(storedAllocations[r]) || 0;
      }
      return result;
    }
  }

  // Otherwise, compute balanced initial distribution
  const result: Record<number, number> = {};
  const base = Math.floor(totalBeds / safeRooms);
  const rem = totalBeds % safeRooms;
  for (let r = 1; r <= safeRooms; r++) {
    result[r] = base + (r <= rem ? 1 : 0);
  }
  return result;
};

export const getWardRoomBedDistribution = (
  wardCode: string,
  roomCount: number,
  bedCount: number,
  roomBedCounts?: Record<number, number>,
  customBedCodes?: Record<number, string>
): RoomBedGroup[] => {
  const safeRooms = Math.max(1, Number(roomCount) || 1);
  const totalBeds = Math.max(0, Number(bedCount) || 0);
  const alloc = getRoomBedCounts(safeRooms, totalBeds, roomBedCounts);

  let currentGlobalIdx = 1;
  const groups: RoomBedGroup[] = [];

  for (let r = 1; r <= safeRooms; r++) {
    const bedsInThisRoom = alloc[r] || 0;
    const roomCode = generateRoomCode(wardCode, r);
    const roomBeds: RoomBedGroup['beds'] = [];

    for (let b = 1; b <= bedsInThisRoom; b++) {
      const gIdx = currentGlobalIdx;
      const bedCode =
        customBedCodes?.[gIdx] ||
        generateBedCode(roomCode, b);
      roomBeds.push({
        bedIndex: b,
        globalBedIndex: gIdx,
        bedCode,
      });
      currentGlobalIdx++;
    }

    groups.push({
      roomIndex: r,
      roomCode,
      beds: roomBeds,
    });
  }

  return groups;
};

export interface FloorNode {
  id: string;
  floorNumber: string;
  code: string;
  wing: string;
  accessZone: string;
  rooms: RoomNode[];
  wards: WardNode[];
}

export interface BuildingNode {
  id: string;
  code: string;
  name: string;
  buildingType:
  | 'Main Clinical Hospital Tower'
  | 'Emergency & Trauma Center'
  | 'Diagnostic & Oncology Pavilion'
  | 'Surgical & Inpatient Block'
  | 'Administration & Ambulatory Pavilion';
  // Enterprise Specifications
  totalFloorsCount: number;
  basementCount: number;
  buildingAdmin: string;
  intercomExt: string;
  operatingHours: string;
  fireNocStatus: 'APPROVED' | 'RENEWAL_DUE' | 'INSPECTION_PENDING';
  fireZone: string;
  powerBackupKva: number;
  hasCentralOxygen: boolean;
  stretcherLifts: number;
  utilities: string;
  floors: FloorNode[];
}

// Ward Blueprint Draft used inside Floor Blueprint Draft
export interface WardDraft {
  id: string;
  wardName: string;
  wardCode: string;
  wardType: WardNode['wardType'] | string;
  roomCount: number;
  bedType: BedNode['bedType'] | string;
  bedCount: number;
  dailyTariff: number;
  customBedCodes?: Record<number, string>;
  roomBedCounts?: Record<number, number>;
  roomTariffs?: Record<number, number>;
}

// Floor Blueprint Draft used during Building Provisioning
export interface FloorDraft {
  id: string;
  floorNumber: string;
  code: string;
  wing: string;
  roomDept: string;
  supervisorNurse: string;
  wards: WardDraft[];
}

// Helper to compute formatted admission time and stay duration
export const getOccupiedStayDuration = (admissionDateStr?: string) => {
  if (!admissionDateStr) return { formattedTime: 'Admitted recently', daysStay: 'Day 1' };

  const parsed = new Date(admissionDateStr.replace(' ', 'T'));
  const isValid = !isNaN(parsed.getTime());

  const formattedTime = isValid
    ? parsed.toLocaleDateString('en-US', { day: 'numeric', month: 'short' }) + ', ' +
      parsed.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
    : admissionDateStr;

  const now = new Date();
  const diffMs = isValid ? Math.max(0, now.getTime() - parsed.getTime()) : 0;
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));

  let daysStay = '';
  if (diffHours < 20) {
    daysStay = diffHours <= 1 ? 'Just Admitted' : `${diffHours} hrs (Day 1)`;
  } else {
    const daysCount = Math.max(1, Math.round(diffHours / 24));
    daysStay = `${daysCount} ${daysCount === 1 ? 'Day' : 'Days'} Stay`;
  }

  return { formattedTime, daysStay };
};

// Helper to generate in-depth hospital journey for a patient
export const getPatientHospitalJourney = (pt?: InpatientCareDetails, bed?: BedNode): PatientHospitalJourney => {
  if (pt?.hospitalJourney) return pt.hospitalJourney;

  const admitDate = pt?.admissionDate || '2026-09-16 22:45';
  const opdTime = admitDate.includes(' ')
    ? admitDate.split(' ')[0] + ' 19:30'
    : '2026-09-16 19:30';

  const docName = pt?.primaryDoctor?.name || 'Dr. Neil Patrick';
  const docSpec = pt?.primaryDoctor?.specialty || 'Emergency & Trauma';
  const diagnosis = pt?.diagnosis || 'Acute Medical Observation';

  return {
    opdArrival: {
      dateTime: opdTime,
      department: docSpec.includes('Emergency') ? 'Emergency & Urgent Triage OPD' : 'General Medicine OPD',
      doctorName: 'Dr. Sarah Jenkins (OPD Consultant)',
      chiefComplaint: diagnosis.includes('Trauma')
        ? 'Severe acute lower abdominal pain, guarding & dizziness post accident'
        : diagnosis.includes('Pneumonia')
          ? 'High fever (102°F), productive cough & dyspnea for 3 days'
          : diagnosis.includes('Hip')
            ? 'Post-operative mobilization check & acute surgical wound pain'
            : diagnosis.includes('ARDS')
              ? 'Severe acute respiratory distress & falling oxygen saturation (< 88%)'
              : 'Acute clinical symptoms requiring secondary evaluation',
      initialAssessment: diagnosis.includes('Trauma')
        ? 'Hemodynamically unstable with guarding; peritoneal signs present. Fast Ultrasound ordered.'
        : 'Symptomatic presentation requiring immediate stabilization & inpatient bed monitoring.',
    },
    ipdAdmission: {
      decisionTime: admitDate,
      admittingDoctor: `${docName} (${docSpec})`,
      admissionReason: `Admission approved for immediate Inpatient Bed monitoring and targeted therapeutic regimen for ${diagnosis}.`,
      admissionType: 'Emergency Triage Admission',
      urgentOrders: [
        'NPO / IV fluid resuscitation line initiated',
        'Urgent cross-match & STAT blood count',
        'Continuous multipara vitals telemetry',
        'Cross-consultation with specialty team',
      ],
    },
    clinicalCourse: {
      currentStatus: `Patient is currently in ${pt?.acuity || 'GUARDED'} condition under active ward nursing protocol.`,
      investigationsDone: [
        'Complete Blood Count (CBC) & Serum Electrolytes (STAT)',
        'Point-of-Care Ultrasound (POCUS) / Imaging completed',
        'Daily morning metabolic panel & arterial blood gas check',
      ],
      medicationsActive: [
        'IV Broad-spectrum antibiotic coverage',
        'Analgesic pain control via infusion pump',
        'Thromboprophylaxis & gastric mucosal protection',
      ],
      allergies: ['Penicillin (Moderate Rash)', 'NSAIDs (Mild Gastric Irritation)'],
    },
  };
};

// Helper to generate chronological bed history and audit logs
// Helper to generate chronological bed history and audit logs:
// Ordered chronologically from OLDEST history at TOP to LATEST occupant at BOTTOM.
export const getBedHistoryList = (bed: BedNode): BedHistoryLogEntry[] => {
  if (bed.bedHistory && bed.bedHistory.length > 0) return bed.bedHistory;

  const pt = bed.inpatientDetails;
  const isOccupied = bed.status === 'OCCUPIED' && pt;

  const entries: BedHistoryLogEntry[] = [];

  // 1. OLDEST HISTORY (UP / TOP): Prior Inpatient Occupant (Discharged)
  entries.push({
    id: `hist-past-elena-${bed.id}`,
    stage: 'PAST_PATIENT',
    title: 'Prior Inpatient Occupant (Discharged)',
    timestamp: '04 Sep 2026, 14:20 - 07 Sep 2026, 11:00',
    admittedAt: '04 Sep 2026, 14:20',
    dischargedAt: '07 Sep 2026, 11:00',
    duration: '3 Days Stay',
    actorOrPatient: 'Elena Rostova (UHID-0871, 38y / F)',
    metaBadge: 'DISCHARGED STABLE',
    badgeVariant: 'neutral',
    details: 'Acute Bronchial Spasm & Oxygen Therapy. Admitted via Emergency Triage. Attending: Dr. Sarah Jenkins (Pulmonology). Patient stabilized and discharged home.',
  });

  // 2. Bed Maintenance & Mechanical Overhaul (3 Days took for bed maintenance)
  entries.push({
    id: `hist-maint-overhaul-${bed.id}`,
    stage: 'MAINTENANCE',
    title: 'Major Bed Maintenance & Mechanical Overhaul',
    timestamp: '07 Sep 2026, 12:00 - 10 Sep 2026, 16:30',
    duration: '3 Days took for bed maintenance',
    formNumber: 'Form #BM-2026-089 (Biomedical Safety & Mechanical Overhaul)',
    actorOrPatient: 'Biomedical Engineering Unit (Eng. Victor Stone)',
    metaBadge: '3 DAYS MAINTENANCE • PASSED',
    badgeVariant: 'warning',
    details: 'Bed taken out of clinical service for 3 days: Hydraulic elevation motor actuator replacement, caster brake lock overhaul, motorized tilt re-calibration, and electrical safety certification approved.',
  });

  // 3. Post-Maintenance Deep Terminal Sanitization
  entries.push({
    id: `hist-clean-post-maint-${bed.id}`,
    stage: 'CLEANING',
    title: 'Post-Maintenance Deep Terminal Sanitization',
    timestamp: '10 Sep 2026, 17:00 - 18:30',
    duration: '1 hr 30 mins',
    formNumber: 'Sanitation Checklist #SC-4412',
    actorOrPatient: 'Housekeeping Operations (Ramesh Kumar)',
    metaBadge: 'SANITIZED & CLEARED',
    badgeVariant: 'success',
    details: 'High-level chemical surface disinfection, sterile mattress dressing, and medical gas pipeline outlet flow check completed.',
  });

  // 4. Previous Inpatient Occupant (Discharged)
  entries.push({
    id: `hist-past-arthur-${bed.id}`,
    stage: 'PAST_PATIENT',
    title: 'Previous Inpatient Occupant (Discharged)',
    timestamp: '11 Sep 2026, 09:15 - 15 Sep 2026, 17:45',
    admittedAt: '11 Sep 2026, 09:15',
    dischargedAt: '15 Sep 2026, 17:45',
    duration: '4 Days Stay',
    actorOrPatient: 'Arthur D. Pendelton (UHID-0982, 54y / M)',
    metaBadge: 'DISCHARGED STABLE',
    badgeVariant: 'neutral',
    details: 'Post-Laparoscopic Cholecystectomy Recovery. Admitted from Day Care Surgery. Attending: Dr. Robert Vance (General Surgery). Discharged after surgical wound check.',
  });

  // 5. Terminal Sanitization & Inpatient Linen Replacement
  entries.push({
    id: `hist-clean-prep-${bed.id}`,
    stage: 'CLEANING',
    title: 'Terminal Sanitization & Inpatient Linen Replacement',
    timestamp: '16 Sep 2026, 21:15 - 22:00',
    duration: '45 mins',
    formNumber: 'Sanitation Record #SR-9021',
    actorOrPatient: pt?.assignedCleaner?.name || bed.assignedCleaner || 'Housekeeping Operations (Ramesh Kumar)',
    metaBadge: 'SANITIZED & VERIFIED',
    badgeVariant: 'success',
    details: 'Deep antimicrobial surface wipe, linen strip, and sterile mattress cover applied prior to patient admission.',
  });

  // 6. LATEST / CURRENT OCCUPANT (AT THE BOTTOM / DOWNSIDE)
  if (isOccupied && pt) {
    const { formattedTime, daysStay } = getOccupiedStayDuration(pt.admissionDate);
    entries.push({
      id: `hist-curr-${bed.id}`,
      stage: 'CURRENT_OCCUPANT',
      title: 'Current Inpatient Occupant (Active)',
      timestamp: `${formattedTime} - Present`,
      admittedAt: formattedTime,
      dischargedAt: 'Active Inpatient (Present)',
      duration: `⏳ ${daysStay}`,
      actorOrPatient: `${pt.patientName} (${pt.uhid}, ${ageShort(pt.age)} / ${pt.gender})`,
      metaBadge: `ACTIVE • ${pt.acuity}`,
      badgeVariant: 'active',
      details: `Primary Diagnosis: ${pt.diagnosis} | Lead Doctor: ${pt.primaryDoctor.name} (${pt.primaryDoctor.specialty}) | Nurse: ${pt.primaryNurse.name}`,
    });
  } else if (bed.status === 'MAINTENANCE') {
    entries.push({
      id: `hist-maint-now-${bed.id}`,
      stage: 'MAINTENANCE',
      title: 'Active Biomedical Maintenance & Safety Inspection',
      timestamp: 'In Progress (Started Today, 08:00 AM)',
      duration: 'Ongoing Maintenance',
      formNumber: 'Form #BM-2026-112',
      actorOrPatient: 'Biomedical Engineering Unit (Eng. Victor Stone)',
      metaBadge: 'MAINTENANCE ACTIVE',
      badgeVariant: 'warning',
      details: bed.notes || 'Undergoing calibration, hydraulic actuator inspection, and safety verification.',
    });
  } else {
    entries.push({
      id: `hist-avail-${bed.id}`,
      stage: 'CLEANING',
      title: 'Ready for Admission • Sanitized Stage',
      timestamp: 'Today, 08:30 AM',
      duration: 'Ready for Next Patient',
      actorOrPatient: bed.assignedCleaner || 'Housekeeping Operations',
      metaBadge: 'AVAILABLE',
      badgeVariant: 'success',
      details: 'Bed sanitized, freshly dressed with sterile linens, and multi-para monitor calibrated. Ready for immediate patient allocation.',
    });
  }

  return entries;
};

// 1 Primary Hospital Complex default template
export const defaultCampusTemplate: BuildingNode[] = [
  {
    id: 'bld-main-1',
    code: 'BLD-MAIN-01',
    name: 'North Central Hospital Tower',
    buildingType: 'Main Clinical Hospital Tower',
    totalFloorsCount: 3,
    basementCount: 1,
    buildingAdmin: 'Eng. Victor Stone (Facility Ops)',
    intercomExt: 'Ext: 101',
    operatingHours: '24/7 Continuous Emergency & Inpatient',
    fireNocStatus: 'APPROVED',
    fireZone: 'Zone A & B (Automated Sprinklers & Wet Risers)',
    powerBackupKva: 500,
    hasCentralOxygen: true,
    stretcherLifts: 2,
    utilities: 'Dual Substation (500kVA DG Backup), Liquid O2 Manifold (LMO)',
    floors: [
      {
        id: 'fl-main-0',
        floorNumber: 'Ground Floor (Level 0)',
        code: 'FL-0',
        wing: 'Emergency Triage & Ambulatory Care',
        accessZone: '24/7 Emergency & Public Open Access',
        rooms: [
          {
            id: 'rm-101',
            roomNumber: 'OPD-101',
            roomType: 'Consultation Room',
            capacity: 1,
            departmentName: 'General Medicine',
            status: 'AVAILABLE',
            attendingStaff: { doctorName: 'Dr. Sarah Jenkins', nurseOrCompounder: 'Nurse Lisa Wong', statusNote: 'Active OPD Roster' },
          },
          {
            id: 'rm-102',
            roomNumber: 'OPD-102',
            roomType: 'Consultation Room',
            capacity: 1,
            departmentName: 'Cardiology',
            status: 'OCCUPIED',
            attendingStaff: { doctorName: 'Dr. Robert Vance', nurseOrCompounder: 'Compounder Dev Sharma', statusNote: 'Patient In Chamber' },
          },
          {
            id: 'rm-103',
            roomNumber: 'OPD-103',
            roomType: 'Consultation Room',
            capacity: 1,
            departmentName: 'Orthopedics',
            status: 'AVAILABLE',
            attendingStaff: { doctorName: 'Dr. Marcus Brody', nurseOrCompounder: 'Nurse Paul Davis', statusNote: 'Slot Available' },
          },
          {
            id: 'rm-104',
            roomNumber: 'TRIAGE-01',
            roomType: 'Procedure Room',
            capacity: 2,
            departmentName: 'Emergency & Trauma',
            status: 'AVAILABLE',
            attendingStaff: { doctorName: 'Dr. Neil Patrick', nurseOrCompounder: 'Sister Clara Oswald', statusNote: 'Emergency Triage Open' },
          },
        ],
        wards: [
          {
            id: 'wd-0-1',
            code: 'ER-OBS',
            name: 'Emergency Observation Unit',
            wardType: 'General Ward',
            supervisorNurse: 'Sister Clara Oswald, RN',
            nursingStation: 'Station 0-A',
            departmentName: 'Emergency & Trauma (ER)',
            staffRoster: {
              supervisorNurse: 'Sister Clara Oswald, RN',
              onDutyNurses: [
                { name: 'Sister Clara Oswald', shift: 'Day Shift (Lead)', grade: 'RN-BSN' },
                { name: 'Nurse Emily Vance', shift: 'Day Shift', grade: 'Staff Nurse' },
              ],
              compounders: [
                { name: 'Dev Sharma', duty: 'Trauma Dressing & IV Cannulation', contact: 'Ext: 201' },
              ],
              cleaners: [
                { name: 'Ramesh Kumar', shift: 'Shift A (Sanitation)', lastRound: '25 mins ago' },
              ],
              roundingDoctors: [
                { name: 'Dr. Neil Patrick', department: 'Emergency Medicine', roundTime: '08:15 AM' },
                { name: 'Dr. Robert Vance', department: 'Internal Medicine Consult', roundTime: '09:00 AM' },
              ],
            },
            beds: [
              {
                id: 'b-0-1',
                bedNumber: 'ER-OBS-01',
                roomNumber: 'Room 1',
                roomType: 'Private',
                bedType: 'Emergency Stretcher',
                dailyTariff: 180,
                status: 'OCCUPIED',
                cleanlinessStatus: 'SANITIZED',
                lastCleanedAt: 'Today, 08:30 AM',
                assignedCleaner: 'Ramesh Kumar',
                inpatientDetails: {
                  patientName: 'James Sullivan',
                  uhid: 'UHID-1049',
                  ipdAdmissionNo: 'IPD-2026-081',
                  admissionDate: '2026-09-16 22:45',
                  age: 48,
                  gender: 'MALE',
                  diagnosis: 'Acute Abdominal Trauma - Post Observation',
                  acuity: 'GUARDED',
                  primaryDoctor: { id: 'd-1', name: 'Dr. Neil Patrick', specialty: 'Emergency & Trauma', phone: '+1 555-0192' },
                  consultingDoctors: [
                    { id: 'd-2', name: 'Dr. Robert Vance', specialty: 'General Surgery Consult', role: 'Abdominal Evaluation' },
                    { id: 'd-3', name: 'Dr. Sarah Jenkins', specialty: 'Internal Medicine', role: 'Metabolic Monitoring' },
                  ],
                  primaryNurse: { id: 'n-1', name: 'Sister Clara Oswald, RN', shift: 'Morning' },
                  compounder: { id: 'c-1', name: 'Dev Sharma', duty: 'IV Antibiotics & Fluid Line' },
                  assignedCleaner: { id: 'cl-1', name: 'Ramesh Kumar', shift: 'Morning Shift' },
                  cleanlinessStatus: 'SANITIZED',
                  lastCleanedAt: 'Today, 08:30 AM',
                  vitals: { bp: '128/84', pulse: '82 bpm', spo2: '98%', temp: '98.6 °F' },
                },
              },
              {
                id: 'b-0-2',
                bedNumber: 'ER-OBS-02',
                roomNumber: 'Room 2',
                roomType: 'Semi-Private',
                bedType: 'Emergency Stretcher',
                dailyTariff: 180,
                status: 'OCCUPIED',
                cleanlinessStatus: 'SANITIZED',
                lastCleanedAt: 'Today, 07:15 AM',
                assignedCleaner: 'Ramesh Kumar',
                inpatientDetails: {
                  patientName: 'Maria Rodriguez',
                  uhid: 'UHID-1054',
                  ipdAdmissionNo: 'IPD-2026-085',
                  admissionDate: '2026-09-17 06:10',
                  age: 34,
                  gender: 'FEMALE',
                  diagnosis: 'Hypertensive Urgency & Severe Migraine',
                  acuity: 'STABLE',
                  primaryDoctor: { id: 'd-1', name: 'Dr. Neil Patrick', specialty: 'Emergency Medicine' },
                  consultingDoctors: [
                    { id: 'd-4', name: 'Dr. Arthur Pendelton', specialty: 'Neurology Consult', role: 'CT Angio Review' },
                  ],
                  primaryNurse: { id: 'n-2', name: 'Nurse Emily Vance, RN', shift: 'Morning' },
                  compounder: { id: 'c-1', name: 'Dev Sharma', duty: 'BP Monitoring & IV Infusion' },
                  assignedCleaner: { id: 'cl-1', name: 'Ramesh Kumar', shift: 'Morning Shift' },
                  cleanlinessStatus: 'SANITIZED',
                  lastCleanedAt: 'Today, 07:15 AM',
                  vitals: { bp: '158/96', pulse: '88 bpm', spo2: '99%', temp: '98.8 °F' },
                },
              },
              {
                id: 'b-0-3',
                bedNumber: 'ER-OBS-03',
                roomNumber: 'Room 2',
                roomType: 'Semi-Private',
                bedType: 'Emergency Stretcher',
                dailyTariff: 180,
                status: 'AVAILABLE',
                cleanlinessStatus: 'SANITIZED',
                lastCleanedAt: 'Today, 09:10 AM',
                assignedCleaner: 'Ramesh Kumar',
              },
              {
                id: 'b-0-4',
                bedNumber: 'ER-OBS-04',
                roomNumber: 'Room 3',
                roomType: 'General Ward',
                bedType: 'Emergency Stretcher',
                dailyTariff: 180,
                status: 'MAINTENANCE',
                notes: 'Hydraulic lever calibration & sterilization cycle',
                cleanlinessStatus: 'CLEANING_IN_PROGRESS',
                assignedCleaner: 'Sunita Bai',
              },
              {
                id: 'b-0-5',
                bedNumber: 'ER-OBS-05',
                roomNumber: 'Room 3',
                roomType: 'General Ward',
                bedType: 'Emergency Stretcher',
                dailyTariff: 180,
                status: 'AVAILABLE',
                cleanlinessStatus: 'SANITIZED',
                lastCleanedAt: 'Today, 06:40 AM',
                assignedCleaner: 'Ramesh Kumar',
              },
              {
                id: 'b-0-6',
                bedNumber: 'ER-OBS-06',
                roomNumber: 'Room 4',
                roomType: 'General Ward',
                bedType: 'Emergency Stretcher',
                dailyTariff: 180,
                status: 'AVAILABLE',
                cleanlinessStatus: 'NEEDS_CLEANING',
                lastCleanedAt: 'Yesterday, 22:00',
                assignedCleaner: 'Pending Housekeeping Call',
              },
            ],
          },
        ],
      },
      {
        id: 'fl-main-1',
        floorNumber: 'First Floor (Level 1)',
        code: 'FL-1',
        wing: 'General Inpatient Wards (Male / Female)',
        accessZone: 'Authorized Inpatient Visitors',
        rooms: [
          {
            id: 'rm-110',
            roomNumber: 'NURSE-STN-1A',
            roomType: 'Doctor Chamber',
            capacity: 4,
            departmentName: 'Inpatient Department (IPD)',
            status: 'OCCUPIED',
            attendingStaff: { doctorName: 'Dr. Robert Vance', nurseOrCompounder: 'Marcus Bell, BSN', statusNote: 'Inpatient Shift Handover' },
          },
          {
            id: 'rm-111',
            roomNumber: 'TREATMENT-1A',
            roomType: 'Procedure Room',
            capacity: 1,
            departmentName: 'Inpatient Department (IPD)',
            status: 'AVAILABLE',
            attendingStaff: { nurseOrCompounder: 'Compounder Anil Verma', statusNote: 'Sterile Dressing Cart Ready' },
          },
        ],
        wards: [
          {
            id: 'wd-1-1',
            name: 'Central Male Medical Inpatient Ward',
            wardType: 'Male Ward',
            supervisorNurse: 'Marcus Bell, BSN',
            nursingStation: 'Station 1-A',
            departmentName: 'Inpatient Department (IPD)',
            staffRoster: {
              supervisorNurse: 'Marcus Bell, BSN',
              onDutyNurses: [
                { name: 'Marcus Bell', shift: 'Day Shift (Lead)', grade: 'BSN' },
                { name: 'Nurse David Cho', shift: 'Day Shift', grade: 'Staff Nurse' },
              ],
              compounders: [
                { name: 'Anil Verma', duty: 'Wound Dressings & Post-Op Drain Care', contact: 'Ext: 301' },
              ],
              cleaners: [
                { name: 'Mohan Lal', shift: 'General Sanitation', lastRound: '40 mins ago' },
              ],
              roundingDoctors: [
                { name: 'Dr. Robert Vance', department: 'Head of Internal Medicine', roundTime: '10:00 AM' },
                { name: 'Dr. Kevin Zhao', department: 'Nephrology Rounds', roundTime: '11:15 AM' },
              ],
            },
            beds: [
              {
                id: 'b-male-1',
                bedNumber: 'BED-M-01',
                roomNumber: 'RM-M101',
                bedType: 'Standard Ward Bed',
                dailyTariff: 150,
                status: 'OCCUPIED',
                cleanlinessStatus: 'SANITIZED',
                lastCleanedAt: 'Today, 08:00 AM',
                assignedCleaner: 'Mohan Lal',
                inpatientDetails: {
                  patientName: 'George Washington',
                  uhid: 'UHID-1088',
                  ipdAdmissionNo: 'IPD-2026-092',
                  admissionDate: '2026-09-15 14:00',
                  age: 62,
                  gender: 'MALE',
                  diagnosis: 'Community Acquired Pneumonia - Day 3',
                  acuity: 'STABLE',
                  primaryDoctor: { id: 'd-2', name: 'Dr. Robert Vance', specialty: 'Internal Medicine' },
                  consultingDoctors: [
                    { id: 'd-5', name: 'Dr. Emily Thorne', specialty: 'Pulmonology Consult', role: 'Bronchial Clearance' },
                  ],
                  primaryNurse: { id: 'n-3', name: 'Marcus Bell, BSN', shift: 'Morning' },
                  compounder: { id: 'c-2', name: 'Anil Verma', duty: 'Nebulization & IV Infusion' },
                  assignedCleaner: { id: 'cl-2', name: 'Mohan Lal', shift: 'Morning' },
                  cleanlinessStatus: 'SANITIZED',
                  lastCleanedAt: 'Today, 08:00 AM',
                  vitals: { bp: '122/78', pulse: '76 bpm', spo2: '96%', temp: '99.1 °F' },
                },
              },
              {
                id: 'b-male-2',
                bedNumber: 'BED-M-02',
                roomNumber: 'RM-M101',
                bedType: 'Standard Ward Bed',
                dailyTariff: 150,
                status: 'OCCUPIED',
                cleanlinessStatus: 'SANITIZED',
                lastCleanedAt: 'Today, 08:15 AM',
                assignedCleaner: 'Mohan Lal',
                inpatientDetails: {
                  patientName: 'Robert Chen',
                  uhid: 'UHID-1092',
                  ipdAdmissionNo: 'IPD-2026-094',
                  admissionDate: '2026-09-16 09:30',
                  age: 55,
                  gender: 'MALE',
                  diagnosis: 'Post Total Hip Replacement (Left)',
                  acuity: 'STABLE',
                  primaryDoctor: { id: 'd-6', name: 'Dr. Marcus Brody', specialty: 'Orthopedics & Surgery' },
                  consultingDoctors: [
                    { id: 'd-7', name: 'Dr. Claire Bennett', specialty: 'Physiotherapy & Rehab', role: 'Gait Training' },
                  ],
                  primaryNurse: { id: 'n-4', name: 'Nurse David Cho', shift: 'Morning' },
                  compounder: { id: 'c-2', name: 'Anil Verma', duty: 'Surgical Wound Dressing' },
                  assignedCleaner: { id: 'cl-2', name: 'Mohan Lal', shift: 'Morning' },
                  cleanlinessStatus: 'SANITIZED',
                  lastCleanedAt: 'Today, 08:15 AM',
                  vitals: { bp: '130/82', pulse: '78 bpm', spo2: '98%', temp: '98.4 °F' },
                },
              },
              {
                id: 'b-male-3',
                bedNumber: 'BED-M-03',
                roomNumber: 'RM-M101',
                bedType: 'Standard Ward Bed',
                dailyTariff: 150,
                status: 'AVAILABLE',
                cleanlinessStatus: 'SANITIZED',
                lastCleanedAt: 'Today, 07:00 AM',
                assignedCleaner: 'Mohan Lal',
              },
              {
                id: 'b-male-4',
                bedNumber: 'BED-M-04',
                roomNumber: 'RM-M101',
                bedType: 'Standard Ward Bed',
                dailyTariff: 150,
                status: 'AVAILABLE',
                cleanlinessStatus: 'SANITIZED',
                lastCleanedAt: 'Today, 07:30 AM',
                assignedCleaner: 'Mohan Lal',
              },
            ],
          },
          {
            id: 'wd-1-2',
            name: 'Central Female Medical Inpatient Ward',
            wardType: 'Female Ward',
            supervisorNurse: 'Elena Rostova, RN',
            nursingStation: 'Station 1-B',
            departmentName: 'Inpatient Department (IPD)',
            staffRoster: {
              supervisorNurse: 'Elena Rostova, RN',
              onDutyNurses: [
                { name: 'Elena Rostova', shift: 'Day Shift (Lead)', grade: 'RN' },
                { name: 'Nurse Priya Sharma', shift: 'Day Shift', grade: 'Staff Nurse' },
              ],
              compounders: [
                { name: 'Sunil Nair', duty: 'Post-Op Care & Dressings', contact: 'Ext: 302' },
              ],
              cleaners: [
                { name: 'Sunita Bai', shift: 'Sanitation Ward B', lastRound: '15 mins ago' },
              ],
              roundingDoctors: [
                { name: 'Dr. Sarah Jenkins', department: 'General Medicine', roundTime: '10:30 AM' },
              ],
            },
            beds: [
              {
                id: 'b-fem-1',
                bedNumber: 'BED-F-01',
                roomNumber: 'RM-F101',
                bedType: 'Standard Ward Bed',
                dailyTariff: 150,
                status: 'OCCUPIED',
                cleanlinessStatus: 'SANITIZED',
                lastCleanedAt: 'Today, 08:30 AM',
                assignedCleaner: 'Sunita Bai',
                inpatientDetails: {
                  patientName: 'Sarah Connor',
                  uhid: 'UHID-1102',
                  ipdAdmissionNo: 'IPD-2026-101',
                  admissionDate: '2026-09-15 11:20',
                  age: 44,
                  gender: 'FEMALE',
                  diagnosis: 'Acute Pyelonephritis with Sepsis Watch',
                  acuity: 'GUARDED',
                  primaryDoctor: { id: 'd-3', name: 'Dr. Sarah Jenkins', specialty: 'General Medicine' },
                  consultingDoctors: [
                    { id: 'd-8', name: 'Dr. Kevin Zhao', specialty: 'Nephrology', role: 'Renal Function Monitoring' },
                    { id: 'd-9', name: 'Dr. Amanda Chen', specialty: 'Clinical Microbiology', role: 'Blood Culture & Sensitivities' },
                  ],
                  primaryNurse: { id: 'n-5', name: 'Elena Rostova, RN', shift: 'Morning' },
                  compounder: { id: 'c-3', name: 'Sunil Nair', duty: 'IV Infusions & Fluid Balance' },
                  assignedCleaner: { id: 'cl-3', name: 'Sunita Bai', shift: 'Morning' },
                  cleanlinessStatus: 'SANITIZED',
                  lastCleanedAt: 'Today, 08:30 AM',
                  vitals: { bp: '115/72', pulse: '86 bpm', spo2: '97%', temp: '100.2 °F' },
                },
              },
              {
                id: 'b-fem-2',
                bedNumber: 'BED-F-02',
                roomNumber: 'RM-F101',
                bedType: 'Standard Ward Bed',
                dailyTariff: 150,
                status: 'AVAILABLE',
                cleanlinessStatus: 'SANITIZED',
                lastCleanedAt: 'Today, 07:45 AM',
                assignedCleaner: 'Sunita Bai',
              },
            ],
          },
        ],
      },
      {
        id: 'fl-main-2',
        floorNumber: 'Second Floor (Level 2)',
        code: 'FL-2',
        wing: 'Critical Care & Surgical Suites',
        accessZone: 'Strict Sterile Surgical & ICU Zone',
        rooms: [
          {
            id: 'rm-201',
            roomNumber: 'OT-SUITE-01',
            roomType: 'OT Suite',
            capacity: 1,
            departmentName: 'Operation Theatre & Surgery (OT)',
            status: 'OCCUPIED',
            attendingStaff: { doctorName: 'Dr. Marcus Brody', nurseOrCompounder: 'Surgical Tech Rajiv', statusNote: 'Laparoscopic Case In Progress' },
          },
          {
            id: 'rm-202',
            roomNumber: 'OT-SUITE-02',
            roomType: 'OT Suite',
            capacity: 1,
            departmentName: 'Operation Theatre & Surgery (OT)',
            status: 'AVAILABLE',
            attendingStaff: { nurseOrCompounder: 'Staff Nurse Maria', statusNote: 'Sterilized & Available' },
          },
        ],
        wards: [
          {
            id: 'wd-2-1',
            name: 'Intensive Critical Care Unit (ICU)',
            wardType: 'ICU Ward',
            supervisorNurse: 'Sister Miriam Cruz, CCRN',
            nursingStation: 'Station ICU-Central',
            departmentName: 'Intensive Critical Care (ICU)',
            staffRoster: {
              supervisorNurse: 'Sister Miriam Cruz, CCRN',
              onDutyNurses: [
                { name: 'Miriam Cruz', shift: 'Day Shift (ICU Charge)', grade: 'CCRN' },
                { name: 'Nurse Alan Walker', shift: 'Day Shift (1:1 Bed Care)', grade: 'BSN' },
              ],
              compounders: [
                { name: 'Kishore Kumar', duty: 'Ventilator Circuit & Arterial Line Care', contact: 'Ext: 401' },
              ],
              cleaners: [
                { name: 'Ramesh Kumar (Sterile Certified)', shift: 'Critical Area Clean', lastRound: '10 mins ago' },
              ],
              roundingDoctors: [
                { name: 'Dr. Arthur Pendelton', department: 'Intensivist / Critical Care Head', roundTime: '08:00 AM' },
                { name: 'Dr. Marcus Brody', department: 'Surgical ICU Consult', roundTime: '09:30 AM' },
              ],
            },
            beds: [
              {
                id: 'b-icu-1',
                bedNumber: 'ICU-BED-01',
                roomNumber: 'ICU-POD-01',
                bedType: 'Motorized ICU Ventilator',
                dailyTariff: 450,
                status: 'OCCUPIED',
                cleanlinessStatus: 'SANITIZED',
                lastCleanedAt: 'Today, 08:45 AM',
                assignedCleaner: 'Ramesh Kumar (Sterile)',
                inpatientDetails: {
                  patientName: 'Donald Vance',
                  uhid: 'UHID-1140',
                  ipdAdmissionNo: 'IPD-2026-118',
                  admissionDate: '2026-09-14 03:30',
                  age: 68,
                  gender: 'MALE',
                  diagnosis: 'Acute Respiratory Distress Syndrome (ARDS) on Mechanical Ventilation',
                  acuity: 'CRITICAL',
                  primaryDoctor: { id: 'd-10', name: 'Dr. Arthur Pendelton', specialty: 'Intensive Critical Care', phone: '+1 555-0188' },
                  consultingDoctors: [
                    { id: 'd-11', name: 'Dr. Jonathan Ross', specialty: 'Interventional Pulmonology', role: 'Ventilator Weaning Strategy' },
                    { id: 'd-12', name: 'Dr. Michael Chang', specialty: 'Cardiology Consult', role: 'Echo & Hemodynamic Support' },
                    { id: 'd-13', name: 'Dr. Anita Roy', specialty: 'Infectious Disease', role: 'Targeted Antibiotic Regimen' },
                  ],
                  primaryNurse: { id: 'n-6', name: 'Sister Miriam Cruz, CCRN', shift: 'Morning' },
                  compounder: { id: 'c-4', name: 'Kishore Kumar', duty: 'Arterial Blood Gas & Endotracheal Suction' },
                  assignedCleaner: { id: 'cl-1', name: 'Ramesh Kumar (Sterile Certified)', shift: 'Morning' },
                  cleanlinessStatus: 'SANITIZED',
                  lastCleanedAt: 'Today, 08:45 AM',
                  vitals: { bp: '136/88', pulse: '92 bpm', spo2: '94% (FiO2 50%)', temp: '99.4 °F' },
                },
              },
              {
                id: 'b-icu-2',
                bedNumber: 'ICU-BED-02',
                roomNumber: 'ICU-POD-01',
                bedType: 'Motorized ICU Ventilator',
                dailyTariff: 450,
                status: 'AVAILABLE',
                cleanlinessStatus: 'SANITIZED',
                lastCleanedAt: 'Today, 09:00 AM',
                assignedCleaner: 'Ramesh Kumar (Sterile)',
              },
            ],
          },
        ],
      },
    ],
  },
];

export const wardOpdDaycareA: WardNode = {
  id: 'wd-opd-a',
  code: 'OPD-WD-A',
  name: 'Ward A (OPD Daycare & Observation)',
  wardType: 'General Ward',
  supervisorNurse: 'Nurse Priya Sharma, BSN',
  nursingStation: 'Station Daycare-A',
  departmentName: 'OPD - Outpatient Department',
  staffRoster: {
    supervisorNurse: 'Nurse Priya Sharma, BSN',
    onDutyNurses: [
      { name: 'Nurse Priya Sharma', shift: 'Morning Shift (In-Charge)', grade: 'Lead RN' },
      { name: 'Nurse Lisa Wong', shift: 'Morning Shift', grade: 'Staff Nurse' },
    ],
    compounders: [
      { name: 'Dev Sharma', duty: 'IV Therapy, Nebulization & Cannulation', contact: 'Ext: 211' },
    ],
    cleaners: [
      { name: 'Sunita Bai', shift: 'Daycare Sanitation', lastRound: '15 mins ago' },
    ],
    roundingDoctors: [
      { name: 'Dr. Sarah Jenkins', department: 'General Medicine / Daycare In-Charge', roundTime: '09:00 AM' },
      { name: 'Dr. Michael Chang', department: 'Cardiology Triage', roundTime: '10:30 AM' },
    ],
  },
  beds: [
    {
      id: 'b-opda-01',
      bedNumber: 'Bay A-01',
      roomNumber: 'Room 01 - Short Stay IV Bays',
      roomType: 'Daycare Unit',
      bedType: 'Standard Ward Bed',
      dailyTariff: 120,
      status: 'OCCUPIED',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 08:30 AM',
      assignedCleaner: 'Sunita Bai',
      inpatientDetails: {
        patientName: 'Priya Sharma',
        uhid: 'UHID-2026-0881',
        ipdAdmissionNo: 'OBS-2026-012',
        admissionDate: '2026-09-22 09:30',
        age: 34,
        gender: 'FEMALE',
        diagnosis: 'Acute Gastroenteritis • IV Hydration & Ondansetron',
        acuity: 'OBSERVATION',
        primaryDoctor: { id: 'doc-opd-1', name: 'Dr. Sarah Jenkins', specialty: 'General Medicine', phone: '+1 555-0144' },
        consultingDoctors: [],
        primaryNurse: { id: 'stf-nurse-1', name: 'Nurse Priya Sharma', shift: 'Morning' },
        compounder: { id: 'c-1', name: 'Dev Sharma', duty: 'IV Fluid Maintenance & Serial BP' },
        assignedCleaner: { id: 'cl-1', name: 'Sunita Bai', shift: 'Morning Shift' },
        cleanlinessStatus: 'SANITIZED',
        vitals: { bp: '118/76', pulse: '78 bpm', spo2: '99%', temp: '98.4 °F' },
      },
    },
    {
      id: 'b-opda-02',
      bedNumber: 'Bay A-02',
      roomNumber: 'Room 01 - Short Stay IV Bays',
      roomType: 'Daycare Unit',
      bedType: 'Standard Ward Bed',
      dailyTariff: 120,
      status: 'AVAILABLE',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 09:00 AM',
      assignedCleaner: 'Sunita Bai',
    },
    {
      id: 'b-opda-03',
      bedNumber: 'Bay A-03',
      roomNumber: 'Room 01 - Short Stay IV Bays',
      roomType: 'Daycare Unit',
      bedType: 'Standard Ward Bed',
      dailyTariff: 120,
      status: 'OCCUPIED',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 08:45 AM',
      assignedCleaner: 'Sunita Bai',
      inpatientDetails: {
        patientName: 'Robert Fox',
        uhid: 'UHID-2026-0892',
        ipdAdmissionNo: 'OBS-2026-014',
        admissionDate: '2026-09-22 10:15',
        age: 45,
        gender: 'MALE',
        diagnosis: 'Post-OPD Endoscopy & Colonoscopy Recovery',
        acuity: 'STABLE',
        primaryDoctor: { id: 'doc-opd-2', name: 'Dr. Robert Vance', specialty: 'Gastroenterology', phone: '+1 555-0177' },
        consultingDoctors: [],
        primaryNurse: { id: 'stf-nurse-1', name: 'Nurse Priya Sharma', shift: 'Morning' },
        cleanlinessStatus: 'SANITIZED',
        vitals: { bp: '122/80', pulse: '72 bpm', spo2: '98%', temp: '98.6 °F' },
      },
    },
    {
      id: 'b-opda-04',
      bedNumber: 'Bay A-04',
      roomNumber: 'Room 01 - Short Stay IV Bays',
      roomType: 'Daycare Unit',
      bedType: 'Standard Ward Bed',
      dailyTariff: 120,
      status: 'AVAILABLE',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 09:15 AM',
      assignedCleaner: 'Sunita Bai',
    },
    {
      id: 'b-opda-05',
      bedNumber: 'Bay A-05',
      roomNumber: 'Room 01 - Short Stay IV Bays',
      roomType: 'Daycare Unit',
      bedType: 'Standard Ward Bed',
      dailyTariff: 120,
      status: 'AVAILABLE',
      cleanlinessStatus: 'NEEDS_CLEANING',
      lastCleanedAt: 'Today, 11:30 AM',
      assignedCleaner: 'Housekeeping Turnaround',
    },
    {
      id: 'b-opda-06',
      bedNumber: 'Bay A-06',
      roomNumber: 'Room 01 - Short Stay IV Bays',
      roomType: 'Daycare Unit',
      bedType: 'Standard Ward Bed',
      dailyTariff: 120,
      status: 'AVAILABLE',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 09:30 AM',
      assignedCleaner: 'Sunita Bai',
    },
    {
      id: 'b-opda-07',
      bedNumber: 'Bay A-07',
      roomNumber: 'Room 02 - Asthma & Nebulization Bay',
      roomType: 'Daycare Unit',
      bedType: 'Semi-Fowler',
      dailyTariff: 120,
      status: 'OCCUPIED',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 08:00 AM',
      assignedCleaner: 'Sunita Bai',
      inpatientDetails: {
        patientName: 'Arthur King',
        uhid: 'UHID-2026-0899',
        ipdAdmissionNo: 'OBS-2026-018',
        admissionDate: '2026-09-22 11:00',
        age: 58,
        gender: 'MALE',
        diagnosis: 'Acute Bronchospasm • Salbutamol Nebulization & Low Flow O2',
        acuity: 'OBSERVATION',
        primaryDoctor: { id: 'doc-opd-3', name: 'Dr. Neil Patrick', specialty: 'Pulmonology', phone: '+1 555-0192' },
        consultingDoctors: [],
        primaryNurse: { id: 'stf-nurse-2', name: 'Nurse Emily Vance', shift: 'Morning' },
        cleanlinessStatus: 'SANITIZED',
        vitals: { bp: '134/86', pulse: '94 bpm', spo2: '95%', temp: '99.1 °F' },
      },
    },
    {
      id: 'b-opda-08',
      bedNumber: 'Bay A-08',
      roomNumber: 'Room 02 - Asthma & Nebulization Bay',
      roomType: 'Daycare Unit',
      bedType: 'Semi-Fowler',
      dailyTariff: 120,
      status: 'AVAILABLE',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 09:45 AM',
      assignedCleaner: 'Sunita Bai',
    },
    {
      id: 'b-opda-09',
      bedNumber: 'Bay A-09',
      roomNumber: 'Room 02 - Asthma & Nebulization Bay',
      roomType: 'Daycare Unit',
      bedType: 'Semi-Fowler',
      dailyTariff: 120,
      status: 'RESERVED',
      cleanlinessStatus: 'SANITIZED',
      notes: 'Reserved for incoming pediatric asthma nebulization',
      assignedCleaner: 'Sunita Bai',
    },
    {
      id: 'b-opda-10',
      bedNumber: 'Bay A-10',
      roomNumber: 'Room 02 - Asthma & Nebulization Bay',
      roomType: 'Daycare Unit',
      bedType: 'Semi-Fowler',
      dailyTariff: 120,
      status: 'AVAILABLE',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 08:30 AM',
      assignedCleaner: 'Sunita Bai',
    },
    {
      id: 'b-opda-11',
      bedNumber: 'Bay A-11',
      roomNumber: 'Room 02 - Asthma & Nebulization Bay',
      roomType: 'Daycare Unit',
      bedType: 'Semi-Fowler',
      dailyTariff: 120,
      status: 'AVAILABLE',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 08:30 AM',
      assignedCleaner: 'Sunita Bai',
    },
    {
      id: 'b-opda-12',
      bedNumber: 'Bay A-12',
      roomNumber: 'Room 02 - Asthma & Nebulization Bay',
      roomType: 'Daycare Unit',
      bedType: 'Semi-Fowler',
      dailyTariff: 120,
      status: 'AVAILABLE',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 08:30 AM',
      assignedCleaner: 'Sunita Bai',
    },
    {
      id: 'b-opda-13',
      bedNumber: 'Bay A-13',
      roomNumber: 'Room 03 - Procedure Recovery & Infusion',
      roomType: 'Daycare Unit',
      bedType: 'Standard Ward Bed',
      dailyTariff: 120,
      status: 'OCCUPIED',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 07:45 AM',
      assignedCleaner: 'Sunita Bai',
      inpatientDetails: {
        patientName: 'Eleanor Vance',
        uhid: 'UHID-2026-0914',
        ipdAdmissionNo: 'OBS-2026-021',
        admissionDate: '2026-09-22 08:45',
        age: 29,
        gender: 'FEMALE',
        diagnosis: 'Severe Iron Deficiency Anemia • Iron Sucrose Infusion',
        acuity: 'STABLE',
        primaryDoctor: { id: 'doc-opd-4', name: 'Dr. Anita Roy', specialty: 'Hematology', phone: '+1 555-0155' },
        consultingDoctors: [],
        primaryNurse: { id: 'stf-nurse-1', name: 'Nurse Priya Sharma', shift: 'Morning' },
        cleanlinessStatus: 'SANITIZED',
        vitals: { bp: '110/70', pulse: '74 bpm', spo2: '100%', temp: '98.2 °F' },
      },
    },
    ...Array.from({ length: 7 }).map((_, i) => ({
      id: `b-opda-${14 + i}`,
      bedNumber: `Bay A-${14 + i}`,
      roomNumber: 'Room 03 - Procedure Recovery & Infusion',
      roomType: 'Daycare Unit' as const,
      bedType: 'Standard Ward Bed' as const,
      dailyTariff: 120,
      status: 'AVAILABLE' as const,
      cleanlinessStatus: 'SANITIZED' as const,
      lastCleanedAt: 'Today, 08:00 AM',
      assignedCleaner: 'Sunita Bai',
    })),
  ],
};

export const wardOpdDaycareB: WardNode = {
  id: 'wd-opd-b',
  code: 'OPD-WD-B',
  name: 'Ward B (Post-Consultation Observation)',
  wardType: 'General Ward',
  supervisorNurse: 'Nurse Kavita Verma',
  nursingStation: 'Station 1-B (Observation)',
  departmentName: 'OPD - Outpatient Department',
  staffRoster: {
    supervisorNurse: 'Nurse Kavita Verma',
    onDutyNurses: [
      { name: 'Nurse Kavita Verma', shift: 'Morning Shift', grade: 'Staff Nurse' },
    ],
    compounders: [
      { name: 'Anil Verma', duty: 'Monitoring & Fluid Administration' },
    ],
    cleaners: [
      { name: 'Ramesh Kumar', shift: 'General Sanitation', lastRound: '30 mins ago' },
    ],
    roundingDoctors: [
      { name: 'Dr. Michael Chang', department: 'Cardiology / Internal Medicine', roundTime: '10:00 AM' },
    ],
  },
  beds: [
    {
      id: 'b-opdb-01',
      bedNumber: 'Bay B-01',
      roomNumber: 'Room 101 - Observation Unit 1',
      roomType: 'Daycare Unit',
      bedType: 'Standard Ward Bed',
      dailyTariff: 100,
      status: 'OCCUPIED',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 08:15 AM',
      assignedCleaner: 'Ramesh Kumar',
      inpatientDetails: {
        patientName: 'David Miller',
        uhid: 'UHID-2026-0925',
        ipdAdmissionNo: 'OBS-2026-025',
        admissionDate: '2026-09-22 10:30',
        age: 52,
        gender: 'MALE',
        diagnosis: 'Hypertensive Urgency • Oral Amlodipine & Serial BP Checks',
        acuity: 'STABLE',
        primaryDoctor: { id: 'doc-opd-5', name: 'Dr. Michael Chang', specialty: 'Cardiology' },
        consultingDoctors: [],
        primaryNurse: { id: 'stf-nurse-3', name: 'Nurse Kavita Verma', shift: 'Morning' },
        cleanlinessStatus: 'SANITIZED',
        vitals: { bp: '154/92', pulse: '80 bpm', spo2: '97%', temp: '98.6 °F' },
      },
    },
    {
      id: 'b-opdb-02',
      bedNumber: 'Bay B-02',
      roomNumber: 'Room 101 - Observation Unit 1',
      roomType: 'Daycare Unit',
      bedType: 'Standard Ward Bed',
      dailyTariff: 100,
      status: 'AVAILABLE',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 09:00 AM',
    },
    {
      id: 'b-opdb-03',
      bedNumber: 'Bay B-03',
      roomNumber: 'Room 101 - Observation Unit 1',
      roomType: 'Daycare Unit',
      bedType: 'Standard Ward Bed',
      dailyTariff: 100,
      status: 'AVAILABLE',
      cleanlinessStatus: 'NEEDS_CLEANING',
      lastCleanedAt: 'Today, 11:00 AM',
    },
    {
      id: 'b-opdb-04',
      bedNumber: 'Bay B-04',
      roomNumber: 'Room 101 - Observation Unit 1',
      roomType: 'Daycare Unit',
      bedType: 'Standard Ward Bed',
      dailyTariff: 100,
      status: 'AVAILABLE',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 08:30 AM',
    },
    {
      id: 'b-opdb-05',
      bedNumber: 'Bay B-05',
      roomNumber: 'Room 101 - Observation Unit 1',
      roomType: 'Daycare Unit',
      bedType: 'Standard Ward Bed',
      dailyTariff: 100,
      status: 'AVAILABLE',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 08:30 AM',
    },
    {
      id: 'b-opdb-06',
      bedNumber: 'Bay B-06',
      roomNumber: 'Room 102 - Observation Unit 2',
      roomType: 'Daycare Unit',
      bedType: 'Standard Ward Bed',
      dailyTariff: 100,
      status: 'OCCUPIED',
      cleanlinessStatus: 'SANITIZED',
      lastCleanedAt: 'Today, 09:10 AM',
      inpatientDetails: {
        patientName: 'Sophia Patel',
        uhid: 'UHID-2026-0931',
        ipdAdmissionNo: 'OBS-2026-029',
        admissionDate: '2026-09-22 11:15',
        age: 24,
        gender: 'FEMALE',
        diagnosis: 'Severe Migraine with Aura • IV Analgesia & Rest',
        acuity: 'STABLE',
        primaryDoctor: { id: 'doc-opd-1', name: 'Dr. Sarah Jenkins', specialty: 'General Medicine' },
        consultingDoctors: [],
        primaryNurse: { id: 'stf-nurse-3', name: 'Nurse Kavita Verma', shift: 'Morning' },
        cleanlinessStatus: 'SANITIZED',
        vitals: { bp: '116/74', pulse: '76 bpm', spo2: '99%', temp: '98.4 °F' },
      },
    },
    ...Array.from({ length: 4 }).map((_, i) => ({
      id: `b-opdb-${7 + i}`,
      bedNumber: `Bay B-${7 + i}`,
      roomNumber: 'Room 102 - Observation Unit 2',
      roomType: 'Daycare Unit' as const,
      bedType: 'Standard Ward Bed' as const,
      dailyTariff: 100,
      status: 'AVAILABLE' as const,
      cleanlinessStatus: 'SANITIZED' as const,
      lastCleanedAt: 'Today, 09:00 AM',
    })),
  ],
};

export const buildingCardioPavilion: BuildingNode = {
  id: 'bld-cardio-pavilion',
  code: 'BLD-CARDIO',
  name: 'Cardiovascular Sciences & Surgery Pavilion',
  buildingType: 'Main Clinical Hospital Tower',
  totalFloorsCount: 3,
  basementCount: 1,
  buildingAdmin: 'Eng. Marcus Brody (Biomedical & Facilities)',
  intercomExt: 'Ext: 4401',
  operatingHours: '24/7 Tertiary Cardiac Emergency & CCU',
  fireNocStatus: 'APPROVED',
  fireZone: 'Zone Cardio-WetRiser',
  powerBackupKva: 750,
  hasCentralOxygen: true,
  stretcherLifts: 4,
  utilities: 'Dual Substation DG, Dedicated Cryogenic O2, Central Vacuum & Telemetry',
  floors: [
    {
      id: 'fl-card-0',
      floorNumber: 'Ground Floor (Level 0)',
      code: 'FL-0',
      wing: 'Emergency Cardiac Care Wing',
      accessZone: '24/7 Cardiac Emergency Access',
      rooms: [
        {
          id: 'rm-card-101',
          roomNumber: 'CH-101',
          roomType: 'Doctor Chamber',
          capacity: 4,
          departmentName: 'Cardiology & Cardiovascular Sciences',
          status: 'AVAILABLE',
          attendingStaff: {
            doctorName: 'Dr. Arthur Vance',
            nurseOrCompounder: 'Nurse Clara Adams',
            statusNote: 'Cardiology Clinic Active',
          },
        },
      ],
      wards: [
        {
          id: 'wd-card-triage',
          code: 'WD-CARD-TR',
          name: 'Rapid Chest Pain Evaluation Bay',
          wardType: 'ICU Ward',
          supervisorNurse: 'Nurse Clara Adams',
          nursingStation: 'Station 1-C (Cardio Emergency)',
          departmentName: 'Cardiology & Cardiovascular Sciences',
          beds: [
            {
              id: 'bed-card-1',
              bedNumber: 'Bay C-1',
              roomNumber: 'Chamber 101',
              roomType: 'Triage Unit',
              bedType: 'Motorized ICU Ventilator',
              dailyTariff: 180,
              status: 'AVAILABLE',
              cleanlinessStatus: 'SANITIZED',
            },
            {
              id: 'bed-card-2',
              bedNumber: 'Bay C-2',
              roomNumber: 'Chamber 101',
              roomType: 'Triage Unit',
              bedType: 'Motorized ICU Ventilator',
              dailyTariff: 180,
              status: 'AVAILABLE',
              cleanlinessStatus: 'SANITIZED',
            },
          ],
        },
      ],
    },
    {
      id: 'fl-card-1',
      floorNumber: 'First Floor (Level 1)',
      code: 'FL-1',
      wing: 'Inpatient Telemetry & Coronary Care',
      accessZone: 'Inpatient Monitored Area',
      rooms: [],
      wards: [
        {
          id: 'wd-card-telemetry',
          code: 'WD-CARD-TEL',
          name: 'Cardiac Step-Down Telemetry Ward',
          wardType: 'General Ward',
          supervisorNurse: 'Nurse Elena Rostova',
          nursingStation: 'Station 2-A (Telemetry)',
          departmentName: 'Cardiology & Cardiovascular Sciences',
          beds: [
            {
              id: 'bed-card-tel-1',
              bedNumber: 'Telemetry Bed 1',
              roomNumber: 'Ward A',
              roomType: 'Cardiac Telemetry Unit',
              bedType: 'Motorized ICU Ventilator',
              dailyTariff: 220,
              status: 'AVAILABLE',
              cleanlinessStatus: 'SANITIZED',
            },
          ],
        },
      ],
    },
  ],
};

export const getCampusBuildings = (): BuildingNode[] => {
  if (isClientCopy()) return [];   // client onboarding: a client's campus is on the server (Campus & beds), never the demo one
  // Signed in, desks still lay the server's day-care stays over this bed layout (its bed ids), so it is read here until
  // the server's Campus & beds gives the bed list (known gap); it can no longer be changed from this browser (below).
  let buildings: BuildingNode[] = [...defaultCampusTemplate, buildingCardioPavilion];
  try {
    const saved = localStorage.getItem('north_hospital_campus_buildings');
    if (saved) {
      buildings = JSON.parse(saved);
    }
  } catch (e) {
    console.error(e);
  }

  // Ensure default main building has Ward A (Daycare 20 Beds) & Ward B (Observation 10 Beds)
  const mainBld = buildings.find((b) => b.id === 'bld-main-1') || buildings[0];
  if (mainBld && mainBld.floors && mainBld.floors.length > 0) {
    const groundFloor = mainBld.floors.find((f) => f.id === 'fl-main-0' || f.code === 'FL-0') || mainBld.floors[0];
    if (groundFloor) {
      if (!groundFloor.wards) groundFloor.wards = [];
      const hasWardA = groundFloor.wards.some((w) => w.id === 'wd-opd-a' || w.name.includes('Ward A'));
      if (!hasWardA) {
        groundFloor.wards.unshift(wardOpdDaycareA);
      }
    }
    const firstFloor = mainBld.floors.find((f) => f.id === 'fl-main-1' || f.code === 'FL-1') || mainBld.floors[1];
    if (firstFloor) {
      if (!firstFloor.wards) firstFloor.wards = [];
      const hasWardB = firstFloor.wards.some((w) => w.id === 'wd-opd-b' || w.name.includes('Ward B'));
      if (!hasWardB) {
        firstFloor.wards.push(wardOpdDaycareB);
      }
    }
  }

  // Ensure Cardiovascular Sciences & Surgery Pavilion is always present
  const hasCardio = buildings.some((b) => b.id === 'bld-cardio-pavilion' || b.code === 'BLD-CARDIO');
  if (!hasCardio) {
    buildings.push(buildingCardioPavilion);
  }

  return buildings;
};

export const saveCampusBuildings = (buildings: BuildingNode[]) => {
  // signed in, the campus is changed in Campus & beds on the hospital server, never in this browser
  if (signedInToServer()) throw new Error('Signed in, the campus is changed in Campus & beds on the hospital server.');
  try {
    localStorage.setItem('north_hospital_campus_buildings', JSON.stringify(buildings));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nh_campus_updated', { detail: buildings }));
    }
  } catch (e) {
    console.error(e);
  }
};

export const syncDepartmentToCampus = (
  deptName: string,
  buildingId: string,
  wardIds: string[],
  roomIds: string[]
) => {
  const currentBuildings = getCampusBuildings();
  const updated = currentBuildings.map((b) => {
    if (b.id !== buildingId) return b;
    return {
      ...b,
      floors: b.floors.map((f) => ({
        ...f,
        wards: f.wards.map((w) => {
          if (wardIds.includes(w.id)) {
            return { ...w, departmentName: deptName };
          } else if (w.departmentName === deptName) {
            return { ...w, departmentName: undefined };
          }
          return w;
        }),
        rooms: f.rooms.map((r) => {
          if (roomIds.includes(r.id)) {
            return { ...r, departmentName: deptName };
          } else if (r.departmentName === deptName) {
            return { ...r, departmentName: undefined };
          }
          return r;
        }),
      })),
    };
  });
  saveCampusBuildings(updated);
};
