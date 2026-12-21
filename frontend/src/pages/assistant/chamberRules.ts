// OPD chamber desk: the queue rules, the four stages of the new look and the readiness checklist.
// No service imports, so it can be tested and shared (assistantData.ts re-exports everything here).
import type { SharedLabOrder, SharedQueueToken } from '../../services/patientJourneyService';
import type { HmsState } from '../../components/hms/HmsParts';

export interface AstLabOrder extends SharedLabOrder {
  cancelled: boolean;
  /** Minutes the order has been open, and the test's turnaround target (server orders only) */
  ageMin: number | null;
  tatMin: number | null;
}

/* ---------------- chamber queue rules ---------------- */

const CLOSED = ['COMPLETED', 'NO_SHOW', 'CANCELLED'];
export const isInChamber = (t: SharedQueueToken) => t.status === 'IN_CONSULTATION' && t.callingStatus === 'ACCEPTED';
export const isCalledIn = (t: SharedQueueToken) => t.status === 'IN_CONSULTATION' && t.callingStatus === 'CALLING';
export const isWaitingForDoctor = (t: SharedQueueToken) => !CLOSED.includes(t.status) && t.status !== 'IN_CONSULTATION' && !t.chamberHold;
export const isOnHold = (t: SharedQueueToken) => !CLOSED.includes(t.status) && t.status !== 'IN_CONSULTATION' && !!t.chamberHold;
export const isSeen = (t: SharedQueueToken) => t.status === 'COMPLETED';
export const isReady = (t: SharedQueueToken) => t.status === 'READY_FOR_DOCTOR' || t.status === 'TRIAGED';
export const isEmergencyTok = (t: SharedQueueToken) => t.priority === 'EMERGENCY' || t.status === 'EMERGENCY';
const rank = (t: SharedQueueToken) => (isEmergencyTok(t) ? 0 : t.priority === 'URGENT' || t.priority === 'VIP' ? 1 : isReady(t) ? 2 : 3);
/** Chamber order: emergency, urgent / VIP, triaged and ready, then token number. */
export const byChamberOrder = (a: SharedQueueToken, b: SharedQueueToken) => rank(a) - rank(b) || a.token - b.token;

export const chamberStatus = (t: SharedQueueToken): { label: string; tone: 'gray' | 'green' | 'amber' | 'red' | 'blue' | 'dark' } => {
  if (t.status === 'COMPLETED') return t.handoff ? { label: 'Sent out', tone: 'gray' } : { label: 'Seen — check out', tone: 'amber' };
  if (t.status === 'NO_SHOW') return { label: 'No-show', tone: 'gray' };
  if (t.status === 'CANCELLED') return { label: 'Cancelled', tone: 'gray' };
  if (isInChamber(t)) return { label: 'In chamber', tone: 'green' };
  if (isCalledIn(t)) return { label: 'Called in', tone: 'blue' };
  if (t.chamberHold) return { label: 'On hold', tone: 'gray' };
  if (isEmergencyTok(t)) return { label: 'Emergency', tone: 'red' };
  if (isReady(t)) return { label: 'Ready', tone: 'green' };
  if (t.status === 'IN_TRIAGE') return { label: 'With nurse', tone: 'blue' };
  return { label: 'Waiting for nurse', tone: 'amber' };
};

/* ---------------- pre-consultation readiness ---------------- */

export interface ReadyItem {
  key: string;
  label: string;
  ok: boolean;
  hint: string;
}
/** Computed from the record — nothing is ticked by hand. */
export const readiness = (t: SharedQueueToken, labs: AstLabOrder[]): ReadyItem[] => {
  const pending = labs.filter((o) => o.uhid === t.uhid && !o.cancelled && o.stage !== 'REPORT_GENERATED');
  const allergies = t.assessment?.allergies?.length ? t.assessment.allergies : t.allergies || [];
  return [
    { key: 'vitals', label: 'Vitals recorded', ok: !!t.vitals?.bp, hint: t.vitals?.bp ? `BP ${t.vitals.bp}${t.vitals.recordedBy ? ` · ${t.vitals.recordedBy}` : ''}` : 'Not yet — nurse triage or record basic vitals' },
    { key: 'allergies', label: 'Allergies asked', ok: allergies.length > 0, hint: allergies.length ? allergies.join(', ') : 'Not recorded' },
    { key: 'fee', label: 'Consultation fee', ok: !!t.feePaid || !(t.totalFee || 0), hint: t.feePaid ? `Paid${t.paymentMode ? ` · ${t.paymentMode}` : ''}` : (t.totalFee || 0) > 0 ? 'Not paid — send to the cash counter' : 'No fee' },
    { key: 'labs', label: 'Reports back', ok: pending.length === 0, hint: pending.length ? `${pending.length} lab test${pending.length === 1 ? '' : 's'} still in progress` : 'Nothing pending' },
  ];
};
export const readyPct = (items: ReadyItem[]) => Math.round((items.filter((i) => i.ok).length / items.length) * 100);

/* ---------------- vitals for the patient panel (F17, 15 Dec 2026) ---------------- */

export type VitalTone = 'normal' | 'amber' | 'red';
export interface VitalTile {
  key: string;
  label: string;
  value: string;
  unit: string;
  tone: VitalTone;
}
// One parameter's NEWS2 points, the same limits as news2() in nurse/triageRules.ts: 0 normal, 1–2 amber, 3 red.
const toneOf = (points: number): VitalTone => (points >= 3 ? 'red' : points > 0 ? 'amber' : 'normal');
const sbpPoints = (s: number) => (s <= 90 ? 3 : s <= 100 ? 2 : s <= 110 ? 1 : s <= 219 ? 0 : 3);
const pulsePoints = (h: number) => (h <= 40 ? 3 : h <= 50 ? 1 : h <= 90 ? 0 : h <= 110 ? 1 : h <= 130 ? 2 : 3);
const spo2Points = (s: number) => (s <= 91 ? 3 : s <= 93 ? 2 : s <= 95 ? 1 : 0);
const rrPoints = (r: number) => (r <= 8 ? 3 : r <= 11 ? 1 : r <= 20 ? 0 : r <= 24 ? 2 : 3);
const tempPoints = (f: number) => {
  const c = ((f - 32) * 5) / 9;
  return c <= 35.0 ? 3 : c <= 36.0 ? 1 : c <= 38.0 ? 0 : c <= 39.0 ? 1 : 2;
};
const AVPU_LABEL: Record<string, string> = { A: 'Alert', C: 'New confusion', V: 'Voice', P: 'Pain', U: 'Unresponsive' };
const recorded = (n?: number | null): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** Every vital the nurse (or the assistant) recorded, in the nurse's order; a value not recorded gets no tile. */
export const vitalTiles = (v: SharedQueueToken['vitals']): VitalTile[] => {
  if (!v) return [];
  const out: VitalTile[] = [];
  const add = (key: string, label: string, value: string, unit: string, tone: VitalTone = 'normal') => out.push({ key, label, value, unit, tone });
  if (v.bp) {
    const sys = Number(/^\s*(\d{2,3})\s*\//.exec(v.bp)?.[1]);
    add('bp', 'BP', v.bp, 'mmHg', sys ? toneOf(sbpPoints(sys)) : 'normal');
  }
  if (recorded(v.pulse)) add('pulse', 'Pulse', String(v.pulse), '/min', toneOf(pulsePoints(v.pulse)));
  if (recorded(v.temp)) add('temp', 'Temp', String(v.temp), '°F', toneOf(tempPoints(v.temp)));
  if (recorded(v.spo2)) add('spo2', 'SpO₂', String(v.spo2), '%', toneOf(spo2Points(v.spo2)));
  if (recorded(v.respiratoryRate)) add('rr', 'Resp', String(v.respiratoryRate), '/min', toneOf(rrPoints(v.respiratoryRate)));
  if (recorded(v.weight)) add('weight', 'Weight', String(v.weight), 'kg');
  if (recorded(v.height)) add('height', 'Height', String(v.height), 'cm');
  if (recorded(v.bmi)) add('bmi', 'BMI', String(v.bmi), '');
  if (recorded(v.rbs)) add('rbs', 'Sugar (RBS)', String(v.rbs), 'mg/dL');
  if (typeof v.painScale === 'number') add('pain', 'Pain', `${v.painScale}/10`, '');
  if (v.onOxygen) add('oxygen', 'Oxygen', 'On oxygen', '', 'amber');
  if (v.avpu) add('avpu', 'Alertness', AVPU_LABEL[v.avpu] || v.avpu, '', v.avpu === 'A' ? 'normal' : 'red');
  return out;
};

/* ---------------- new look: four stages ---------------- */

export type ChamberStage = 'ready' | 'called' | 'with' | 'tests';
export const CHAMBER_STAGES: { key: ChamberStage; label: string; state: HmsState }[] = [
  { key: 'ready', label: 'Ready', state: 'waiting' },
  { key: 'called', label: 'Called', state: 'new' },
  { key: 'with', label: 'With doctor', state: 'engaged' },
  { key: 'tests', label: 'Sent for tests', state: 'blocked' },
];
/** The board column of a token; null once seen, no-show or cancelled. Every hold counts as Sent for tests. */
export const chamberStageOf = (t: SharedQueueToken): ChamberStage | null =>
  isInChamber(t) ? 'with' : isCalledIn(t) ? 'called' : isOnHold(t) ? 'tests' : isWaitingForDoctor(t) ? 'ready' : null;

/** The patient in, or being called into, the chamber. */
export const busyOf = <T extends SharedQueueToken>(queue: T[]): T | undefined => queue.find((t) => isInChamber(t) || isCalledIn(t));
/** "Call in": the first Ready patient in chamber order; nobody while the chamber is busy. */
export const nextToCall = <T extends SharedQueueToken>(queue: T[]): T | undefined =>
  busyOf(queue) ? undefined : [...queue].filter(isWaitingForDoctor).sort(byChamberOrder)[0];
