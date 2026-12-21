// Corrections to a completed consultation (13 Nov 2026; server: opd/corrections.py). The note is never edited: the
// treating doctor (or the department head) adds a dated, signed addendum with the reason, shown under the original.
import api from './api';

export type AddendumPart = 'DIAGNOSIS' | 'HISTORY' | 'EXAMINATION' | 'ADVICE' | 'PRESCRIPTION' | 'OTHER';
export const ADDENDUM_PARTS: { value: AddendumPart; label: string }[] = [
  { value: 'DIAGNOSIS', label: 'Diagnosis' }, { value: 'HISTORY', label: 'History' }, { value: 'EXAMINATION', label: 'Examination' },
  { value: 'ADVICE', label: 'Advice' }, { value: 'PRESCRIPTION', label: 'Prescription' }, { value: 'OTHER', label: 'Other' },
];

export interface Addendum { id: string; part: AddendumPart; partLabel: string; text: string; reason: string; by: string; at: string }
export interface PastConsultation {
  id: string; patient: string; uhid: string; visit: string; date: string; department: string; doctor: string;
  complaint: string; history: string; examination: string; diagnosis: string; icd10: string[]; advice: string;
  canAdd: boolean; addenda: Addendum[];
}

export const correctionsService = {
  /** The doctor's completed consultations: the chosen days (both included), or the last 90 days without a range (old
   *  look). `more` when the server cut the list at 300 (dates plan, 17 Dec 2026). */
  mine: async (range?: { from: string; to: string }): Promise<{ consultations: PastConsultation[]; more: boolean }> => {
    const d = (await api.get('/opd/consultations/mine/', { params: range ? { from: range.from, to: range.to } : undefined })).data;
    return { consultations: d.consultations || [], more: !!d.more };
  },
  add: async (id: string, part: AddendumPart, text: string, reason: string): Promise<PastConsultation> =>
    (await api.post(`/opd/consultations/${id}/addenda/`, { part, text, reason })).data.consultation,
};
