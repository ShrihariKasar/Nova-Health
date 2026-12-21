// HR · new look (docs/HEALTHRAY_GAP.md section 24, phase H2): the HMS shell with a rail of up to six pages (Overview,
// Workforce, Time & leave, Compliance & growth, Payroll, HR authority) in place of the 12-item sidebar, sub-tabs for a
// page's sections, one header row with the role's own main button, the "needs attention" chip and the Synced / refresh
// chip. Pages and sub-tabs follow the sections the server opens for this person. The four KPI cards stay on the
// Overview page only. Rules in ./hrRules.ts.
import React from 'react';
import { Briefcase, CalendarClock, ClipboardCheck, Clock, LayoutDashboard, ShieldCheck, UserPlus, Users, Wallet } from 'lucide-react';
import { HmsPageHeader, HmsShell, HmsSubTabs } from '../../components/hms';
import type { HmsNavGroup } from '../../components/hms';
import { BillingAttention } from '../billing/BillingAttention';
import { HR_PAGE_DESCRIPTION, HR_PAGE_TITLE, hrFirstTab, hrPageCount, hrPageOf, hrPages, hrSubTabs } from './hrRules';
import type { HrAttentionItem, HrMainAction, HrPage, HrTodo } from './hrRules';

const PAGE_ICON: Record<HrPage, typeof Users> = {
  overview: LayoutDashboard, workforce: Users, time: CalendarClock, compliance: ClipboardCheck, payroll: Wallet, authority: ShieldCheck,
};
/** Icon and Alt-key per main button. */
const MAIN: Record<string, { icon: typeof Users; key: string }> = {
  addWorker: { icon: UserPlus, key: 'N' },
  runPayroll: { icon: Wallet, key: 'P' },
  approvePayroll: { icon: Wallet, key: 'P' },
  headcount: { icon: Briefcase, key: 'H' },
  attendance: { icon: Clock, key: 'T' },
};

export const HrShellV2: React.FC<{
  activeTab: string;
  mySections: string[];
  todo: HrTodo;
  attention: HrAttentionItem[];
  goTo: (tab: string, filter?: string) => void;
  /** the role's one main button (null: none) */
  mainAction: HrMainAction | null;
  onMainAction: () => void;
  /** the "Synced 03:30 PM" chip (click or Alt+R refreshes), next to the attention chip */
  syncChip: React.ReactNode;
  department: React.ComponentProps<typeof HmsShell>['department'];
  roleLabel: string;
  altShortcuts: Record<string, () => void>;
  /** the four KPI cards (Overview page only) */
  kpis: React.ReactNode;
  children: React.ReactNode;
}> = ({ activeTab, mySections, todo, attention, goTo, mainAction, onMainAction, syncChip, department, roleLabel, altShortcuts, kpis, children }) => {
  const page = hrPageOf(activeTab);
  const navGroups: HmsNavGroup[] = [{
    label: 'Human Resources',
    items: hrPages(mySections).map((p) => ({ key: p, label: HR_PAGE_TITLE[p], icon: PAGE_ICON[p], ...hrPageCount(p, mySections, todo) })),
  }];
  const subTabs = hrSubTabs(page, mySections, todo);
  const chips = attention.map((a) => ({ key: a.key, tone: a.tone, text: a.text, action: { label: 'Open', onClick: () => goTo(a.go.tab, a.go.filter) } }));
  const main = mainAction ? MAIN[mainAction.key] : null;
  const shortcuts = main ? { ...altShortcuts, [`Key${main.key}`]: onMainAction } : altShortcuts;

  return (
    <HmsShell
      navLabel="HR navigation"
      navGroups={navGroups}
      activeKey={page}
      onNavigate={(key) => goTo(hrFirstTab(key as HrPage, mySections))}
      department={department}
      roleLabel={roleLabel}
      crumb={`Human Resources · ${HR_PAGE_TITLE[page]}`}
      statusChips={<><BillingAttention items={chips} />{syncChip}</>}
      altShortcuts={shortcuts}
      shortcutHelp={[
        ...(mainAction && main ? [[`Alt+${main.key}`, mainAction.label] as [string, string]] : []),
        ['Alt+R', 'Refresh data'],
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
        <HmsPageHeader
          title={HR_PAGE_TITLE[page]}
          description={HR_PAGE_DESCRIPTION[page]}
          actions={mainAction && main ? [{ label: mainAction.label, icon: main.icon, onClick: onMainAction, primary: true, shortcutKey: main.key }] : []}
        />
        {subTabs.length > 0 && <HmsSubTabs label={`${HR_PAGE_TITLE[page]} sections`} items={subTabs} value={activeTab} onChange={(t) => goTo(t)} />}
        {page === 'overview' && kpis}
        {children}
      </div>
    </HmsShell>
  );
};
