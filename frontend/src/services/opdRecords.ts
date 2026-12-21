// OPD records that used to live only in this browser, now saved on the hospital's server (integration plan Job A,
// Task 5; backend: apps/opd/records.py): nurse shift handovers, outside reports a patient brings (with an optional scan
// in the private file store) and the chamber assistant's contact log (patient told a report is ready, reminders).
//
// Saves throw when the server refuses or cannot be reached: the screen shows `saveError(...)`, keeps the form, and
// nothing is kept in the browser instead. Each save carries a `clientRef` made once per form, so a retry of the same
// form (a double click, a dropped response) returns the saved record instead of a second copy.
import api from './api';
import type { AssistantLogEntry, NurseHandover, PatientDocument, SharedPrescription } from './patientJourneyService';
import { historyToPrescription, type ApiRxHistory } from './rxHistory';

/** A new record's reference, made once when its form opens and sent with every retry of that form. */
export const newClientRef = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `ref-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** The day `days` before today, as the server's `since` (the hospital's own calendar day). */
export const daysAgo = (days: number, today: Date = new Date()) => ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() - days));

/* ---------- the server's shapes ---------- */

interface ApiHandover {
  id: string; clientRef: string; at: string; shift: NurseHandover['shift']; from: string; to: string; situation: string; background: string;
  assessment: string; recommendation: string; checklist: Record<string, boolean>; exceptions: string; counts: Partial<NurseHandover['counts']>;
}
interface ApiDocument {
  id: string; clientRef: string; uhid: string; patientName: string; title: string; category: PatientDocument['category']; source: string;
  reportDate: string; note: string; doctor: string; uploadedBy: string; uploadedAt: string; shownToDoctorAt: string | null;
  file: { id: string; name: string; type: string; size: number } | null;
}
interface ApiContact { id: string; clientRef: string; kind: AssistantLogEntry['kind']; ref: string; uhid: string; at: string; by: string; note: string }

const COUNTS: NurseHandover['counts'] = { triaged: 0, waiting: 0, onBeds: 0, specimensPending: 0, criticalOpen: 0 };
const toHandover = (h: ApiHandover): NurseHandover => ({
  id: h.id, at: h.at, shift: h.shift, from: h.from, to: h.to, situation: h.situation, background: h.background, assessment: h.assessment,
  recommendation: h.recommendation, checklist: h.checklist || {}, exceptions: h.exceptions || undefined, counts: { ...COUNTS, ...(h.counts || {}) },
});
const toDocument = (d: ApiDocument): PatientDocument => ({
  id: d.id, uhid: d.uhid, patientName: d.patientName, title: d.title, category: d.category, source: d.source, reportDate: d.reportDate,
  note: d.note || undefined, doctor: d.doctor || undefined, uploadedBy: d.uploadedBy, uploadedAt: d.uploadedAt,
  shownToDoctorAt: d.shownToDoctorAt || undefined, fileId: d.file?.id, fileName: d.file?.name, fileType: d.file?.type,
});
const toContact = (c: ApiContact): AssistantLogEntry => ({ id: c.id, kind: c.kind, ref: c.ref, uhid: c.uhid, at: c.at, by: c.by, note: c.note || undefined });

/** The most refs one contact-log lookup sends (the server's limit). */
const REFS_PER_CALL = 500;

export const OpdRecords = {
  /* ---------- nurse handovers ---------- */
  /** Every handover from `days` days ago to now, newest first. */
  async handoversSince(days: number): Promise<NurseHandover[]> {
    return (await api.get<ApiHandover[]>('/opd/nurse-handovers/', { params: { since: daysAgo(days) } })).data.map(toHandover);
  },
  /** Sign a handover. The signing nurse and the time are the server's (the signed-in user, now). */
  async saveHandover(h: Omit<NurseHandover, 'id' | 'at' | 'from'> & { clientRef: string }): Promise<NurseHandover> {
    const body = {
      clientRef: h.clientRef, shift: h.shift, to: h.to, situation: h.situation, background: h.background, assessment: h.assessment,
      recommendation: h.recommendation, checklist: h.checklist, exceptions: h.exceptions || '', counts: h.counts,
    };
    return toHandover((await api.post<ApiHandover>('/opd/nurse-handovers/', body)).data);
  },

  /* ---------- outside reports ---------- */
  /** Every patient's documents filed in the last `days` days, newest first. */
  async recentDocuments(days: number): Promise<PatientDocument[]> {
    return (await api.get<ApiDocument[]>('/opd/patient-documents/', { params: { since: daysAgo(days) } })).data.map(toDocument);
  },
  /** One patient's documents, however old. */
  async documentsFor(uhid: string): Promise<PatientDocument[]> {
    return (await api.get<ApiDocument[]>('/opd/patient-documents/', { params: { uhid } })).data.map(toDocument);
  },
  /** One patient's OPD prescriptions from every day, newest first (Task 6: no browser copies of old ones). */
  async prescriptionHistory(uhid: string): Promise<SharedPrescription[]> {
    return (await api.get<{ prescriptions: ApiRxHistory[] }>('/opd/prescriptions/', { params: { uhid } })).data.prescriptions.map((r) => historyToPrescription(r));
  },
  /** One doctor's prescriptions from `days` ago on, for their patients and reports; `more` = the server cut the list. */
  async prescriptionsSince(days: number, doctor: string): Promise<{ list: SharedPrescription[]; more: boolean }> {
    const { data } = await api.get<{ prescriptions: ApiRxHistory[]; more: boolean }>('/opd/prescriptions/', { params: { since: daysAgo(days), doctor } });
    return { list: data.prescriptions.map((r) => historyToPrescription(r)), more: !!data.more };
  },
  /** File an outside report, with its scan when there is one (PDF, JPG or PNG; the server checks the file). */
  async uploadDocument(
    d: { clientRef: string; uhid: string; title: string; category: PatientDocument['category']; source: string; reportDate: string; note?: string; doctor?: string },
    file?: File | null,
  ): Promise<PatientDocument> {
    const form = new FormData();
    for (const [k, v] of Object.entries(d)) if (v) form.append(k, v);
    if (file) form.append('file', file);
    return toDocument((await api.post<ApiDocument>('/opd/patient-documents/', form, { headers: { 'Content-Type': 'multipart/form-data' } })).data);
  },
  /** The doctor has seen it (the first time is kept). */
  async markDocumentShown(id: string): Promise<PatientDocument> {
    return toDocument((await api.post<ApiDocument>(`/opd/patient-documents/${id}/shown/`)).data);
  },
  /** The scan, fetched with the sign-in token (the file has no public address). */
  async documentFile(fileId: string): Promise<Blob> {
    return (await api.get<Blob>(`/files/${fileId}/content/`, { responseType: 'blob' })).data;
  },

  /* ---------- the chamber assistant's contact log ---------- */
  /** Every contact about these lab orders, follow-ups or appointments, however old. */
  async contactsFor(refs: string[]): Promise<AssistantLogEntry[]> {
    const unique = [...new Set(refs.filter(Boolean))];
    const out: AssistantLogEntry[] = [];
    for (let i = 0; i < unique.length; i += REFS_PER_CALL) {
      const part = unique.slice(i, i + REFS_PER_CALL).join(',');
      out.push(...(await api.get<ApiContact[]>('/opd/patient-contacts/', { params: { refs: part } })).data.map(toContact));
    }
    return out;
  },
  /** Log one contact (who did it and when are the server's). */
  async logContact(c: { clientRef: string; kind: AssistantLogEntry['kind']; ref: string; uhid: string; note?: string }): Promise<AssistantLogEntry> {
    return toContact((await api.post<ApiContact>('/opd/patient-contacts/', { ...c, note: c.note || '' })).data);
  },
};

/** Opens a document's scan in a new tab: fetched with the sign-in token and shown from memory (no public address). */
export const openDocumentFile = async (d: PatientDocument, notify: (msg: string, tone?: 'success' | 'error') => void) => {
  if (!d.fileId) return;
  try {
    const url = URL.createObjectURL(await OpdRecords.documentFile(d.fileId));
    if (!window.open(url, '_blank')) notify('Allow pop-ups to open the file', 'error');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch {
    notify('The scan could not be opened: the hospital server did not send it.', 'error');
  }
};
