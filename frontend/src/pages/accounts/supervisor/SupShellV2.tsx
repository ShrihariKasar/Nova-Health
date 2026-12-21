// Accounts · supervisor · new look (docs/HEALTHRAY_GAP.md section 23, phase A4): the HMS shell with a rail of six pages
// (Review queue, Approvals, Collections & compliance, Daily close, Team & escalations, Masters) in place of the 15-item
// sidebar, sub-tabs for a page's sections, one header row (Review queue), the "needs attention" chip and the old
// Synced / refresh chip. The four KPI cards stay on the Review queue page only. Rules in ./supRules.ts.
import React from 'react';
import { BookOpenCheck, CalendarCheck, ClipboardCheck, HandCoins, LayoutDashboard, Users } from 'lucide-react';
import { HmsBadge, HmsPageHeader, HmsShell, HmsSubTabs } from '../../../components/hms';
import type { HmsNavGroup } from '../../../components/hms';
import { BillingAttention } from '../../billing/BillingAttention';
import { SUP_PAGES, SUP_PAGE_DESCRIPTION, SUP_PAGE_TITLE, supFirstTab, supPageCount, supPageOf, supSubTabs } from './supRules';
import type { SupAttentionItem, SupPage, SupTodo } from './supRules';

const PAGE_ICON: Record<SupPage, typeof LayoutDashboard> = {
  queue: LayoutDashboard, approvals: ClipboardCheck, oversight: HandCoins, close: CalendarCheck, tracking: Users, masters: BookOpenCheck,
};

export const SupShellV2: React.FC<{
  activeTab: string;
  todo: SupTodo;
  attention: SupAttentionItem[];
  goTo: (tab: string, filter?: string) => void;
  onReviewQueue: () => void;
  /** the old "Synced 03:30 PM" chip (click or Alt+R refreshes), kept next to the attention chip */
  syncChip: React.ReactNode;
  department: React.ComponentProps<typeof HmsShell>['department'];
  altShortcuts: Record<string, () => void>;
  /** the four KPI cards (Review queue page only) */
  kpis: React.ReactNode;
  children: React.ReactNode;
}> = ({ activeTab, todo, attention, goTo, onReviewQueue, syncChip, department, altShortcuts, kpis, children }) => {
  const page = supPageOf(activeTab);
  const navGroups: HmsNavGroup[] = [{
    label: 'Accounts',
    items: SUP_PAGES.map((p) => ({ key: p, label: SUP_PAGE_TITLE[p], icon: PAGE_ICON[p], ...supPageCount(p, todo) })),
  }];
  const subTabs = supSubTabs(page, todo);
  const chips = attention.map((a) => ({ key: a.key, tone: a.tone, text: a.text, action: { label: 'Open', onClick: () => goTo(a.go.tab, a.go.filter) } }));

  return (
    <HmsShell
      navLabel="Accounts supervisor navigation"
      navGroups={navGroups}
      activeKey={page}
      onNavigate={(key) => goTo(supFirstTab(key as SupPage))}
      department={department}
      roleLabel="Accounts Supervisor"
      crumb={`Accounts & Finance · ${SUP_PAGE_TITLE[page]}`}
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone="green" dot>Live</HmsBadge></span>}
      statusChips={<><BillingAttention items={chips} />{syncChip}</>}
      altShortcuts={altShortcuts}
      shortcutHelp={[
        ['Alt+Q', 'Review queue (opens the oldest submission waiting)'],
        ['Alt+C  ·  Alt+S', 'Daily close · Escalations to forward'],
        ['Alt+R', 'Refresh data'],
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
        <HmsPageHeader
          title={SUP_PAGE_TITLE[page]}
          description={SUP_PAGE_DESCRIPTION[page]}
          actions={[
            { label: 'Review queue', icon: ClipboardCheck, onClick: onReviewQueue, primary: true, shortcutKey: 'Q' },
          ]}
        />
        {subTabs.length > 0 && <HmsSubTabs label={`${SUP_PAGE_TITLE[page]} sections`} items={subTabs} value={activeTab} onChange={(t) => goTo(t)} />}
        {page === 'queue' && kpis}
        {children}
      </div>
    </HmsShell>
  );
};
