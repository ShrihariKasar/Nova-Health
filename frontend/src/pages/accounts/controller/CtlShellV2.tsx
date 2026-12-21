// Accounts · finance controller · new look (docs/HEALTHRAY_GAP.md section 23, phase A6): the HMS shell with a rail of six
// pages (Overview, Period close, Treasury & reporting, Compliance & audit, Governance, Masters & staff) in place of the
// 24-item sidebar, sub-tabs for a page's sections, one header row (Month-end close), the "needs attention" chip and the
// old Synced / refresh chip. The four KPI cards (the close figures) stay on the Overview page only. Rules in ./ctlRules.ts.
import React from 'react';
import { BookOpenCheck, CalendarCheck, FileCheck, Landmark, LayoutDashboard, ShieldX } from 'lucide-react';
import { HmsBadge, HmsPageHeader, HmsShell, HmsSubTabs } from '../../../components/hms';
import type { HmsNavGroup } from '../../../components/hms';
import { BillingAttention } from '../../billing/BillingAttention';
import { CTL_PAGES, CTL_PAGE_DESCRIPTION, CTL_PAGE_TITLE, ctlFirstTab, ctlPageCount, ctlPageOf, ctlSubTabs } from './ctlRules';
import type { CtlAttentionItem, CtlPage, CtlTodo } from './ctlRules';

const PAGE_ICON: Record<CtlPage, typeof LayoutDashboard> = {
  overview: LayoutDashboard, close: CalendarCheck, treasury: Landmark, compliance: FileCheck, governance: ShieldX, admin: BookOpenCheck,
};

export const CtlShellV2: React.FC<{
  activeTab: string;
  todo: CtlTodo;
  attention: CtlAttentionItem[];
  goTo: (tab: string, filter?: string) => void;
  onMonthEnd: () => void;
  /** the old "Synced 03:30 PM" chip (click or Alt+R refreshes), kept next to the attention chip */
  syncChip: React.ReactNode;
  department: React.ComponentProps<typeof HmsShell>['department'];
  altShortcuts: Record<string, () => void>;
  /** the four KPI cards (Overview page only) */
  kpis: React.ReactNode;
  children: React.ReactNode;
}> = ({ activeTab, todo, attention, goTo, onMonthEnd, syncChip, department, altShortcuts, kpis, children }) => {
  const page = ctlPageOf(activeTab);
  const navGroups: HmsNavGroup[] = [{
    label: 'Accounts',
    items: CTL_PAGES.map((p) => ({ key: p, label: CTL_PAGE_TITLE[p], icon: PAGE_ICON[p], ...ctlPageCount(p, todo) })),
  }];
  const subTabs = ctlSubTabs(page, todo);
  const chips = attention.map((a) => ({ key: a.key, tone: a.tone, text: a.text, action: { label: 'Open', onClick: () => goTo(a.go.tab, a.go.filter) } }));

  return (
    <HmsShell
      navLabel="Finance controller navigation"
      navGroups={navGroups}
      activeKey={page}
      onNavigate={(key) => goTo(ctlFirstTab(key as CtlPage))}
      department={department}
      roleLabel="Finance Controller"
      crumb={`Accounts & Finance · ${CTL_PAGE_TITLE[page]}`}
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone="green" dot>Live</HmsBadge></span>}
      statusChips={<><BillingAttention items={chips} />{syncChip}</>}
      altShortcuts={altShortcuts}
      shortcutHelp={[
        ['Alt+M', 'Month-end close'],
        ['Alt+L', 'Payment release'],
        ['Alt+R', 'Refresh data'],
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
        <HmsPageHeader
          title={CTL_PAGE_TITLE[page]}
          description={CTL_PAGE_DESCRIPTION[page]}
          actions={[
            { label: 'Month-end close', icon: CalendarCheck, onClick: onMonthEnd, primary: true, shortcutKey: 'M' },
          ]}
        />
        {subTabs.length > 0 && <HmsSubTabs label={`${CTL_PAGE_TITLE[page]} sections`} items={subTabs} value={activeTab} onChange={(t) => goTo(t)} />}
        {page === 'overview' && kpis}
        {children}
      </div>
    </HmsShell>
  );
};
