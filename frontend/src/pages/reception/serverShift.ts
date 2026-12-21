// The reception desk's counter shift comes from the server (integration D2, docs/HEALTHRAY_GAP.md 28.1): GET
// /billing/shifts/current/ is the desk user's own shift, opened and closed through /billing/shifts/open|close/.
// Before, the browser kept its own shift and, when none was stored, made one up ("Desk #1", a float of 150), so every
// computer had its own drawer. Desk fees count in the server shift (backend B13), so the closing count is checked there.
// Pure (no server call), so the tests can load it; receptionData.ts makes the calls.
import type { DailyCounterSession } from '../../services/patientJourneyService';

export interface ServerCounter { code: string; name: string; location: string; occupied_by: string | null }
export interface ServerTender { tender: string; expected: number | null; counted: number | null; variance: number }
export interface ServerShiftSummary {
  has_active_shift: boolean;
  shift_id: string | null;
  counter_code: string | null;
  counter_name: string | null;
  cashier_name: string | null;
  started_at: string | null;
  status: string | null;
  opening_float: number;
  expected_cash_in_drawer: number;
  cash_collected: number;
  upi_collected: number;
  card_collected: number;
  counters?: ServerCounter[];
  closing?: { submitted_at: string | null; cashier_note?: string; tenders: ServerTender[] };
}
/** loading: not answered yet; ok: the server answered; failed: the last refresh did not reach it. */
export type CounterState = 'loading' | 'ok' | 'failed';

/** The server refuses a closing difference explained in fewer characters than this. */
export const MIN_NOTE = 5;

const hhmm = (iso: string | null | undefined) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '—';
};
const dayLabel = (iso: string | null | undefined) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? `Shift of ${d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}` : '';
};

/** The desk's session from the server shift. Nothing is invented: no answer yet, or no shift, is a closed counter.
 *  A failed refresh keeps the last shift the server confirmed. */
export const deskSessionFrom = (summary: ServerShiftSummary | null, state: CounterState): DailyCounterSession => {
  const closed = (label: string): DailyCounterSession => ({ id: '', counterNumber: label, receptionistName: '', shift: '', openedAt: '—', status: 'CLOSED', openingFloat: 0 });
  if (!summary) return closed(state === 'failed' ? 'Counter not confirmed' : 'Checking counter…');
  if (!summary.shift_id || !summary.status) return closed('No counter open');
  const session: DailyCounterSession = {
    id: summary.shift_id,
    counterNumber: summary.counter_name || summary.counter_code || 'Counter',
    receptionistName: summary.cashier_name || '',
    shift: dayLabel(summary.started_at),
    openedAt: hhmm(summary.started_at),
    status: summary.has_active_shift ? 'OPEN' : 'CLOSED',
    openingFloat: Number(summary.opening_float) || 0,
    expectedCash: Number(summary.expected_cash_in_drawer) || 0,
  };
  if (!summary.has_active_shift && summary.closing) {
    const cash = summary.closing.tenders.find((t) => t.tender === 'CASH');
    session.closedAt = hhmm(summary.closing.submitted_at);
    session.closedBy = summary.cashier_name || undefined;
    session.notes = summary.closing.cashier_note || undefined;
    if (cash) {
      session.countedCash = cash.counted ?? undefined;
      session.expectedCash = cash.expected ?? session.expectedCash;
      session.variance = cash.variance;
    }
  }
  return session;
};

/** What happens to a closed shift, in plain words ('' while it is open). */
export const shiftStatusNote = (status: string | null | undefined): string =>
  status === 'PENDING_APPROVAL' ? 'Waiting for billing sign-off'
    : status === 'UNDER_INVESTIGATION' ? 'Billing is looking into the difference'
      : status === 'CLOSED' ? 'Signed off by billing' : '';

/** The server asks for a note on any cash difference, however small. */
export const closeNeedsNote = (variance: number) => Math.abs(variance) >= 0.005;

export const openShiftBody = (counterCode: string, float: string) => ({ counter_code: counterCode, opening_float: Number(float) || 0 });

/** UPI and card are not counted at the desk, so the server takes its own totals for them. */
export const closeShiftBody = (counted: string, note: string, handedTo: string) => ({
  physical_cash_count: Number(counted) || 0,
  notes: [note.trim(), handedTo.trim() ? `handed over to ${handedTo.trim()}` : ''].filter(Boolean).join(' · '),
});

/** The server's reason for refusing, else the given message. */
export const serverError = (err: unknown, fallback: string): string => {
  const data = (err as { response?: { data?: { error?: string; detail?: string } } })?.response?.data;
  return data?.error || data?.detail || fallback;
};
