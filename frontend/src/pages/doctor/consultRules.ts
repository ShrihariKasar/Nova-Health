// Doctor: the four stages of the new look, "sent for tests" / "reports back" and who to see next.
// No service imports, so it can be tested (docs/HEALTHRAY_GAP.md section 13).
import type { SharedQueueToken } from '../../services/patientJourneyService';
import type { HmsState } from '../../components/hms/HmsParts';
import { byChamberOrder, isCalledIn, isEmergencyTok, isInChamber, isSeen, isWaitingForDoctor } from '../assistant/chamberRules';

/** The lab fields these rules read (an AstLabOrder has them all). */
export interface LabLike {
  uhid: string;
  stage: string;
  cancelled?: boolean;
}

export type ConsultStage = 'waiting' | 'consult' | 'tests' | 'done';
export const CONSULT_STAGES: { key: ConsultStage; label: string; state: HmsState }[] = [
  { key: 'waiting', label: 'Waiting', state: 'waiting' },
  { key: 'consult', label: 'In consultation', state: 'engaged' },
  { key: 'tests', label: 'Tests pending', state: 'blocked' },
  { key: 'done', label: 'Done', state: 'done' },
];

/** The doctor sent the patient for tests (the chamber hold the consultation writes). */
export const sentForTests = (t: SharedQueueToken) => !!t.chamberHold?.startsWith('Sent for');
export const pendingFor = (t: SharedQueueToken, labs: LabLike[]) => labs.filter((o) => o.uhid === t.uhid && !o.cancelled && o.stage !== 'REPORT_GENERATED').length;
/** Sent for tests and nothing left in the lab. */
export const reportsBack = (t: SharedQueueToken, labs: LabLike[]) => sentForTests(t) && pendingFor(t, labs) === 0;

const OFF = ['NO_SHOW', 'CANCELLED'];
/** The card's stage; null for no-shows and cancelled tokens. An assistant hold stays in Waiting (flagged on the card). */
export const consultStageOf = (t: SharedQueueToken): ConsultStage | null =>
  OFF.includes(t.status) ? null : isSeen(t) ? 'done' : isInChamber(t) || isCalledIn(t) ? 'consult' : sentForTests(t) ? 'tests' : 'waiting';

/** Today's order: emergency, reports back, then chamber order; patients still at the lab come last. */
export const byConsultOrder = (labs: LabLike[]) => (a: SharedQueueToken, b: SharedQueueToken) => {
  const r = (t: SharedQueueToken) => (isEmergencyTok(t) ? 0 : reportsBack(t, labs) ? 1 : sentForTests(t) ? 3 : 2);
  return r(a) - r(b) || byChamberOrder(a, b);
};

/** "Start consultation" when the room is free: the first patient who can be seen now. */
export const nextForConsult = <T extends SharedQueueToken>(queue: T[], labs: LabLike[]): T | undefined =>
  [...queue].filter((t) => isWaitingForDoctor(t) || reportsBack(t, labs)).sort(byConsultOrder(labs))[0];

/** The one button on a patient card. */
export const cardActionOf = (t: SharedQueueToken, labs: LabLike[] = []): { label: string; primary: boolean } => {
  const s = consultStageOf(t);
  if (s === 'done') return { label: 'Print prescription', primary: false };
  if (s === 'consult') return { label: 'Open', primary: true };
  if (s === 'tests') return reportsBack(t, labs) ? { label: 'Review', primary: true } : { label: 'Open notes', primary: false };
  return { label: 'Start', primary: true };
};
