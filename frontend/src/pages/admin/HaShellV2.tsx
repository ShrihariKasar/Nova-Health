// Hospital Admin · new look (docs/HEALTHRAY_GAP.md section 25, phase HA2): the HMS shell with a rail of six pages (Home,
// Approvals, People & access, Hospital setup, Finance & reports, Governance) in place of the 16-item sidebar, sub-tabs
// for a page's sections, one header row with the main button (Approvals and what waits for you, Alt+A), the "needs
// attention" chip and the Synced / refresh chip (Alt+R). The four KPI cards stay on Home only. Rules in ./haRules.ts.
import React from 'react';
import { Building2, Inbox, IndianRupee, LayoutDashboard, ScrollText, Users } from 'lucide-react';
import { HmsPageHeader, HmsShell, HmsSubTabs } from '../../components/hms';
import type { HmsNavGroup } from '../../components/hms';
import { BillingAttention } from '../billing/BillingAttention';
import { HA_PAGES, HA_PAGE_DESCRIPTION, HA_PAGE_TITLE, haFirstTab, haPageCount, haPageOf, haSubTabs } from './haRules';
import type { HaAttentionItem, HaMainAction, HaPage, HaTodo } from './haRules';

const PAGE_ICON: Record<HaPage, typeof Users> = {
  home: LayoutDashboard, approvals: Inbox, people: Users, setup: Building2, finance: IndianRupee, governance: ScrollText,
};

export const HaShellV2: React.FC<{
  activeTab: string;
  todo: HaTodo;
  attention: HaAttentionItem[];
  goTo: (tab: string, filter?: string) => void;
  /** the one main button: Approvals with what waits for this person */
  mainAction: HaMainAction;
  /** the "Synced 03:30 PM" chip (click or Alt+R refreshes), next to the attention chip */
  syncChip: React.ReactNode;
  department: React.ComponentProps<typeof HmsShell>['department'];
  roleLabel: string;
  altShortcuts: Record<string, () => void>;
  shortcutHelp: [string, string][];
  /** the four KPI cards (Home only) */
  kpis: React.ReactNode;
  children: React.ReactNode;
}> = ({ activeTab, todo, attention, goTo, mainAction, syncChip, department, roleLabel, altShortcuts, shortcutHelp, kpis, children }) => {
  const page = haPageOf(activeTab);
  const navGroups: HmsNavGroup[] = [{
    label: 'Hospital Administration',
    items: HA_PAGES.map((p) => ({ key: p, label: HA_PAGE_TITLE[p], icon: PAGE_ICON[p], ...haPageCount(p, todo) })),
  }];
  const subTabs = haSubTabs(page, todo);
  const chips = attention.map((a) => ({ key: a.key, tone: a.tone, text: a.text, action: { label: 'Open', onClick: () => goTo(a.go.tab, a.go.filter) } }));
  const openMain = () => goTo(mainAction.tab, mainAction.filter);
  const mainLabel = mainAction.count ? `${mainAction.label} (${mainAction.count})` : mainAction.label;

  return (
    <HmsShell
      navLabel="Hospital admin navigation"
      navGroups={navGroups}
      activeKey={page}
      onNavigate={(key) => goTo(haFirstTab(key as HaPage))}
      department={department}
      roleLabel={roleLabel}
      crumb={`Hospital · ${HA_PAGE_TITLE[page]}`}
      statusChips={<><BillingAttention items={chips} />{syncChip}</>}
      altShortcuts={{ ...altShortcuts, KeyA: openMain }}
      shortcutHelp={[['Alt+A', 'Approvals waiting for you'], ...shortcutHelp]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
        <HmsPageHeader
          title={HA_PAGE_TITLE[page]}
          description={HA_PAGE_DESCRIPTION[page]}
          actions={[{ label: mainLabel, icon: Inbox, onClick: openMain, primary: true, shortcutKey: 'A' }]}
        />
        {subTabs.length > 0 && <HmsSubTabs label={`${HA_PAGE_TITLE[page]} sections`} items={subTabs} value={activeTab} onChange={(t) => goTo(t)} />}
        {page === 'home' && kpis}
        {children}
      </div>
    </HmsShell>
  );
};
