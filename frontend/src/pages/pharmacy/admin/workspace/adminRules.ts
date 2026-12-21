// Pharmacy · admin · new look (docs/HEALTHRAY_GAP.md section 21, phase P7): the short rail (six pages), which old menu pages
// sit under each as sub-tabs, the rail's to-do counts and the "needs attention" items. Pure rules, no React.

export type AdminPage = 'overview' | 'staff' | 'ops' | 'stock' | 'cd' | 'gov';

/** Old pages with no server list yet (9 Dec 2026, P4): hidden in both looks until the server has them. */
export const ADMIN_TABS_OFF: readonly string[] = ['cd', 'reports'];
export const adminTabOn = (tab: string) => !ADMIN_TABS_OFF.includes(tab);

export const ADMIN_PAGE_TITLE: Record<AdminPage, string> = {
  overview: 'Overview',
  staff: 'Staff',
  ops: 'Operations',
  stock: 'Stock',
  cd: 'Controlled drugs',
  gov: 'Audit & settings',
};

export const ADMIN_PAGE_DESCRIPTION: Record<AdminPage, string> = {
  overview: 'Today across the OPD counter, the wards and OTC: prescriptions, stock, staff and alerts.',
  staff: 'Who works in the pharmacy, the duty roster and new joiners.',
  ops: 'Work at each dispensing point: volumes, waiting and turnaround.',
  stock: 'Stock problems, the pharmacy stock, requests to the Central Store and suppliers.',
  cd: 'Schedule X and narcotic drugs: register balance against the shelf.',
  gov: 'Daily and monthly reports, the audit trail and the department settings.',
};

/** The old menu pages (activeTab values) under each rail page; the first one opens with the page. Labels as in the old menu. */
const SECTIONS: Record<AdminPage, { key: string; label: string }[]> = {
  overview: [{ key: 'overview', label: 'Overview' }],
  staff: [{ key: 'staff', label: 'Staff & roster' }, { key: 'schedule', label: 'Duty scheduling' }, { key: 'joiners', label: 'New joiners' }],
  ops: [{ key: 'ops', label: 'Pharmacy operations' }],
  stock: [{ key: 'inv', label: 'Inventory health' }, { key: 'stock', label: 'Pharmacy stock' }, { key: 'requisitions', label: 'Requisitions' }, { key: 'supp', label: 'Suppliers & procurement' }],
  cd: [{ key: 'cd', label: 'Controlled drug monitoring' }],
  gov: [{ key: 'reports', label: 'Reports' }, { key: 'audit', label: 'Audit logs' }, { key: 'settings', label: 'Department settings' }],
};
for (const p of Object.keys(SECTIONS) as AdminPage[]) SECTIONS[p] = SECTIONS[p].filter((s) => adminTabOn(s.key));

/** Rail order: Alt+1 … Alt+n (a page with no section left is not shown). */
export const ADMIN_PAGES: AdminPage[] = (['overview', 'staff', 'ops', 'stock', 'cd', 'gov'] as AdminPage[]).filter((p) => SECTIONS[p].length > 0);

/** The rail page an old page belongs to; anything unknown opens Overview (the old default). */
export const adminPageOf = (tab: string): AdminPage => ADMIN_PAGES.find((p) => SECTIONS[p].some((s) => s.key === tab)) || 'overview';
export const adminFirstTab = (page: AdminPage): string => SECTIONS[page][0].key;

/** To-do figures from the workspace's own lists (0 while they load: then nothing shows). */
export interface AdminTodo {
  shiftGaps?: number;
  stockoutCount?: number;
  discCount?: number;
  awaitingPoCount?: number;
}

/** Sub-tabs for a rail page (only when it has more than one section), each with its own to-do count. */
export const adminSubTabs = (page: AdminPage, t: AdminTodo): { key: string; label: string; count?: number; alert?: boolean }[] => {
  const list = SECTIONS[page];
  if (list.length < 2) return [];
  const count: Record<string, { count?: number; alert?: boolean }> = {
    schedule: { count: t.shiftGaps, alert: true },
    inv: { count: t.stockoutCount, alert: true },
    supp: { count: t.awaitingPoCount },
  };
  return list.map((s) => ({ ...s, ...(count[s.key]?.count ? count[s.key] : {}) }));
};

/** Count on a rail page: to-do only, red when something is wrong. No count when nothing waits. */
export const adminPageCount = (page: AdminPage, t: AdminTodo): { count?: number; alert?: boolean } => {
  const gaps = t.shiftGaps || 0, out = t.stockoutCount || 0, disc = t.discCount || 0, po = t.awaitingPoCount || 0;
  if (page === 'staff' && gaps) return { count: gaps, alert: true };
  if (page === 'stock' && out + po) return { count: out + po, alert: out > 0 };
  if (page === 'cd' && disc) return { count: disc, alert: true };
  return {};
};

export interface AdminAttentionItem {
  key: string;
  tone: 'red' | 'amber';
  text: string;
  action: string;
  /** the old page (activeTab) the button opens */
  go: string;
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The header's "needs attention" chip: controlled-drug issues and stock-outs first (red), then shift gaps and orders. */
export const adminAttention = (t: AdminTodo): AdminAttentionItem[] => {
  const items: AdminAttentionItem[] = [];
  if (t.discCount && adminTabOn('cd')) items.push({ key: 'cd', tone: 'red', text: `${plural(t.discCount, 'controlled drug', 'controlled drugs')}: register and shelf differ`, action: 'Open', go: 'cd' });
  if (t.stockoutCount) items.push({ key: 'out', tone: 'red', text: `${plural(t.stockoutCount, 'medicine', 'medicines')} out of stock`, action: 'Open', go: 'inv' });
  if (t.shiftGaps) items.push({ key: 'gaps', tone: 'amber', text: `${plural(t.shiftGaps, 'shift', 'shifts')} not fully covered`, action: 'Open', go: 'schedule' });
  if (t.awaitingPoCount) items.push({ key: 'po', tone: 'amber', text: `${plural(t.awaitingPoCount, 'supplier order', 'supplier orders')} waiting for approval`, action: 'Open', go: 'supp' });
  return items;
};
