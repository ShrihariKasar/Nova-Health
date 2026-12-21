// Pharmacy · pharmacist workspace (OPD counter + IPD ward supply) · state, loading and actions (split from UnifiedPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../../context/AuthContext';
import { RoleType } from '../../../../types';
import { Search } from 'lucide-react';
import { pharmacyOpdService, OPDKPIs } from '../../../../services/pharmacyOpdService';
import pharmacyIpdService, { IPDKPIMetrics } from '../../../../services/pharmacyIpdService';
import { isClientCopy } from '../../../../components/onboarding/useHospitalBrand';
import type { UnifiedPharmacistWorkspaceProps } from './unifiedShared';
import { NAV_GROUPS } from './unifiedShared';
import { useUiPrefs } from '../../../../styles/useUiPrefs';

export function useUnifiedWorkspace(props: UnifiedPharmacistWorkspaceProps) {
  const {
  defaultModule = 'opd-queue',
} = props;

  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, role, logout } = useAuth();

  // Active module tab
  const rawTab = searchParams.get('tab') || defaultModule;
  const [activeModule, setActiveModule] = useState<string>(rawTab);

  // Synchronize when search params change
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam && tabParam !== activeModule) {
      setActiveModule(tabParam);
    }
  }, [searchParams]);

  const selectModule = (moduleKey: string) => {
    setActiveModule(moduleKey);
    setSearchParams({ tab: moduleKey });
  };

  // Collapsed groups state
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const toggleGroup = (groupLabel: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupLabel]: !prev[groupLabel] }));
  };

  // Staff identity
  const displayName = user
    ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username
    : 'Clinical Pharmacist';
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'PH';
  const designation =
    user?.designation ||
    (role === RoleType.PHARMACIST
      ? 'Clinical Pharmacist · Dispensing & Ward Supply'
      : (role ? role.replace(/_/g, ' ') : 'Clinical Pharmacist'));
  const badgeId = user?.employeeId || (user?.username === 'sneha_nair' ? 'PH-4380' : 'EMP-PHARM-02');

  // Profile Dropdown & Modal States
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isMyProfileOpen, setIsMyProfileOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  // Close profile dropdown on outside click or Esc
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setIsProfileOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsProfileOpen(false);
      }
    };
    if (isProfileOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isProfileOpen]);

  // Real-time KPIs
  const [opdKpis, setOpdKpis] = useState<OPDKPIs | null>(null);
  const [ipdKpis, setIpdKpis] = useState<IPDKPIMetrics | null>(null);

  // Poll metrics
  useEffect(() => {
    let isMounted = true;
    const fetchKPIs = async () => {
      try {
        const [opdRes, ipdRes] = await Promise.all([
          pharmacyOpdService.getOPDKPIs().catch(() => null),
          pharmacyIpdService.getIPDKPIs().catch(() => null),
        ]);
        if (isMounted) {
          if (opdRes) setOpdKpis(opdRes);
          if (ipdRes) setIpdKpis(ipdRes);
        }
      } catch {
        // Fallback default metrics retained safely
      }
    };

    fetchKPIs();
    const interval = setInterval(fetchKPIs, 15000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  // Computed live metrics for the 4 Master KPI Cards (Option C)
  // F37: every figure comes from the server; "—" while it hasn't answered (no made-up fallbacks)
  const dash = (v?: number | null) => (v === undefined || v === null ? '—' : v);
  const opdStatCount = opdKpis?.stat_count ?? 0;
  const ipdEmergencyCount = ipdKpis?.emergency_requests ?? 0;
  const totalStatCount = opdStatCount + ipdEmergencyCount;

  const opdQueueCount = dash(opdKpis?.pending_verification);
  const ipdInprogressCount = ipdKpis ? ipdKpis.open_requests + ipdKpis.pending_issues : '—';
  const totalFulfilledToday = opdKpis && ipdKpis ? opdKpis.dispensed_today + ipdKpis.issued_today : '—';

  // Determine current active subTab for the respective workspace
  const currentSubTab = useMemo(() => {
    for (const grp of NAV_GROUPS) {
      const match = grp.items.find((i) => i.key === activeModule);
      if (match) return match.subTab;
    }
    return 'queue';
  }, [activeModule]);

  // Click handler for 🚨 STAT & Emergency Orders Card
  const [opdQueueFilter, setOpdQueueFilter] = useState<string>('all');
  const [callNextCounter, setCallNextCounter] = useState<number>(0);
  const [stockSearchQuery, setStockSearchQuery] = useState<string>('');

  const handleStatCardClick = () => {
    if (ipdEmergencyCount > 0) {
      selectModule('ipd-emergency');
    } else {
      setOpdQueueFilter('stat');
      selectModule('opd-queue');
    }
  };

  const handleOpdQueueCardClick = () => {
    setOpdQueueFilter('all');
    selectModule('opd-queue');
  };

  // Dedicated Call Next Order handler that directly triggers the active counter/ward order
  const handleGlobalCallNext = () => {
    if (activeModule.startsWith('ipd-')) {
      // In IPD context, keep IPD and trigger call next
      setCallNextCounter((c) => c + 1);
    } else if (ipdEmergencyCount > 0 && !activeModule.startsWith('opd-')) {
      selectModule('ipd-emergency');
      setCallNextCounter((c) => c + 1);
    } else {
      // In OPD context, ensure opd-queue is active and trigger call next
      if (activeModule !== 'opd-queue') {
        selectModule('opd-queue');
      }
      setCallNextCounter((c) => c + 1);
    }
  };

  // Dedicated Stock Search opener: opens stock tab and auto-focuses the search bar
  const handleOpenStockSearch = (initialQuery: string = '') => {
    setStockSearchQuery(initialQuery);
    selectModule('opd-stock');
    setTimeout(() => {
      const input = document.getElementById('pharmacy-stock-search-input') as HTMLInputElement | null;
      if (input) {
        input.focus();
        input.select();
      }
    }, 50);
  };

  // Dedicated New OTC Sale opener: opens opd-otc tab and immediately opens NewOTCSalePage wizard
  const [createOtcTrigger, setCreateOtcTrigger] = useState<number>(0);
  const handleOpenNewOtcSale = () => {
    setCreateOtcTrigger((n) => n + 1);   // a new number each click, so the form opens every time
    selectModule('opd-otc');
  };

  // new look (section 21, P1): Alt+1 … Alt+6 open the rail pages (HmsShell), so the old Alt+1 / Alt+2 run only in the old look
  const railNav = useUiPrefs().theme === 'v2';

  // Keyboard Shortcuts: Alt+N (Call Next), Alt+S (Search Stock), Alt+O (New OTC)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // If user is actively typing in an input, textarea or contenteditable, don't trigger navigation shortcuts unless with Alt/Ctrl
      const target = e.target as HTMLElement;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      // Alt+N or (F2) -> Call Next Order
      if ((e.altKey && (e.key === 'n' || e.key === 'N')) || e.key === 'F2') {
        e.preventDefault();
        handleGlobalCallNext();
      }
      // Alt+S -> Search Stock & Focus Input
      else if (e.altKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        handleOpenStockSearch();
      }
      // Alt+O -> New OTC Sale (Opens 5-step wizard directly)
      else if (e.altKey && (e.key === 'o' || e.key === 'O')) {
        e.preventDefault();
        handleOpenNewOtcSale();
      }
      // Alt+1 -> OPD Queue
      else if (!railNav && e.altKey && e.key === '1') {
        e.preventDefault();
        selectModule('opd-queue');
      }
      // Alt+2 -> IPD Requests
      else if (!railNav && e.altKey && e.key === '2') {
        e.preventDefault();
        selectModule('ipd-requests');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeModule, ipdEmergencyCount, railNav]);

  const isOpdModule = activeModule.startsWith('opd-');
  const [drawerSignal, setDrawerSignal] = useState(0);
  // client onboarding: the header shows the real cash drawer (refreshed every 30 s), not a fixed amount
  const [drawer, setDrawer] = useState<{ has_active_shift?: boolean; expected_cash_in_drawer?: number } | null>(null);
  useEffect(() => {
    if (!isClientCopy() || !isOpdModule) return;
    let live = true;
    const load = () => pharmacyOpdService.getShiftDrawer().then((d) => { if (live) setDrawer(d as never); }).catch(() => undefined);
    load();
    const id = window.setInterval(load, 30000);
    window.addEventListener('pharmacy-drawer-changed', load);
    return () => { live = false; window.clearInterval(id); window.removeEventListener('pharmacy-drawer-changed', load); };
  }, [isOpdModule]);
  const isIpdModule = activeModule.startsWith('ipd-');
  const isCdModule = activeModule === 'controlled-drugs';
  return {
    defaultModule,
    searchParams,
    setSearchParams,
    navigate,
    user,
    role,
    logout,
    rawTab,
    activeModule,
    setActiveModule,
    selectModule,
    collapsedGroups,
    setCollapsedGroups,
    toggleGroup,
    displayName,
    initials,
    designation,
    badgeId,
    isProfileOpen,
    setIsProfileOpen,
    isMyProfileOpen,
    setIsMyProfileOpen,
    isChangePasswordOpen,
    setIsChangePasswordOpen,
    profileMenuRef,
    opdKpis,
    setOpdKpis,
    ipdKpis,
    setIpdKpis,
    dash,
    opdStatCount,
    ipdEmergencyCount,
    totalStatCount,
    opdQueueCount,
    ipdInprogressCount,
    totalFulfilledToday,
    currentSubTab,
    opdQueueFilter,
    setOpdQueueFilter,
    callNextCounter,
    setCallNextCounter,
    stockSearchQuery,
    setStockSearchQuery,
    handleStatCardClick,
    handleOpdQueueCardClick,
    handleGlobalCallNext,
    handleOpenStockSearch,
    createOtcTrigger,
    setCreateOtcTrigger,
    handleOpenNewOtcSale,
    isOpdModule,
    drawerSignal,
    setDrawerSignal,
    drawer,
    setDrawer,
    isIpdModule,
    isCdModule,
  };
}

export type UnifiedWorkspace = ReturnType<typeof useUnifiedWorkspace>;
