// Accounts · manager · new look (docs/HEALTHRAY_GAP.md section 23, phase A5): the HMS shell with a rail of six pages
// (Approvals, Money in & out, Budget & compliance, Reviews & close, Team & tracking, Masters) in place of the 22-item
// sidebar, sub-tabs for a page's sections, one header row (Escalated approvals), the "needs attention" chip and the old
// Synced / refresh chip. The four KPI cards stay on the Approvals page only. Rules in ./mgrRules.ts.
import React from 'react';
import { BookOpenCheck, CalendarCheck, HandCoins, PiggyBank, ShieldAlert, Users } from 'lucide-react';
import { HmsBadge, HmsPageHeader, HmsShell, HmsSubTabs } from '../../../components/hms';
import type { HmsNavGroup } from '../../../components/hms';
import { BillingAttention } from '../../billing/BillingAttention';
import { MGR_PAGES, MGR_PAGE_DESCRIPTION, MGR_PAGE_TITLE, mgrFirstTab, mgrPageCount, mgrPageOf, mgrSubTabs } from './mgrRules';
import type { MgrAttentionItem, MgrPage, MgrTodo } from './mgrRules';

const PAGE_ICON: Record<MgrPage, typeof ShieldAlert> = {
  approvals: ShieldAlert, money: HandCoins, budget: PiggyBank, reviews: CalendarCheck, people: Users, masters: BookOpenCheck,
};

export const MgrShellV2: React.FC<{
  activeTab: string;
  todo: MgrTodo;
  attention: MgrAttentionItem[];
  goTo: (tab: string, filter?: string) => void;
  onEscalated: () => void;
  /** the old "Synced 03:30 PM" chip (click or Alt+R refreshes), kept next to the attention chip */
  syncChip: React.ReactNode;
  department: React.ComponentProps<typeof HmsShell>['department'];
  altShortcuts: Record<string, () => void>;
  /** the four KPI cards (Approvals page only) */
  kpis: React.ReactNode;
  children: React.ReactNode;
}> = ({ activeTab, todo, attention, goTo, onEscalated, syncChip, department, altShortcuts, kpis, children }) => {
  const page = mgrPageOf(activeTab);
  const navGroups: HmsNavGroup[] = [{
    label: 'Accounts',
    items: MGR_PAGES.map((p) => ({ key: p, label: MGR_PAGE_TITLE[p], icon: PAGE_ICON[p], ...mgrPageCount(p, todo) })),
  }];
  const subTabs = mgrSubTabs(page, todo);
  const chips = attention.map((a) => ({ key: a.key, tone: a.tone, text: a.text, action: { label: 'Open', onClick: () => goTo(a.go.tab, a.go.filter) } }));

  return (
    <HmsShell
      navLabel="Accounts manager navigation"
      navGroups={navGroups}
      activeKey={page}
      onNavigate={(key) => goTo(mgrFirstTab(key as MgrPage))}
      department={department}
      roleLabel="Accounts Manager"
      crumb={`Accounts & Finance · ${MGR_PAGE_TITLE[page]}`}
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone="green" dot>Live</HmsBadge></span>}
      statusChips={<><BillingAttention items={chips} />{syncChip}</>}
      altShortcuts={altShortcuts}
      shortcutHelp={[
        ['Alt+E', 'Escalated approvals (opens the top case waiting)'],
        ['Alt+W  ·  Alt+C', 'Weekly financial review · Cash flow monitor'],
        ['Alt+R', 'Refresh data'],
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
        <HmsPageHeader
          title={MGR_PAGE_TITLE[page]}
          description={MGR_PAGE_DESCRIPTION[page]}
          actions={[
            { label: 'Escalated approvals', icon: ShieldAlert, onClick: onEscalated, primary: true, shortcutKey: 'E' },
          ]}
        />
        {subTabs.length > 0 && <HmsSubTabs label={`${MGR_PAGE_TITLE[page]} sections`} items={subTabs} value={activeTab} onChange={(t) => goTo(t)} />}
        {page === 'approvals' && kpis}
        {children}
      </div>
    </HmsShell>
  );
};
