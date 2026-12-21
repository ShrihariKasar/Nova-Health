// Can this browser reach the hospital server? (integration D3, docs/HEALTHRAY_GAP.md 28.1, R3)
// Every server call reports here (services/api.ts); the shared department shell shows a notice while it is down.
// Before, failed calls were swallowed and screens quietly showed this browser's own data with no warning.
// No import of the api client, so there is no loop and the tests can load the rules.
import { useSyncExternalStore } from 'react';

export type ReachState = 'up' | 'down';
export interface Reach { state: ReachState; since: Date | null }

type ErrLike = { code?: string; name?: string; response?: { status?: number } } | null | undefined;

/** No answer at all, a timeout, or a gateway error (nothing running behind the host). Any other answer, even a 401
 *  or 500, means the server was reached. A request this page cancelled says nothing about the server. */
export const isUnreachable = (err: ErrLike): boolean => {
  if (!err) return false;
  if (err.code === 'ERR_CANCELED' || err.name === 'CanceledError') return false;
  const status = err.response?.status;
  if (status === undefined) return true;
  return status === 502 || status === 503 || status === 504;
};

let current: Reach = { state: 'up', since: null };
const listeners = new Set<() => void>();
const set = (next: Reach) => {
  if (next.state === current.state) return;
  current = next;
  listeners.forEach((fn) => fn());
};

export const serverReach = {
  get: (): Reach => current,
  /** The server answered. */
  reportOk: () => set({ state: 'up', since: null }),
  /** A call failed: down when the server could not be reached, else the server answered. The first failure time is kept. */
  reportError: (err: ErrLike, at: Date = new Date()) => {
    if (err && (err.code === 'ERR_CANCELED' || err.name === 'CanceledError')) return;
    if (isUnreachable(err)) set({ state: 'down', since: at });
    else if (err) set({ state: 'up', since: null });
  },
  subscribe: (fn: () => void) => {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },
};

export const useServerReach = (): Reach => useSyncExternalStore(serverReach.subscribe, serverReach.get, serverReach.get);

export const sinceLabel = (d: Date | null) => (d ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '');
