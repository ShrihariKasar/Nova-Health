// Accounts · executive · new look (docs/HEALTHRAY_GAP.md section 23, phase A2): the HMS shell with a rail of six pages
// (Today, Ledger, Receivables, Compliance, Requests & activity, Masters) in place of the 14-item sidebar, sub-tabs for a
// page's sections, one header row (New voucher), the "needs attention" chip and the old Synced / refresh chip. The four KPI cards stay on
// Today only. The pages inside are the same as in the old look. Rules in ./execRules.ts.
import React from 'react';
import { BookOpenCheck, FileCheck, HandCoins, History, LayoutDashboard, NotebookTabs, Plus } from 'lucide-react';
import { HmsBadge, HmsPageHeader, HmsShell, HmsSubTabs } from '../../../components/hms';
import type { HmsNavGroup } from '../../../components/hms';
import { BillingAttention } from '../../billing/BillingAttention';
import { EXEC_PAGES, EXEC_PAGE_DESCRIPTION, EXEC_PAGE_TITLE, execFirstTab, execPageCount, execPageOf, execSubTabs } from './execRules';
import type { ExecAttentionItem, ExecPage, ExecTodo } from './execRules';

const PAGE_ICON: Record<ExecPage, typeof NotebookTabs> = {
  today: LayoutDashboard, ledger: NotebookTabs, receivables: HandCoins, compliance: FileCheck, trace: History, masters: BookOpenCheck,
};

export const ExecShellV2: React.FC<{
  activeTab: string;
  todo: ExecTodo;
  attention: ExecAttentionItem[];
  goTo: (tab: string, filter?: string) => void;
  onNewVoucher: () => void;
  /** the old "Synced 03:30 PM" chip (click or Alt+R refreshes), kept next to the attention chip */
  syncChip: React.ReactNode;
  department: React.ComponentProps<typeof HmsShell>['department'];
  altShortcuts: Record<string, () => void>;
  /** the four KPI cards (Today only) */
  kpis: React.ReactNode;
  children: React.ReactNode;
}> = ({ activeTab, todo, attention, goTo, onNewVoucher, syncChip, department, altShortcuts, kpis, children }) => {
  const page = execPageOf(activeTab);
  const navGroups: HmsNavGroup[] = [{
    label: 'Accounts',
    items: EXEC_PAGES.map((p) => ({ key: p, label: EXEC_PAGE_TITLE[p], icon: PAGE_ICON[p], ...execPageCount(p, todo) })),
  }];
  const subTabs = execSubTabs(page, todo);
  const chips = attention.map((a) => ({ key: a.key, tone: a.tone, text: a.text, action: { label: 'Open', onClick: () => goTo(a.go.tab, a.go.filter) } }));

  return (
    <HmsShell
      navLabel="Accounts executive navigation"
      navGroups={navGroups}
      activeKey={page}
      onNavigate={(key) => goTo(execFirstTab(key as ExecPage))}
      department={department}
      roleLabel="Accounts Executive"
      crumb={`Accounts & Finance · ${EXEC_PAGE_TITLE[page]}`}
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone="green" dot>Live</HmsBadge></span>}
      statusChips={<><BillingAttention items={chips} />{syncChip}</>}
      altShortcuts={altShortcuts}
      shortcutHelp={[
        ['Alt+N', 'New voucher (on Journal entries, Vendor bills, Expense requests: that form)'],
        ['Alt+J  ·  Alt+B  ·  Alt+X', 'New journal · Record vendor bill · Raise expense'],
        ['Alt+R', 'Refresh data'],
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
        <HmsPageHeader
          title={EXEC_PAGE_TITLE[page]}
          description={EXEC_PAGE_DESCRIPTION[page]}
          actions={[
            { label: 'New voucher', icon: Plus, onClick: onNewVoucher, primary: true, shortcutKey: 'N' },
          ]}
        />
        {subTabs.length > 0 && <HmsSubTabs label={`${EXEC_PAGE_TITLE[page]} sections`} items={subTabs} value={activeTab} onChange={(t) => goTo(t)} />}
        {page === 'today' && kpis}
        {children}
      </div>
    </HmsShell>
  );
};
