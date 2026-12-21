// Accounts · auditor · new look (docs/HEALTHRAY_GAP.md section 23, phase A8): four rail pages in place of the 9-item
// sidebar (Ledger, Evidence, Trail & integrity, Masters), which old menu pages sit under each as sub-tabs with the old
// counts, and the "needs attention" items. Home is the general ledger (read-only ledger tables); the engagement and
// integrity page moves next to the audit trail. Pure rules, no React.

export type AudPage = 'ledger' | 'evidence' | 'integrity' | 'masters';
/** Rail order. */
export const AUD_PAGES: AudPage[] = ['ledger', 'evidence', 'integrity', 'masters'];
/** The page the new look opens on (no ?tab). */
export const AUD_HOME_TAB = 'ledger';

export const AUD_PAGE_TITLE: Record<AudPage, string> = {
  ledger: 'Ledger',
  evidence: 'Evidence',
  integrity: 'Trail & integrity',
  masters: 'Masters',
};

export const AUD_PAGE_DESCRIPTION: Record<AudPage, string> = {
  ledger: 'Read-only general ledger for the engagement period, and the trace of a posted journal to its source, approvals and documents.',
  evidence: 'Evidence the Finance Controller shared with you (PBC) and the internal controls: coverage and violations.',
  integrity: 'Every recorded action with its hash check, your access window, the audit hash chain and write-once exports.',
  masters: 'The chart of accounts, who may approve what (DoFA) and the audit hash chain.',
};

/** The old menu pages (tab values) under each rail page; the first opens with the page. Labels as in the old menu. */
const SECTIONS: Record<AudPage, { key: string; label: string }[]> = {
  ledger: [{ key: 'ledger', label: 'General ledger' }, { key: 'trace', label: 'Journal trace' }],
  evidence: [{ key: 'pbc', label: 'Audit readiness' }, { key: 'controls', label: 'Internal controls' }],
  integrity: [{ key: 'logs', label: 'Audit trail' }, { key: 'overview', label: 'Engagement & integrity' }],
  masters: [{ key: 'masters', label: 'Masters' }],
};
const MASTER_KEYS = ['coa', 'dofa', 'auditchain'];

/** The rail page an old page belongs to; the masters belong to Masters; anything unknown opens the ledger. */
export const audPageOf = (tab: string): AudPage =>
  (MASTER_KEYS.includes(tab) ? 'masters' : AUD_PAGES.find((p) => SECTIONS[p].some((s) => s.key === tab))) || 'ledger';
export const audFirstTab = (page: AudPage): string => SECTIONS[page][0].key;

/** The old menu's count and red flag per page (tab value). */
export type AudTodo = Partial<Record<string, { count?: number; alert?: boolean }>>;
type SubTab = { key: string; label: string; count?: number; alert?: boolean };

const withCounts = (page: AudPage, t: AudTodo): SubTab[] =>
  SECTIONS[page].map((s) => {
    const c = t[s.key];
    const out: SubTab = { ...s };
    if (c?.count) out.count = c.count;
    if (c?.alert) out.alert = true;
    return out;
  });

/** Sub-tabs for a rail page (only when it has more than one section), each with the old menu's count. */
export const audSubTabs = (page: AudPage, t: AudTodo): SubTab[] => (SECTIONS[page].length < 2 ? [] : withCounts(page, t));

/** Count on a rail page: its sections' counts added up, red when any section is red. Nothing when nothing shows. */
export const audPageCount = (page: AudPage, t: AudTodo): { count?: number; alert?: boolean } => {
  const tabs = withCounts(page, t);
  const count = tabs.reduce((sum, s) => sum + (s.count || 0), 0);
  return count ? { count, alert: tabs.some((s) => !!s.alert) } : {};
};

export interface AudAttentionItem {
  key: string;
  tone: 'red' | 'amber';
  text: string;
  go: { tab: string; filter?: string };
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The header's "needs attention" chip: what makes the records untrustworthy or blocks the audit (red), then the access
 *  window ending and controls that have not run (amber). `accessDaysLeft` is null when there is no access window. */
export const audAttention = (t: {
  chainBroken: boolean; brokenLogs: number; accessInactive: boolean; criticalViolations: number; accessDaysLeft: number | null; uncovered: number;
}): AudAttentionItem[] => {
  const items: AudAttentionItem[] = [];
  if (t.chainBroken) items.push({ key: 'chain', tone: 'red', text: 'The audit hash chain is broken', go: { tab: 'overview' } });
  if (t.brokenLogs) items.push({ key: 'logs', tone: 'red', text: `${plural(t.brokenLogs, 'audit entry fails', 'audit entries fail')} the hash check`, go: { tab: 'logs', filter: 'broken' } });
  if (t.accessInactive) items.push({ key: 'access', tone: 'red', text: 'Your engagement access is not active', go: { tab: 'overview' } });
  if (t.criticalViolations) items.push({ key: 'controls', tone: 'red', text: `${plural(t.criticalViolations, 'critical control violation', 'critical control violations')} open`, go: { tab: 'controls', filter: 'open' } });
  if (!t.accessInactive && t.accessDaysLeft != null && t.accessDaysLeft >= 0 && t.accessDaysLeft <= 3)
    items.push({ key: 'ending', tone: 'amber', text: t.accessDaysLeft === 0 ? 'Access ends today' : `Access ends in ${plural(t.accessDaysLeft, 'day', 'days')}`, go: { tab: 'overview' } });
  if (t.uncovered) items.push({ key: 'coverage', tone: 'amber', text: `${plural(t.uncovered, 'control', 'controls')} not yet run`, go: { tab: 'controls', filter: 'coverage' } });
  return items;
};
