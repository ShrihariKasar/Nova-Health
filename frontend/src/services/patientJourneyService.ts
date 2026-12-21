// Shared Patient Journey Store for cross-department persistence
import { isClientCopy } from '../components/onboarding/useHospitalBrand';
import api from './api';
import { newPatientBody, patientSyncBody } from './patientSyncBody';
import { LabApi, labApiMode } from './labService';
import { OpdApi, opdApiMode } from './opdService';
import { Gender, RoleType, AppointmentStatus } from '../types';
import {
  getCampusBuildings,
  saveCampusBuildings,
  BuildingNode,
  FloorNode,
  WardNode,
  RoomNode,
  BedNode,
  InpatientCareDetails,
} from '../pages/admin/setup/organization/campusData';

export interface FlatCampusBed {
  buildingId: string;
  buildingName: string;
  buildingCode?: string;
  floorId: string;
  floorName: string;
  floorCode?: string;
  wardId: string;
  wardName: string;
  wardCode?: string;
  wardType: string;
  supervisorNurse?: string;
  departmentName?: string;
  roomNumber: string;
  roomType?: string;
  bed: BedNode;
}

export interface SharedPatient {
  uhid: string;
  firstName: string;
  lastName: string;
  phone: string;
  dob: string;
  age: number;
  gender: Gender | string;
  bloodGroup: string;
  idType: string;
  idNumber: string;
  emergencyContact: string;
  insurance: string;
  visitsCount: number;
  outstandingDue: number;
  allergies?: string[];
  chronicConditions?: string[];
  recentVisits?: any[];
}

export interface SharedQueueToken {
  id: string;
  token: number;
  aptNo: string;
  uhid: string;
  patient: string;
  age: number;
  gender: string;
  bloodGroup: string;
  phone: string;
  doctor: string;
  room: string;
  time: string;
  type: string;
  status: string; // 'WAITING' | 'IN_TRIAGE' | 'TRIAGED' | 'READY_FOR_DOCTOR' | 'IN_CONSULTATION' | 'COMPLETED' | 'HOLD' | 'NO_SHOW' | 'EMERGENCY'
  priority?: 'NORMAL' | 'URGENT' | 'VIP' | 'EMERGENCY';
  feePaid?: boolean;
  totalFee?: number;
  paymentMode?: string;
  invoiceNo?: string;
  /** Signed in: the visit's fee lines as the server priced them (consultation, triage, registration), for the receipt */
  feeLines?: Array<{ label: string; amount: number }>;
  callingStatus?: 'IDLE' | 'CALLING' | 'ACCEPTED';
  /** Where the patient is being called to when it is not the doctor's chamber (e.g. "Triage station"). */
  callPoint?: string;
  /** Chamber desk: when the assistant called the patient in, and when they were seated with the doctor (ISO) */
  calledAt?: string;
  seatedAt?: string;
  /** Chamber desk hold (patient stepped out) — the reason; the token keeps its status */
  chamberHold?: string;
  /** Chamber desk checkout after the consultation: where the patient was sent next */
  handoff?: { at: string; by: string; routes: string[]; note?: string };
  checkoutTime?: string;
  /** Sent for tests by the doctor and not back yet (server visit AWAITING_REPORTS) */
  awaitingReports?: boolean;
  /** F18: who saved the consultation draft last and when (the doctor or their assistant), and the assistant's
   *  "Send to doctor to sign" (server visits only) */
  draftBy?: string;
  draftAt?: string;
  readyForSign?: { by: string; at: string };
  allergies?: string[];
  chronicConditions?: string[];
  medicalHistory?: string[];
  currentMedications?: string[];
  triageNotes?: string;
  waitingStartTime?: string;
  triageStartTime?: string;
  vitals?: {
    bp: string;
    pulse: number;
    temp: number;
    spo2: number;
    height: number;
    weight: number;
    bmi: number;
    respiratoryRate?: number;
    rbs?: number;
    painScale?: number;
    triageNotes?: string;
    /** AVPU / new confusion: A alert, C new confusion, V voice, P pain, U unresponsive */
    avpu?: 'A' | 'C' | 'V' | 'P' | 'U';
    onOxygen?: boolean;
    /** NEWS2 early warning score, only when every parameter was recorded */
    news2?: number;
    recordedAt?: string;
    recordedBy?: string;
  };
  assessment?: {
    chiefComplaint: string;
    painScale?: number;
    allergies: string[];
    medicalHistory: string[];
    currentMedications: string[];
    triageCategory?: 'IMMEDIATE' | 'VERY_URGENT' | 'URGENT' | 'STANDARD' | 'NON_URGENT';
    triagedBy?: string;
    triagedAt?: string;
    fallRisk?: 'LOW' | 'HIGH';
    pregnancy?: 'NOT_PREGNANT' | 'PREGNANT' | 'UNKNOWN';
    nurseNotes?: string;
  };
}

export interface NurseClinicalTask {
  id: string;
  orderNo: string;
  uhid: string;
  patientName: string;
  age: number;
  gender: string;
  doctorName: string;
  category: 'MEDICATION' | 'INJECTION' | 'DRESSING' | 'PROCEDURE' | 'SAMPLE';
  title: string;
  description: string;
  dosage?: string;
  route?: string;
  priority: 'ROUTINE' | 'STAT' | 'URGENT';
  scheduledTime: string;
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED';
  nurseNotes?: string;
  completedAt?: string;
  completedBy?: string;
}

export interface NurseObservationReading {
  id: string;
  time: string;
  bp: string;
  pulse: number;
  temp: number;
  spo2: number;
  respiratoryRate?: number;
  pain: number;
  response: string;
  note?: string;
}

export interface NurseObservationBed {
  id: string;
  bedNumber: string;
  uhid: string;
  patientName: string;
  age: number;
  gender: string;
  doctorName: string;
  diagnosis: string;
  startTime: string;
  status: 'ACTIVE' | 'ESCALATED' | 'DISCHARGED';
  readings: NurseObservationReading[];
}

export interface NurseShiftRecord {
  id: string;
  shift: 'MORNING' | 'EVENING' | 'NIGHT';
  date: string;
  nurseName: string;
  station: string;
  handoffNotes: string;
  criticalPatients: { uhid: string; patientName: string; alert: string }[];
  pendingTasksCount: number;
  completedTasksCount: number;
  submittedAt?: string;
}

export interface DailyCounterSession {
  id: string;
  counterNumber: string;
  receptionistName: string;
  shift: string;
  openedAt: string;
  closedAt?: string;
  status: 'OPEN' | 'CLOSED';
  openingFloat: number;
  notes?: string;
  /** Shift close: cash counted in the drawer, what it should hold, the difference and who took over */
  countedCash?: number;
  expectedCash?: number;
  variance?: number;
  closedBy?: string;
  handedTo?: string;
  openedBy?: string;
}

/** Advance OPD appointment booked at the front desk; it becomes a queue token when the patient checks in. */
export interface SharedAppointment {
  id: string;
  ref: string;
  date: string; // YYYY-MM-DD
  slot: string; // e.g. "10:15 AM"
  uhid: string;
  patient: string;
  phone: string;
  age?: number;
  gender?: string;
  doctor: string;
  specialty: string;
  room: string;
  visitType: 'NEW' | 'FOLLOW_UP' | 'SECOND_OPINION';
  fee: number;
  status: 'BOOKED' | 'CHECKED_IN' | 'CANCELLED' | 'NO_SHOW';
  token?: number;
  followUpId?: string;
  notes?: string;
  bookedBy: string;
  bookedAt: string;
  cancelReason?: string;
}

export interface LabTariffItem {
  testName: string;
  code?: string;
  basePrice: number;
  tpaPrice: number;
  statSurcharge: string;
  effectiveDate?: string;
}

export interface SharedLabOrder {
  id: string;
  orderNo: string;
  patientName: string;
  uhid: string;
  age: number;
  gender: string;
  testName: string;
  category: string;
  sampleType: string;
  container: string;
  containerColor?: string;
  doctor: string;
  barcode: string;
  priority?: 'ROUTINE' | 'STAT' | 'URGENT';
  stage: 'ORDERED' | 'COLLECTED' | 'SAMPLE_COLLECTED' | 'PROCESSING' | 'RESULT_ENTERED' | 'VALIDATED' | 'REPORT_GENERATED';
  price: number;
  isFlaggedAbnormal: boolean;
  isFlaggedCritical?: boolean;
  criticalAcknowledged?: boolean;
  criticalAcknowledgedBy?: string;
  criticalAcknowledgedAt?: string;
  criticalAckNote?: string;
  parameters: {
    paramName: string;
    observedValue: string;
    referenceRange: string;
    unit: string;
    isAbnormal: boolean;
    isCritical?: boolean;
    flag?: string;
  }[];
  technicianNote?: string;
  pathologistRemarks?: string;
  sampleCollector?: string;
  collectedAt?: string;
  approvedBy?: string;
  approvedAt?: string;
  reportId?: string;
}

export interface SharedInvoice {
  id: string;
  invNo: string;
  patientName: string;
  uhid: string;
  phone: string;
  category: 'OPD' | 'IPD' | 'OT' | 'LAB' | 'PACKAGE';
  date: string;
  subtotal: number;
  discount: number;
  tax: number;
  advanceDeducted: number;
  total: number;
  paid: number;
  balance: number;
  status: 'PAID' | 'UNPAID' | 'PARTIALLY_PAID' | 'INSURANCE_PENDING';
  items: {
    source: 'Consultation' | 'Laboratory' | 'OT' | 'Bed Charge' | 'Pharmacy' | 'Misc';
    description: string;
    qty: number;
    unitPrice: number;
    total: number;
  }[];
}

export interface SharedPrescription {
  id: string;
  prescriptionNo: string;
  uhid: string;
  patientName: string;
  age: number;
  gender: string;
  doctorName: string;
  doctorSpecialization: string;
  chamber: string;
  date: string;
  diagnosis: string;
  diagnosisCode?: string;
  chiefComplaints: string;
  clinicalNotes?: string;
  vitals?: {
    bp: string;
    pulse: number;
    temp: number;
    spo2: number;
    weight: number;
  };
  items: {
    medicineName: string;
    dosage: string;
    frequency: string;
    durationDays: number;
    timing?: string;
    instructions?: string;
    reason?: string;
  }[];
  followUpDate?: string;
  isDispensed?: boolean;
  examination?: string;
  advice?: string;
  investigations?: string[];
  referral?: string;
  tokenId?: string;
}

export interface SharedDoctorFollowUp {
  id: string;
  uhid: string;
  patientName: string;
  phone: string;
  doctorName: string;
  prescribedOn: string;
  followUpDate: string;
  reason: string;
  clinicalNotes?: string;
  status: 'PENDING_BOOKING' | 'BOOKED' | 'COMPLETED';
  bookedSlot?: string;
}

export interface SharedInpatientRound {
  id: string;
  uhid: string;
  patientName: string;
  age: number;
  gender: string;
  bedCode: string;
  wardName: string;
  admittedDate: string;
  doctorName: string;
  primaryDiagnosis: string;
  todayVitals: {
    bp: string;
    pulse: number;
    temp: number;
    spo2: number;
  };
  roundStatus: 'PENDING' | 'COMPLETED';
  progressNote?: string;
  dietPlan?: string;
  oxygenSupport?: string;
}

export interface SharedEmergencyAlert {
  id: string;
  callTime: string;
  location: string;
  patientName: string;
  age: number;
  gender: string;
  triagePriority: 'RED_IMMEDIATE' | 'YELLOW_URGENT';
  presentingCondition: string;
  status: 'ACTIVE' | 'ATTENDED';
  attendedBy?: string;
}

/** One entry on a day-care / observation bed's nursing chart (keyed to the bed and the stay). */
export interface NurseChartEntry {
  id: string;
  /** `${bedId}|${admissionNo}` — one chart per stay */
  chartKey: string;
  bedId: string;
  uhid: string;
  patientName: string;
  kind: 'READING' | 'ESCALATION' | 'NOTE';
  at: string; // ISO
  by: string;
  bp?: string;
  pulse?: number;
  temp?: number;
  spo2?: number;
  respiratoryRate?: number;
  avpu?: 'A' | 'C' | 'V' | 'P' | 'U';
  onOxygen?: boolean;
  pain?: number;
  news2?: number;
  escalatedTo?: string;
  note?: string;
}

/** Treatment-room record: an injection, nebulisation, dressing, ECG… given or refused. */
export interface NurseProcedure {
  id: string;
  uhid: string;
  patientName: string;
  token?: number;
  kind: 'INJECTION' | 'IV_FLUID' | 'NEBULISATION' | 'DRESSING' | 'ECG' | 'OTHER';
  detail: string;
  orderedBy: string;
  rxNo?: string;
  rxItem?: number;
  route?: string;
  site?: string;
  batchNo?: string;
  status: 'GIVEN' | 'REFUSED';
  note?: string;
  at: string; // ISO
  by: string;
}

/** Outside report / document attached to a patient's file by the chamber desk (optional scanned file as a data URL). */
export interface PatientDocument {
  id: string;
  uhid: string;
  patientName: string;
  title: string;
  category: 'LAB' | 'RADIOLOGY' | 'PRESCRIPTION' | 'DISCHARGE' | 'REFERRAL' | 'OTHER';
  source: string;
  reportDate: string; // YYYY-MM-DD
  note?: string;
  fileName?: string;
  fileType?: string;
  /** The scan in the server's private file store (opened with the sign-in token). */
  fileId?: string;
  dataUrl?: string;
  doctor?: string;
  uploadedBy: string;
  uploadedAt: string; // ISO
  shownToDoctorAt?: string;
}

/** What the doctor is doing right now, set by the chamber desk; Reception reads it. */
export interface DoctorSession {
  doctor: string;
  status: 'IN' | 'BREAK' | 'ROUNDS' | 'OT' | 'LATE' | 'OUT';
  note?: string;
  until?: string; // HH:MM expected back / arriving
  since: string; // ISO
  by: string;
}

/** Chamber desk activity: patient told a report is ready, reminder sent… */
export interface AssistantLogEntry {
  id: string;
  kind: 'LAB_INFORMED' | 'FOLLOWUP_REMINDED' | 'APPT_REMINDED';
  ref: string;
  uhid: string;
  at: string; // ISO
  by: string;
  note?: string;
}

/** Doctor's ward-round note for an admitted / day-care patient. */
export interface RoundNote {
  id: string;
  bedId: string;
  admissionNo: string;
  uhid: string;
  patientName: string;
  doctor: string;
  at: string; // ISO
  note: string;
  plan?: string;
}

/** Time the doctor is not available for OPD bookings (leave, OT, conference). */
export interface DoctorBlock {
  id: string;
  doctor: string;
  date: string; // YYYY-MM-DD
  allDay: boolean;
  from?: string; // slot label "10:00 AM"
  to?: string; // slot label, inclusive
  reason: string;
  by: string;
  at: string; // ISO
}

/** Change made from the OPD admin desk (fees, doctors, chambers, staff, roster, policies, live moves). */
export interface OpdAdminLogEntry {
  id: string;
  at: string; // ISO
  by: string;
  kind: 'DOCTOR' | 'ROOM' | 'STAFF' | 'ROSTER' | 'TARIFF' | 'POLICY' | 'LIVE';
  subject: string;
  change: string;
  before?: string;
  after?: string;
}

/** Shift handover (SBAR) signed by the outgoing nurse to the incoming nurse. */
export interface NurseHandover {
  id: string;
  at: string; // ISO
  shift: 'MORNING' | 'EVENING' | 'NIGHT';
  from: string;
  to: string;
  situation: string;
  background: string;
  assessment: string;
  recommendation: string;
  checklist: Record<string, boolean>;
  exceptions?: string;
  counts: { triaged: number; waiting: number; onBeds: number; specimensPending: number; criticalOpen: number };
}

const DEFAULT_PATIENTS: SharedPatient[] = [
  {
    uhid: 'UHID-202609-00001',
    firstName: 'Robert',
    lastName: 'Fox',
    phone: '+1 555-019-2834',
    dob: '1988-04-12',
    age: 38,
    gender: Gender.MALE,
    bloodGroup: 'O+',
    idType: 'Passport',
    idNumber: 'P8920194A',
    emergencyContact: 'Emily Fox (Wife) • +1 555-019-2835',
    insurance: 'BlueCross Silver Care • Pol# BC-882910',
    visitsCount: 4,
    outstandingDue: 1345.0,
  },
  {
    uhid: 'UHID-202609-00002',
    firstName: 'Eleanor',
    lastName: 'Vance',
    phone: '+1 555-014-9821',
    dob: '1964-11-23',
    age: 62,
    gender: Gender.FEMALE,
    bloodGroup: 'A+',
    idType: 'Driver License',
    idNumber: 'DL-908129-NC',
    emergencyContact: 'Thomas Vance (Son) • +1 555-014-9822',
    insurance: 'Aetna Senior Health • Pol# AET-449102',
    visitsCount: 2,
    outstandingDue: 0.0,
  },
];

// ---- OPD front desk → billing bridge ----
// Tokens the desk issues (ids `apt-<ms>` / `tok-<ms>`) are mirrored to the server so the consultation charge reaches the
// Billing cashier. Seeded demo tokens (`apt-001` …) never leave the browser.
const DESK_TOKEN_ID = /^(apt|tok)-(\d{13})$/;
const pendingOpdSync = new Map<string, SharedQueueToken & { date: string }>();
let opdSyncTimer: ReturnType<typeof setTimeout> | null = null;

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function queueOpdSync(tokens: SharedQueueToken[]) {
  for (const t of tokens) {
    const m = DESK_TOKEN_ID.exec(t?.id || '');
    if (!m) continue;
    pendingOpdSync.set(t.id, { ...t, date: localDay(new Date(Number(m[2]))) });
  }
  if (!pendingOpdSync.size || opdSyncTimer) return;
  opdSyncTimer = setTimeout(() => {
    const batch = Array.from(pendingOpdSync.values());
    pendingOpdSync.clear();
    opdSyncTimer = null;
    api.post('/billing/opd/front-desk/sync', { tokens: batch }).catch((err) => {
      // Keep them for the next change so a dropped connection does not lose the visit
      for (const t of batch) if (!pendingOpdSync.has(t.id)) pendingOpdSync.set(t.id, t);
      console.warn('OPD billing sync failed:', err?.message || err);
    });
  }, 800);
}

const DEFAULT_QUEUE: SharedQueueToken[] = [
  {
    id: 'apt-001',
    token: 1,
    aptNo: 'APT-20260915-0001',
    uhid: 'UHID-202609-00001',
    patient: 'Robert Fox',
    age: 38,
    gender: 'MALE',
    bloodGroup: 'O+',
    phone: '+1 555-019-2834',
    doctor: 'Dr. Sarah Jenkins (Cardiology)',
    room: 'Room 204',
    time: '09:00 AM',
    type: 'WALK_IN',
    status: 'IN_CONSULTATION',
    allergies: ['Penicillin', 'Sulfa Drugs'],
    chronicConditions: ['Hypertension'],
    vitals: {
      bp: '120/80',
      pulse: 74,
      temp: 98.4,
      spo2: 99,
      height: 178,
      weight: 76,
      bmi: 24.0,
      triageNotes: 'Mild fatigue, routine follow up.',
    },
  },
  {
    id: 'apt-002',
    token: 2,
    aptNo: 'APT-20260915-0002',
    uhid: 'UHID-202609-00002',
    patient: 'Eleanor Vance',
    age: 62,
    gender: 'FEMALE',
    bloodGroup: 'A+',
    phone: '+1 555-014-9821',
    doctor: 'Dr. Michael Chang (General Surgery)',
    room: 'Room 102',
    time: '09:15 AM',
    type: 'SCHEDULED',
    status: 'TRIAGED',
    allergies: [],
    chronicConditions: [],
    vitals: {
      bp: '110/70',
      pulse: 68,
      temp: 99.1,
      spo2: 98,
      height: 162,
      weight: 60,
      bmi: 22.8,
    },
  },
];

const DEFAULT_LAB_TARIFFS: Record<string, LabTariffItem> = {
  'Complete Blood Count (CBC) with ESR': { testName: 'Complete Blood Count (CBC) with ESR', code: 'HEM-001', basePrice: 450, tpaPrice: 380, statSurcharge: 'Rs. 200' },
  'Liver Function Test (LFT)': { testName: 'Liver Function Test (LFT)', code: 'BIO-002', basePrice: 1200, tpaPrice: 1050, statSurcharge: 'Rs. 300' },
  'Kidney Function Test (KFT)': { testName: 'Kidney Function Test (KFT)', code: 'BIO-003', basePrice: 950, tpaPrice: 850, statSurcharge: 'Rs. 250' },
  'Lipid Profile': { testName: 'Lipid Profile', code: 'BIO-004', basePrice: 800, tpaPrice: 720, statSurcharge: 'Rs. 200' },
  'HbA1c Glycated Hemoglobin': { testName: 'HbA1c Glycated Hemoglobin', code: 'BIO-005', basePrice: 650, tpaPrice: 580, statSurcharge: 'Rs. 150' },
  'Serum Electrolytes': { testName: 'Serum Electrolytes', code: 'BIO-006', basePrice: 550, tpaPrice: 480, statSurcharge: 'Rs. 150' },
  '12-Lead ECG': { testName: '12-Lead ECG', code: 'RAD-001', basePrice: 350, tpaPrice: 300, statSurcharge: 'Rs. 100' },
  'Chest X-Ray PA View': { testName: 'Chest X-Ray PA View', code: 'RAD-002', basePrice: 600, tpaPrice: 520, statSurcharge: 'Rs. 150' },
  'Ultrasound Abdomen (USG)': { testName: 'Ultrasound Abdomen (USG)', code: 'RAD-003', basePrice: 1500, tpaPrice: 1300, statSurcharge: 'Rs. 400' },
  'CT Brain (Plain)': { testName: 'CT Brain (Plain)', code: 'RAD-004', basePrice: 3500, tpaPrice: 3100, statSurcharge: 'Rs. 800' },
};

const DEFAULT_LAB_ORDERS: SharedLabOrder[] = [
  {
    id: 'lab-01',
    orderNo: 'LAB-202609-001',
    patientName: 'Robert Fox',
    uhid: 'UHID-202609-00001',
    age: 38,
    gender: 'MALE',
    testName: 'Complete Blood Count (CBC) with ESR',
    category: 'Hematology',
    sampleType: 'Whole Blood',
    container: 'EDTA Vacutainer (Lavender Cap)',
    containerColor: '#8b5cf6',
    doctor: 'Dr. Sarah Jenkins',
    barcode: 'BC-2026-0915-01',
    priority: 'ROUTINE',
    stage: 'PROCESSING',
    price: 450.0,
    isFlaggedAbnormal: false,
    parameters: [
      { paramName: 'Hemoglobin (Hb)', observedValue: '14.2', referenceRange: '13.0 - 17.0', unit: 'g/dL', isAbnormal: false },
      { paramName: 'Total Leukocyte Count (WBC)', observedValue: '8,400', referenceRange: '4,000 - 11,000', unit: '/mcL', isAbnormal: false },
      { paramName: 'Platelet Count', observedValue: '280,000', referenceRange: '150,000 - 450,000', unit: '/mcL', isAbnormal: false },
      { paramName: 'Erythrocyte Sedimentation Rate (ESR)', observedValue: '12', referenceRange: '0 - 15', unit: 'mm/1st hr', isAbnormal: false },
    ],
    technicianNote: 'Specimen processed on automated Sysmex analyzer.',
  },
  {
    id: 'lab-02',
    orderNo: 'LAB-202609-002',
    patientName: 'Eleanor Vance',
    uhid: 'UHID-202609-00002',
    age: 62,
    gender: 'FEMALE',
    testName: 'Serum Electrolytes',
    category: 'Biochemistry',
    sampleType: 'Serum',
    container: 'SST Vacutainer (Gold Cap)',
    containerColor: '#eab308',
    doctor: 'Dr. Sarah Jenkins',
    barcode: 'BC-2026-0922-02',
    priority: 'STAT',
    stage: 'RESULT_ENTERED',
    price: 550.0,
    isFlaggedAbnormal: true,
    isFlaggedCritical: true,
    criticalAcknowledged: false,
    parameters: [
      { paramName: 'Sodium (Na+)', observedValue: '138', referenceRange: '136 - 145', unit: 'mEq/L', isAbnormal: false },
      { paramName: 'Potassium (K+)', observedValue: '6.8', referenceRange: '3.5 - 5.0', unit: 'mEq/L', isAbnormal: true, isCritical: true, flag: 'CRITICAL_HIGH' },
      { paramName: 'Chloride (Cl-)', observedValue: '101', referenceRange: '98 - 107', unit: 'mEq/L', isAbnormal: false },
      { paramName: 'Bicarbonate (HCO3-)', observedValue: '22', referenceRange: '22 - 29', unit: 'mEq/L', isAbnormal: false },
    ],
    technicianNote: 'Critical high Potassium verified via repeat re-run on analyzer.',
    pathologistRemarks: 'CRITICAL VALUE: Severe Hyperkalemia (K+ 6.8 mEq/L). Immediate physician notification mandatory.',
  },
  {
    id: 'lab-03',
    orderNo: 'LAB-202609-003',
    patientName: 'Robert Fox',
    uhid: 'UHID-202609-00001',
    age: 38,
    gender: 'MALE',
    testName: 'Lipid Profile',
    category: 'Biochemistry',
    sampleType: 'Serum',
    container: 'SST Vacutainer (Gold Cap)',
    containerColor: '#eab308',
    doctor: 'Dr. Sarah Jenkins',
    barcode: 'BC-2026-0920-03',
    priority: 'ROUTINE',
    stage: 'REPORT_GENERATED',
    price: 800.0,
    isFlaggedAbnormal: true,
    parameters: [
      { paramName: 'Total Cholesterol', observedValue: '224', referenceRange: '< 200', unit: 'mg/dL', isAbnormal: true, flag: 'HIGH' },
      { paramName: 'Triglycerides', observedValue: '168', referenceRange: '< 150', unit: 'mg/dL', isAbnormal: true, flag: 'HIGH' },
      { paramName: 'HDL Cholesterol', observedValue: '42', referenceRange: '> 40', unit: 'mg/dL', isAbnormal: false },
      { paramName: 'LDL Cholesterol', observedValue: '148', referenceRange: '< 100', unit: 'mg/dL', isAbnormal: true, flag: 'HIGH' },
    ],
    technicianNote: 'Sample processed without hemolysis.',
    pathologistRemarks: 'Borderline hypercholesterolemia. Dietary modifications and cardiovascular follow-up recommended.',
    approvedBy: 'Dr. Ananya Iyer, MD (Pathology)',
    approvedAt: '2026-09-20 14:30',
    reportId: 'REP-202609-003',
  },
  {
    id: 'lab-04',
    orderNo: 'LAB-202609-004',
    patientName: 'Eleanor Vance',
    uhid: 'UHID-202609-00002',
    age: 62,
    gender: 'FEMALE',
    testName: 'Liver Function Test (LFT)',
    category: 'Biochemistry',
    sampleType: 'Serum',
    container: 'SST Vacutainer (Gold Cap)',
    containerColor: '#eab308',
    doctor: 'Dr. Michael Chang',
    barcode: 'BC-2026-0925-04',
    priority: 'ROUTINE',
    stage: 'ORDERED',
    price: 1200.0,
    isFlaggedAbnormal: false,
    parameters: [],
    technicianNote: 'Awaiting phlebotomy collection in Triage / Day Care ward.',
  },
];

const DEFAULT_INVOICES: SharedInvoice[] = [
  {
    id: 'inv-001',
    invNo: 'INV-202609-00001',
    patientName: 'Robert Fox',
    uhid: 'UHID-202609-00001',
    phone: '+1 555-019-2834',
    category: 'OT',
    date: '2026-09-15',
    subtotal: 1945.0,
    discount: 100.0,
    tax: 0.0,
    advanceDeducted: 500.0,
    total: 1345.0,
    paid: 0.0,
    balance: 1345.0,
    status: 'UNPAID',
    items: [
      { source: 'Consultation', description: 'Dr. Michael Chang, MS Consultation', qty: 1, unitPrice: 90.0, total: 90.0 },
      { source: 'Laboratory', description: 'Complete Blood Count (CBC) with ESR', qty: 1, unitPrice: 45.0, total: 45.0 },
      { source: 'OT', description: 'Laparoscopic Cholecystectomy & OT Theater Fee', qty: 1, unitPrice: 1500.0, total: 1500.0 },
      { source: 'Bed Charge', description: 'Male Surgical Ward Bed (MSW-B04) • 1 Day', qty: 1, unitPrice: 160.0, total: 160.0 },
      { source: 'Pharmacy', description: 'Post-Op Antibiotics & Analgesics Pack', qty: 1, unitPrice: 150.0, total: 150.0 },
    ],
  },
];

const DEFAULT_PRESCRIPTIONS: SharedPrescription[] = [
  {
    id: 'rx-001',
    prescriptionNo: 'RX-202609-001',
    uhid: 'UHID-202609-00001',
    patientName: 'Robert Fox',
    age: 38,
    gender: 'MALE',
    doctorName: 'Dr. Sarah Jenkins',
    doctorSpecialization: 'MD (Cardiology / Internal Medicine)',
    chamber: 'Room 204, OPD Block B',
    date: '2026-09-22',
    diagnosis: 'Acute Upper Respiratory Tract Infection',
    diagnosisCode: 'ICD-10: J06.9',
    chiefComplaints: 'Persistent dry cough for 4 days, mild sore throat, and intermittent fatigue.',
    clinicalNotes: 'Advised hydration, warm water gargles, and rest. Return if fever persists beyond 3 days.',
    vitals: { bp: '120/80', pulse: 74, temp: 98.4, spo2: 99, weight: 76 },
    items: [
      {
        medicineName: 'Amoxicillin 500mg',
        dosage: '500mg (1 Cap)',
        frequency: '1-0-1',
        durationDays: 5,
        timing: 'AFTER_FOOD',
        reason: 'Bacterial pharyngitis & throat infection coverage',
        instructions: 'Take after meals with a full glass of water',
      },
      {
        medicineName: 'Paracetamol 650mg',
        dosage: '650mg (1 Tab)',
        frequency: '1-0-1 SOS',
        durationDays: 3,
        timing: 'AFTER_FOOD',
        reason: 'Fever reduction & bodyache relief (SOS)',
        instructions: 'Take only if temperature exceeds 99°F',
      },
      {
        medicineName: 'Levocetirizine 5mg',
        dosage: '5mg (1 Tab)',
        frequency: '0-0-1',
        durationDays: 5,
        timing: 'AFTER_FOOD',
        reason: 'Allergic rhinitis, sneezing & cough relief',
        instructions: 'Take before bedtime',
      },
    ],
    followUpDate: '2026-09-27',
    isDispensed: false,
  },
  {
    id: 'rx-002',
    prescriptionNo: 'RX-202609-002',
    uhid: 'UHID-202609-00002',
    patientName: 'Eleanor Vance',
    age: 62,
    gender: 'FEMALE',
    doctorName: 'Dr. Sarah Jenkins',
    doctorSpecialization: 'MD (Cardiology / Internal Medicine)',
    chamber: 'Room 204, OPD Block B',
    date: '2026-09-21',
    diagnosis: 'Essential Primary Hypertension (Stage 1)',
    diagnosisCode: 'ICD-10: I10',
    chiefComplaints: 'Occasional morning occipital headache and mild exertion fatigue.',
    clinicalNotes: 'Low sodium diet advised (DASH diet). Daily BP logging recommended.',
    vitals: { bp: '142/88', pulse: 78, temp: 98.6, spo2: 98, weight: 64 },
    items: [
      {
        medicineName: 'Telmisartan 40mg',
        dosage: '40mg (1 Tab)',
        frequency: '1-0-0',
        durationDays: 30,
        timing: 'BEFORE_FOOD',
        reason: 'Blood pressure control & cardiovascular protection',
        instructions: 'Take early morning with water',
      },
      {
        medicineName: 'Amlodipine 5mg',
        dosage: '5mg (1 Tab)',
        frequency: '0-0-1',
        durationDays: 30,
        timing: 'AFTER_FOOD',
        reason: 'Peripheral vasodilation for night BP control',
        instructions: 'Take at night after dinner',
      },
    ],
    followUpDate: '2026-10-21',
    isDispensed: true,
  },
];

const DEFAULT_FOLLOW_UPS: SharedDoctorFollowUp[] = [
  {
    id: 'fu-001',
    uhid: 'UHID-202609-00001',
    patientName: 'Robert Fox',
    phone: '+1 555-019-2834',
    doctorName: 'Dr. Sarah Jenkins',
    prescribedOn: '2026-09-22',
    followUpDate: '2026-09-27',
    reason: 'Symptom reassessment post-antibiotics course',
    clinicalNotes: 'Check throat resolution and complete lung auscultation.',
    status: 'PENDING_BOOKING',
  },
  {
    id: 'fu-002',
    uhid: 'UHID-202609-00002',
    patientName: 'Eleanor Vance',
    phone: '+1 555-014-9821',
    doctorName: 'Dr. Sarah Jenkins',
    prescribedOn: '2026-09-21',
    followUpDate: '2026-10-21',
    reason: 'BP control review & serum electrolytes monitoring',
    clinicalNotes: 'Bring 30-day home BP chart. Repeat Serum Creatinine & Potassium.',
    status: 'BOOKED',
    bookedSlot: '09:30 AM',
  },
  {
    id: 'fu-003',
    uhid: 'UHID-202609-00004',
    patientName: 'Pushkar Sonar',
    phone: '+1 555-018-7744',
    doctorName: 'Dr. Sarah Jenkins',
    prescribedOn: '2026-09-20',
    followUpDate: '2026-09-25',
    reason: 'Post-gastritis review & dietary tolerance assessment',
    clinicalNotes: 'Check if epigastric burning has subsided on PPIs.',
    status: 'PENDING_BOOKING',
  },
];

const DEFAULT_INPATIENT_ROUNDS: SharedInpatientRound[] = [
  {
    id: 'round-001',
    uhid: 'UHID-202609-00011',
    patientName: 'James Wilson',
    age: 54,
    gender: 'MALE',
    bedCode: 'MSW-B02',
    wardName: 'Male Medical Ward (Floor 2)',
    admittedDate: '2026-09-20',
    doctorName: 'Dr. Sarah Jenkins',
    primaryDiagnosis: 'Acute Coronary Syndrome - NSTEMI (Stabilized)',
    todayVitals: { bp: '128/82', pulse: 72, temp: 98.4, spo2: 98 },
    roundStatus: 'COMPLETED',
    progressNote: 'Patient asymptomatic this morning. No angina or dyspnea overnight. ECG stable with inverted T waves in V4-V6. Continue dual antiplatelet therapy and high-intensity statin.',
    dietPlan: 'Low salt, low fat diabetic cardiac diet',
    oxygenSupport: 'Room Air (SpO2 98%)',
  },
  {
    id: 'round-002',
    uhid: 'UHID-202609-00014',
    patientName: 'Maria Rodriguez',
    age: 48,
    gender: 'FEMALE',
    bedCode: 'FSW-B05',
    wardName: 'Female Medical Ward (Floor 2)',
    admittedDate: '2026-09-21',
    doctorName: 'Dr. Sarah Jenkins',
    primaryDiagnosis: 'Hypertensive Urgency with Mild Renal Azotemia',
    todayVitals: { bp: '142/90', pulse: 80, temp: 98.6, spo2: 97 },
    roundStatus: 'PENDING',
    progressNote: 'Blood pressure improving from admission (was 190/115). Titrate ACE inhibitor. Monitor daily urine output and creatinine.',
    dietPlan: 'Renal-sparing cardiac diet',
    oxygenSupport: 'Room Air',
  },
  {
    id: 'round-003',
    uhid: 'UHID-202609-00018',
    patientName: 'Samuel Adams',
    age: 68,
    gender: 'MALE',
    bedCode: 'ICU-B01',
    wardName: 'Intensive Care Unit (Floor 3)',
    admittedDate: '2026-09-21',
    doctorName: 'Dr. Sarah Jenkins',
    primaryDiagnosis: 'Acute Decompensated Heart Failure (NYHA Class III)',
    todayVitals: { bp: '116/74', pulse: 84, temp: 99.0, spo2: 95 },
    roundStatus: 'PENDING',
    progressNote: 'Bilateral basal crackles improving on IV Furosemide infusion. Net fluid negative by 1,400 ml in 24 hrs. Continue telemetry monitoring.',
    dietPlan: 'Strict fluid restriction 1.2 L/day',
    oxygenSupport: 'Nasal cannula at 2 L/min',
  },
  {
    id: 'round-004',
    uhid: 'UHID-202609-00022',
    patientName: 'Brenda Chen',
    age: 39,
    gender: 'FEMALE',
    bedCode: 'DAY-B03',
    wardName: 'OPD Observation Unit (Ground Floor)',
    admittedDate: '2026-09-22',
    doctorName: 'Dr. Sarah Jenkins',
    primaryDiagnosis: 'Vasovagal Syncope under Short-Stay Observation',
    todayVitals: { bp: '112/72', pulse: 68, temp: 98.2, spo2: 99 },
    roundStatus: 'COMPLETED',
    progressNote: 'Orthostatic vitals negative. 12-lead ECG normal sinus rhythm. Tolerating oral fluids well. Discharged with syncope precautions.',
    dietPlan: 'Normal general diet + Oral rehydration',
    oxygenSupport: 'Room Air',
  },
];

const DEFAULT_EMERGENCY_ALERTS: SharedEmergencyAlert[] = [
  {
    id: 'emg-001',
    callTime: '09:42 AM',
    location: 'Casualty / ER Bay 02',
    patientName: 'Marcus Brody',
    age: 52,
    gender: 'MALE',
    triagePriority: 'RED_IMMEDIATE',
    presentingCondition: 'Acute retrosternal crushing chest pain radiating to jaw and left arm. Diaphoretic. ECG shows ST-segment elevation in leads II, III, aVF. STAT Cardiology Evaluation requested.',
    status: 'ACTIVE',
  },
  {
    id: 'emg-002',
    callTime: '08:15 AM',
    location: 'Triage Desk 01',
    patientName: 'Helen Garcia',
    age: 60,
    gender: 'FEMALE',
    triagePriority: 'YELLOW_URGENT',
    presentingCondition: 'Sudden onset palpitations and presyncope. Pulse 145 bpm irregularly irregular. Atrial fibrillation with rapid ventricular rate. Stabilized with IV Diltiazem.',
    status: 'ATTENDED',
  },
];

const DEFAULT_NURSE_TASKS: NurseClinicalTask[] = [
  {
    id: 'task-001',
    orderNo: 'ORD-20260923-01',
    uhid: 'UHID-202609-00001',
    patientName: 'Robert Fox',
    age: 38,
    gender: 'MALE',
    doctorName: 'Dr. Sarah Jenkins',
    category: 'INJECTION',
    title: 'IV Ketorolac 30mg STAT',
    description: 'Administer slow IV push over 2 minutes for severe musculoskeletal spasm. Monitor for epigastric discomfort.',
    dosage: '30 mg',
    route: 'Intravenous (IV)',
    priority: 'STAT',
    scheduledTime: '10:00 AM',
    status: 'PENDING',
  },
  {
    id: 'task-002',
    orderNo: 'ORD-20260923-02',
    uhid: 'UHID-202609-00002',
    patientName: 'Eleanor Vance',
    age: 62,
    gender: 'FEMALE',
    doctorName: 'Dr. Michael Chang',
    category: 'MEDICATION',
    title: 'Tab Paracetamol 650mg PO',
    description: 'Provide single dose with water for acute febrile headache (Temp 99.8 F).',
    dosage: '650 mg',
    route: 'Oral (PO)',
    priority: 'ROUTINE',
    scheduledTime: '10:15 AM',
    status: 'IN_PROGRESS',
    nurseNotes: 'Patient given 1 tablet with cup of water. Recheck temp in 45 mins.',
  },
  {
    id: 'task-003',
    orderNo: 'ORD-20260923-03',
    uhid: 'UHID-202609-00003',
    patientName: 'David Miller',
    age: 45,
    gender: 'MALE',
    doctorName: 'Dr. Michael Chang',
    category: 'DRESSING',
    title: 'Aseptic Post-Op Wound Dressing',
    description: 'Clean right forearm superficial wound with Betadine & saline, apply non-adherent sterile gauze dressing.',
    priority: 'URGENT',
    scheduledTime: '10:30 AM',
    status: 'PENDING',
  },
  {
    id: 'task-004',
    orderNo: 'ORD-20260923-04',
    uhid: 'UHID-202609-00005',
    patientName: 'Sarah Connor',
    age: 29,
    gender: 'FEMALE',
    doctorName: 'Dr. Sarah Jenkins',
    category: 'SAMPLE',
    title: 'STAT Blood Sample Collection (Troponin-T + CBC)',
    description: 'Venipuncture 5ml EDTA (Purple) & 3.5ml SST (Gold). Deliver directly to Diagnostic Lab immediately.',
    priority: 'STAT',
    scheduledTime: '09:45 AM',
    status: 'COMPLETED',
    nurseNotes: 'Clean venipuncture right antecubital fossa. Sample barcoded and sent to Lab with tech Priya.',
    completedAt: '09:55 AM',
    completedBy: 'Nurse Clara Adams',
  },
  {
    id: 'task-005',
    orderNo: 'ORD-20260923-05',
    uhid: 'UHID-202609-00004',
    patientName: 'Michael Chang',
    age: 51,
    gender: 'MALE',
    doctorName: 'Dr. Sarah Jenkins',
    category: 'PROCEDURE',
    title: 'Standard 12-Lead Resting ECG',
    description: 'Obtain 12-lead ECG recording before doctor review. Check baseline rhythm.',
    priority: 'URGENT',
    scheduledTime: '10:45 AM',
    status: 'PENDING',
  },
];

const DEFAULT_OBSERVATION_BEDS: NurseObservationBed[] = [
  {
    id: 'obs-01',
    bedNumber: 'OBS-Bed 01',
    uhid: 'UHID-202609-00002',
    patientName: 'Eleanor Vance',
    age: 62,
    gender: 'FEMALE',
    doctorName: 'Dr. Michael Chang',
    diagnosis: 'Post-Injection Vasovagal Dizziness / Mild Hypotension',
    startTime: '09:15 AM',
    status: 'ACTIVE',
    readings: [
      {
        id: 'r-1',
        time: '09:15 AM',
        bp: '104/66',
        pulse: 64,
        temp: 98.6,
        spo2: 99,
        respiratoryRate: 16,
        pain: 2,
        response: 'Placed in supine position with legs elevated. Infusing 250ml Normal Saline.',
        note: 'Patient conscious and oriented.',
      },
      {
        id: 'r-2',
        time: '09:45 AM',
        bp: '116/74',
        pulse: 70,
        temp: 98.4,
        spo2: 99,
        respiratoryRate: 16,
        pain: 1,
        response: 'Dizziness significantly improved. Tolerating sips of water without nausea.',
        note: 'BP normalized. Repeat check in 30 mins.',
      },
    ],
  },
  {
    id: 'obs-02',
    bedNumber: 'OBS-Bed 02',
    uhid: 'UHID-202609-00003',
    patientName: 'David Miller',
    age: 45,
    gender: 'MALE',
    doctorName: 'Dr. Sarah Jenkins',
    diagnosis: 'Atypical Chest Discomfort under Continuous Telemetry',
    startTime: '09:30 AM',
    status: 'ACTIVE',
    readings: [
      {
        id: 'r-3',
        time: '09:30 AM',
        bp: '138/86',
        pulse: 82,
        temp: 98.8,
        spo2: 98,
        respiratoryRate: 18,
        pain: 4,
        response: 'Connected to multi-para monitor. Sorbitrate sublingual administered.',
        note: 'ECG shows sinus rhythm without ST elevations.',
      },
    ],
  },
  {
    id: 'obs-03',
    bedNumber: 'OBS-Bed 03',
    uhid: 'UHID-202609-00006',
    patientName: 'Arthur Pendelton',
    age: 71,
    gender: 'MALE',
    doctorName: 'Dr. Robert Chen',
    diagnosis: 'Acute Asthmatic Bronchospasm (Post-Nebulization Observation)',
    startTime: '08:45 AM',
    status: 'DISCHARGED',
    readings: [
      {
        id: 'r-4',
        time: '08:45 AM',
        bp: '130/80',
        pulse: 92,
        temp: 98.6,
        spo2: 94,
        respiratoryRate: 22,
        pain: 0,
        response: 'Duolin + Budecort nebulization administered. Oxygen at 2L via nasal prongs.',
      },
      {
        id: 'r-5',
        time: '09:30 AM',
        bp: '124/78',
        pulse: 78,
        temp: 98.4,
        spo2: 98,
        respiratoryRate: 16,
        pain: 0,
        response: 'Bilateral wheezing resolved. Room air trial successful. Discharged home with inhaler prescription.',
      },
    ],
  },
];

const DEFAULT_NURSE_SHIFT: NurseShiftRecord = {
  id: 'shift-today',
  shift: 'MORNING',
  date: new Date().toISOString().split('T')[0],
  nurseName: '',
  station: '',
  handoffNotes: '',
  criticalPatients: [],
  pendingTasksCount: 0,
  completedTasksCount: 0,
};

/** Day-care / observation wards (OPD day-care A/B or a ward named day-care / observation). */
export const isDaycareWardBed = (b: FlatCampusBed) => b.wardId === 'wd-opd-a' || b.wardId === 'wd-opd-b' || /day[\s-]?care|observation/i.test(`${b.wardName || ''} ${b.wardType || ''}`);

/** Client onboarding: a client copy never starts with North Hospital's demo records (patients, queue, bills, lab orders …). */
const seed = <T,>(demo: T): T => (isClientCopy() ? (Array.isArray(demo) ? [] : {}) as T : demo);

/** Client onboarding: demo records an earlier version stored in this browser are removed once (the hospital's own stay). */
export const cleanClientDemoRecords = () => {
  if (!isClientCopy()) return;
  try {   // browser-only demo stores (lab desk, lab admin, staff master, department workspace, nurse shift): emptied once
    if (!localStorage.getItem('nh_client_demo_cleared_v1')) {
      ['nh_lab_orders_v2', 'nh_lab_analyzers_v2', 'nh_lab_signed_reports_v2', 'nh_lab_activity_v2', 'nh_lab_catalog_v2', 'nh_lab_admin_v1',
        'north_hospital_master_shifts', 'north_hospital_master_staff', 'north_hospital_dept_queue', 'north_hospital_dept_shifts',
        'north_hospital_dept_schedules', 'nh_nurse_shift'].forEach((k) => localStorage.removeItem(k));
      localStorage.setItem('nh_client_demo_cleared_v1', new Date().toISOString());
    }
  } catch { /* storage blocked */ }
  const idOf = (x: Record<string, unknown>) => String(x?.id ?? x?.uhid ?? x?.invoiceNumber ?? x?.orderId ?? '');
  const lists: [string, Record<string, unknown>[]][] = [
    ['nh_patients', DEFAULT_PATIENTS], ['nh_queue', DEFAULT_QUEUE], ['nh_lab_orders', DEFAULT_LAB_ORDERS], ['nh_invoices', DEFAULT_INVOICES],
    ['nh_prescriptions', DEFAULT_PRESCRIPTIONS], ['nh_doctor_followups', DEFAULT_FOLLOW_UPS], ['nh_inpatient_rounds', DEFAULT_INPATIENT_ROUNDS],
    ['nh_emergency_alerts', DEFAULT_EMERGENCY_ALERTS], ['nh_nurse_tasks', DEFAULT_NURSE_TASKS], ['nh_nurse_obs_beds', DEFAULT_OBSERVATION_BEDS],
  ] as unknown as [string, Record<string, unknown>[]][];
  try {
    lists.forEach(([key, demo]) => {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const stored = JSON.parse(raw);
      if (!Array.isArray(stored)) return;
      const demoIds = new Set(demo.map(idOf).filter(Boolean));
      const kept = stored.filter((x: Record<string, unknown>) => !demoIds.has(idOf(x)));
      if (kept.length !== stored.length) localStorage.setItem(key, JSON.stringify(kept));
    });
    const tariffs = localStorage.getItem('nh_lab_tariffs');
    if (tariffs) {
      const parsed = JSON.parse(tariffs) as Record<string, unknown>;
      Object.keys(DEFAULT_LAB_TARIFFS).forEach((k) => delete parsed[k]);
      localStorage.setItem('nh_lab_tariffs', JSON.stringify(parsed));
    }
  } catch { /* storage blocked or unreadable: nothing to clean */ }
};

// Signed in, patients are the hospital server's (Job A Task 6): the desk keeps those it opened this session in memory
// only, never in browser storage, and forgets them when the sign-in changes (another user or hospital).
let sessionPatients: SharedPatient[] = [];
let sessionOwner: string | null = null;
const sessionList = () => {
  let owner: string | null = null;
  try {
    owner = localStorage.getItem('token');
  } catch {
    owner = null; // storage blocked: no sign-in to tie the list to, so start empty
  }
  if (owner !== sessionOwner) {
    sessionOwner = owner;
    sessionPatients = [];
  }
  return sessionPatients;
};
const rememberForSession = (p: SharedPatient): SharedPatient => {
  const list = sessionList();
  const known = list.find((x) => x.uhid === p.uhid);
  if (!known || JSON.stringify(known) !== JSON.stringify(p)) {
    sessionPatients = [p, ...list.filter((x) => x.uhid !== p.uhid)];
    window.dispatchEvent(new Event('nh_data_sync'));
  }
  return p;
};

export const patientJourneyService = {
  // --- Patients ---
  getPatients(): SharedPatient[] {
    if (opdApiMode()) return sessionList(); // server patients opened at this desk since sign-in
    const raw = localStorage.getItem('nh_patients');
    if (!raw) {
      localStorage.setItem('nh_patients', JSON.stringify(seed(DEFAULT_PATIENTS)));
      return seed(DEFAULT_PATIENTS);
    }
    try {
      return JSON.parse(raw);
    } catch {
      return seed(DEFAULT_PATIENTS);
    }
  },

  registerPatient(patient: SharedPatient): SharedPatient {
    if (opdApiMode()) throw new Error('Signed in, patient changes are saved on the hospital server (updatePatient).');
    const list = this.getPatients();
    const updated = [patient, ...list.filter((p) => p.uhid !== patient.uhid)];
    localStorage.setItem('nh_patients', JSON.stringify(updated));
    // Asynchronously synchronize with Django backend DB: only what the desk filled in (patientSyncBody, R6)
    api.post('/patients/', patientSyncBody(patient)).catch((err) => {
      console.warn('Background patient DB sync error:', err?.message || err);
    });
    return patient;
  },

  /** Register a NEW patient (integration R10): the server gives the UHID; the patient is kept on this desk under that
   *  UHID only once the server answered. Throws when it did not (nothing is saved): see createPatientError. Edits of a
   *  known patient still go through registerPatient. */
  async createPatient(patient: Omit<SharedPatient, 'uhid'>): Promise<SharedPatient> {
    const res = await api.post<{ uhid?: string }>('/patients/', newPatientBody({ ...patient, uhid: '' } as SharedPatient));
    const uhid = res.data?.uhid;
    if (!uhid) throw new Error('The server did not return a UHID');
    const saved = { ...patient, uhid } as SharedPatient;
    if (opdApiMode()) return rememberForSession(saved);
    localStorage.setItem('nh_patients', JSON.stringify([saved, ...this.getPatients().filter((p) => p.uhid !== uhid)]));
    return saved;
  },

  /** Save an edit of a known patient on the hospital server. Resolves the saved patient; throws when the server did
   *  not take it, so nothing is kept and the form stays open (Job A Task 6: no background sync). */
  async updatePatient(patient: SharedPatient): Promise<SharedPatient> {
    await api.post('/patients/', patientSyncBody(patient));
    return opdApiMode() ? rememberForSession(patient) : patient;
  },

  /** Keep a patient from the hospital's server list on this desk (the desk's dialogs read this list). Nothing is sent
   *  back to the server: registerPatient would overwrite the server record with its defaults. */
  rememberPatient(patient: SharedPatient): SharedPatient {
    if (opdApiMode()) return rememberForSession(patient);
    const list = this.getPatients();
    if (!list.some((p) => p.uhid === patient.uhid)) {
      localStorage.setItem('nh_patients', JSON.stringify([patient, ...list]));
      window.dispatchEvent(new Event('nh_data_sync'));
    }
    return patient;
  },

  // --- Queue ---
  getQueue(): SharedQueueToken[] {
    // Signed in: today's OPD visits from the server (the browser queue is not used)
    if (opdApiMode()) return OpdApi.queue();
    const raw = localStorage.getItem('nh_queue');
    if (!raw) {
      localStorage.setItem('nh_queue', JSON.stringify(seed(DEFAULT_QUEUE)));
      return seed(DEFAULT_QUEUE);
    }
    try {
      return JSON.parse(raw);
    } catch {
      return seed(DEFAULT_QUEUE);
    }
  },

  addQueueToken(token: SharedQueueToken): SharedQueueToken {
    if (opdApiMode()) {
      console.warn('addQueueToken is browser-only; signed in, issue visits through opdActions.issue');
      return token;
    }
    const list = this.getQueue();
    const updated = [token, ...list.filter((q) => q.token !== token.token)];
    localStorage.setItem('nh_queue', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    queueOpdSync([token]);
    return token;
  },

  /** Push today's desk-issued tokens to billing (run once when the reception desk opens). */
  syncTodayQueueToBilling(): void {
    if (opdApiMode()) return; // visits are already on the server
    const today = localDay(new Date());
    queueOpdSync(this.getQueue().filter((q) => {
      const m = DESK_TOKEN_ID.exec(q.id || '');
      return !!m && localDay(new Date(Number(m[2]))) === today;
    }));
  },

  updateQueueStatus(tokenNo: number, status: string): void {
    if (opdApiMode()) {
      console.warn('updateQueueStatus is browser-only; signed in, use opdActions');
      return;
    }
    const list = this.getQueue();
    const updated = list.map((q) => (q.token === tokenNo ? { ...q, status } : q));
    localStorage.setItem('nh_queue', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    queueOpdSync(updated.filter((q) => q.token === tokenNo));
  },

  updateQueueToken(tokenNo: number, updates: Partial<SharedQueueToken>): void {
    if (opdApiMode()) {
      console.warn('updateQueueToken is browser-only; signed in, use opdActions', updates);
      return;
    }
    const list = this.getQueue();
    const updated = list.map((q) => (q.token === tokenNo ? { ...q, ...updates } : q));
    localStorage.setItem('nh_queue', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    queueOpdSync(updated.filter((q) => q.token === tokenNo));
  },

  deleteQueueToken(tokenNo: number): void {
    if (opdApiMode()) {
      console.warn('deleteQueueToken is browser-only; signed in, cancel through opdActions');
      return;
    }
    const list = this.getQueue();
    const updated = list.filter((q) => q.token !== tokenNo);
    localStorage.setItem('nh_queue', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    // A removed token releases its consultation charge at the cashier
    queueOpdSync(list.filter((q) => q.token === tokenNo).map((q) => ({ ...q, status: 'CANCELLED' })));
  },

  // --- Laboratory Orders & Tariffs ---
  getLabTariffs(): Record<string, LabTariffItem> {
    // Signed in against the server: the live Billing price (once loaded)
    const server = labApiMode() ? LabApi.pricing() : null;
    if (server) return server.tariffs;
    const raw = localStorage.getItem('nh_lab_tariffs');
    if (!raw) {
      localStorage.setItem('nh_lab_tariffs', JSON.stringify(seed(DEFAULT_LAB_TARIFFS)));
      return seed(DEFAULT_LAB_TARIFFS);
    }
    try {
      return JSON.parse(raw);
    } catch {
      return seed(DEFAULT_LAB_TARIFFS);
    }
  },

  getLabTestPrice(testName: string, isStat: boolean = false): number {
    const tariffs = this.getLabTariffs();
    // D7: signed in, the server lists lab prices by test code; the demo lists them by name
    const item = tariffs[testName] || Object.values(tariffs).find((t: LabTariffItem) => t.testName === testName);
    if (item) {
      let price = item.basePrice;
      if (isStat && item.statSurcharge) {
        const extra = parseFloat(item.statSurcharge.replace(/[^0-9.]/g, '')) || 0;
        price += extra;
      }
      return price;
    }
    return isStat ? 600 : 450;
  },

  updateLabTariff(tariff: LabTariffItem): void {
    const tariffs = this.getLabTariffs();
    tariffs[tariff.testName] = tariff;
    localStorage.setItem('nh_lab_tariffs', JSON.stringify(tariffs));
    window.dispatchEvent(new Event('nh_data_sync'));
  },

  syncAllLabTariffs(newTariffs: Record<string, LabTariffItem>): void {
    const current = this.getLabTariffs();
    const updated = { ...current, ...newTariffs };
    localStorage.setItem('nh_lab_tariffs', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
  },

  getLabOrders(): SharedLabOrder[] {
    if (labApiMode()) {
      // Lab orders come from the server; radiology requests are not lab tests and stay local
      return [...LabApi.sharedOrders(), ...this.getLocalLabOrders().filter((o) => o.category === 'Radiology')];
    }
    return this.getLocalLabOrders();
  },

  getLocalLabOrders(): SharedLabOrder[] {
    const raw = localStorage.getItem('nh_lab_orders');
    if (!raw) {
      localStorage.setItem('nh_lab_orders', JSON.stringify(seed(DEFAULT_LAB_ORDERS)));
      return seed(DEFAULT_LAB_ORDERS);
    }
    try {
      return JSON.parse(raw);
    } catch {
      return seed(DEFAULT_LAB_ORDERS);
    }
  },

  /** location / clinicalNotes are sent to the lab with the order (where to collect, why it was ordered). */
  addLabOrder(order: SharedLabOrder, context: { location?: string; clinicalNotes?: string } = {}): SharedLabOrder {
    if (labApiMode() && order.category !== 'Radiology') {
      void LabApi.createOrder({
        uhid: order.uhid,
        testName: order.testName,
        priority: order.priority || 'ROUTINE',
        location: context.location,
        clinicalNotes: context.clinicalNotes,
      });
      return order;
    }
    const list = this.getLocalLabOrders();
    const updated = [order, ...list.filter((o) => o.id !== order.id)];
    localStorage.setItem('nh_lab_orders', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    window.dispatchEvent(new Event('nh_lab_sync'));
    return order;
  },

  updateLabOrder(orderId: string, updates: Partial<SharedLabOrder>): void {
    const list = this.getLocalLabOrders();
    const updated = list.map((o) => (o.id === orderId ? { ...o, ...updates } : o));
    localStorage.setItem('nh_lab_orders', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    window.dispatchEvent(new Event('nh_lab_sync'));
  },

  collectSample(orderId: string, collectorName: string = 'Nurse Clara Adams'): SharedLabOrder | null {
    if (labApiMode() && LabApi.raw(orderId)) {
      // Billing clears collection on the server; a refusal comes back as a lab error message
      void LabApi.collect(orderId);
      return this.getLabOrders().find((o) => o.id === orderId) || null;
    }
    const list = this.getLocalLabOrders();
    const target = list.find((o) => o.id === orderId);
    if (!target) return null;

    const updatedOrder: SharedLabOrder = {
      ...target,
      stage: 'COLLECTED',
      sampleCollector: collectorName,
      collectedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      barcode: target.barcode || `BC-${Date.now().toString().slice(-8)}`,
    };

    const updatedList = list.map((o) => (o.id === orderId ? updatedOrder : o));
    localStorage.setItem('nh_lab_orders', JSON.stringify(updatedList));
    window.dispatchEvent(new Event('nh_data_sync'));
    window.dispatchEvent(new Event('nh_lab_sync'));
    return updatedOrder;
  },

  acknowledgeCriticalLabOrder(orderId: string, doctorName: string, ackNote?: string): SharedLabOrder | null {
    if (labApiMode() && LabApi.raw(orderId)) {
      void LabApi.acknowledgeCritical(orderId, ackNote || `Acknowledged by ${doctorName}`);
      return this.getLabOrders().find((o) => o.id === orderId) || null;
    }
    const list = this.getLocalLabOrders();
    const target = list.find((o) => o.id === orderId);
    if (!target) return null;

    const updatedOrder: SharedLabOrder = {
      ...target,
      criticalAcknowledged: true,
      criticalAcknowledgedBy: doctorName,
      criticalAcknowledgedAt: new Date().toLocaleString(),
      criticalAckNote: ackNote || 'Acknowledged by Attending Physician',
    };

    const updatedList = list.map((o) => (o.id === orderId ? updatedOrder : o));
    localStorage.setItem('nh_lab_orders', JSON.stringify(updatedList));
    window.dispatchEvent(new Event('nh_data_sync'));
    window.dispatchEvent(new Event('nh_lab_sync'));
    return updatedOrder;
  },

  appendLabOrderToBilling(order: SharedLabOrder): SharedInvoice {
    const invoices = this.getInvoices();
    const openInv = invoices.find(
      (inv) => inv.uhid === order.uhid && (inv.status === 'UNPAID' || inv.status === 'PARTIALLY_PAID')
    );

    const labItem = {
      source: 'Laboratory' as const,
      description: `${order.testName}${order.priority === 'STAT' ? ' [STAT]' : ''}`,
      qty: 1,
      unitPrice: order.price,
      total: order.price,
    };

    if (openInv) {
      const alreadyHas = openInv.items.some((it) => it.description === labItem.description);
      if (!alreadyHas) {
        const updatedItems = [...openInv.items, labItem];
        const newSubtotal = openInv.subtotal + order.price;
        const newTotal = newSubtotal - openInv.discount + openInv.tax - openInv.advanceDeducted;
        const newBalance = Math.max(0, newTotal - openInv.paid);

        const updatedInv: SharedInvoice = {
          ...openInv,
          subtotal: newSubtotal,
          total: newTotal,
          balance: newBalance,
          items: updatedItems,
        };

        this.updateInvoice(openInv.id, updatedInv);
        return updatedInv;
      }
      return openInv;
    }

    const newInv: SharedInvoice = {
      id: `inv-lab-${Date.now()}`,
      invNo: `INV-LAB-${Math.floor(1000 + Math.random() * 9000)}`,
      patientName: order.patientName,
      uhid: order.uhid,
      phone: '+91 98765 43210',
      category: 'LAB',
      date: new Date().toISOString().split('T')[0],
      subtotal: order.price,
      discount: 0,
      tax: 0,
      advanceDeducted: 0,
      total: order.price,
      paid: 0,
      balance: order.price,
      status: 'UNPAID',
      items: [labItem],
    };

    return this.addInvoice(newInv);
  },

  // --- Invoices ---
  getInvoices(): SharedInvoice[] {
    if (opdApiMode()) return []; // signed in, receipts come from the visits on the server (Job A Task 6)
    const raw = localStorage.getItem('nh_invoices');
    if (!raw) {
      localStorage.setItem('nh_invoices', JSON.stringify(seed(DEFAULT_INVOICES)));
      return seed(DEFAULT_INVOICES);
    }
    try {
      return JSON.parse(raw);
    } catch {
      return seed(DEFAULT_INVOICES);
    }
  },

  addInvoice(invoice: SharedInvoice): SharedInvoice {
    if (opdApiMode()) throw new Error('Signed in, desk invoices are kept on the hospital server, not in this browser.');
    const list = this.getInvoices();
    const updated = [invoice, ...list.filter((i) => i.id !== invoice.id)];
    localStorage.setItem('nh_invoices', JSON.stringify(updated));
    return invoice;
  },

  updateInvoice(invoiceId: string, updates: Partial<SharedInvoice>): void {
    if (opdApiMode()) throw new Error('Signed in, desk invoices are kept on the hospital server, not in this browser.');
    const list = this.getInvoices();
    const updated = list.map((i) => (i.id === invoiceId ? { ...i, ...updates } : i));
    localStorage.setItem('nh_invoices', JSON.stringify(updated));
  },

  // --- Advance appointments (front desk) ---
  getAppointments(): SharedAppointment[] {
    if (opdApiMode()) return OpdApi.appointments();
    try {
      return JSON.parse(localStorage.getItem('nh_appointments') || '[]');
    } catch {
      return [];
    }
  },

  saveAppointment(appt: SharedAppointment): SharedAppointment {
    const list = this.getAppointments();
    localStorage.setItem('nh_appointments', JSON.stringify([appt, ...list.filter((a) => a.id !== appt.id)]));
    window.dispatchEvent(new Event('nh_data_sync'));
    return appt;
  },

  updateAppointment(id: string, updates: Partial<SharedAppointment>): SharedAppointment | null {
    const list = this.getAppointments();
    const hit = list.find((a) => a.id === id);
    if (!hit) return null;
    const next = { ...hit, ...updates };
    localStorage.setItem('nh_appointments', JSON.stringify(list.map((a) => (a.id === id ? next : a))));
    window.dispatchEvent(new Event('nh_data_sync'));
    return next;
  },

  // --- Nurse station: bed charts, treatment room, handovers ---
  getNurseChart(): NurseChartEntry[] {
    if (opdApiMode()) return OpdApi.chart();
    try {
      return JSON.parse(localStorage.getItem('nh_nurse_chart') || '[]');
    } catch {
      return [];
    }
  },

  addNurseChartEntry(entry: NurseChartEntry): NurseChartEntry {
    localStorage.setItem('nh_nurse_chart', JSON.stringify([entry, ...this.getNurseChart()]));
    window.dispatchEvent(new Event('nh_data_sync'));
    return entry;
  },

  getNurseProcedures(): NurseProcedure[] {
    if (opdApiMode()) return OpdApi.procedures();
    try {
      return JSON.parse(localStorage.getItem('nh_nurse_procedures') || '[]');
    } catch {
      return [];
    }
  },

  addNurseProcedure(proc: NurseProcedure): NurseProcedure {
    localStorage.setItem('nh_nurse_procedures', JSON.stringify([proc, ...this.getNurseProcedures()]));
    window.dispatchEvent(new Event('nh_data_sync'));
    return proc;
  },

  getNurseHandovers(): NurseHandover[] {
    try {
      return JSON.parse(localStorage.getItem('nh_nurse_handovers') || '[]');
    } catch {
      return [];
    }
  },

  addNurseHandover(h: NurseHandover): NurseHandover {
    localStorage.setItem('nh_nurse_handovers', JSON.stringify([h, ...this.getNurseHandovers()]));
    window.dispatchEvent(new Event('nh_data_sync'));
    return h;
  },

  getPatientDocuments(): PatientDocument[] {
    try {
      return JSON.parse(localStorage.getItem('nh_patient_documents') || '[]');
    } catch {
      return [];
    }
  },

  /** Throws when the browser store is full (large scans). */
  addPatientDocument(doc: PatientDocument): PatientDocument {
    localStorage.setItem('nh_patient_documents', JSON.stringify([doc, ...this.getPatientDocuments()]));
    window.dispatchEvent(new Event('nh_data_sync'));
    return doc;
  },

  updatePatientDocument(id: string, updates: Partial<PatientDocument>): void {
    localStorage.setItem('nh_patient_documents', JSON.stringify(this.getPatientDocuments().map((d) => (d.id === id ? { ...d, ...updates } : d))));
    window.dispatchEvent(new Event('nh_data_sync'));
  },

  getDoctorSessions(): Record<string, DoctorSession> {
    if (opdApiMode()) return OpdApi.sessions();
    try {
      return JSON.parse(localStorage.getItem('nh_doctor_sessions') || '{}');
    } catch {
      return {};
    }
  },

  setDoctorSession(session: DoctorSession): DoctorSession {
    if (opdApiMode()) {
      void OpdApi.call('put', '/opd/doctor-status/', { doctor: session.doctor, status: session.status, until: session.until, note: session.note });
      return session;
    }
    localStorage.setItem('nh_doctor_sessions', JSON.stringify({ ...this.getDoctorSessions(), [session.doctor]: session }));
    window.dispatchEvent(new Event('nh_data_sync'));
    return session;
  },

  getAssistantLog(): AssistantLogEntry[] {
    try {
      return JSON.parse(localStorage.getItem('nh_assistant_log') || '[]');
    } catch {
      return [];
    }
  },

  addAssistantLog(entry: AssistantLogEntry): AssistantLogEntry {
    localStorage.setItem('nh_assistant_log', JSON.stringify([entry, ...this.getAssistantLog()].slice(0, 2000)));
    window.dispatchEvent(new Event('nh_data_sync'));
    return entry;
  },

  getConsultDraft<T = unknown>(tokenId: string): T | null {
    if (opdApiMode()) return (OpdApi.draftOf(tokenId) as T) ?? null; // signed in, the draft is the server's only
    try {
      return (JSON.parse(localStorage.getItem('nh_consult_drafts') || '{}') as Record<string, T>)[tokenId] ?? null;
    } catch {
      return null;
    }
  },

  saveConsultDraft(tokenId: string, draft: unknown | null): void {
    if (opdApiMode()) throw new Error('Signed in, consultation drafts are saved on the hospital server (opdActions.saveDraft).');
    let all: Record<string, unknown> = {};
    try {
      all = JSON.parse(localStorage.getItem('nh_consult_drafts') || '{}');
    } catch {
      all = {};
    }
    if (draft === null) delete all[tokenId];
    else all[tokenId] = draft;
    localStorage.setItem('nh_consult_drafts', JSON.stringify(all));
  },

  getRoundNotes(): RoundNote[] {
    if (opdApiMode()) return OpdApi.rounds();
    try {
      return JSON.parse(localStorage.getItem('nh_round_notes') || '[]');
    } catch {
      return [];
    }
  },

  addRoundNote(n: RoundNote): RoundNote {
    localStorage.setItem('nh_round_notes', JSON.stringify([n, ...this.getRoundNotes()]));
    window.dispatchEvent(new Event('nh_data_sync'));
    return n;
  },

  getDoctorBlocks(): DoctorBlock[] {
    if (opdApiMode()) return OpdApi.blocks();
    try {
      return JSON.parse(localStorage.getItem('nh_doctor_blocks') || '[]');
    } catch {
      return [];
    }
  },

  addDoctorBlock(b: DoctorBlock): DoctorBlock {
    if (opdApiMode()) {
      void OpdApi.call('post', '/opd/doctor-blocks/', { doctor: b.doctor, date: b.date, all_day: b.allDay, from: b.from, to: b.to, reason: b.reason });
      return b;
    }
    localStorage.setItem('nh_doctor_blocks', JSON.stringify([b, ...this.getDoctorBlocks()]));
    window.dispatchEvent(new Event('nh_data_sync'));
    return b;
  },

  removeDoctorBlock(id: string): void {
    if (opdApiMode()) {
      void OpdApi.call('delete', `/opd/doctor-blocks/${id}/`);
      return;
    }
    localStorage.setItem('nh_doctor_blocks', JSON.stringify(this.getDoctorBlocks().filter((b) => b.id !== id)));
    window.dispatchEvent(new Event('nh_data_sync'));
  },

  getOpdAdminLog(): OpdAdminLogEntry[] {
    if (opdApiMode()) return OpdApi.auditLog();
    try {
      return JSON.parse(localStorage.getItem('nh_opd_admin_log') || '[]');
    } catch {
      return [];
    }
  },

  addOpdAdminLog(e: OpdAdminLogEntry): OpdAdminLogEntry {
    if (opdApiMode()) {
      // the desk's own wording of the change, kept beside the server's record of the published settings
      void OpdApi.call('post', '/opd/admin-audit/', { kind: e.kind, subject: e.subject, change: e.change, before: e.before, after: e.after });
      return e;
    }
    localStorage.setItem('nh_opd_admin_log', JSON.stringify([e, ...this.getOpdAdminLog()].slice(0, 3000)));
    window.dispatchEvent(new Event('nh_data_sync'));
    return e;
  },

  /** Emergency call (Code Blue / rapid response) shown on the doctor desks until attended. */
  raiseEmergencyAlert(alert: SharedEmergencyAlert): SharedEmergencyAlert {
    localStorage.setItem('nh_emergency_alerts', JSON.stringify([alert, ...this.getEmergencyAlerts()]));
    window.dispatchEvent(new Event('nh_data_sync'));
    return alert;
  },

  // --- Daily Counter Shift Session ---
  getCounterSession(): DailyCounterSession {
    const raw = localStorage.getItem('nh_counter_session');
    if (!raw) {
      const defaultSession: DailyCounterSession = {
        id: `cnt-${new Date().toISOString().slice(0, 10)}`,
        counterNumber: 'Desk #1',
        receptionistName: 'Emma FrontDesk',
        shift: 'Morning Shift (08:00 - 16:00)',
        openedAt: '08:00 AM',
        status: 'OPEN',
        openingFloat: 150.0,
        notes: 'Daily counter opened with $150 opening float cash.',
      };
      localStorage.setItem('nh_counter_session', JSON.stringify(defaultSession));
      return defaultSession;
    }
    try {
      return JSON.parse(raw);
    } catch {
      return {
        id: `cnt-${new Date().toISOString().slice(0, 10)}`,
        counterNumber: 'Desk #1',
        receptionistName: 'Emma FrontDesk',
        shift: 'Morning Shift (08:00 - 16:00)',
        openedAt: '08:00 AM',
        status: 'OPEN',
        openingFloat: 150.0,
      };
    }
  },

  openCounterSession(data: Partial<DailyCounterSession>): DailyCounterSession {
    const current = this.getCounterSession();
    const newSession: DailyCounterSession = {
      ...current,
      id: `cnt-${Date.now()}`,
      status: 'OPEN',
      openedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      closedAt: undefined,
      ...data,
    };
    localStorage.setItem('nh_counter_session', JSON.stringify(newSession));
    return newSession;
  },

  closeCounterSession(closingNotes?: string): DailyCounterSession {
    const current = this.getCounterSession();
    const closedSession: DailyCounterSession = {
      ...current,
      status: 'CLOSED',
      closedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      notes: closingNotes || current.notes,
    };
    localStorage.setItem('nh_counter_session', JSON.stringify(closedSession));
    return closedSession;
  },

  resetDemo(): void {
    localStorage.setItem('nh_patients', JSON.stringify(seed(DEFAULT_PATIENTS)));
    localStorage.setItem('nh_queue', JSON.stringify(seed(DEFAULT_QUEUE)));
    localStorage.setItem('nh_lab_orders', JSON.stringify(seed(DEFAULT_LAB_ORDERS)));
    localStorage.setItem('nh_lab_tariffs', JSON.stringify(seed(DEFAULT_LAB_TARIFFS)));
    localStorage.setItem('nh_invoices', JSON.stringify(seed(DEFAULT_INVOICES)));
    window.dispatchEvent(new Event('nh_data_sync'));
  },

  // --- Campus Infrastructure & Bed Management ---
  getCampusBuildings(): BuildingNode[] {
    return getCampusBuildings();
  },

  getFlatBedsList(): FlatCampusBed[] {
    const local = this.getLocalFlatBedsList();
    if (!opdApiMode()) return local;
    // Signed in: who is in a day-care bed comes from the server; a hospital with no campus in this browser (every
    // hospital but the North demo) takes the bed layout from the server too (step 3 L2)
    const list = local.length ? local : OpdApi.serverBeds();
    return OpdApi.overlayBeds(list, isDaycareWardBed);
  },

  getLocalFlatBedsList(): FlatCampusBed[] {
    const buildings = getCampusBuildings();
    const result: FlatCampusBed[] = [];

    buildings.forEach((bld) => {
      (bld.floors || []).forEach((fl) => {
        (fl.wards || []).forEach((w) => {
          (w.beds || []).forEach((b) => {
            result.push({
              buildingId: bld.id,
              buildingName: bld.name,
              buildingCode: bld.code,
              floorId: fl.id,
              floorName: fl.floorNumber,
              floorCode: fl.code,
              wardId: w.id,
              wardName: w.name,
              wardCode: w.code,
              wardType: w.wardType,
              supervisorNurse: w.supervisorNurse,
              departmentName: w.departmentName,
              roomNumber: b.roomNumber || 'General Bay',
              roomType: b.roomType || 'Standard',
              bed: b,
            });
          });
        });
      });
    });

    return result;
  },

  allocateCampusBed(
    buildingId: string,
    floorId: string,
    wardId: string,
    bedId: string,
    occupant: InpatientCareDetails
  ): boolean {
    const buildings = getCampusBuildings();
    let found = false;

    const updated = buildings.map((bld) => {
      if (buildingId && bld.id !== buildingId) return bld;
      return {
        ...bld,
        floors: (bld.floors || []).map((fl) => {
          if (floorId && fl.id !== floorId) return fl;
          return {
            ...fl,
            wards: (fl.wards || []).map((w) => {
              if (wardId && w.id !== wardId) return w;
              return {
                ...w,
                beds: (w.beds || []).map((b) => {
                  if (b.id === bedId) {
                    found = true;
                    return {
                      ...b,
                      status: 'OCCUPIED' as const,
                      cleanlinessStatus: 'SANITIZED' as const,
                      inpatientDetails: occupant,
                    };
                  }
                  return b;
                }),
              };
            }),
          };
        }),
      };
    });

    if (found) {
      saveCampusBuildings(updated);
    }
    return found;
  },

  dischargeCampusBed(
    buildingId: string,
    floorId: string,
    wardId: string,
    bedId: string
  ): boolean {
    const buildings = getCampusBuildings();
    let found = false;

    const updated = buildings.map((bld) => {
      return {
        ...bld,
        floors: (bld.floors || []).map((fl) => {
          return {
            ...fl,
            wards: (fl.wards || []).map((w) => {
              return {
                ...w,
                beds: (w.beds || []).map((b) => {
                  if (b.id === bedId) {
                    found = true;
                    return {
                      ...b,
                      status: 'AVAILABLE' as const,
                      cleanlinessStatus: 'NEEDS_CLEANING' as const,
                      inpatientDetails: undefined,
                    };
                  }
                  return b;
                }),
              };
            }),
          };
        }),
      };
    });

    if (found) {
      saveCampusBuildings(updated);
    }
    return found;
  },

  markCampusBedCleaned(
    bedId: string,
    cleanerName: string = 'Housekeeping Staff'
  ): boolean {
    const buildings = getCampusBuildings();
    let found = false;

    const updated = buildings.map((bld) => {
      return {
        ...bld,
        floors: (bld.floors || []).map((fl) => {
          return {
            ...fl,
            wards: (fl.wards || []).map((w) => {
              return {
                ...w,
                beds: (w.beds || []).map((b) => {
                  if (b.id === bedId) {
                    found = true;
                    return {
                      ...b,
                      status: b.status === 'MAINTENANCE' ? ('AVAILABLE' as const) : b.status,
                      cleanlinessStatus: 'SANITIZED' as const,
                      lastCleanedAt: `Today, ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
                      assignedCleaner: cleanerName,
                    };
                  }
                  return b;
                }),
              };
            }),
          };
        }),
      };
    });

    if (found) {
      saveCampusBuildings(updated);
    }
    return found;
  },

  transferCampusBed(
    sourceBedId: string,
    targetBedId: string
  ): boolean {
    const buildings = getCampusBuildings();
    let sourceOccupant: InpatientCareDetails | undefined;
    let foundSource = false;
    let foundTarget = false;

    // 1. Locate and extract source occupant
    buildings.forEach((bld) => {
      (bld.floors || []).forEach((fl) => {
        (fl.wards || []).forEach((w) => {
          (w.beds || []).forEach((b) => {
            if (b.id === sourceBedId && b.inpatientDetails) {
              sourceOccupant = b.inpatientDetails;
              foundSource = true;
            }
          });
        });
      });
    });

    if (!foundSource || !sourceOccupant) return false;

    // 2. Move occupant to target and vacate source
    const updated = buildings.map((bld) => {
      return {
        ...bld,
        floors: (bld.floors || []).map((fl) => {
          return {
            ...fl,
            wards: (fl.wards || []).map((w) => {
              return {
                ...w,
                beds: (w.beds || []).map((b) => {
                  if (b.id === sourceBedId) {
                    return {
                      ...b,
                      status: 'AVAILABLE' as const,
                      cleanlinessStatus: 'NEEDS_CLEANING' as const,
                      inpatientDetails: undefined,
                    };
                  }
                  if (b.id === targetBedId) {
                    foundTarget = true;
                    return {
                      ...b,
                      status: 'OCCUPIED' as const,
                      cleanlinessStatus: 'SANITIZED' as const,
                      inpatientDetails: sourceOccupant,
                    };
                  }
                  return b;
                }),
              };
            }),
          };
        }),
      };
    });

    if (foundTarget) {
      saveCampusBuildings(updated);
    }
    return foundTarget;
  },

  // --- Doctor Prescriptions ---
  getPrescriptions(): SharedPrescription[] {
    // Signed in, today's from the server only; older ones are read with OpdRecords.prescriptionHistory / prescriptionsSince
    if (opdApiMode()) return OpdApi.prescriptions();
    const raw = localStorage.getItem('nh_prescriptions');
    if (!raw) {
      localStorage.setItem('nh_prescriptions', JSON.stringify(seed(DEFAULT_PRESCRIPTIONS)));
      return seed(DEFAULT_PRESCRIPTIONS);
    }
    try {
      return JSON.parse(raw);
    } catch {
      return seed(DEFAULT_PRESCRIPTIONS);
    }
  },

  addPrescription(rx: SharedPrescription): SharedPrescription {
    if (opdApiMode()) throw new Error('Signed in, prescriptions are written on the hospital server when the consultation is completed.');
    const list = this.getPrescriptions();
    const updated = [rx, ...list];
    localStorage.setItem('nh_prescriptions', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    return rx;
  },

  // --- Doctor Follow-ups ---
  getFollowUps(): SharedDoctorFollowUp[] {
    if (opdApiMode()) return OpdApi.followUps();
    const raw = localStorage.getItem('nh_doctor_followups');
    if (!raw) {
      localStorage.setItem('nh_doctor_followups', JSON.stringify(seed(DEFAULT_FOLLOW_UPS)));
      return seed(DEFAULT_FOLLOW_UPS);
    }
    try {
      return JSON.parse(raw);
    } catch {
      return seed(DEFAULT_FOLLOW_UPS);
    }
  },

  addFollowUp(fu: SharedDoctorFollowUp): SharedDoctorFollowUp {
    if (opdApiMode()) return fu; // signed in, the server records the follow-up when the consultation is completed
    const list = this.getFollowUps();
    const updated = [fu, ...list];
    localStorage.setItem('nh_doctor_followups', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    return fu;
  },

  updateFollowUpStatus(id: string, status: 'PENDING_BOOKING' | 'BOOKED' | 'COMPLETED', bookedSlot?: string): boolean {
    if (opdApiMode()) return false; // the server moves follow-ups with their bookings
    const list = this.getFollowUps();
    const updated = list.map((f) => (f.id === id ? { ...f, status, bookedSlot: bookedSlot || f.bookedSlot } : f));
    localStorage.setItem('nh_doctor_followups', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    return true;
  },

  // --- Inpatient Rounds ---
  getInpatientRounds(): SharedInpatientRound[] {
    const raw = localStorage.getItem('nh_inpatient_rounds');
    if (!raw) {
      localStorage.setItem('nh_inpatient_rounds', JSON.stringify(seed(DEFAULT_INPATIENT_ROUNDS)));
      return seed(DEFAULT_INPATIENT_ROUNDS);
    }
    try {
      return JSON.parse(raw);
    } catch {
      return seed(DEFAULT_INPATIENT_ROUNDS);
    }
  },

  updateInpatientRound(id: string, progressNote: string, status: 'PENDING' | 'COMPLETED' = 'COMPLETED'): boolean {
    const list = this.getInpatientRounds();
    const updated = list.map((r) => (r.id === id ? { ...r, progressNote, roundStatus: status } : r));
    localStorage.setItem('nh_inpatient_rounds', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    return true;
  },

  // --- Emergency Alerts ---
  getEmergencyAlerts(): SharedEmergencyAlert[] {
    if (opdApiMode()) return OpdApi.alerts();
    const raw = localStorage.getItem('nh_emergency_alerts');
    if (!raw) {
      localStorage.setItem('nh_emergency_alerts', JSON.stringify(seed(DEFAULT_EMERGENCY_ALERTS)));
      return seed(DEFAULT_EMERGENCY_ALERTS);
    }
    try {
      return JSON.parse(raw);
    } catch {
      return seed(DEFAULT_EMERGENCY_ALERTS);
    }
  },

  markEmergencyAlertAttended(id: string): boolean {
    const list = this.getEmergencyAlerts();
    const updated = list.map((a) => (a.id === id ? { ...a, status: 'ATTENDED' as const } : a));
    localStorage.setItem('nh_emergency_alerts', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    return true;
  },

  // --- Nurse Station: Tasks ---
  getNurseTasks(): NurseClinicalTask[] {
    const raw = localStorage.getItem('nh_nurse_tasks');
    if (!raw) {
      localStorage.setItem('nh_nurse_tasks', JSON.stringify(seed(DEFAULT_NURSE_TASKS)));
      return seed(DEFAULT_NURSE_TASKS);
    }
    try {
      return JSON.parse(raw);
    } catch {
      return seed(DEFAULT_NURSE_TASKS);
    }
  },

  addNurseTask(task: NurseClinicalTask): NurseClinicalTask {
    const list = this.getNurseTasks();
    const updated = [task, ...list];
    localStorage.setItem('nh_nurse_tasks', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    return task;
  },

  updateNurseTaskStatus(id: string, status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED', nurseNotes?: string): boolean {
    const list = this.getNurseTasks();
    const updated = list.map((t) =>
      t.id === id
        ? {
            ...t,
            status,
            nurseNotes: nurseNotes !== undefined ? nurseNotes : t.nurseNotes,
            completedAt: status === 'COMPLETED' ? new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : t.completedAt,
            completedBy: status === 'COMPLETED' ? 'Nurse Clara Adams' : t.completedBy,
          }
        : t
    );
    localStorage.setItem('nh_nurse_tasks', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    return true;
  },

  // --- Nurse Station: Observation Beds ---
  getObservationBeds(): NurseObservationBed[] {
    const raw = localStorage.getItem('nh_nurse_obs_beds');
    if (!raw) {
      localStorage.setItem('nh_nurse_obs_beds', JSON.stringify(seed(DEFAULT_OBSERVATION_BEDS)));
      return seed(DEFAULT_OBSERVATION_BEDS);
    }
    try {
      return JSON.parse(raw);
    } catch {
      return seed(DEFAULT_OBSERVATION_BEDS);
    }
  },

  addObservationReading(bedId: string, reading: Omit<NurseObservationReading, 'id'>): boolean {
    const list = this.getObservationBeds();
    const newReading: NurseObservationReading = {
      ...reading,
      id: `r-${Date.now()}`,
    };
    const updated = list.map((b) => (b.id === bedId ? { ...b, readings: [...b.readings, newReading] } : b));
    localStorage.setItem('nh_nurse_obs_beds', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    return true;
  },

  escalateObservationBed(bedId: string, _escalationNote?: string): boolean {
    const list = this.getObservationBeds();
    const updated = list.map((b) => (b.id === bedId ? { ...b, status: 'ESCALATED' as const } : b));
    localStorage.setItem('nh_nurse_obs_beds', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    return true;
  },

  dischargeObservationBed(bedId: string): boolean {
    const list = this.getObservationBeds();
    const updated = list.map((b) => (b.id === bedId ? { ...b, status: 'DISCHARGED' as const } : b));
    localStorage.setItem('nh_nurse_obs_beds', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    return true;
  },

  // --- Nurse Station: Shift & Handover ---
  getNurseShiftRecord(): NurseShiftRecord {
    const raw = localStorage.getItem('nh_nurse_shift');
    if (!raw) {
      localStorage.setItem('nh_nurse_shift', JSON.stringify(DEFAULT_NURSE_SHIFT));
      return DEFAULT_NURSE_SHIFT;
    }
    try {
      return JSON.parse(raw);
    } catch {
      return DEFAULT_NURSE_SHIFT;
    }
  },

  submitNurseHandover(record: Partial<NurseShiftRecord>): NurseShiftRecord {
    const current = this.getNurseShiftRecord();
    const updated: NurseShiftRecord = {
      ...current,
      ...record,
      submittedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    localStorage.setItem('nh_nurse_shift', JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_data_sync'));
    return updated;
  },
};
