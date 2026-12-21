// Front Desk & Reception — desk fee rules: what a visit costs and how a desk payment is recorded. Signed in, the server
// numbers the receipt and keeps the fee lines on the visit; nothing is kept in this browser (Job A Task 6).
import { SharedQueueToken } from '../../services/patientJourneyService';
import { opdActions } from '../../services/opdActions';
import { DeskDoctor, ReceptionData, isCancelled, printSlip } from './receptionData';
import { deskReceiptLines } from './deskReceipt';

export type VisitKind = 'WALK_IN' | 'FOLLOW_UP' | 'EMERGENCY';
export const feeFor = (doc: DeskDoctor | undefined, kind: VisitKind, data: ReceptionData, firstVisit: boolean) => {
  const consult = !doc ? 0 : kind === 'EMERGENCY' ? doc.emergencyFee : kind === 'FOLLOW_UP' ? doc.followUpFee : doc.fee;
  const triage = Number(data.tariff.triageVitalsFee) || 0;
  // registration: the first-ever visit only, never a follow-up (12 Nov 2026; the server prices the real token)
  const reg = firstVisit && kind !== 'FOLLOW_UP' ? Number(data.tariff.intakeRegistrationFee) || 0 : 0;
  return { consult, triage, reg, total: consult + triage + reg };
};

/** Print a desk receipt from the visit: the server's receipt number and fee lines. False when pop-ups are blocked. */
export function printDeskReceipt(t: SharedQueueToken, format: (n: number) => string) {
  return printSlip('Receipt', deskReceiptLines(t, format));
}

/** Record a desk payment against an issued token: the visit is marked paid (server: cashier charge released, Accounts
 * posted, receipt numbered). Resolves the receipt number, or null if refused. A retry of a paid visit returns the same
 * number, never a second one. */
export async function recordDeskPayment(t: SharedQueueToken, mode: string, total: number) {
  return opdActions.deskFee(t, mode, total);
}


/** Money taken at the desk today, by payment mode. */
export const deskCollections = (queue: SharedQueueToken[]) => {
  const paid = queue.filter((t) => t.feePaid && !isCancelled(t));
  const by = (m: string) => paid.filter((t) => (t.paymentMode || '').toUpperCase() === m).reduce((s, t) => s + (t.totalFee || 0), 0);
  return { paid, cash: by('CASH'), upi: by('UPI'), card: by('CARD'), total: paid.reduce((s, t) => s + (t.totalFee || 0), 0) };
};
