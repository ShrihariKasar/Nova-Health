// Accounts · finance controller · new look (docs/HEALTHRAY_GAP.md section 23, phase A6): six rail pages in place of the
// 24-item sidebar (Overview, Period close, Treasury & reporting, Compliance & audit, Governance, Masters & staff), which
// old menu pages sit under each as sub-tabs with the old counts, and the "needs attention" items. Home stays the
// integrity overview (figures above the decision table). Pure rules, no React.

export type CtlPage = 'overview' | 'close' | 'treasury' | 'compliance' | 'governance' | 'admin';
/** Rail order. */
export const CTL_PAGES: CtlPage[] = ['overview', 'close', 'treasury', 'compliance', 'governance', 'admin'];

export const CTL_PAGE_TITLE: Record<CtlPage, string> = {
  overview: 'Overview',
  close: 'Period close',
  treasury: 'Treasury & reporting',
  compliance: 'Compliance & audit',
  governance: 'Governance',
  admin: 'Masters & staff',
};

export const CTL_PAGE_DESCRIPTION: Record<CtlPage, string> = {
  overview: 'Close readiness, payments, exceptions and bank figures above what waits on you: integrity questions, risks and actions.',
  close: 'Month-end, quarter-end and year-end close, and the period locks.',
  treasury: 'Payment batches to release, bank reconciliations and accounts, and the financial statements.',
  compliance: 'Tax returns, audit (PBC) requests, auditor access and the audit trail.',
  governance: 'Internal control violations, high-risk items, exceptions and financial policies.',
  admin: 'Chart of accounts, DoFA, audit hash chain, stock postings link, approval limits, staff and the duty roster.',
};

/** The old menu pages (tab values) under each rail page; the first opens with the page. Labels as in the old menu. */
const SECTIONS: Record<CtlPage, { key: string; label: string }[]> = {
  overview: [{ key: 'overview', label: 'Integrity overview' }],
  close: [
    { key: 'monthend', label: 'Month-end close' }, { key: 'quarterend', label: 'Quarter-end close' },
    { key: 'yearend', label: 'Year-end close' }, { key: 'locks', label: 'Period locks' },
  ],
  treasury: [{ key: 'payments', label: 'Payment release' }, { key: 'bank', label: 'Bank control' }, { key: 'statements', label: 'Financial statements' }],
  compliance: [
    { key: 'gst', label: 'GST compliance' }, { key: 'auditready', label: 'Audit readiness' },
    { key: 'auditors', label: 'Auditor access' }, { key: 'audit', label: 'Audit trail' },
  ],
  governance: [
    { key: 'controls', label: 'Internal controls' }, { key: 'highrisk', label: 'High-risk review' },
    { key: 'exceptions', label: 'Exception governance' }, { key: 'policies', label: 'Financial policies' },
  ],
  admin: [
    { key: 'masters', label: 'Masters' }, { key: 'stocklink', label: 'Stock postings link' }, { key: 'limits', label: 'Approval limits' },
    { key: 'staff', label: 'Staff & credentials' }, { key: 'scheduling', label: 'Duty scheduling' },
  ],
};
const MASTER_KEYS = ['coa', 'dofa', 'auditchain'];

/** The rail page an old page belongs to; the masters belong to Masters & staff; anything unknown (or the server's
 *  old "dashboard" link) opens the overview. */
export const ctlPageOf = (tab: string): CtlPage =>
  (MASTER_KEYS.includes(tab) ? 'admin' : CTL_PAGES.find((p) => SECTIONS[p].some((s) => s.key === tab))) || 'overview';
export const ctlFirstTab = (page: CtlPage): string => SECTIONS[page][0].key;

/** The old menu's count and red flag per page (tab value). */
export type CtlTodo = Partial<Record<string, { count?: number; alert?: boolean }>>;
type SubTab = { key: string; label: string; count?: number; alert?: boolean };

const withCounts = (page: CtlPage, t: CtlTodo): SubTab[] =>
  SECTIONS[page].map((s) => {
    const c = t[s.key];
    const out: SubTab = { ...s };
    if (c?.count) out.count = c.count;
    if (c?.alert) out.alert = true;
    return out;
  });

/** Sub-tabs for a rail page (only when it has more than one section), each with the old menu's count. */
export const ctlSubTabs = (page: CtlPage, t: CtlTodo): SubTab[] => (SECTIONS[page].length < 2 ? [] : withCounts(page, t));

/** Count on a rail page: its sections' counts added up, red when any section is red. Nothing when nothing waits. */
export const ctlPageCount = (page: CtlPage, t: CtlTodo): { count?: number; alert?: boolean } => {
  const tabs = withCounts(page, t);
  const count = tabs.reduce((sum, s) => sum + (s.count || 0), 0);
  return count ? { count, alert: tabs.some((s) => !!s.alert) } : {};
};

export interface CtlAttentionItem {
  key: string;
  tone: 'red' | 'amber';
  text: string;
  go: { tab: string; filter?: string };
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The header's "needs attention" chip: what breaks the close or the books (red), then follow-ups (amber). */
export const ctlAttention = (t: {
  closeBlockers: number; failingBatches: number; unexplained: number; criticalControls: number;
  frozen: number; reopenRequests: number; unassigned: number; pbcGaps: number;
}): CtlAttentionItem[] => {
  const items: CtlAttentionItem[] = [];
  if (t.closeBlockers) items.push({ key: 'close', tone: 'red', text: `${plural(t.closeBlockers, 'blocker', 'blockers')} on the month-end close`, go: { tab: 'monthend', filter: 'open' } });
  if (t.failingBatches) items.push({ key: 'batches', tone: 'red', text: `${plural(t.failingBatches, 'payment batch fails its', 'payment batches fail their')} checks`, go: { tab: 'payments', filter: 'blocked' } });
  if (t.unexplained) items.push({ key: 'recon', tone: 'red', text: `${plural(t.unexplained, 'bank reconciliation has an', 'bank reconciliations have an')} unexplained difference`, go: { tab: 'bank', filter: 'open' } });
  if (t.criticalControls) items.push({ key: 'controls', tone: 'red', text: `${plural(t.criticalControls, 'critical control violation', 'critical control violations')} open`, go: { tab: 'controls', filter: 'critical' } });
  if (t.frozen) items.push({ key: 'frozen', tone: 'amber', text: `${plural(t.frozen, 'bank account', 'bank accounts')} frozen`, go: { tab: 'bank', filter: 'accounts' } });
  if (t.reopenRequests) items.push({ key: 'reopen', tone: 'amber', text: plural(t.reopenRequests, 'period reopen request', 'period reopen requests'), go: { tab: 'locks', filter: 'requests' } });
  if (t.unassigned) items.push({ key: 'owner', tone: 'amber', text: `${plural(t.unassigned, 'exception', 'exceptions')} without an owner`, go: { tab: 'exceptions', filter: 'unassigned' } });
  if (t.pbcGaps) items.push({ key: 'pbc', tone: 'amber', text: `${plural(t.pbcGaps, 'audit request', 'audit requests')} with gaps`, go: { tab: 'auditready', filter: 'gaps' } });
  return items;
};
