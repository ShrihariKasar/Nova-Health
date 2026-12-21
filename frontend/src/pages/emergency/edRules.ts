// Emergency · new-look rules (docs/HEALTHRAY_GAP.md section 19). Pure functions and constants only, so the test can load
// them without React: the four case stages, the single chip group over the board, the order of waiting patients, the
// readable text colour on a triage band, the patient tabs per role and the rail pages per role.
// The role sets mirror EmergencyWorkspace.tsx (and apps/emergency/permissions.py on the server).
import type { EdVisit, TriageCategory } from '../../services/emergencyService';

export type EdStage = 'arrived' | 'triaged' | 'treatment' | 'disposed';
export const ED_STAGES: { key: EdStage; label: string; state: 'new' | 'waiting' | 'engaged' | 'checkout' }[] = [
  { key: 'arrived', label: 'Arrived', state: 'new' },
  { key: 'triaged', label: 'Triaged', state: 'waiting' },
  { key: 'treatment', label: 'Under treatment', state: 'engaged' },
  { key: 'disposed', label: 'Disposed', state: 'checkout' },
];

type StageInput = Pick<EdVisit, 'state'>;
/** ARRIVED → Arrived; TRIAGED → Triaged; under treatment or observation → Under treatment; decision made (admit / OT /
 *  discharge, waiting to leave) or brought dead → Disposed. Closed cases are not on the board. */
export const edStage = (v: StageInput): EdStage =>
  v.state === 'ARRIVED' ? 'arrived' : v.state === 'TRIAGED' ? 'triaged'
    : v.state === 'UNDER_TREATMENT' || v.state === 'OBSERVATION' ? 'treatment' : 'disposed';

export type EdChip = 'all' | EdStage | 'unknown' | 'mlc';
export const ED_CHIPS: EdChip[] = ['all', 'arrived', 'triaged', 'treatment', 'disposed', 'unknown', 'mlc'];
export const ED_CHIP_LABEL: Record<EdChip, string> = {
  all: 'All', arrived: 'Arrived', triaged: 'Triaged', treatment: 'Under treatment', disposed: 'Disposed', unknown: 'Unidentified', mlc: 'MLC',
};

type ChipInput = Pick<EdVisit, 'state' | 'isMlc'> & { patient: Pick<EdVisit['patient'], 'isTemporary'> };
export const edChipMatch = (chip: EdChip, v: ChipInput) =>
  chip === 'all' || (chip === 'unknown' ? v.patient.isTemporary : chip === 'mlc' ? v.isMlc : edStage(v) === chip);

// RED first (life-threatening), then patients not yet triaged (severity unknown: triage them next), then ORANGE → BLUE
const RANK: Record<string, number> = { IMMEDIATE: 0, none: 1, VERY_URGENT: 2, URGENT: 3, STANDARD: 4, NON_URGENT: 5 };
type SortInput = Pick<EdVisit, 'triageCategory'> & { timers: Pick<EdVisit['timers'], 'sinceArrival'> };
export const sortWaiting = <V extends SortInput>(list: V[]): V[] =>
  [...list].sort((a, b) => RANK[a.triageCategory || 'none'] - RANK[b.triageCategory || 'none'] || (b.timers.sinceArrival ?? 0) - (a.timers.sinceArrival ?? 0));

/** Text on a full triage band: light on red and blue, dark on orange, yellow and green (each at least 4.5:1). */
export const bandInk = (c: TriageCategory | null): 'light' | 'dark' => (c === 'IMMEDIATE' || c === 'NON_URGENT' ? 'light' : 'dark');

// ---------------------------------------------------------------- roles
const ADMINS = ['HOSPITAL_ADMIN', 'SUPER_ADMIN'];
const IN_CHARGE = ['DEPARTMENT_ADMIN', ...ADMINS];
const clinical = (r: string) => ['NURSE', 'DOCTOR', ...IN_CHARGE].includes(r);           // canTriage
const registers = (r: string) => ['RECEPTIONIST', 'NURSE', 'DOCTOR', ...IN_CHARGE].includes(r);  // canRegister
const identifies = (r: string) => ['RECEPTIONIST', ...IN_CHARGE].includes(r);           // canIdentify

export type RecordTab = 'triage' | 'orders' | 'notes' | 'decision' | 'legal' | 'identify';
export const RECORD_TAB_LABEL: Record<RecordTab, string> = {
  triage: 'Triage', orders: 'Orders & tasks', notes: 'Notes', decision: 'Decision', legal: 'Legal & bill', identify: 'Identify',
};
/** The same sections the old pop-up shows to each role, split into tabs. Legal & bill is for everyone (the bill shows to all). */
export const recordTabs = (role: string, unidentified: boolean): RecordTab[] => [
  ...(clinical(role) ? ['triage', 'orders', 'notes', 'decision'] as RecordTab[] : []),
  'legal',
  ...(unidentified && identifies(role) ? ['identify'] as RecordTab[] : []),
];
export const defaultTab = (role: string, unidentified: boolean): RecordTab =>
  role === 'DOCTOR' ? 'orders' : clinical(role) ? 'triage' : unidentified && identifies(role) ? 'identify' : 'legal';

export type EdPage = 'board' | 'cosign' | 'command' | 'mlc' | 'bills' | 'sets';
export const ED_PAGE_TITLE: Record<EdPage, string> = {
  board: 'Live board', cosign: 'Co-signs', command: 'Command view', mlc: 'MLC register', bills: 'ED bills', sets: 'Order sets',
};
/** The rail by role: the same header buttons the old look shows each role, as pages. */
export const edPages = (role: string): EdPage[] => [
  'board',
  ...(role === 'DOCTOR' || IN_CHARGE.includes(role) ? ['cosign'] as EdPage[] : []),
  ...(IN_CHARGE.includes(role) ? ['command'] as EdPage[] : []),
  ...(registers(role) ? ['mlc'] as EdPage[] : []),
  ...(['CASHIER', ...IN_CHARGE].includes(role) ? ['bills'] as EdPage[] : []),
  ...(IN_CHARGE.includes(role) ? ['sets'] as EdPage[] : []),
];

// the ED bays in board order (the same list the old board draws)
export const ED_BAYS: { type: string; label: string }[] = [
  { type: 'RESUS', label: 'Resuscitation' }, { type: 'MAJORS', label: 'Majors' }, { type: 'MINORS', label: 'Minors' },
  { type: 'OBSERVATION', label: 'Observation' }, { type: 'ISOLATION', label: 'Isolation' },
];

/** Time in the ED: minutes, hours and minutes, or days and hours after a day. */
export const edWait = (m: number | null) =>
  m === null ? '—' : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`;
