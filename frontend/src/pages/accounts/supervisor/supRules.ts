// Accounts · supervisor · new look (docs/HEALTHRAY_GAP.md section 23, phase A4): six rail pages in place of the 15-item
// sidebar (Review queue, Approvals, Collections & compliance, Daily close, Team & escalations, Masters), which old menu
// pages sit under each as sub-tabs with the old counts, the "needs attention" items, and which submission the Review
// queue button opens. Pure rules, no React.

export type SupPage = 'queue' | 'approvals' | 'oversight' | 'close' | 'tracking' | 'masters';
/** Rail order. */
export const SUP_PAGES: SupPage[] = ['queue', 'approvals', 'oversight', 'close', 'tracking', 'masters'];

export const SUP_PAGE_TITLE: Record<SupPage, string> = {
  queue: 'Review queue',
  approvals: 'Approvals',
  oversight: 'Collections & compliance',
  close: 'Daily close',
  tracking: 'Team & escalations',
  masters: 'Masters',
};

export const SUP_PAGE_DESCRIPTION: Record<SupPage, string> = {
  queue: 'Everything the executives submitted that waits on you, oldest first. Over your limit, you verify and forward to the Accounts Manager.',
  approvals: 'Journals, vendor bills, expenses and bank matches by type.',
  oversight: 'Write-offs and escalated collection cases, GST batches to review and documents to validate.',
  close: "Today's blockers, checks and section progress; run the close and lock the day.",
  tracking: 'How each executive is doing, escalations to forward to the Accounts Manager, and the audit trail.',
  masters: 'The chart of accounts, who may approve what (DoFA) and the audit hash chain. Read-only here.',
};

/** The old menu pages (tab values) under each rail page; the first opens with the page. Labels as in the old menu. */
const SECTIONS: Record<SupPage, { key: string; label: string }[]> = {
  queue: [{ key: 'overview', label: 'Review queue' }],
  approvals: [
    { key: 'journals', label: 'Journal approvals' }, { key: 'bills', label: 'Vendor bill approvals' },
    { key: 'expenses', label: 'Expense approvals' }, { key: 'recon', label: 'Reconciliation reviews' },
  ],
  oversight: [{ key: 'collections', label: 'Collection oversight' }, { key: 'gst', label: 'GST review' }, { key: 'docs', label: 'Document validation' }],
  close: [{ key: 'close', label: 'Daily close' }],
  tracking: [{ key: 'team', label: 'Team activity' }, { key: 'escalations', label: 'Escalations' }, { key: 'audit', label: 'Audit trail' }],
  masters: [{ key: 'masters', label: 'Masters' }],
};
const MASTER_KEYS = ['coa', 'dofa', 'auditchain', 'audit-chain'];

/** The rail page an old page belongs to; the three masters belong to Masters; anything unknown opens the review queue. */
export const supPageOf = (tab: string): SupPage =>
  (MASTER_KEYS.includes(tab) ? 'masters' : SUP_PAGES.find((p) => SECTIONS[p].some((s) => s.key === tab))) || 'queue';
export const supFirstTab = (page: SupPage): string => SECTIONS[page][0].key;

/** The old menu's counts and red flags (0 / missing while loading: nothing shows). */
export interface SupTodo {
  pending?: number;
  critical?: number;
  journals?: number;
  bills?: number;
  billsAlert?: boolean;
  expenses?: number;
  expensesAlert?: boolean;
  recon?: number;
  collections?: number;
  collectionsAlert?: boolean;
  gst?: number;
  docs?: number;
  closeBlockers?: number;
  team?: number;
  escalations?: number;
}

const tabTodo = (t: SupTodo): Record<string, { count?: number; alert?: boolean }> => ({
  overview: { count: t.pending, alert: !!t.critical },
  journals: { count: t.journals },
  bills: { count: t.bills, alert: !!t.billsAlert },
  expenses: { count: t.expenses, alert: !!t.expensesAlert },
  recon: { count: t.recon },
  collections: { count: t.collections, alert: !!t.collectionsAlert },
  gst: { count: t.gst },
  docs: { count: t.docs },
  close: { count: t.closeBlockers, alert: !!t.closeBlockers },
  team: { count: t.team },
  escalations: { count: t.escalations, alert: !!t.escalations },
});

type SubTab = { key: string; label: string; count?: number; alert?: boolean };
const withCounts = (page: SupPage, t: SupTodo): SubTab[] => {
  const todo = tabTodo(t);
  return SECTIONS[page].map((s) => {
    const c = todo[s.key];
    return c?.count ? { ...s, count: c.count, alert: !!c.alert } : { ...s };
  });
};

/** Sub-tabs for a rail page (only when it has more than one section), each with the old menu's count. */
export const supSubTabs = (page: SupPage, t: SupTodo): SubTab[] =>
  (SECTIONS[page].length < 2 ? [] : withCounts(page, t));

/** Count on a rail page: its sections' counts added up (a one-section page shows its own), red when any is red. */
export const supPageCount = (page: SupPage, t: SupTodo): { count?: number; alert?: boolean } => {
  const tabs = withCounts(page, t).filter((s) => s.count);
  const count = tabs.reduce((sum, s) => sum + (s.count || 0), 0);
  return count ? { count, alert: tabs.some((s) => s.alert) } : {};
};

export interface SupAttentionItem {
  key: string;
  tone: 'red' | 'amber';
  text: string;
  go: { tab: string; filter?: string };
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The header's "needs attention" chip: what is wrong or late (red), then what to pass on (amber). */
export const supAttention = (t: { critical: number; overdue: number; closeBlockers: number; openEscalations: number; escalatedCases: number }): SupAttentionItem[] => {
  const items: SupAttentionItem[] = [];
  if (t.critical) items.push({ key: 'critical', tone: 'red', text: `${plural(t.critical, 'submission carries', 'submissions carry')} a critical risk flag`, go: { tab: 'overview', filter: 'critical' } });
  if (t.overdue) items.push({ key: 'overdue', tone: 'red', text: `${plural(t.overdue, 'review', 'reviews')} waiting over 24 hours`, go: { tab: 'overview', filter: 'overdue' } });
  if (t.closeBlockers) items.push({ key: 'close', tone: 'red', text: `${plural(t.closeBlockers, 'blocker', 'blockers')} on today's close`, go: { tab: 'close', filter: 'open' } });
  if (t.openEscalations) items.push({ key: 'esc', tone: 'amber', text: `${plural(t.openEscalations, 'escalation', 'escalations')} to forward to the Accounts Manager`, go: { tab: 'escalations', filter: 'open' } });
  if (t.escalatedCases) items.push({ key: 'cases', tone: 'amber', text: `${plural(t.escalatedCases, 'collection case', 'collection cases')} escalated`, go: { tab: 'collections', filter: 'escalated' } });
  return items;
};

/** The submission the Review queue button opens: the oldest one waiting (the queue's own order). */
export const supNextReview = (pending: { id: string; submitted_at: string }[]): string | null => {
  const oldest = [...pending].sort((a, b) => new Date(a.submitted_at).getTime() - new Date(b.submitted_at).getTime())[0];
  return oldest ? oldest.id : null;
};
