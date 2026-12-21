// Billing · Cashier desk workspace (HMS design bible, Section 19).
// Billing queue and patient accounts, today's OPD visits from the front desk, receipts & invoices, the cashier's requests
// and the counter shift. Every figure comes from the live billing API.
// 23 Nov 2026 (discharge redesign): "Discharges to settle" sits on this desk (Counter group), not under Other desks.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ListOrdered, Stethoscope, Receipt, ClipboardList, Store, BedDouble, ShieldCheck, Activity, RefreshCw, UserPlus, Scale, ArrowLeft, LogOut, Banknote, ArrowDownToLine } from 'lucide-react';
import { HmsShell, HmsNavGroup, HmsPageHeader, HmsKpiRow, HmsToast, useHmsToast, HmsBadge, HmsNotice, HmsButton, HmsCountChips, HMS } from '../../../components/hms';
import { billingService, counterMode } from '../../../services/billingService';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { BillingDeskTabs } from '../BillingDeskTabs';
import { BillingAttention } from '../BillingAttention';
import type { AttentionItem } from '../BillingAttention';
import { BILL_STAGES, STAGE_VIEW, invoiceStage, nextToCollect, stageOfView } from '../billRules';
import type { BillStage } from '../billRules';
import { useAuth } from '../../../context/AuthContext';
import { useCurrency } from '../../../config/currency';
import { useCashierDeskData, STALE_SHIFT_HOURS, fmtTime, fmtWait, shiftAgeHours } from './cashierDeskData';
import { CashierQueueView } from './CashierQueueView';
import { CashierOpdView } from './CashierOpdView';
import { CashierReceiptsView } from './CashierReceiptsView';
import { CashierRequestsView } from './CashierRequestsView';
import { CashierShiftView } from './CashierShiftView';
import { CashierWalkinModal } from './CashierWalkinModal';
import { CashierPaymentModal, CashierPayTarget, CashierSettlement, CashierSettlementModal } from './CashierPaymentModal';
import { IpdAdmissionsView } from '../ipd/IpdAdmissionsView';
import { inDischarge, useIpdTpaData } from '../ipd/ipdTpaData';
import { moduleOn } from '../../../components/onboarding/useHospitalBrand';

const TABS = ['queue', 'discharge', 'opd', 'receipts', 'requests', 'shift'] as const;
type Tab = (typeof TABS)[number];
// Old screen paths keep working
const PATH_TAB: Record<string, Tab> = { queue: 'queue', receipts: 'receipts', shift: 'shift', counter: 'shift', requests: 'requests', opd: 'opd', discharge: 'discharge' };
const DISCHARGE_POLL_MS = 30000;

// New look (docs/HEALTHRAY_GAP.md section 17): a short menu, stage chips over the bills, Collect as the main button
const V2_SECTIONS = ['queue', 'discharge', 'opd', 'shift'] as const;
type Section = (typeof V2_SECTIONS)[number];
const V2_PARENT: Record<string, Section> = { receipts: 'queue', requests: 'queue' };
const V2_TITLE: Record<Section, string> = { queue: 'Bills', discharge: 'Discharges to settle', opd: 'OPD visits', shift: 'Counter shift' };
/** The pill a list opens on, so its stage chip lights when nothing was picked. */
const DEFAULT_PILL: Record<string, string> = { queue: 'all', requests: 'all' };

/** The discharge settlement on the cashier's own desk: the same view as the IPD & TPA desk, its data loaded only here. */
const CashierDischarges: React.FC<{
  notify: (message: string, tone?: 'success' | 'error') => void;
  initialFilter?: string;
  initialSelect?: string;
  canOverride: boolean;
  shiftOpen: boolean;
  onStartPreAuth: () => void;
}> = ({ notify, initialFilter, initialSelect, canOverride, shiftOpen, onStartPreAuth }) => {
  const data = useIpdTpaData();
  return (
    <IpdAdmissionsView mode="discharge" data={data} notify={notify} initialFilter={initialFilter} initialSelect={initialSelect}
      onStartPreAuth={onStartPreAuth} canOverride={canOverride} shiftOpen={shiftOpen} />
  );
};
const SUPERVISOR_ROLES = ['BILLING_SUPERVISOR', 'BILLING_ADMIN', 'BILLING_MANAGER', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'];
const ADMIN_ROLES = ['BILLING_ADMIN', 'DEPARTMENT_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'];

const CHIP: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  height: '40px',
  padding: '0 12px',
  border: `1px solid ${HMS.border}`,
  borderRadius: '10px',
  fontSize: '13px',
  color: HMS.label,
  background: '#ffffff',
  whiteSpace: 'nowrap',
};

export const CashierDeskWorkspace: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, role } = useAuth();
  const { format } = useCurrency();
  const pathTab = PATH_TAB[pathname.replace(/^\/billing\/?/, '').split('/')[0]];
  const requested = searchParams.get('tab') as Tab | null;
  const activeTab: Tab = requested && TABS.includes(requested) ? requested : pathTab || 'queue';
  const initialFilter = searchParams.get('filter') || undefined;
  const initialSelect = searchParams.get('select') || undefined;

  const data = useCashierDeskData(user?.id);
  const { toast, show, clear } = useHmsToast();
  const [assist, setAssist] = useState(() => counterMode.get());
  const [walkin, setWalkin] = useState(false);
  const [walkinPay, setWalkinPay] = useState<{ target: CashierPayTarget; name: string; uhid: string } | null>(null);
  const [walkinDone, setWalkinDone] = useState<CashierSettlement | null>(null);
  const [closeRequest, setCloseRequest] = useState(false);
  // F8 (14 Dec 2026): the header counter chip runs the counter from any page (new look): open it when closed, a menu when open
  const [shiftAction, setShiftAction] = useState<'open' | 'pickup' | null>(null);
  const [chipMenu, setChipMenu] = useState(false);
  const chipRef = useRef<HTMLSpanElement>(null);
  const v2 = useUiPrefs().theme === 'v2';
  const [press, setPress] = useState(0);   // a second press of Collect opens the next patient again
  // new look: Part-paid and Paid count today's invoices (the list those chips open), read again on every move
  const [todayBills, setTodayBills] = useState<{ status: string }[] | null>(null);
  const where = searchParams.toString();
  useEffect(() => {
    if (!v2) return;
    let live = true;
    billingService.getInvoices({ start_date: new Date().toLocaleDateString('en-CA') })
      .then((list) => live && setTodayBills(list || [])).catch(() => live && setTodayBills(null));
    return () => { live = false; };
  }, [v2, where]);
  // discharges the ward has started that wait for this desk (the hand-off signal from the ward), refreshed on its own
  const [discharges, setDischarges] = useState<{ total: number; ready: number } | null>(null);
  useEffect(() => {
    if (!moduleOn('IPD')) return;
    let live = true;
    const load = () => billingService.getIpdAdmissionsOverview().then((o) => {
      if (!live) return;
      const list = (o.admissions || []).filter(inDischarge);
      setDischarges({ total: list.length, ready: list.filter((a) => a.status === 'MEDICALLY_DISCHARGED').length });
    }).catch(() => undefined);
    void load();
    const t = window.setInterval(load, DISCHARGE_POLL_MS);
    return () => { live = false; window.clearInterval(t); };
  }, []);

  const goTo = (tab: string, filter?: string, select?: string) => {
    if (tab === 'ipd') return navigate(select ? `/billing/ipd?select=${encodeURIComponent(select)}` : '/billing/ipd');
    if (tab === 'supervisor') return navigate('/billing/supervisor');
    if (tab === 'admin') return navigate('/billing/admin');
    const next: Record<string, string> = {};
    if (tab !== 'queue') next.tab = tab;
    if (filter) next.filter = filter;
    if (select) next.select = select;
    if (pathname !== '/billing' && pathname !== '/billing/') navigate({ pathname: '/billing', search: new URLSearchParams(next).toString() });
    else setSearchParams(next);
  };

  const k = data.dashboard?.kpis;
  const shift = data.dashboard?.shift;
  const shiftOpen = !!shift?.has_active_shift;
  const counterCode = shift?.counter_code || undefined;

  // Live figures — derived from the dashboard, queue, OPD visits and requests
  const m = useMemo(() => {
    const visits = data.visits;
    const toCollect = visits.filter((v) => v.billing.state === 'TO_COLLECT' || v.billing.state === 'DRAFT');
    const deskPaid = visits.filter((v) => v.billing.state === 'PAID_AT_DESK');
    const unpaidVisits = visits.filter((v) => v.billing.state === 'BILLED');
    const pending = data.requests.filter((r) => r.status === 'PENDING');
    const payable = data.requests.filter((r) => r.payable);
    const tenders = data.dashboard?.collections_by_tender || {};
    const ageH = shiftAgeHours(shift?.started_at, data.lastSync ? data.lastSync.getTime() : 0);
    return { visits, toCollect, deskPaid, unpaidVisits, pending, payable, tenders, ageH, stale: shiftOpen && ageH !== null && ageH > STALE_SHIFT_HOURS };
  }, [data.visits, data.requests, data.dashboard, data.lastSync, shift, shiftOpen]);

  const isSupervisor = SUPERVISOR_ROLES.includes(String(role));
  const isAdmin = ADMIN_ROLES.includes(String(role));
  const failed = (label: string) => data.failed.includes(label);

  const navGroups: HmsNavGroup[] = [
    {
      label: 'Counter',
      items: [
        { key: 'queue', label: 'Billing queue', icon: ListOrdered, count: data.queue?.total_patients, alert: (data.queue?.stat_count || 0) > 0 },
        { key: 'discharge', label: 'Discharges to settle', icon: LogOut, count: discharges?.total || undefined, alert: (discharges?.ready || 0) > 0, module: 'IPD' },
        { key: 'opd', label: 'OPD visits', icon: Stethoscope, count: m.toCollect.length || undefined, alert: m.unpaidVisits.length > 0 },
      ],
    },
    {
      label: 'Records',
      items: [
        { key: 'receipts', label: 'Receipts & invoices', icon: Receipt, count: k?.unpaid_invoices || undefined },
        { key: 'requests', label: 'My requests', icon: ClipboardList, count: m.pending.length + m.payable.length || undefined, alert: m.payable.length > 0 },
      ],
    },
    { label: 'Shift', items: [{ key: 'shift', label: 'Counter shift', icon: Store, alert: !shiftOpen || m.stale }] },
    {
      label: 'Other desks',
      items: [
        { key: 'ipd', label: 'IPD & TPA desk', icon: BedDouble, module: 'IPD' },
        ...(isSupervisor ? [{ key: 'supervisor', label: 'Supervisor oversight', icon: ShieldCheck }] : []),
        ...(isAdmin ? [{ key: 'admin', label: 'Billing admin', icon: Activity }] : []),
      ],
    },
  ];

  const refresh = () => data.reload().then(() => show('Data refreshed'));
  const parent: Section = V2_PARENT[activeTab] || (activeTab as Section);
  const stageCount = (k: BillStage) => (k === 'due' ? data.queue?.rows.length || 0
    : k === 'refund' ? data.requests.length : (todayBills || []).filter((i) => invoiceStage(i.status) === k).length);
  const collect = () => {
    if (!shiftOpen) {
      show('Open your counter shift to take money', 'error');
      return goTo('shift');
    }
    const next = nextToCollect(data.queue?.rows || []);
    if (!next) return show('Nobody is waiting to be billed', 'error');
    setPress((n) => n + 1);
    goTo('queue', undefined, next.uhid);
  };
  // new look: warnings live in the header's attention tray instead of stacked banners (counter closed: the counter chip)
  const attention: AttentionItem[] = [
    ...(data.assistEnded && !assist ? [{ key: 'assist', tone: 'amber' as const, text: `Counter mode ended: ${data.assistEnded}` }] : []),
    ...(!data.loading && data.failed.length > 0 ? [{ key: 'failed', tone: 'amber' as const, text: `Could not load: ${data.failed.join(', ')}. Those figures show as “—” until the next refresh.`, action: { label: 'Refresh', onClick: refresh } }] : []),
    ...(discharges && discharges.ready > 0 ? [{ key: 'discharge', tone: 'blue' as const, text: `The ward is discharging ${discharges.ready} patient${discharges.ready === 1 ? '' : 's'}: settle the bill under Discharges to settle.`, action: { label: 'Open', onClick: () => goTo('discharge') } }] : []),
  ];
  const v2Nav: HmsNavGroup[] = [
    {
      label: 'Billing',
      items: [
        { key: 'queue', label: 'Bills: queue, receipts and refunds', icon: ListOrdered, count: data.queue?.total_patients || undefined, alert: (data.queue?.stat_count || 0) > 0 || m.payable.length > 0 },
        { key: 'discharge', label: 'Discharges to settle', icon: LogOut, count: discharges?.total || undefined, alert: (discharges?.ready || 0) > 0, module: 'IPD' },
        { key: 'opd', label: 'OPD visits', icon: Stethoscope, count: m.toCollect.length || undefined, alert: m.unpaidVisits.length > 0 },
        { key: 'shift', label: 'Counter shift', icon: Store, alert: !shiftOpen || m.stale },
      ],
    },
  ];
  const backToSupervisor = async () => {
    await billingService.exitCounterMode();
    setAssist(null);
    navigate('/billing/supervisor');
  };
  const startClosing = () => {
    if (!shiftOpen) return show('No open shift to close', 'error');
    setCloseRequest(true);
    goTo('shift');
  };
  const chipClick = () => {
    if (!v2) return goTo('shift');
    if (shiftOpen) return setChipMenu((o) => !o);
    setShiftAction('open');
    goTo('shift');
  };
  useEffect(() => {
    if (!chipMenu) return;
    const away = (e: MouseEvent) => { if (!chipRef.current?.contains(e.target as Node)) setChipMenu(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [chipMenu]);

  const tenderCaption = Object.entries(m.tenders)
    .filter(([, v]) => Number(v) > 0)
    .map(([t, v]) => `${t.charAt(0) + t.slice(1).toLowerCase()} ${format(Number(v))}`)
    .join(' · ');
  const key = `${activeTab}-${initialFilter || ''}-${initialSelect || ''}-${press}`;

  return (
    <HmsShell
      navLabel="Cashier navigation"
      navGroups={v2 ? v2Nav : navGroups}
      activeKey={v2 ? parent : activeTab}
      onNavigate={(t) => goTo(t)}
      department={{ name: 'Patient Billing', scope: shift?.counter_name || 'OPD · Lab · Pharmacy counter', roleBadge: 'CASHIER', roleName: 'Billing Cashier', responsibility: 'Counter billing & collections' }}
      roleLabel="Cashier"
      crumb="Billing · Cashier"
      crumbChip={
        <span style={{ marginLeft: '8px' }}>
          <HmsBadge tone="green" dot>
            Live
          </HmsBadge>
        </span>
      }
      statusChips={
        <>
          {v2 && <BillingAttention items={attention} />}
          <span ref={chipRef} style={{ position: 'relative', display: 'inline-flex' }}>
            <button
              type="button"
              style={{ ...CHIP, cursor: 'pointer', color: shiftOpen && !m.stale ? HMS.label : '#b45309', borderColor: shiftOpen && !m.stale ? HMS.border : '#fde68a', background: shiftOpen && !m.stale ? '#ffffff' : '#fffbeb' }}
              onClick={chipClick}
              title={v2 ? (shiftOpen ? 'Counter actions' : 'Open your counter') : 'Open counter shift'}
              aria-haspopup={v2 && shiftOpen ? 'menu' : undefined}
              aria-expanded={v2 && shiftOpen ? chipMenu : undefined}
            >
              <Store size={16} />
              {!shift ? 'Counter —' : shiftOpen ? `${shift.counter_code} · drawer ${format(shift.expected_cash_in_drawer)}` : v2 ? 'Counter closed · Open' : 'Counter closed'}
            </button>
            {chipMenu && shiftOpen && (
              <div
                role="menu"
                aria-label="Counter actions"
                onKeyDown={(e) => {
                  if (e.key === 'Escape') return setChipMenu(false);
                  if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
                  e.preventDefault();
                  const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
                  const i = items.indexOf(document.activeElement as HTMLElement);
                  items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
                }}
                style={{ position: 'absolute', top: 'calc(100% + 6px)', right: 0, width: '260px', background: '#ffffff', border: `1px solid ${HMS.border}`, borderRadius: '10px', boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)', zIndex: 100, overflow: 'hidden' }}
              >
                <div style={{ padding: '10px 14px', borderBottom: `1px solid ${HMS.border}`, fontSize: '12px', color: HMS.textSecondary }}>
                  <strong style={{ color: HMS.label }}>{shift?.counter_code}{shift?.counter_name ? ` · ${shift.counter_name}` : ''}</strong>
                  {shift?.started_at ? ` · opened ${fmtTime(shift.started_at)}` : ''}
                </div>
                {[
                  { label: 'Submit closing', icon: Scale, run: startClosing },
                  { label: 'Request pickup', icon: ArrowDownToLine, run: () => { setShiftAction('pickup'); goTo('shift'); } },
                  { label: 'View shift register', icon: ListOrdered, run: () => goTo('shift') },
                ].map(({ label, icon: Icon, run }) => (
                  <button key={label} type="button" role="menuitem" onClick={() => { setChipMenu(false); run(); }} style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%', padding: '10px 14px', border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '14px', color: HMS.label, textAlign: 'left' }}>
                    <Icon size={16} />
                    {label}
                  </button>
                ))}
              </div>
            )}
          </span>
          <button type="button" style={{ ...CHIP, cursor: 'pointer' }} onClick={refresh} title="Refresh data (Alt+R)" aria-keyshortcuts="Alt+R">
            <RefreshCw size={16} />
            {data.lastSync ? `Synced ${data.lastSync.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Syncing…'}
          </button>
        </>
      }
      altShortcuts={{ KeyW: () => setWalkin(true), KeyC: startClosing, KeyR: refresh, ...(v2 ? { KeyN: collect } : {}) }}
      shortcutHelp={[
        ['Alt+W', 'Walk-in bill'],
        ['Alt+C', 'Submit counter closing'],
        ['Alt+R', 'Refresh data'],
        ...(v2 ? [['Alt+N', 'Collect'] as [string, string]] : []),
      ]}
    >
      <HmsToast toast={toast} onClose={clear} />
      {v2 && <BillingDeskTabs current="desk:cashier" role={role} onOpen={(d) => (assist && d.key === 'desk:supervisor' ? backToSupervisor() : navigate(d.path))} />}

      {assist && (
        <HmsNotice
          tone="amber"
          action={
            <HmsButton size="sm" icon={ArrowLeft} onClick={backToSupervisor}>
              Back to supervisor
            </HmsButton>
          }
        >
          <strong>{assist.banner}</strong> — actions post to this counter as “assisted by {assist.supervisor_name}”. Requests you raise here go to the Billing Admin.
        </HmsNotice>
      )}
      {!v2 && data.assistEnded && !assist && <HmsNotice tone="amber">Counter mode ended: {data.assistEnded}</HmsNotice>}

      <HmsPageHeader
        title={v2 ? V2_TITLE[parent] : 'Billing Cashier Workspace'}
        description="Bill and collect for OPD, lab, pharmacy and radiology; follow today’s front-desk visits; reprint, void and refund; run and close the counter."
        actions={v2 ? [
          { label: 'Walk-in bill', icon: UserPlus, onClick: () => setWalkin(true), shortcutKey: 'W' },
          { label: 'Collect', icon: Banknote, onClick: collect, primary: true, shortcutKey: 'N' },
        ] : [
          { label: shiftOpen ? 'Submit closing' : 'Open counter', icon: Scale, onClick: shiftOpen ? startClosing : () => goTo('shift'), shortcutKey: 'C' },
          { label: 'Walk-in bill', icon: UserPlus, onClick: () => setWalkin(true), primary: true, shortcutKey: 'W' },
        ]}
      />

      {!v2 && (<HmsKpiRow
        items={[
          {
            key: 'collected',
            label: 'Collected this shift',
            value: shift ? format(shift.total_collected) : null,
            loading: data.loading,
            badge: !shift ? { text: 'UNAVAILABLE', tone: 'gray' } : shiftOpen ? (m.stale ? { text: 'CLOSE SHIFT', tone: 'amber' } : { text: 'OPEN', tone: 'green' }) : { text: 'CLOSED', tone: 'amber' },
            caption: shift ? (shiftOpen ? tenderCaption || `${shift.transactions || 0} transactions` : 'Open the counter to bill') : 'Shift unavailable',
            captionTone: m.stale || !shiftOpen ? 'amber' : 'muted',
            onOpen: () => goTo('shift'),
            title: 'Open counter shift',
          },
          {
            key: 'queue',
            label: 'Waiting to be billed',
            value: k ? k.pending_queue_patients : null,
            loading: data.loading,
            unit: k ? `patients · ${format(k.pending_queue_amount)}` : undefined,
            badge: k?.pending_queue_stat ? { text: `${k.pending_queue_stat} STAT`, tone: 'red' } : k?.pending_queue_patients ? { text: 'WAITING', tone: 'blue' } : { text: 'CLEAR', tone: 'green' },
            alert: (k?.pending_queue_stat || 0) > 0,
            caption: k ? (k.pending_queue_patients ? `Oldest waiting ${fmtWait(k.oldest_wait_minutes)}` : 'Nobody waiting') : 'Dashboard unavailable',
            onOpen: () => goTo('queue', k?.pending_queue_stat ? 'stat' : undefined),
            title: 'Open the billing queue',
          },
          {
            key: 'opd',
            label: 'OPD fees to collect',
            value: failed('OPD visits') ? null : m.toCollect.length,
            loading: data.loading,
            unit: `of ${m.visits.length} visits today`,
            badge: m.unpaidVisits.length ? { text: `${m.unpaidVisits.length} UNPAID`, tone: 'red' } : m.toCollect.length ? { text: 'COLLECT', tone: 'amber' } : { text: 'CLEAR', tone: 'green' },
            caption: m.visits.length ? `${m.deskPaid.length} paid at the front desk` : 'No front-desk visits yet today',
            onOpen: () => goTo('opd', m.toCollect.length ? 'collect' : undefined),
            title: 'Open today’s OPD visits',
          },
          {
            key: 'unpaid',
            label: 'Unpaid invoices',
            value: k ? k.unpaid_invoices : null,
            loading: data.loading,
            unit: k ? format(k.unpaid_balance) : undefined,
            badge: m.payable.length ? { text: `${m.payable.length} REFUND TO PAY`, tone: 'amber' } : k?.unpaid_invoices ? { text: 'FOLLOW UP', tone: 'amber' } : { text: 'CLEAR', tone: 'green' },
            caption: m.pending.length ? `${m.pending.length} request${m.pending.length === 1 ? '' : 's'} with the supervisor` : 'No requests waiting',
            onOpen: () => (m.payable.length ? goTo('requests', 'pay') : goTo('receipts', 'UNPAID')),
            title: 'Open unpaid invoices',
          },
        ]}
      />)}

      {!v2 && !data.loading && data.failed.length > 0 && <HmsNotice tone="amber">Could not load: {data.failed.join(', ')}. Those figures show as “—” until the next refresh (Alt+R).</HmsNotice>}
      {!v2 && shift && !shiftOpen && activeTab !== 'shift' && (
        <HmsNotice
          tone="amber"
          action={
            <HmsButton size="sm" icon={Store} onClick={() => goTo('shift')}>
              Open counter
            </HmsButton>
          }
        >
          Your counter is closed. Billing, payments and deposits stay read-only until you open a shift.
        </HmsNotice>
      )}

      {!v2 && discharges && discharges.ready > 0 && activeTab !== 'discharge' && (
        <HmsNotice
          tone="blue"
          action={
            <HmsButton size="sm" icon={LogOut} onClick={() => goTo('discharge')}>
              Open
            </HmsButton>
          }
        >
          The ward is discharging {discharges.ready} patient{discharges.ready === 1 ? '' : 's'}: settle the bill under Discharges to settle.
        </HmsNotice>
      )}

      {v2 && parent === 'queue' && (
        <HmsCountChips label="Billing stages" value={stageOfView(activeTab, initialFilter || DEFAULT_PILL[activeTab])} onChange={(k) => goTo(...STAGE_VIEW[k as BillStage])}
          items={BILL_STAGES.map((st) => ({ key: st.key, label: st.label, count: stageCount(st.key), state: st.state }))} />
      )}

      {activeTab === 'discharge' && (
        <CashierDischarges key={key} notify={show} initialFilter={initialFilter} initialSelect={initialSelect} canOverride={isSupervisor} shiftOpen={shiftOpen}
          onStartPreAuth={() => navigate('/billing/ipd?tab=preauth&from=cashier')} />
      )}
      {activeTab === 'queue' && <CashierQueueView key={key} data={data} notify={show} initialFilter={initialFilter} initialSelect={initialSelect} shiftOpen={shiftOpen} counterCode={counterCode} onOpenIpd={(adm, uhid) => navigate(`/billing/ipd?${new URLSearchParams({ ...(adm ? { select: adm } : {}), from: 'cashier', ...(uhid ? { back: uhid } : {}) })}`)} />}
      {activeTab === 'opd' && <CashierOpdView key={key} data={data} initialFilter={initialFilter} initialSelect={initialSelect} onOpenAccount={(uhid) => goTo('queue', undefined, uhid)} />}
      {activeTab === 'receipts' && <CashierReceiptsView key={key} notify={show} initialFilter={initialFilter} initialSelect={initialSelect} onChanged={() => data.reload()} />}
      {activeTab === 'requests' && <CashierRequestsView key={key} data={data} notify={show} initialFilter={initialFilter} initialSelect={initialSelect} shiftOpen={shiftOpen} />}
      {activeTab === 'shift' && <CashierShiftView key={activeTab} notify={show} onChanged={() => data.reload()} closeRequest={closeRequest} onCloseConsumed={() => setCloseRequest(false)} actionRequest={shiftAction} onActionConsumed={() => setShiftAction(null)} initialFilter={initialFilter} />}

      {walkin && (
        <CashierWalkinModal
          shiftOpen={shiftOpen}
          onClose={() => setWalkin(false)}
          onCollect={(target, name, uhid) => {
            setWalkin(false);
            setWalkinPay({ target, name, uhid });
          }}
        />
      )}
      {walkinPay && (
        <CashierPaymentModal
          target={walkinPay.target}
          patientName={walkinPay.name}
          uhid={walkinPay.uhid}
          depositBalance={0}
          counterCode={counterCode}
          onClose={() => setWalkinPay(null)}
          onSettled={(r) => {
            setWalkinPay(null);
            setWalkinDone(r);
            data.reload();
          }}
        />
      )}
      {walkinDone && <CashierSettlementModal result={walkinDone} onDone={() => setWalkinDone(null)} />}
    </HmsShell>
  );
};

export default CashierDeskWorkspace;
