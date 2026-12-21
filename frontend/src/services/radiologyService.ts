// Radiology (radiology plan, phase 1): the Radiology Admin picture and its changes. Every rule is checked on the server.
import api from './api';

export const serverMessage = (e: unknown, fallback: string): string => {
  const d = (e as { response?: { data?: { detail?: string; error?: string } } })?.response?.data;
  return d?.detail || d?.error || fallback;
};

export interface RadAlert { tone: 'red' | 'amber'; text: string; machine?: string | null; machineId?: string | null }
export interface RadModality { code: string; name: string; pndt: boolean; active: boolean; studies: number; machines: number; inService: number }
export interface RadStudy {
  id: string; code: string; name: string; modality: string; bodyPart: string; contrast: boolean; pndt: boolean; preparation: string;
  durationMinutes: number; tatHours: number; price: string; priceSource: 'BILLING' | 'CATALOGUE'; active: boolean;
}
export interface RadMachine {
  id: string; code: string; name: string; modality: string; room: { id: string; number: string } | null; make: string; model: string;
  serialNo: string; aerbLicenceNo: string; aerbLicenceExpiry: string | null; pndtRegistrationNo: string; pndtRegistrationExpiry: string | null;
  qaDue: string | null; maintenanceDue: string | null; status: 'IN_SERVICE' | 'DOWN' | 'RETIRED'; statusNote: string; alerts: RadAlert[];
}
export interface RadState {
  today: string;
  myRole: string;
  me: string;
  modalities: RadModality[];
  studies: RadStudy[];
  machines: RadMachine[];
  alerts: RadAlert[];
  credentialAlerts: { tone: 'red' | 'amber'; staff: string; kind: string; text: string }[];
  staff: { id: string; name: string; role: string; roleLabel: string; email: string }[];
  rooms: { id: string; number: string; type: string }[];
  settings: { rso: { id: string; name: string } | null; warnDays: number; uploadMaxMb: number; criticalAckMinutes: number };
}
export interface RadHistory { id: string; action: string; text: string; by: string | null; at: string }

export const radiologyService = {
  state: async () => (await api.get<RadState>('/radiology/admin/state/')).data,
  history: async () => (await api.get<RadHistory[]>('/radiology/admin/history/')).data,
  saveStudy: (body: Record<string, unknown>, id?: string) =>
    id ? api.put(`/radiology/admin/studies/${id}/`, body) : api.post('/radiology/admin/studies/', body),
  saveMachine: (body: Record<string, unknown>, id?: string) =>
    id ? api.put(`/radiology/admin/machines/${id}/`, body) : api.post('/radiology/admin/machines/', body),
  saveSettings: (body: { rsoId?: string | null; warnDays?: number; criticalAckMinutes?: number }) => api.put('/radiology/admin/settings/', body),
};

export const MODALITY_NAME: Record<string, string> = { XR: 'X-ray', US: 'Ultrasound', CT: 'CT scan', MR: 'MRI' };
export const STATUS_LABEL: Record<RadMachine['status'], string> = { IN_SERVICE: 'In service', DOWN: 'Down', RETIRED: 'Retired' };

// ---------------------------------------------------------------- phase 2: orders, scheduling, billing

export type PayState = 'PAID' | 'PENDING' | 'EXCEPTION' | 'IPD' | 'CANCELLED' | 'NO_CHARGE';
export interface RadOrder {
  id: string; accession: string; status: 'ORDERED' | 'SCHEDULED' | 'QUEUED' | 'ARRIVED' | 'SCANNING' | 'SCANNED' | 'REPORTED' | 'CANCELLED'; statusLabel: string;
  priority: 'ROUTINE' | 'URGENT' | 'STAT'; source: 'OPD' | 'WALK_IN';
  patient: { id: string; uhid: string; name: string; gender: string; age: number | null; phone: string };
  study: { id: string; code: string; name: string; modality: string; preparation: string; durationMinutes: number; contrast: boolean; pndt: boolean };
  indication: string; requestingClinician: string; referringRegistrationNo: string; prescriptionDate: string | null; visitId: string | null;
  orderedBy: string; orderedAt: string;
  booking: { id: string; machine: string; machineId: string; startsAt: string; endsAt: string } | null;
  queue: { date: string; token: number } | null;
  arrivedAt: string | null;
  exception: { by: string; at: string; reason: string } | null;
  cancelled: { by: string; at: string; reason: string; refund: string | null } | null;
  payment: { state: PayState; amount: string; invoice?: string; refund?: string | null };
  bookingHistory?: { machine: string; startsAt: string; status: string; note: string; by: string; at: string }[];
  history?: { action: string; by: string | null; at: string }[];
  safety?: SafetyState;
  safetyStatus?: SafetyState['status'] | null;
  scans?: RadScan[];
  report?: RadReport | null;
  criticalFinding?: CriticalCall | null;
  deliveries?: RadDelivery[];
  reportPdf?: { id: string; version: number } | null;
  verifyCode?: string | null;
}
export interface RadSchedule {
  date: string;
  machines: { id: string; code: string; name: string; modality: string; status: string; room: string | null;
    bookings: { orderId: string; accession: string; startsAt: string; endsAt: string; patient: string; study: string }[] }[];
}
export interface RadCatalogueItem { id: string; code: string; name: string; modality: string; contrast: boolean; pndt: boolean; preparation: string }

export const radiologyOrders = {
  worklist: async (date?: string) => (await api.get<{ date: string; orders: RadOrder[] }>('/radiology/orders/', { params: date ? { date } : {} })).data,
  detail: async (id: string) => (await api.get<RadOrder>(`/radiology/orders/${id}/`)).data,
  walkIn: async (body: Record<string, unknown>) => (await api.post<RadOrder>('/radiology/orders/', body)).data,
  act: async (id: string, action: 'book' | 'queue' | 'check-in' | 'exception' | 'cancel', body: Record<string, unknown> = {}) =>
    (await api.post<RadOrder>(`/radiology/orders/${id}/${action}/`, body)).data,
  schedule: async (date: string, modality?: string) => (await api.get<RadSchedule>('/radiology/schedule/', { params: { date, ...(modality ? { modality } : {}) } })).data,
  catalogue: async () => (await api.get<RadCatalogueItem[]>('/radiology/catalogue/')).data,
  orderFromVisit: async (visitId: string, studies: string[], priority: string, indication: string) =>
    (await api.post<{ id: string; accession: string; study: string; created: boolean }[]>(`/radiology/visits/${visitId}/orders/`, { studies, priority, indication })).data,
};

export const PAY_LABEL: Record<PayState, string> = { PAID: 'Paid', PENDING: 'To pay', EXCEPTION: 'Emergency exception', IPD: 'IPD bill', CANCELLED: 'Cancelled', NO_CHARGE: 'No charge' };

// ---------------------------------------------------------------- phase 3: safety and compliance

export interface SafetyItem {
  key: string; label: string; kind: 'ANSWER' | 'AUTO' | 'FILE' | 'FORM_F'; passed: boolean; ok: boolean; canOverride: boolean; choices: string[] | null;
  answer: { value: string; note: string; by: string; at: string } | null;
  override: { reason: string; by: string; at: string } | null;
  detail: Record<string, unknown> | null;
}
export interface SafetyState { status: 'OPEN' | 'CLEARED' | 'OVERRIDDEN' | 'NOT_REQUIRED'; items: SafetyItem[]; protocolApproved: boolean; clearedBy: string | null; clearedAt: string | null }
export interface Protocol {
  pregnancy_modalities: string[]; pregnancy_age_min: number; pregnancy_age_max: number; mri_screen: boolean;
  creatinine_valid_days: number; contrast_consent: boolean; dose_limit_msv_year: number;
}
export interface ProtocolState { protocol: Protocol; approved: boolean; approvedBy: string | null; approvedAt: string | null }
export interface PndtRow { serialNo: string; date: string; accession: string; patient: string; uhid: string; age: number | null; study: string; indication: string; weeks: number | null; referredBy: string; sonologist: string | null; signed: boolean }
export interface Dosimetry {
  year: number; limitMsv: string; limitApproved: boolean;
  staff: { id: string; name: string; role: string; yearMsv: string; tone: 'green' | 'amber' | 'red' }[];
  readings: { id: string; staff: string; badgeNo: string; from: string; to: string; doseMsv: string; recordedBy: string }[];
}
export interface Incident {
  id: string; number: string; occurredAt: string; machine: string | null; accession: string | null; kind: string; severity: 'LOW' | 'MEDIUM' | 'HIGH';
  description: string; immediateAction: string; reportedBy: string; status: 'OPEN' | 'CLOSED'; closedBy: string | null; closedAt: string | null; closureNote: string;
}

export const radiologySafety = {
  get: async (orderId: string) => (await api.get<SafetyState>(`/radiology/orders/${orderId}/safety/`)).data,
  act: async (orderId: string, body: Record<string, unknown>) => (await api.post<SafetyState>(`/radiology/orders/${orderId}/safety/`, body)).data,
  protocol: async () => (await api.get<ProtocolState>('/radiology/admin/protocol/')).data,
  saveProtocol: async (p: Partial<Protocol>) => (await api.put<ProtocolState>('/radiology/admin/protocol/', p)).data,
  approveProtocol: async (note: string) => (await api.post<ProtocolState>('/radiology/admin/protocol/', { note })).data,
  register: async (month: string) => (await api.get<{ month: string; rows: PndtRow[]; unsigned: number }>('/radiology/pndt/register/', { params: { month } })).data,
  registerCsv: async (month: string) => {
    const res = await api.get<Blob>('/radiology/pndt/register/', { params: { month, export: 'csv' }, responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pc-pndt-register-${month}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  },
  dosimetry: async () => (await api.get<Dosimetry>('/radiology/dosimetry/')).data,
  recordDose: (body: Record<string, unknown>) => api.post('/radiology/dosimetry/', body),
  incidents: async () => (await api.get<Incident[]>('/radiology/incidents/')).data,
  reportIncident: (body: Record<string, unknown>) => api.post('/radiology/incidents/', body),
  closeIncident: (id: string, note: string) => api.post(`/radiology/incidents/${id}/close/`, { note }),
};

export const ANSWER_LABEL: Record<string, string> = {
  NOT_PREGNANT: 'Not pregnant', PREGNANT: 'Pregnant', UNSURE: 'Unsure', NONE: 'None found', PRESENT: 'Implant / metal present', NO: 'No', YES: 'Yes',
};
export const SAFETY_TONE: Record<SafetyState['status'], 'red' | 'green' | 'amber' | 'gray'> = { OPEN: 'red', CLEARED: 'green', OVERRIDDEN: 'amber', NOT_REQUIRED: 'gray' };
export const SAFETY_LABEL: Record<SafetyState['status'], string> = { OPEN: 'Checks due', CLEARED: 'Safe', OVERRIDDEN: 'Override', NOT_REQUIRED: 'No checks' };

// ---------------------------------------------------------------- phase 4: scan execution

export interface RadScan {
  id: string; status: 'IN_PROGRESS' | 'COMPLETED' | 'ABANDONED'; machine: string; machineId: string; operator: string; startedAt: string; endedAt: string | null;
  exposures: number; repeats: { reason: string; by: string; at: string }[];
  contrast: { agent: string; volumeMl: string | null; lot: string; reaction: string } | null;
  dose: { ctdiVolMgy: string | null; dlpMgyCm: string | null; dap: string | null; fluoroSeconds: number | null };
  consumables: { itemId: string; code: string; name: string; qty: number }[]; notes: string; abandonReason: string;
}
export interface StoreItem { itemId: string; code: string; name: string; unit: string; onHand: number }
export interface Downtime { id: string; machine: string; startedAt: string; endedAt: string | null; reason: string; resolution: string; reportedBy: string; closedBy: string | null; minutes: number }

export const radiologyScans = {
  worklist: async (date?: string) => (await api.get<{ date: string; orders: RadOrder[]; store: StoreItem[] }>('/radiology/technologist/', { params: date ? { date } : {} })).data,
  act: async (orderId: string, body: Record<string, unknown>) => (await api.post<RadOrder>(`/radiology/orders/${orderId}/scan/`, body)).data,
  downtime: async (machineId: string, body: { action: 'start' | 'end'; reason?: string; resolution?: string }) =>
    (await api.post<Downtime[]>(`/radiology/machines/${machineId}/downtime/`, body)).data,
  downtimeLog: async () => (await api.get<Downtime[]>('/radiology/downtime/')).data,
};

// ---------------------------------------------------------------- phase 5: reporting and critical findings

export interface ReportSection { key: string; label: string; required: boolean; default?: string; text?: string }
export interface RadReport {
  id: string; status: 'DRAFT' | 'SIGNED'; templateName: string | null; sections: ReportSection[]; author: string; authorId: string;
  critical: boolean; criticalFinding: string; createdAt: string; updatedAt: string; signedBy: string | null; signedAt: string | null;
  addenda: { id: string; text: string; by: string; at: string }[];
}
export interface CriticalCall {
  id: string; orderId: string; accession: string; patient: string; uhid: string; study: string; finding: string; raisedBy: string; raisedAt: string;
  orderingClinician: string; windowMinutes: number; minutesOpen: number; overdue: boolean;
  attempts: { at: string; outcome: string; note: string; by: string }[];
  escalations: { tier: number; label: string; at: string; notified: { name: string; role: string }[]; noOneAvailable: boolean }[];
  acknowledged: boolean; acknowledgedAt: string | null; receivedBy: string; receivedRole: string; recordedBy: string | null;
}
export interface ReportingRow {
  id: string; accession: string; priority: 'ROUTINE' | 'URGENT' | 'STAT'; status: string;
  patient: { name: string; uhid: string; gender: string }; study: { name: string; modality: string; pndt: boolean };
  scannedAt: string; dueAt: string; overdue: boolean; draftBy: string | null; mine: boolean; signedBy: string | null; critical: boolean;
}
export interface RadTemplate { id: string; name: string; modality: string | null; study: string | null; studyName: string | null; sections: ReportSection[]; active: boolean; updatedBy: string | null; updatedAt: string }

export const radiologyReports = {
  worklist: async (scope: 'todo' | 'signed') => (await api.get<ReportingRow[]>('/radiology/reporting/', { params: { scope } })).data,
  act: async (orderId: string, body: Record<string, unknown>) => (await api.post<RadOrder>(`/radiology/orders/${orderId}/report/`, body)).data,
  templates: async () => (await api.get<RadTemplate[]>('/radiology/templates/')).data,
  saveTemplate: (body: Record<string, unknown>, id?: string) => (id ? api.put(`/radiology/templates/${id}/`, body) : api.post('/radiology/templates/', body)),
  critical: async (openOnly = false) => (await api.get<CriticalCall[]>('/radiology/critical/', { params: openOnly ? { open: '1' } : {} })).data,
  criticalAct: async (id: string, body: Record<string, unknown>) => (await api.post<CriticalCall>(`/radiology/critical/${id}/`, body)).data,
};

// ---------------------------------------------------------------- phase 6: delivery and closure

export interface RadDelivery { id: string; kind: 'PRINT' | 'FILM' | 'CD' | 'DIGITAL'; kindLabel: string; version: number; handedTo: string; relation: string; idChecked: string; note: string; by: string; at: string }
export interface ReconRow {
  id: string; accession: string; date: string; patient: string; uhid: string; study: string; status: string;
  payment: { state: PayState; amount: string }; scanned: boolean; consumables: { name: string; qty: number }[]; delivered: string[]; issues: string[];
}
export interface Recon { from: string; to: string; totals: { orders: number; charged: number; paid: number; scanned: number; reported: number; issues: number }; rows: ReconRow[] }
export interface MyReport { id: string; accession: string; study: string; patient: string; signedAt: string; signedBy: string; addenda: number }

// ---------------------------------------------------------------- phase 7: operations and the Radiology store

export interface TatStat { count: number; median: number | null; p90: number | null }
export interface RadOps {
  from: string; to: string;
  volume: { ordered: number; scanned: number; reported: number; cancelled: number; byStatus: Record<string, number> };
  turnaround: { key: string; group: 'modality' | 'priority'; label: string; orderToScan: TatStat; scanToReport: TatStat; reported: number; overTarget: number }[];
  pendingReports: { count: number; overdue: number };
  downtime: { machine: string; events: number; minutes: number; open: boolean }[];
  critical: { raised: number; open: number; escalated: number; toHospitalAdmin: number; readBack: TatStat };
  cancellations: { reason: string; count: number }[];
  quality: { scans: number; repeats: number; abandoned: number; contrastReactions: number };
  machines: { inService: number; down: number };
}
export interface RadStore {
  onHand: { itemId: string; code: string; name: string; unit: string; onHand: number }[];
  rules: { itemId: string; code: string; name: string; onHand: number; min: number; max: number; below: boolean; suggest: number }[];
  requisitions: { id: string; number: string; status: string; statusLabel: string; value: string; reason: string; requestedAt: string; lines: { name: string; qty: number }[] }[];
  central: { itemId: string; code: string; name: string; unit: string; available: number }[];
  from: string; to: string;
}

export const radiologyOps = {
  dashboard: async (from: string, to: string) => (await api.get<RadOps>('/radiology/operations/', { params: { from, to } })).data,
  store: async () => (await api.get<RadStore>('/radiology/store/')).data,
  requestStock: (from: string, to: string, lines: { item_id: string; quantity: number }[], reason: string) =>
    api.post('/inventory/requisitions', { from, to, lines, reason }),
};

// ---------------------------------------------------------------- phase 8 (optional): PACS images

export interface PacsImages {
  enabled: boolean; reachable?: boolean; found?: boolean; message?: string; warning?: string | null; viewerUrl?: string;
  study?: { pacsId: string; studyInstanceUid: string; studyDate: string; description: string; series: number; matches: number };
}
export const radiologyPacs = {
  images: async (orderId: string) => (await api.get<PacsImages>(`/radiology/orders/${orderId}/images/`)).data,
  status: async () => (await api.get<{ enabled: boolean; reachable?: boolean; name?: string; version?: string; message?: string }>('/radiology/pacs/status/')).data,
};

export const radiologyDelivery = {
  handover: async (orderId: string, body: Record<string, unknown>) => (await api.post<RadOrder>(`/radiology/orders/${orderId}/handover/`, body)).data,
  verify: async (code: string) => (await api.get<{ valid: boolean; accession?: string; patient?: string; uhid?: string; study?: string; signedBy?: string; signedAt?: string; currentVersion?: number }>(`/radiology/verify/${encodeURIComponent(code)}/`)).data,
  portalAccounts: async (q: string) => (await api.get<{ id: string; name: string; email: string; phone: string | null }[]>('/radiology/portal/accounts/', { params: { q } })).data,
  linkPortal: (body: Record<string, unknown>) => api.post('/radiology/portal/link/', body),
  reconcile: async (from: string, to: string) => (await api.get<Recon>('/radiology/reconciliation/', { params: { from, to } })).data,
  myReports: async () => (await api.get<MyReport[]>('/radiology/my-reports/')).data,
  openMyReport: async (orderId: string) => {
    const res = await api.get<Blob>(`/radiology/my-reports/${orderId}/pdf/`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
};
