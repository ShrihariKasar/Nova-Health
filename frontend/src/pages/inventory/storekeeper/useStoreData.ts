// One data hook for the Storekeeper workspace (HMS bible 19.11). It loads the documents a store works from and narrows
// them to the store being worked. Every KPI, sidebar count and filter chip derives from it; a source that fails stays
// null, so the screen shows "—", never a made-up number.
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  inventoryService,
  InvBatch, InvCount, InvGoodsReceipt, InvLocation, InvMovement, InvPurchaseOrder, InvRequisition, InvTransfer,
} from '../../../services/inventoryService';

export interface StoreSources {
  locations: InvLocation[] | null;
  batches: InvBatch[] | null;
  purchaseOrders: InvPurchaseOrder[] | null;
  goodsReceipts: InvGoodsReceipt[] | null;
  requisitions: InvRequisition[] | null;
  transfers: InvTransfer[] | null;
  movements: InvMovement[] | null;
  counts: InvCount[] | null;
}

/** A batch as held in this store: the store's own quantity, not the hospital total. */
export interface StoreBatch extends InvBatch { here: number }

export interface StoreData {
  store: string;
  storeName: string;
  sources: StoreSources;
  /** Open orders arriving at this store with something still to come. */
  ordersDue: InvPurchaseOrder[] | null;
  /** Deliveries recorded at this store waiting for inspection. */
  toInspect: InvGoodsReceipt[] | null;
  receipts: InvGoodsReceipt[] | null;
  /** Approved requisitions this store must pick and send. */
  toIssue: InvRequisition[] | null;
  incoming: InvTransfer[] | null;
  outgoing: InvTransfer[] | null;
  stock: StoreBatch[] | null;
  /** Expired, or expiring within 90 days, held here. */
  expiry: StoreBatch[] | null;
}

const EMPTY: StoreSources = {
  locations: null, batches: null, purchaseOrders: null, goodsReceipts: null, requisitions: null, transfers: null, movements: null, counts: null,
};

/** The stores a person may work: the Storekeeper works the Inventory department's stores (never transit or the vault). */
export const workableStores = (locations: InvLocation[] | null) =>
  (locations || []).filter((l) => l.active && l.department === 'INVENTORY' && l.type !== 'TRANSIT' && !l.restricted);

export const useStoreData = (store: string) => {
  const [sources, setSources] = useState<StoreSources>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string[]>([]);

  const fetchAll = useCallback(() => {
    const calls: { [K in keyof StoreSources]: () => Promise<StoreSources[K]> } = {
      locations: inventoryService.locations,
      batches: inventoryService.batches,
      purchaseOrders: inventoryService.purchaseOrders,
      goodsReceipts: inventoryService.goodsReceipts,
      requisitions: inventoryService.requisitions,
      transfers: inventoryService.transfers,
      movements: () => (store ? inventoryService.movementsAt(store, 300) : Promise.resolve([])),
      counts: () => (store ? inventoryService.counts(store) : Promise.resolve([])),
    };
    const keys = Object.keys(calls) as (keyof StoreSources)[];
    return Promise.allSettled(keys.map((k) => calls[k]())).then((results) => {
      const next = { ...EMPTY } as Record<string, unknown>;
      const bad: string[] = [];
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') next[keys[i]] = r.value;
        else bad.push(keys[i]);
      });
      setSources(next as unknown as StoreSources);
      setFailed(bad);
      setLoading(false);
    });
  }, [store]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const reload = useCallback(() => {
    setLoading(true);
    return fetchAll();
  }, [fetchAll]);

  const data = useMemo<StoreData>(() => {
    const s = sources;
    const stock = s.batches
      ? s.batches.map((b) => ({ ...b, here: b.byLocation[store] || 0 })).filter((b) => b.here > 0)
      : null;
    return {
      store,
      storeName: s.locations?.find((l) => l.code === store)?.name || store,
      sources: s,
      ordersDue: s.purchaseOrders
        ? s.purchaseOrders.filter((o) => o.receiveLocation === store && o.lines.some((l) => l.outstanding > 0))
        : null,
      toInspect: s.goodsReceipts ? s.goodsReceipts.filter((g) => g.location === store && g.status === 'Pending QC') : null,
      receipts: s.goodsReceipts ? s.goodsReceipts.filter((g) => g.location === store) : null,
      toIssue: s.requisitions ? s.requisitions.filter((r) => r.from === store && r.status === 'APPROVED') : null,
      incoming: s.transfers ? s.transfers.filter((t) => t.to === store) : null,
      outgoing: s.transfers ? s.transfers.filter((t) => t.from === store) : null,
      stock,
      expiry: stock ? stock.filter((b) => b.daysToExpiry <= 90).sort((a, b) => a.daysToExpiry - b.daysToExpiry) : null,
    };
  }, [sources, store]);

  return { data, loading, failed, reload };
};
