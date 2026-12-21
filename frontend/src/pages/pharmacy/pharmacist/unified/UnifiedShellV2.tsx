// Pharmacy · pharmacist workspace · new look (docs/HEALTHRAY_GAP.md section 21, phase P1): the HMS shell with a rail of six pages,
// one header row (Dispense = the old Call next order, New OTC sale, Search stock), sub-tabs for a page's sections and one
// "needs attention" chip in place of the four KPI cards. The pages themselves are the same as in the old look (UnifiedContent).
// Alt+N / F2, Alt+S and Alt+O stay with the workspace's own key handler (useUnifiedWorkspace), so they are not registered here.
import React from 'react';
import { Pill, BedDouble, Receipt, RotateCcw, Package, Lock, Search, Plus, PackageCheck, Coins } from 'lucide-react';
import { HmsShell, HmsPageHeader, HmsSubTabs, HmsBadge } from '../../../../components/hms';
import type { HmsNavGroup } from '../../../../components/hms';
import { T } from '../../../../styles/tokens';
import { isClientCopy, moduleOn } from '../../../../components/onboarding/useHospitalBrand';
import { BillingAttention } from '../../../billing/BillingAttention';
import type { UnifiedWorkspace } from './useUnifiedWorkspace';
import {
  PHARMACY_PAGES, PHARMACY_PAGE_TITLE, PHARMACY_PAGE_DESCRIPTION,
  pharmacyAttention, pharmacyFirstModule, pharmacyPageCount, pharmacyPageOf, pharmacySubTabs,
} from '../pharmacyRules';
import type { PharmacyPage } from '../pharmacyRules';

const PAGE_ICON: Record<PharmacyPage, typeof Pill> = { rx: Pill, ward: BedDouble, otc: Receipt, returns: RotateCcw, stock: Package, cd: Lock };

export const UnifiedShellV2: React.FC<{ w: UnifiedWorkspace; children: React.ReactNode }> = ({ w, children }) => {
  const { activeModule, drawer, handleGlobalCallNext, handleOpenNewOtcSale, handleOpenStockSearch, ipdKpis, isOpdModule, opdKpis, selectModule, setDrawerSignal, setOpdQueueFilter } = w;
  const page = pharmacyPageOf(activeModule);

  const navGroups: HmsNavGroup[] = [{
    label: 'Pharmacy',
    items: PHARMACY_PAGES.map((p) => ({
      key: p,
      label: PHARMACY_PAGE_TITLE[p],
      icon: PAGE_ICON[p],
      ...pharmacyPageCount(p, opdKpis, ipdKpis),
      ...(p === 'ward' ? { module: 'IPD' } : {}),
    })),
  }];

  const attention = pharmacyAttention({ opd: opdKpis, ipd: ipdKpis, ipdOn: moduleOn('IPD') }).map((a) => ({
    key: a.key,
    tone: a.tone,
    text: a.text,
    action: {
      label: a.action,
      onClick: () => {
        if (a.go === 'stat') { setOpdQueueFilter('stat'); selectModule('opd-queue'); }
        else selectModule(a.go);
      },
    },
  }));

  const drawerText = isClientCopy()
    ? (drawer?.has_active_shift ? `₹${Number(drawer.expected_cash_in_drawer || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'not open')
    : '₹2,000.00';
  const drawerChip = isOpdModule && (
    <button
      type="button"
      onClick={() => setDrawerSignal((n) => n + 1)}
      title={drawer?.has_active_shift ? 'Close your counter shift' : 'Open your counter shift'}
      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '40px', padding: '0 12px', borderRadius: T['r-control'], border: `1px solid ${T['border-card']}`, background: T['surface-subtle'], color: T.text, fontSize: '13px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}
    >
      <Coins size={16} aria-hidden="true" style={{ color: T['st-done-text'] }} />
      <span>Drawer: {drawerText}</span>
    </button>
  );

  const subTabs = pharmacySubTabs(page, opdKpis, ipdKpis);

  return (
    <HmsShell
      navLabel="Pharmacy navigation"
      navGroups={navGroups}
      activeKey={page}
      onNavigate={(k) => selectModule(pharmacyFirstModule(k as PharmacyPage))}
      department={{ name: 'Pharmacy', scope: 'Dispensing counter & ward supply', roleBadge: 'PH', roleName: 'Clinical Pharmacist', responsibility: 'Prescriptions · OTC sales · ward supply · controlled drugs' }}
      roleLabel="Pharmacist"
      crumb={`Pharmacy · ${PHARMACY_PAGE_TITLE[page]}`}
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone={opdKpis || ipdKpis ? 'green' : 'gray'} dot>{opdKpis || ipdKpis ? 'Live' : 'Loading'}</HmsBadge></span>}
      statusChips={<>{drawerChip}<BillingAttention items={attention} /></>}
      shortcutHelp={[['Alt+N or F2', 'Dispense: open the next order (STAT first)'], ['Alt+S', 'Search stock'], ['Alt+O', 'New OTC sale']]}
    >
      <HmsPageHeader
        title={PHARMACY_PAGE_TITLE[page]}
        description={PHARMACY_PAGE_DESCRIPTION[page]}
        actions={[
          { label: 'Search stock', icon: Search, onClick: () => handleOpenStockSearch(), shortcutKey: 'S' },
          { label: 'New OTC sale', icon: Plus, onClick: handleOpenNewOtcSale, shortcutKey: 'O' },
          { label: 'Dispense', icon: PackageCheck, onClick: handleGlobalCallNext, primary: true, shortcutKey: 'N' },
        ]}
      />
      {subTabs.length > 0 && (
        <div style={{ marginBottom: '16px' }}>
          <HmsSubTabs label={`${PHARMACY_PAGE_TITLE[page]} sections`} items={subTabs} value={activeModule} onChange={selectModule} />
        </div>
      )}
      {children}
    </HmsShell>
  );
};
