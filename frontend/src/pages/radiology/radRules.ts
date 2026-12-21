// Radiology: the stages of the new look, which list each stage opens, the next patient to scan and the main button
// per role (docs/HEALTHRAY_GAP.md section 16). Types only, so it can be tested.
import type { RadOrder } from '../../services/radiologyService';
import type { HmsState } from '../../components/hms/HmsParts';

export type RadStage = 'ordered' | 'checkedin' | 'scanning' | 'scanned' | 'reported' | 'signed';
export const RAD_STAGES: { key: RadStage; label: string; state: HmsState }[] = [
  { key: 'ordered', label: 'Ordered', state: 'waiting' },
  { key: 'checkedin', label: 'Checked in', state: 'new' },
  { key: 'scanning', label: 'Scanning', state: 'engaged' },
  { key: 'scanned', label: 'Scanned', state: 'checkout' },
  { key: 'reported', label: 'Reported', state: 'blocked' },
  { key: 'signed', label: 'Signed', state: 'done' },
];

/** A scanned study with a draft report counts as Reported; signing makes the order REPORTED (Signed). */
export const radStageOf = (o: { status: RadOrder['status']; draft?: boolean }): RadStage | null =>
  o.status === 'ARRIVED' ? 'checkedin'
    : o.status === 'SCANNING' ? 'scanning'
      : o.status === 'SCANNED' ? (o.draft ? 'reported' : 'scanned')
        : o.status === 'REPORTED' ? 'signed'
          : o.status === 'CANCELLED' ? null : 'ordered';

/** The page (tab) and its filter each stage chip opens. */
export const STAGE_VIEW: Record<RadStage, [string, string]> = {
  ordered: ['worklist', 'open'], checkedin: ['technologist', 'todo'], scanning: ['technologist', 'scanning'],
  scanned: ['reporting', 'new'], reported: ['reporting', 'draft'], signed: ['reporting', 'signed'],
};
export const stageOfView = (tab: string, filter: string | undefined): RadStage | '' =>
  (Object.keys(STAGE_VIEW) as RadStage[]).find((k) => STAGE_VIEW[k][0] === tab && STAGE_VIEW[k][1] === filter) || '';

type Scannable = Pick<RadOrder, 'id' | 'status' | 'priority' | 'orderedAt' | 'arrivedAt' | 'booking'>;
const RANK: Record<RadOrder['priority'], number> = { STAT: 0, URGENT: 1, ROUTINE: 2 };
/** "Start scan": the checked-in patient to take next, STAT first, then whoever arrived first. */
export const nextToScan = <T extends Scannable>(orders: T[]): T | undefined =>
  orders.filter((o) => o.status === 'ARRIVED')
    .sort((a, b) => RANK[a.priority] - RANK[b.priority] || (a.arrivedAt || a.orderedAt).localeCompare(b.arrivedAt || b.orderedAt))[0];

/** The header's main button: the scan room starts scans, the radiologist reports, the desk takes walk-ins, the admin adds studies. */
export const primaryFor = (role: string): 'start' | 'report' | 'walkin' | 'study' =>
  role === 'RADIOGRAPHER' ? 'start' : role === 'RADIOLOGIST' ? 'report' : role === 'RADIOLOGY_FRONT_DESK' ? 'walkin' : 'study';

/** Where "Worklist" in the menu lands for each role. */
export const workHome = (role: string) => (role === 'RADIOGRAPHER' ? 'technologist' : role === 'RADIOLOGIST' ? 'reporting' : 'worklist');
