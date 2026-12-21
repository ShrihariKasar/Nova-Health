// One data hook for the Stock Controller workspace (HMS bible 19.11): the count plan and stock health (one server
// view of every shelf), every count, transfers and locations. A source that fails stays null, so the screen shows "—".
import { useCallback, useEffect, useMemo, useState } from 'react';
import { inventoryService, InvControlRow, InvCount, InvLocation, InvStockControl, InvTransfer } from '../../../services/inventoryService';

export interface ControlSources {
  control: InvStockControl | null;
  counts: InvCount[] | null;
  transfers: InvTransfer[] | null;
  locations: InvLocation[] | null;
}

export interface ControlData {
  sources: ControlSources;
  rows: InvControlRow[] | null;
  /** Shelves that can be counted here: not the vault, not controlled drugs (they have the witnessed stock-take). */
  countable: InvControlRow[] | null;
  overdue: InvControlRow[] | null;
  waiting: InvCount[] | null;
  /** Posted counts with a difference in the last 30 days, and their value at cost. */
  variances30: InvCount[] | null;
  varianceValue30: number | null;
  /** Short transfer receipts not yet resolved. */
  differences: InvTransfer[] | null;
}

const EMPTY: ControlSources = { control: null, counts: null, transfers: null, locations: null };

export const useControlData = () => {
  const [sources, setSources] = useState<ControlSources>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string[]>([]);
  const [loadedAt, setLoadedAt] = useState(0);  // the 30-day window is measured from when the data was loaded

  const fetchAll = useCallback(() => {
    const calls: { [K in keyof ControlSources]: () => Promise<ControlSources[K]> } = {
      control: inventoryService.stockControl,
      counts: () => inventoryService.counts(),
      transfers: inventoryService.transfers,
      locations: inventoryService.locations,
    };
    const keys = Object.keys(calls) as (keyof ControlSources)[];
    return Promise.allSettled(keys.map((k) => calls[k]())).then((results) => {
      const next = { ...EMPTY } as Record<string, unknown>;
      const bad: string[] = [];
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') next[keys[i]] = r.value;
        else bad.push(keys[i]);
      });
      setSources(next as unknown as ControlSources);
      setLoadedAt(Date.now());
      setFailed(bad);
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const reload = useCallback(() => {
    setLoading(true);
    return fetchAll();
  }, [fetchAll]);

  const data = useMemo<ControlData>(() => {
    const s = sources;
    const rows = s.control ? s.control.balances : null;
    const countable = rows ? rows.filter((r) => !r.restricted && !r.controlled) : null;
    const since = loadedAt - 30 * 86400000;
    const variances30 = s.counts ? s.counts.filter((c) => c.status === 'Posted' && c.difference !== 0 && new Date(c.postedAt || c.at).getTime() >= since) : null;
    return {
      sources: s,
      rows,
      countable,
      overdue: countable ? countable.filter((r) => r.countOverdue).sort((a, b) => a.cls.localeCompare(b.cls) || Number(b.value) - Number(a.value)) : null,
      waiting: s.counts ? s.counts.filter((c) => c.status === 'Pending approval') : null,
      variances30,
      varianceValue30: variances30 ? variances30.reduce((a, c) => a + Number(c.value || 0), 0) : null,
      differences: s.transfers ? s.transfers.filter((t) => t.lines.some((l) => l.received !== null && l.received < l.sent && !l.resolution)) : null,
    };
  }, [sources, loadedAt]);

  return { data, loading, failed, reload };
};
