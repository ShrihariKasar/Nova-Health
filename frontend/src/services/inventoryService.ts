// Inventory workspace data (central inventory plan §14) — maps the server's /inventory/ endpoints into the shape the
// screens read (HMS bible 19.9). Every figure comes from the stock ledger; errors carry the server's own message.
import api from './api';

/** The server's refusal, word for word (never a made-up success). */
export const serverMessage = (e: unknown, fallback: string): string => {
  const d = (e as { response?: { data?: { detail?: string; error?: string } } })?.response?.data;
  return d?.detail || d?.error || fallback;
};

export interface InvKpis {
  belowReorder: { count: number; outOfStock: number };
  expiring30: { batches: number; units: number; expiredBatches: number };
  requisitionsWaiting: { approval: number; toSend: number; escalated: number };
  deliveriesDue: { ordersOpen: number; receiptsToInspect: number; overdueOrders: number };
  inTransit: number;
  differencesOpen: number;
  exceptionsWaiting: number;
  openingCountsPending: number;
}

export interface InvItem {
  id: string; code: string; name: string; generic: string; type: string; controlled: boolean; schedule: string;
  billable: boolean; unit: string; reorderLevel: number; active: boolean; coldChain: boolean; supplier: string | null;
  byLocation: Record<string, number>; total: number; value: string;
  /** 12 Nov 2026: brand and maker, strength and form; a retired duplicate names the item it was merged into */
  brand: string; manufacturer: string; strength: string; category: string; mergedInto: string | null; possibleDuplicate: boolean;
}

export interface InvBatch {
  id: string; batch: string; itemId: string; item: string; code: string; type: string; controlled: boolean;
  expiry: string | null; daysToExpiry: number; status: string; quarantined: boolean; total: number; cost: string;
  grn: string; supplier: string | null; byLocation: Record<string, number>;
}

export interface InvMovement {
  id: string; at: string; type: string; typeLabel: string; item: string; code: string; batch: string | null;
  quantity: number; location: string | null; locationBalanceAfter: number | null; referenceType: string;
  referenceId: string | null; notes: string; by: string | null;
}

export interface InvLocation { code: string; name: string; department: string; type: string; typeLabel: string; restricted: boolean; active: boolean; provisional: boolean }
export interface InvSetting { key: string; value: unknown; description: string; provisional: boolean }
export interface InvProfile {
  id: string; userId: string; user: string; profile: string; profileLabel: string; department: string | null;
  active: boolean; assignedBy: string; assignedAt: string; endedAt: string | null; reason: string;
}

export interface InvRequisition {
  id: string; number: string; from: string; to: string; status: string; statusLabel: string; reason: string;
  estimatedValue: string; levelValue: string; requiredLevel: string; requiredLevelLabel: string; splitSuspected: boolean;
  splitWith: string[]; requestedBy: string | null; requestedAt: string; decidedBy: string | null; decidedAt: string | null;
  decisionNote: string; lines: { itemId: string; item: string; quantity: number; unitCost: string }[];
  /** For the signed-in person, decided by the server: may they approve / reject it, or cancel it. */
  canDecide: boolean; canCancel: boolean; department: string; requestedById: string;
}

export interface InvTransferLine {
  id: string; batch: string; item: string; sent: number; received: number | null; difference: number; resolution: string;
  resolutionReason: string;
}
export interface InvTransfer {
  id: string; number: string; from: string; to: string; status: string; statusLabel: string; requisition: string | null;
  sentBy: string | null; sentAt: string; receivedBy: string | null; receivedAt: string | null; notes: string; lines: InvTransferLine[];
}

export interface InvPurchaseRequest {
  id: string; number: string; status: string; priority: string; department: string; supplier: string | null;
  requestedBy: string | null; approvedBy: string | null; createdAt: string; approvedAt: string | null; poNumber: string | null;
  grnNumber: string | null; notes: string; value: string; rejectionReason: string;
  supplierId: string | null; requestedById: string | null;
  lines: InvPrLine[];
}
export interface InvPaid { price: string; supplier: string; at: string }
export interface InvPrLine { id: string; itemId: string; item: string; code: string; quantity: number; unitCost: string; lastPaid: InvPaid | null }

export interface InvPurchaseOrder {
  id: string; number: string; status: string; supplier: string; department: string; prNumber: string | null;
  issuedBy: string | null; issuedAt: string; expected: string | null; overdue: boolean; total: string; completedAt: string | null;
  receipts: string[]; lines: InvPoLine[];
  /** Open orders only: the store the goods arrive at. */
  receiveLocation: string | null;
  notes: string; supplierId: string;
}
export interface InvPoLine {
  id: string; itemId: string; item: string; code: string; controlled: boolean; coldChain: boolean;
  ordered: number; received: number; outstanding: number; price: string;
}

export interface InvGoodsReceipt {
  id: string; number: string; status: string; supplier: string; invoice: string; poNumber: string | null; prNumber: string | null;
  exception: string | null; location: string; coldChain: boolean; receivedBy: string | null; receivedAt: string;
  postedAt: string | null; inspection: Record<string, boolean>; controlled: boolean; value: string;
  lines: { item: string; code: string; batch: string; expiry: string | null; quantity: number; unitCost: string; controlled: boolean }[];
}

export interface InvSupplierRecord {
  id: string; code: string; name: string; category: string; contact: string; phone: string; email: string; status: string;
  active: boolean; leadDays: number; termsDays: number; vendor: boolean; ordersOpen: number; ordersOverdue: number; ordersTotal: number;
  deliveries: number; onTimePct: number | null; avgDays: number | null; spend90d: string;
  lastPrices: { item: string; code: string; price: string; at: string }[];
}

export interface InvProfileCandidate { id: string; name: string; email: string; role: string; roleLabel: string; departments: string[]; inDepartment: boolean }

export interface InvTeamMember {
  id: string; name: string; email: string; role: string; roleLabel: string; active: boolean; lastLogin: string | null;
  profiles: { id: string; profile: string; label: string; department: string | null }[]; actions30d: number; movements30d: number;
}
export interface InvAuditEntry { id: string; action: string; entity: string; entityId: string; by: string | null; at: string; details: Record<string, unknown> }

export interface InvCount {
  id: string; number: string; status: string; location: string; item: string; batch: string; counted: number | null;
  difference: number; requiredLevel: string; reason: string; note: string; by: string | null; approvedBy: string | null; at: string;
  code: string; locationName: string; value: string; postedAt: string | null; byId: string | null;
}

/** A shelf balance as the Stock Controller plans it (value class, last count, last movement, count due). */
export interface InvControlRow {
  id: string; batchId: string; batch: string; itemId: string; item: string; code: string; type: string; controlled: boolean;
  location: string; locationName: string; restricted: boolean; quantity: number; cost: string; value: string; cls: 'A' | 'B' | 'C';
  expiry: string | null; daysToExpiry: number | null; quarantined: boolean; lastCounted: string | null; lastCountNumber: string | null;
  lastCountStatus: string | null; countDueOn: string; countOverdue: boolean; lastMovement: string | null; idleDays: number; slowMoving: boolean;
}
export interface InvStockControl {
  balances: InvControlRow[]; cycleDays: Record<string, number>; slowMovingDays: number;
  ledger: { ok: boolean; problems: string[]; count: number };
}

export interface InvException {
  id: string; number: string; status: string; statusLabel: string; location: string; supplier: string; value: string;
  requiredLevel: string; requiredLevelLabel: string; levelNote: string; reason: string; raisedBy: string; raisedAt: string;
  approveBy: string; overdue: boolean; escalations: number; decisionNote: string;
}

export interface InvOpeningCount {
  id: string; item: string; code: string; location: string; status: string; statusLabel: string; oldRecord: number;
  counted: number | null; lot: string; expiry: string | null; source: string; note: string; raisedBy: string;
  raisedAt: string; decidedBy: string | null; decidedAt: string | null;
}

export interface InvAdjustment {
  id: string; number: string; item: string; code: string; batch: string; delta: number; reason: string; status: string;
  note: string; by: string; approvedBy: string; controlled: boolean; physicalCount: number | null; createdAt: string; value: number;
  location: string | null; requiredLevel: string;
}

export interface InvBudget { department: string; period: string; amount: string; committed: string; reason: string; setBy: string | null; setAt: string }
export interface InvReorderRule { id: string; itemId: string; item: string; location: string; min: number; max: number; active: boolean }
export interface InvReorderAlert { itemId: string; item: string; location: string; onHand: number; inTransit: number; min: number; max: number; suggested: number }
export interface InvSupplier { id: string; code: string; name: string; phone: string; email: string; status: string; leadDays: number; terms: number; vendor: string | null }
export interface InvUnmatched { labSupplierNames: { name: string; items: string[] }[]; suppliersWithoutVendor: { id: string; code: string; name: string }[] }
export interface InvReports {
  valueByLocation: { location: string; name: string; units: number; value: string }[];
  useByDepartment30d: { department: string; type: string; movements: number; units: number }[];
  ledgerAgreement: { ok: boolean; problems: string[]; balances: number };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Raw = any;
const list = (d: Raw): Raw[] => (Array.isArray(d) ? d : Array.isArray(d?.results) ? d.results : []);

const mapKpis = (d: Raw): InvKpis => ({
  belowReorder: { count: d.below_reorder.count, outOfStock: d.below_reorder.out_of_stock },
  expiring30: { batches: d.expiring_30.batches, units: d.expiring_30.units, expiredBatches: d.expiring_30.expired_batches },
  requisitionsWaiting: { approval: d.requisitions_waiting.approval, toSend: d.requisitions_waiting.to_send, escalated: d.requisitions_waiting.escalated },
  deliveriesDue: { ordersOpen: d.deliveries_due.orders_open, receiptsToInspect: d.deliveries_due.receipts_to_inspect, overdueOrders: d.deliveries_due.overdue_orders },
  inTransit: d.in_transit, differencesOpen: d.differences_open, exceptionsWaiting: d.exceptions_waiting,
  openingCountsPending: d.opening_counts_pending,
});
const mapItem = (m: Raw): InvItem => ({
  id: m.id, code: m.code, name: m.name, generic: m.generic, type: m.type, controlled: m.controlled, schedule: m.schedule,
  billable: m.billable, unit: m.unit, reorderLevel: m.reorder_level, active: m.active, coldChain: m.cold_chain,
  supplier: m.supplier, byLocation: m.by_location || {}, total: m.total, value: m.value,
  brand: m.brand || '', manufacturer: m.manufacturer || '', strength: m.strength || '', category: m.category || '',
  mergedInto: m.merged_into || null, possibleDuplicate: !!m.possible_duplicate,
});
const mapBatch = (b: Raw): InvBatch => ({
  id: b.id, batch: b.batch, itemId: b.item_id, item: b.item, code: b.code, type: b.type, controlled: b.controlled,
  expiry: b.expiry, daysToExpiry: b.days_to_expiry, status: b.status, quarantined: b.quarantined, total: b.total,
  cost: b.cost, grn: b.grn, supplier: b.supplier, byLocation: b.by_location || {},
});
const mapMove = (m: Raw): InvMovement => ({
  id: m.id, at: m.at, type: m.type, typeLabel: m.type_label, item: m.item, code: m.code, batch: m.batch, quantity: m.quantity,
  location: m.location, locationBalanceAfter: m.location_balance_after, referenceType: m.reference_type,
  referenceId: m.reference_id, notes: m.notes, by: m.by,
});
const mapReq = (r: Raw): InvRequisition => ({
  id: r.id, number: r.number, from: r.from, to: r.to, status: r.status, statusLabel: r.status_label, reason: r.reason,
  estimatedValue: r.estimated_value, levelValue: r.level_value, requiredLevel: r.required_level,
  requiredLevelLabel: r.required_level_label, splitSuspected: r.split_suspected, splitWith: r.split_with || [],
  requestedBy: r.requested_by, requestedAt: r.requested_at, decidedBy: r.decided_by, decidedAt: r.decided_at,
  decisionNote: r.decision_note, lines: (r.lines || []).map((l: Raw) => ({ itemId: l.item_id, item: l.item, quantity: l.quantity, unitCost: l.unit_cost })),
  canDecide: !!r.can_decide, canCancel: !!r.can_cancel, department: r.department || '', requestedById: r.requested_by_id || '',
});
const mapTr = (t: Raw): InvTransfer => ({
  id: t.id, number: t.number, from: t.from, to: t.to, status: t.status, statusLabel: t.status_label, requisition: t.requisition,
  sentBy: t.sent_by, sentAt: t.sent_at, receivedBy: t.received_by, receivedAt: t.received_at, notes: t.notes,
  lines: (t.lines || []).map((l: Raw) => ({ id: l.id, batch: l.batch, item: l.item, sent: l.sent, received: l.received,
    difference: l.difference, resolution: l.resolution, resolutionReason: l.resolution_reason })),
});
const mapPr = (p: Raw): InvPurchaseRequest => ({
  id: p.id, number: p.number, status: p.status, priority: p.priority, department: p.department, supplier: p.supplier,
  requestedBy: p.requested_by, approvedBy: p.approved_by, createdAt: p.created_at, approvedAt: p.approved_at,
  poNumber: p.po_number, grnNumber: p.grn_number, notes: p.notes, value: p.value, rejectionReason: p.rejection_reason,
  supplierId: p.supplier_id || null, requestedById: p.requested_by_id || null,
  lines: (p.lines || []).map((l: Raw) => ({ id: l.id, itemId: l.item_id, item: l.item, code: l.code, quantity: l.quantity, unitCost: l.unit_cost,
    lastPaid: l.last_paid || null })),
});
const mapPo = (o: Raw): InvPurchaseOrder => ({
  id: o.id, number: o.number, status: o.status, supplier: o.supplier, department: o.department, prNumber: o.pr_number,
  issuedBy: o.issued_by, issuedAt: o.issued_at, expected: o.expected, overdue: o.overdue, total: o.total,
  completedAt: o.completed_at, receipts: o.receipts || [], receiveLocation: o.receive_location || null, notes: o.notes || '', supplierId: o.supplier_id || '',
  lines: (o.lines || []).map((l: Raw) => ({ id: l.id, itemId: l.item_id, item: l.item, code: l.code || '', controlled: !!l.controlled,
    coldChain: !!l.cold_chain, ordered: l.ordered, received: l.received, outstanding: l.outstanding ?? 0, price: l.price })),
});
const mapGrn = (g: Raw): InvGoodsReceipt => ({
  id: g.id, number: g.number, status: g.status, supplier: g.supplier, invoice: g.invoice, poNumber: g.po_number,
  prNumber: g.pr_number, exception: g.exception, location: g.location, coldChain: g.cold_chain, receivedBy: g.received_by,
  receivedAt: g.received_at, postedAt: g.posted_at, inspection: g.inspection || {}, controlled: g.controlled, value: g.value,
  lines: (g.lines || []).map((l: Raw) => ({ item: l.item, code: l.code, batch: l.batch, expiry: l.expiry, quantity: l.quantity,
    unitCost: l.unit_cost, controlled: l.controlled })),
});
const mapExc = (e: Raw): InvException => ({
  id: e.id, number: e.number, status: e.status, statusLabel: e.status_label, location: e.location, supplier: e.supplier,
  value: e.value, requiredLevel: e.required_level, requiredLevelLabel: e.required_level_label, levelNote: e.level_note,
  reason: e.reason, raisedBy: e.raised_by, raisedAt: e.raised_at, approveBy: e.approve_by, overdue: e.overdue,
  escalations: e.escalations, decisionNote: e.decision_note,
});
const mapCount = (c: Raw): InvOpeningCount => ({
  id: c.id, item: c.item, code: c.code, location: c.location, status: c.status, statusLabel: c.status_label,
  oldRecord: c.old_record, counted: c.counted, lot: c.lot, expiry: c.expiry, source: c.source, note: c.note,
  raisedBy: c.raised_by, raisedAt: c.raised_at, decidedBy: c.decided_by, decidedAt: c.decided_at,
});
const mapAdj = (a: Raw): InvAdjustment => ({
  id: a.id, number: a.adjustment_number, item: a.medicine_name, code: a.medicine_code, batch: a.batch_number,
  delta: a.quantity_delta, reason: a.reason, status: a.status, note: a.note || '', by: a.adjusted_by_name || '—',
  approvedBy: a.approved_by_name || '', controlled: !!a.is_narcotic, physicalCount: a.physical_count ?? null,
  createdAt: a.created_at, value: Number(a.estimated_value || 0), location: a.location_code || null, requiredLevel: a.required_level || '',
});

export const inventoryService = {
  kpis: async () => mapKpis((await api.get('/inventory/kpis')).data),
  items: async () => list((await api.get('/inventory/items')).data).map(mapItem),
  batches: async () => list((await api.get('/inventory/batches')).data).map(mapBatch),
  movements: async (limit = 300) => list((await api.get('/inventory/movements', { params: { limit } })).data).map(mapMove),
  movementsAt: async (location: string, limit = 300) => list((await api.get('/inventory/movements', { params: { location, limit } })).data).map(mapMove),
  locations: async (): Promise<InvLocation[]> =>
    list((await api.get('/inventory/locations')).data).map((l: Raw) => ({
      code: l.code, name: l.name, department: l.department, type: l.type, typeLabel: l.type_label, restricted: l.restricted, active: l.active,
      provisional: !!l.provisional })),
  settings: async (): Promise<InvSetting[]> => list((await api.get('/inventory/settings')).data),
  profiles: async (): Promise<InvProfile[]> =>
    list((await api.get('/inventory/profiles')).data).map((p: Raw) => ({
      id: p.id, userId: p.user_id, user: p.user, profile: p.profile, profileLabel: p.profile_label, department: p.department,
      active: p.is_active, assignedBy: p.assigned_by, assignedAt: p.assigned_at, endedAt: p.ended_at, reason: p.reason })),
  requisitions: async (department?: string) =>
    list((await api.get('/inventory/requisitions', { params: department ? { department } : {} })).data).map(mapReq),
  profileCandidates: async (department?: string): Promise<InvProfileCandidate[]> =>
    list((await api.get('/inventory/profiles/candidates', { params: department ? { department } : {} })).data).map((c: Raw) => ({
      id: c.id, name: c.name, email: c.email || '', role: c.role, roleLabel: c.role_label, departments: c.departments || [], inDepartment: !!c.in_department })),
  /** Hospital Admin only: give an Inventory profile (Requester / Approver name their department), with a reason. */
  assignProfile: async (userId: string, profile: string, department: string | null, reason: string) =>
    (await api.post('/inventory/profiles', { user_id: userId, profile, department, reason })).data,
  endProfile: async (id: string, reason: string) => (await api.post(`/inventory/profiles/${id}/end`, { reason })).data,
  transfers: async () => list((await api.get('/inventory/transfers')).data).map(mapTr),
  purchaseRequests: async () => list((await api.get('/inventory/purchase-requests')).data).map(mapPr),
  purchaseOrders: async () => list((await api.get('/inventory/purchase-orders')).data).map(mapPo),
  goodsReceipts: async () => list((await api.get('/inventory/goods-receipts')).data).map(mapGrn),
  exceptions: async () => list((await api.get('/inventory/exception-purchases')).data).map(mapExc),
  openingCounts: async () => list((await api.get('/inventory/opening-counts')).data).map(mapCount),
  adjustments: async () => list((await api.get('/pharmacy/stock-adjustments/')).data).map(mapAdj),
  budgets: async (): Promise<InvBudget[]> =>
    list((await api.get('/inventory/budgets')).data).map((b: Raw) => ({
      department: b.department, period: b.period, amount: b.amount, committed: b.committed, reason: b.reason, setBy: b.set_by, setAt: b.set_at })),
  reorderRules: async (): Promise<InvReorderRule[]> =>
    list((await api.get('/inventory/reorder-rules')).data).map((r: Raw) => ({
      id: r.id, itemId: r.item_id, item: r.item, location: r.location, min: r.min, max: r.max, active: r.active })),
  reorderAlerts: async (): Promise<InvReorderAlert[]> =>
    list((await api.get('/inventory/reorder-rules', { params: { alerts: 1 } })).data).map((a: Raw) => ({
      itemId: a.item_id, item: a.item, location: a.location, onHand: a.on_hand, inTransit: a.in_transit, min: a.min, max: a.max, suggested: a.suggested })),
  suppliers: async (): Promise<InvSupplier[]> =>
    list((await api.get('/pharmacy/suppliers/')).data).map((s: Raw) => ({
      id: s.id, code: s.supplier_code, name: s.name, phone: s.phone || '', email: s.email || '', status: s.status,
      leadDays: s.lead_time_days, terms: s.payment_terms_days, vendor: s.accounts_vendor || null })),
  unmatched: async (): Promise<InvUnmatched> => {
    const d = (await api.get('/inventory/suppliers/unmatched')).data;
    return { labSupplierNames: d.lab_supplier_names || [], suppliersWithoutVendor: d.suppliers_without_vendor || [] };
  },
  reports: async (): Promise<InvReports> => {
    const d = (await api.get('/inventory/reports')).data;
    return { valueByLocation: d.value_by_location, useByDepartment30d: d.use_by_department_30d,
             ledgerAgreement: d.ledger_agreement };
  },

  // actions — every rule is checked on the server; the server's message is shown as it is
  raiseRequisition: async (body: { from: string; to: string; reason: string; lines: { itemId: string; quantity: number }[] }) =>
    mapReq((await api.post('/inventory/requisitions', { from: body.from, to: body.to, reason: body.reason,
      lines: body.lines.map((l) => ({ item_id: l.itemId, quantity: l.quantity })) })).data),
  requisitionAction: async (id: string, act: 'approve' | 'reject' | 'cancel' | 'send', note = '') =>
    (await api.post(`/inventory/requisitions/${id}/${act}`, { note })).data,
  receiveTransfer: async (id: string, received: Record<string, number>) =>
    mapTr((await api.post(`/inventory/transfers/${id}/receive`, { received })).data),
  resolveDifference: async (lineId: string, resolution: 'RETURNED' | 'WRITTEN_OFF', reason: string) =>
    mapTr((await api.post(`/inventory/transfer-lines/${lineId}/resolve`, { resolution, reason })).data),
  purchaseRequestAction: async (id: string, action: 'submit' | 'approve' | 'reject' | 'issue_po' | 'record_delivery', reason = '') =>
    mapPr((await api.post(`/inventory/purchase-requests/${id}/action`, { action, reason })).data),
  supplierPerformance: async (): Promise<InvSupplierRecord[]> =>
    list((await api.get('/inventory/suppliers/performance')).data).map((s: Raw) => ({
      id: s.id, code: s.code, name: s.name, category: s.category || '', contact: s.contact || '', phone: s.phone || '', email: s.email || '',
      status: s.status || '', active: !!s.active, leadDays: s.lead_days, termsDays: s.terms_days, vendor: !!s.vendor,
      ordersOpen: s.orders_open, ordersOverdue: s.orders_overdue, ordersTotal: s.orders_total, deliveries: s.deliveries,
      onTimePct: s.on_time_pct ?? null, avgDays: s.avg_days ?? null, spend90d: s.spend_90d, lastPrices: s.last_prices || [] })),
  /** Procurement: raise a draft request for a department and submit it for approval. */
  raisePurchaseRequest: async (body: { itemId: string; quantity: number; supplierId: string | null; department: string; notes: string }) => {
    const pr = mapPr((await api.post('/inventory/purchase-requests', { item_id: body.itemId, quantity: body.quantity,
      supplier_id: body.supplierId, department: body.department, notes: body.notes })).data);
    return mapPr((await api.post(`/inventory/purchase-requests/${pr.id}/action`, { action: 'submit' })).data);
  },
  /** Procurement: order an approved request on the terms agreed with the supplier. */
  issuePurchaseOrder: async (prId: string, terms: { supplierId: string; expectedDate: string; prices: Record<string, string>; note: string }) =>
    mapPr((await api.post(`/inventory/purchase-requests/${prId}/issue-po`, {
      supplier_id: terms.supplierId, expected_date: terms.expectedDate, prices: terms.prices, note: terms.note })).data),
  reschedulePurchaseOrder: async (poId: string, expectedDate: string, reason: string) =>
    (await api.post(`/inventory/purchase-orders/${poId}/reschedule`, { expected_date: expectedDate, reason })).data,
  cancelPurchaseOrder: async (poId: string, reason: string) =>
    (await api.post(`/inventory/purchase-orders/${poId}/cancel`, { reason })).data,
  /** The storekeeper records what arrived against an open order; it waits for inspection before it enters stock. */
  recordDelivery: async (poId: string, invoiceNumber: string, lines: { poItemId: string; quantity: number; batchNumber: string; expiryDate: string }[], note = '') =>
    mapGrn((await api.post(`/inventory/purchase-orders/${poId}/deliveries`, {
      invoice_number: invoiceNumber, note,
      lines: lines.map((l) => ({ po_item_id: l.poItemId, quantity: l.quantity, batch_number: l.batchNumber, expiry_date: l.expiryDate })) })).data),
  postGoodsReceipt: async (id: string, checks: Record<string, boolean>) =>
    mapGrn((await api.post(`/inventory/goods-receipts/${id}/post`, { checks })).data),
  decideException: async (id: string, approve: boolean, note: string) =>
    (await api.post(`/inventory/exception-purchases/${id}/${approve ? 'approve' : 'reject'}`, { note })).data,
  decideOpeningCount: async (id: string, approve: boolean, countedQuantity: number | null, expiry: string | null, note: string) =>
    (await api.post('/inventory/opening-counts', { count_id: id, approve, counted_quantity: countedQuantity, expiry, note })).data,
  setReorderRule: async (itemId: string, location: string, min: number, max: number) =>
    (await api.post('/inventory/reorder-rules', { item_id: itemId, location, min, max })).data,
  setBudget: async (department: string, period: string, amount: number, reason: string) =>
    (await api.post('/inventory/budgets', { department, period, amount, reason })).data,
  /** Inventory Manager: an item's descriptive details, and merging a duplicate into the item kept (12 Nov 2026) */
  editItem: async (id: string, input: { brand?: string; manufacturer?: string; generic_name?: string; strength?: string }) =>
    (await api.post(`/inventory/items/${id}/edit`, input)).data,
  /** Inventory Manager: a new medicine with no stock (13 Nov 2026); refused for duplicates and controlled drugs */
  createItem: async (input: { name: string; generic_name: string; strength: string; category: string; brand: string; manufacturer: string; mrp: string; schedule: string; cold_chain: boolean }) =>
    (await api.post('/inventory/items', input)).data as { id: string; code: string },
  mergeItem: async (id: string, into: string, reason: string) =>
    (await api.post(`/inventory/items/${id}/merge`, { into, reason })).data as { moved: Record<string, number> },
  resolveLabSupplier: async (name: string, supplierId: string) =>
    (await api.post('/inventory/suppliers/resolve-lab', { name, supplier_id: supplierId })).data,

  // phase 4b: department stock sections and batch actions
  counts: async (location?: string): Promise<InvCount[]> =>
    list((await api.get('/inventory/counts', { params: location ? { location } : {} })).data).map((c: Raw) => ({
      id: c.id, number: c.number, status: c.status, location: c.location, item: c.item, batch: c.batch, counted: c.counted,
      difference: c.difference, requiredLevel: c.required_level || '', reason: c.reason || '', note: c.note || '', by: c.by || null,
      approvedBy: c.approved_by || null, at: c.at, code: c.code || '', locationName: c.location_name || c.location || '', value: c.value || '0.00',
      postedAt: c.posted_at || null, byId: c.by_id || null })),
  team: async (): Promise<InvTeamMember[]> =>
    list((await api.get('/inventory/team')).data).map((m: Raw) => ({
      id: m.id, name: m.name, email: m.email || '', role: m.role, roleLabel: m.role_label, active: !!m.active, lastLogin: m.last_login || null,
      profiles: m.profiles || [], actions30d: m.actions_30d || 0, movements30d: m.movements_30d || 0 })),
  audit: async (limit = 300): Promise<InvAuditEntry[]> =>
    list((await api.get('/inventory/audit', { params: { limit } })).data).map((a: Raw) => ({
      id: a.id, action: a.action, entity: a.entity, entityId: a.entity_id, by: a.by || null, at: a.at, details: a.details || {} })),
  stockControl: async (): Promise<InvStockControl> => {
    const d = (await api.get('/inventory/stock-control')).data;
    return {
      cycleDays: d.cycle_days || {}, slowMovingDays: d.slow_moving_days, ledger: d.ledger || { ok: false, problems: [], count: 0 },
      balances: list(d.balances).map((b: Raw) => ({
        id: b.id, batchId: b.batch_id, batch: b.batch, itemId: b.item_id, item: b.item, code: b.code, type: b.type, controlled: !!b.controlled,
        location: b.location, locationName: b.location_name, restricted: !!b.restricted, quantity: b.quantity, cost: b.cost, value: b.value,
        cls: b.class, expiry: b.expiry, daysToExpiry: b.days_to_expiry, quarantined: !!b.quarantined, lastCounted: b.last_counted || null,
        lastCountNumber: b.last_count_number || null, lastCountStatus: b.last_count_status || null, countDueOn: b.count_due_on,
        countOverdue: !!b.count_overdue, lastMovement: b.last_movement || null, idleDays: b.idle_days, slowMoving: !!b.slow_moving })),
    };
  },
  raiseCount: async (batchId: string, location: string, counted: number, reason: string, note = '') =>
    (await api.post('/inventory/counts', { batch_id: batchId, location, counted, reason, note })).data,
  decideCount: async (id: string, approve: boolean, note: string) =>
    (await api.post(`/inventory/counts/${id}/decide`, { approve, note })).data,
  recordUse: async (itemId: string, quantity: number, reason: string, location: string) =>
    (await api.post('/inventory/use', { item_id: itemId, quantity, reason, location })).data,
  /** People who may witness a controlled-drug destruction or return: another active pharmacist, nurse, the Pharmacy
   * Admin or a Hospital Admin (the roles the server accepts); never yourself. */
  witnesses: async (): Promise<{ id: string; name: string; roleLabel: string }[]> => {
    const ok = ['PHARMACIST', 'NURSE', 'DEPARTMENT_ADMIN', 'HOSPITAL_ADMIN', 'INVENTORY_MANAGER'];
    return list((await api.get('/pharmacy/controlled-drug/eligible-witnesses/')).data)
      .filter((w: Raw) => ok.includes(w.role))
      .map((w: Raw) => ({ id: w.id, name: w.name, roleLabel: w.role_label }));
  },
  quarantineBatch: async (batchId: string, reason: string) =>
    (await api.post(`/pharmacy/batches/${batchId}/quarantine/`, { reason })).data,
  returnToSupplier: async (batchId: string, body: { supplierName: string; debitNote: string; quantity: number; reason: string; witnessId?: string; location?: string }) =>
    (await api.post(`/pharmacy/batches/${batchId}/return-to-vendor/`, {
      supplier_name: body.supplierName, debit_note: body.debitNote, quantity: body.quantity, reason: body.reason, witness_id: body.witnessId || null,
      location: body.location || null })).data,
  destroyBatch: async (batchId: string, body: { certificateId: string; method: string; reason: string; witnessId?: string }) =>
    (await api.post(`/pharmacy/batches/${batchId}/destroy/`, {
      certificate_id: body.certificateId, method: body.method, reason: body.reason, witness_id: body.witnessId || null })).data,
};
