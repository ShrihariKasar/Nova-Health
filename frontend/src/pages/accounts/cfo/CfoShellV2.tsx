// Accounts · CFO · new look (docs/HEALTHRAY_GAP.md section 23, phase A7): the HMS shell with a rail of seven pages
// (Overview, Financial health, Performance & planning, Investments & approvals, Board & growth, Risk & audit, Masters) in
// place of the 21-item sidebar, sub-tabs for a page's sections, one header row (Strategic approvals), the "needs
// attention" chip and the old Synced / refresh chip. The four KPI cards stay on the Overview page only. Rules in ./cfoRules.ts.
import React from 'react';
import { BookOpenCheck, LayoutDashboard, Presentation, ShieldAlert, Stamp, TrendingUp, Wallet } from 'lucide-react';
import { HmsBadge, HmsPageHeader, HmsShell, HmsSubTabs } from '../../../components/hms';
import type { HmsNavGroup } from '../../../components/hms';
import { BillingAttention } from '../../billing/BillingAttention';
import { CFO_PAGES, CFO_PAGE_DESCRIPTION, CFO_PAGE_TITLE, cfoFirstTab, cfoPageCount, cfoPageOf, cfoSubTabs } from './cfoRules';
import type { CfoAttentionItem, CfoPage, CfoTodo } from './cfoRules';

const PAGE_ICON: Record<CfoPage, typeof LayoutDashboard> = {
  overview: LayoutDashboard, health: Wallet, performance: TrendingUp, investments: Stamp, executive: Presentation, risk: ShieldAlert, masters: BookOpenCheck,
};

export const CfoShellV2: React.FC<{
  activeTab: string;
  todo: CfoTodo;
  attention: CfoAttentionItem[];
  goTo: (tab: string, filter?: string) => void;
  onApprovals: () => void;
  /** the old "Synced 03:30 PM" chip (click or Alt+R refreshes), kept next to the attention chip */
  syncChip: React.ReactNode;
  department: React.ComponentProps<typeof HmsShell>['department'];
  altShortcuts: Record<string, () => void>;
  /** the four KPI cards (Overview page only) */
  kpis: React.ReactNode;
  children: React.ReactNode;
}> = ({ activeTab, todo, attention, goTo, onApprovals, syncChip, department, altShortcuts, kpis, children }) => {
  const page = cfoPageOf(activeTab);
  const navGroups: HmsNavGroup[] = [{
    label: 'Accounts',
    items: CFO_PAGES.map((p) => ({ key: p, label: CFO_PAGE_TITLE[p], icon: PAGE_ICON[p], ...cfoPageCount(p, todo) })),
  }];
  const subTabs = cfoSubTabs(page, todo);
  const chips = attention.map((a) => ({ key: a.key, tone: a.tone, text: a.text, action: { label: 'Open', onClick: () => goTo(a.go.tab, a.go.filter) } }));

  return (
    <HmsShell
      navLabel="CFO navigation"
      navGroups={navGroups}
      activeKey={page}
      onNavigate={(key) => goTo(cfoFirstTab(key as CfoPage))}
      department={department}
      roleLabel="CFO"
      crumb={`Accounts & Finance · ${CFO_PAGE_TITLE[page]}`}
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone="green" dot>Live</HmsBadge></span>}
      statusChips={<><BillingAttention items={chips} />{syncChip}</>}
      altShortcuts={altShortcuts}
      shortcutHelp={[
        ['Alt+A', 'Strategic approvals (opens the top approval waiting)'],
        ['Alt+B  ·  Alt+C', 'Board reporting · Cash flow'],
        ['Alt+R', 'Refresh data'],
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
        <HmsPageHeader
          title={CFO_PAGE_TITLE[page]}
          description={CFO_PAGE_DESCRIPTION[page]}
          actions={[
            { label: 'Strategic approvals', icon: Stamp, onClick: onApprovals, primary: true, shortcutKey: 'A' },
          ]}
        />
        {subTabs.length > 0 && <HmsSubTabs label={`${CFO_PAGE_TITLE[page]} sections`} items={subTabs} value={activeTab} onChange={(t) => goTo(t)} />}
        {page === 'overview' && kpis}
        {children}
      </div>
    </HmsShell>
  );
};
