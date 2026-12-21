// HR Phase 1 & 2 (hr-plan §10, §11): worker records, employee master, documents, onboarding checklist gate,
// restricted identity / bank, HR authority and interim-admin handover.
import api from './api';
import { selfRolesFromServer } from '../components/staff/selfJoin';
import type { SelfJoinPick, SelfRoleChoice } from '../components/staff/selfJoin';

export const serverMessage = (e: unknown, fallback: string): string => {
  const d = (e as { response?: { data?: { detail?: string; error?: string } } })?.response?.data;
  return d?.detail || d?.error || fallback;
};

export type Engagement = 'TO_CONFIRM' | 'PERMANENT' | 'CONTRACT' | 'VISITING_CONSULTANT';
export type RecordStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
export type EmploymentStatus = 'UNKNOWN' | 'ACTIVE' | 'ON_NOTICE' | 'EXITED';
export type OnboardingStatus = 'NOT_APPLICABLE' | 'PENDING' | 'IN_PROGRESS' | 'COMPLETED';
export type OnboardingCategory = 'DOCUMENTS' | 'CREDENTIALS' | 'INDUCTION' | 'TRAINING' | 'EQUIPMENT';
export type TaskStatus = 'PENDING' | 'COMPLETED' | 'WAIVED';

export interface Worker {
  id: string; workerCode: string; fullName: string; hasLogin: boolean; engagementType: Engagement; engagementLabel: string;
  recordStatus: RecordStatus; employmentStatus: EmploymentStatus; employmentLabel: string;
  department: { code: string; name: string } | null; reportingManager: { id: string; name: string } | null; grade: string;
  source: string; loginActive: boolean | null; role: string | null; email: string;
  // Phase 2 Employee Master fields
  employeeCode?: string; designation?: string; qualification?: string; joiningDate?: string | null; emergencyContact?: string;
  onboardingStatus?: OnboardingStatus; onboardingLabel?: string;
  // detail only
  workPhone?: string; workEmail?: string; notes?: string; createdAt?: string; createdBy?: string | null; confirmedBy?: string | null;
  confirmedAt?: string | null; updatedBy?: string | null;
  login?: {
    id: string; email: string; role: string; roleLabel: string; active: boolean; departments: string[];
    staffProfile: { employeeCode: string; designation: string; qualification: string; registrationNo: string; joiningDate: string | null; emergencyContact: string } | null;
    credentials: { count: number; nextExpiry: string | null; nextKind: string | null };
  } | null;
  can?: {
    edit: boolean; confirm: boolean; viewIdentity: boolean; editIdentity: boolean; viewBank: boolean; editBank: boolean;
    manageOnboarding?: boolean; uploadDocuments?: boolean; viewDocuments?: boolean;
  };
}

export interface OnboardingTask {
  id: string; category: OnboardingCategory; categoryLabel: string; title: string; description: string;
  isMandatory: boolean; status: TaskStatus; statusLabel: string;
  completedBy: string | null; completedAt: string | null; notes: string; documentRef: string; sortOrder: number;
}

export interface OnboardingProgress {
  worker: Worker; onboardingStatus: OnboardingStatus; onboardingLabel: string;
  total: number; completed: number; progressPct: number; mandatoryPending: number; canComplete: boolean;
  tasks: OnboardingTask[];
}

export interface WorkerDocument {
  id: string; kind: string; name: string; contentType: string; size: number; sha256: string; note: string;
  version: number; replaces: string | null; uploadedBy: string; uploadedAt: string;
  withdrawn: boolean; withdrawnAt: string | null; withdrawReason: string;
}

export interface HrJoiningRequest {
  id: string; departmentCode: string; departmentName: string; name: string; email: string; phone: string;
  role: string; roleLabel: string; designation: string; employeeCode: string; joiningDate: string | null;
  defaultShift: string; defaultShiftLabel: string; workArea: string; qualification: string;
  emergencyContact: string; licenseNumber: string; specialty: string; note: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
  raisedBy: string; raisedAt: string; decidedBy: string | null; decidedAt: string | null; decisionNote: string;
  /** server: may this person approve or reject it (HR / Hospital Admin authority, and not the one who raised it) */
  canDecide?: boolean;
  createdUser: { id: string; email: string } | null;
  /** DEPT: a department asked; SELF: the person asked from the sign-in page (no department or role yet) */
  source?: 'DEPT' | 'SELF';
  /** a waiting self-asked request: the departments and roles HR may choose (Step 19 B1), else empty */
  selfRoles: SelfRoleChoice[];
}

export interface Identity { dateOfBirth: string | null; gender: string; address: string; pan: string; aadhaarLast4: string; personalPhone: string; personalEmail: string; updatedBy: string | null; updatedAt: string | null }
export interface Bank { accountHolder: string; bankName: string; branch: string; ifsc: string; accountNumber: string; verifiedBy: string | null; verifiedAt: string | null }
export interface HrOverview {
  total: number; byStatus: Record<string, number>; byEngagement: Record<string, number>;
  byOnboarding?: Record<string, number>; pendingJoiningRequests?: number;
  noDepartment: number; noLogin: number; loginsWithoutWorker: number; interim: string[]; myCapabilities: string[]; summaryOnly: boolean;
  /** HR sections this person may open, in menu order (server: hr/access.py sections()); the menu shows only these. */
  mySections: string[];
  /** a Department Admin's own departments: they mark attendance, decide corrections and record / verify credentials
   *  there (role-scoped on the server, not a capability). Empty for everyone else. */
  myDepartments?: string[];
}
export interface HrAuthority {
  capabilities: { key: string; label: string; restricted: boolean; holders: { name: string; via: string }[] }[];
  grants: { id: string; user: { id: string; name: string; role: string }; capability: string; label: string; reason: string; interim: boolean;
    grantedBy: string; grantedAt: string; endedBy: string | null; endedAt: string | null; endReason: string }[];
  canManage: boolean;
}
export interface StaffLogin { id: string; name: string; email: string; role: string; hasWorker: boolean }

// Phase 3: Leave Engine & Employee Self-Service
export type LeaveTypeCode = 'CASUAL' | 'SICK' | 'EARNED' | 'MATERNITY' | 'PATERNITY' | 'COMPENSATORY' | 'UNPAID';

export interface LeaveType {
  code: LeaveTypeCode;
  name: string;
  description: string;
  annualQuota: number;
  accrualMode: 'ANNUAL_UPFRONT' | 'MONTHLY_PRORATA';
  isPaid: boolean;
  requiresDocument: boolean;
  carryForwardMax: number;
}

export interface LeaveBalance {
  id: string;
  code: LeaveTypeCode;
  name: string;
  description: string;
  annualQuota: number;
  allocated: number;
  carryForward: number;
  used: number;
  pending: number;
  available: number;
  isPaid: boolean;
  requiresDocument: boolean;
  year: number;
}

export interface HospitalHoliday {
  id: string;
  date: string;
  name: string;
  description: string;
  isRestricted: boolean;
}

export interface SelfServiceLeaveRequest {
  id: string;
  kind: 'LEAVE' | 'SWAP';
  leaveTypeCode?: LeaveTypeCode;
  leaveTypeName?: string;
  start: string;
  end: string;
  daysCount: number;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
  isPolicyException: boolean;
  hrEscalated: boolean;
  escalationReason?: string;
  documentRef?: string;
  swapWith?: string;
  raisedAt: string;
  decidedBy?: string;
  decidedAt?: string;
  decisionNote?: string;
}

export interface SelfServiceSummary {
  worker: {
    id: string;
    workerCode: string;
    employeeCode: string;
    fullName: string;
    designation: string;
    qualification: string;
    joiningDate?: string;
    emergencyContact: string;
    engagementType: string;
    engagementLabel: string;
    employmentStatus: string;
    department?: { code: string; name: string };
    reportingManager?: string;
  };
  balances: LeaveBalance[];
  holidays: HospitalHoliday[];
  leaveRequests: SelfServiceLeaveRequest[];
  documents: WorkerDocument[];
}

export interface EscalatedLeaveRequest {
  id: string;
  workerName: string;
  department: { code: string; name: string };
  kind: 'LEAVE' | 'SWAP';
  leaveTypeCode?: LeaveTypeCode;
  leaveTypeName?: string;
  start: string;
  end: string;
  daysCount: number;
  reason: string;
  isPolicyException: boolean;
  hrEscalated: boolean;
  escalationReason?: string;
  documentRef?: string;
  raisedBy: string;
  raisedAt: string;
}

export interface LeaveBalancesLedger {
  year: number;
  types: { code: string; name: string; isPaid: boolean }[];
  rows: {
    workerId: string;
    workerCode: string;
    employeeCode: string;
    name: string;
    department: string;
    departmentCode: string;
    designation: string;
    balances: Record<string, { allocated: number; used: number; pending: number; available: number }>;
  }[];
}

// Phase 4: Attendance and Workforce Tracking
/** NOT_MARKED: nothing recorded for the day yet (the server shows it without saving; never read as absent). */
export type AttendanceStatusCode = 'PRESENT' | 'LATE' | 'HALF_DAY' | 'ABSENT' | 'ON_LEAVE' | 'OFF' | 'HOLIDAY' | 'MISSED_CHECKOUT' | 'NOT_MARKED';
export type AttendanceSourceCode = 'SYSTEM_SYNC' | 'SELF_SERVICE' | 'DEPARTMENT_ADMIN' | 'CORRECTION' | 'BIOMETRIC_IMPORT';
export type CorrectionReasonCode = 'PUNCH_FORGOTTEN' | 'EMERGENCY_DUTY' | 'ON_FIELD_DUTY' | 'DEVICE_ERROR' | 'OFFICIAL_PERMISSION';

export interface ShiftTiming {
  code: string;
  name: string;
  startTime: string;
  endTime: string;
  gracePeriodMinutes: number;
  halfDayMinHours: number;
  fullDayMinHours: number;
}

export interface AttendanceRecord {
  /** null when nothing is recorded for the day (status NOT_MARKED, leave, off or holiday shown without a record) */
  id: string | null;
  workerId: string;
  workerCode: string;
  workerName: string;
  department: string;
  departmentCode: string;
  designation: string;
  date: string;
  shiftCode: string;
  checkIn: string | null;
  checkOut: string | null;
  status: AttendanceStatusCode;
  lateMinutes: number;
  workedHours: number;
  overtimeHours: number;
  isOvertimeApproved: boolean;
  source: AttendanceSourceCode | '';
  notes: string;
  ipAddress: string;
  deviceInfo: string;
}

export interface AttendanceCorrectionRequest {
  id: string;
  workerId?: string;
  workerCode?: string;
  workerName?: string;
  department?: string;
  departmentCode?: string;
  date: string;
  requestedShift: string;
  requestedCheckIn: string | null;
  requestedCheckOut: string | null;
  reasonCategory: CorrectionReasonCode;
  explanation: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
  raisedBy?: string;
  raisedAt: string;
  decisionNote?: string;
  decidedBy?: string;
  hrEscalated: boolean;
  escalationReason?: string;
}

export interface DailyAttendanceSheet {
  date: string;
  department: string;
  kpis: {
    totalScheduled: number;
    present: number;
    late: number;
    halfDay: number;
    notMarked?: number;
    absent: number;
    onLeave: number;
    holiday: number;
    totalOvertimeHours: number;
    pendingCorrections: number;
  };
  rows: AttendanceRecord[];
}

export interface SelfServiceAttendanceSummary {
  worker: {
    id: string;
    workerCode: string;
    fullName: string;
    designation: string;
    department: string;
  } | null;
  today: AttendanceRecord | null;
  history: AttendanceRecord[];
  corrections: AttendanceCorrectionRequest[];
}

// Phase 5: Credential and Statutory Compliance
export type CredentialCategory = 'REGISTRATION' | 'STATUTORY_COMPLIANCE' | 'CLINICAL_CERTIFICATION' | 'SAFETY_TRAINING';
export type CredentialVerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED';
export type CredentialStatus = 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' | 'PENDING_VERIFICATION' | 'REJECTED';

export interface CredentialType {
  id: string;
  code: string;
  name: string;
  category: CredentialCategory;
  categoryLabel: string;
  description: string;
  issuingBodyDefault: string;
  validityYears: number;
  requiresDocument: boolean;
  mandatoryRoles: string[];
  isActive: boolean;
  sortOrder: number;
}

export interface StaffCredential {
  id: string;
  workerId: string | null;
  workerCode: string | null;
  workerName: string | null;
  department: string | null;
  departmentCode: string | null;
  typeCode: string | null;
  typeName: string;
  category: string;
  kind: string;
  number: string;
  issuingAuthority: string;
  issuedDate: string | null;
  expiresOn: string | null;
  verificationStatus: CredentialVerificationStatus;
  verifiedBy: string | null;
  verifiedAt: string | null;
  verificationNote: string;
  documentRef: string | null;
  isActive: boolean;
  daysToExpiry: number | null;
  status: CredentialStatus;
}

export interface WorkerCompliance {
  status: 'COMPLIANT' | 'EXPIRING_SOON' | 'NON_COMPLIANT';
  totalRequired: number;
  activeCount: number;
  missingCount: number;
  expiringCount: number;
  expiredCount: number;
  missingTypes: { code: string; name: string; category: string }[];
  expiringTypes: { code: string; name: string; number: string; expiresOn: string; daysLeft: number }[];
  expiredTypes: { code: string; name: string; number: string; expiresOn: string }[];
}

export interface ComplianceMatrixRow {
  workerId: string;
  workerCode: string;
  workerName: string;
  role: string;
  roleLabel: string;
  department: string;
  departmentCode: string;
  designation: string;
  compliance: WorkerCompliance;
  credentials: StaffCredential[];
}

export interface ComplianceMatrix {
  department: string | null;
  kpis: {
    totalStaff: number;
    compliantStaff: number;
    expiringStaff: number;
    nonCompliantStaff: number;
    complianceRate: number;
    pendingVerifications: number;
  };
  rows: ComplianceMatrixRow[];
}

export interface MyCredentialsSummary {
  worker: {
    id: string;
    workerCode: string;
    fullName: string;
    designation: string;
    department: string;
  } | null;
  compliance: WorkerCompliance;
  credentials: StaffCredential[];
  availableTypes: CredentialType[];
}

// Phase 6: Recruitment and Workforce Planning
export type RequisitionStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'FILLED' | 'CLOSED';
export type CandidateStage = 'APPLIED' | 'SHORTLISTED' | 'INTERVIEW_SCHEDULED' | 'INTERVIEW_PASSED' | 'OFFER_EXTENDED' | 'OFFER_ACCEPTED' | 'JOINED' | 'REJECTED' | 'WITHDRAWN';
export type InterviewRecommendation = 'PENDING' | 'RECOMMEND_HIRE' | 'HOLD' | 'REJECT';
export type OfferStatus = 'EXTENDED' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED';

export interface JobRequisition {
  id: string;
  code: string;
  title: string;
  department: { code: string; name: string };
  role: string;
  roleLabel: string;
  engagementType: string;
  engagementLabel: string;
  openingsCount: number;
  filledCount: number;
  targetDate: string | null;
  minExperienceYears: number;
  qualification: string;
  justification: string;
  status: RequisitionStatus;
  statusLabel: string;
  requestedBy: string;
  requestedAt: string;
  sanctionedBy: string | null;
  sanctionedAt: string | null;
  decisionNote: string;
  applicationsCount: number;
  activeCandidatesCount: number;
}

export interface JobCandidate {
  id: string;
  candidateCode: string;
  fullName: string;
  email: string;
  phone: string;
  highestQualification: string;
  totalExperienceYears: number;
  currentEmployer: string;
  currentDesignation: string;
  resumeDocumentRef: string;
  createdAt: string;
}

export interface InterviewEvaluation {
  id: string;
  roundName: string;
  scheduledAt: string | null;
  interviewer: { id: string; name: string; role: string; roleLabel: string };
  recommendation: InterviewRecommendation;
  recommendationLabel: string;
  rating: number;
  feedback: string;
  conductedAt: string | null;
}

export interface JobOffer {
  id: string;
  offeredDesignation: string;
  offeredGrade: string;
  proposedJoiningDate: string;
  status: OfferStatus;
  statusLabel: string;
  notes: string;
  extendedBy: string;
  extendedAt: string;
  acceptedAt: string | null;
}

export interface JobApplication {
  id: string;
  candidate: JobCandidate;
  requisition: { id: string; code: string; title: string; role: string; department: { code: string; name: string } };
  stage: CandidateStage;
  stageLabel: string;
  stageUpdatedAt: string;
  rating: number;
  stageNote: string;
  hiredWorker: { id: string; workerCode: string; fullName: string } | null;
  offer: JobOffer | null;
  interviews: InterviewEvaluation[];
  createdAt: string;
}

export interface RecruitmentOverview {
  kpis: {
    totalSanctioned: number;
    filledCount: number;
    activeVacancies: number;
    pendingSanction: number;
    inPipeline: number;
    interviewsCount: number;
    offersExtended: number;
    offersAccepted: number;
    joinedCount: number;
  };
  departments: {
    departmentCode: string;
    departmentName: string;
    sanctionedCount: number;
    filledCount: number;
    openVacancies: number;
    pipelineCount: number;
  }[];
}

// Phase 7: Exit, Clearance and Access Revocation
export type ExitInitiationType = 'RESIGNATION' | 'TERMINATION' | 'CONTRACT_END' | 'RETIREMENT' | 'MUTUAL_SEPARATION';
export type ExitStatus = 'INITIATED' | 'NOTICE_PERIOD' | 'CLEARANCE_PENDING' | 'CLEARANCE_COMPLETED' | 'REVOKED_AND_CLOSED' | 'WITHDRAWN';
export type ClearanceCategory = 'DEPARTMENT_HOD' | 'INVENTORY' | 'PHARMACY' | 'BILLING_CASHIER' | 'IT_SECURITY' | 'ADMIN_SECURITY' | 'FINANCE';
export type ClearanceStatus = 'PENDING' | 'CLEARED' | 'REJECTED' | 'WAIVED';
export type FnfStatus = 'NOT_APPLICABLE' | 'PENDING' | 'READY_FOR_SETTLEMENT' | 'SETTLED';

export interface DepartmentClearanceItem {
  id: string;
  exitId: string;
  category: ClearanceCategory;
  categoryLabel: string;
  title: string;
  description: string;
  status: ClearanceStatus;
  statusLabel: string;
  dueAmount: string;
  remarks: string;
  clearedBy: string | null;
  clearedAt: string | null;
  sortOrder: number;
}

export interface WorkerExitRecord {
  id: string;
  workerId: string;
  workerCode: string;
  fullName: string;
  departmentCode: string | null;
  departmentName: string;
  designation: string;
  initiationType: ExitInitiationType;
  initiationTypeLabel: string;
  initiatedBy: string | null;
  initiatedAt: string | null;
  resignationDate: string | null;
  noticePeriodDays: number;
  proposedLastWorkingDay: string | null;
  actualLastWorkingDay: string | null;
  exitReason: string;
  reasonDetail: string | null;
  exitInterviewFeedback: string | null;
  status: ExitStatus;
  statusLabel: string;
  fnfStatus: FnfStatus;
  fnfStatusLabel: string;
  approvedBy: string | null;
  approvedAt: string | null;
  revokedBy: string | null;
  revokedAt: string | null;
  withdrawalReason: string;
  clearances: DepartmentClearanceItem[];
  hasLogin: boolean;
  userIsActive: boolean;
}

export interface ExitOverview {
  kpis: {
    totalInitiated: number;
    activeNotice: number;
    clearancePending: number;
    readyForRevocation: number;
    revokedAndClosed: number;
    totalDues: string;
  };
  recentExits: WorkerExitRecord[];
}

// ---------------------------------------------------------------- Phase 8: Compensation & Payroll
export type PayrollRunStatus = 'DRAFT' | 'REVIEWED' | 'FINANCE_APPROVED' | 'POSTED_TO_GL' | 'PAID' | 'REVERSED';
export type PayslipPaymentStatus = 'PENDING' | 'DISBURSED' | 'FAILED';

export interface WorkerSalaryStructure {
  id: string;
  workerId: string;
  workerCode: string;
  workerName: string;
  department: string;
  designation: string;
  effectiveFrom: string | null;
  basicPay: string;
  hra: string;
  specialAllowance: string;
  conveyanceAllowance: string;
  medicalAllowance: string;
  consultantFeeSharePct: string;
  pfApplicable: boolean;
  esiApplicable: boolean;
  ptApplicable: boolean;
  tdsMonthlyAmount: string;
  grossSalary: string;
  ctcAnnual: string;
  isActive: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface WorkerSalaryListItem {
  workerId: string;
  workerCode: string;
  workerName: string;
  department: string;
  designation: string;
  hasStructure: boolean;
  structure: WorkerSalaryStructure | null;
}

export interface PayrollPeriod {
  id: string;
  month: number;
  year: number;
  startDate: string;
  endDate: string;
  workingDaysCount: number;
  isClosed: boolean;
  label: string;
}

export interface WorkerPayslip {
  id: string;
  runId: string;
  runCode: string;
  period: string;
  workerId: string;
  workerCode: string;
  workerName: string;
  department: string;
  designation: string;
  payslipNumber: string;
  workingDays: number;
  attendedDays: string;
  paidLeaveDays: string;
  lopDays: string;
  grossEarnings: string;
  totalDeductions: string;
  netSalary: string;
  earningsBreakdown: {
    basicPay?: string;
    hra?: string;
    specialAllowance?: string;
    conveyanceAllowance?: string;
    medicalAllowance?: string;
    lopDeduction?: string;
    consultantFeeShare?: string;
  };
  deductionsBreakdown: {
    epf?: string;
    esi?: string;
    professionalTax?: string;
    tds?: string;
    clearanceDuesRecovery?: string;
  };
  employerContributions: {
    epfEmployer?: string;
    esiEmployer?: string;
  };
  paymentStatus: PayslipPaymentStatus;
  paymentReference: string;
  paidAt: string | null;
  createdAt: string | null;
}

export interface PayrollRun {
  id: string;
  runCode: string;
  period: PayrollPeriod;
  status: PayrollRunStatus;
  totalGross: string;
  totalDeductions: string;
  totalNetPayable: string;
  totalEmployerCost: string;
  payslipsCount: number;
  preparedBy: string | null;
  preparedById: string | null;
  reviewedBy: string | null;
  reviewedById: string | null;
  reviewedAt: string | null;
  reviewNotes: string;
  approvedBy: string | null;
  approvedById: string | null;
  approvedAt: string | null;
  approvalNotes: string;
  postedJournalId: string | null;
  postedJournalRef: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  payslips?: WorkerPayslip[];
}

export interface PayrollOverview {
  kpis: {
    activeStructures: number;
    draftRuns: number;
    reviewedRuns: number;
    postedRuns: number;
    totalDisbursedYtd: string;
    latestPeriod: string | null;
  };
  recentRuns: PayrollRun[];
}

// Phase 9: Performance Appraisal, Hospital Training & CME, Workforce Analytics
export type AppraisalCycleType = 'ANNUAL' | 'BI_ANNUAL' | 'PROBATION' | 'QUARTERLY';
export type AppraisalCycleStatus = 'DRAFT' | 'ACTIVE' | 'MANAGER_REVIEW' | 'NORMALIZATION' | 'CLOSED';
export type AppraisalStatus = 'PENDING_SELF' | 'SUBMITTED_SELF' | 'REVIEWED' | 'FINALIZED';
export type TrainingCategory = 'CLINICAL_CME' | 'NABH_COMPLIANCE' | 'SAFETY_INFECTION' | 'EMERGENCY_CODES' | 'SOFT_SKILLS' | 'EQUIPMENT';
export type TrainingSessionStatus = 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type EnrollmentStatus = 'ENROLLED' | 'ATTENDED' | 'PASSED' | 'FAILED' | 'ABSENT' | 'CANCELLED';

export interface AppraisalCompetency {
  name: string;
  weight?: number;
  description?: string;
  selfRating?: number;
  mgrRating?: number;
  comments?: string;
}

export interface AppraisalGoal {
  goal: string;
  weight?: number;
  status?: string;
  evaluation?: string;
}

export interface AppraisalCycle {
  id: string;
  code: string;
  title: string;
  cycleType: AppraisalCycleType;
  startDate: string;
  endDate: string;
  selfAppraisalDeadline: string;
  managerReviewDeadline: string;
  status: AppraisalCycleStatus;
  description: string;
  totalAppraisals: number;
  finalizedAppraisals: number;
  createdAt: string;
}

export interface WorkerAppraisal {
  id: string;
  cycleId: string;
  cycleCode: string;
  cycleTitle: string;
  cycleStatus: AppraisalCycleStatus;
  workerId: string;
  workerName: string;
  workerCode: string;
  department: string | null;
  managerId: string | null;
  managerName: string | null;
  status: AppraisalStatus;
  selfRating: number | null;
  managerRating: number | null;
  finalRating: number | null;
  selfComments: string;
  managerComments: string;
  committeeComments: string;
  competencies: AppraisalCompetency[];
  goalsReview: AppraisalGoal[];
  developmentPlan: string;
  submittedSelfAt: string | null;
  reviewedByManagerAt: string | null;
  finalizedAt: string | null;
  finalizedBy: string | null;
}

export interface TrainingProgram {
  id: string;
  code: string;
  title: string;
  category: TrainingCategory;
  description: string;
  targetRoles: string[];
  isMandatory: boolean;
  validityMonths: number;
  creditHours: number;
  passingScore: number;
  linkedCredentialTypeId: string | null;
  linkedCredentialTypeName: string | null;
  isActive: boolean;
  totalSessions: number;
  createdAt: string;
}

export interface TrainingSession {
  id: string;
  programId: string;
  programCode: string;
  programTitle: string;
  programCategory: TrainingCategory;
  sessionCode: string;
  trainerName: string;
  startDatetime: string;
  endDatetime: string;
  venue: string;
  maxSeats: number;
  status: TrainingSessionStatus;
  notes: string;
  enrolledCount: number;
  availableSeats: number;
  createdAt: string;
}

export interface TrainingEnrollment {
  id: string;
  sessionId: string;
  sessionCode: string;
  programId: string;
  programTitle: string;
  programCategory: TrainingCategory;
  startDatetime: string;
  endDatetime: string;
  venue: string;
  workerId: string;
  workerName: string;
  workerCode: string;
  department: string | null;
  status: EnrollmentStatus;
  preScore: number | null;
  postScore: number | null;
  certificateNumber: string;
  certificateIssuedAt: string | null;
  remarks: string;
  creditHours: number;
  createdAt: string;
}

export interface WorkforceAnalytics {
  headcount: {
    totalActive: number;
    totalWorkers: number;
    byEngagement: Record<string, number>;
    departments: { name: string; code: string; headcount: number }[];
  };
  retention: {
    retentionRate: number;
    attritionRate: number;
    annualExits: number;
    exitReasons: { reason: string; count: number }[];
  };
  attendance: {
    absenteeismRate: number;
    totalLopDays: number;
    evaluatedRecords: number;
  };
  trainingCompliance: {
    cmeCreditsDelivered: number;
    certifiedEnrollments: number;
    totalEnrollments: number;
    verifiedCredentials: number;
    expiredCredentials: number;
    pendingVerifications: number;
  };
  performance: {
    averageRating: number | null;
    totalEvaluations: number;
    finalizedCount: number;
    completionRate: number;
    ratingDistribution: {
      outstanding: number;
      exceeds: number;
      meets: number;
      developing: number;
      needs_improvement: number;
    };
  };
}

/** The joining-request list comes from organization/roster.py joining_row() in snake_case (department_name, role_label,
 *  raised_by …) and names the department code `department`; turn it into the HrJoiningRequest shape the screens use. */
const joiningFromServer = (row: Record<string, unknown>): HrJoiningRequest => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase())] = v;
  if (out.departmentCode === undefined) out.departmentCode = row.department;
  out.selfRoles = selfRolesFromServer(row.self_roles);
  return out as unknown as HrJoiningRequest;
};

/** Batch A Task 7: a finance or payroll login still waiting for its temporary password (issued by the HR Admin). */
export interface FinanceLogin { id: string; name: string; email: string; role: string; roleLabel: string }

export const hrService = {
  overview: async () => (await api.get<HrOverview>('/hr/overview/')).data,
  financeLogins: async () => (await api.get<{ logins: FinanceLogin[] }>('/hr/finance-logins/')).data.logins,
  issueFinancePassword: async (id: string) =>
    (await api.post<{ temporaryPassword: string }>(`/hr/finance-logins/${id}/issue-password/`)).data.temporaryPassword,
  workers: async (params: Record<string, string>) => (await api.get<Worker[]>('/hr/workers/', { params })).data,
  worker: async (id: string) => (await api.get<Worker>(`/hr/workers/${id}/`)).data,
  create: async (body: Record<string, unknown>) => (await api.post<Worker>('/hr/workers/', body)).data,
  update: async (id: string, body: Record<string, unknown>) => (await api.put<Worker>(`/hr/workers/${id}/`, body)).data,
  act: async (id: string, action: 'confirm' | 'link-login', body: Record<string, unknown> = {}) => (await api.post<Worker>(`/hr/workers/${id}/${action}/`, body)).data,
  identity: async (id: string) => (await api.get<Identity>(`/hr/workers/${id}/identity/`)).data,
  setIdentity: async (id: string, body: Record<string, unknown>) => (await api.put<Identity>(`/hr/workers/${id}/identity/`, body)).data,
  bank: async (id: string) => (await api.get<Bank>(`/hr/workers/${id}/bank/`)).data,
  setBank: async (id: string, body: Record<string, unknown>) => (await api.put<Bank>(`/hr/workers/${id}/bank/`, body)).data,
  authority: async () => (await api.get<HrAuthority>('/hr/authority/')).data,
  authorityAct: async (body: Record<string, unknown>) => (await api.post<HrAuthority>('/hr/authority/', body)).data,
  logins: async (q: string) => (await api.get<StaffLogin[]>('/hr/logins/', { params: { q } })).data,
  missing: async () => (await api.get<{ id: string; email: string; name: string; role: string; active: boolean }[]>('/hr/missing/')).data,
  // Phase 2
  documents: async (workerId: string) => (await api.get<WorkerDocument[]>(`/hr/workers/${workerId}/documents/`)).data,
  uploadDocument: async (workerId: string, form: FormData) => (await api.post<WorkerDocument>(`/hr/workers/${workerId}/documents/`, form, { headers: { 'Content-Type': 'multipart/form-data' } })).data,
  withdrawDocument: async (fileId: string, reason: string) => (await api.post<WorkerDocument>(`/hr/documents/${fileId}/withdraw/`, { reason })).data,
  onboarding: async (workerId: string) => (await api.get<OnboardingProgress>(`/hr/workers/${workerId}/onboarding/`)).data,
  initiateOnboarding: async (workerId: string) => (await api.post<OnboardingProgress>(`/hr/workers/${workerId}/onboarding/`)).data,
  updateTask: async (taskId: string, body: { status?: TaskStatus; notes?: string; documentRef?: string }) => (await api.put(`/hr/onboarding/tasks/${taskId}/`, body)).data,
  completeOnboarding: async (workerId: string) => (await api.post<Worker & { temporaryPassword?: string }>(`/hr/workers/${workerId}/onboarding/complete/`)).data,
  pipeline: async (params?: Record<string, string>) => (await api.get<Worker[]>('/hr/onboarding/', { params })).data,
  joiningRequests: async (status?: string) => (await api.get<Record<string, unknown>[]>('/hr/joining-requests/', { params: { status } })).data.map(joiningFromServer),
  /** A self-asked request is approved with the department, role (and a doctor's licence) HR chooses (Step 19 B1). */
  decideJoining: async (id: string, approve: boolean, note: string = '', initiateOnboarding: boolean = true, choice?: SelfJoinPick) =>
    (await api.post<{ id: string; status: string; temporaryPassword?: string }>('/hr/joining-requests/', {
      id, approve, note, initiateOnboarding,
      ...(choice ? { departmentCode: choice.departmentCode, role: choice.role, licenseNumber: choice.licenseNumber.trim() } : {}),
    })).data,
  syncProfiles: async () => (await api.post<{ synced: number }>('/hr/sync-profiles/')).data,
  // Phase 3: Self-Service & Leave
  mySummary: async () => (await api.get<SelfServiceSummary>('/hr/me/')).data,
  applyLeave: async (data: { leaveTypeCode: string; start: string; end: string; reason: string; swapWithId?: string; isException?: boolean; document?: File }) => {
    const form = new FormData();
    form.append('leaveTypeCode', data.leaveTypeCode);
    form.append('start', data.start);
    form.append('end', data.end);
    form.append('reason', data.reason);
    if (data.swapWithId) form.append('swapWithId', data.swapWithId);
    if (data.isException) form.append('isException', 'true');
    if (data.document) form.append('document', data.document);
    return (await api.post<{ id: string; status: string; daysCount: number; isPolicyException: boolean; hrEscalated: boolean; message: string }>('/hr/me/leave-requests/', form, { headers: { 'Content-Type': 'multipart/form-data' } })).data;
  },
  withdrawLeave: async (requestId: string) => (await api.post<{ id: string; status: string; message: string }>(`/hr/me/leave-requests/${requestId}/withdraw/`)).data,
  uploadMyDocument: async (file: File, kind: string = 'OTHER', note: string = '') => {
    const form = new FormData();
    form.append('file', file);
    form.append('kind', kind);
    form.append('note', note);
    return (await api.post<WorkerDocument>('/hr/me/documents/', form, { headers: { 'Content-Type': 'multipart/form-data' } })).data;
  },
  leaveTypes: async () => (await api.get<LeaveType[]>('/hr/leave/types/')).data,
  holidays: async (year?: number) => (await api.get<HospitalHoliday[]>('/hr/leave/holidays/', { params: year ? { year } : {} })).data,
  createHoliday: async (body: { date: string; name: string; description?: string; isRestricted?: boolean }) => (await api.post<HospitalHoliday>('/hr/leave/holidays/', body)).data,
  escalatedLeaves: async () => (await api.get<EscalatedLeaveRequest[]>('/hr/leave/escalations/')).data,
  decideEscalatedLeave: async (id: string, approve: boolean, note: string = '') => (await api.post<{ id: string; status: string; decisionNote: string }>(`/hr/leave/escalations/${id}/decide/`, { approve, note })).data,
  leaveBalancesLedger: async (params?: { department?: string; year?: number }) => (await api.get<LeaveBalancesLedger>('/hr/leave/balances/', { params })).data,
  // Phase 4: Attendance & Workforce Tracking
  myAttendance: async (month?: number, year?: number) => (await api.get<SelfServiceAttendanceSummary>('/hr/me/attendance/', { params: { month, year } })).data,
  checkIn: async () => (await api.post<AttendanceRecord>('/hr/me/attendance/check-in/')).data,
  checkOut: async () => (await api.post<AttendanceRecord>('/hr/me/attendance/check-out/')).data,
  requestCorrection: async (body: {
    date: string;
    requestedShift?: string;
    requestedCheckIn?: string;
    requestedCheckOut?: string;
    reasonCategory: string;
    explanation: string;
  }) => (await api.post<{ id: string; status: string; date: string; hrEscalated: boolean; message: string }>('/hr/me/attendance/corrections/', body)).data,
  dailyAttendanceSheet: async (params?: { date?: string; department?: string }) => (await api.get<DailyAttendanceSheet>('/hr/attendance/sheet/', { params })).data,
  markDepartmentAttendance: async (body: { department: string; date: string; records: { workerId: string; status: string; shiftCode?: string; notes?: string }[] }) =>
    (await api.post<{ updated: number; date: string; department: string }>('/hr/attendance/sheet/', body)).data,
  attendanceCorrections: async (params?: { department?: string }) => (await api.get<AttendanceCorrectionRequest[]>('/hr/attendance/corrections/', { params })).data,
  decideAttendanceCorrection: async (id: string, approve: boolean, note: string = '') =>
    (await api.post<{ id: string; status: string; decisionNote: string }>(`/hr/attendance/corrections/${id}/decide/`, { approve, note })).data,
  shiftTimings: async () => (await api.get<ShiftTiming[]>('/hr/attendance/shifts/')).data,
  // Phase 5: Credential and Statutory Compliance
  credentialTypes: async () => (await api.get<CredentialType[]>('/hr/credentials/types/')).data,
  complianceMatrix: async (params?: { department?: string }) => (await api.get<ComplianceMatrix>('/hr/credentials/compliance/', { params })).data,
  pendingCredentialVerifications: async (params?: { department?: string }) => (await api.get<StaffCredential[]>('/hr/credentials/verifications/', { params })).data,
  decideCredentialVerification: async (id: string, approve: boolean, note: string = '') =>
    (await api.post<{ id: string; verificationStatus: string; verifiedAt: string; note: string }>(`/hr/credentials/verifications/${id}/decide/`, { approve, note })).data,
  recordStaffCredential: async (body: FormData | Record<string, unknown>) =>
    (await api.post<StaffCredential>('/hr/credentials/', body, body instanceof FormData ? { headers: { 'Content-Type': 'multipart/form-data' } } : undefined)).data,
  myCredentials: async () => (await api.get<MyCredentialsSummary>('/hr/me/credentials/')).data,
  submitMyCredential: async (form: FormData) =>
    (await api.post<{ id: string; typeName: string; verificationStatus: string; message: string }>('/hr/me/credentials/', form, { headers: { 'Content-Type': 'multipart/form-data' } })).data,
  // Phase 6: Recruitment & Workforce Planning
  jobRequisitions: async (params?: { department?: string; status?: string; query?: string }) =>
    (await api.get<JobRequisition[]>('/hr/recruitment/requisitions/', { params })).data,
  createJobRequisition: async (body: Record<string, unknown>) =>
    (await api.post<JobRequisition>('/hr/recruitment/requisitions/', body)).data,
  sanctionJobRequisition: async (id: string, approved: boolean, decisionNote: string = '') =>
    (await api.post<JobRequisition>(`/hr/recruitment/requisitions/${id}/sanction/`, { approved, decisionNote })).data,
  candidates: async (params?: { requisitionId?: string; stage?: string; query?: string; department?: string }) =>
    (await api.get<JobApplication[]>('/hr/recruitment/candidates/', { params })).data,
  createCandidateApplication: async (body: FormData | Record<string, unknown>) =>
    (await api.post<JobApplication>('/hr/recruitment/candidates/', body, body instanceof FormData ? { headers: { 'Content-Type': 'multipart/form-data' } } : undefined)).data,
  updateApplicationStage: async (id: string, stage: string, note: string = '', rating: number = 0) =>
    (await api.post<JobApplication>(`/hr/recruitment/applications/${id}/stage/`, { stage, note, rating })).data,
  recordInterview: async (id: string, body: { roundName: string; recommendation: string; rating?: number; feedback?: string; scheduledAt?: string }) =>
    (await api.post<JobApplication>(`/hr/recruitment/applications/${id}/interviews/`, body)).data,
  extendOffer: async (id: string, body: { offeredDesignation: string; offeredGrade?: string; proposedJoiningDate: string; notes?: string }) =>
    (await api.post<JobApplication>(`/hr/recruitment/applications/${id}/offer/`, body)).data,
  decideOffer: async (offerId: string, accepted: boolean, decisionNote: string = '') =>
    (await api.post<JobApplication>(`/hr/recruitment/offers/${offerId}/decide/`, { accepted, decisionNote })).data,
  onboardCandidate: async (applicationId: string) =>
    (await api.post<{ workerId: string; workerCode: string; fullName: string; department: string; application: JobApplication }>(`/hr/recruitment/applications/${applicationId}/onboard/`)).data,
  recruitmentOverview: async () =>
    (await api.get<RecruitmentOverview>('/hr/recruitment/overview/')).data,
  // Phase 7: Exit, Clearance and Access Revocation
  exits: async (params?: { department?: string; status?: string }) =>
    (await api.get<WorkerExitRecord[]>('/hr/exits/', { params })).data,
  exitDetail: async (id: string) =>
    (await api.get<WorkerExitRecord>(`/hr/exits/${id}/`)).data,
  initiateExit: async (body: { workerId: string; initiationType?: string; resignationDate?: string; noticePeriodDays?: number; proposedLastWorkingDay?: string; exitReason?: string; reasonDetail?: string }) =>
    (await api.post<WorkerExitRecord>('/hr/exits/', body)).data,
  signClearance: async (clearanceId: string, body: { status: string; dueAmount?: string | number; remarks?: string }) =>
    (await api.post<DepartmentClearanceItem>(`/hr/exits/clearances/${clearanceId}/`, body)).data,
  recordExitInterview: async (exitId: string, body: { feedback: string; exitReason?: string }) =>
    (await api.post<WorkerExitRecord>(`/hr/exits/${exitId}/interview/`, body)).data,
  revokeAndCloseExit: async (exitId: string, body?: { actualLastWorkingDay?: string }) =>
    (await api.post<WorkerExitRecord>(`/hr/exits/${exitId}/revoke/`, body || {})).data,
  withdrawExit: async (exitId: string, body?: { reason?: string }) =>
    (await api.post<WorkerExitRecord>(`/hr/exits/${exitId}/withdraw/`, body || {})).data,
  exitOverview: async () =>
    (await api.get<ExitOverview>('/hr/exits/overview/')).data,
  // Phase 8: Compensation & Payroll
  salaryStructures: async (params?: { search?: string; department?: string }) =>
    (await api.get<WorkerSalaryListItem[]>('/hr/compensation/structures/', { params })).data,
  workerSalaryStructure: async (workerId: string) =>
    (await api.get<WorkerSalaryStructure | null>(`/hr/compensation/structures/${workerId}/`)).data,
  saveSalaryStructure: async (workerId: string, body: Record<string, unknown>) =>
    (await api.post<WorkerSalaryStructure>(`/hr/compensation/structures/${workerId}/`, body)).data,
  payrollPeriods: async () =>
    (await api.get<PayrollPeriod[]>('/hr/payroll/periods/')).data,
  payrollRuns: async () =>
    (await api.get<PayrollRun[]>('/hr/payroll/runs/')).data,
  payrollRunDetail: async (id: string) =>
    (await api.get<PayrollRun>(`/hr/payroll/runs/${id}/`)).data,
  generatePayrollRun: async (body: { year: number; month: number; workingDays?: number }) =>
    (await api.post<PayrollRun>('/hr/payroll/runs/', body)).data,
  reviewPayrollRun: async (id: string, body: { notes?: string } = {}) =>
    (await api.post<PayrollRun>(`/hr/payroll/runs/${id}/review/`, body)).data,
  approveAndPostPayroll: async (id: string, body: { notes?: string } = {}) =>
    (await api.post<PayrollRun>(`/hr/payroll/runs/${id}/approve-and-post/`, body)).data,
  payrollOverview: async () =>
    (await api.get<PayrollOverview>('/hr/payroll/overview/')).data,
  myPayslips: async () =>
    (await api.get<WorkerPayslip[]>('/hr/me/payslips/')).data,
  payslipDetail: async (id: string) =>
    (await api.get<WorkerPayslip>(`/hr/payroll/payslips/${id}/`)).data,
  // Phase 9: Performance Appraisal, Training & CME, Workforce Analytics
  appraisalCycles: async () =>
    (await api.get<AppraisalCycle[]>('/hr/appraisals/cycles/')).data,
  createAppraisalCycle: async (body: Record<string, unknown>) =>
    (await api.post<AppraisalCycle>('/hr/appraisals/cycles/', body)).data,
  updateAppraisalCycleStatus: async (cycleId: string, status: string) =>
    (await api.post<AppraisalCycle>(`/hr/appraisals/cycles/${cycleId}/status/`, { status })).data,
  initializeCycleAppraisals: async (cycleId: string, departmentId?: string) =>
    (await api.post<{ createdCount: number; totalCycleAppraisals: number }>(`/hr/appraisals/cycles/${cycleId}/initialize/`, { departmentId })).data,
  workerAppraisals: async (params?: { cycleId?: string; workerId?: string; departmentId?: string; status?: string }) =>
    (await api.get<WorkerAppraisal[]>('/hr/appraisals/', { params })).data,
  workerAppraisalDetail: async (id: string) =>
    (await api.get<WorkerAppraisal>(`/hr/appraisals/${id}/`)).data,
  submitSelfAppraisal: async (id: string, body: Record<string, unknown>) =>
    (await api.post<WorkerAppraisal>(`/hr/appraisals/${id}/submit-self/`, body)).data,
  submitManagerReview: async (id: string, body: Record<string, unknown>) =>
    (await api.post<WorkerAppraisal>(`/hr/appraisals/${id}/submit-review/`, body)).data,
  finalizeAppraisal: async (id: string, body: Record<string, unknown>) =>
    (await api.post<WorkerAppraisal>(`/hr/appraisals/${id}/finalize/`, body)).data,
  myAppraisals: async () =>
    (await api.get<WorkerAppraisal[]>('/hr/me/appraisals/')).data,

  trainingPrograms: async (params?: { category?: string; isMandatory?: boolean }) =>
    (await api.get<TrainingProgram[]>('/hr/trainings/programs/', { params })).data,
  createTrainingProgram: async (body: Record<string, unknown>) =>
    (await api.post<TrainingProgram>('/hr/trainings/programs/', body)).data,
  trainingSessions: async (params?: { programId?: string; status?: string }) =>
    (await api.get<TrainingSession[]>('/hr/trainings/sessions/', { params })).data,
  scheduleTrainingSession: async (body: Record<string, unknown>) =>
    (await api.post<TrainingSession>('/hr/trainings/sessions/', body)).data,
  trainingEnrollments: async (params?: { sessionId?: string; workerId?: string; status?: string }) =>
    (await api.get<TrainingEnrollment[]>('/hr/trainings/enrollments/', { params })).data,
  enrollWorker: async (sessionId: string, workerId?: string) =>
    (await api.post<TrainingEnrollment>('/hr/trainings/enrollments/', { sessionId, workerId })).data,
  certifyTrainingEnrollment: async (enrollmentId: string, body: Record<string, unknown>) =>
    (await api.post<TrainingEnrollment>(`/hr/trainings/enrollments/${enrollmentId}/certify/`, body)).data,
  myTrainings: async () =>
    (await api.get<{ enrollments: TrainingEnrollment[]; totalCmeCredits: number; completedCount: number }>('/hr/me/trainings/')).data,

  workforceAnalytics: async (departmentId?: string) =>
    (await api.get<WorkforceAnalytics>('/hr/analytics/', { params: { departmentId } })).data,
};

export const ENGAGEMENTS: [Engagement, string][] = [['TO_CONFIRM', 'To confirm'], ['PERMANENT', 'Permanent'], ['CONTRACT', 'Contract'], ['VISITING_CONSULTANT', 'Visiting consultant']];
export const EMPLOYMENT: [EmploymentStatus, string][] = [['UNKNOWN', 'Unknown'], ['ACTIVE', 'Working'], ['ON_NOTICE', 'On notice'], ['EXITED', 'Exited']];
export const ONBOARDING_STATUSES: [OnboardingStatus, string][] = [
  ['PENDING', 'Pending initiation'], ['IN_PROGRESS', 'In progress'], ['COMPLETED', 'Completed'], ['NOT_APPLICABLE', 'Not applicable']
];
export const DOCUMENT_KINDS: [string, string][] = [
  ['DOCUMENT', 'General Document'],
  ['IDENTITY_PROOF', 'Identity / Address Proof (Aadhaar/PAN/Passport)'],
  ['OFFER_LETTER', 'Offer / Appointment Letter'],
  ['EDUCATION_CERTIFICATE', 'Education / Degree Certificate'],
  ['EXPERIENCE_LETTER', 'Experience / Relieving Letter'],
  ['MEDICAL_FITNESS', 'Medical Fitness Certificate'],
  ['TRAINING_CERTIFICATE', 'Training Certificate'],
  ['OTHER', 'Other Attachment'],
];

export const ATTENDANCE_STATUS_META: Record<AttendanceStatusCode, { label: string; color: string; bg: string; border: string }> = {
  PRESENT: { label: 'Present', color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  LATE: { label: 'Late Arrival', color: '#d97706', bg: '#fffbeb', border: '#fde68a' },
  HALF_DAY: { label: 'Half Day', color: '#ca8a04', bg: '#fefce8', border: '#fef08a' },
  ABSENT: { label: 'Absent', color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  ON_LEAVE: { label: 'On Leave', color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe' },
  OFF: { label: 'Scheduled Off', color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' },
  HOLIDAY: { label: 'Hospital Holiday', color: '#7c3aed', bg: '#faf5ff', border: '#e9d5ff' },
  MISSED_CHECKOUT: { label: 'Missed Check-Out', color: '#d97706', bg: '#fffbeb', border: '#fde68a' },
  NOT_MARKED: { label: 'Not marked', color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' },
};

export const CORRECTION_REASONS: [CorrectionReasonCode, string][] = [
  ['PUNCH_FORGOTTEN', 'Forgot to Punch Check-In / Check-Out'],
  ['EMERGENCY_DUTY', 'Emergency OT / Unscheduled Hospital Duty'],
  ['ON_FIELD_DUTY', 'Official Hospital / Field Work'],
  ['DEVICE_ERROR', 'Network / Device / Portal Technical Issue'],
  ['OFFICIAL_PERMISSION', 'Authorized Late In / Early Departure'],
];

export const CREDENTIAL_CATEGORY_LABELS: Record<CredentialCategory, string> = {
  REGISTRATION: 'Professional Council Registration',
  STATUTORY_COMPLIANCE: 'Statutory & Regulatory Licence',
  CLINICAL_CERTIFICATION: 'Clinical Life Support Certification',
  SAFETY_TRAINING: 'Hospital Safety & Bio-Medical Training',
};

export const CREDENTIAL_STATUS_META: Record<CredentialStatus, { label: string; tone: 'green' | 'amber' | 'red' | 'blue' | 'gray'; color: string; bg: string; border: string }> = {
  VALID: { label: 'Verified & Active', tone: 'green', color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  EXPIRING_SOON: { label: 'Expiring Soon (30d)', tone: 'amber', color: '#d97706', bg: '#fffbeb', border: '#fde68a' },
  EXPIRED: { label: 'Expired', tone: 'red', color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  PENDING_VERIFICATION: { label: 'Pending Verification', tone: 'blue', color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe' },
  REJECTED: { label: 'Verification Rejected', tone: 'gray', color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' },
};

export const REQUISITION_STATUS_META: Record<RequisitionStatus, { label: string; tone: 'green' | 'amber' | 'red' | 'blue' | 'gray'; color: string; bg: string; border: string }> = {
  DRAFT: { label: 'Draft Requisition', tone: 'gray', color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' },
  PENDING_APPROVAL: { label: 'Pending Headcount Sanction', tone: 'amber', color: '#d97706', bg: '#fffbeb', border: '#fde68a' },
  APPROVED: { label: 'Sanctioned & Active', tone: 'green', color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  REJECTED: { label: 'Sanction Rejected', tone: 'red', color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  FILLED: { label: 'Positions Filled', tone: 'blue', color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe' },
  CLOSED: { label: 'Requisition Closed', tone: 'gray', color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' },
};

export const CANDIDATE_STAGE_META: Record<CandidateStage, { label: string; tone: 'green' | 'amber' | 'red' | 'blue' | 'gray'; color: string; bg: string; border: string }> = {
  APPLIED: { label: 'Application Received', tone: 'blue', color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe' },
  SHORTLISTED: { label: 'Shortlisted', tone: 'blue', color: '#0284c7', bg: '#f0f9ff', border: '#bae6fd' },
  INTERVIEW_SCHEDULED: { label: 'Interview Scheduled', tone: 'amber', color: '#d97706', bg: '#fffbeb', border: '#fde68a' },
  INTERVIEW_PASSED: { label: 'Interview Recommended', tone: 'green', color: '#059669', bg: '#ecfdf5', border: '#a7f3d0' },
  OFFER_EXTENDED: { label: 'Offer Extended', tone: 'amber', color: '#7c3aed', bg: '#faf5ff', border: '#e9d5ff' },
  OFFER_ACCEPTED: { label: 'Offer Accepted', tone: 'green', color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  JOINED: { label: 'Joined & In Onboarding', tone: 'green', color: '#15803d', bg: '#dcfce7', border: '#86efac' },
  REJECTED: { label: 'Rejected', tone: 'red', color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  WITHDRAWN: { label: 'Withdrawn', tone: 'gray', color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' },
};

export const EXIT_STATUS_META: Record<ExitStatus, { label: string; tone: 'green' | 'amber' | 'red' | 'blue' | 'gray'; color: string; bg: string; border: string }> = {
  INITIATED: { label: 'Initiated', tone: 'blue', color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe' },
  NOTICE_PERIOD: { label: 'Notice Period Active', tone: 'amber', color: '#d97706', bg: '#fffbeb', border: '#fde68a' },
  CLEARANCE_PENDING: { label: 'Clearances In Progress', tone: 'amber', color: '#b45309', bg: '#fef3c7', border: '#fcd34d' },
  CLEARANCE_COMPLETED: { label: 'All Clearances Obtained', tone: 'green', color: '#059669', bg: '#ecfdf5', border: '#a7f3d0' },
  REVOKED_AND_CLOSED: { label: 'Access Revoked & Closed', tone: 'gray', color: '#475569', bg: '#f1f5f9', border: '#cbd5e1' },
  WITHDRAWN: { label: 'Resignation Withdrawn', tone: 'gray', color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' },
};

export const CLEARANCE_STATUS_META: Record<ClearanceStatus, { label: string; tone: 'green' | 'amber' | 'red' | 'blue' | 'gray'; color: string; bg: string; border: string }> = {
  PENDING: { label: 'Pending Sign-off', tone: 'amber', color: '#d97706', bg: '#fffbeb', border: '#fde68a' },
  CLEARED: { label: 'Cleared', tone: 'green', color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  REJECTED: { label: 'Flagged / Dues Pending', tone: 'red', color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  WAIVED: { label: 'Waived by Authority', tone: 'blue', color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe' },
};

export const CLEARANCE_CATEGORY_LABELS: Record<ClearanceCategory, string> = {
  DEPARTMENT_HOD: 'Department HOD / Clinical Handover',
  INVENTORY: 'Central Inventory & Asset Custody',
  PHARMACY: 'Pharmacy & Drug Register Handover',
  BILLING_CASHIER: 'Billing Counter & Cashier Settlement',
  IT_SECURITY: 'IT Security & System Access',
  ADMIN_SECURITY: 'Facilities, ID Badge & Locker',
  FINANCE: 'Finance & Advance Settlement',
};

export const EXIT_INITIATION_LABELS: Record<ExitInitiationType, string> = {
  RESIGNATION: 'Employee Resignation',
  TERMINATION: 'Administrative Termination',
  CONTRACT_END: 'Contract Completion',
  RETIREMENT: 'Superannuation / Retirement',
  MUTUAL_SEPARATION: 'Mutual Separation',
};

export const PAYROLL_RUN_STATUS_META: Record<PayrollRunStatus, { label: string; tone: 'green' | 'amber' | 'red' | 'blue' | 'gray'; color: string; bg: string; border: string }> = {
  DRAFT: { label: 'Draft Calculation', tone: 'blue', color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe' },
  REVIEWED: { label: 'Audited & Reviewed', tone: 'amber', color: '#d97706', bg: '#fffbeb', border: '#fde68a' },
  FINANCE_APPROVED: { label: 'Finance Authorized', tone: 'green', color: '#059669', bg: '#ecfdf5', border: '#a7f3d0' },
  POSTED_TO_GL: { label: 'Posted to General Ledger', tone: 'green', color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  PAID: { label: 'Disbursed / Paid', tone: 'green', color: '#15803d', bg: '#dcfce7', border: '#86efac' },
  REVERSED: { label: 'Reversed', tone: 'gray', color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' },
};

export const APPRAISAL_STATUS_META: Record<AppraisalStatus, { label: string; tone: 'green' | 'amber' | 'blue' | 'gray'; color: string; bg: string; border: string }> = {
  PENDING_SELF: { label: 'Pending Self-Appraisal', tone: 'amber', color: '#d97706', bg: '#fffbeb', border: '#fde68a' },
  SUBMITTED_SELF: { label: 'Submitted by Staff', tone: 'blue', color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe' },
  REVIEWED: { label: 'Reviewed by Manager', tone: 'amber', color: '#7c3aed', bg: '#faf5ff', border: '#e9d5ff' },
  FINALIZED: { label: 'Finalized & Signed Off', tone: 'green', color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
};

export const TRAINING_CATEGORY_LABELS: Record<TrainingCategory, string> = {
  CLINICAL_CME: 'Clinical & CME Credits',
  NABH_COMPLIANCE: 'NABH & Statutory Accreditation',
  SAFETY_INFECTION: 'Infection Control & Bio-Medical Waste',
  EMERGENCY_CODES: 'Emergency Codes & Life Support (BLS/ACLS)',
  SOFT_SKILLS: 'Patient Communication & Soft Skills',
  EQUIPMENT: 'Biomedical Equipment & Technical Operation',
};

export const TRAINING_SESSION_STATUS_META: Record<TrainingSessionStatus, { label: string; tone: 'green' | 'amber' | 'blue' | 'gray'; color: string; bg: string; border: string }> = {
  SCHEDULED: { label: 'Scheduled', tone: 'blue', color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe' },
  IN_PROGRESS: { label: 'In Progress', tone: 'amber', color: '#d97706', bg: '#fffbeb', border: '#fde68a' },
  COMPLETED: { label: 'Completed', tone: 'green', color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  CANCELLED: { label: 'Cancelled', tone: 'gray', color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' },
};

export const ENROLLMENT_STATUS_META: Record<EnrollmentStatus, { label: string; tone: 'green' | 'amber' | 'red' | 'blue' | 'gray'; color: string; bg: string; border: string }> = {
  ENROLLED: { label: 'Enrolled', tone: 'blue', color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe' },
  ATTENDED: { label: 'Attended', tone: 'amber', color: '#d97706', bg: '#fffbeb', border: '#fde68a' },
  PASSED: { label: 'Passed & Certified', tone: 'green', color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  FAILED: { label: 'Failed / Retake', tone: 'red', color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  ABSENT: { label: 'Absent', tone: 'gray', color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' },
  CANCELLED: { label: 'Cancelled', tone: 'gray', color: '#94a3b8', bg: '#f8fafc', border: '#e2e8f0' },
};

