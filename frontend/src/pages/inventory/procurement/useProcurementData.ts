// One data hook for the Procurement Officer workspace (HMS bible 19.11): requests, orders, suppliers, items, budgets,
// emergency purchases and receipts, plus the queues derived from them. A source that fails stays null, so the screen
// shows "—", never a made-up number.
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  inventoryService,
  InvBudget, InvException, InvGoodsReceipt, InvItem, InvPurchaseOrder, InvPurchaseRequest, InvSupplierRecord,
} from '../../../services/inventoryService';

export interface ProcSources {
  requests: InvPurchaseRequest[] | null;
  orders: InvPurchaseOrder[] | null;
  suppliers: InvSupplierRecord[] | null;
  items: InvItem[] | null;
  budgets: InvBudget[] | null;
  exceptions: InvException[] | null;
  receipts: InvGoodsReceipt[] | null;
}

/** An item below its reorder level, and what is already being bought for it. */
export interface ReorderNeed { item: InvItem; onOrder: number; requested: number; covered: boolean }

export interface ProcData {
  sources: ProcSources;
  toOrder: InvPurchaseRequest[] | null;
  openOrders: InvPurchaseOrder[] | null;
  overdue: InvPurchaseOrder[] | null;
  dueSoon: InvPurchaseOrder[] | null;
  needs: ReorderNeed[] | null;
}

const EMPTY: ProcSources = { requests: null, orders: null, suppliers: null, items: null, budgets: null, exceptions: null, receipts: null };
const OPEN_PO = ['ISSUED', 'PARTIALLY_RECEIVED'];
const LIVE_PR = ['Draft', 'Pending approval', 'Approved'];

const daysFromToday = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(`${iso}T00:00:00`);
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - t.getTime()) / 86400000);
};

export const useProcurementData = () => {
  const [sources, setSources] = useState<ProcSources>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string[]>([]);

  const fetchAll = useCallback(() => {
    const calls: { [K in keyof ProcSources]: () => Promise<ProcSources[K]> } = {
      requests: inventoryService.purchaseRequests,
      orders: inventoryService.purchaseOrders,
      suppliers: inventoryService.supplierPerformance,
      items: inventoryService.items,
      budgets: inventoryService.budgets,
      exceptions: inventoryService.exceptions,
      receipts: inventoryService.goodsReceipts,
    };
    const keys = Object.keys(calls) as (keyof ProcSources)[];
    return Promise.allSettled(keys.map((k) => calls[k]())).then((results) => {
      const next = { ...EMPTY } as Record<string, unknown>;
      const bad: string[] = [];
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') next[keys[i]] = r.value;
        else bad.push(keys[i]);
      });
      setSources(next as unknown as ProcSources);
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

  const data = useMemo<ProcData>(() => {
    const s = sources;
    const openOrders = s.orders ? s.orders.filter((o) => OPEN_PO.includes(o.status)) : null;
    let needs: ReorderNeed[] | null = null;
    if (s.items && s.orders && s.requests) {
      const onOrder: Record<string, number> = {};
      for (const o of s.orders.filter((x) => OPEN_PO.includes(x.status))) for (const l of o.lines) onOrder[l.itemId] = (onOrder[l.itemId] || 0) + l.outstanding;
      const requested: Record<string, number> = {};
      for (const r of s.requests.filter((x) => LIVE_PR.includes(x.status))) for (const l of r.lines) requested[l.itemId] = (requested[l.itemId] || 0) + l.quantity;
      needs = s.items
        .filter((i) => i.active && i.reorderLevel > 0 && i.total < i.reorderLevel)
        .map((item) => {
          const o = onOrder[item.id] || 0;
          const q = requested[item.id] || 0;
          return { item, onOrder: o, requested: q, covered: item.total + o + q >= item.reorderLevel };
        })
        .sort((a, b) => Number(a.covered) - Number(b.covered) || a.item.total - b.item.total);
    }
    return {
      sources: s,
      toOrder: s.requests ? s.requests.filter((r) => r.status === 'Approved') : null,
      openOrders,
      overdue: openOrders ? openOrders.filter((o) => o.overdue) : null,
      dueSoon: openOrders ? openOrders.filter((o) => { const d = daysFromToday(o.expected); return !o.overdue && d !== null && d <= 7; }) : null,
      needs,
    };
  }, [sources]);

  return { data, loading, failed, reload };
};
