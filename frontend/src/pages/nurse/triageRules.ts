// OPD nurse: the triage queue rules, the three stages of the new look and the NEWS2 early warning score.
// No service imports, so it can be tested and shared (nurseData.ts re-exports everything here).
import type { SharedQueueToken } from '../../services/patientJourneyService';
import type { HmsState } from '../../components/hms/HmsParts';

/* ---------------- queue rules ---------------- */

export const TRIAGE_POINT = 'Triage station';
/** Waiting for the nurse: not yet triaged and not already called in by a doctor. */
export const isToTriage = (t: SharedQueueToken) => (t.status === 'WAITING' || t.status === 'EMERGENCY' || t.status === 'HOLD') && !(t.callingStatus === 'CALLING' && !t.callPoint);
export const isCalledToTriage = (t: SharedQueueToken) => t.callingStatus === 'CALLING' && t.callPoint === TRIAGE_POINT && t.status !== 'COMPLETED';
export const isInTriage = (t: SharedQueueToken) => t.status === 'IN_TRIAGE';
export const isReadyForDoctor = (t: SharedQueueToken) => t.status === 'READY_FOR_DOCTOR' || t.status === 'TRIAGED';
export const isEmergency = (t: SharedQueueToken) => t.priority === 'EMERGENCY' || t.status === 'EMERGENCY';
export const NURSE_ACTIVE = (t: SharedQueueToken) => isToTriage(t) || isInTriage(t) || isReadyForDoctor(t);
const rank = (t: SharedQueueToken) => (isEmergency(t) ? 0 : t.priority === 'URGENT' || t.priority === 'VIP' ? 1 : 2);
export const byTriageOrder = (a: SharedQueueToken, b: SharedQueueToken) => rank(a) - rank(b) || a.token - b.token;

export const NURSE_STATUS: Record<string, { label: string; tone: 'gray' | 'green' | 'amber' | 'red' | 'blue' | 'dark' }> = {
  WAITING: { label: 'To triage', tone: 'amber' },
  HOLD: { label: 'On hold', tone: 'gray' },
  EMERGENCY: { label: 'Emergency', tone: 'red' },
  IN_TRIAGE: { label: 'In triage', tone: 'blue' },
  TRIAGED: { label: 'Ready for doctor', tone: 'green' },
  READY_FOR_DOCTOR: { label: 'Ready for doctor', tone: 'green' },
  IN_CONSULTATION: { label: 'With doctor', tone: 'gray' },
  COMPLETED: { label: 'Seen', tone: 'gray' },
  NO_SHOW: { label: 'No-show', tone: 'gray' },
  CANCELLED: { label: 'Cancelled', tone: 'gray' },
};
export const nurseStatusOf = (t: SharedQueueToken) => (isCalledToTriage(t) ? { label: 'Called to triage', tone: 'blue' as const } : NURSE_STATUS[t.status] || { label: t.status, tone: 'gray' as const });

/* ---------------- new look: three stages ---------------- */

export type TriageStage = 'waiting' | 'triage' | 'ready';
export const TRIAGE_STAGES: { key: TriageStage; label: string; state: HmsState }[] = [
  { key: 'waiting', label: 'Waiting', state: 'waiting' },
  { key: 'triage', label: 'In triage', state: 'engaged' },
  { key: 'ready', label: 'Ready for doctor', state: 'done' },
];
/** The nurse's stage of a token; null once the doctor has it (not on the nurse list). */
export const triageStageOf = (t: SharedQueueToken): TriageStage | null => (isInTriage(t) ? 'triage' : isReadyForDoctor(t) ? 'ready' : isToTriage(t) ? 'waiting' : null);

/** "Start triage": the patient already in triage first, else the next waiting one (emergencies, then token order). */
export const nextForTriage = <T extends SharedQueueToken>(queue: T[]): T | undefined =>
  [...queue].filter(isInTriage).sort(byTriageOrder)[0] || [...queue].filter(isToTriage).sort(byTriageOrder)[0];

/** The one button on a table row. */
export const rowActionOf = (t: SharedQueueToken): { label: string; primary: boolean } | null => {
  const s = triageStageOf(t);
  return s === 'waiting' ? { label: 'Start', primary: true } : s === 'triage' ? { label: 'Continue', primary: true } : s === 'ready' ? { label: 'Amend', primary: false } : null;
};

/** "BP 150/95 · SpO₂ 97% · NEWS2 3" — what the nurse recorded, in one line. */
export const vitalsSummary = (t: SharedQueueToken) => {
  const v = t.vitals;
  if (!v) return '';
  return [v.bp && `BP ${v.bp}`, v.spo2 !== undefined && v.spo2 !== null && `SpO₂ ${v.spo2}%`, v.news2 !== undefined && v.news2 !== null && `NEWS2 ${v.news2}`].filter(Boolean).join(' · ');
};

/* ---------------- NEWS2 early warning score (RCP 2017, SpO2 scale 1) ---------------- */

export interface Obs {
  rr?: number;
  spo2?: number;
  sbp?: number;
  pulse?: number;
  avpu?: 'A' | 'C' | 'V' | 'P' | 'U';
  tempF?: number;
  onOxygen?: boolean;
}
export type NewsBand = 'LOW' | 'LOW_MEDIUM' | 'MEDIUM' | 'HIGH';
export interface NewsResult {
  score: number;
  band: NewsBand;
}

const n = (v: unknown) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? undefined : Number(v));

/** Null when a parameter is missing or the patient is under 16 (NEWS2 is validated for adults only). */
export function news2(o: Obs, age?: number): NewsResult | null {
  const rr = n(o.rr);
  const spo2 = n(o.spo2);
  const sbp = n(o.sbp);
  const hr = n(o.pulse);
  const tf = n(o.tempF);
  if (age !== undefined && age !== null && Number(age) > 0 && Number(age) < 16) return null;
  if (rr === undefined || spo2 === undefined || sbp === undefined || hr === undefined || tf === undefined || !o.avpu) return null;
  const tc = ((tf - 32) * 5) / 9;
  const parts = [
    rr <= 8 ? 3 : rr <= 11 ? 1 : rr <= 20 ? 0 : rr <= 24 ? 2 : 3,
    spo2 <= 91 ? 3 : spo2 <= 93 ? 2 : spo2 <= 95 ? 1 : 0,
    o.onOxygen ? 2 : 0,
    sbp <= 90 ? 3 : sbp <= 100 ? 2 : sbp <= 110 ? 1 : sbp <= 219 ? 0 : 3,
    hr <= 40 ? 3 : hr <= 50 ? 1 : hr <= 90 ? 0 : hr <= 110 ? 1 : hr <= 130 ? 2 : 3,
    o.avpu === 'A' ? 0 : 3,
    tc <= 35.0 ? 3 : tc <= 36.0 ? 1 : tc <= 38.0 ? 0 : tc <= 39.0 ? 1 : 2,
  ];
  const score = parts.reduce((s, x) => s + x, 0);
  const band: NewsBand = score >= 7 ? 'HIGH' : score >= 5 ? 'MEDIUM' : parts.includes(3) ? 'LOW_MEDIUM' : 'LOW';
  return { score, band };
}

export const NEWS_BAND: Record<NewsBand, { label: string; tone: 'green' | 'amber' | 'red'; action: string; intervalMin: number }> = {
  LOW: { label: 'Low', tone: 'green', action: 'Routine observations.', intervalMin: 60 },
  LOW_MEDIUM: { label: 'Low–medium', tone: 'amber', action: 'One parameter scores 3 — ask the doctor to review.', intervalMin: 30 },
  MEDIUM: { label: 'Medium', tone: 'amber', action: 'Urgent doctor review. Observe at least every 30 minutes.', intervalMin: 30 },
  HIGH: { label: 'High', tone: 'red', action: 'Emergency response — call the doctor now and consider a Code Blue.', intervalMin: 15 },
};
export const bandOfScore = (score?: number): NewsBand | null => (score === undefined || score === null ? null : score >= 7 ? 'HIGH' : score >= 5 ? 'MEDIUM' : 'LOW');

export const parseBp = (bp?: string) => {
  const m = /^(\d{2,3})\s*\/\s*(\d{2,3})$/.exec((bp || '').trim());
  return m ? { sys: Number(m[1]), dia: Number(m[2]) } : null;
};

/* ---------------- vital-sign form ---------------- */

export interface ObsForm {
  sys: string;
  dia: string;
  pulse: string;
  temp: string;
  spo2: string;
  rr: string;
  avpu: '' | 'A' | 'C' | 'V' | 'P' | 'U';
  onOxygen: boolean;
}
export const EMPTY_OBS: ObsForm = { sys: '', dia: '', pulse: '', temp: '', spo2: '', rr: '', avpu: '', onOxygen: false };
export const obsOf = (f: ObsForm): Obs => ({
  rr: f.rr ? Number(f.rr) : undefined,
  spo2: f.spo2 ? Number(f.spo2) : undefined,
  sbp: f.sys ? Number(f.sys) : undefined,
  pulse: f.pulse ? Number(f.pulse) : undefined,
  tempF: f.temp ? Number(f.temp) : undefined,
  avpu: f.avpu || undefined,
  onOxygen: f.onOxygen,
});
