// Pharmacy · admin · new look (docs/HEALTHRAY_GAP.md section 21, phase P7): the HMS shell with a short rail (Overview,
// Staff, Operations, Stock, Audit & settings; controlled-drug monitoring and reports hidden until the server has them, gap
// §30.5) in place of the 13-item sidebar, sub-tabs for a page's sections, one header row (Audit logs) and one "needs attention" chip. The four KPI cards stay on
// Overview only. The pages inside are the same as in the old look. Rules in ./adminRules.ts.
// Alt+1 … Alt+5, Alt+P and "?" belong to the shell; Alt+L, Alt+N and "/" stay with the workspace's own key handler.
import React from 'react';
import { BarChart2, FileText, LayoutDashboard, Lock, Package2, Store, Users } from 'lucide-react';
import { HmsBadge, HmsKpiRow, HmsNotice, HmsPageHeader, HmsShell, HmsSubTabs } from '../../../../components/hms';
import type { HmsKpi, HmsNavGroup } from '../../../../components/hms';
import { BillingAttention } from '../../../billing/BillingAttention';
import { ADMIN_PAGES, ADMIN_PAGE_DESCRIPTION, ADMIN_PAGE_TITLE, adminAttention, adminFirstTab, adminPageCount, adminPageOf, adminSubTabs } from './adminRules';
import type { AdminPage } from './adminRules';
import { FOCUS_CSS } from './adminShared';
import type { PharmacyAdmin } from './usePharmacyAdmin';

const PAGE_ICON: Record<AdminPage, typeof Users> = { overview: LayoutDashboard, staff: Users, ops: Store, stock: Package2, cd: Lock, gov: BarChart2 };

/** The four Overview figures (same data and click-through as the old cards); empty while loading, never a made-up number. */
const AdmKpiRowV2: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { handleNav, invhList, isLoading, metrics, onDutyCount, shiftGaps, stockoutCount } = w;
  const k = metrics?.kpis;
  const items: [HmsKpi, HmsKpi, HmsKpi, HmsKpi] = [
    {
      key: 'rx', label: 'Prescriptions today', value: k ? k.rx_volume : null, unit: 'received', loading: isLoading && !k,
      caption: k ? `OPD ${k.rx_breakdown.opd} · IPD ${k.rx_breakdown.ipd} · OTC ${k.rx_breakdown.otc}` : undefined,
      onOpen: () => handleNav('ops'), title: 'Open pharmacy operations',
    },
    {
      key: 'disp', label: 'Dispensed today', value: k ? k.dispensed_today : null, unit: 'given', loading: isLoading && !k,
      badge: k ? { text: `${k.dispensed_pct_received}% of received`, tone: k.dispensed_pct_received < 70 ? 'amber' : 'green' } : undefined,
      caption: 'OPD, wards and OTC', onOpen: () => handleNav('ops'), title: 'Open pharmacy operations',
    },
    {
      key: 'inv', label: 'Inventory health', value: k ? `${k.inventory_health_pct}%` : null, unit: 'medicines healthy', loading: isLoading && !k,
      badge: stockoutCount > 0 ? { text: `${stockoutCount} out of stock`, tone: 'red' } : undefined, alert: stockoutCount > 0,
      caption: `${invhList.length} stock ${invhList.length === 1 ? 'problem' : 'problems'} listed`, onOpen: () => handleNav('inv', stockoutCount > 0 ? 'out' : 'all'), title: 'Open inventory health',
    },
    {
      key: 'staff', label: 'OPD turnaround', value: k ? k.avg_turnaround_mins : null, unit: 'min average', loading: isLoading && !k,
      badge: { text: `${onDutyCount} on duty`, tone: 'blue' },
      caption: shiftGaps > 0 ? `${shiftGaps} shift ${shiftGaps === 1 ? 'gap' : 'gaps'} to cover` : 'All shifts covered', captionTone: shiftGaps > 0 ? 'amber' : 'muted',
      onOpen: () => handleNav('staff'), title: 'Open staff & roster',
    },
  ];
  return <HmsKpiRow items={items} />;
};

export const AdmShellV2: React.FC<{ w: PharmacyAdmin; children: React.ReactNode }> = ({ w, children }) => {
  const { activeTab, awaitingPoCount, discCount, handleNav, metrics, setSuccessToast, shiftGaps, stockoutCount, successToast } = w;
  const page = adminPageOf(activeTab);
  const todo = { shiftGaps, stockoutCount, discCount, awaitingPoCount };

  const navGroups: HmsNavGroup[] = [{
    label: 'Pharmacy admin',
    items: ADMIN_PAGES.map((p) => ({ key: p, label: ADMIN_PAGE_TITLE[p], icon: PAGE_ICON[p], ...adminPageCount(p, todo) })),
  }];
  const attention = adminAttention(todo).map((a) => ({ key: a.key, tone: a.tone, text: a.text, action: { label: a.action, onClick: () => handleNav(a.go) } }));
  const subTabs = adminSubTabs(page, todo);

  return (
    <HmsShell
      navLabel="Pharmacy admin navigation"
      navGroups={navGroups}
      activeKey={page}
      onNavigate={(key) => handleNav(adminFirstTab(key as AdminPage))}
      department={{ name: 'Pharmacy', scope: 'OPD · IPD · Central store', roleBadge: 'ADMIN', roleName: 'Pharmacy Admin', responsibility: 'Oversight and governance: staff, stock, controlled drugs, suppliers, reports and audit' }}
      roleLabel="Pharmacy Admin"
      crumb={`Pharmacy admin · ${ADMIN_PAGE_TITLE[page]}`}
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone={metrics ? 'green' : 'gray'} dot>{metrics ? 'Live' : 'Loading'}</HmsBadge></span>}
      statusChips={<BillingAttention items={attention} />}
      shortcutHelp={[
        ['Enter', 'Edit profile (Staff) · Assign staff (Duty scheduling) · Open details'],
        ['Alt+N', 'Add staff (Staff & roster)'],
        ['Alt+L', 'Audit logs'],
      ]}
    >
      <style>{FOCUS_CSS}</style>
      <div className="pa-root" style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
        <HmsPageHeader
          title={ADMIN_PAGE_TITLE[page]}
          description={ADMIN_PAGE_DESCRIPTION[page]}
          actions={[
            { label: 'Audit logs', icon: FileText, onClick: () => handleNav('audit'), shortcutKey: 'L' },
          ]}
        />
        {subTabs.length > 0 && <HmsSubTabs label={`${ADMIN_PAGE_TITLE[page]} sections`} items={subTabs} value={activeTab} onChange={handleNav} />}
        {successToast && (
          <HmsNotice tone="green" action={<button type="button" onClick={() => setSuccessToast(null)} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontWeight: 600 }}>Dismiss</button>}>
            <strong>{successToast.message}</strong>{successToast.sub ? ` · ${successToast.sub}` : ''}
          </HmsNotice>
        )}
        {page === 'overview' && <AdmKpiRowV2 w={w} />}
        {children}
      </div>
    </HmsShell>
  );
};
