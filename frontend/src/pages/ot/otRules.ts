// OT · new-look rules (docs/HEALTHRAY_GAP.md section 20). Pure functions and constants only, so the test can load them
// without React: the four surgery stages and the chip group, the next request "Schedule surgery" opens, the step bar and
// tabs of a surgery, the calendar's hours and positions, and the rail pages.
import type { Surgery, SurgeryStatus } from '../../services/otService';

export type OtStage = 'scheduled' | 'theatre' | 'recovery' | 'done';
export const OT_STAGES: { key: OtStage; label: string; state: 'new' | 'engaged' | 'waiting' | 'done' }[] = [
  { key: 'scheduled', label: 'Scheduled', state: 'new' },
  { key: 'theatre', label: 'In theatre', state: 'engaged' },
  { key: 'recovery', label: 'Recovery', state: 'waiting' },
  { key: 'done', label: 'Done', state: 'done' },
];
/** Scheduled; received in OT or in surgery → In theatre; recovery; back on the ward or closed → Done.
 *  Requests, cancelled and abandoned cases have no stage. */
export const otStage = (status: SurgeryStatus): OtStage | null =>
  status === 'SCHEDULED' ? 'scheduled'
    : status === 'RECEIVED_IN_OT' || status === 'IN_SURGERY' ? 'theatre'
      : status === 'IN_RECOVERY' ? 'recovery'
        : status === 'RETURNED_TO_WARD' || status === 'CLOSED' ? 'done' : null;

export type OtChip = 'all' | 'requests' | OtStage;
export const OT_CHIPS: OtChip[] = ['all', 'requests', 'scheduled', 'theatre', 'recovery', 'done'];
export const OT_CHIP_LABEL: Record<OtChip, string> = {
  all: 'All', requests: 'Requests', scheduled: 'Scheduled', theatre: 'In theatre', recovery: 'Recovery', done: 'Done',
};
/** The chips that show the calendar; Requests, Recovery and Done open as tables. */
export const OT_CALENDAR_CHIPS: OtChip[] = ['all', 'scheduled', 'theatre'];

const URGENCY_RANK: Record<string, number> = { EMERGENCY: 0, URGENT: 1, ELECTIVE: 2 };
/** "Schedule surgery": the next request to book — emergency, then urgent, then elective; the oldest first within each. */
export const nextRequest = <S extends Pick<Surgery, 'urgency' | 'requestedAt'>>(queue: S[]): S | null =>
  [...queue].sort((a, b) => (URGENCY_RANK[a.urgency] ?? 3) - (URGENCY_RANK[b.urgency] ?? 3) || +new Date(a.requestedAt) - +new Date(b.requestedAt))[0] || null;

// ---------------------------------------------------------------- the step bar of one surgery
export type CaseStep = 'requested' | 'scheduled' | 'preop' | 'theatre' | 'recovery' | 'done';
export const CASE_STEP_LABEL: Record<CaseStep, string> = {
  requested: 'Requested', scheduled: 'Scheduled', preop: 'Pre-op checklist', theatre: 'In theatre', recovery: 'Recovery', done: 'Done',
};
const STATUS_INDEX: Partial<Record<SurgeryStatus, number>> = {
  REQUESTED: 0, SCHEDULED: 1, RECEIVED_IN_OT: 3, IN_SURGERY: 3, IN_RECOVERY: 4, RETURNED_TO_WARD: 5, CLOSED: 6,
};
/** Each step done, current (the first not done) or still to come. Cancelled and abandoned cases have no steps. */
export const caseSteps = (s: Pick<Surgery, 'status' | 'preop'>): { key: CaseStep; state: 'done' | 'current' | 'todo' }[] => {
  const i = STATUS_INDEX[s.status];
  if (i === undefined) return [];
  const preopComplete = !!s.preop && s.preop.done >= s.preop.required;
  const done: Record<CaseStep, boolean> = {
    requested: i >= 1, scheduled: i >= 1, preop: preopComplete || i >= 3, theatre: i >= 4, recovery: i >= 5, done: i >= 6,
  };
  let currentSet = false;
  return (Object.keys(CASE_STEP_LABEL) as CaseStep[]).map((key) => {
    if (done[key]) return { key, state: 'done' as const };
    if (!currentSet) { currentSet = true; return { key, state: 'current' as const }; }
    return { key, state: 'todo' as const };
  });
};

// ---------------------------------------------------------------- tabs of the surgery panel
export type CaseTab = 'details' | 'theatre' | 'preop' | 'charges' | 'history';
export const CASE_TAB_LABEL: Record<CaseTab, string> = {
  details: 'Details', theatre: 'In theatre', preop: 'Pre-op checklist', charges: 'Charges', history: 'History',
};
const AFTER_RECEIVE: SurgeryStatus[] = ['RECEIVED_IN_OT', 'IN_SURGERY', 'IN_RECOVERY', 'RETURNED_TO_WARD', 'CLOSED'];
/** The same sections the old pop-up shows for each status, as tabs. */
export const caseTabs = (status: SurgeryStatus): CaseTab[] => (status === 'CANCELLED' ? ['details', 'history'] : [
  'details', ...(AFTER_RECEIVE.includes(status) ? ['theatre'] as CaseTab[] : []), 'preop', 'charges', 'history',
]);
export const defaultCaseTab = (status: SurgeryStatus): CaseTab =>
  status === 'REQUESTED' || status === 'SCHEDULED' ? 'preop'
    : status === 'RECEIVED_IN_OT' || status === 'IN_SURGERY' || status === 'IN_RECOVERY' ? 'theatre' : 'details';

// ---------------------------------------------------------------- calendar geometry
/** Minutes from the list day's midnight (local time), clipped to that day. */
export const minuteOfDay = (iso: string, day: string) =>
  Math.min(1440, Math.max(0, Math.round((+new Date(iso) - +new Date(`${day}T00:00`)) / 60000)));
/** The hours the calendar shows: 7 AM to 9 PM, widened to fit every booked case. */
export const calendarHours = (cases: Pick<Surgery, 'scheduledStart' | 'scheduledEnd'>[], day: string): [number, number] => {
  let from = 7;
  let to = 21;
  for (const c of cases) {
    if (c.scheduledStart) from = Math.min(from, Math.floor(minuteOfDay(c.scheduledStart, day) / 60));
    if (c.scheduledEnd) to = Math.max(to, Math.ceil(minuteOfDay(c.scheduledEnd, day) / 60));
  }
  return [from, Math.min(24, to)];
};

// ---------------------------------------------------------------- rail
export type OtPage = 'list' | 'mine' | 'command' | 'reviews';
export const OT_PAGE_TITLE: Record<OtPage, string> = { list: 'Theatre list', mine: 'My patients', command: 'Command view', reviews: 'Consent reviews' };
/** The same views the old look offers (plus consent reviews, which the old look opens from a banner). */
export const otPages = ({ manage, doctor }: { manage: boolean; doctor: boolean }): OtPage[] => [
  'list', ...(doctor ? ['mine'] as OtPage[] : []), ...(manage ? ['command', 'reviews'] as OtPage[] : []),
];

/** Cases that overlap in one theatre are drawn side by side: each gets a lane, and every case in an overlapping group
 *  knows how many lanes the group needs (a case clear of the others keeps the full width). */
export const layoutLanes = (items: { id: string; from: number; to: number }[]): Record<string, { lane: number; lanes: number }> => {
  const out: Record<string, { lane: number; lanes: number }> = {};
  const sorted = [...items].sort((a, b) => a.from - b.from || a.to - b.to);
  let group: string[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -1;
  const close = () => { for (const id of group) out[id].lanes = laneEnds.length; group = []; laneEnds = []; };
  for (const it of sorted) {
    if (it.from >= groupEnd) { close(); groupEnd = -1; }
    let lane = laneEnds.findIndex((end) => end <= it.from);
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(it.to); } else laneEnds[lane] = it.to;
    out[it.id] = { lane, lanes: 1 };
    group.push(it.id);
    groupEnd = Math.max(groupEnd, it.to);
  }
  close();
  return out;
};

// ---------------------------------------------------------------- many theatres
/** The theatres the calendar shows: the user's picks in the board's order; nothing saved, or nothing that still
 *  matches, shows every theatre. */
export const pickTheatres = <T extends { id: string }>(theatres: T[], picked: string[] | null): T[] => {
  const shown = picked ? theatres.filter((t) => picked.includes(t.id)) : [];
  return shown.length ? shown : theatres;
};
export type CalendarLayout = 'columns' | 'rows';
/** Up to six theatres read best as columns; past six the calendar turns sideways (one row per theatre). */
export const defaultLayout = (theatres: number): CalendarLayout => (theatres > 6 ? 'rows' : 'columns');
export const theatrePickerLabel = (shown: number, total: number) => (shown >= total ? `All ${total}` : `${shown} of ${total}`);
/** The picker and layout are remembered on this computer, per user. */
export const calendarPrefsKey = (userId: string) => `hms.ot.calendar.${userId}`;
export const readCalendarPrefs = (raw: string | null): { theatres: string[] | null; layout: CalendarLayout | null } => {
  try {
    const v = JSON.parse(raw || 'null');
    return {
      theatres: Array.isArray(v?.theatres) && v.theatres.every((x: unknown) => typeof x === 'string') ? v.theatres : null,
      layout: v?.layout === 'columns' || v?.layout === 'rows' ? v.layout : null,
    };
  } catch { return { theatres: null, layout: null }; }
};
