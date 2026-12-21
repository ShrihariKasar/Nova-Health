// Pharmacy · admin · state, loading and actions (split from PharmacyAdminWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { UserPlus } from 'lucide-react';
import { LayoutDashboard, Users, CalendarDays, Store, Package2, Lock, Truck, FileText, Sliders, BarChart2, Clock, Info, Search, X, ClipboardList } from 'lucide-react';
import { useAuth } from '../../../../context/AuthContext';
import { useUiPrefs } from '../../../../styles/useUiPrefs';
import { useNavigate } from 'react-router-dom';
import { pharmacyAdminService, PharmacyAdminMetrics, PharmacyStaffMember, PharmacyDutyShift, PharmacyThroughputPoint, PharmacyInventoryHealthException, PharmacyControlledDrugMonitorItem, PharmacySupplierPerformance, PharmacyGovernanceAuditEntry, PharmacyGovernancePolicy, PharmacyAdminReport } from '../../../../services/pharmacyAdminService';
import { adminTabOn } from './adminRules';
import { DEFAULT_STAFF, DEFAULT_SHIFTS, DEFAULT_POINTS, DEFAULT_INVH, DEFAULT_CDM, DEFAULT_SUPS, DEFAULT_AUDIT, DEFAULT_SETTINGS, DEFAULT_REPORTS, NAV_ORDER, domId, invKey, MDRow } from './adminShared';

export function usePharmacyAdmin() {

  const { user, role, logout } = useAuth();
  const navigate = useNavigate();
  // New look (docs/HEALTHRAY_GAP.md section 21, phase P7): the HMS shell owns Alt+1…6 (its rail), Alt+P and "?"
  const v2 = useUiPrefs().theme === 'v2';

  // Signed-in identity (top-right profile control and sidebar footer)
  const displayName = user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username : 'Pharmacy Admin';
  const initials = displayName.split(/\s+/).filter(Boolean).map(p => p[0]).join('').slice(0, 2).toUpperCase() || 'PA';
  const designation = user?.designation || 'Pharmacy Admin';

  // Sidebar groups, profile menu and live clock
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isMyProfileOpen, setIsMyProfileOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const listSearchRef = useRef<HTMLInputElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    if (!isProfileOpen) return;
    const onClick = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) setIsProfileOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsProfileOpen(false);
        profileButtonRef.current?.focus();
      }
    };
    requestAnimationFrame(() => profileMenuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus());
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [isProfileOpen]);

  const handleSignOut = () => {
    setIsProfileOpen(false);
    if (logout) logout();
    navigate('/login');
  };

  // Navigation State
  const [activeTab, setActiveTab] = useState<string>('overview');
  const [activityScope, setActivityScope] = useState<string>('All');
  const [filterPill, setFilterPill] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [drawerNote, setDrawerNote] = useState<string>('');

  // Selected entities for right-hand inspection drawer
  const [selectedStaffId, setSelectedStaffId] = useState<string>('PH-4412');
  const [selectedShiftId, setSelectedShiftId] = useState<string>('SH-02');
  const [selectedPointId, setSelectedPointId] = useState<string>('OPD-C2');
  const [selectedInvId, setSelectedInvId] = useState<string>('INV-01');
  const [selectedCdCode, setSelectedCdCode] = useState<string>('MOR10');
  const [selectedSupKey, setSelectedSupKey] = useState<string>('');
  const [selectedAuditId, setSelectedAuditId] = useState<string>('1');
  const [selectedSettingKey, setSelectedSettingKey] = useState<string>('ovReason');
  const [selectedReportId, setSelectedReportId] = useState<string>('RPT-DS');

  // Live Data State
  const [metrics, setMetrics] = useState<PharmacyAdminMetrics | null>(null);
  const [staffList, setStaffList] = useState<PharmacyStaffMember[]>(DEFAULT_STAFF);
  const [shiftsList, setShiftsList] = useState<PharmacyDutyShift[]>(DEFAULT_SHIFTS);
  const [pointsList, setPointsList] = useState<PharmacyThroughputPoint[]>(DEFAULT_POINTS);
  const [invhList, setInvhList] = useState<PharmacyInventoryHealthException[]>(DEFAULT_INVH);
  const [cdmList, setCdmList] = useState<PharmacyControlledDrugMonitorItem[]>(DEFAULT_CDM);
  const [supsList, setSupsList] = useState<PharmacySupplierPerformance[]>(DEFAULT_SUPS);
  const [auditList, setAuditList] = useState<PharmacyGovernanceAuditEntry[]>(DEFAULT_AUDIT);
  const [settingsList, setSettingsList] = useState<PharmacyGovernancePolicy[]>(DEFAULT_SETTINGS);
  const [reportsList, setReportsList] = useState<PharmacyAdminReport[]>(DEFAULT_REPORTS);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Modal State for Shift Assignment
  const [isAssignModalOpen, setIsAssignModalOpen] = useState<boolean>(false);
  const [assigningShift, setAssigningShift] = useState<PharmacyDutyShift | null>(null);
  const [selectedStaffToAssign, setSelectedStaffToAssign] = useState<string[]>([]);
  const [shiftAssignNote, setShiftAssignNote] = useState<string>('');

  // Staff Modal State (Add & Edit / Profile Completion)
  const [isStaffModalOpen, setIsStaffModalOpen] = useState<boolean>(false);
  const [editingStaffForModal, setEditingStaffForModal] = useState<PharmacyStaffMember | null>(null);
  const [successToast, setSuccessToast] = useState<{ message: string; sub?: string } | null>(null);

  // Fetch metrics & data from backend
  const loadDashboardData = async () => {
    setIsLoading(true);
    try {
      // P4: the controlled-drug monitor and reports have no server list yet (their pages are hidden), so they are not asked for
      const [m, st, sh, pts, inv, su, au, sett] = await Promise.allSettled([
        pharmacyAdminService.getAdminMetrics(activityScope),
        pharmacyAdminService.getStaffRoster(),
        pharmacyAdminService.getDutySchedules(),
        pharmacyAdminService.getThroughputPoints(),
        pharmacyAdminService.getInventoryHealth(),
        pharmacyAdminService.getSuppliersPerformance(),
        pharmacyAdminService.getAuditLogs(),
        pharmacyAdminService.getSettings(),
      ]);

      if (m.status === 'fulfilled') setMetrics(m.value);
      if (st.status === 'fulfilled' && st.value?.length) setStaffList(st.value);
      if (sh.status === 'fulfilled' && sh.value?.length) setShiftsList(sh.value);
      if (pts.status === 'fulfilled' && pts.value?.length) setPointsList(pts.value);
      if (inv.status === 'fulfilled' && inv.value?.length) setInvhList(inv.value);
      if (su.status === 'fulfilled' && su.value?.length) setSupsList(su.value);
      if (au.status === 'fulfilled' && au.value?.length) setAuditList(au.value);
      if (sett.status === 'fulfilled' && sett.value?.length) setSettingsList(sett.value);
    } catch (err) {
      console.warn('Using enriched fallback defaults for Pharmacy Admin Workspace', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadDashboardData();
  }, [activityScope]);

  // Tab switch handler
  const handleNav = (requested: string, pill: string = 'all') => {
    const tabKey = adminTabOn(requested) ? requested : 'overview';   // P4: a hidden page opens the overview
    setActiveTab(tabKey);
    setFilterPill(pill);
    setSearchQuery('');
    setDrawerNote('');
  };

  // Shift assignment action
  const handleOpenAssignShift = (shift: PharmacyDutyShift) => {
    setAssigningShift(shift);
    setSelectedStaffToAssign([...shift.staff]);
    setShiftAssignNote(shift.notes || '');
    setIsAssignModalOpen(true);
  };

  const handleSaveShiftAssignment = async () => {
    if (!assigningShift) return;
    try {
      await pharmacyAdminService.updateShiftAssignment({
        schedule_id: assigningShift.id,
        staff: selectedStaffToAssign,
        notes: shiftAssignNote
      });
      setShiftsList(prev =>
        prev.map(s =>
          s.id === assigningShift.id
            ? {
                ...s,
                staff: selectedStaffToAssign,
                status: selectedStaffToAssign.length >= s.need ? 'Covered' : selectedStaffToAssign.length > 0 ? 'Understaffed' : 'Open',
                notes: shiftAssignNote
              }
            : s
        )
      );
      setIsAssignModalOpen(false);
      setDrawerNote(`Shift coverage updated for ${assigningShift.area}`);
    } catch (err) {
      console.error('Failed to update shift', err);
    }
  };

  // Staff Management Actions (Add, Edit, and Complete Profile)
  const handleOpenAddStaff = () => {
    setEditingStaffForModal(null);
    setIsStaffModalOpen(true);
  };

  const handleOpenEditStaff = (staff: PharmacyStaffMember) => {
    setEditingStaffForModal(staff);
    setIsStaffModalOpen(true);
  };

  const handleStaffSaved = (updatedStaff: PharmacyStaffMember) => {
    setStaffList(prev => {
      const idx = prev.findIndex(s => s.id === updatedStaff.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = updatedStaff;
        return copy;
      }
      return [updatedStaff, ...prev];
    });

    setSelectedStaffId(updatedStaff.id);

    // Update shift roster if assigned
    if (updatedStaff.area && updatedStaff.name) {
      setShiftsList(prev =>
        prev.map(sh => {
          if (sh.area.toLowerCase().includes((updatedStaff.area || '').toLowerCase()) && !sh.staff.includes(updatedStaff.name)) {
            const nextStaff = [...sh.staff, updatedStaff.name];
            return {
              ...sh,
              staff: nextStaff,
              status: nextStaff.length >= sh.need ? 'Covered' : 'Understaffed'
            };
          }
          return sh;
        })
      );
    }

    setSuccessToast({
      message: `Staff member ${updatedStaff.name} saved successfully`,
      sub: `${updatedStaff.role} · ${updatedStaff.area} · Shift ${updatedStaff.shift}`
    });
    setTimeout(() => {
      setSuccessToast(null);
    }, 4500);
  };

  // PR Budget Approval action
  const handleReviewPR = async (sup: PharmacySupplierPerformance, action: 'APPROVE' | 'REJECT') => {
    if (!sup.po_id) {
      setDrawerNote(`Purchase order ${sup.po} status updated to ${action === 'APPROVE' ? 'Approved' : 'Rejected'}`);
      setSupsList(prev => prev.map(s => s.name === sup.name ? { ...s, status: action === 'APPROVE' ? 'Approved' : 'Awaiting approval' } : s));
      return;
    }
    try {
      await pharmacyAdminService.reviewPurchaseRequest(sup.po_id, action, 'Approved by Pharmacy Admin');
      setDrawerNote(`PR for ${sup.name} formally approved for procurement.`);
      setSupsList(prev => prev.map(s => s.name === sup.name ? { ...s, status: 'Approved' } : s));
    } catch (err) {
      console.error(err);
    }
  };

  // PO Dispatch action
  const handleDispatchPO = async (sup: PharmacySupplierPerformance) => {
    if (!sup.po_id) {
      setDrawerNote(`PO ${sup.po} dispatched directly to ${sup.name}`);
      setSupsList(prev => prev.map(s => s.name === sup.name ? { ...s, status: 'Dispatched' } : s));
      return;
    }
    try {
      await pharmacyAdminService.dispatchPurchaseOrder(sup.po_id, 'Issued via electronic EDI portal');
      setDrawerNote(`PO dispatched successfully to vendor.`);
      setSupsList(prev => prev.map(s => s.name === sup.name ? { ...s, status: 'Dispatched' } : s));
    } catch (err) {
      console.error(err);
    }
  };

  // Calculated Counters & Alerts
  const discCount = useMemo(() => cdmList.filter(c => c.bal !== c.shelf).length, [cdmList]);
  const onDutyCount = useMemo(() => staffList.filter(s => s.status === 'On duty').length, [staffList]);
  const shiftGaps = useMemo(() => shiftsList.filter(s => s.status !== 'Covered').length, [shiftsList]);
  const stockoutCount = useMemo(() => invhList.filter(i => i.c === 'red').length, [invhList]);
  const awaitingPoCount = useMemo(() => supsList.filter(s => s.status === 'Awaiting approval').length, [supsList]);

  // Navigation Groups matching mockup
  const navGroups = [
    {
      label: 'OVERVIEW',
      items: [
        { key: 'overview', label: 'Overview', icon: LayoutDashboard, count: '' }
      ]
    },
    {
      label: 'OPERATIONS',
      items: [
        { key: 'staff', label: 'Staff & roster', icon: Users, count: `${onDutyCount} on duty`, isRed: false },
        { key: 'schedule', label: 'Duty scheduling', icon: CalendarDays, count: shiftGaps ? `${shiftGaps} gaps` : '', isRed: shiftGaps > 0 },
        { key: 'joiners', label: 'New joiners', icon: UserPlus, count: '' },
        { key: 'ops', label: 'Pharmacy operations', icon: Store, count: '' }
      ]
    },
    {
      label: 'SAFETY & STOCK',
      items: [
        { key: 'inv', label: 'Inventory health', icon: Package2, count: stockoutCount ? `${stockoutCount} out` : '', isRed: stockoutCount > 0 },
        { key: 'cd', label: 'Controlled drug monitoring', icon: Lock, count: discCount ? `${discCount} issue` : '', isRed: discCount > 0 },
        { key: 'supp', label: 'Suppliers & procurement', icon: Truck, count: awaitingPoCount ? `${awaitingPoCount} pending` : '' },
        { key: 'stock', label: 'Pharmacy stock', icon: Package2, count: '' },
        { key: 'requisitions', label: 'Requisitions', icon: ClipboardList, count: '' }
      ]
    },
    {
      label: 'GOVERNANCE',
      items: [
        { key: 'audit', label: 'Audit logs', icon: FileText, count: auditList.length.toString() },
        { key: 'settings', label: 'Department settings', icon: Sliders, count: '' },
        { key: 'reports', label: 'Reports', icon: BarChart2, count: reportsList.length.toString() }
      ]
    }
  ].map(g => ({ ...g, items: g.items.filter(i => adminTabOn(i.key)) }));   // P4: pages with no server list yet are hidden

  // Helper Badge Formatter
  const renderBadge = (bg: string, fg: string, bd: string, text: string) => (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        height: '24px',
        padding: '0 8px',
        borderRadius: '6px',
        fontSize: '12px',
        fontWeight: 600,
        whiteSpace: 'nowrap',
        backgroundColor: bg,
        color: fg,
        border: `1px solid ${bd}`
      }}
    >
      {text}
    </span>
  );

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'On duty':
      case 'Covered':
      case 'Normal':
      case 'Reconciled':
      case 'Approved':
      case 'Ready':
      case 'On':
        return renderBadge('#f0fdf4', '#15803d', '#bbf7d0', status);
      case 'Open':
      case 'Open shift':
      case 'Out of stock':
      case 'Discrepancy':
      case 'Night gap':
        return renderBadge('#fef2f2', '#dc2626', '#fecaca', status);
      case 'On break':
      case 'Understaffed':
      case 'Busy':
      case 'Awaiting approval':
      case 'Due today':
      case 'Low stock':
        return renderBadge('#fffbeb', '#b45309', '#fde68a', status);
      case 'Off shift':
      case 'No open PO':
      case 'Off':
      default:
        return renderBadge('#f3f4f6', '#4b5563', '#e5e7eb', status);
    }
  };

  const getSeverityBadge = (sev: string) => {
    switch (sev) {
      case 'Override':
        return renderBadge('#fef2f2', '#dc2626', '#fecaca', 'Override');
      case 'Controlled':
        return renderBadge('#111827', '#ffffff', '#111827', 'Controlled');
      case 'Discrepancy':
        return renderBadge('#fef2f2', '#dc2626', '#fecaca', 'Discrepancy');
      case 'Adjustment':
        return renderBadge('#fffbeb', '#b45309', '#fde68a', 'Adjustment');
      case 'Refund':
        return renderBadge('#eff6ff', '#1d4ed8', '#bfdbfe', 'Refund');
      case 'Info':
      default:
        return renderBadge('#f3f4f6', '#4b5563', '#e5e7eb', sev);
    }
  };

  // ---------------- Master-detail model shared by every list tab ----------------
  const badgeFor = (tone: 'red' | 'amber' | 'green' | 'blue' | 'gray' | 'dark', text: string) => {
    const c = { red: ['#fef2f2', '#dc2626', '#fecaca'], amber: ['#fffbeb', '#b45309', '#fde68a'], green: ['#f0fdf4', '#15803d', '#bbf7d0'], blue: ['#eff6ff', '#1d4ed8', '#bfdbfe'], gray: ['#f3f4f6', '#4b5563', '#e5e7eb'], dark: ['#111827', '#ffffff', '#111827'] }[tone];
    return renderBadge(c[0], c[1], c[2], text);
  };

  const md = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const has = (text: string) => !q || text.toLowerCase().includes(q);
    type Cfg = {
      title: string; desc: string; detail: string; searchPh: string; primary: string;
      pills: Array<[string, string, (x: any) => boolean]>;
      items: Array<{ item: any; idx: number }>; key: (x: any, idx: number) => string; search: (x: any) => string; row: (x: any, key: string) => MDRow;
    };
    const all = (): boolean => true;
    const cfgs: Record<string, Cfg> = {
      staff: {
        title: 'Staff & roster', desc: 'Pharmacy roster and productivity this shift', detail: 'Staff member', searchPh: 'Search name, ID, role or area', primary: 'edit profile',
        pills: [['all', 'All', all], ...(['On duty', 'On break', 'Off shift'] as const).map(k => [k, k, (s: any) => s.status === k] as [string, string, (x: any) => boolean])],
        items: staffList.map((item, idx) => ({ item, idx })), key: s => s.id, search: s => `${s.name} ${s.role} ${s.id} ${s.area}`,
        row: s => ({
          key: s.id, title: s.name, badge: getStatusBadge(s.status),
          sub: <><span style={{ fontFamily: "'JetBrains Mono', ui-monospace, monospace", fontSize: '12px' }}>{s.id}</span> · {s.role} · {s.area}</>,
          metaLeft: <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><Clock size={13} color="#94a3b8" />{s.shift}</span>,
          metaRight: <><strong style={{ color: '#111827' }}>{s.done}/{s.target}</strong> · TAT {s.tat}</>,
          progress: { pct: s.target ? Math.round((s.done / s.target) * 100) : 0, doneLabel: 'Target met' },
        }),
      },
      schedule: {
        title: 'Duty scheduling', desc: 'Shift coverage by service point · minimum staffing per policy', detail: 'Shift', searchPh: 'Search service point or staff', primary: 'assign staff',
        pills: [['all', 'All', all], ...['Today', 'Tomorrow', 'Understaffed', 'Open'].map(k => [k, k, (sh: any) => sh.day === k || sh.status === k] as [string, string, (x: any) => boolean])],
        items: shiftsList.map((item, idx) => ({ item, idx })), key: sh => sh.id, search: sh => `${sh.area} ${sh.staff.join(' ')}`,
        row: sh => ({
          key: sh.id, title: `${sh.slot} · ${sh.area}`, badge: getStatusBadge(sh.status), sub: sh.day,
          metaLeft: <span style={{ color: sh.staff.length ? '#475569' : '#dc2626' }}>{sh.staff.join(', ') || 'Unassigned'}</span>,
          metaRight: <><strong style={{ color: '#111827' }}>{sh.staff.length}/{sh.need}</strong> cover</>,
          progress: { pct: sh.need ? Math.round((sh.staff.length / sh.need) * 100) : 100, doneLabel: 'Fully covered' },
        }),
      },
      ops: {
        title: 'Pharmacy operations', desc: 'Live load and turnaround by service point', detail: 'Service point', searchPh: 'Search service point or lead', primary: 'open details',
        pills: [['all', 'All', all], ...['Normal', 'Busy', 'Night gap'].map(k => [k, k, (p: any) => p.status === k] as [string, string, (x: any) => boolean])],
        items: pointsList.map((item, idx) => ({ item, idx })), key: p => p.id, search: p => `${p.name} ${p.lead}`,
        row: p => ({
          key: p.id, title: p.name, badge: getStatusBadge(p.status), sub: `${p.type} · Lead ${p.lead}`,
          metaLeft: <span style={{ color: p.queue > 6 ? '#b45309' : '#475569', fontWeight: p.queue > 6 ? 600 : 400 }}>Queue {p.queue}</span>,
          metaRight: <>TAT {p.tat} · SLA {p.sla} · {p.today} today</>,
        }),
      },
      inv: {
        title: 'Inventory health', desc: 'Exceptions that affect patient care · managed by the Inventory Manager', detail: 'Item', searchPh: 'Search item or impact', primary: 'open details',
        pills: [['all', 'All', all], ['out', 'Out of stock', (i: any) => i.c === 'red'], ['risk', 'Low / expiring', (i: any) => i.c === 'amber']],
        items: invhList.map((item, idx) => ({ item, idx })), key: (i, idx) => invKey(i, idx), search: i => `${i.name} ${i.impact}`,
        row: (i, key) => ({
          key, title: i.name, badge: badgeFor(i.c === 'red' ? 'red' : 'amber', i.issue), sub: `${i.cat} · ${i.impact}`,
          metaLeft: <span style={{ color: i.stock === 0 ? '#dc2626' : '#475569', fontWeight: i.stock === 0 ? 600 : 400 }}>Stock {i.stock}</span>,
          metaRight: <>Reorder at {i.par}</>,
        }),
      },
      cd: {
        title: 'Controlled drug monitoring', desc: 'Daily movement and physical count vs register balance', detail: 'Controlled drug', searchPh: 'Search drug or code', primary: 'open details',
        pills: [['all', 'All', all], ['disc', 'Discrepancies', (c: any) => c.bal !== c.shelf], ['X', 'Schedule X', (c: any) => c.sched === 'X'], ['H1', 'Schedule H1', (c: any) => c.sched === 'H1']],
        items: cdmList.map((item, idx) => ({ item, idx })), key: c => c.code, search: c => `${c.name} ${c.code}`,
        row: c => ({
          key: c.code, title: c.name,
          badge: c.shelf === c.bal ? badgeFor('green', 'Reconciled') : badgeFor('red', `Variance ${c.shelf - c.bal}`),
          sub: <><span style={{ fontFamily: "'JetBrains Mono', ui-monospace, monospace", fontSize: '12px' }}>{c.code}</span> · Schedule {c.sched}</>,
          metaLeft: <>Open {c.open} · +{c.rec + c.ret} · −{c.iss}</>,
          metaRight: <>Register <strong style={{ color: '#111827' }}>{c.bal}</strong> · Shelf <strong style={{ color: c.shelf !== c.bal ? '#dc2626' : '#111827' }}>{c.shelf}</strong></>,
        }),
      },
      supp: {
        title: 'Suppliers & procurement', desc: 'Vendor performance and purchase orders awaiting admin approval', detail: 'Supplier', searchPh: 'Search supplier', primary: 'open details',
        pills: [['all', 'All', all], ...['Awaiting approval', 'Approved'].map(k => [k, k, (s: any) => s.status === k] as [string, string, (x: any) => boolean])],
        items: supsList.map((item, idx) => ({ item, idx })), key: s => s.name, search: s => s.name,
        row: s => ({
          key: s.name, title: s.name, badge: getStatusBadge(s.status), sub: `${s.cat} · PO ${s.po}`,
          metaLeft: <>Lead {s.lead}</>,
          metaRight: <span style={{ color: s.ontime < 80 ? '#dc2626' : '#475569', fontWeight: s.ontime < 80 ? 600 : 400 }}>On-time {s.ontime}%</span>,
        }),
      },
      audit: {
        title: 'Audit logs', desc: 'Immutable trail of every pharmacy action · user, time and terminal', detail: 'Log entry', searchPh: 'Search user, action or entity', primary: 'open details',
        pills: [['all', 'All', all], ...['Override', 'Controlled', 'Discrepancy', 'Adjustment', 'Refund', 'Info'].map(k => [k, k, (a: any) => a.sev === k] as [string, string, (x: any) => boolean])],
        items: auditList.map((item, idx) => ({ item, idx })), key: a => a.id, search: a => `${a.user} ${a.act} ${a.ent}`,
        row: a => ({
          key: a.id, title: a.act, badge: getSeverityBadge(a.sev), sub: `${a.time} · ${a.user}`,
          metaLeft: <span style={{ fontFamily: "'JetBrains Mono', ui-monospace, monospace", fontSize: '12px' }}>{a.ent}</span>,
          metaRight: <>Terminal {a.ip}</>,
        }),
      },
      settings: {
        title: 'Department settings', desc: 'Pharmacy policies applied across OPD, IPD, OTC and the store', detail: 'Policy', searchPh: 'Search policy', primary: 'open details',
        pills: [['all', 'All', all], ...['OPD', 'IPD', 'OTC', 'Store', 'Billing'].map(k => [k, k, (s: any) => s.scope.includes(k)] as [string, string, (x: any) => boolean])],
        items: settingsList.map((item, idx) => ({ item, idx })), key: s => s.key, search: s => s.name,
        row: s => ({
          key: s.key, title: s.name,
          badge: typeof s.value === 'boolean' ? badgeFor(s.value ? 'green' : 'gray', s.value ? 'On' : 'Off') : badgeFor('blue', String(s.value)),
          sub: s.inUse === false ? `Not in use yet · ${s.description}` : s.description, metaLeft: <>{s.scope}</>, metaRight: <>{s.by ? `Changed ${s.by}` : 'Not changed yet'}</>,
        }),
      },
      reports: {
        title: 'Reports', desc: 'Generated automatically from dispensing, billing and inventory data', detail: 'Report preview', searchPh: 'Search report', primary: 'open details',
        pills: [['all', 'All', all], ...['Today', 'This week', 'Next 90 days'].map(k => [k, k, (r: any) => r.period === k] as [string, string, (x: any) => boolean])],
        items: reportsList.map((item, idx) => ({ item, idx })), key: r => r.id, search: r => r.name,
        row: r => ({
          key: r.id, title: r.name, badge: getStatusBadge(r.status), sub: `${r.id} · ${r.period}`,
          metaLeft: <>Owner {r.owner}</>, metaRight: <>{r.gen} · {r.fmt}</>,
        }),
      },
    };
    const cfg = cfgs[activeTab];
    if (!cfg) return null;
    const pill = cfg.pills.find(pl => pl[0] === filterPill) || cfg.pills[0];
    const rows = cfg.items
      .filter(({ item }) => pill[2](item) && has(cfg.search(item)))
      .map(({ item, idx }) => cfg.row(item, cfg.key(item, idx)));
    return {
      ...cfg,
      rows,
      total: cfg.items.length,
      pillCounts: cfg.pills.map(pl => [pl[0], pl[1], cfg.items.filter(({ item }) => pl[2](item)).length] as [string, string, number]),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, filterPill, searchQuery, staffList, shiftsList, pointsList, invhList, cdmList, supsList, auditList, settingsList, reportsList]);

  const mdSelectedKey: string = ({
    staff: selectedStaffId, schedule: selectedShiftId, ops: selectedPointId, inv: selectedInvId, cd: selectedCdCode,
    supp: selectedSupKey, audit: selectedAuditId, settings: selectedSettingKey, reports: selectedReportId,
  } as Record<string, string>)[activeTab] || '';

  const mdSelect = (key: string) => {
    const setters: Record<string, (k: string) => void> = {
      staff: setSelectedStaffId, schedule: setSelectedShiftId, ops: setSelectedPointId, inv: setSelectedInvId, cd: setSelectedCdCode,
      supp: setSelectedSupKey, audit: setSelectedAuditId, settings: setSelectedSettingKey, reports: setSelectedReportId,
    };
    setters[activeTab]?.(key);
  };

  // The highlighted row and the detail panel always resolve to the same visible row
  const mdActiveKey: string | null = md ? (md.rows.find(r => r.key === mdSelectedKey)?.key ?? md.rows[0]?.key ?? null) : null;
  useEffect(() => {
    const el = detailRef.current;
    if (!el || !mdActiveKey || typeof el.animate !== 'function') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    el.animate([{ opacity: 0.55, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: 'ease-out' });
  }, [mdActiveKey, activeTab]);
  const activeStaff = activeTab === 'staff' ? staffList.find(s => s.id === mdActiveKey) || null : null;

  const runPrimaryAction = (key: string) => {
    if (activeTab === 'staff') {
      const s = staffList.find(x => x.id === key);
      if (s) handleOpenEditStaff(s);
    } else if (activeTab === 'schedule') {
      const sh = shiftsList.find(x => x.id === key);
      if (sh) handleOpenAssignShift(sh);
    } else {
      detailRef.current?.focus();
    }
  };

  const handleListKeyDown = (e: React.KeyboardEvent, fromSearch = false) => {
    if (!md) return;
    if (fromSearch && e.key === 'Escape') {
      if (searchQuery) setSearchQuery('');
      else (e.currentTarget as HTMLElement).blur();
      return;
    }
    if (e.key === 'Enter' && mdActiveKey) {
      e.preventDefault();
      runPrimaryAction(mdActiveKey);
      return;
    }
    const step: Record<string, number | 'first' | 'last'> = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 };
    if (!fromSearch) Object.assign(step, { Home: 'first', End: 'last' });
    if (!(e.key in step) || !md.rows.length) return;
    e.preventDefault();
    const idx = Math.max(0, md.rows.findIndex(r => r.key === mdActiveKey));
    const d = step[e.key];
    const next = d === 'first' ? 0 : d === 'last' ? md.rows.length - 1 : Math.min(md.rows.length - 1, Math.max(0, idx + (d as number)));
    const key = md.rows[next].key;
    mdSelect(key);
    requestAnimationFrame(() => {
      const el = document.getElementById(domId(key));
      el?.scrollIntoView({ block: 'nearest' });
      if (!fromSearch) el?.focus();
    });
  };

  // Global keyboard shortcuts (see the "?" dialog)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isAssignModalOpen || isStaffModalOpen || isMyProfileOpen || isChangePasswordOpen) return;
      const el = e.target as HTMLElement;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const digit = /^Digit(\d)$/.exec(e.code);
        if (digit && !v2) {
          const n = Number(digit[1]);
          const tab = NAV_ORDER[n === 0 ? 9 : n - 1];
          if (!tab) return;
          e.preventDefault();
          handleNav(tab);
          if (tab !== 'overview') requestAnimationFrame(() => listSearchRef.current?.focus());
          return;
        }
        const actions: Record<string, () => void> = {
          KeyL: () => handleNav('audit'),
          ...(v2 ? {} : { KeyP: () => setIsProfileOpen(v => !v) }),
          KeyN: () => { if (activeTab === 'staff') handleOpenAddStaff(); },
        };
        if (actions[e.code]) {
          e.preventDefault();
          actions[e.code]();
        }
        return;
      }
      if (typing || e.ctrlKey || e.metaKey) return;
      if (e.key === '/' && activeTab !== 'overview') {
        e.preventDefault();
        listSearchRef.current?.focus();
      } else if (e.key === '?' && !v2) {
        e.preventDefault();
        setIsShortcutsOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Current Breadcrumb Title
  const crumbTitle = useMemo(() => {
    const item = navGroups.flatMap(g => g.items).find(i => i.key === activeTab);
    return item ? item.label : 'Overview';
  }, [activeTab]);
  return {
    v2,
    user,
    role,
    logout,
    navigate,
    displayName,
    initials,
    designation,
    collapsedGroups,
    setCollapsedGroups,
    isProfileOpen,
    setIsProfileOpen,
    isMyProfileOpen,
    setIsMyProfileOpen,
    isChangePasswordOpen,
    setIsChangePasswordOpen,
    profileMenuRef,
    profileButtonRef,
    listSearchRef,
    detailRef,
    isShortcutsOpen,
    setIsShortcutsOpen,
    now,
    setNow,
    handleSignOut,
    activeTab,
    setActiveTab,
    activityScope,
    setActivityScope,
    filterPill,
    setFilterPill,
    searchQuery,
    setSearchQuery,
    drawerNote,
    setDrawerNote,
    selectedStaffId,
    setSelectedStaffId,
    selectedShiftId,
    setSelectedShiftId,
    selectedPointId,
    setSelectedPointId,
    selectedInvId,
    setSelectedInvId,
    selectedCdCode,
    setSelectedCdCode,
    selectedSupKey,
    setSelectedSupKey,
    selectedAuditId,
    setSelectedAuditId,
    selectedSettingKey,
    setSelectedSettingKey,
    selectedReportId,
    setSelectedReportId,
    metrics,
    setMetrics,
    staffList,
    setStaffList,
    shiftsList,
    setShiftsList,
    pointsList,
    setPointsList,
    invhList,
    setInvhList,
    cdmList,
    setCdmList,
    supsList,
    setSupsList,
    auditList,
    setAuditList,
    settingsList,
    setSettingsList,
    reportsList,
    setReportsList,
    isLoading,
    setIsLoading,
    isAssignModalOpen,
    setIsAssignModalOpen,
    assigningShift,
    setAssigningShift,
    selectedStaffToAssign,
    setSelectedStaffToAssign,
    shiftAssignNote,
    setShiftAssignNote,
    isStaffModalOpen,
    setIsStaffModalOpen,
    editingStaffForModal,
    setEditingStaffForModal,
    successToast,
    setSuccessToast,
    loadDashboardData,
    handleNav,
    handleOpenAssignShift,
    handleSaveShiftAssignment,
    handleOpenAddStaff,
    handleOpenEditStaff,
    handleStaffSaved,
    handleReviewPR,
    handleDispatchPO,
    discCount,
    onDutyCount,
    shiftGaps,
    stockoutCount,
    awaitingPoCount,
    navGroups,
    renderBadge,
    getStatusBadge,
    getSeverityBadge,
    badgeFor,
    md,
    mdSelectedKey,
    mdSelect,
    mdActiveKey,
    activeStaff,
    runPrimaryAction,
    handleListKeyDown,
    crumbTitle,
  };
}

export type PharmacyAdmin = ReturnType<typeof usePharmacyAdmin>;
