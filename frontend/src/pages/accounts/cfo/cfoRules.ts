// Accounts · CFO · new look (docs/HEALTHRAY_GAP.md section 23, phase A7): seven rail pages in place of the 21-item
// sidebar (Overview, Financial health, Performance & planning, Investments & approvals, Board & growth, Risk & audit,
// Masters), which old menu pages sit under each as sub-tabs with the old counts, the "needs attention" items, and which
// approval the Strategic approvals button opens. Home stays the CFO overview (figures above the decision table).
// Pure rules, no React.

export type CfoPage = 'overview' | 'health' | 'performance' | 'investments' | 'executive' | 'risk' | 'masters';
/** Rail order. */
export const CFO_PAGES: CfoPage[] = ['overview', 'health', 'performance', 'investments', 'executive', 'risk', 'masters'];

export const CFO_PAGE_TITLE: Record<CfoPage, string> = {
  overview: 'Overview',
  health: 'Financial health',
  performance: 'Performance & planning',
  investments: 'Investments & approvals',
  executive: 'Board & growth',
  risk: 'Risk & audit',
  masters: 'Masters',
};

export const CFO_PAGE_DESCRIPTION: Record<CfoPage, string> = {
  overview: 'Profit, cash, decisions and alerts above the key questions and the decisions due.',
  health: 'Profit & loss, the cash projection and the balance sheet.',
  performance: 'Department profitability, service lines, the budget proposal and the forecast.',
  investments: 'Strategic approvals and CapEx requests waiting on you, and who may approve what.',
  executive: 'The board pack, growth opportunities and the log of executive decisions.',
  risk: 'Strategic risks, financial alerts and auditor access.',
  masters: 'The chart of accounts, who may approve what (DoFA), the audit hash chain and the stock postings link.',
};

/** The old menu pages (tab values) under each rail page; the first opens with the page. Labels as in the old menu. */
const SECTIONS: Record<CfoPage, { key: string; label: string }[]> = {
  overview: [{ key: 'overview', label: 'CFO overview' }],
  health: [{ key: 'pl', label: 'Profit & loss' }, { key: 'cash', label: 'Cash flow' }, { key: 'bs', label: 'Balance sheet' }],
  performance: [
    { key: 'deptprof', label: 'Department profitability' }, { key: 'services', label: 'Service line analytics' },
    { key: 'budget', label: 'Budget strategy' }, { key: 'forecast', label: 'Financial forecasting' },
  ],
  investments: [{ key: 'approvals', label: 'Strategic approvals' }, { key: 'capex', label: 'CapEx planning' }, { key: 'limits', label: 'Approval limits' }],
  executive: [{ key: 'board', label: 'Board reporting' }, { key: 'growth', label: 'Growth opportunities' }, { key: 'decisions', label: 'Executive decisions' }],
  risk: [{ key: 'risks', label: 'Strategic risks' }, { key: 'alerts', label: 'Financial alerts' }, { key: 'auditors', label: 'Auditor access' }],
  masters: [{ key: 'masters', label: 'Masters' }, { key: 'stocklink', label: 'Stock postings link' }],
};
const MASTER_KEYS = ['coa', 'dofa', 'auditchain'];
// the server's links still use the old screen keys
const ALIAS: Record<string, string> = { dashboard: 'overview', departments: 'deptprof', dept: 'deptprof' };

/** The rail page an old page belongs to; the masters belong to Masters; anything unknown opens the overview. */
export const cfoPageOf = (tab: string): CfoPage => {
  const t = ALIAS[tab] || tab;
  return (MASTER_KEYS.includes(t) ? 'masters' : CFO_PAGES.find((p) => SECTIONS[p].some((s) => s.key === t))) || 'overview';
};
export const cfoFirstTab = (page: CfoPage): string => SECTIONS[page][0].key;

/** The old menu's count and red flag per page (tab value). */
export type CfoTodo = Partial<Record<string, { count?: number; alert?: boolean }>>;
type SubTab = { key: string; label: string; count?: number; alert?: boolean };

const withCounts = (page: CfoPage, t: CfoTodo): SubTab[] =>
  SECTIONS[page].map((s) => {
    const c = t[s.key];
    const out: SubTab = { ...s };
    if (c?.count) out.count = c.count;
    if (c?.alert) out.alert = true;
    return out;
  });

/** Sub-tabs for a rail page (only when it has more than one section), each with the old menu's count. */
export const cfoSubTabs = (page: CfoPage, t: CfoTodo): SubTab[] => (SECTIONS[page].length < 2 ? [] : withCounts(page, t));

/** Count on a rail page: its sections' counts added up, red when any section is red. Nothing when nothing waits. */
export const cfoPageCount = (page: CfoPage, t: CfoTodo): { count?: number; alert?: boolean } => {
  const tabs = withCounts(page, t);
  const count = tabs.reduce((sum, s) => sum + (s.count || 0), 0);
  return count ? { count, alert: tabs.some((s) => !!s.alert) } : {};
};

export interface CfoAttentionItem {
  key: string;
  tone: 'red' | 'amber';
  text: string;
  go: { tab: string; filter?: string };
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The header's "needs attention" chip: critical alerts and risks (red), then decisions and follow-ups that are not
 *  the Strategic approvals queue itself (amber). */
export const cfoAttention = (t: {
  criticalAlerts: number; criticalRisks: number; capexAwaiting: number; budgetAwaiting: boolean; boardDraft: boolean; risingRisks: number;
}): CfoAttentionItem[] => {
  const items: CfoAttentionItem[] = [];
  if (t.criticalAlerts) items.push({ key: 'alerts', tone: 'red', text: `${plural(t.criticalAlerts, 'critical financial alert', 'critical financial alerts')} open`, go: { tab: 'alerts', filter: 'critical' } });
  if (t.criticalRisks) items.push({ key: 'risks', tone: 'red', text: plural(t.criticalRisks, 'critical strategic risk', 'critical strategic risks'), go: { tab: 'risks', filter: 'Critical' } });
  if (t.capexAwaiting) items.push({ key: 'capex', tone: 'amber', text: `${plural(t.capexAwaiting, 'CapEx request', 'CapEx requests')} awaiting your decision`, go: { tab: 'capex', filter: 'awaiting' } });
  if (t.budgetAwaiting) items.push({ key: 'budget', tone: 'amber', text: 'Budget proposal awaiting your decision', go: { tab: 'budget' } });
  if (t.boardDraft) items.push({ key: 'board', tone: 'amber', text: 'Board pack not approved yet', go: { tab: 'board' } });
  if (t.risingRisks) items.push({ key: 'rising', tone: 'amber', text: `${plural(t.risingRisks, 'strategic risk', 'strategic risks')} rising`, go: { tab: 'risks', filter: 'rising' } });
  return items;
};

const RISK_RANK: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };
/** The approval the Strategic approvals button opens: of those waiting on the CFO, the highest risk, then the largest
 *  yearly impact. */
export const cfoNextApproval = (list: { id: string; status: string; risk_level: string; annual_impact: string | number }[]): string | null => {
  const top = list
    .filter((x) => /awaiting/i.test(x.status))
    .sort((a, b) => (RISK_RANK[(b.risk_level || '').toLowerCase()] || 0) - (RISK_RANK[(a.risk_level || '').toLowerCase()] || 0) || Number(b.annual_impact) - Number(a.annual_impact))[0];
  return top ? top.id : null;
};
