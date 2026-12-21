// Lab: the stages of the new look, unpaid bills, intake order and the next sample to collect
// (docs/HEALTHRAY_GAP.md section 15). Types only, so it can be tested.
import type { LabQueueOrder } from './data/labDataStore';
import type { HmsState } from '../../components/hms/HmsParts';

/** The order fields these rules read (a LabQueueOrder has them all). */
export type LabLike = Pick<LabQueueOrder, 'id' | 'stage' | 'priority' | 'orderedAt' | 'billingStatus' | 'isPaid'>;

export type LabStage = 'ordered' | 'collected' | 'analyzer' | 'entered' | 'signed';
export const LAB_STAGES: { key: LabStage; label: string; state: HmsState }[] = [
  { key: 'ordered', label: 'Ordered', state: 'waiting' },
  { key: 'collected', label: 'Collected', state: 'new' },
  { key: 'analyzer', label: 'On analyzer', state: 'engaged' },
  { key: 'entered', label: 'Result entered', state: 'blocked' },
  { key: 'signed', label: 'Signed', state: 'done' },
];

export const labStageOf = (o: Pick<LabLike, 'stage'>): LabStage =>
  o.stage === 'ORDERED' ? 'ordered'
    : o.stage === 'PROCESSING' ? 'analyzer'
      : o.stage === 'RESULT_ENTERED' || o.stage === 'PENDING_REVIEW' ? 'entered'
        : o.stage === 'SIGNED_OFF' ? 'signed' : 'collected';

export const isUnpaid = (o: Pick<LabLike, 'billingStatus' | 'isPaid'>) => o.billingStatus === 'UNPAID' || o.isPaid === false;

const PRIORITY_RANK: Record<LabLike['priority'], number> = { STAT: 0, Urgent: 1, Routine: 2 };
const STAGE_RANK: Partial<Record<LabLike['stage'], number>> = { RECEIVED: 0, ACCESSIONED: 0, COLLECTED: 1, ORDERED: 2 };

/** STAT first, then samples furthest along, then oldest order. */
export const intakeSort = (a: LabLike, b: LabLike) =>
  PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || (STAGE_RANK[a.stage] ?? 3) - (STAGE_RANK[b.stage] ?? 3) || (a.orderedAt || '').localeCompare(b.orderedAt || '');

/** "Collect sample": the first order still to collect whose bill is settled, STAT first. */
export const nextToCollect = <T extends LabLike>(orders: T[]): T | undefined =>
  orders.filter((o) => o.stage === 'ORDERED' && !isUnpaid(o)).sort(intakeSort)[0];

export { PRIORITY_RANK };
