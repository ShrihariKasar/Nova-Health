import api from './api';
import { fromServerNonStandard, toServerNonStandard } from './ipdNonStandard';

export interface AttendantPassRecord {
  id: string;
  admissionId: string;
  admissionNumber: string;
  passType: 'PRIMARY_ATTENDANT' | 'VISITOR';
  passNumber: string;
  passBarcode: string;
  attendantName: string;
  attendantRelationship: string;
  attendantPhone: string;
  attendantGovtIdType: string;
  attendantGovtIdNumber: string;
  issuedAt: string;
  validUntil: string | null;
  isActive: boolean;
  securityCheckedIn: boolean;
  securityLastCheck: string | null;
  issuedBy: string | null;
}

export interface InpatientMLCRecord {
  id: string;
  admissionId: string;
  admissionNumber: string;
  patientUhid: string;
  patientName: string;
  mlcNumber: string;
  incidentType: string;
  incidentDateTime: string | null;
  incidentLocation: string;
  broughtBy: string;
  broughtByName: string;
  broughtByPhone: string;
  policeStationName: string;
  policeStationJurisdiction: string;
  constableNameBadge: string;
  intimationSentAt: string | null;
  intimationAcknowledgedBy: string;
  injuryNature: string;
  clinicalNotesSealed: string;
  evidenceSealed: boolean;
  evidenceDescription: string;
  registeredBy: string | null;
  createdAt: string;
}

export interface AdmissionReferralRecord {
  id: string;
  patientId: string;
  patientUhid: string;
  patientName: string;
  patientAge: number | null;
  patientGender: string;
  referringDoctorId: string | null;
  referringDoctorName: string;
  referralSource: 'OPD' | 'EMERGENCY' | 'DIRECT' | 'TRANSFER_IN';
  recommendedWardType: string;
  priority: 'ROUTINE' | 'URGENT' | 'STAT_EMERGENCY';
  provisionalDiagnosis: string;
  clinicalNotes: string;
  status: 'PENDING_ADMISSION' | 'ADMITTED' | 'CANCELLED';
  admissionId: string | null;
  createdAt: string;
}

export interface InpatientAdmissionRecord {
  id: string;
  admissionNumber: string;
  patientId: string;
  patientName: string;
  uhid: string;
  patientAge: number | null;
  patientGender: string;
  patientPhone: string;
  patientBloodGroup: string | null;
  patientAllergies: string[];

  admittingDoctorId: string | null;
  doctor: string;
  primarySpecialty: string;
  referredFrom: string;

  admissionDate: string;
  dischargeDate: string | null;
  plannedDischargeDate: string | null;

  initialWardId: string | null;
  initialWardName: string;
  currentWardId: string | null;
  wardName: string;
  wardType: string;

  bedId: string | null;
  bedNumber: string;
  roomNumber: string;
  dailyTariff: string;

  status: string;
  admittingDiagnosis: string;
  dischargeSummary: string;

  isMlc: boolean;
  mlcNumber: string;
  mlcRecord?: InpatientMLCRecord | null;

  isolationRequired: boolean;
  isolationType: string;
  dietCategory: string;

  advanceAmountPaid: string;
  depositReceiptNumber: string;
  isClinicalEmergencyExemption: boolean;
  emergencyExemptionReason: string;
  emergencyExemptionAuthorizedBy: string | null;

  attendantPasses: AttendantPassRecord[];
  latestMewsScore?: number;
  latestAlertLevel?: 'NORMAL' | 'YELLOW_WATCH' | 'ORANGE_URGENT' | 'RED_CRITICAL';
  fallRiskLevel?: string | null;
  bradenRiskLevel?: string | null;
  activeDevices?: Array<{ id: string; deviceType: string; deviceName: string; assetCode?: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAdmissionPayload {
  patientId: string;
  bedId: string;
  /** bed-management Phase 4: the reservation the Ward Manager made for this patient (a reserved bed needs it) */
  bedRequestId?: string;
  admittingDoctorId?: string;
  primarySpecialty?: string;
  referredFrom?: 'OPD' | 'EMERGENCY' | 'DIRECT' | 'TRANSFER_IN';
  referralAdviceId?: string;
  admittingDiagnosis: string;
  plannedDischargeDate?: string;
  isolationRequired?: boolean;
  isolationType?: string;
  dietCategory?: string;

  advanceAmountPaid?: number;
  isClinicalEmergencyExemption?: boolean;
  emergencyExemptionReason?: string;

  attendantName?: string;
  attendantRelationship?: string;
  attendantPhone?: string;
  attendantGovtIdType?: string;
  attendantGovtIdNumber?: string;
  issueVisitorPass?: boolean;

  isMlc?: boolean;
  mlcIncidentType?: string;
  mlcIncidentDateTime?: string;
  mlcIncidentLocation?: string;
  mlcBroughtBy?: string;
  mlcBroughtByName?: string;
  mlcBroughtByPhone?: string;
  policeStationName?: string;
  policeStationJurisdiction?: string;
  constableNameBadge?: string;
  injuryNature?: string;
  evidenceSealed?: boolean;
  evidenceDescription?: string;
}

export interface WristbandPayload {
  hospitalName: string;
  admissionNumber: string;
  admissionBarcode: string;
  uhid: string;
  uhidBarcode: string;
  patientName: string;
  gender: string;
  dateOfBirth: string;
  bloodGroup: string;
  ward: string;
  bedNumber: string;
  admittingDoctor: string;
  admissionTimestamp: string;
  allergies: string[];
  hasSevereAllergies: boolean;
  isMlc: boolean;
  mlcNumber: string;
  isolationRequired: boolean;
  isolationType: string;
}

export interface InpatientVitalsRecord {
  id: string;
  admissionId: string;
  admissionNumber: string;
  patientName: string;
  patientUhid: string;
  recordedAt: string;
  nurseId?: string | null;
  nurseName: string;
  systolicBp: number;
  diastolicBp: number;
  pulseBpm: number;
  heartRateBpm: number;
  respiratoryRate: number;
  respiratoryRateBpm: number;
  temperatureF: string;
  spo2Percent: number;
  avpuResponse: 'ALERT' | 'VOICE' | 'PAIN' | 'UNRESPONSIVE';
  painScore: number;
  gcsScore?: number | null;
  bloodGlucoseRandom?: number | null;
  mewsScore: number;
  alertLevel: 'NORMAL' | 'YELLOW_WATCH' | 'ORANGE_URGENT' | 'RED_CRITICAL';
  clinicalNotes: string;
  nurseNotes: string;
  createdAt: string;
  /** 21 Nov 2026: taken by a doctor's assistant, waiting for (or signed by) that doctor */
  forDoctorName?: string;
  cosignStatus?: '' | 'PENDING' | 'SIGNED' | 'REJECTED';
  cosignedByName?: string;
}

export interface InpatientRiskAssessmentRecord {
  id: string;
  admissionId: string;
  admissionNumber: string;
  patientName: string;
  patientUhid: string;
  assessmentType: 'MORSE_FALL' | 'BRADEN_PRESSURE_ULCER';
  score: number;
  riskLevel: 'NO_RISK' | 'LOW' | 'MODERATE' | 'HIGH';
  scoringBreakdownJson: Record<string, any>;
  actionPlanInterventionsJson: string[];
  assessedBy: string;
  assessedAt: string;
  nextReassessmentDue: string | null;
  createdAt: string;
}

export interface CodeBlueIncidentRecord {
  id: string;
  incidentNumber: string;
  wardId: string;
  wardName: string;
  bedId: string | null;
  bedNumber: string;
  roomNumber: string;
  admissionId: string | null;
  patientName: string;
  patientUhid: string;
  triggeredAt: string;
  triggeredBy: string;
  responderArrivalAt: string | null;
  cprDurationMinutes: number;
  defibrillatorShocksCount: number;
  leadAnesthetistId: string | null;
  leadAnesthetistName: string | null;
  status: 'ACTIVE' | 'ROSC_ACHIEVED' | 'DECLARED_DECEASED' | 'FALSE_ALARM' | 'RESOLVED';
  resuscitationNotes: string;
  resolvedAt: string | null;
  createdAt: string;
}

export interface InpatientFluidBalanceRecord {
  id: string;
  admissionId: string;
  recordedAt: string;
  nurseName: string;
  intakeOralMl: string;
  intakeIvMl: string;
  intakeTubeMl: string;
  intakeBloodMl: string;
  outputUrineMl: string;
  outputDrainMl: string;
  outputVomitusMl: string;
  outputStoolMl: string;
  outputAspirateMl: string;
  totalIntakeMl: string;
  totalOutputMl: string;
  netBalanceMl: string;
  remarks: string;
  createdAt: string;
}

export interface InpatientShiftHandoverRecord {
  id: string;
  admissionId: string;
  admissionNumber: string;
  patientName: string;
  patientUhid: string;
  bedNumber: string;
  wardId: string;
  wardName: string;
  shiftDate: string;
  shiftCode: string;
  outgoingNurseId: string;
  outgoingNurseName: string;
  incomingNurseId: string | null;
  incomingNurseName: string | null;
  situation: string;
  background: string;
  assessment: string;
  recommendation: string;
  acknowledgedAt: string | null;
  createdAt: string;
}

export interface BedTransferHistoryRecord {
  id: string;
  admissionId: string;
  admissionNumber: string;
  patientName: string;
  patientUhid: string;
  fromWardId: string | null;
  fromWardName: string;
  toWardId: string;
  toWardName: string;
  fromBedId: string | null;
  fromBedNumber: string;
  toBedId: string;
  toBedNumber: string;
  transferReason: string;
  transferredAt: string;
  transferredBy: string;
  fromBedDailyTariff: string;
  toBedDailyTariff: string;
  createdAt: string;
}

export interface InpatientCpoeDirectiveRecord extends CosignFields {
  id: string;
  admissionId: string;
  clinicalRoundId: string | null;
  orderedById: string | null;
  orderedByName: string;
  orderType: 'DIET' | 'OXYGEN_THERAPY' | 'ACTIVITY' | 'NURSING_CARE' | 'PHYSIOTHERAPY' | 'DRAIN_CARE' | 'SPECIALIST_CONSULT';
  directiveText: string;
  dietCategory: string | null;
  oxygenDevice: string | null;
  oxygenFlowLpm: string | number;
  targetSpo2Percent: number | null;
  activityLimit: string | null;
  isActive: boolean;
  startTime: string;
  discontinuedAt: string | null;
  discontinuedBy: string | null;
  discontinuationReason: string;
  createdAt: string;
}

/** Doctor-access Phase 6: who typed a round note or order, and its co-sign by the doctor it is under. */
export interface CosignFields {
  enteredByName?: string;
  entryMode?: '' | 'ON_BEHALF' | 'VERBAL';
  cosignStatus?: '' | 'PENDING' | 'SIGNED' | 'REJECTED';
  cosignedByName?: string;
  cosignedAt?: string | null;
  cosignNote?: string;
}

export interface InpatientClinicalRoundRecord extends CosignFields {
  id: string;
  admissionId: string;
  patientName: string;
  bedNumber: string;
  doctorId: string | null;
  doctorName: string;
  doctorSpecialty: string;
  roundType: 'CHIEF_CONSULTANT' | 'REGULAR_VISIT' | 'EMERGENCY_CALL' | 'CROSS_REFERENCE' | 'RMO_NIGHT_ROUND';
  roundTimestamp: string;
  subjectiveNotes: string;
  objectiveFindings: string;
  assessment: string;
  planOfCare: string;
  codeStatus: 'FULL_CODE' | 'DNR' | 'DNI';
  codeStatusDiscussionNotes: string;
  codeStatusConfirmedWith: string;
  isBillable: boolean;
  visitFee: string | number;
  billedChargeId: string;
  directives: InpatientCpoeDirectiveRecord[];
  createdAt: string;
}

export interface InpatientCrossConsultationRecord {
  id: string;
  admissionId: string;
  patientUhid: string;
  patientName: string;
  patientGender: string;
  patientAge: number | null;
  bedNumber: string;
  wardName: string;
  requestingDoctorId: string | null;
  requestingDoctorName: string;
  targetSpecialty: string;
  targetDoctorId: string | null;
  targetDoctorName: string;
  priority: 'ROUTINE' | 'URGENT' | 'STAT_EMERGENCY';
  clinicalQuestion: string;
  specialistFindings: string;
  specialistRecommendations: string;
  consultationFee: string | number;
  status: 'REQUESTED' | 'ACKNOWLEDGED' | 'SEEN_COMPLETED' | 'CANCELLED';
  requestedAt: string;
  seenAt: string | null;
  createdAt: string;
}

// Phase 5: Inpatient Medication Orders, e-MAR, Ward Indents & Drug Returns
export interface InpatientMedicationOrderRecord {
  id: string;
  admissionId: string;
  admissionNumber: string;
  patientUhid: string;
  patientName: string;
  prescribedById: string | null;
  prescribedByName: string;
  prescribedBySpecialty: string;
  medicineName: string;
  genericName: string;
  dosage: string;
  route: string;
  frequency: string;
  scheduledTimes: string[];
  instructions: string;
  startDate: string;
  endDate: string | null;
  isHighAlert: boolean;
  isNarcotic: boolean;
  status: 'ACTIVE' | 'HELD' | 'DISCONTINUED' | 'COMPLETED';
  hasAllergyConflict: boolean;
  allergyConflictDetails: string;
  allergyOverrideAuthorized: boolean;
  allergyOverrideReason: string;
  allergyOverriddenByName: string | null;
  discontinuedAt: string | null;
  discontinuedByName: string | null;
  discontinuationReason: string;
  createdAt: string;
}

export interface MedicationAdministrationRecord {
  id: string;
  admissionId: string;
  medicationOrderId: string | null;
  medicationName: string;
  dosage: string;
  route: string;
  scheduledSlot: string;
  scheduledTime: string;
  administeredTime: string | null;
  administeredByName: string | null;
  status: 'SCHEDULED' | 'GIVEN' | 'MISSED' | 'PATIENT_REFUSED' | 'HELD_BY_DOCTOR';
  isGiven: boolean;
  omissionReason: string;
  siteOfAdministration: string;
  isHighAlert: boolean;
  isNarcotic: boolean;
  dualWitnessNurse: string | null;
  dualWitnessAt: string | null;
  remarks: string;
  createdAt: string;
}

export interface WardMedicationIndentItemRecord {
  id: string;
  medicationOrderId: string | null;
  medicineName: string;
  dosage: string;
  route: string;
  quantityRequested: number;
  quantityDispensed: number;
  unitPrice: string;
  lineTotal: string;
  status: 'PENDING' | 'DISPENSED' | 'CANCELLED';
}

export interface WardMedicationIndentRecord {
  id: string;
  indentNumber: string;
  admissionId: string;
  patientUhid: string;
  patientName: string;
  bedNumber: string;
  wardId: string;
  wardName: string;
  requestedById: string;
  requestedByName: string;
  priority: 'ROUTINE' | 'URGENT' | 'STAT_EMERGENCY';
  status: 'SUBMITTED' | 'DISPENSED' | 'CANCELLED';
  notes: string;
  totalCost: string;
  dispensedAt: string | null;
  dispensedByName: string | null;
  items: WardMedicationIndentItemRecord[];
  createdAt: string;
}

export interface InpatientDrugReturnRecord {
  id: string;
  returnNumber: string;
  admissionId: string;
  patientUhid: string;
  patientName: string;
  wardId: string;
  wardName: string;
  returnedById: string;
  returnedByName: string;
  medicineName: string;
  quantityReturned: number;
  unitPrice: string;
  creditAmount: string;
  returnReason: 'MEDICATION_DISCONTINUED' | 'MEDICATION_CHANGED' | 'PATIENT_DISCHARGED' | 'EXCESS_DISPENSED' | 'OTHER';
  conditionVerified: boolean;
  status: 'SUBMITTED' | 'ACCEPTED_CREDITED' | 'REJECTED';
  creditNoteReference: string;
  receivedByPharmacistName: string | null;
  creditedAt: string | null;
  rejectionReason: string;
  createdAt: string;
}

// Phase 6: Inpatient Investigations & Blood Transfusions
export interface InpatientInvestigationOrderRecord {
  id: string;
  orderNumber: string;
  admissionId: string;
  admissionNumber?: string;
  patientName?: string;
  patientUhid?: string;
  bedNumber?: string;
  wardId: string;
  wardName?: string;
  orderType: 'LAB' | 'RADIOLOGY';
  priority: 'ROUTINE' | 'URGENT' | 'STAT_EMERGENCY';
  isBedsidePortable: boolean;
  testName: string;
  clinicalIndication: string;
  orderedById?: string;
  orderedByName?: string;
  orderedDoctorId?: string;
  orderedDoctorName?: string;
  orderedAt: string;
  status: 'ORDERED' | 'SAMPLE_COLLECTED' | 'IN_ANALYSIS' | 'COMPLETED' | 'CANCELLED';
  sampleBarcode: string;
  sampleCollectedAt?: string | null;
  sampleCollectedByName?: string | null;
  wristbandScannedVerified: boolean;
  isCritical: boolean;
  criticalAlertDetails?: string;
  criticalAlertedAt?: string | null;
  criticalAcknowledgedAt?: string | null;
  criticalAcknowledgedByName?: string | null;
  criticalReadBackConfirmed: boolean;
  criticalDoctorNotified?: string;
  findingsJson?: Record<string, any>;
  resultsSummary?: string;
  radiologistPathologistRemarks?: string;
  reportSignedAt?: string | null;
  reportSignedByName?: string | null;
  createdAt: string;
}

export interface InpatientBloodTransfusionRecord {
  id: string;
  transfusionNumber: string;
  admissionId: string;
  admissionNumber?: string;
  patientName?: string;
  patientUhid?: string;
  bedNumber?: string;
  wardId: string;
  wardName?: string;
  prescribedById?: string;
  prescribedDoctorName?: string;
  bloodComponent: 'PRBC' | 'FFP' | 'PLATELETS' | 'CRYOPRECIPITATE' | 'WHOLE_BLOOD';
  unitsRequested: number;
  bagSerialNumber?: string;
  donorBloodGroup?: string;
  patientBloodGroup?: string;
  crossMatchReference?: string;
  clinicalIndication: string;
  status: 'ORDERED' | 'CROSS_MATCHED' | 'IN_TRANSFUSION' | 'COMPLETED' | 'STOPPED_REACTION' | 'CANCELLED';
  nursePrimaryId?: string | null;
  nursePrimaryName?: string | null;
  nurseWitnessId?: string | null;
  nurseWitnessName?: string | null;
  dualVerificationConfirmed: boolean;
  verifiedAt?: string | null;
  startedAt?: string | null;
  baselineVitalsJson?: Record<string, any>;
  vitals15minJson?: Record<string, any>;
  vitalsHourlyJson?: Record<string, any>;
  postTransfusionVitalsJson?: Record<string, any>;
  reactionObserved: boolean;
  reactionType: string;
  reactionSymptoms?: string;
  emergencyInterventions?: string;
  reactionStoppedAt?: string | null;
  bloodBankNotified: boolean;
  unitReturnedForInvestigation: boolean;
  completedAt?: string | null;
  createdAt: string;
}

// Phase 7: Running Ledger, 24-Hour Bed Accrual, Equipment Rentals & TPA Claims
export interface IPDRunningLedgerEntryRecord {
  id: string;
  admission: string;
  admission_number: string;
  patient_name: string;
  patient_uhid: string;
  date: string;
  item_type: string;
  item_type_display?: string;
  service_code: string;
  description: string;
  quantity: number;
  unit_price: string | number;
  amount: string | number;
  is_interim_billed: boolean;
  cycle_number?: number | null;
  reference_id?: string;
  created_at: string;
}

export interface IPDRunningBillSummaryRecord {
  admission_id: string;
  admission_number: string;
  patient_uhid: string;
  patient_name: string;
  patient_gender: string;
  ward_name: string;
  bed_number: string | null;
  consultant: string;
  admission_date: string;
  discharge_date: string | null;
  days_admitted: number;
  admission_status: string;
  ledger_total: number;
  department_total: number;
  bill_total: number;
  total_deposit_balance: number;
  total_deposit_received: number;
  has_tpa: boolean;
  tpa_provider: string;
  tpa_preauth_amount: number;
  tpa_settled_amount: number;
  total_cover: number;
  utilization_percent: number;
  is_over_threshold: boolean;
  alert_level: 'NORMAL' | 'WARNING_80' | 'DEPLETED_100';
  shortfall_amount: number;
  topup_recommended: number;
  net_balance: number;
  category_split: Array<{ category: string; label: string; amount: number }>;
  entries?: IPDRunningLedgerEntryRecord[];
  claim?: any;
}

export interface InterimBillDocumentRecord {
  document_title: string;
  hospital_name: string;
  hospital_tagline: string;
  generated_at: string;
  admission_number: string;
  patient: {
    uhid: string;
    name: string;
    gender: string;
    phone: string;
  };
  stay_details: {
    admission_date: string;
    discharge_date: string | null;
    elapsed_hours: number;
    days_admitted: number;
    ward: string;
    bed: string;
    consultant: string;
    primary_specialty: string;
    provisional_diagnosis: string;
  };
  cycle_metrics: {
    elapsed_hours: number;
    completed_cycles: number;
    next_cycle_due_at: string | null;
  };
  summary: {
    gross_ledger_total: number;
    department_charges_total: number;
    bill_subtotal: number;
    total_deposits_held: number;
    tpa_approved_cover: number;
    total_cover: number;
    net_balance_due: number;
    utilization_percent: number;
    alert_level: 'NORMAL' | 'WARNING_80' | 'DEPLETED_100';
    topup_recommended: number;
  };
  category_split: Array<{ category: string; label: string; amount: number }>;
  categorized_entries: Record<string, any[]>;
  devices: any[];
  deposits: any[];
  tpa_details: any;
  disclaimer: string;
}

export interface TpaClaimDetailRecord {
  claim_id: string;
  claim_number: string;
  corporate_name: string;
  policy_number: string;
  tpa_member_id: string;
  pre_auth_status: string;
  claim_status: string;
  base_preauth_amount: number;
  enhancement_amount: number;
  total_preauth_approved: number;
  copay_percent: number;
  patient_copay_responsibility: number;
  insurer_payable_estimate: number;
  tracking_notes: any[];
}

export const ipdService = {
  async getAdmissions(params?: { status?: string; ward_id?: string; is_mlc?: boolean; search?: string }): Promise<InpatientAdmissionRecord[]> {
    const res = await api.get('/ipd/admissions', { params });
    return res.data;
  },

  async getAdmission(id: string): Promise<InpatientAdmissionRecord> {
    const res = await api.get(`/ipd/admissions/${id}`);
    return res.data;
  },

  async createAdmission(payload: CreateAdmissionPayload): Promise<InpatientAdmissionRecord> {
    const res = await api.post('/ipd/admissions', payload);
    return res.data;
  },

  async updateAdmissionStatus(id: string, status: string): Promise<InpatientAdmissionRecord> {
    const res = await api.patch(`/ipd/admissions/${id}/status`, { status });
    return res.data;
  },

  async dischargeAdmission(id: string, dischargeSummary: string): Promise<InpatientAdmissionRecord> {
    const res = await api.post(`/ipd/admissions/${id}/discharge`, { dischargeSummary });
    return res.data;
  },

  async getReferrals(params?: { status?: string; source?: string }): Promise<AdmissionReferralRecord[]> {
    const res = await api.get('/ipd/referrals', { params });
    return res.data;
  },

  async createReferral(payload: Partial<AdmissionReferralRecord>): Promise<AdmissionReferralRecord> {
    const res = await api.post('/ipd/referrals', payload);
    return res.data;
  },

  async getAttendantPasses(admissionId: string): Promise<AttendantPassRecord[]> {
    const res = await api.get(`/ipd/admissions/${admissionId}/attendant-passes`);
    return res.data;
  },

  async createAttendantPass(admissionId: string, payload: Partial<AttendantPassRecord>): Promise<AttendantPassRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/attendant-passes`, payload);
    return res.data;
  },

  async togglePassSecurityCheckin(passId: string): Promise<AttendantPassRecord> {
    const res = await api.patch(`/ipd/attendant-passes/${passId}`, { action: 'TOGGLE_SECURITY_CHECKIN' });
    return res.data;
  },

  async deactivatePass(passId: string): Promise<AttendantPassRecord> {
    const res = await api.patch(`/ipd/attendant-passes/${passId}`, { action: 'DEACTIVATE' });
    return res.data;
  },

  async getMLCRecord(admissionId: string): Promise<InpatientMLCRecord> {
    const res = await api.get(`/ipd/admissions/${admissionId}/mlc`);
    return res.data;
  },

  async updateMLCRecord(admissionId: string, payload: Partial<InpatientMLCRecord>): Promise<InpatientMLCRecord> {
    const res = await api.patch(`/ipd/admissions/${admissionId}/mlc`, payload);
    return res.data;
  },

  async getWristband(admissionId: string): Promise<WristbandPayload> {
    const res = await api.get(`/ipd/admissions/${admissionId}/wristband`);
    return res.data;
  },

  async sanitizeBed(bedId: string): Promise<{ message: string }> {
    const res = await api.post(`/ipd/beds/${bedId}/sanitize`);
    return res.data;
  },

  async getAvailableBeds(): Promise<any[]> {
    const res = await api.get('/organization/beds?status=AVAILABLE');
    return res.data;
  },

  // Phase 3: Vitals & MEWS
  async getVitals(admissionId: string): Promise<InpatientVitalsRecord[]> {
    const res = await api.get(`/ipd/admissions/${admissionId}/vitals`);
    return res.data;
  },

  async recordVitals(admissionId: string, payload: any): Promise<InpatientVitalsRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/vitals`, payload);
    return res.data;
  },

  async getDeterioratingPatients(params?: { ward_id?: string; min_mews?: number }): Promise<InpatientAdmissionRecord[]> {
    const res = await api.get('/ipd/deteriorating-patients', { params });
    return res.data;
  },

  // Phase 3: Risk Assessments (Morse Fall & Braden Scale)
  async getRiskAssessments(admissionId: string, type?: string): Promise<InpatientRiskAssessmentRecord[]> {
    const res = await api.get(`/ipd/admissions/${admissionId}/risk-assessments`, { params: type ? { type } : undefined });
    return res.data;
  },

  async recordRiskAssessment(admissionId: string, payload: any): Promise<InpatientRiskAssessmentRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/risk-assessments`, payload);
    return res.data;
  },

  // Phase 3: Code Blue Siren & Crash Alerts
  async getCodeBlueIncidents(status?: string): Promise<CodeBlueIncidentRecord[]> {
    const res = await api.get('/ipd/code-blue', { params: status ? { status } : undefined });
    return res.data;
  },

  async triggerCodeBlue(payload: { wardId?: string; bedId?: string; admissionId?: string; resuscitationNotes?: string }): Promise<CodeBlueIncidentRecord> {
    const res = await api.post('/ipd/code-blue', payload);
    return res.data;
  },

  async updateCodeBlue(id: string, payload: Partial<CodeBlueIncidentRecord>): Promise<CodeBlueIncidentRecord> {
    const res = await api.patch(`/ipd/code-blue/${id}`, payload);
    return res.data;
  },

  // Phase 3: Fluid Balance (Intake / Output)
  async getFluidBalance(admissionId: string): Promise<InpatientFluidBalanceRecord[]> {
    const res = await api.get(`/ipd/admissions/${admissionId}/fluid-balance`);
    return res.data;
  },

  async recordFluidBalance(admissionId: string, payload: any): Promise<InpatientFluidBalanceRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/fluid-balance`, payload);
    return res.data;
  },

  // Phase 3: SBAR Shift Handovers
  async getShiftHandovers(params?: { ward_id?: string; admission_id?: string; shift_date?: string }): Promise<InpatientShiftHandoverRecord[]> {
    const res = await api.get('/ipd/handovers', { params });
    return res.data;
  },

  async createShiftHandover(payload: any): Promise<InpatientShiftHandoverRecord> {
    const res = await api.post('/ipd/handovers', payload);
    return res.data;
  },

  async acknowledgeShiftHandover(id: string): Promise<InpatientShiftHandoverRecord> {
    const res = await api.post(`/ipd/handovers/${id}/acknowledge`);
    return res.data;
  },

  // Phase 3: Bed Transfer
  async transferBed(admissionId: string, payload: { toBedId: string; transferReason: string }): Promise<{ message: string; admission: InpatientAdmissionRecord; transferHistory: BedTransferHistoryRecord }> {
    const res = await api.post(`/ipd/admissions/${admissionId}/transfer-bed`, payload);
    return res.data;
  },

  // Phase 4: Doctor Inpatient Rounds & SOAP Notes
  async getRounds(admissionId: string): Promise<InpatientClinicalRoundRecord[]> {
    const res = await api.get(`/ipd/admissions/${admissionId}/rounds`);
    return res.data;
  },

  async getRoundDetail(roundId: string): Promise<InpatientClinicalRoundRecord> {
    const res = await api.get(`/ipd/rounds/${roundId}`);
    return res.data;
  },

  async createRound(admissionId: string, payload: any): Promise<InpatientClinicalRoundRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/rounds`, payload);
    return res.data;
  },

  // Phase 4: Inpatient CPOE Directives
  async getCpoeDirectives(admissionId: string, params?: { active_only?: boolean; type?: string }): Promise<InpatientCpoeDirectiveRecord[]> {
    const res = await api.get(`/ipd/admissions/${admissionId}/cpoe`, { params });
    return res.data;
  },

  async createCpoeDirective(admissionId: string, payload: any): Promise<InpatientCpoeDirectiveRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/cpoe`, payload);
    return res.data;
  },

  async discontinueCpoeDirective(directiveId: string, reason: string): Promise<InpatientCpoeDirectiveRecord> {
    const res = await api.post(`/ipd/cpoe/${directiveId}/discontinue`, { reason });
    return res.data;
  },

  // Phase 4: Specialist Cross-Consultation Requests
  async getCrossConsultations(params?: { specialty?: string; status?: string; priority?: string; admissionId?: string }): Promise<InpatientCrossConsultationRecord[]> {
    if (params?.admissionId) {
      const { admissionId, ...rest } = params;
      const res = await api.get(`/ipd/admissions/${admissionId}/cross-consults`, { params: rest });
      return res.data;
    }
    const res = await api.get('/ipd/cross-consults', { params });
    return res.data;
  },

  async createCrossConsultation(payload: any): Promise<InpatientCrossConsultationRecord> {
    const res = await api.post('/ipd/cross-consults', payload);
    return res.data;
  },

  async updateCrossConsultation(id: string, payload: Partial<InpatientCrossConsultationRecord> & { specialistFindings?: string; specialistRecommendations?: string }): Promise<InpatientCrossConsultationRecord> {
    const res = await api.patch(`/ipd/cross-consults/${id}`, payload);
    return res.data;
  },

  // Phase 5: Inpatient Doctor Prescription Orders with Allergy Checks
  async getMedicationOrders(admissionId: string, params?: { status?: string }): Promise<InpatientMedicationOrderRecord[]> {
    const res = await api.get(`/ipd/admissions/${admissionId}/medications`, { params });
    return res.data;
  },

  async createMedicationOrder(admissionId: string, payload: any): Promise<InpatientMedicationOrderRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/medications`, payload);
    return res.data;
  },

  async discontinueMedicationOrder(orderId: string, reason: string): Promise<InpatientMedicationOrderRecord> {
    const res = await api.post(`/ipd/medications/${orderId}/discontinue`, { reason });
    return res.data;
  },

  // Phase 5: Electronic Medication Administration Record (e-MAR)
  async getMarRecords(admissionId: string): Promise<MedicationAdministrationRecord[]> {
    const res = await api.get(`/ipd/admissions/${admissionId}/mar`);
    return res.data;
  },

  async recordMarAction(marId: string, payload: {
    action: 'GIVEN' | 'MISSED' | 'PATIENT_REFUSED' | 'HELD_BY_DOCTOR';
    omissionReason?: string;
    siteOfAdministration?: string;
    dualWitnessNurseId?: string;
    dualWitnessName?: string;
    remarks?: string;
  }): Promise<MedicationAdministrationRecord> {
    const res = await api.post(`/ipd/mar/${marId}/action`, payload);
    return res.data;
  },

  // Phase 5: Ward Medication Indents (Requisitions) & IPD Pharmacy Dispensing
  async getWardIndents(admissionId?: string, params?: { ward_id?: string; status?: string }): Promise<WardMedicationIndentRecord[]> {
    if (admissionId) {
      const res = await api.get(`/ipd/admissions/${admissionId}/indents`, { params });
      return res.data;
    }
    const res = await api.get('/ipd/indents', { params });
    return res.data;
  },

  /** Formulary medicines for a ward indent (Pharmacy's list; indents accept formulary medicines only). */
  async searchFormulary(q: string): Promise<{ id: string; name: string; item_code: string; unit_price: string }[]> {
    const res = await api.get('/pharmacy/medicines/', { params: { q } });
    return (res.data.results || res.data).slice(0, 15);
  },

  /** The Lab catalog (ward lab tests must be catalog tests; the Lab then reports and signs them). */
  /** The Radiology catalogue (ward imaging must be a catalogue study; Radiology then scans, reports and signs it). */
  async radiologyCatalog(): Promise<{ id: string; code: string; name: string; modality: string }[]> {
    const res = await api.get('/radiology/catalogue/');
    return res.data.results || res.data;
  },

  async labCatalog(): Promise<{ id: string; testCode: string; name: string; category: string }[]> {
    const res = await api.get('/lab/tests/');
    return res.data.results || res.data;
  },

  async createWardIndent(admissionId: string, payload: any): Promise<WardMedicationIndentRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/indents`, payload);
    return res.data;
  },

  async dispenseWardIndent(indentId: string): Promise<WardMedicationIndentRecord> {
    const res = await api.post(`/ipd/indents/${indentId}/dispense`);
    return res.data;
  },

  // Phase 5: Inpatient Drug Returns & Pharmacy Bill Credit
  async getDrugReturns(admissionId?: string): Promise<InpatientDrugReturnRecord[]> {
    if (admissionId) {
      const res = await api.get(`/ipd/admissions/${admissionId}/drug-returns`);
      return res.data;
    }
    const res = await api.get('/ipd/drug-returns');
    return res.data;
  },

  async createDrugReturn(admissionId: string, payload: any): Promise<InpatientDrugReturnRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/drug-returns`, payload);
    return res.data;
  },

  async acceptDrugReturn(returnId: string): Promise<InpatientDrugReturnRecord> {
    const res = await api.post(`/ipd/drug-returns/${returnId}/accept`);
    return res.data;
  },

  // Phase 6: Inpatient Investigations (Lab & Portable Radiology)
  async getInvestigationOrders(admissionId?: string, params?: { order_type?: string; critical?: boolean; status?: string }): Promise<InpatientInvestigationOrderRecord[]> {
    if (admissionId) {
      const res = await api.get(`/ipd/admissions/${admissionId}/investigations`, { params });
      return res.data;
    }
    const res = await api.get('/ipd/investigations', { params });
    return res.data;
  },

  async createInvestigationOrder(admissionId: string, payload: any): Promise<InpatientInvestigationOrderRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/investigations`, payload);
    return res.data;
  },

  async collectInvestigationSample(orderId: string, payload: { wristbandScannedVerified: boolean; sampleBarcode?: string }): Promise<InpatientInvestigationOrderRecord> {
    const res = await api.post(`/ipd/investigations/${orderId}/collect-sample`, payload);
    return res.data;
  },

  async flagCriticalInvestigationAlert(orderId: string, payload: { criticalAlertDetails: string }): Promise<InpatientInvestigationOrderRecord> {
    const res = await api.post(`/ipd/investigations/${orderId}/critical-alert`, payload);
    return res.data;
  },

  async acknowledgeCriticalInvestigationAlert(orderId: string, payload: { criticalReadBackConfirmed: boolean; criticalDoctorNotified: string }): Promise<InpatientInvestigationOrderRecord> {
    const res = await api.post(`/ipd/investigations/${orderId}/acknowledge-critical`, payload);
    return res.data;
  },

  async completeInvestigationOrder(orderId: string, payload: { resultsSummary: string; findingsJson?: any; radiologistPathologistRemarks?: string }): Promise<InpatientInvestigationOrderRecord> {
    const res = await api.post(`/ipd/investigations/${orderId}/complete`, payload);
    return res.data;
  },

  // Phase 6: Blood Bank Requisitions & Bedside Transfusion Monitoring
  async getBloodTransfusions(admissionId?: string, params?: { status?: string }): Promise<InpatientBloodTransfusionRecord[]> {
    if (admissionId) {
      const res = await api.get(`/ipd/admissions/${admissionId}/transfusions`, { params });
      return res.data;
    }
    const res = await api.get('/ipd/transfusions', { params });
    return res.data;
  },

  async createBloodTransfusion(admissionId: string, payload: any): Promise<InpatientBloodTransfusionRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/transfusions`, payload);
    return res.data;
  },

  /** The IPD ward nurses who can be named as the second nurse at the bedside (not the caller). */
  async getIpdNurses(): Promise<Array<{ id: string; name: string }>> {
    const res = await api.get('/ipd/nurses/');
    return res.data;
  },

  async verifyAndStartBloodTransfusion(transfusionId: string, payload: any): Promise<InpatientBloodTransfusionRecord> {
    const res = await api.post(`/ipd/transfusions/${transfusionId}/verify-and-start`, payload);
    return res.data;
  },

  async logBloodTransfusionVitals(transfusionId: string, payload: { vitalsType: '15MIN' | 'HOURLY'; vitals: any }): Promise<InpatientBloodTransfusionRecord> {
    const res = await api.post(`/ipd/transfusions/${transfusionId}/log-vitals`, payload);
    return res.data;
  },

  async stopBloodTransfusionReaction(transfusionId: string, payload: { reactionType: string; reactionSymptoms: string; emergencyInterventions: string; bloodBankNotified?: boolean; unitReturned?: boolean }): Promise<InpatientBloodTransfusionRecord> {
    const res = await api.post(`/ipd/transfusions/${transfusionId}/stop-reaction`, payload);
    return res.data;
  },

  async completeBloodTransfusion(transfusionId: string, payload: { postVitals: any }): Promise<InpatientBloodTransfusionRecord> {
    const res = await api.post(`/ipd/transfusions/${transfusionId}/complete`, payload);
    return res.data;
  },

  // Phase 7: Running Ledger, 24-Hour Bed Accrual, Equipment Rentals & TPA Claims
  async getRunningLedger(admissionId: string): Promise<IPDRunningBillSummaryRecord> {
    const res = await api.get(`/ipd/admissions/${admissionId}/ledger`);
    return res.data;
  },

  async addRunningCharge(admissionId: string, payload: { itemType: string; description: string; amount: number; serviceCode?: string; quantity?: number; unitPrice?: number }): Promise<IPDRunningLedgerEntryRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/ledger`, payload);
    return res.data;
  },

  async accrueBedCycles(admissionId?: string): Promise<any> {
    const url = admissionId ? `/ipd/admissions/${admissionId}/accrue-bed-cycles` : '/ipd/accrue-bed-cycles';
    const res = await api.post(url, {});
    return res.data;
  },

  async accrueBiomedicalEquipment(admissionId?: string): Promise<any> {
    const url = admissionId ? `/ipd/admissions/${admissionId}/accrue-equipment` : '/ipd/accrue-equipment';
    const res = await api.post(url, {});
    return res.data;
  },

  async postAttendantCharge(admissionId: string, payload: { chargeType: string; description: string; amount: number; quantity?: number; unitPrice?: number }): Promise<IPDRunningLedgerEntryRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/attendant-charges`, payload);
    return res.data;
  },

  async getTpaClaim(admissionId: string): Promise<{ has_tpa: boolean; claim: TpaClaimDetailRecord | null }> {
    const res = await api.get(`/ipd/admissions/${admissionId}/tpa-claim`);
    return res.data;
  },

  async requestTpaEnhancement(admissionId: string, payload: { requestedAmount: number; reason: string; doctorJustification?: string; autoApprove?: boolean }): Promise<any> {
    const res = await api.post(`/ipd/admissions/${admissionId}/tpa-claim`, payload);
    return res.data;
  },

  async getInterimBillDocument(admissionId: string): Promise<InterimBillDocumentRecord> {
    const res = await api.get(`/ipd/admissions/${admissionId}/interim-bill`);
    return res.data;
  },

  // Phase 8: Multi-Gate Discharge Workflow, Non-Standard Discharges & MRD Archive
  async getDischargeClearance(admissionId: string): Promise<DischargeGateClearanceRecord> {
    const res = await api.get(`/ipd/admissions/${admissionId}/discharge-clearance/`);
    return res.data;
  },

  async initiateDischarge(admissionId: string, payload?: { dischargeType?: string; initialNotes?: string }): Promise<DischargeGateClearanceRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/discharge-clearance/`, payload || {});
    return res.data;
  },

  async updateClinicalGate(admissionId: string, payload: {
    signNow?: boolean;
    consultantId?: string;
    dischargeType?: string;
    dischargeCondition?: string;
    finalDiagnosis?: string;
    hospitalCourse?: string;
    icd10Codes?: Array<{ code: string; description: string }>;
    proceduresSummary?: string;
    investigationsSummary?: string;
    dischargeMedications?: Array<{ medicineName: string; dosage: string; frequency: string; duration: string; instructions: string }>;
    dietaryAdvice?: string;
    activityRestrictions?: string;
    emergencyRedFlags?: string;
    followUpDate?: string;
    followUpInstructions?: string;
    clinicalNotes?: string;
  }): Promise<DischargeGateClearanceRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/discharge-clearance/clinical/`, payload);
    return res.data;
  },

  /** Inpatients whose discharge waits on this department's clearance (Pharmacy, Lab, Radiology, Blood bank). */
  async getDischargeNocQueue(department: string): Promise<DischargeNocQueue> {
    const res = await api.get('/ipd/discharge-noc-queue', { params: { department } });
    return res.data;
  },

  /** For Pharmacy at discharge: what the patient was prescribed and given during the stay, issues and returns. */
  async getDischargeMedicines(admissionId: string): Promise<DischargeMedicines> {
    const res = await api.get(`/ipd/discharge-noc-queue/${admissionId}/medicines`);
    return res.data;
  },

  /** Completed stays the signed-in person may see (all, or a doctor's own patients). */
  async getDischarged(params?: { search?: string; days?: string; scope?: 'current' }): Promise<{ rows: DischargedStay[]; seesAll: boolean }> {
    const res = await api.get('/ipd/discharged', { params });
    return res.data;
  },

  /** One completed stay from admission to exit. */
  async getDischargedStay(admissionId: string): Promise<DischargedStayDetail> {
    const res = await api.get(`/ipd/discharged/${admissionId}`);
    return res.data;
  },

  /** Cases of this stay the OT still shows in recovery (the ward can receive the patient). */
  async getOtRecoveryCases(admissionId: string): Promise<OtRecoveryCase[]> {
    const res = await api.get(`/ipd/admissions/${admissionId}/receive-from-ot`);
    return res.data.cases;
  },

  async receiveFromOt(admissionId: string, surgeryId: string, note: string) {
    const res = await api.post(`/ipd/admissions/${admissionId}/receive-from-ot`, { surgeryId, note });
    return res.data;
  },

  /** The Lab withdraws a test before results (with the reason); the charge is released or refunded by the server. */
  async cancelLabOrder(orderId: string, reason: string) {
    const res = await api.post(`/lab/orders/${orderId}/cancel/`, { reason });
    return res.data;
  },

  async updateDepartmentNoc(admissionId: string, payload: {
    department: 'PHARMACY' | 'LAB' | 'RADIOLOGY' | 'NURSING' | 'BLOOD_BANK';
    cleared?: boolean;
    notes?: string;
    checklist?: Record<string, boolean>;
  }): Promise<DischargeGateClearanceRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/discharge-clearance/department-noc`, payload);
    return res.data;
  },

  async updateFinancialGate(admissionId: string, payload?: { notes?: string; override?: boolean; overrideReason?: string; balanceOverrideReason?: string }): Promise<DischargeGateClearanceRecord> {
    // Billing decides the money (zero balance, or a billing supervisor's balanceOverrideReason); `override` skips
    // the clinical / department gates only and needs the Hospital Admin with overrideReason.
    const res = await api.post(`/ipd/admissions/${admissionId}/discharge-clearance/financial/`, payload || {});
    return res.data;
  },

  /** `overrideReason`: the Hospital Admin skips clinical / department clearances still missing (23 Nov 2026). */
  async issueGatePass(admissionId: string, overrideReason?: string): Promise<any> {
    const res = await api.post(`/ipd/admissions/${admissionId}/discharge-clearance/gate-pass/`, overrideReason ? { overrideReason } : {});
    return res.data;
  },

  /** "Patient left" (24 Nov 2026): also takes the nurse's bedside checks and issues the exit pass when it is not yet issued. */
  async confirmPhysicalExit(admissionId: string, payload: {
    guardName: string; guardStaffId: string; exitGate?: string;
    checklist?: { cannulaRemoved: boolean; linenAndBadgesCollected: boolean; dischargeSummaryHandedOver: boolean; dischargeVitalsStable: boolean };
  }): Promise<any> {
    const res = await api.post(`/ipd/admissions/${admissionId}/discharge-clearance/physical-exit/`, payload);
    return res.data;
  },

  async getDischargeSummary(admissionId: string): Promise<DischargeSummaryRecord> {
    const res = await api.get(`/ipd/admissions/${admissionId}/discharge-summary/`);
    return res.data;
  },

  async updateDischargeSummary(admissionId: string, payload: any): Promise<DischargeSummaryRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/discharge-summary/`, payload);
    return res.data;
  },

  async getNonStandardDischarge(admissionId: string): Promise<NonStandardDischargeRecord | null> {
    try {
      // the server lists every record for the stay, newest first; the screens show the latest one
      const res = await api.get(`/ipd/admissions/${admissionId}/non-standard-discharge/`);
      const rows = Array.isArray(res.data) ? res.data : (res.data?.results || []);
      return rows.length ? fromServerNonStandard<NonStandardDischargeRecord>(rows[0]) : null;
    } catch {
      return null;
    }
  },

  async createNonStandardDischarge(admissionId: string, payload: any): Promise<NonStandardDischargeRecord> {
    const res = await api.post(`/ipd/admissions/${admissionId}/non-standard-discharge/`, toServerNonStandard(payload));
    return fromServerNonStandard<NonStandardDischargeRecord>(res.data);
  },

  async getCleaningTickets(params?: { status?: string; wardId?: string }): Promise<TerminalBedCleaningTicketRecord[]> {
    // the server lists tickets at /ipd/cleaning-tickets and filters by ?ward= and ?status=
    const res = await api.get('/ipd/cleaning-tickets/', { params: { status: params?.status, ward: params?.wardId } });
    return res.data.results || res.data;
  },

  async processCleaningTicket(ticketId: string, payload: {
    action: 'START' | 'COMPLETE' | 'INSPECT' | 'REJECT';
    housekeeperName?: string;
    checklist?: Record<string, boolean>;
    notes?: string;
  }): Promise<TerminalBedCleaningTicketRecord> {
    const res = await api.post(`/ipd/cleaning-tickets/${ticketId}/action/`, payload);
    return res.data;
  },

  async getMrdDossiers(params?: { status?: string; search?: string }): Promise<MedicalRecordsDossierRecord[]> {
    const res = await api.get('/ipd/mrd/dossiers/', { params });
    return res.data.results || res.data;
  },

  async getAdmissionMrdDossier(admissionId: string): Promise<MedicalRecordsDossierRecord> {
    const res = await api.get(`/ipd/admissions/${admissionId}/mrd-dossier/`);
    return res.data;
  },

  async codeAndSealMrdDossier(admissionId: string, payload: {
    primaryIcd10Code?: string;
    primaryIcd10Description?: string;
    secondaryIcd10Codes?: Array<{ code: string; description: string }>;
    cptProcedureCodes?: Array<{ code: string; description: string }>;
    drgClassification?: string;
    physicalArchiveLocation?: string;
    notes?: string;
    sealNow?: boolean;
  }): Promise<MedicalRecordsDossierRecord> {
    const res = await api.post(`/ipd/mrd/dossiers/${admissionId}/`, payload);
    return res.data;
  },

  async syncGl(admissionId: string): Promise<any> {
    const res = await api.post(`/ipd/admissions/${admissionId}/gl-sync`, {});
    return res.data;
  },
};

export interface DischargeGateClearanceRecord {
  id: string;
  admissionId: string;
  admissionNumber: string;
  dischargeType: string;
  initiatedAt: string;
  initiatedBy: string | null;
  initialNotes: string;
  clinicalCleared: boolean;
  clinicalClearedAt: string | null;
  clinicalClearedBy: string | null;
  dischargeSummarySigned: boolean;
  clinicalNotes: string;
  pharmacyCleared: boolean;
  pharmacyClearedAt: string | null;
  pharmacyClearedBy: string | null;
  pharmacyUnusedMedicationsReturned: boolean;
  pharmacyPendingIndentsResolved: boolean;
  pharmacyNotes: string;
  labCleared: boolean;
  labClearedAt: string | null;
  labClearedBy: string | null;
  labPendingTestsResolved: boolean;
  labNotes: string;
  radiologyCleared: boolean;
  radiologyClearedAt: string | null;
  radiologyClearedBy: string | null;
  radiologyNotes: string;
  nursingCleared: boolean;
  nursingClearedAt: string | null;
  nursingClearedBy: string | null;
  cannulaRemoved: boolean;
  linenAndBadgesCollected: boolean;
  dischargeSummaryHandedOver: boolean;
  dischargeVitalsStable: boolean;
  nursingNotes: string;
  bloodBankCleared: boolean;
  bloodBankClearedAt: string | null;
  billingCleared: boolean;
  billingClearedAt: string | null;
  billingClearedBy: string | null;
  finalBillAmount: string;
  depositApplied: string;
  tpaSettled: string;
  patientPaid: string;
  billingNotes: string;
  /** 23 Nov 2026: Billing's clearance receipt, and whether it was cleared with a balance due (supervisor) */
  billingReceipt?: string;
  billingWithBalanceDue?: boolean;
  gatePassIssued: boolean;
  gatePassNumber: string | null;
  gatePassIssuedAt: string | null;
  physicalExitConfirmed: boolean;
  physicalExitAt: string | null;
  securityGuardName: string;
  securityExitGate: string;
  isAllGatesCleared: boolean;
}

export interface DischargedStay {
  admissionId: string; admissionNumber: string; patient: string; uhid: string; ward: string; consultant: string;
  admittedAt: string | null; dischargedAt: string | null; howLeft: string; howLeftLabel: string; days: number | null;
  /** the bill now: paid in full, money still due, or a refund owed to the patient */
  money: { state: 'PAID' | 'DUE' | 'REFUND' | 'UNKNOWN'; amount: number };
}

export interface DischargedStayDetail extends DischargedStay {
  diagnosis: string;
  summary: null | {
    finalDiagnosis: string; course: string; procedures: string; investigations: string; condition: string;
    medicines: { name?: string; medicine?: string; dose?: string; frequency?: string; duration?: string }[];
    followUpDate: string | null; followUp: string; signed: boolean; signedBy: string; signedAt: string | null; writtenBy: string;
  };
  /** everything that happened, oldest first */
  timeline: { at: string; kind: string; title: string; detail: string; by: string }[];
  /** 20 Nov 2026: what the team had to watch for, and whether the patient is still in hospital */
  precautions?: { label: string; value: string; tone: 'red' | 'amber' | 'gray' }[];
  inHospital?: boolean;
  account: import('./billingService').PatientAccount | null;
  records: null | { dossierNumber: string; status: string; icd10: string; icd10Description: string; drg: string };
}

export interface OtRecoveryCase {
  surgeryId: string; bookingNumber: string; procedure: string; surgeon: string; inRecoverySince: string | null;
}

export interface DischargeNocQueue {
  department: string;
  label: string;
  departments: string[];
  rows: {
    admissionId: string; admissionNumber: string; patient: string; uhid: string; ward: string; bed: string;
    startedAt: string | null; cleared: boolean; clearedBy: string; clearedAt: string | null;
    /** what still stops this department clearing (empty = Clear is allowed) */
    blockers: string[];
    /** the Lab: the tests that block it, to report or cancel */
    pendingTests: { id: string; orderNumber: string; status: string; statusLabel: string; tests: string; orderedAt: string; canCancel: boolean;
      /** ordered on the ward, or in the Emergency visit that came with the patient */
      source: 'WARD' | 'EMERGENCY'; paidNotDone: boolean }[];
  }[];
}

export interface DischargeMedicines {
  prescribed: {
    medicine: string; dose: string; route: string; frequency: string; start: string | null; end: string | null;
    status: string; active: boolean; doctor: string; dosesGiven: number; dosesNotGiven: number; lastGiven: string | null;
    highAlert: boolean; narcotic: boolean;
  }[];
  orders: { orderNumber: string; at: string; status: string; issued: boolean; cancelled: boolean;
    items: { medicine: string; prescribed: number; issued: number; unitPrice: number; total: number; dose: string }[] }[];
  returns: { returnNumber: string; medicine: string; qty: number; credit: number; status: string; pending: boolean; at: string }[];
  perMedicine: { medicine: string; issued: number; returned: number; value: number }[];
  totalValue: number;
}

export interface DischargeSummaryRecord {
  /** who wrote it before the signature: "Name · Role" of the first draft and of the latest edit */
  draftedBy?: string;
  draftedAt?: string | null;
  editedBy?: string;
  editedAt?: string | null;
  id: string;
  summaryNumber: string;
  admissionId: string;
  admissionNumber: string;
  patientUhid: string;
  patientName: string;
  consultantId: string;
  consultantName: string;
  dischargeType: string;
  dischargeCondition: string;
  admittingDiagnosis: string;
  finalDiagnosis: string;
  icd10Codes: Array<{ code: string; description: string }>;
  hospitalCourse: string;
  proceduresPerformedSummary: string;
  investigationFindingsSummary: string;
  dischargeMedications: Array<{ medicineName: string; dosage: string; frequency: string; duration: string; instructions: string }>;
  dietaryAdvice: string;
  activityRestrictions: string;
  emergencyRedFlags: string;
  followUpDate: string | null;
  followUpInstructions: string;
  isDigitallySigned: boolean;
  signedAt: string | null;
  signedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NonStandardDischargeRecord {
  id: string;
  admissionId: string;
  admissionNumber: string;
  patientUhid: string;
  patientName: string;
  dischargeType: 'LAMA' | 'DAMA' | 'ABSCONDED' | 'EXPIRED' | 'TRANSFERRED_OUT';
  departureTimestamp: string;
  loggedBy: string | null;
  lamaReason: string;
  lamaAttendantName: string;
  lamaAttendantPhone: string;
  lamaAttendantRelationship: string;
  lamaClinicalRisksExplained: boolean;
  abscondedLastSeenAt: string | null;
  abscondedLastSeenLocation: string;
  abscondedSecurityInformed: boolean;
  abscondedPoliceDdNumber: string;
  abscondedBelongingsInventory: string;
  expiredImmediateCause: string;
  expiredAntecedentCause: string;
  expiredUnderlyingCause: string;
  expiredPronouncedBy: string;
  expiredMccdIssued: boolean;
  expiredMccdNumber: string;
  expiredBodyHandedOverTo: string;
  expiredMortuaryColdRoomNumber: string;
  transferReceivingHospital: string;
  transferAcceptingDoctor: string;
  transferAmbulanceTier: string;
  transferParamedicHandover: string;
  notes: string;
  createdAt: string;
}

export interface TerminalBedCleaningTicketRecord {
  id: string;
  ticketNumber: string;
  bedId: string;
  bedNumber: string;
  wardId: string;
  wardName: string;
  vacatingAdmissionId: string | null;
  vacatingAdmissionNumber: string;
  vacatingPatientName: string;
  status: 'DIRTY_CLEANING' | 'IN_PROGRESS' | 'AWAITING_CHECK' | 'SANITIZED_CLEAN' | 'INSPECTION_FAILED';   // as the server sends them
  priority: 'ROUTINE' | 'URGENT' | 'STAT_ISOLATION';
  requiresTerminalDisinfection: boolean;
  mattressSanitized: boolean;
  linenReplaced: boolean;
  railsAndSideTablesWiped: boolean;
  bathroomDeepCleaned: boolean;
  uvSanitizationCycleCompleted: boolean;
  biomedicalSpillSanitized: boolean;
  housekeeperName: string;
  startedAt: string | null;
  completedAt: string | null;
  inspectedBy: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface MedicalRecordsDossierRecord {
  id: string;
  dossierNumber: string;
  admissionId: string;
  admissionNumber: string;
  patientUhid: string;
  patientName: string;
  status: 'TRANSFERRED_FROM_IPD' | 'CODING_IN_PROGRESS' | 'CODED_IN_REVIEW' | 'SEALED_ARCHIVED';
  primaryIcd10Code: string;
  primaryIcd10Description: string;
  secondaryIcd10Codes: Array<{ code: string; description: string }>;
  cptProcedureCodes: Array<{ code: string; description: string }>;
  drgClassification: string;
  codedBy: string | null;
  codedAt: string | null;
  sealedBy: string | null;
  sealedAt: string | null;
  statutoryRetentionUntil: string | null;
  digitalSealSha256: string;
  physicalArchiveLocation: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

