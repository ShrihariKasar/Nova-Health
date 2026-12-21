// One data hook for the Inventory Department Admin workspace (HMS bible 19.11). Everything the head of Materials
// Management decides or watches: one approval queue (requisitions, purchase requests, emergency purchases, counts),
// budgets, reorder rules, performance, the team and the audit trail. A failed source stays null: the screen shows "—".
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  inventoryService,
  InvAuditEntry, InvBudget, InvCount, InvException, InvItem, InvLocation, InvPurchaseOrder, InvPurchaseRequest, InvReorderAlert,
  InvReorderRule, InvReports, InvRequisition, InvStockControl, InvSupplierRecord, InvTeamMember, InvTransfer,
} from '../../../services/inventoryService';

export interface AdminSources {
  requisitions: InvRequisition[] | null;
  purchaseRequests: InvPurchaseRequest[] | null;
  orders: InvPurchaseOrder[] | null;
  exceptions: InvException[] | null;
  counts: InvCount[] | null;
  budgets: InvBudget[] | null;
  reorderRules: InvReorderRule[] | null;
  reorderAlerts: InvReorderAlert[] | null;
  reports: InvReports | null;
  control: InvStockControl | null;
  suppliers: InvSupplierRecord[] | null;
  transfers: InvTransfer[] | null;
  items: InvItem[] | null;
  locations: InvLocation[] | null;
  team: InvTeamMember[] | null;
  audit: InvAuditEntry[] | null;
}

export type ApprovalKind = 'requisition' | 'purchase' | 'emergency' | 'count';

/** One thing waiting for a decision, whatever document it is. */
export interface Approval {
  key: string; kind: ApprovalKind; id: string; number: string; title: string; sub: string; value: number;
  levelLabel: string; needsFinance: boolean; raisedBy: string | null; raisedAt: string; overdue: boolean; note: string;
}

export interface AdminData {
  sources: AdminSources;
  approvals: Approval[] | null;
  stockValue: number | null;
}

const EMPTY: AdminSources = {
  requisitions: null, purchaseRequests: null, orders: null, exceptions: null, counts: null, budgets: null, reorderRules: null,
  reorderAlerts: null, reports: null, control: null, suppliers: null, transfers: null, items: null, locations: null, team: null, audit: null,
};

export const KIND_LABEL: Record<ApprovalKind, string> = { requisition: 'Requisition', purchase: 'Purchase request', emergency: 'Emergency purchase', count: 'Count' };

export const useDeptAdminData = () => {
  const [sources, setSources] = useState<AdminSources>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string[]>([]);

  const fetchAll = useCallback(() => {
    const calls: { [K in keyof AdminSources]: () => Promise<AdminSources[K]> } = {
      requisitions: inventoryService.requisitions,
      purchaseRequests: inventoryService.purchaseRequests,
      orders: inventoryService.purchaseOrders,
      exceptions: inventoryService.exceptions,
      counts: () => inventoryService.counts(),
      budgets: inventoryService.budgets,
      reorderRules: inventoryService.reorderRules,
      reorderAlerts: inventoryService.reorderAlerts,
      reports: inventoryService.reports,
      control: inventoryService.stockControl,
      suppliers: inventoryService.supplierPerformance,
      transfers: inventoryService.transfers,
      items: inventoryService.items,
      locations: inventoryService.locations,
      team: inventoryService.team,
      audit: () => inventoryService.audit(300),
    };
    const keys = Object.keys(calls) as (keyof AdminSources)[];
    return Promise.allSettled(keys.map((k) => calls[k]())).then((results) => {
      const next = { ...EMPTY } as Record<string, unknown>;
      const bad: string[] = [];
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') next[keys[i]] = r.value;
        else bad.push(keys[i]);
      });
      setSources(next as unknown as AdminSources);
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

  const data = useMemo<AdminData>(() => {
    const s = sources;
    let approvals: Approval[] | null = null;
    if (s.requisitions && s.purchaseRequests && s.exceptions && s.counts) {
      approvals = [
        ...s.requisitions.filter((r) => r.status === 'SUBMITTED').map((r): Approval => ({
          key: `requisition-${r.id}`, kind: 'requisition', id: r.id, number: r.number, title: `${r.from} → ${r.to}`,
          sub: r.lines.map((l) => `${l.item} × ${l.quantity}`).join(', '), value: Number(r.levelValue || r.estimatedValue),
          levelLabel: r.requiredLevelLabel, needsFinance: r.requiredLevel === 'FINANCE_AUTHORITY', raisedBy: r.requestedBy, raisedAt: r.requestedAt,
          overdue: false, note: r.reason + (r.splitSuspected ? ` · possible split with ${r.splitWith.join(', ')}` : ''),
        })),
        ...s.purchaseRequests.filter((p) => p.status === 'Pending approval' && p.department !== 'PHARMACY').map((p): Approval => ({
          key: `purchase-${p.id}`, kind: 'purchase', id: p.id, number: p.number, title: `${p.department} purchase · ${p.supplier || 'no supplier'}`,
          sub: p.lines.map((l) => `${l.item} × ${l.quantity}`).join(', '), value: Number(p.value), levelLabel: 'Level by value and budget',
          needsFinance: Number(p.value) > 100000, raisedBy: p.requestedBy, raisedAt: p.createdAt, overdue: false, note: p.notes,
        })),
        ...s.exceptions.filter((e) => e.status === 'AWAITING_APPROVAL').map((e): Approval => ({
          key: `emergency-${e.id}`, kind: 'emergency', id: e.id, number: e.number, title: `${e.location} · ${e.supplier}`, sub: e.reason,
          value: Number(e.value), levelLabel: e.requiredLevelLabel, needsFinance: e.requiredLevel === 'FINANCE_AUTHORITY', raisedBy: e.raisedBy,
          raisedAt: e.raisedAt, overdue: e.overdue, note: e.levelNote,
        })),
        ...s.counts.filter((c) => c.status === 'Pending approval').map((c): Approval => ({
          key: `count-${c.id}`, kind: 'count', id: c.id, number: c.number, title: `${c.item} · ${c.locationName}`,
          sub: `Batch ${c.batch} · counted ${c.counted} · difference ${c.difference > 0 ? '+' : ''}${c.difference}`, value: Number(c.value),
          levelLabel: c.requiredLevel.replace(/_/g, ' ').toLowerCase(), needsFinance: c.requiredLevel === 'FINANCE_AUTHORITY', raisedBy: c.by,
          raisedAt: c.at, overdue: false, note: `${c.reason}${c.note ? ` · ${c.note}` : ''}`,
        })),
      ].sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.raisedAt.localeCompare(b.raisedAt));
    }
    return {
      sources: s,
      approvals,
      stockValue: s.reports ? s.reports.valueByLocation.reduce((a, v) => a + Number(v.value || 0), 0) : null,
    };
  }, [sources]);

  return { data, loading, failed, reload };
};
