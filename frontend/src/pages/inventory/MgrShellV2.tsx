// Inventory · manager · new look (docs/HEALTHRAY_GAP.md section 22, phase I2): the HMS shell with a short rail of six pages
// (Today, Stock, Requests, Purchasing, Masters, Reports & settings) in place of the 16-item sidebar, sub-tabs for a page's
// sections, one header row (Refresh, New request) and one "needs attention" chip. The four KPI cards stay on Today only.
// The pages inside are the same as in the old look. Rules in ./mgrRules.ts.
// Alt+1 … Alt+6 and "?" belong to the shell; Alt+N, Alt+R, Alt+G and Alt+T stay with the workspace.
import React from 'react';
import { BarChart3, Boxes, ClipboardList, LayoutDashboard, Package, Plus, RefreshCw, ShoppingCart } from 'lucide-react';
import { HmsBadge, HmsPageHeader, HmsShell, HmsSubTabs } from '../../components/hms';
import type { HmsNavGroup } from '../../components/hms';
import { BillingAttention } from '../billing/BillingAttention';
import { MGR_PAGES, MGR_PAGE_DESCRIPTION, MGR_PAGE_TITLE, mgrAttention, mgrFirstTab, mgrPageCount, mgrPageOf, mgrSubTabs } from './mgrRules';
import type { MgrPage, MgrTodo } from './mgrRules';

const PAGE_ICON: Record<MgrPage, typeof Boxes> = {
  today: LayoutDashboard, stock: Boxes, requests: ClipboardList, purchasing: ShoppingCart, masters: Package, control: BarChart3,
};

export const MgrShellV2: React.FC<{
  activeTab: string;
  todo: MgrTodo;
  goTo: (tab: string, filter?: string) => void;
  onNewRequest: () => void;
  onRefresh: () => void;
  failed: boolean;
  department: React.ComponentProps<typeof HmsShell>['department'];
  roleName: string;
  altShortcuts: Record<string, () => void>;
  /** the four KPI cards (Today only) */
  kpis: React.ReactNode;
  children: React.ReactNode;
}> = ({ activeTab, todo, goTo, onNewRequest, onRefresh, failed, department, roleName, altShortcuts, kpis, children }) => {
  const page = mgrPageOf(activeTab);
  const navGroups: HmsNavGroup[] = [{
    label: 'Inventory',
    items: MGR_PAGES.map((p) => ({ key: p, label: MGR_PAGE_TITLE[p], icon: PAGE_ICON[p], ...mgrPageCount(p, todo) })),
  }];
  const attention = mgrAttention(todo).map((a) => ({ key: a.key, tone: a.tone, text: a.text, action: { label: a.action, onClick: () => goTo(a.go.tab, a.go.filter) } }));
  const subTabs = mgrSubTabs(page, todo);

  return (
    <HmsShell
      navLabel="Inventory navigation"
      navGroups={navGroups}
      activeKey={page}
      onNavigate={(key) => goTo(mgrFirstTab(key as MgrPage))}
      department={department}
      roleLabel={roleName}
      crumb={`Inventory · ${MGR_PAGE_TITLE[page]}`}
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone={failed ? 'amber' : 'green'} dot>{failed ? 'Partly loaded' : 'Live'}</HmsBadge></span>}
      statusChips={<BillingAttention items={attention} />}
      altShortcuts={altShortcuts}
      shortcutHelp={[
        ['Alt+N', 'New request'],
        ['Alt+R', 'Refresh from the ledger'],
        ['Alt+G  ·  Alt+T', 'Goods receipts to inspect · Transfers in transit'],
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
        <HmsPageHeader
          title={MGR_PAGE_TITLE[page]}
          description={MGR_PAGE_DESCRIPTION[page]}
          actions={[
            { label: 'Refresh', icon: RefreshCw, onClick: onRefresh, shortcutKey: 'R' },
            { label: 'New request', icon: Plus, onClick: onNewRequest, primary: true, shortcutKey: 'N' },
          ]}
        />
        {subTabs.length > 0 && <HmsSubTabs label={`${MGR_PAGE_TITLE[page]} sections`} items={subTabs} value={activeTab} onChange={(t) => goTo(t)} />}
        {page === 'today' && kpis}
        {children}
      </div>
    </HmsShell>
  );
};
