// Accounts · executive · new look (docs/HEALTHRAY_GAP.md section 23, phase A2): six rail pages in place of the 14-item
// sidebar (Today, Ledger, Receivables, Compliance, Requests & activity, Masters), which old menu pages sit under each as
// sub-tabs with the old counts, the "needs attention" items, and each home-queue row's pill and next step.
// Pure rules, no React.
import type { HmsState } from '../../../components/hms/HmsParts';
import { voucherPill } from '../accRules';
import type { VoucherKind } from '../accRules';
import type { WorkItem } from './executiveQueue';

export type ExecPage = 'today' | 'ledger' | 'receivables' | 'compliance' | 'trace' | 'masters';
/** Rail order: Alt+1 … Alt+6. */
export const EXEC_PAGES: ExecPage[] = ['today', 'ledger', 'receivables', 'compliance', 'trace', 'masters'];

export const EXEC_PAGE_TITLE: Record<ExecPage, string> = {
  today: 'Today',
  ledger: 'Ledger',
  receivables: 'Receivables',
  compliance: 'Compliance',
  trace: 'Requests & activity',
  masters: 'Masters',
};

export const EXEC_PAGE_DESCRIPTION: Record<ExecPage, string> = {
  today: 'Everything waiting on you across the ledger, most urgent first. Everything you submit goes to the Accounts Supervisor.',
  ledger: 'Department events, journal entries, vendor bills, bank reconciliation and expense requests.',
  receivables: 'Money owed to the hospital and the follow-ups to collect it.',
  compliance: 'GST batches and the documents that support each entry.',
  trace: 'What you submitted and where it is, and everything you did.',
  masters: 'The chart of accounts, who may approve what (DoFA) and the audit hash chain. Read-only here.',
};

/** The old menu pages (tab values) under each rail page; the first opens with the page. Labels as in the old menu. */
const SECTIONS: Record<ExecPage, { key: string; label: string }[]> = {
  today: [{ key: 'overview', label: "Today's work" }],
  ledger: [
    { key: 'events', label: 'Event inbox' }, { key: 'journals', label: 'Journal entries' }, { key: 'bills', label: 'Vendor bills' },
    { key: 'bank', label: 'Bank reconciliation' }, { key: 'expenses', label: 'Expense requests' },
  ],
  receivables: [{ key: 'receivables', label: 'Receivables' }, { key: 'collections', label: 'Collection pipeline' }],
  compliance: [{ key: 'gst', label: 'GST preparation' }, { key: 'docs', label: 'Supporting documents' }],
  trace: [{ key: 'requests', label: 'My requests' }, { key: 'activity', label: 'Activity log' }],
  masters: [{ key: 'masters', label: 'Masters' }],
};
const MASTER_KEYS = ['coa', 'dofa', 'audit'];

/** The rail page an old page belongs to; the three masters belong to Masters; anything unknown opens Today. */
export const execPageOf = (tab: string): ExecPage =>
  (MASTER_KEYS.includes(tab) ? 'masters' : EXEC_PAGES.find((p) => SECTIONS[p].some((s) => s.key === tab))) || 'today';
export const execFirstTab = (page: ExecPage): string => SECTIONS[page][0].key;

/** The old menu's counts (0 / missing while loading: nothing shows). */
export interface ExecTodo {
  events?: number;
  journals?: number;
  bills?: number;
  /** a vendor bill looks like a duplicate: the old menu showed Vendor bills in red */
  billsAlert?: boolean;
  bank?: number;
  expenses?: number;
  receivables?: number;
  collections?: number;
  gst?: number;
  docs?: number;
  returned?: number;
  integrityBroken?: boolean;
}

const tabTodo = (t: ExecTodo): Record<string, { count?: number; alert?: boolean }> => ({
  events: { count: t.events },
  journals: { count: t.journals },
  bills: { count: t.bills, alert: !!t.billsAlert },
  bank: { count: t.bank },
  expenses: { count: t.expenses },
  receivables: { count: t.receivables, alert: !!t.receivables },
  collections: { count: t.collections },
  gst: { count: t.gst },
  docs: { count: t.docs },
  requests: { count: t.returned, alert: !!t.returned },
  activity: { alert: !!t.integrityBroken },
});

/** Sub-tabs for a rail page (only when it has more than one section), each with the old menu's count. */
export const execSubTabs = (page: ExecPage, t: ExecTodo): { key: string; label: string; count?: number; alert?: boolean }[] => {
  const list = SECTIONS[page];
  if (list.length < 2) return [];
  const todo = tabTodo(t);
  return list.map((s) => {
    const c = todo[s.key];
    return c?.count ? { ...s, count: c.count, alert: !!c.alert } : { ...s };
  });
};

/** Count on a rail page: its sub-tabs' counts added up, red when any of them is red. Nothing when nothing waits. */
export const execPageCount = (page: ExecPage, t: ExecTodo): { count?: number; alert?: boolean } => {
  const tabs = execSubTabs(page, t).filter((s) => s.count);
  const count = tabs.reduce((sum, s) => sum + (s.count || 0), 0);
  return count ? { count, alert: tabs.some((s) => s.alert) } : {};
};

export interface ExecAttentionItem {
  key: string;
  tone: 'red' | 'amber';
  text: string;
  go: { tab: string; filter?: string };
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The header's "needs attention" chip: what is wrong (red), then follow-ups due (amber). */
export const execAttention = (t: { duplicates: number; returned: number; overdue90: number; integrityBroken: boolean; casesDue: number }): ExecAttentionItem[] => {
  const items: ExecAttentionItem[] = [];
  if (t.duplicates) items.push({ key: 'dup', tone: 'red', text: `${plural(t.duplicates, 'vendor bill looks', 'vendor bills look')} like ${t.duplicates === 1 ? 'a duplicate' : 'duplicates'}`, go: { tab: 'bills', filter: 'duplicates' } });
  if (t.returned) items.push({ key: 'returned', tone: 'red', text: `${plural(t.returned, 'entry', 'entries')} returned to you`, go: { tab: 'requests', filter: 'returned' } });
  if (t.overdue90) items.push({ key: 'overdue', tone: 'red', text: `${plural(t.overdue90, 'receivable', 'receivables')} over 90 days`, go: { tab: 'receivables', filter: '90_plus' } });
  if (t.integrityBroken) items.push({ key: 'chain', tone: 'red', text: 'The audit hash chain does not verify', go: { tab: 'activity' } });
  if (t.casesDue) items.push({ key: 'cases', tone: 'amber', text: `${plural(t.casesDue, 'collection follow-up', 'collection follow-ups')} due`, go: { tab: 'collections' } });
  return items;
};

const VOUCHER: Partial<Record<string, VoucherKind>> = { journals: 'journal', bills: 'bill', expenses: 'expense' };

/** A Today's-work row: its pill and its next step (the old panel's text said the same in a sentence). */
export const execRow = (w: WorkItem): { pill: { label: string; state: HmsState }; action: string } => {
  const kind = VOUCHER[w.tab];
  if (w.tab === 'bills' && w.tone === 'red') return { pill: { label: 'Duplicate risk', state: 'danger' }, action: 'Check the original' };
  if (kind) return { pill: voucherPill(kind, w.status), action: w.status === 'returned' ? 'Correct and resubmit' : 'Submit for approval' };
  switch (w.tab) {
    case 'requests': return { pill: voucherPill('journal', 'returned'), action: 'Correct and resubmit' };
    case 'events': return { pill: { label: 'To validate', state: 'new' }, action: 'Validate or reject' };
    case 'bank': return { pill: { label: 'To match', state: 'waiting' }, action: 'Match' };
    case 'receivables': return { pill: { label: 'Over 90 days', state: 'danger' }, action: 'Log follow-up' };
    case 'gst': return { pill: { label: 'Draft batch', state: 'neutral' }, action: 'Review and submit' };
    default: return { pill: { label: w.section, state: 'neutral' }, action: 'Open' };
  }
};
