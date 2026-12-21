// Accounts · auditor · new look (docs/HEALTHRAY_GAP.md section 23, phase A8): the HMS shell with a rail of four pages
// (Ledger, Evidence, Trail & integrity, Masters) in place of the 9-item sidebar, sub-tabs for a page's sections, one
// header row (Journal trace), the "needs attention" chip and the old Synced / refresh chip. The four KPI cards stay on the
// Ledger page (home) only. Read-only. Rules in ./audRules.ts.
import React from 'react';
import { BookOpen, BookOpenCheck, ClipboardCheck, Route, ScrollText } from 'lucide-react';
import { HmsBadge, HmsPageHeader, HmsShell, HmsSubTabs } from '../../../components/hms';
import type { HmsNavGroup } from '../../../components/hms';
import { BillingAttention } from '../../billing/BillingAttention';
import { AUD_PAGES, AUD_PAGE_DESCRIPTION, AUD_PAGE_TITLE, audFirstTab, audPageCount, audPageOf, audSubTabs } from './audRules';
import type { AudAttentionItem, AudPage, AudTodo } from './audRules';

const PAGE_ICON: Record<AudPage, typeof BookOpen> = {
  ledger: BookOpen, evidence: ClipboardCheck, integrity: ScrollText, masters: BookOpenCheck,
};

export const AudShellV2: React.FC<{
  activeTab: string;
  todo: AudTodo;
  attention: AudAttentionItem[];
  goTo: (tab: string, filter?: string) => void;
  /** the old "Synced 03:30 PM" chip (click or Alt+R refreshes), kept next to the attention chip */
  syncChip: React.ReactNode;
  department: React.ComponentProps<typeof HmsShell>['department'];
  altShortcuts: Record<string, () => void>;
  /** the four KPI cards (Ledger page only) */
  kpis: React.ReactNode;
  children: React.ReactNode;
}> = ({ activeTab, todo, attention, goTo, syncChip, department, altShortcuts, kpis, children }) => {
  const page = audPageOf(activeTab);
  const navGroups: HmsNavGroup[] = [{
    label: 'Accounts',
    items: AUD_PAGES.map((p) => ({ key: p, label: AUD_PAGE_TITLE[p], icon: PAGE_ICON[p], ...audPageCount(p, todo) })),
  }];
  const subTabs = audSubTabs(page, todo);
  const chips = attention.map((a) => ({ key: a.key, tone: a.tone, text: a.text, action: { label: 'Open', onClick: () => goTo(a.go.tab, a.go.filter) } }));

  return (
    <HmsShell
      navLabel="Auditor navigation"
      navGroups={navGroups}
      activeKey={page}
      onNavigate={(key) => goTo(audFirstTab(key as AudPage))}
      department={department}
      roleLabel="Auditor"
      crumb={`Accounts & Finance · ${AUD_PAGE_TITLE[page]}`}
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone="gray">Read-only</HmsBadge></span>}
      statusChips={<><BillingAttention items={chips} />{syncChip}</>}
      altShortcuts={altShortcuts}
      shortcutHelp={[
        ['Alt+T', 'Journal trace'],
        ['Alt+L', 'General ledger'],
        ['Alt+R', 'Refresh data'],
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
        <HmsPageHeader
          title={AUD_PAGE_TITLE[page]}
          description={AUD_PAGE_DESCRIPTION[page]}
          actions={[
            { label: 'Journal trace', icon: Route, onClick: () => goTo('trace'), primary: true, shortcutKey: 'T' },
          ]}
        />
        {subTabs.length > 0 && <HmsSubTabs label={`${AUD_PAGE_TITLE[page]} sections`} items={subTabs} value={activeTab} onChange={(t) => goTo(t)} />}
        {page === 'ledger' && kpis}
        {children}
      </div>
    </HmsShell>
  );
};
