// Accounts · manager · new look (docs/HEALTHRAY_GAP.md section 23, phase A5): six rail pages in place of the 22-item
// sidebar (Approvals, Money in & out, Budget & compliance, Reviews & close, Team & tracking, Masters), which old menu
// pages sit under each as sub-tabs with the old counts, the "needs attention" items, and which case the Escalated
// approvals button opens. Home is the escalated approvals queue; the command centre moves next to the weekly review.
// Pure rules, no React.

export type MgrPage = 'approvals' | 'money' | 'budget' | 'reviews' | 'people' | 'masters';
/** Rail order. */
export const MGR_PAGES: MgrPage[] = ['approvals', 'money', 'budget', 'reviews', 'people', 'masters'];
/** The page the new look opens on (no ?tab): the manager's work queue. */
export const MGR_HOME_TAB = 'escalated';

export const MGR_PAGE_TITLE: Record<MgrPage, string> = {
  approvals: 'Approvals',
  money: 'Money in & out',
  budget: 'Budget & compliance',
  reviews: 'Reviews & close',
  people: 'Team & tracking',
  masters: 'Masters',
};

export const MGR_PAGE_DESCRIPTION: Record<MgrPage, string> = {
  approvals: 'Cases the supervisors escalated to you and every transaction of ₹ 1 L or more. Above your limit, you forward to the Finance Controller.',
  money: 'Receivables at risk and write-offs, vendor bills to pay, and the cash projection against the buffer.',
  budget: 'Department budgets and cost centres, GST batches with issues and financial exceptions.',
  reviews: 'The command centre, the weekly financial review and month-end readiness.',
  people: 'How supervisors, executives and departments are doing, escalations, the audit trail, staff and the duty roster.',
  masters: 'The chart of accounts, who may approve what (DoFA), the audit hash chain and the stock postings link.',
};

/** The old menu pages (tab values) under each rail page; the first opens with the page. Labels as in the old menu. */
const SECTIONS: Record<MgrPage, { key: string; label: string }[]> = {
  approvals: [{ key: 'escalated', label: 'Escalated approvals' }, { key: 'highvalue', label: 'High-value transactions' }],
  money: [{ key: 'receivables', label: 'Receivables control' }, { key: 'payables', label: 'Payables control' }, { key: 'cash', label: 'Cash flow monitor' }],
  budget: [
    { key: 'budgets', label: 'Department budgets' }, { key: 'costcenter', label: 'Cost centre analysis' },
    { key: 'gst', label: 'GST oversight' }, { key: 'exceptions', label: 'Financial exceptions' },
  ],
  reviews: [{ key: 'overview', label: 'Command centre' }, { key: 'weekly', label: 'Weekly financial review' }, { key: 'monthend', label: 'Month-end readiness' }],
  people: [
    { key: 'team', label: 'Team performance' }, { key: 'deptperf', label: 'Department performance' }, { key: 'escalations', label: 'Escalations' },
    { key: 'audit', label: 'Audit trail' }, { key: 'staff', label: 'Staff & credentials' }, { key: 'scheduling', label: 'Duty scheduling' },
  ],
  masters: [{ key: 'masters', label: 'Masters' }, { key: 'stocklink', label: 'Stock postings link' }],
};
const MASTER_KEYS = ['coa', 'dofa', 'auditchain'];

/** The rail page an old page belongs to; the masters belong to Masters; anything unknown opens Approvals. */
export const mgrPageOf = (tab: string): MgrPage =>
  (MASTER_KEYS.includes(tab) ? 'masters' : MGR_PAGES.find((p) => SECTIONS[p].some((s) => s.key === tab))) || 'approvals';
export const mgrFirstTab = (page: MgrPage): string => SECTIONS[page][0].key;

/** The old menu's counts and red flags (0 / missing while loading: nothing shows). */
export interface MgrTodo {
  escalated?: number;
  highvalue?: number;
  receivables?: number;
  receivablesAlert?: boolean;
  payables?: number;
  payablesAlert?: boolean;
  /** the old menu showed Cash flow monitor red, with no count, when the projection falls below the buffer */
  cashAlert?: boolean;
  budgets?: number;
  gst?: number;
  exceptions?: number;
  exceptionsAlert?: boolean;
  overview?: number;
  overviewAlert?: boolean;
  monthend?: number;
  team?: number;
  escalations?: number;
}

type SubTab = { key: string; label: string; count?: number; alert?: boolean };

const tabTodo = (t: MgrTodo): Record<string, { count?: number; alert?: boolean }> => ({
  escalated: { count: t.escalated, alert: !!t.escalated },
  highvalue: { count: t.highvalue },
  receivables: { count: t.receivables, alert: !!t.receivablesAlert },
  payables: { count: t.payables, alert: !!t.payablesAlert },
  cash: { alert: !!t.cashAlert },
  budgets: { count: t.budgets, alert: !!t.budgets },
  gst: { count: t.gst },
  exceptions: { count: t.exceptions, alert: !!t.exceptionsAlert },
  overview: { count: t.overview, alert: !!t.overviewAlert },
  monthend: { count: t.monthend, alert: !!t.monthend },
  team: { count: t.team, alert: !!t.team },
  escalations: { count: t.escalations, alert: !!t.escalations },
});

const withCounts = (page: MgrPage, t: MgrTodo): SubTab[] => {
  const todo = tabTodo(t);
  return SECTIONS[page].map((s) => {
    const c = todo[s.key];
    if (!c) return { ...s };
    const out: SubTab = { ...s };
    if (c.count) out.count = c.count;
    if (c.alert && (c.count || !('count' in c))) out.alert = true;
    return out;
  });
};

/** Sub-tabs for a rail page (only when it has more than one section), each with the old menu's count. */
export const mgrSubTabs = (page: MgrPage, t: MgrTodo): SubTab[] => (SECTIONS[page].length < 2 ? [] : withCounts(page, t));

/** Count on a rail page: its sections' counts added up, red when any section is red. Nothing when nothing waits. */
export const mgrPageCount = (page: MgrPage, t: MgrTodo): { count?: number; alert?: boolean } => {
  const tabs = withCounts(page, t);
  const count = tabs.reduce((sum, s) => sum + (s.count || 0), 0);
  return count ? { count, alert: tabs.some((s) => s.alert) } : {};
};

export interface MgrAttentionItem {
  key: string;
  tone: 'red' | 'amber';
  text: string;
  go: { tab: string; filter?: string };
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The header's "needs attention" chip: money and close risks (red), then work to hand out or pass on (amber). */
export const mgrAttention = (t: {
  cashBreach: boolean; missedPromises: number; msmeOverdue: number; overBudget: number; delayed: number;
  openEscalations: number; unassigned: number; overloaded: number;
}): MgrAttentionItem[] => {
  const items: MgrAttentionItem[] = [];
  if (t.cashBreach) items.push({ key: 'cash', tone: 'red', text: 'Cash falls below the buffer in the next 30 days', go: { tab: 'cash' } });
  if (t.missedPromises) items.push({ key: 'promises', tone: 'red', text: `${plural(t.missedPromises, 'payer', 'payers')} missed a payment promise`, go: { tab: 'receivables', filter: 'risk' } });
  if (t.msmeOverdue) items.push({ key: 'msme', tone: 'red', text: `${plural(t.msmeOverdue, 'MSME vendor bill', 'MSME vendor bills')} overdue`, go: { tab: 'payables', filter: 'overdue' } });
  if (t.overBudget) items.push({ key: 'budget', tone: 'red', text: `${plural(t.overBudget, 'department', 'departments')} over budget`, go: { tab: 'budgets', filter: 'Over Budget' } });
  if (t.delayed) items.push({ key: 'monthend', tone: 'red', text: `${plural(t.delayed, 'month-end task', 'month-end tasks')} delayed`, go: { tab: 'monthend', filter: 'Delayed' } });
  if (t.openEscalations) items.push({ key: 'esc', tone: 'amber', text: `${plural(t.openEscalations, 'escalation', 'escalations')} open`, go: { tab: 'escalations', filter: 'open' } });
  if (t.unassigned) items.push({ key: 'owner', tone: 'amber', text: `${plural(t.unassigned, 'exception', 'exceptions')} without an owner`, go: { tab: 'exceptions', filter: 'unassigned' } });
  if (t.overloaded) items.push({ key: 'capacity', tone: 'amber', text: `${plural(t.overloaded, 'supervisor', 'supervisors')} over capacity`, go: { tab: 'team' } });
  return items;
};

const waiting = (status: string) => status === 'pending' || status === 'escalated';
/** The case the Escalated approvals button opens: the top of the queue (waiting first, largest amount first). */
export const mgrNextDecision = (queue: { id: string; status: string; amount: string | number }[]): string | null => {
  const top = queue.filter((r) => waiting(r.status)).sort((a, b) => Number(b.amount) - Number(a.amount))[0];
  return top ? top.id : null;
};
