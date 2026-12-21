// One data hook for the Inventory workspace (HMS bible 19.11): every KPI, sidebar count and filter chip is derived
// from what it returns. A source that fails stays null, so the screen shows "—", never a made-up number.
import { useCallback, useEffect, useState } from 'react';
import {
  inventoryService,
  InvBatch, InvBudget, InvException, InvGoodsReceipt, InvItem, InvKpis, InvLocation, InvMovement, InvOpeningCount,
  InvAdjustment, InvProfile, InvPurchaseOrder, InvPurchaseRequest, InvReorderAlert, InvReorderRule, InvReports,
  InvRequisition, InvSetting, InvSupplier, InvTransfer, InvUnmatched,
} from '../../services/inventoryService';

export interface InventoryData {
  kpis: InvKpis | null;
  items: InvItem[] | null;
  batches: InvBatch[] | null;
  movements: InvMovement[] | null;
  locations: InvLocation[] | null;
  settings: InvSetting[] | null;
  profiles: InvProfile[] | null;
  requisitions: InvRequisition[] | null;
  transfers: InvTransfer[] | null;
  purchaseRequests: InvPurchaseRequest[] | null;
  purchaseOrders: InvPurchaseOrder[] | null;
  goodsReceipts: InvGoodsReceipt[] | null;
  exceptions: InvException[] | null;
  openingCounts: InvOpeningCount[] | null;
  adjustments: InvAdjustment[] | null;
  budgets: InvBudget[] | null;
  reorderRules: InvReorderRule[] | null;
  reorderAlerts: InvReorderAlert[] | null;
  suppliers: InvSupplier[] | null;
  unmatched: InvUnmatched | null;
  reports: InvReports | null;
}

const EMPTY: InventoryData = {
  kpis: null, items: null, batches: null, movements: null, locations: null, settings: null, profiles: null,
  requisitions: null, transfers: null, purchaseRequests: null, purchaseOrders: null, goodsReceipts: null,
  exceptions: null, openingCounts: null, adjustments: null, budgets: null, reorderRules: null, reorderAlerts: null,
  suppliers: null, unmatched: null, reports: null,
};

const SOURCES: { [K in keyof InventoryData]: () => Promise<InventoryData[K]> } = {
  kpis: inventoryService.kpis,
  items: inventoryService.items,
  batches: inventoryService.batches,
  movements: () => inventoryService.movements(300),
  locations: inventoryService.locations,
  settings: inventoryService.settings,
  profiles: inventoryService.profiles,
  requisitions: inventoryService.requisitions,
  transfers: inventoryService.transfers,
  purchaseRequests: inventoryService.purchaseRequests,
  purchaseOrders: inventoryService.purchaseOrders,
  goodsReceipts: inventoryService.goodsReceipts,
  exceptions: inventoryService.exceptions,
  openingCounts: inventoryService.openingCounts,
  adjustments: inventoryService.adjustments,
  budgets: inventoryService.budgets,
  reorderRules: inventoryService.reorderRules,
  reorderAlerts: inventoryService.reorderAlerts,
  suppliers: inventoryService.suppliers,
  unmatched: inventoryService.unmatched,
  reports: inventoryService.reports,
};

export const useInventoryData = () => {
  const [data, setData] = useState<InventoryData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string[]>([]);

  const fetchAll = useCallback(() => {
    const keys = Object.keys(SOURCES) as (keyof InventoryData)[];
    return Promise.allSettled(keys.map((k) => SOURCES[k]())).then((results) => {
      const next = { ...EMPTY } as Record<string, unknown>;
      const bad: string[] = [];
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') next[keys[i]] = r.value;
        else bad.push(keys[i]);
      });
      setData(next as unknown as InventoryData);
      setFailed(bad);
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const reload = useCallback(() => {
    setLoading(true);
    void fetchAll();
  }, [fetchAll]);

  return { data, loading, failed, reload };
};
