// Emergency Department API (backend apps/emergency, emergency plan phases 1–8). The server already answers in the UI
// shape (camelCase); this file only types it and names the calls.
import api from './api';

export type TriageCategory = 'IMMEDIATE' | 'VERY_URGENT' | 'URGENT' | 'STANDARD' | 'NON_URGENT';
export type ArrivalMode = 'WALK_IN' | 'AMBULANCE' | 'POLICE' | 'REFERRED' | 'OPD_TRANSFER' | 'BROUGHT_DEAD';
export type VisitState = 'ARRIVED' | 'TRIAGED' | 'UNDER_TREATMENT' | 'OBSERVATION' | 'DISPOSITION_DECIDED' | 'BROUGHT_DEAD' | 'CLOSED';
export type BayType = 'RESUS' | 'MAJORS' | 'MINORS' | 'OBSERVATION' | 'ISOLATION';
export type BedStatus = 'AVAILABLE' | 'OCCUPIED' | 'CLEANING' | 'OUT_OF_SERVICE';

export interface EdTimers {
  sinceArrival: number | null;
  flag: 'ok' | 'amber' | 'red';
  waitingFor: 'triage' | 'doctor' | null;
  doctorDueIn?: number;
}

export interface EdVisit {
  id: string;
  edNumber: string;
  state: VisitState;
  arrivalMode: ArrivalMode;
  arrivedAt: string;
  triagedAt: string | null;
  seenAt: string | null;
  patient: { id: string; uhid: string; name: string; gender: string; dateOfBirth: string; isTemporary: boolean; allergies: string[] };
  chiefComplaint: string;
  triageCategory: TriageCategory | null;
  isMlc: boolean;
  bed: { id: string; code: string } | null;
  doctor: string | null;
  doctorId: string | null;
  ambulance: { provider: string; vehicle: string; handover: string } | null;
  referredFrom: string;
  attendant: { name: string; phone: string };
  timers: EdTimers;
  tasks: number;          // open nurse tasks (orders not yet done)
  cosignPending: number;  // verbal orders not yet co-signed
  critical: number;       // signed critical lab results not yet acknowledged
  disposition: EdDisposition | null;
  mlc: { number: string | null; intimated: boolean } | null;
  mciTag: string | null;  // mass-casualty tag number
}

export interface EdMci {
  id: string; code: string; title: string; expected: number | null; startedAt: string; startedBy: string; endedAt: string | null;
  registered: number; untriaged: number; byTriage: Partial<Record<TriageCategory, number>>; stillInEd: number;
}
export interface EdDivert { reason: string; since: string; by: string }

export type BillStatus = 'OPEN' | 'OUTSTANDING' | 'SETTLED' | 'TO_IPD' | 'NO_CHARGES';
export type Tender = 'CASH' | 'CARD' | 'UPI' | 'NETBANKING' | 'CHEQUE' | 'DEPOSIT_DEDUCTION';
export type WaiverKind = 'MLC' | 'SCHEME' | 'CHARITY' | 'STAFF';
export interface EdBillTotals { gross: string; pending: string; billed: string; paid: string; due: string; depositHeld: string }

export interface EdBill {
  visitId: string; edNumber: string; state: VisitState; status: BillStatus;
  patient: { name: string; uhid: string };
  lines: { id: string; department: string; name: string; code: string; amount: string; status: string; invoice: string | null; at: string }[];
  orders: { id: string; name: string; kind: OrderKind; status: string; amount: string | null; note: string }[];
  invoices: { id: string; number: string; total: string; discount: string; paid: string; balance: string; status: string }[];
  deposits: { number: string; amount: string; available: string; tender: string; at: string }[];
  waivers: { id: string; number: string; status: string; amount: string; reason: string; used: boolean }[];
  totals: EdBillTotals;
}
export type EdBillRow = Pick<EdBill, 'visitId' | 'edNumber' | 'state' | 'status' | 'patient' | 'totals'>;

export type IncidentType = 'RTA' | 'ASSAULT' | 'BURNS' | 'POISONING' | 'FALL' | 'SEXUAL_ASSAULT' | 'SELF_HARM' | 'BROUGHT_DEAD' | 'OTHER';
export interface EdLegal {
  mlcNumber: string; incidentType: IncidentType; incidentLabel: string; incidentAt: string | null; incidentLocation: string;
  broughtByName: string; broughtByPhone: string; injuryNature: string; evidenceSealed: boolean; evidenceDescription: string;
  policeStation: string; officer: string; intimatedAt: string | null; intimatedBy: string | null; openedAt: string; openedBy: string;
}
export interface EdKpis {
  from: string; to: string; arrivals: number; broughtDead: number; byTriage: Record<TriageCategory, number>; byMode: Record<string, number>;
  doorToTriage: number | null; doorToDoctor: number | null; doorToDecision: number | null; doctorBreaches: number; lwbs: number;
  decided: number; byDisposition: Record<DispositionKind, number>; admissionRate: number | null; mortality: number | null; mlc: number; stillOpen: number;
}
export interface EdStaffRow { id: string; name: string; role: string; shift: string | null; attendance: string | null; checkIn: string | null; checkOut: string | null; onDuty: boolean }
export interface EdStockLocation {
  code: string; name: string; type: string; provisional: boolean;
  items: { itemId: string; name: string; onHand: number; expiresSoon: boolean }[];
  belowMinimum: { itemId: string; name: string; onHand: number; inTransit: number; min: number; max: number; suggested: number }[];
  inTransit: number; openRequisitions: number;
}
export interface EdCommand {
  now: EdBoard['counts'] & { beds: Record<string, number>; states: Record<string, number>; occupancy: number | null; serverTime: string };
  staff: { day: string; staff: EdStaffRow[]; onDuty: number; byRole: Record<string, number> };
  stock: EdStockLocation[];
  today: EdKpis;
}
export interface EdRegisterRow {
  visitId: string; edNumber: string; arrivedAt: string; arrivalMode: string; patient: string; uhid: string; gender: string; complaint: string;
  triage: string | null; doctor: string | null; disposition: string | null; diagnosis: string; mlcNumber: string | null;
  policeInformed: boolean | null; leftAt: string | null; state: VisitState;
}

export interface EdLegalRow extends EdLegal { visitId: string; edNumber: string; state: VisitState; patientName: string; uhid: string }

export type DispositionKind = 'DISCHARGED' | 'ADMITTED' | 'TO_OT' | 'REFERRED' | 'LAMA' | 'DAMA' | 'ABSCONDED' | 'DIED';

export interface EdDisposition {
  kind: DispositionKind;
  label: string;
  diagnosis: string;
  advice: string;
  details: Record<string, string | boolean>;
  decidedBy: string;
  decidedAt: string;
  closesOnLeave: boolean;   // closes when the nurse marks the patient gone
  admission: { adviceId: string; adviceStatus: string; wardType: string; priority: string; admissionNumber: string | null; ward: string | null; bed: string | null } | null;
  // OT Phase 6: the surgery a To OT disposition created
  surgery: { bookingNumber: string; status: string; statusLabel: string; procedure: string; category: string; dueAt: string | null;
    overdue: boolean; theatre: string | null; start: string | null; acceptedBy: string | null } | null;
}

export interface DispositionInput { kind: DispositionKind; diagnosis?: string; advice?: string; details?: Record<string, string | boolean> }

export interface EdSummary {
  edNumber: string; arrivedAt: string; arrivalMode: string; closedAt: string | null; isMlc: boolean; chiefComplaint: string;
  patient: { name: string; uhid: string; gender: string; dateOfBirth: string; allergies: string[]; isTemporary: boolean };
  triage: string | null;
  vitals: Record<string, number | null> | null;
  doctor: string | null;
  notes: { kind: string; text: string; by: string; at: string }[];
  treatment: { name: string; instructions: string; at: string; by: string }[];
  investigations: { name: string; status: string; results: { name: string; value: string; unit: string; range: string; flag: string }[] }[];
  pending: string[];
  disposition: EdDisposition | null;
  charges: { items: number; total: string };
}

export interface EdTriageRecord {
  id: string;
  category: TriageCategory;
  pulse: number | null;
  bpSystolic: number | null;
  bpDiastolic: number | null;
  respRate: number | null;
  spo2: number | null;
  temperature: number | null;
  gcs: number | null;
  painScore: number | null;
  bloodSugar: number | null;
  note: string;
  by: string;
  at: string;
}

export interface EdBoardBed {
  id: string;
  code: string;
  name: string;
  bayType: BayType;
  status: BedStatus;
  visit: EdVisit | null;
}

export interface EdBoard {
  beds: EdBoardBed[];
  waiting: EdVisit[];
  codeBlue: { id: string; location: string; patientName: string; condition: string; raisedAt: string }[];
  counts: { open: number; waitingTriage: number; waitingDoctor: number; breaches: number; bedsFree: number; bedsTotal: number; tasks: number; cosignOverdue: number; critical: number; awaitingBed: number; mlcPending: number };
  serverTime: string;
  arrivals24h: number;
  mci: EdMci | null;
  divert: EdDivert | null;
}

export interface ArrivalInput {
  arrivalMode: ArrivalMode;
  uhid?: string;
  label?: string;
  gender?: string;
  approxAge?: number | '';
  isMlc?: boolean;
  chiefComplaint?: string;
  ambulanceProvider?: string;
  ambulanceVehicle?: string;
  handoverNote?: string;
  referredFrom?: string;
  attendantName?: string;
  attendantPhone?: string;
}

export interface TriageInput {
  category: TriageCategory;
  pulse?: string;
  bpSystolic?: string;
  bpDiastolic?: string;
  respRate?: string;
  spo2?: string;
  temperature?: string;
  gcs?: string;
  painScore?: string;
  bloodSugar?: string;
  note?: string;
  chiefComplaint?: string;
}

export interface PatientMatch { uhid: string; name: string; phone: string; dateOfBirth: string; gender: string }

export type OrderKind = 'LAB' | 'IMAGING' | 'DRUG' | 'PROCEDURE' | 'NURSING';
export type NoteKind = 'ASSESSMENT' | 'PROGRESS' | 'PROCEDURE' | 'NURSING';

export interface EdOrder {
  id: string;
  kind: OrderKind;
  name: string;
  instructions: string;
  status: 'ORDERED' | 'DONE' | 'CANCELLED';
  orderSet: string | null;
  doctor: string;
  doctorId: string;
  orderedAt: string;
  isVerbal: boolean;
  receivedBy: string | null;
  cosignDueAt: string | null;
  cosignedAt: string | null;
  cosignOverdue: boolean;
  doneBy: string | null;
  doneAt: string | null;
  doneNote: string;
  cancelReason: string;
  link: EdOrderLink | null;   // the STAT order in Lab / Pharmacy, read live
  linkNote: string;           // why it stayed inside ED
  criticalAckAt: string | null;
}

export interface EdOrderLink {
  department: 'LAB' | 'PHARMACY';
  number: string;
  status: string;
  statusLabel: string;
  critical: boolean;
  results?: { name: string; value: string; unit: string; range: string; flag: string }[];
}

export interface EdCosignItem extends EdOrder { visitId: string; edNumber: string; patientName: string }

export interface EdOrderSetItem { id?: string; kind: OrderKind; name: string; instructions: string }
export interface EdOrderSet { id: string; code: string; name: string; sortOrder: number; isActive: boolean; items: EdOrderSetItem[] }
export interface EdNote { id: string; kind: NoteKind; text: string; by: string; at: string }
export type EdVitals = Omit<EdTriageRecord, 'category' | 'note'>;

export type EdVisitDetail = EdVisit & { triages: EdTriageRecord[]; orders: EdOrder[]; notes: EdNote[]; vitals: EdVitals[]; legal: EdLegal | null };

/** One order, or a whole order set; a nurse names the doctor who gave it (`verbalFrom`) to record a verbal order. */
export interface OrderInput { kind?: OrderKind; name?: string; instructions?: string; orderSetId?: string; skip?: string[]; verbalFrom?: string }

/** The server's refusal message, or a fallback. */
export const edError = (e: unknown, fallback = 'The request failed.') =>
  (e as { response?: { data?: { error?: string; detail?: string } } })?.response?.data?.error
  || (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail
  || fallback;

export const emergencyService = {
  board: async () => (await api.get<EdBoard>('/emergency/board/')).data,
  visit: async (id: string) => (await api.get<EdVisitDetail>(`/emergency/visits/${id}/`)).data,
  arrive: async (body: ArrivalInput) => (await api.post<EdVisit>('/emergency/visits/', body)).data,
  triage: async (id: string, body: TriageInput) => (await api.post<EdVisit>(`/emergency/visits/${id}/triage/`, body)).data,
  moveBed: async (id: string, bedId: string) => (await api.post<EdVisit>(`/emergency/visits/${id}/bed/`, { bedId })).data,
  take: async (id: string) => (await api.post<EdVisit>(`/emergency/visits/${id}/take/`)).data,
  codeBlue: async (id: string, condition: string) => (await api.post(`/emergency/visits/${id}/code-blue/`, { condition })).data,
  attendCodeBlue: async (alertId: string) => (await api.post(`/emergency/code-blue/${alertId}/attend/`)).data,
  searchPatients: async (q: string) => (await api.get<PatientMatch[]>('/emergency/patients/search/', { params: { q } })).data,
  identify: async (id: string, body: { uhid?: string; firstName?: string; lastName?: string; dateOfBirth?: string; phone?: string; gender?: string; reason?: string }) =>
    (await api.post<EdVisit>(`/emergency/visits/${id}/identify/`, body)).data,
  // phase 3: orders, order sets, verbal orders + co-sign, notes, vitals
  doctors: async () => (await api.get<{ id: string; name: string }[]>('/emergency/doctors/')).data,
  orderSets: async (all = false) => (await api.get<EdOrderSet[]>('/emergency/order-sets/', { params: all ? { all: 1 } : {} })).data,
  createOrderSet: async (body: { code: string; name: string; items: EdOrderSetItem[] }) => (await api.post<EdOrderSet>('/emergency/order-sets/', body)).data,
  updateOrderSet: async (id: string, body: Partial<{ name: string; isActive: boolean; items: EdOrderSetItem[] }>) =>
    (await api.patch<EdOrderSet>(`/emergency/order-sets/${id}/`, body)).data,
  order: async (id: string, body: OrderInput) => (await api.post<EdOrder[]>(`/emergency/visits/${id}/orders/`, body)).data,
  orderDone: async (orderId: string, note = '') => (await api.post<EdOrder>(`/emergency/orders/${orderId}/done/`, { note })).data,
  orderCancel: async (orderId: string, reason: string) => (await api.post<EdOrder>(`/emergency/orders/${orderId}/cancel/`, { reason })).data,
  cosign: async (orderId: string) => (await api.post<EdOrder>(`/emergency/orders/${orderId}/cosign/`)).data,
  cosignQueue: async () => (await api.get<EdCosignItem[]>('/emergency/cosign-queue/')).data,
  note: async (id: string, kind: NoteKind, text: string) => (await api.post<EdNote>(`/emergency/visits/${id}/notes/`, { kind, text })).data,
  ackCritical: async (orderId: string) => (await api.post<EdOrder>(`/emergency/orders/${orderId}/ack-critical/`)).data,
  /** OPD → ED (OPD doctors and nurses). */
  transferFromOpd: async (body: { uhid: string; reason: string; token?: number }) => (await api.post<EdVisit>('/emergency/transfers/opd/', body)).data,
  vitals: async (id: string, body: Partial<TriageInput>) => (await api.post<EdVitals>(`/emergency/visits/${id}/vitals/`, body)).data,
  // phase 5: disposition
  disposition: async (id: string, body: DispositionInput) => (await api.post<EdVisit>(`/emergency/visits/${id}/disposition/`, body)).data,
  leave: async (id: string) => (await api.post<EdVisit>(`/emergency/visits/${id}/close/`)).data,
  observe: async (id: string) => (await api.post<EdVisit>(`/emergency/visits/${id}/observe/`)).data,
  summary: async (id: string) => (await api.get<EdSummary>(`/emergency/visits/${id}/summary/`)).data,
  // phase 6: the ED bill (Billing's invoices / payments / deposits / approvals) and the MLC register
  bill: async (id: string) => (await api.get<EdBill>(`/emergency/visits/${id}/bill/`)).data,
  deposit: async (id: string, body: { amount: string; tenderMode: Tender; reference?: string }) => (await api.post<EdBill>(`/emergency/visits/${id}/bill/deposit/`, body)).data,
  settle: async (id: string, payments: { tenderMode: Tender; amount: string; reference?: string }[]) => (await api.post<EdBill>(`/emergency/visits/${id}/bill/settle/`, { payments })).data,
  waiver: async (id: string, body: { kind: WaiverKind; reason: string; percent?: string; amount?: string }) => (await api.post<EdBill>(`/emergency/visits/${id}/bill/waiver/`, body)).data,
  bills: async (all = false) => (await api.get<EdBillRow[]>('/emergency/bills/', { params: all ? { all: 1 } : {} })).data,
  shift: async () => (await api.get<{ open: boolean; counter: string | null; openedAt: string | null }>('/emergency/bills/shift/')).data,
  openShift: async (openingFloat: string) => (await api.post('/emergency/bills/shift/', { openingFloat })).data,
  markMlc: async (id: string, body: Partial<Omit<EdLegal, 'mlcNumber'>>) => (await api.post<EdLegal>(`/emergency/visits/${id}/mlc/`, body)).data,
  intimate: async (id: string, body: { policeStation: string; officer: string; intimatedAt?: string }) => (await api.post<EdLegal>(`/emergency/visits/${id}/mlc/intimate/`, body)).data,
  // phase 7: the in-charge's command view and reports
  command: async () => (await api.get<EdCommand>('/emergency/command/')).data,
  kpis: async (from: string, to: string) => (await api.get<EdKpis>('/emergency/reports/kpis/', { params: { from, to } })).data,
  register: async (day: string) => (await api.get<EdRegisterRow[]>('/emergency/reports/register/', { params: { day } })).data,
  topUp: async (body: { location: string; reason: string; lines: { itemId: string; quantity: number }[] }) =>
    (await api.post<{ requisitionNumber: string; status: string }>('/emergency/stock/top-up/', body)).data,
  // phase 8: mass casualty, ambulance divert, shift end
  mci: async () => (await api.get<{ event: EdMci | null; casualties: EdVisit[] }>('/emergency/mci/')).data,
  startMci: async (title: string, expected?: string) => (await api.post('/emergency/mci/', { title, expected })).data,
  endMci: async () => (await api.post('/emergency/mci/end/')).data,
  mciRegister: async (count: number, arrivalMode: ArrivalMode = 'AMBULANCE') => (await api.post<EdVisit[]>('/emergency/mci/register/', { count, arrivalMode })).data,
  divert: async (on: boolean, reason = '') => (await api.post<{ divert: EdDivert | null }>('/emergency/divert/', { on, reason })).data,
  shiftStatus: async () => (await api.get<{ unsigned: number; patients: string[] }>('/emergency/shift/end/')).data,
  endShift: async () => (await api.post<{ endedAt: string; handover: string[] }>('/emergency/shift/end/')).data,
  mlcRegister: async (pending = false) => (await api.get<EdLegalRow[]>('/emergency/mlc-register/', { params: pending ? { pending: 1 } : {} })).data,
};
