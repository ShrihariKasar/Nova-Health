// Operation Theatre API (backend apps/ot, ot-plan.md phases 1–3). The server answers in the UI shape (camelCase);
// this file only types it and names the calls.
import api from './api';

export type SurgeryStatus = 'REQUESTED' | 'SCHEDULED' | 'RECEIVED_IN_OT' | 'IN_SURGERY' | 'IN_RECOVERY' | 'RETURNED_TO_WARD' | 'CLOSED' | 'CANCELLED' | 'ABANDONED';
export type SurgeryUrgency = 'ELECTIVE' | 'URGENT' | 'EMERGENCY';
export type EdCategory = 'CAT_1' | 'CAT_2' | 'CAT_3';
export type AnaesthesiaType = 'GENERAL' | 'SPINAL' | 'EPIDURAL' | 'REGIONAL' | 'LOCAL' | 'SEDATION';

export interface Surgery {
  id: string;
  bookingNumber: string;
  status: SurgeryStatus;
  urgency: SurgeryUrgency;
  patient: { id: string; uhid: string; name: string };
  admissionId: string | null;
  admissionNumber: string | null;
  ward: string | null;
  bed: string | null;
  procedureId: string | null;
  procedureCode: string | null;
  procedureName: string;
  expectedMinutes: number | null;
  surgeonId: string | null;
  surgeon: string | null;
  anaesthetistId: string | null;
  anaesthetist: string | null;
  anaesthesiaType: AnaesthesiaType | '';
  bloodRequired: boolean;
  preOpDiagnosis: string;
  // Phase 6: sent from the ED
  edNumber: string | null; edCategory: EdCategory | null; mlc: boolean; temporaryPatient: boolean;
  dueAt: string | null; overdue: boolean; acceptedBy: string | null; acceptedAt: string | null;
  theatreId: string | null;
  theatreCode: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  requestedBy: string | null;
  requestedAt: string;
  ownerIds: string[];       // the requester and the surgeon: they may cancel too
  preop: { done: number; required: number; missing: PreOpItem[] } | null;   // while REQUESTED / SCHEDULED
}

export type PreOpItem = 'SURGICAL_CONSENT' | 'ANAESTHESIA_CONSENT' | 'NIL_BY_MOUTH' | 'INVESTIGATIONS' | 'BLOOD' | 'SITE_MARKED' | 'FITNESS';
export interface PreOpRecord {
  id: string; item: PreOpItem; value: Record<string, unknown>; verification: 'RECORDED' | 'SYSTEM' | 'MANUAL';
  by: string | null; at: string; needsReview: boolean; reviewedBy: string | null; reviewNote: string;
}
export interface InvestigationRow { number: string; type: string; test: string; status: string }
export interface PreOpChecklist {
  surgeryId: string; status: SurgeryStatus; urgency: SurgeryUrgency;
  items: { item: PreOpItem; label: string; required: boolean; done: boolean; current: PreOpRecord | null; recordedBy: string[]; history: PreOpRecord[] }[];
  missing: PreOpItem[]; ready: boolean; open: boolean; unfit: boolean;
  blood: { available: boolean; crossMatched: { number: string; component: string; units: number; reference: string }[] };
  investigations: { available: boolean; pending: InvestigationRow[]; unacknowledgedCritical: InvestigationRow[]; completed?: number };
  exceptionPolicies: Record<string, string>;
}
export interface ConsentReview extends PreOpRecord { surgeryId: string; bookingNumber: string; patient: string; procedure: string }
export interface ReceiveInput { identityConfirmed: boolean; siteConfirmed: boolean; theatreId?: string; overrideItems?: PreOpItem[]; overrideReason?: string }

// Phase 4: the case card in theatre
export type IntraOpKind = 'SIGN_IN' | 'TIME_OUT' | 'SIGN_OUT' | 'TIME' | 'COUNT' | 'XRAY' | 'DRUG' | 'VITALS' | 'CONSUMABLE' | 'IMPLANT'
  | 'ALDRETE' | 'PAIN' | 'FIT_FOR_WARD' | 'HANDOVER' | 'OP_NOTE' | 'ANAES_NOTE';
export type WhoStep = 'SIGN_IN' | 'TIME_OUT' | 'SIGN_OUT';
export type TimeMark = 'WHEELS_IN' | 'ANAESTHESIA_START' | 'INCISION' | 'CLOSURE' | 'ANAESTHESIA_END' | 'WHEELS_OUT';
export interface IntraOpEntry {
  id: string; kind: IntraOpKind; value: Record<string, unknown>; at: string; by: string | null; voided: boolean; voidedBy: string | null; voidReason: string;
}
export interface WhoQuestions {
  confirm: Record<string, string>; answers: Record<string, string[]>;
  follow: { question: string; answer: string; needs: string; type: 'tick' | 'text' }[];
}
export type Counted = { swabs: number; needles: number; instruments: number };
export interface CaseCard {
  surgeryId: string; status: SurgeryStatus; urgency: SurgeryUrgency; anaesthesiaType: string;
  who: Record<WhoStep, IntraOpEntry | null>; whoQuestions: Record<WhoStep, WhoQuestions>;
  times: Record<TimeMark, { at: string; by: string | null; id: string; backTimed?: string } | null>;
  count: { initial: Counted | null; added: Counted; expected: Counted | null; closing: Counted | null; mismatch: string[]; xray: IntraOpEntry | null; ok: boolean };
  counts: IntraOpEntry[]; drugs: IntraOpEntry[]; vitals: IntraOpEntry[]; consumables: IntraOpEntry[]; implants: IntraOpEntry[];
  blockers: string[]; signOutBlockers: string[]; recordedBy: Record<IntraOpKind, string[]>; routes: string[];
  recovery: RecoveryState;
}
// Phase 5: recovery, hand-off and notes
export interface RecoveryState {
  aldrete: IntraOpEntry[]; pain: IntraOpEntry[]; latestAldrete: number | null; fitForWard: IntraOpEntry | null; handover: IntraOpEntry | null;
  opNotes: IntraOpEntry[]; anaesNotes: IntraOpEntry[]; notesMissing: string[]; aldreteMin: number; destinations: string[]; handoverBlockers: string[];
  bedRequest: { status: string; ward: string } | null;
}
export interface RecoveryCase extends Surgery { latestAldrete: number | null; fitForWard: boolean; inRecoverySince: string; recoveryOverdue: boolean }
export interface NotesPendingCase extends Surgery { notesMissing: string[]; returnedAt: string; overdue: boolean }

export interface SurgeryEvent { from: string; to: string; by: string | null; at: string; reason: string; details: Record<string, unknown> }
// Phase 7: charges (D2) and the OT store
export interface OtChargeLine { id: string; kind: string; code: string; description: string; quantity: number; unitPrice: string; amount: string; inPackage: boolean; unpriced: boolean; postedTo: string }
export interface OtCharges { mode: 'ITEMISED' | 'PACKAGE'; package: { code: string; name: string; price: string } | null; postedAt: string | null; lines: OtChargeLine[]; total: string; unpriced: number }
// Phase 8: command view and register
export interface OtCommandReport {
  from: string; to: string; days: number; theatreDayMinutes: number;
  volume: { scheduled: number; operated: number; emergency: number; cancelled: number; abandoned: number; byStatus: Record<string, number> };
  theatres: { code: string; name: string; emergencyReserved: boolean; cases: number; usedMinutes: number; bookedMinutes: number; capacityMinutes: number; utilisation: number | null }[];
  onTime: { firstCases: number; onTime: number; rate: number | null; graceMinutes: number; late: { bookingNumber: string; theatre: string; day: string; minutesLate: number }[] };
  cancellations: { total: number; onDayOfSurgery: number; byReason: { reason: string; count: number }[]; abandoned: { bookingNumber: string; reason: string; at: string }[] };
  safety: { operated: number; whoComplete: number; whoRate: number | null; emergencyOverrides: number; consentExceptions: number; consentExceptionsUnreviewed: number;
    manualVerifications: number; countMismatchXrays: number; backTimedStamps: number };
  emergency: { fromEd: number; byCategory: Record<string, number>; accepted: number; medianMinutesToAccept: number | null; breaches: string[] };
  notes: { pending: number; overdue: number };
  charges: { posted: string; lines: number; unpriced: number };
}
export interface OtRegister {
  date: string;
  rows: { bookingNumber: string; theatre: string; slot: string; patient: string; uhid: string; admission: string; procedure: string; urgency: string;
    category: string; surgeon: string; anaesthetist: string; anaesthesia: string; wheelsIn: string; incision: string; closure: string; wheelsOut: string;
    status: string; implants: string[]; note: string }[];
}
export interface OtStoreItem { id: string; code: string; name: string; type: string; unitPrice: string; quantity: number }
export interface SurgeryDetail extends Surgery { events: SurgeryEvent[]; charges: OtCharges }

export interface TheatreRelease { id: string; theatreId: string; theatreCode: string; startsAt: string; endsAt: string; reason: string; releasedBy: string | null; revoked: boolean }

export interface OtBoard {
  date: string;
  theatres: { id: string; code: string; name: string; emergencyReserved: boolean; cases: Surgery[]; bookedMinutes: number }[];
  queue: Surgery[];
  releases: TheatreRelease[];
  counts: { requested: number; emergencyWaiting: number; scheduledToday: number; casesToday: number };
  recovery: RecoveryCase[]; notesPending: NotesPendingCase[];
}

export interface OtProcedure { id: string; code: string; name: string; specialty: string; expectedMinutes: number; defaultAnaesthesia: AnaesthesiaType; isActive: boolean; price: string; priceSource: 'BILLING' | 'CATALOGUE' }
export interface OtStaff { surgeons: { id: string; userId: string; name: string }[]; anaesthetists: { id: string; name: string }[] }

export interface SurgeryRequestInput {
  admissionId: string;
  procedureId: string;
  urgency: SurgeryUrgency;
  surgeonId?: string;
  anaesthesiaType?: AnaesthesiaType;
  bloodRequired?: boolean;
  preOpDiagnosis?: string;
}

export interface SlotInput { theatreId: string; start: string; end?: string; anaesthetistId?: string; reason?: string }

export const otError = (e: unknown, fallback = 'The request failed.') =>
  (e as { response?: { data?: { error?: string; detail?: string } } })?.response?.data?.error
  || (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail
  || fallback;

export const otService = {
  board: async (date?: string) => (await api.get<OtBoard>('/ot/board', { params: date ? { date } : {} })).data,
  surgery: async (id: string) => (await api.get<SurgeryDetail>(`/ot/surgeries/${id}`)).data,
  forAdmission: async (admissionId: string) => (await api.get<Surgery[]>('/ot/surgeries', { params: { admissionId } })).data,
  request: async (body: SurgeryRequestInput) => (await api.post<Surgery>('/ot/surgeries', body)).data,
  schedule: async (id: string, body: SlotInput) => (await api.post<Surgery>(`/ot/surgeries/${id}/schedule`, body)).data,
  reschedule: async (id: string, body: SlotInput) => (await api.post<Surgery>(`/ot/surgeries/${id}/reschedule`, body)).data,
  cancel: async (id: string, reason: string) => (await api.post<Surgery>(`/ot/surgeries/${id}/cancel`, { reason })).data,
  release: async (theatreId: string, body: { start: string; end: string; reason: string }) =>
    (await api.post<TheatreRelease>(`/ot/theatres/${theatreId}/releases`, body)).data,
  revokeRelease: async (id: string) => (await api.delete<TheatreRelease>(`/ot/releases/${id}`)).data,
  preop: async (id: string) => (await api.get<PreOpChecklist>(`/ot/surgeries/${id}/preop`)).data,
  recordPreop: async (id: string, item: PreOpItem, body: Record<string, unknown>) =>
    (await api.post<PreOpChecklist>(`/ot/surgeries/${id}/preop/${item}`, body)).data,
  receive: async (id: string, body: ReceiveInput) => (await api.post<Surgery>(`/ot/surgeries/${id}/receive`, body)).data,
  abandon: async (id: string, reason: string) => (await api.post<Surgery>(`/ot/surgeries/${id}/abandon`, { reason })).data,
  intraop: async (id: string) => (await api.get<CaseCard>(`/ot/surgeries/${id}/intraop`)).data,
  logIntraop: async (id: string, kind: IntraOpKind, body: Record<string, unknown>) =>
    (await api.post<CaseCard>(`/ot/surgeries/${id}/intraop/${kind}`, body)).data,
  voidIntraop: async (entryId: string, reason: string) => (await api.post<CaseCard>(`/ot/intraop/${entryId}/void`, { reason })).data,
  start: async (id: string) => (await api.post<Surgery>(`/ot/surgeries/${id}/start`, {})).data,
  toRecovery: async (id: string) => (await api.post<Surgery>(`/ot/surgeries/${id}/recovery`, {})).data,
  handover: async (id: string, body: Record<string, unknown>) => (await api.post<Surgery>(`/ot/surgeries/${id}/handover`, body)).data,
  accept: async (id: string, body: { theatreId?: string; surgeonId?: string; anaesthetistId?: string }) =>
    (await api.post<Surgery>(`/ot/surgeries/${id}/accept`, body)).data,
  command: async (from: string, to: string) => (await api.get<OtCommandReport>('/ot/reports/command', { params: { from, to } })).data,
  register: async (date: string) => (await api.get<OtRegister>('/ot/reports/register', { params: { date } })).data,
  store: async () => (await api.get<OtStoreItem[]>('/ot/store')).data,
  setBilling: async (id: string, body: { mode: 'ITEMISED' | 'PACKAGE'; packageCode?: string }) =>
    (await api.post<Surgery>(`/ot/surgeries/${id}/billing`, body)).data,
  close: async (id: string) => (await api.post<Surgery>(`/ot/surgeries/${id}/close`, {})).data,
  consentReviews: async () => (await api.get<ConsentReview[]>('/ot/consent-reviews')).data,
  reviewConsent: async (id: string, note: string) => (await api.post<PreOpRecord>(`/ot/consent-reviews/${id}`, { note })).data,
  procedures: async () => (await api.get<OtProcedure[]>('/ot/procedures', { params: { active: 1 } })).data,
  staff: async () => (await api.get<OtStaff>('/ot/staff')).data,
};
