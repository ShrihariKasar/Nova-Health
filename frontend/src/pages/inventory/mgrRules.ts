// Inventory · manager · new look (docs/HEALTHRAY_GAP.md section 22, phase I2): the short rail of six pages in place of the
// 16-item sidebar, which old menu pages sit under each as sub-tabs, the to-do counts, the "needs attention" items and the
// home queue. Pure rules, no React.

export type MgrPage = 'today' | 'stock' | 'requests' | 'purchasing' | 'masters' | 'control';
/** Rail order: Alt+1 … Alt+6. */
export const MGR_PAGES: MgrPage[] = ['today', 'stock', 'requests', 'purchasing', 'masters', 'control'];

export const MGR_PAGE_TITLE: Record<MgrPage, string> = {
  today: 'Today',
  stock: 'Stock',
  requests: 'Requests',
  purchasing: 'Purchasing',
  masters: 'Masters',
  control: 'Reports & settings',
};

export const MGR_PAGE_DESCRIPTION: Record<MgrPage, string> = {
  today: 'Requests waiting on the stores, what needs attention, stock value and the ledger check.',
  stock: 'Stock by location from one ledger, its movements, batches and expiry, counts and adjustments.',
  requests: 'Department requests to a store and the stock on its way between stores.',
  purchasing: 'Purchase requests, orders to suppliers, deliveries to inspect and emergency purchases.',
  masters: 'Items, suppliers and store locations.',
  control: 'Reports on the ledger and the department settings.',
};

/** The old menu pages (tab values) under each rail page; the first one opens with the page. Labels as in the old menu. */
const SECTIONS: Record<MgrPage, { key: string; label: string }[]> = {
  today: [{ key: 'overview', label: 'Today' }],
  stock: [{ key: 'stock', label: 'Stock by location' }, { key: 'ledger', label: 'Stock ledger' }, { key: 'batches', label: 'Batches & expiry' }, { key: 'counts', label: 'Counts & adjustments' }],
  requests: [{ key: 'requisitions', label: 'Requisitions' }, { key: 'transfers', label: 'Transfers' }],
  purchasing: [{ key: 'purchase-requests', label: 'Purchase requests' }, { key: 'orders', label: 'Purchase orders' }, { key: 'receipts', label: 'Goods receipts' }, { key: 'exceptions', label: 'Emergency purchases' }],
  masters: [{ key: 'items', label: 'Items' }, { key: 'suppliers', label: 'Suppliers' }, { key: 'locations', label: 'Locations' }],
  control: [{ key: 'reports', label: 'Reports' }, { key: 'settings', label: 'Settings' }],
};

/** The rail page an old page belongs to; anything unknown opens Today (the old default). */
export const mgrPageOf = (tab: string): MgrPage => MGR_PAGES.find((p) => SECTIONS[p].some((s) => s.key === tab)) || 'today';
export const mgrFirstTab = (page: MgrPage): string => SECTIONS[page][0].key;

/** To-do figures from the inventory KPIs (0 / missing while they load: then nothing shows). */
export interface MgrTodo {
  outOfStock?: number;
  belowReorder?: number;
  expiring?: number;
  expired?: number;
  countsPending?: number;
  reqApprove?: number;
  reqToSend?: number;
  escalated?: number;
  inTransit?: number;
  shortReceipts?: number;
  ordersOpen?: number;
  overdueOrders?: number;
  receiptsToInspect?: number;
  exceptions?: number;
  unmatchedSuppliers?: number;
  ledgerProblem?: boolean;
}

/** Each old page's to-do count, as the old sidebar showed it (master totals are not to-do, so they are left out). */
const tabTodo = (t: MgrTodo): Record<string, { count?: number; alert?: boolean }> => ({
  stock: { count: t.belowReorder, alert: !!t.outOfStock },
  batches: { count: t.expiring, alert: !!t.expired },
  counts: { count: t.countsPending, alert: true },
  requisitions: { count: (t.reqApprove || 0) + (t.reqToSend || 0), alert: !!t.escalated },
  transfers: { count: t.inTransit, alert: !!t.shortReceipts },
  orders: { count: t.ordersOpen, alert: !!t.overdueOrders },
  receipts: { count: t.receiptsToInspect },
  exceptions: { count: t.exceptions, alert: true },
  suppliers: { count: t.unmatchedSuppliers, alert: true },
});

/** Sub-tabs for a rail page (only when it has more than one section), each with its own to-do count. */
export const mgrSubTabs = (page: MgrPage, t: MgrTodo): { key: string; label: string; count?: number; alert?: boolean }[] => {
  const list = SECTIONS[page];
  if (list.length < 2) return [];
  const todo = tabTodo(t);
  return list.map((s) => {
    const c = todo[s.key];
    return c?.count ? { ...s, count: c.count, alert: !!c.alert } : { ...s };
  });
};

/** Count on a rail page: its sub-tabs' to-do added up, red when any of them is. No count when nothing waits. */
export const mgrPageCount = (page: MgrPage, t: MgrTodo): { count?: number; alert?: boolean } => {
  const tabs = mgrSubTabs(page, t).filter((s) => s.count);
  const count = tabs.reduce((sum, s) => sum + (s.count || 0), 0);
  return count ? { count, alert: tabs.some((s) => s.alert) } : {};
};

export interface MgrAttentionItem {
  key: string;
  tone: 'red' | 'amber';
  text: string;
  action: string;
  /** the old page (tab) and filter the button opens */
  go: { tab: string; filter?: string };
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The header's "needs attention" chip: what is wrong first (red), then what is waiting on the manager (amber). */
export const mgrAttention = (t: MgrTodo): MgrAttentionItem[] => {
  const items: MgrAttentionItem[] = [];
  const add = (on: number | boolean | undefined, key: string, tone: 'red' | 'amber', text: string, tab: string, filter?: string) => {
    if (on) items.push({ key, tone, text, action: 'Open', go: { tab, filter } });
  };
  add(t.outOfStock, 'out', 'red', plural(t.outOfStock || 0, 'item', 'items') + ' out of stock', 'stock', 'out');
  add(t.expired, 'expired', 'red', `${plural(t.expired || 0, 'batch', 'batches')} past expiry still holding stock`, 'batches', 'expired');
  add(t.escalated, 'escalated', 'red', `${plural(t.escalated || 0, 'requisition', 'requisitions')} escalated`, 'requisitions', 'SUBMITTED');
  add(t.overdueOrders, 'overdue', 'red', `${plural(t.overdueOrders || 0, 'purchase order', 'purchase orders')} overdue`, 'orders', 'overdue');
  add(t.shortReceipts, 'short', 'red', `${plural(t.shortReceipts || 0, 'short receipt', 'short receipts')} to resolve`, 'transfers', 'RECEIVED_SHORT');
  add(t.ledgerProblem, 'ledger', 'red', 'The ledger does not agree with the stock balances', 'reports');
  add(t.countsPending, 'counts', 'amber', `${plural(t.countsPending || 0, 'opening count', 'opening counts')} to approve`, 'counts', 'PENDING');
  add(t.receiptsToInspect, 'grn', 'amber', `${plural(t.receiptsToInspect || 0, 'delivery', 'deliveries')} to inspect`, 'receipts', 'Pending QC');
  add(t.exceptions, 'exceptions', 'amber', `${plural(t.exceptions || 0, 'emergency purchase', 'emergency purchases')} to approve`, 'exceptions');
  add(t.unmatchedSuppliers, 'suppliers', 'amber', `${plural(t.unmatchedSuppliers || 0, 'lab supplier name', 'lab supplier names')} not matched to a supplier`, 'suppliers');
  return items;
};

/** Home queue: requisitions waiting on the stores (to approve, then to send), oldest first. */
export const mgrQueue = <R extends { status: string; requestedAt: string }>(reqs: R[]): R[] =>
  reqs.filter((r) => r.status === 'SUBMITTED' || r.status === 'APPROVED')
    .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
