// Care team of an admission (doctor-access plan, Phase 1). Rules are on the server (apps/ipd/care_team.py).
import api from './api';

export type CareTeamJob = 'PRIMARY' | 'SURGEON' | 'CONSULTANT' | 'RESIDENT' | 'NURSE_IN_CHARGE';

export interface CareTeamMember {
  id: string; userId: string; name: string; role: string; job: CareTeamJob; jobLabel: string;
  startedAt: string; addedBy: string; reason: string; endedAt: string | null; endedBy: string; endReason: string;
}

export interface PrimaryChange {
  id: string; kind: 'HANDOVER' | 'ADMIN'; from: string; to: string; toUserId: string; initiatedBy: string; reason: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED'; statusLabel: string; createdAt: string;
  decidedBy: string; decidedAt: string | null; decisionNote: string;
}

export interface CareTeam {
  members: CareTeamMember[];
  past: CareTeamMember[];
  primary: { userId: string; name: string } | null;
  pendingHandover: PrimaryChange | null;
  changes: PrimaryChange[];
  can: { manage: boolean; setNurse: boolean; changePrimary: boolean; handover: boolean; decide: boolean; cancel: boolean };
}

export interface CareTeamCandidate { userId: string; name: string; role: string; specialty: string }

export interface MyHandover extends PrimaryChange { admissionId: string; admissionNumber: string; patient: string; ward: string }

const base = (admissionId: string) => `/ipd/admissions/${admissionId}/care-team`;

export const careTeamService = {
  get: async (admissionId: string) => (await api.get<CareTeam>(base(admissionId))).data,
  candidates: async (admissionId: string, job: CareTeamJob) =>
    (await api.get<CareTeamCandidate[]>('/ipd/care-team/candidates', { params: { admission: admissionId, job } })).data,
  add: async (admissionId: string, userId: string, job: CareTeamJob, reason: string) =>
    (await api.post<CareTeam>(base(admissionId), { userId, job, reason })).data,
  end: async (memberId: string, reason: string) => (await api.post<CareTeam>(`/ipd/care-team/${memberId}/end`, { reason })).data,
  changePrimary: async (admissionId: string, userId: string, reason: string) =>
    (await api.post<CareTeam>(`${base(admissionId)}/primary`, { userId, reason })).data,
  startHandover: async (admissionId: string, userId: string, reason: string) =>
    (await api.post<CareTeam>(`${base(admissionId)}/handover`, { userId, reason })).data,
  decide: async (changeId: string, decision: 'accept' | 'decline' | 'cancel', note = '') =>
    (await api.post<CareTeam>(`/ipd/primary-handovers/${changeId}/${decision}`, { note })).data,
  mine: async () => (await api.get<MyHandover[]>('/ipd/primary-handovers/mine')).data,
};

export const careTeamError = (e: unknown) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Something went wrong. Try again.';

// ---------------------------------------------------------------- My patients (doctor-access plan, Phase 2)

export interface MyPatientRef { id: string; uhid: string; name: string }
export interface MyOpdVisit { id: string; visitNumber: string; token: number; patient: MyPatientRef; status: string; statusLabel: string; state: 'WAITING' | 'WITH_ME' | 'DONE' }
export interface MySurgery {
  id: string; bookingNumber: string; status: string; statusLabel: string; statusSince: string; group: 'TODAY' | 'TO_CLOSE' | 'UPCOMING';
  patient: MyPatientRef; procedureName: string; scheduledStart: string | null; theatreCode: string | null; ward: string | null; bed: string | null; urgency: string;
}
export interface MyInpatient {
  admissionId: string; admissionNumber: string; patient: MyPatientRef; ward: string; bed: string; status: string; statusLabel: string;
  myJobs: string[]; primary: string; dayOfStay: number | null; postOpDay: number | null; mews: number | null; vitalsAt: string | null;
  roundToday: boolean; caseToClose: boolean;
  /** discharge started while a surgery of this stay is not closed (its OT charges are not on the bill) */
  surgeryOpen?: boolean;
}
export interface MyPatients {
  date: string; opd: MyOpdVisit[]; surgeries: MySurgery[]; inpatients: MyInpatient[]; toSign: CosignItem[];
  counts: { opdWaiting: number; opdToday: number; inTheatre: number; toClose: number; upcoming: number; inpatients: number;
    alerts: number; noRoundToday: number; handovers: number; toSign: number; toSignOverdue: number; total: number };
}

export const myPatientsService = {
  get: async () => (await api.get<MyPatients>('/ipd/my-patients')).data,
};

// ---------------------------------------------------------------- co-sign (doctor-access plan, Phase 6)

export interface CosignItem {
  kind: 'round' | 'cpoe' | 'vitals'; id: string; admissionId: string; admissionNumber: string; patient: string; ward: string; bed: string;
  what: string; mode: 'ON_BEHALF' | 'VERBAL'; enteredBy: string; doctor: string; at: string; overdue: boolean;
}

export const cosignService = {
  decide: async (kind: CosignItem['kind'], id: string, decision: 'sign' | 'reject', note = '') =>
    (await api.post<{ items: CosignItem[] }>(`/ipd/cosign/${kind}/${id}/${decision}`, { note })).data.items,
  overdue: async () => (await api.get<{ items: CosignItem[] }>('/ipd/cosign/overdue')).data.items,
};
