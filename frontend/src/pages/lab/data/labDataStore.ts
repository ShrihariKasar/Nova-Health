// Lab Department Data Store & Real-time State Service
// Implements 8-step specimen pipeline, analyzer telemetry, parameter reference ranges, and domain events.
import { patientJourneyService, SharedLabOrder } from '../../../services/patientJourneyService';
import { LabApi, labApiMode } from '../../../services/labService';

export type SpecimenStep =
  | 'ORDERED'
  | 'COLLECTED'
  | 'RECEIVED'
  | 'ACCESSIONED'
  | 'PROCESSING'
  | 'RESULT_ENTERED'
  | 'PENDING_REVIEW'
  | 'SIGNED_OFF';

export interface TestParameterResult {
  group: string;
  name: string;
  unit: string;
  low: number;
  high: number;
  criticalLow?: number;
  criticalHigh?: number;
  observedValue: number | null;
  previousValue?: number | null;
}

export interface LabQueueOrder {
  id: string;
  orderNumber: string; // e.g. "LAB-0142" or "LAB-2609-0142"
  specimenNumber: string; // e.g. "SPM-88213"
  patientName: string;
  age: number;
  gender: string;
  uhid: string; // e.g. "UHID-202609-00031"
  testName: string;
  testCode: string;
  category: string; // "Hematology" | "Biochemistry" | "Immunoassay"
  doctorName: string;
  location: string; // "OPD Room 101" | "IPD Ward 4B, Bed 12" | "ICU Bed 3"
  sampleType: string; // "EDTA whole blood" | "Serum · SST"
  priority: 'STAT' | 'Urgent' | 'Routine';
  stage: SpecimenStep;
  assignedTechnician?: string;
  analyzerId?: string;
  analyzerName?: string;
  isBlockedByDowntime?: boolean;
  blockedReason?: string;
  returnedForRetest?: boolean;
  retestReason?: string;
  returnedBy?: string;
  orderedAt: string;
  collectedAt?: string;
  receivedAt?: string;
  accessionedAt?: string;
  processingAt?: string;
  enteredAt?: string;
  signedOffAt?: string;
  signedOffBy?: string;
  isCritical?: boolean;
  criticalAcknowledgedAt?: string;
  criticalAcknowledgedBy?: string;
  isPaid?: boolean;
  billingStatus?: 'PAID' | 'UNPAID' | 'EXEMPT';
  billingAmount?: number;
  technicianNote?: string;
  /** Set when the lab rejects a sample (haemolysed, clotted…); a new sample must be collected. */
  sampleRejectedReason?: string;
  pathologistInterpretation?: string;
  relevantHistory?: string[];
  parameters: TestParameterResult[];
}

export interface AnalyzerItem {
  id: string;
  name: string;
  section: string;
  serial: string;
  status: 'Running' | 'Ready' | 'Maintenance' | 'Offline';
  queuedCount: number;
  lastQc: string;
  isQcDue?: boolean;
  reagentPercent: number;
  testsCovered: string;
  alertTitle?: string;
  alertBody?: string;
  serviceTicket?: string;
  engineerEta?: string;
  /** QC runs logged at the bench, newest first. */
  qcLog?: AnalyzerQcEntry[];
}

export interface AnalyzerQcEntry {
  id: string;
  time: string;
  level: string;
  lot: string;
  pass: boolean;
  by: string;
  note?: string;
}

export interface LabActivityItem {
  id: string;
  time: string;
  title: string;
  by: string;
  dotColor: string;
}

export interface AuditTrailItem {
  id: string;
  time: string;
  title: string;
  by: string;
  dot: string;
}

export interface SignedReportItem {
  id: string;
  reportNumber: string; // e.g. "RPT-2609-0418"
  orderNumber: string;
  patientName: string;
  age: number;
  gender: string;
  uhid: string;
  testName: string;
  testCode: string;
  section: string;
  doctorName: string;
  location: string;
  signedAt: string;
  flag: 'Critical' | 'Abnormal' | 'Normal';
  deliveryStatus: 'acknowledged' | 'pending' | 'sent';
  deliveryText: string;
  isAmended?: boolean;
  amendmentReason?: string;
  keyFindings: string;
  interpretation: string;
  auditTrail: AuditTrailItem[];
  /** Server reports only: tamper-evident signature, numbered addenda and the call-back record. */
  signature?: {
    hash: string;
    designation: string;
    version: number;
    amendments: { number: number; text: string; signedByName: string; signedAt: string }[];
  };
  callback?: {
    status: 'PENDING' | 'ACKNOWLEDGED';
    ackWindowMinutes: number;
    receivedByName: string;
    receivedByRole: string;
    readBackConfirmed: boolean;
    attempts: { at: string; outcome: string; note: string; byName: string | null }[];
  };
}

export interface CatalogRangeItem {
  name: string;
  unit: string;
  low: number;
  high: number;
  criticalLow?: number;
  criticalHigh?: number;
  draftHigh?: number;
  isDraftChanged?: boolean;
}

export interface CatalogTestItem {
  code: string;
  name: string;
  section: string;
  sampleType: string;
  container: string;
  paramsCount: number;
  tatTarget: string;
  tatStat: string;
  status: 'Active' | 'Draft' | 'Inactive';
  version: number;
  lastPublished: string;
  ranges: Record<'adultMale' | 'adultFemale' | 'child', CatalogRangeItem[]>;
  /** Range edits saved by the pathologist; not used for reporting until published. */
  draftRanges?: Record<'adultMale' | 'adultFemale' | 'child', CatalogRangeItem[]>;
  draftSavedBy?: string;
  recentQc: { level: string; meta: string; time: string; result: string; pass: boolean }[];
  /** Server catalog only: published / retired range versions, newest first. */
  versionHistory?: { version: number; status: string; publishedAt: string | null; publishedByName: string | null; notes: string }[];
}

const STORAGE_KEY_ORDERS = 'nh_lab_orders_v2';
const STORAGE_KEY_ANALYZERS = 'nh_lab_analyzers_v2';
const STORAGE_KEY_ACTIVITY = 'nh_lab_activity_v2';
const STORAGE_KEY_REPORTS = 'nh_lab_signed_reports_v2';
const STORAGE_KEY_CATALOG = 'nh_lab_catalog_v2';

const INITIAL_CBC_PARAMS: TestParameterResult[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

const INITIAL_RFT_PARAMS: TestParameterResult[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

const INITIAL_ORDERS: LabQueueOrder[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

const INITIAL_ANALYZERS: AnalyzerItem[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

const INITIAL_ACTIVITY: LabActivityItem[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

const INITIAL_SIGNED_REPORTS: SignedReportItem[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

const INITIAL_CATALOG: CatalogTestItem[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

// ==========================================
// Cross-Department OPD <-> Lab Adapter Utils
// ==========================================

export function mapTestNameToCode(testName: string): string {
  const t = (testName || '').toLowerCase();
  if (t.includes('cbc') || t.includes('blood count') || t.includes('hemogram')) return 'HEM-CBC-01';
  if (t.includes('rft') || t.includes('renal') || t.includes('kidney') || t.includes('urea') || t.includes('creatinine')) return 'BIO-RFT-01';
  if (t.includes('lft') || t.includes('liver') || t.includes('bilirubin')) return 'BIO-LFT-01';
  if (t.includes('electrolyte') || t.includes('sodium') || t.includes('potassium')) return 'BIO-ELE-01';
  if (t.includes('lipid') || t.includes('cholesterol')) return 'BIO-LIP-01';
  if (t.includes('a1c') || t.includes('glucose') || t.includes('sugar') || t.includes('diabetes')) return 'BIO-A1C-01';
  if (t.includes('troponin') || t.includes('cardiac')) return 'IMM-TRP-01';
  if (t.includes('thyroid') || t.includes('tsh') || t.includes('t3') || t.includes('t4')) return 'IMM-THY-01';
  if (t.includes('urine')) return 'CP-URN-01';
  if (t.includes('x-ray') || t.includes('scan') || t.includes('mri') || t.includes('ct') || t.includes('ultrasound')) return 'RAD-IMG-01';
  return 'LAB-GEN-01';
}

export function getDefaultParametersForTest(testName: string, category: string = 'Hematology'): TestParameterResult[] {
  const t = (testName || '').toLowerCase();
  if (t.includes('cbc') || t.includes('blood count') || t.includes('hemogram')) {
    return [
      { group: 'RED CELLS', name: 'Hemoglobin', unit: 'g/dL', low: 13, high: 17, criticalLow: 7.0, criticalHigh: 20.0, observedValue: null, previousValue: 13.5 },
      { group: 'RED CELLS', name: 'RBC count', unit: '×10⁶/µL', low: 4.5, high: 5.9, observedValue: null, previousValue: 4.7 },
      { group: 'RED CELLS', name: 'Hematocrit', unit: '%', low: 40, high: 50, criticalLow: 20, criticalHigh: 60, observedValue: null, previousValue: 42.0 },
      { group: 'RED CELLS', name: 'MCV', unit: 'fL', low: 80, high: 100, observedValue: null, previousValue: 86.0 },
      { group: 'WHITE CELLS', name: 'WBC count', unit: '×10³/µL', low: 4, high: 11, criticalLow: 2.0, criticalHigh: 30.0, observedValue: null, previousValue: 6.8 },
      { group: 'WHITE CELLS', name: 'Neutrophils', unit: '%', low: 40, high: 75, observedValue: null, previousValue: 60 },
      { group: 'WHITE CELLS', name: 'Lymphocytes', unit: '%', low: 20, high: 45, observedValue: null, previousValue: 30 },
      { group: 'PLATELETS', name: 'Platelet count', unit: '×10³/µL', low: 150, high: 410, criticalLow: 50, criticalHigh: 1000, observedValue: null, previousValue: 240 },
    ];
  }
  if (t.includes('rft') || t.includes('renal') || t.includes('kidney')) {
    return [
      { group: 'RENAL PANEL', name: 'Potassium', unit: 'mmol/L', low: 3.5, high: 5.1, criticalLow: 2.8, criticalHigh: 6.5, observedValue: null, previousValue: 4.2 },
      { group: 'RENAL PANEL', name: 'Creatinine', unit: 'mg/dL', low: 0.7, high: 1.3, criticalHigh: 4.0, observedValue: null, previousValue: 1.1 },
      { group: 'RENAL PANEL', name: 'Urea', unit: 'mg/dL', low: 17, high: 43, observedValue: null, previousValue: 32 },
      { group: 'RENAL PANEL', name: 'eGFR', unit: 'mL/min/1.73m²', low: 60, high: 120, criticalLow: 15, observedValue: null, previousValue: 88 },
      { group: 'ELECTROLYTES', name: 'Sodium', unit: 'mmol/L', low: 135, high: 145, criticalLow: 120, criticalHigh: 160, observedValue: null, previousValue: 139 },
      { group: 'ELECTROLYTES', name: 'Chloride', unit: 'mmol/L', low: 98, high: 107, observedValue: null, previousValue: 101 },
    ];
  }
  if (t.includes('electrolyte')) {
    return [
      { group: 'ELECTROLYTES', name: 'Sodium', unit: 'mmol/L', low: 135, high: 145, criticalLow: 120, criticalHigh: 160, observedValue: null, previousValue: 138 },
      { group: 'ELECTROLYTES', name: 'Potassium', unit: 'mmol/L', low: 3.5, high: 5.1, criticalLow: 2.8, criticalHigh: 6.5, observedValue: null, previousValue: 4.1 },
      { group: 'ELECTROLYTES', name: 'Chloride', unit: 'mmol/L', low: 98, high: 107, observedValue: null, previousValue: 100 },
      { group: 'ELECTROLYTES', name: 'Bicarbonate', unit: 'mmol/L', low: 22, high: 29, observedValue: null, previousValue: 24 },
    ];
  }
  if (t.includes('lft') || t.includes('liver')) {
    return [
      { group: 'LIVER PANEL', name: 'Total Bilirubin', unit: 'mg/dL', low: 0.2, high: 1.2, observedValue: null, previousValue: 0.8 },
      { group: 'LIVER PANEL', name: 'Direct Bilirubin', unit: 'mg/dL', low: 0.0, high: 0.3, observedValue: null, previousValue: 0.2 },
      { group: 'ENZYMES', name: 'SGOT (AST)', unit: 'U/L', low: 10, high: 40, criticalHigh: 300, observedValue: null, previousValue: 28 },
      { group: 'ENZYMES', name: 'SGPT (ALT)', unit: 'U/L', low: 7, high: 56, criticalHigh: 300, observedValue: null, previousValue: 31 },
      { group: 'ENZYMES', name: 'Alkaline Phosphatase', unit: 'U/L', low: 44, high: 147, observedValue: null, previousValue: 92 },
      { group: 'PROTEINS', name: 'Total Protein', unit: 'g/dL', low: 6.0, high: 8.3, observedValue: null, previousValue: 7.1 },
      { group: 'PROTEINS', name: 'Albumin', unit: 'g/dL', low: 3.5, high: 5.0, observedValue: null, previousValue: 4.2 },
    ];
  }
  if (t.includes('lipid') || t.includes('cholesterol')) {
    return [
      { group: 'LIPID PROFILE', name: 'Total Cholesterol', unit: 'mg/dL', low: 125, high: 200, observedValue: null, previousValue: 185 },
      { group: 'LIPID PROFILE', name: 'Triglycerides', unit: 'mg/dL', low: 50, high: 150, observedValue: null, previousValue: 130 },
      { group: 'LIPID PROFILE', name: 'HDL Cholesterol', unit: 'mg/dL', low: 40, high: 60, observedValue: null, previousValue: 48 },
      { group: 'LIPID PROFILE', name: 'LDL Cholesterol', unit: 'mg/dL', low: 60, high: 100, observedValue: null, previousValue: 95 },
    ];
  }
  if (t.includes('a1c') || t.includes('glucose') || t.includes('sugar')) {
    return [
      { group: 'GLYCEMIC CONTROL', name: 'Fasting Plasma Glucose', unit: 'mg/dL', low: 70, high: 99, criticalLow: 50, criticalHigh: 400, observedValue: null, previousValue: 92 },
      { group: 'GLYCEMIC CONTROL', name: 'HbA1c', unit: '%', low: 4.0, high: 5.6, criticalHigh: 12.0, observedValue: null, previousValue: 5.4 },
    ];
  }
  if (t.includes('troponin') || t.includes('cardiac')) {
    return [
      { group: 'CARDIAC MARKERS', name: 'Troponin I (hs)', unit: 'ng/L', low: 0, high: 52, criticalHigh: 100, observedValue: null, previousValue: 14 },
    ];
  }
  if (t.includes('thyroid') || t.includes('tsh')) {
    return [
      { group: 'THYROID PANEL', name: 'TSH', unit: 'µIU/mL', low: 0.4, high: 4.5, observedValue: null, previousValue: 2.1 },
      { group: 'THYROID PANEL', name: 'Free T3', unit: 'pg/mL', low: 2.0, high: 4.4, observedValue: null, previousValue: 3.1 },
      { group: 'THYROID PANEL', name: 'Free T4', unit: 'ng/dL', low: 0.8, high: 1.8, observedValue: null, previousValue: 1.2 },
    ];
  }
  if (t.includes('urine')) {
    return [
      { group: 'URINE ANALYSIS', name: 'Specific Gravity', unit: '', low: 1.005, high: 1.030, observedValue: null, previousValue: 1.015 },
      { group: 'URINE ANALYSIS', name: 'pH', unit: '', low: 4.5, high: 8.0, observedValue: null, previousValue: 6.0 },
      { group: 'MICROSCOPY', name: 'Pus Cells', unit: '/hpf', low: 0, high: 5, observedValue: null, previousValue: 2 },
      { group: 'MICROSCOPY', name: 'RBCs', unit: '/hpf', low: 0, high: 2, observedValue: null, previousValue: 0 },
    ];
  }
  return [
    { group: (category || 'INVESTIGATION').toUpperCase(), name: `${testName} Observation`, unit: 'units', low: 10, high: 50, observedValue: null },
  ];
}

export function mapSharedStageToWorkbench(stage: SharedLabOrder['stage']): SpecimenStep {
  switch (stage) {
    case 'ORDERED':
      return 'ORDERED';
    case 'COLLECTED':
    case 'SAMPLE_COLLECTED':
      return 'COLLECTED';
    case 'PROCESSING':
      return 'PROCESSING';
    case 'RESULT_ENTERED':
      return 'PENDING_REVIEW';
    case 'VALIDATED':
    case 'REPORT_GENERATED':
      return 'SIGNED_OFF';
    default:
      return 'ORDERED';
  }
}

export function mapWorkbenchStageToShared(stage: SpecimenStep): SharedLabOrder['stage'] {
  switch (stage) {
    case 'ORDERED':
      return 'ORDERED';
    case 'COLLECTED':
    case 'RECEIVED':
    case 'ACCESSIONED':
      return 'COLLECTED';
    case 'PROCESSING':
      return 'PROCESSING';
    case 'RESULT_ENTERED':
    case 'PENDING_REVIEW':
      return 'RESULT_ENTERED';
    case 'SIGNED_OFF':
      return 'REPORT_GENERATED';
    default:
      return 'ORDERED';
  }
}

export function convertSharedToWorkbench(shared: SharedLabOrder): LabQueueOrder {
  let params: TestParameterResult[] = [];
  if (shared.parameters && shared.parameters.length > 0) {
    params = shared.parameters.map((p) => {
      let low = 0;
      let high = 100;
      if (p.referenceRange) {
        const parts = p.referenceRange.replace(/[<>]/g, '').split('-').map((s) => parseFloat(s.trim()));
        if (parts.length >= 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
          low = parts[0];
          high = parts[1];
        } else if (parts.length === 1 && !isNaN(parts[0])) {
          high = parts[0];
        }
      }
      const obsNum = p.observedValue && !isNaN(parseFloat(p.observedValue)) ? parseFloat(p.observedValue) : null;
      return {
        group: (shared.category || 'INVESTIGATION').toUpperCase(),
        name: p.paramName,
        unit: p.unit || '',
        low,
        high,
        criticalLow: p.isCritical ? low * 0.7 : undefined,
        criticalHigh: p.isCritical ? high * 1.3 : undefined,
        observedValue: obsNum,
      };
    });
  } else {
    params = getDefaultParametersForTest(shared.testName, shared.category);
  }

  const priorityMapped: 'STAT' | 'Urgent' | 'Routine' =
    shared.priority === 'STAT' ? 'STAT' : shared.priority === 'URGENT' ? 'Urgent' : 'Routine';

  return {
    id: shared.id,
    orderNumber: shared.orderNo || `LAB-${shared.id.slice(-4)}`,
    specimenNumber: shared.barcode || `SPM-${Math.floor(10000 + Math.random() * 90000)}`,
    patientName: shared.patientName,
    age: shared.age || 35,
    gender: shared.gender === 'FEMALE' ? 'F' : shared.gender === 'MALE' ? 'M' : 'Other',
    uhid: shared.uhid,
    testName: shared.testName,
    testCode: mapTestNameToCode(shared.testName),
    category: shared.category || 'Hematology',
    doctorName: shared.doctor || 'OPD Attending Physician',
    location: 'OPD Consultation Room',
    sampleType: shared.sampleType || 'Venous Blood',
    priority: priorityMapped,
    stage: mapSharedStageToWorkbench(shared.stage),
    orderedAt: shared.collectedAt || 'Today',
    collectedAt: shared.stage !== 'ORDERED' ? shared.collectedAt : undefined,
    isCritical: Boolean(shared.isFlaggedCritical),
    parameters: params,
    technicianNote: shared.technicianNote || '',
    pathologistInterpretation: shared.pathologistRemarks || '',
    relevantHistory: ['OPD Consultation Referral', `Priority: ${priorityMapped}`],
  };
}

/** "34y M" — or just the sex / "Age not recorded" when the server has no date of birth. */
export const ageSex = (age: number, gender: string) => [age > 0 ? `${age}y` : '', gender].filter(Boolean).join(' ') || 'Age not recorded';

export class LabDataStore {
  // Orders
  static getOrders(): LabQueueOrder[] {
    if (labApiMode()) return LabApi.queueOrders();
    let workbenchOrders: LabQueueOrder[] = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEY_ORDERS);
      if (raw) {
        workbenchOrders = JSON.parse(raw);
      } else {
        workbenchOrders = INITIAL_ORDERS;
        localStorage.setItem(STORAGE_KEY_ORDERS, JSON.stringify(INITIAL_ORDERS));
      }
    } catch {
      workbenchOrders = INITIAL_ORDERS;
    }

    // Hydrate from patientJourneyService (OPD Doctor orders)
    try {
      const sharedOrders = patientJourneyService.getLabOrders();
      let hasNewSync = false;

      sharedOrders.forEach((shared) => {
        const existingIdx = workbenchOrders.findIndex(
          (o) => o.id === shared.id || o.orderNumber === shared.orderNo
        );

        if (existingIdx === -1) {
          // Brand new order from OPD doctor: prepend to lab workbench
          const converted = convertSharedToWorkbench(shared);
          workbenchOrders.unshift(converted);
          hasNewSync = true;
        } else {
          // Existing order: sync external stage updates if updated by Nurse phlebotomy
          const existing = workbenchOrders[existingIdx];
          const mappedStage = mapSharedStageToWorkbench(shared.stage);
          if (shared.stage === 'COLLECTED' && existing.stage === 'ORDERED') {
            existing.stage = 'COLLECTED';
            existing.collectedAt = shared.collectedAt || existing.collectedAt || 'Today';
            hasNewSync = true;
          }
        }
      });

      if (hasNewSync) {
        localStorage.setItem(STORAGE_KEY_ORDERS, JSON.stringify(workbenchOrders));
      }
    } catch (err) {
      console.error('Error hydrating LabQueueOrders from patientJourneyService:', err);
    }

    return workbenchOrders;
  }

  static saveOrders(orders: LabQueueOrder[]) {
    try {
      localStorage.setItem(STORAGE_KEY_ORDERS, JSON.stringify(orders));
      window.dispatchEvent(new Event('nh_lab_sync'));
      window.dispatchEvent(new Event('nh_data_sync'));
    } catch {}
  }

  static getOrderById(id: string): LabQueueOrder | undefined {
    return this.getOrders().find((o) => o.id === id || o.orderNumber === id);
  }

  static updateOrder(orderId: string, updates: Partial<LabQueueOrder>): LabQueueOrder | undefined {
    if (labApiMode()) {
      // Only the pathologist's draft interpretation is edited directly; every other change has its own action
      if (updates.pathologistInterpretation !== undefined) void LabApi.saveInterpretation(orderId, updates.pathologistInterpretation);
      return this.getOrderById(orderId);
    }
    const orders = this.getOrders();
    const idx = orders.findIndex((o) => o.id === orderId || o.orderNumber === orderId);
    if (idx === -1) return undefined;

    const updated = { ...orders[idx], ...updates };
    orders[idx] = updated;
    this.saveOrders(orders);

    // Sync back to patientJourneyService (so OPD Doctor & Nurse see updated results & stage)
    try {
      const sharedList = patientJourneyService.getLabOrders();
      const matchingShared = sharedList.find(
        (s) => s.id === orderId || s.orderNo === orderId || s.orderNo === updated.orderNumber
      );

      if (matchingShared) {
        const mappedStage = mapWorkbenchStageToShared(updated.stage);
        const mappedParams = (updated.parameters || []).map((p) => {
          const isCrit =
            (p.criticalLow !== undefined && p.observedValue !== null && p.observedValue < p.criticalLow) ||
            (p.criticalHigh !== undefined && p.observedValue !== null && p.observedValue > p.criticalHigh);
          const isAbn =
            isCrit ||
            (p.observedValue !== null && (p.observedValue < p.low || p.observedValue > p.high));
          return {
            paramName: p.name,
            observedValue: p.observedValue !== null && p.observedValue !== undefined ? String(p.observedValue) : '—',
            referenceRange: `${p.low} - ${p.high}`,
            unit: p.unit,
            isAbnormal: isAbn,
            isCritical: isCrit,
            flag: isCrit ? 'CRITICAL' : isAbn ? 'ABNORMAL' : undefined,
          };
        });

        patientJourneyService.updateLabOrder(matchingShared.id, {
          stage: mappedStage,
          parameters: mappedParams.length > 0 ? mappedParams : matchingShared.parameters,
          isFlaggedCritical: Boolean(updated.isCritical),
          isFlaggedAbnormal: Boolean(
            updated.isCritical ||
              (updated.parameters &&
                updated.parameters.some((p) => p.observedValue !== null && (p.observedValue < p.low || p.observedValue > p.high)))
          ),
          technicianNote: updated.technicianNote || matchingShared.technicianNote,
          pathologistRemarks: updated.pathologistInterpretation || matchingShared.pathologistRemarks,
          approvedBy:
            updated.signedOffBy ||
            (updated.stage === 'SIGNED_OFF' ? 'Pathologist' : matchingShared.approvedBy),
          approvedAt:
            updated.signedOffAt ||
            (updated.stage === 'SIGNED_OFF'
              ? new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              : matchingShared.approvedAt),
          collectedAt: updated.collectedAt || matchingShared.collectedAt,
        });
      }
    } catch (err) {
      console.error('Error synchronizing lab update back to patientJourneyService:', err);
    }

    return updated;
  }

  // Analyzers
  static getAnalyzers(): AnalyzerItem[] {
    if (labApiMode()) return LabApi.analyzers();
    try {
      const raw = localStorage.getItem(STORAGE_KEY_ANALYZERS);
      if (raw) return JSON.parse(raw);
    } catch {}
    this.saveAnalyzers(INITIAL_ANALYZERS);
    return INITIAL_ANALYZERS;
  }

  static saveAnalyzers(analyzers: AnalyzerItem[]) {
    if (labApiMode()) {
      LabApi.unsupported('Registering or editing analyzers moves to the server with Lab Admin (Phase 4); this change was not saved.');
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY_ANALYZERS, JSON.stringify(analyzers));
      window.dispatchEvent(new Event('nh_lab_sync'));
    } catch {}
  }

  static updateAnalyzerStatus(analyzerId: string, status: AnalyzerItem['status']) {
    const analyzers = this.getAnalyzers();
    const idx = analyzers.findIndex((a) => a.id === analyzerId);
    if (idx === -1) return;

    analyzers[idx].status = status;
    this.saveAnalyzers(analyzers);

    const orders = this.getOrders();
    const isOffline = status === 'Offline';
    const updatedOrders = orders.map((o) => {
      if (o.analyzerId === analyzerId) {
        return {
          ...o,
          isBlockedByDowntime: isOffline,
          blockedReason: isOffline ? `${analyzers[idx].name} is offline` : undefined,
        };
      }
      return o;
    });
    this.saveOrders(updatedOrders);
  }

  // Technician bench actions
  private static now() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  /** Returns false when collection is blocked (bill not settled). */
  static collectSample(orderId: string, by: string): boolean {
    if (labApiMode()) {
      const o = this.getOrderById(orderId);
      if (!o || o.billingStatus === 'UNPAID') return false;
      void LabApi.collect(o.id);
      return true;
    }
    const o = this.getOrderById(orderId);
    if (!o || o.billingStatus === 'UNPAID' || o.isPaid === false) return false;
    this.updateOrder(o.id, { stage: 'COLLECTED', collectedAt: this.now(), sampleRejectedReason: undefined });
    this.addActivity(`Sample collected · ${o.patientName} (${o.testName})`, by);
    return true;
  }

  static receiveSample(orderId: string, by: string) {
    if (labApiMode()) {
      void LabApi.receive(orderId);
      return;
    }
    const o = this.getOrderById(orderId);
    if (!o) return;
    this.updateOrder(o.id, { stage: 'RECEIVED', receivedAt: this.now() });
    this.addActivity(`Sample received in lab · ${o.specimenNumber} (${o.patientName})`, by);
  }

  static rejectSample(orderId: string, reason: string, by: string) {
    if (labApiMode()) {
      void LabApi.reject(orderId, reason);
      return;
    }
    const o = this.getOrderById(orderId);
    if (!o) return;
    this.updateOrder(o.id, { stage: 'ORDERED', collectedAt: undefined, receivedAt: undefined, sampleRejectedReason: reason });
    this.addActivity(`Sample rejected · ${o.patientName} (${o.testName}): ${reason}. Recollection needed`, by, '#B45309');
  }

  private static bumpQueue(analyzerId: string | undefined, delta: number) {
    if (!analyzerId) return;
    const analyzers = this.getAnalyzers();
    const a = analyzers.find((x) => x.id === analyzerId);
    if (!a) return;
    a.queuedCount = Math.max(0, a.queuedCount + delta);
    this.saveAnalyzers(analyzers);
  }

  static loadOnAnalyzer(orderId: string, analyzerId: string, by: string) {
    if (labApiMode()) {
      // The server checks the analyzer is up and in QC control, and counts its queue
      void LabApi.startAnalysis(orderId, analyzerId);
      return;
    }
    const o = this.getOrderById(orderId);
    const a = this.getAnalyzers().find((x) => x.id === analyzerId);
    if (!o || !a) return;
    if (o.stage === 'PROCESSING' && o.analyzerId && o.analyzerId !== analyzerId) this.bumpQueue(o.analyzerId, -1);
    this.updateOrder(o.id, {
      stage: 'PROCESSING',
      processingAt: this.now(),
      analyzerId: a.id,
      analyzerName: a.name,
      assignedTechnician: by,
      isBlockedByDowntime: false,
      blockedReason: undefined,
    });
    this.bumpQueue(a.id, 1);
    this.addActivity(`${o.testName} for ${o.patientName} loaded on ${a.name}`, by);
  }

  static saveResultDraft(orderId: string, parameters: TestParameterResult[], technicianNote: string) {
    if (labApiMode()) {
      void LabApi.saveResults(orderId, parameters, technicianNote, false);
      return;
    }
    this.updateOrder(orderId, { parameters, technicianNote });
  }

  static submitResults(orderId: string, parameters: TestParameterResult[], technicianNote: string, by: string) {
    if (labApiMode()) {
      void LabApi.saveResults(orderId, parameters, technicianNote, true);
      return;
    }
    const o = this.getOrderById(orderId);
    if (!o) return;
    const isCrit = parameters.some((p) => {
      const v = p.observedValue;
      return v !== null && ((p.criticalLow !== undefined && v < p.criticalLow) || (p.criticalHigh !== undefined && v > p.criticalHigh));
    });
    this.updateOrder(o.id, { stage: 'PENDING_REVIEW', enteredAt: this.now(), parameters, technicianNote, isCritical: isCrit, assignedTechnician: by });
    this.bumpQueue(o.analyzerId, -1);
    this.addActivity(`${o.testName} for ${o.patientName} sent for pathologist review${isCrit ? ' · CRITICAL' : ''}`, by, isCrit ? '#DC2626' : '#2563EB');
  }

  static logQc(analyzerId: string, entry: Omit<AnalyzerQcEntry, 'id' | 'time'>) {
    if (labApiMode()) {
      void LabApi.logQc(analyzerId, { level: entry.level, lot: entry.lot, pass: entry.pass, note: entry.note });
      return;
    }
    const analyzers = this.getAnalyzers();
    const a = analyzers.find((x) => x.id === analyzerId);
    if (!a) return;
    const time = this.now();
    a.qcLog = [{ ...entry, id: `qc-${Date.now()}`, time }, ...(a.qcLog || [])].slice(0, 20);
    a.lastQc = `${time} ${entry.pass ? '✓' : '✗'}`;
    a.isQcDue = !entry.pass;
    if (!entry.pass) {
      a.alertTitle = `QC failed · ${entry.level}`;
      a.alertBody = entry.note || 'Hold patient results on this analyzer until QC passes.';
    } else if (a.alertTitle?.startsWith('QC failed')) {
      a.alertTitle = undefined;
      a.alertBody = undefined;
    }
    this.saveAnalyzers(analyzers);
    this.addActivity(`${a.name} QC ${entry.pass ? 'passed' : 'FAILED'} · ${entry.level}`, entry.by, entry.pass ? '#16A34A' : '#DC2626');
  }

  static reportFault(analyzerId: string, description: string, by: string) {
    if (labApiMode()) {
      void LabApi.reportFault(analyzerId, description);
      return;
    }
    const analyzers = this.getAnalyzers();
    const a = analyzers.find((x) => x.id === analyzerId);
    if (!a) return;
    a.alertTitle = 'Fault reported at the bench';
    a.alertBody = `${description} · ${by}, ${this.now()}`;
    this.saveAnalyzers(analyzers);
    this.updateAnalyzerStatus(analyzerId, 'Offline');
    this.addActivity(`Fault reported on ${a.name}: ${description}`, by, '#DC2626');
  }

  /** Back in service after a fault; QC must pass before patient samples run again. */
  static returnToService(analyzerId: string, by: string) {
    if (labApiMode()) {
      void LabApi.returnToService(analyzerId);
      return;
    }
    const analyzers = this.getAnalyzers();
    const a = analyzers.find((x) => x.id === analyzerId);
    if (!a) return;
    a.isQcDue = true;
    a.lastQc = 'Due now';
    a.alertTitle = undefined;
    a.alertBody = undefined;
    this.saveAnalyzers(analyzers);
    this.updateAnalyzerStatus(analyzerId, 'Ready');
    this.addActivity(`${a.name} returned to service · QC required`, by, '#F59E0B');
  }

  // Activity Log
  static getActivity(): LabActivityItem[] {
    if (labApiMode()) return [];   // L1: this log is the signed-out demo's only; signed in, nothing writes it
    try {
      const raw = localStorage.getItem(STORAGE_KEY_ACTIVITY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return INITIAL_ACTIVITY;
  }

  static addActivity(title: string, by: string, dotColor: string = '#2563EB') {
    const list = this.getActivity();
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const newItem: LabActivityItem = {
      id: `act-${Date.now()}`,
      time: timeStr,
      title,
      by,
      dotColor,
    };
    const updated = [newItem, ...list].slice(0, 15);
    localStorage.setItem(STORAGE_KEY_ACTIVITY, JSON.stringify(updated));
    window.dispatchEvent(new Event('nh_lab_sync'));
  }

  // Signed Reports
  static getSignedReports(): SignedReportItem[] {
    if (labApiMode()) return LabApi.signedReports();
    try {
      const raw = localStorage.getItem(STORAGE_KEY_REPORTS);
      if (raw) return JSON.parse(raw);
    } catch {}
    this.saveSignedReports(INITIAL_SIGNED_REPORTS);
    return INITIAL_SIGNED_REPORTS;
  }

  static saveSignedReports(reports: SignedReportItem[]) {
    try {
      localStorage.setItem(STORAGE_KEY_REPORTS, JSON.stringify(reports));
      window.dispatchEvent(new Event('nh_lab_sync'));
    } catch {}
  }

  // Pathologist Domain Actions
  static signOffOrder(orderId: string, interpretation: string, signedBy: string = 'Pathologist'): SignedReportItem | undefined {
    if (labApiMode()) {
      void LabApi.signOff(orderId, interpretation);
      return undefined;
    }
    const order = this.getOrderById(orderId);
    if (!order) return undefined;

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const reportNo = `RPT-${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, '0')}-${Math.floor(1000 + Math.random() * 9000)}`;

    const isCrit = order.isCritical || order.parameters.some((p) => {
      const v = p.observedValue;
      if (v === null) return false;
      return (p.criticalLow !== undefined && v < p.criticalLow) || (p.criticalHigh !== undefined && v > p.criticalHigh);
    });

    const isAbnormal = isCrit || order.parameters.some((p) => {
      const v = p.observedValue;
      if (v === null) return false;
      return v < p.low || v > p.high;
    });

    const flag: 'Critical' | 'Abnormal' | 'Normal' = isCrit ? 'Critical' : isAbnormal ? 'Abnormal' : 'Normal';

    // 1. Update Order in Queue
    this.updateOrder(orderId, {
      stage: 'SIGNED_OFF',
      signedOffAt: timeStr,
      signedOffBy: signedBy,
      pathologistInterpretation: interpretation,
    });

    // 2. Create Signed Report
    const keyFindings = order.parameters
      .filter((p) => p.observedValue !== null && (p.observedValue < p.low || p.observedValue > p.high))
      .map((p) => `${p.name} ${p.observedValue} ${p.unit}`)
      .join(' · ') || 'All parameters within reference range.';

    const newReport: SignedReportItem = {
      id: `rpt-${Date.now()}`,
      reportNumber: reportNo,
      orderNumber: order.orderNumber,
      patientName: order.patientName,
      age: order.age,
      gender: order.gender,
      uhid: order.uhid,
      testName: order.testName,
      testCode: order.testCode,
      section: order.category,
      doctorName: order.doctorName,
      location: order.location,
      signedAt: `Today ${timeStr}`,
      flag,
      deliveryStatus: isCrit ? 'pending' : 'sent',
      deliveryText: isCrit ? 'Awaiting acknowledgment' : `Sent to ${order.doctorName}`,
      keyFindings,
      interpretation,
      auditTrail: [
        { id: '1', time: order.orderedAt || '—', title: 'Ordered', by: `${order.doctorName} · ${order.location}`, dot: '#9CA3AF' },
        { id: '2', time: order.collectedAt || '—', title: `Sample collected · ${order.specimenNumber}`, by: 'Phlebotomy team', dot: '#9CA3AF' },
        { id: '3', time: order.enteredAt || timeStr, title: 'Result entered', by: `${order.assignedTechnician || 'Technician'} · ${order.analyzerName || 'Analyzer'}`, dot: '#9CA3AF' },
        { id: '4', time: timeStr, title: 'Approved & signed off', by: `${signedBy} · digital signature`, dot: '#2563EB' },
        ...(isCrit ? [{ id: '4b', time: timeStr, title: `Critical alert sent to ${order.doctorName}`, by: `${signedBy} · awaiting read-back`, dot: '#DC2626' }] : []),
        { id: '5', time: timeStr, title: 'Billing line item', by: 'Auto · Hospital tariff master', dot: '#9CA3AF' },
      ],
    };

    const reports = this.getSignedReports();
    this.saveSignedReports([newReport, ...reports]);

    // 3. Fire cross-module domain event
    this.addActivity(`${order.testName} signed off for ${order.patientName} (${reportNo})`, signedBy, isCrit ? '#DC2626' : '#2563EB');
    window.dispatchEvent(new CustomEvent('nh_lab_signoff', { detail: newReport }));

    return newReport;
  }

  static requestRetest(orderId: string, reason: string, returnedBy: string = 'Pathologist') {
    if (labApiMode()) {
      void LabApi.retest(orderId, reason);
      return;
    }
    const order = this.getOrderById(orderId);
    if (!order) return;

    this.updateOrder(orderId, {
      stage: 'PROCESSING',
      returnedForRetest: true,
      retestReason: reason,
      returnedBy,
    });

    this.addActivity(`Re-test requested for ${order.patientName} (${order.testName}): ${reason}`, returnedBy, '#B45309');
  }

  static flagCritical(orderId: string, interpretation: string, flaggedBy: string = 'Pathologist') {
    if (labApiMode()) {
      // The server marks the order critical from the entered results and opens the call-back
      void LabApi.signOff(orderId, interpretation);
      return;
    }
    const order = this.getOrderById(orderId);
    if (!order) return;

    this.updateOrder(orderId, {
      isCritical: true,
      pathologistInterpretation: interpretation,
    });

    this.signOffOrder(orderId, interpretation, flaggedBy);
    this.addActivity(`URGENT CRITICAL ALERT: ${order.testName} for ${order.patientName} flagged critical`, flaggedBy, '#DC2626');
  }

  static issueAmendment(reportId: string, amendmentNote: string, by: string = 'Pathologist'): SignedReportItem | undefined {
    if (labApiMode()) {
      void LabApi.amend(reportId, amendmentNote);
      return undefined;
    }
    const reports = this.getSignedReports();
    const idx = reports.findIndex((r) => r.id === reportId || r.reportNumber === reportId);
    if (idx === -1) return undefined;

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const original = reports[idx];

    const updated: SignedReportItem = {
      ...original,
      isAmended: true,
      amendmentReason: amendmentNote,
      auditTrail: [
        ...original.auditTrail,
        {
          id: `a-${Date.now()}`,
          time: timeStr,
          title: `Amended · ${amendmentNote}`,
          by,
          dot: '#F59E0B',
        },
      ],
    };

    reports[idx] = updated;
    this.saveSignedReports(reports);
    this.addActivity(`Report ${original.reportNumber} amended: ${amendmentNote}`, by, '#F59E0B');
    return updated;
  }

  // Test Catalog
  static getCatalog(): CatalogTestItem[] {
    if (labApiMode()) return LabApi.catalog();
    try {
      const raw = localStorage.getItem(STORAGE_KEY_CATALOG);
      if (raw) return JSON.parse(raw);
    } catch {}
    this.saveCatalog(INITIAL_CATALOG);
    return INITIAL_CATALOG;
  }

  static saveCatalog(catalog: CatalogTestItem[]) {
    try {
      localStorage.setItem(STORAGE_KEY_CATALOG, JSON.stringify(catalog));
      window.dispatchEvent(new Event('nh_lab_sync'));
    } catch {}
  }

  static publishRangeChanges(code: string, by: string = 'Pathologist') {
    if (labApiMode()) {
      void LabApi.publishRanges(code);
      return;
    }
    const catalog = this.getCatalog();
    const idx = catalog.findIndex((t) => t.code === code);
    if (idx === -1) return;

    const test = catalog[idx];
    const now = new Date();
    const dateStr = `${String(now.getDate()).padStart(2, '0')} ${now.toLocaleString('en-GB', { month: 'short' })} ${now.getFullYear()}`;

    // Apply saved draft ranges (or legacy per-row draftHigh edits) to the published ranges
    const source = test.draftRanges || test.ranges;
    const updatedRanges = { ...source };
    (Object.keys(updatedRanges) as (keyof CatalogTestItem['ranges'])[]).forEach((key) => {
      updatedRanges[key] = updatedRanges[key].map((r) => {
        const { draftHigh, isDraftChanged, ...rest } = r;
        void isDraftChanged;
        return draftHigh !== undefined ? { ...rest, high: draftHigh } : rest;
      });
    });

    catalog[idx] = {
      ...test,
      status: 'Active',
      version: test.version + 1,
      lastPublished: dateStr,
      ranges: updatedRanges,
      paramsCount: Math.max(test.paramsCount, updatedRanges.adultMale.length),
      draftRanges: undefined,
      draftSavedBy: undefined,
    };

    this.saveCatalog(catalog);
    this.addActivity(`${test.name} reference ranges published (v${test.version + 1})`, by, '#2563EB');
  }

  static saveRangeDraft(code: string, ranges: CatalogTestItem['ranges'], by: string) {
    if (labApiMode()) {
      void LabApi.saveRangeDraft(code, ranges);
      return;
    }
    const catalog = this.getCatalog();
    const idx = catalog.findIndex((t) => t.code === code);
    if (idx === -1) return;
    catalog[idx] = { ...catalog[idx], draftRanges: ranges, draftSavedBy: by, status: 'Draft' };
    this.saveCatalog(catalog);
    this.addActivity(`${catalog[idx].name} range changes saved as draft`, by, '#F59E0B');
  }

  static discardRangeDraft(code: string, by: string) {
    if (labApiMode()) {
      void LabApi.discardRangeDraft(code);
      return;
    }
    const catalog = this.getCatalog();
    const idx = catalog.findIndex((t) => t.code === code);
    if (idx === -1) return;
    const test = catalog[idx];
    const clean = { ...test.ranges };
    (Object.keys(clean) as (keyof CatalogTestItem['ranges'])[]).forEach((key) => {
      clean[key] = clean[key].map((r) => {
        const rest = { ...r };
        delete rest.draftHigh;
        delete rest.isDraftChanged;
        return rest;
      });
    });
    catalog[idx] = { ...test, ranges: clean, draftRanges: undefined, draftSavedBy: undefined, status: test.version > 0 ? 'Active' : 'Draft' };
    this.saveCatalog(catalog);
    this.addActivity(`${test.name} draft range changes discarded`, by, '#9CA3AF');
  }

  static addCatalogTest(test: CatalogTestItem, by: string): boolean {
    if (labApiMode()) {
      if (LabApi.catalog().some((t) => t.code.toUpperCase() === test.code.toUpperCase())) return false;
      void LabApi.createTest(test);
      return true;
    }
    const catalog = this.getCatalog();
    if (catalog.some((t) => t.code.toUpperCase() === test.code.toUpperCase())) return false;
    this.saveCatalog([test, ...catalog]);
    this.addActivity(`${test.name} (${test.code}) added to the test catalog as a draft`, by, '#2563EB');
    return true;
  }

  // Critical result call-back (read-back acknowledgement by the receiving clinician)
  static acknowledgeCritical(reportId: string, receivedBy: string, receiverRole: string, by: string): SignedReportItem | undefined {
    if (labApiMode()) {
      void LabApi.acknowledgeCritical(reportId, `${receivedBy} (${receiverRole}) · read back`, { name: receivedBy, role: receiverRole });
      return undefined;
    }
    const reports = this.getSignedReports();
    const idx = reports.findIndex((r) => r.id === reportId);
    if (idx === -1) return undefined;
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const original = reports[idx];
    const updated: SignedReportItem = {
      ...original,
      deliveryStatus: 'acknowledged',
      deliveryText: `Acknowledged ${timeStr} · ${receivedBy}`,
      auditTrail: [
        ...original.auditTrail,
        { id: `ack-${Date.now()}`, time: timeStr, title: 'Critical acknowledged · read-back confirmed', by: `${receivedBy} (${receiverRole}) · recorded by ${by}`, dot: '#16A34A' },
      ],
    };
    reports[idx] = updated;
    this.saveSignedReports(reports);

    const order = this.getOrders().find((o) => o.orderNumber === original.orderNumber);
    if (order) this.updateOrder(order.id, { criticalAcknowledgedAt: timeStr, criticalAcknowledgedBy: receivedBy });

    this.addActivity(`Critical ${original.testName} for ${original.patientName} acknowledged by ${receivedBy}`, by, '#16A34A');
    return updated;
  }

  static logCallAttempt(reportId: string, note: string, by: string) {
    if (labApiMode()) {
      void LabApi.logCall(reportId, note);
      return;
    }
    const reports = this.getSignedReports();
    const idx = reports.findIndex((r) => r.id === reportId);
    if (idx === -1) return;
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    reports[idx] = {
      ...reports[idx],
      auditTrail: [...reports[idx].auditTrail, { id: `call-${Date.now()}`, time: timeStr, title: `Call attempt · ${note}`, by, dot: '#F59E0B' }],
    };
    this.saveSignedReports(reports);
  }
}

export default LabDataStore;
