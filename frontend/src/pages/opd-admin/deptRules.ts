// OPD admin: queue health for the Today band and the main button per section (docs/HEALTHRAY_GAP.md section 14).
// Types only, so it can be tested.
import type { HmsState } from '../../components/hms/HmsParts';

export interface QueueHealthInput {
  patients: number;
  /** Department daily capacity; 0 when not set. */
  capacity: number;
  /** Minutes each waiting patient has waited. */
  waitMins: number[];
  longMin: number;
}

/** Red when someone waits too long or capacity is reached; amber from 80% of capacity; else green. */
export const queueHealth = ({ patients, capacity, waitMins, longMin }: QueueHealthInput) => {
  const loadPct = capacity ? Math.round((patients / capacity) * 100) : null;
  const long = waitMins.filter((m) => m > longMin).length;
  const longest = Math.max(-1, ...waitMins);
  const [state, label]: [HmsState, string] =
    loadPct !== null && loadPct >= 100 ? ['danger', 'Capacity reached'] : long ? ['danger', 'Needs attention'] : loadPct !== null && loadPct >= 80 ? ['waiting', 'Busy'] : ['done', 'Running smoothly'];
  return { loadPct, long, longest, state, label };
};

/** The header's main button: Add room on rooms, Add duty on the roster, Add doctor everywhere else. */
export const addActionFor = (tab: string): { label: string; target: 'doctors' | 'rooms' | 'roster' } =>
  tab === 'rooms' ? { label: 'Add room', target: 'rooms' } : tab === 'roster' ? { label: 'Add duty', target: 'roster' } : { label: 'Add doctor', target: 'doctors' };
