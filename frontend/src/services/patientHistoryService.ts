// One patient history for the OPD consultation (patient-history plan, 17 Dec 2026; server: opd/patient_history.py).
// Everything this patient has had at the hospital, newest first (at most 500 entries): OPD visits, hospital stays,
// Emergency visits, operations, tests from every source, medicines dispensed, over-the-counter sales linked to the
// patient and OPD procedures. The doctor and their assistant read it (the assistant's read is logged); no amounts.
import api from './api';

export interface DischargeMedicine {
  medicineName?: string;
  dosage?: string;
  frequency?: string;
  duration?: string;
  instructions?: string;
}

export interface StaySummary {
  finalDiagnosis: string;
  course: string;
  procedures: string;
  investigations: string;
  condition: string;
  medicines: DischargeMedicine[];
  followUpDate: string | null;
  followUp: string;
  signed: boolean;
  signedBy: string;
  signedAt: string | null;
  writtenBy: string;
}

/** A hospital stay (the STAY entry's extra): the discharge summary only once the IPD doctor has signed it */
export interface PastStay {
  admissionId: string;
  admissionNumber: string;
  ward: string;
  consultant: string;
  admittedAt: string | null;
  dischargedAt: string | null;
  howLeftLabel: string;
  inHospital: boolean;
  days: number | null;
  diagnosis: string;
  summary: StaySummary | null;
  summaryPending: boolean;
}

export interface HistoryMedicineLine {
  name: string;
  dose?: string;
  frequency?: string;
  days?: number | null;
  quantity?: number;
  instruction?: string;
}

/** What an entry carries besides its headline; which fields are set depends on the kind */
export interface HistoryExtra extends Partial<PastStay> {
  // OPD_VISIT
  number?: string;
  chiefComplaint?: string;
  advice?: string;
  medicines?: HistoryMedicineLine[];
  // ED_VISIT
  edNumber?: string;
  triage?: string;
  disposition?: { kind: string; diagnosis: string; advice: string } | null;
  // SURGERY
  bookingNumber?: string;
  urgency?: string;
  anaesthesia?: string;
  postOpNotes?: string;
  // TEST (open the report with its kind and id)
  kind?: 'LAB' | 'RADIOLOGY';
  id?: string;
  source?: 'OPD' | 'IPD' | 'ED' | 'WALK_IN';
  admission?: string;
  canRead?: boolean;
  reviewed?: { by: string; at: string; note: string } | null;
  // MEDICINES and OTC
  orderNumber?: string;
  saleNumber?: string;
  rxNumber?: string;
  items?: HistoryMedicineLine[];
  // PROCEDURE
  route?: string;
  site?: string;
  note?: string;
}

export interface HistoryEntry {
  id: string;
  kind: 'OPD_VISIT' | 'STAY' | 'ED_VISIT' | 'SURGERY' | 'TEST' | 'MEDICINES' | 'OTC' | 'PROCEDURE';
  at: string;
  title: string;
  detail: string;
  by: string;
  place: string;
  status: string;
  extra: HistoryExtra;
  /** the group it belongs to: a clinic, General OPD, Hospital stays, Emergency, Operations, Pharmacy or Walk-in */
  department: string;
  /** the admission it happened in (shown only inside that stay), else null */
  stayId: string | null;
}

export const patientHistoryService = {
  forPatient: async (uhid: string): Promise<{ entries: HistoryEntry[]; more: boolean }> => {
    const d = (await api.get<{ entries: HistoryEntry[]; more: boolean }>(`/opd/patients/${encodeURIComponent(uhid)}/history/`)).data;
    return { entries: d.entries || [], more: !!d.more };
  },
};
