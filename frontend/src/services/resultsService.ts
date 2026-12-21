// Results follow the patient (12 Nov 2026; server: opd/results.py). Signed lab and radiology reports of OPD visits wait on
// the patient until a doctor marks them reviewed. The server sends the findings to doctors only.
import api from './api';

export interface ResultReport {
  critical: boolean;
  signedBy: string;
  sections?: { label: string; text: string }[];          // radiology
  values?: { name: string; value: string; unit: string; range: string; flag: string; abnormal: boolean }[];   // lab
  remarks?: string;
}
export interface WaitingResult {
  kind: 'LAB' | 'RADIOLOGY'; id: string; test: string; signedAt: string; patient: string; uhid: string;
  orderedBy: string; department: string; visit: string; daysWaiting: number; overdue: boolean;
  notes: { text: string; by: string; at: string }[];
  report?: ResultReport;   // sent with the row to doctors only
  /** The doctor, their assistant or the department nurse may read it (fetched one at a time, logged) */
  canRead?: boolean;
  /** history only: who reviewed it (null while waiting) */
  reviewed?: { by: string; at: string; note: string } | null;
  /** plan B (17 Dec 2026): 'IPD' for a test done during a hospital stay; 'ED' in Emergency; 'WALK_IN' from an outside
   *  prescription (patient-history plan). Only 'OPD' reports are reviewed from OPD. */
  source?: 'OPD' | 'IPD' | 'ED' | 'WALK_IN';
  /** the admission number of an IPD lab test ('' when not known) */
  admission?: string;
}

export const resultsService = {
  forPatient: async (uhid: string): Promise<WaitingResult[]> =>
    (await api.get(`/opd/results/patient/${encodeURIComponent(uhid)}/`)).data.results || [],
  /** A doctor: the reports of tests they ordered not reviewed yet. An assistant: those of the doctors they assist. */
  /** Every signed report of the patient, reviewed or not (findings fetched with read()). */
  history: async (uhid: string): Promise<WaitingResult[]> =>
    (await api.get(`/opd/results/history/${encodeURIComponent(uhid)}/`)).data.results || [],
  mine: async (): Promise<WaitingResult[]> => (await api.get('/opd/results/mine/')).data.results || [],
  read: async (r: Pick<WaitingResult, 'kind' | 'id'>): Promise<ResultReport> => (await api.get(`/opd/results/${r.kind}/${r.id}/`)).data.report,
  review: async (r: WaitingResult, note = '') => {
    const d = (await api.post('/opd/results/review/', { kind: r.kind, id: r.id, note })).data;
    window.dispatchEvent(new Event('nh_results_changed'));   // the report list on the same screen refreshes
    return d;
  },
  note: async (r: WaitingResult, text: string) => (await api.post('/opd/results/note/', { kind: r.kind, id: r.id, text })).data,
};

export const resultError = (e: unknown, fallback: string) =>
  String((e as { response?: { data?: { error?: string; detail?: string } } })?.response?.data?.error
    || (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail || fallback);
