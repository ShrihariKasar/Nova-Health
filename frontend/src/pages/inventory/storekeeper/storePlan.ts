// The pick list for a requisition (no components here, so fast refresh keeps working).
import type { InvRequisition } from '../../../services/inventoryService';
import type { StoreBatch } from './useStoreData';

/** Earliest-expiring usable batches first (the server picks the same way when it sends). */
export const fefoPlan = (req: InvRequisition, stock: StoreBatch[]) =>
  req.lines.map((ln) => {
    const usable = stock
      .filter((b) => b.itemId === ln.itemId && !b.quarantined && !b.controlled && b.daysToExpiry >= 0 && ['ACTIVE', 'Active'].includes(b.status))
      .sort((a, b) => a.daysToExpiry - b.daysToExpiry);
    let left = ln.quantity;
    const picks: { batch: string; expiry: string | null; take: number }[] = [];
    for (const b of usable) {
      if (left <= 0) break;
      const take = Math.min(b.here, left);
      picks.push({ batch: b.batch, expiry: b.expiry, take });
      left -= take;
    }
    return { item: ln.item, wanted: ln.quantity, picks, short: Math.max(left, 0) };
  });
