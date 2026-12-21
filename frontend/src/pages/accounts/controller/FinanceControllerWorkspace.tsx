// Finance Controller workspace — HMS design bible Section 19 (reference: Lab Admin, Pharmacy Admin).
// Integrity and close owner: period close and locks, payment release, bank control, statements,
// tax compliance, audit readiness and financial governance.
import { FileSignature } from 'lucide-react';
import { ApprovalLimitsRegister } from '../../../components/governance/ApprovalLimitsRegister';
import { UserRound } from 'lucide-react';
import { AuditorAccessView } from '../shared/AuditorAccessView';
import React, { useMemo } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  LayoutDashboard,
  CalendarCheck,
  CalendarRange,
  CalendarClock,
  Lock,
  Send,
  Landmark,
  FileSpreadsheet,
  FileCheck,
  ClipboardCheck,
  ShieldX,
  ShieldAlert,
  TriangleAlert,
  BookLock,
  ScrollText,
  Tags,
  Scale,
  ShieldCheck,
  RefreshCw,
  Link2,
  Users,
  CalendarDays,
} from 'lucide-react';
import { StockPostingsView } from '../shared/StockPostingsView';
import { DutySchedulingSection, StaffCredentialsSection } from '../../../components/staff/StaffRosterSections';
import { HmsShell, HmsNavGroup, HmsPageHeader, HmsKpiRow, HmsToast, useHmsToast, HmsBadge, HmsNotice, HMS } from '../../../components/hms';
import { WorkloadResponse } from '../../../services/accountsService';
import type { RoleViewKey } from '../components/AccountsStickyAppBar';
import { humanize } from '../executive/executiveData';
import { cr } from '../manager/managerData';
import { useControllerData, isBatchAwaiting, isOpenException, isReconApproved, PERIOD_LABEL } from './controllerData';
import type { ControllerViewProps } from './controllerHelpers';
import { ControllerOverviewView, ControllerMonthEndView, ControllerQuarterView, ControllerYearView, ControllerLocksView } from './ControllerCloseViews';
import {
  ControllerPaymentsView,
  ControllerBankView,
  ControllerStatementsView,
  ControllerGstView,
  ControllerAuditReadyView,
  ControllerControlsView,
  ControllerHighRiskView,
  ControllerExceptionsView,
  ControllerPoliciesView,
  ControllerAuditView,
} from './ControllerGovernanceViews';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { ExecMastersV2 } from '../executive/ExecMastersV2';
import { ctlAttention } from './ctlRules';
import { CtlShellV2 } from './CtlShellV2';

export interface FinanceControllerWorkspaceProps {
  activeRoleView?: RoleViewKey;
  onSelectRole?: (role: RoleViewKey) => void;
  workload?: WorkloadResponse['queues'] | null;
  currentTime?: Date;
  onOpenMaster?: (master: 'coa' | 'dofa' | 'audit') => void;
}

const VIEWS: Record<string, React.FC<ControllerViewProps>> = {
  stocklink: StockPostingsView,
  limits: ({ notify }) => <ApprovalLimitsRegister notify={notify} />,
  staff: ({ notify }) => <StaffCredentialsSection department="ACCOUNTS" notify={notify} />,
  scheduling: ({ notify }) => <DutySchedulingSection department="ACCOUNTS" notify={notify} />,
  overview: ControllerOverviewView,
  monthend: ControllerMonthEndView,
  quarterend: ControllerQuarterView,
  yearend: ControllerYearView,
  locks: ControllerLocksView,
  payments: ControllerPaymentsView,
  bank: ControllerBankView,
  statements: ControllerStatementsView,
  gst: ControllerGstView,
  auditready: ControllerAuditReadyView,
  controls: ControllerControlsView,
  highrisk: ControllerHighRiskView,
  exceptions: ControllerExceptionsView,
  policies: ControllerPoliciesView,
  auditors: AuditorAccessView,
  audit: ControllerAuditView,
};
// The server's dashboard links use the old screen keys; 'dashboard' maps to the overview
const ALIAS: Record<string, string> = { dashboard: 'overview' };
const MASTERS: Record<string, 'coa' | 'dofa' | 'audit'> = { coa: 'coa', dofa: 'dofa', auditchain: 'audit' };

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

export const FinanceControllerWorkspace: React.FC<FinanceControllerWorkspaceProps> = ({ onOpenMaster }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  // New look: 'masters' is a page of its own (the old look opens each master from the sidebar); home stays the overview.
  const v2 = useUiPrefs().theme === 'v2';
  const requested = searchParams.get('tab') || '';
  const activeTab = VIEWS[ALIAS[requested] || requested] || (v2 && requested === 'masters') ? ALIAS[requested] || requested : 'overview';
  const initialFilter = searchParams.get('filter') || undefined;
  const initialSelect = searchParams.get('select') || undefined;

  const data = useControllerData();
  const { toast, show, clear } = useHmsToast();

  const goTo = (tab: string, filter?: string, select?: string) => {
    if (MASTERS[tab]) {
      if (onOpenMaster) navigate({ pathname: `/accounts/${MASTERS[tab]}`, search: location.search });
      return;
    }
    const t = ALIAS[tab] || tab;
    const next: Record<string, string> = {};
    if (t !== 'overview') next.tab = t;
    if (filter) next.filter = filter;
    if (select) next.select = select;
    setSearchParams(next);
  };

  // Live figures — every number is derived from the accounts API, never typed in
  const m = useMemo(() => {
    const awaiting = data.batches.filter(isBatchAwaiting);
    const failingBatches = awaiting.filter((b) => b.checks.some((c) => !c.ok));
    const openExc = data.exceptions.filter(isOpenException);
    const unassignedExc = openExc.filter((x) => !x.owner);
    const reconOk = data.recons.filter(isReconApproved);
    const unexplained = data.recons.filter((r) => r.difference !== 0 && !isReconApproved(r));
    const frozen = data.accounts.filter((a) => a.frozen);
    const reopenReq = data.periods.filter((p) => p.status === 'reopen_requested');
    const hrAwaiting = data.highRisk.filter((h) => /awaiting/i.test(h.status));
    const ctlOpen = data.controls.filter((v) => !/closed/i.test(v.status));
    const ctlCritical = ctlOpen.filter((v) => /critical/i.test(v.severity));
    const taxReady = data.taxReturns.filter((r) => r.status === 'Ready' || r.exceptions.length > 0);
    const pbcGaps = data.auditRequests.filter((r) => /gap|missing/i.test(r.status));
    const policyChanges = data.policies.filter((p) => !!p.change_data);
    const stmtsOpen = (['pl', 'bs', 'cf'] as const).filter((k) => data.statements[k] && !data.statements[k]!.is_approved);
    const yearOpen = (data.year?.items || []).filter((x) => !/remediated|approved/i.test(x.status));
    const quarterReview = (data.quarter?.items || []).filter((x) => x.status === 'For Review');
    return { awaiting, failingBatches, openExc, unassignedExc, reconOk, unexplained, frozen, reopenReq, hrAwaiting, ctlOpen, ctlCritical, taxReady, pbcGaps, policyChanges, stmtsOpen, yearOpen, quarterReview };
  }, [data]);

  const failed = (label: string) => data.failed.includes(label);
  const me = data.monthEnd;
  const meBlockers = me?.blockers.length ?? 0;

  const navGroups: HmsNavGroup[] = [
    { label: 'Overview', items: [{ key: 'overview', label: 'Integrity overview', icon: LayoutDashboard, count: data.dash?.pending_actions.length, alert: (data.dash?.risks || []).some((r) => /critical/i.test(r.sev)) }] },
    {
      label: 'Period close',
      items: [
        { key: 'monthend', label: 'Month-end close', icon: CalendarCheck, count: meBlockers, alert: meBlockers > 0 },
        { key: 'quarterend', label: 'Quarter-end close', icon: CalendarRange, count: m.quarterReview.length },
        { key: 'yearend', label: 'Year-end close', icon: CalendarClock, count: m.yearOpen.length },
        { key: 'locks', label: 'Period locks', icon: Lock, count: m.reopenReq.length, alert: m.reopenReq.length > 0 },
      ],
    },
    {
      label: 'Treasury',
      items: [
        { key: 'payments', label: 'Payment release', icon: Send, count: m.awaiting.length, alert: m.failingBatches.length > 0 },
        { key: 'bank', label: 'Bank control', icon: Landmark, count: data.recons.length - m.reconOk.length, alert: m.unexplained.length > 0 || m.frozen.length > 0 },
      ],
    },
    { label: 'Reporting', items: [{ key: 'statements', label: 'Financial statements', icon: FileSpreadsheet, count: m.stmtsOpen.length }] },
    {
      label: 'Compliance',
      items: [
        { key: 'gst', label: 'GST compliance', icon: FileCheck, count: m.taxReady.length },
        { key: 'auditready', label: 'Audit readiness', icon: ClipboardCheck, count: m.pbcGaps.length, alert: m.pbcGaps.length > 0 },
      ],
    },
    {
      label: 'Governance',
      items: [
        { key: 'controls', label: 'Internal controls', icon: ShieldX, count: m.ctlOpen.length, alert: m.ctlCritical.length > 0 },
        { key: 'highrisk', label: 'High-risk review', icon: ShieldAlert, count: m.hrAwaiting.length },
        { key: 'exceptions', label: 'Exception governance', icon: TriangleAlert, count: m.openExc.length, alert: m.unassignedExc.length > 0 },
        { key: 'policies', label: 'Financial policies', icon: BookLock, count: m.policyChanges.length },
        { key: 'auditors', label: 'Auditor access', icon: UserRound },
      ],
    },
    { label: 'Tracking', items: [{ key: 'audit', label: 'Audit trail', icon: ScrollText }] },
    {
      label: 'Staff & roster',
      items: [
        { key: 'staff', label: 'Staff & credentials', icon: Users },
        { key: 'scheduling', label: 'Duty scheduling', icon: CalendarDays },
      ],
    },
    {
      label: 'Masters',
      items: [
        { key: 'coa', label: 'Chart of accounts', icon: Tags },
        { key: 'stocklink', label: 'Stock postings link', icon: Link2 },
        { key: 'dofa', label: 'DoFA matrix', icon: Scale },
        { key: 'limits', label: 'Approval limits', icon: FileSignature },
        { key: 'auditchain', label: 'Audit hash chain', icon: ShieldCheck },
      ],
    },
  ];

  const View = VIEWS[activeTab];
  const refresh = () => data.reload().then(() => show('Data refreshed'));
  const awaitingAmt = m.awaiting.reduce((a, b) => a + (b.total_amount || 0), 0);
  const syncChip = (
    <button type="button" style={{ ...CHIP, cursor: 'pointer' }} onClick={refresh} title="Refresh data (Alt+R)" aria-keyshortcuts="Alt+R">
      <RefreshCw size={16} />
      {data.lastSync ? `Synced ${data.lastSync.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Syncing…'}
    </button>
  );
  const notice = !data.loading && data.failed.length > 0 ? <HmsNotice tone="amber">Could not load: {data.failed.join(', ')}. Those figures show as “—” until the next refresh (Alt+R).</HmsNotice> : null;
  const content = View ? (
    <View key={`${activeTab}-${initialFilter || ''}-${initialSelect || ''}`} data={data} notify={show} onNavigateTab={goTo} initialFilter={initialFilter} initialSelect={initialSelect} />
  ) : (
    <ExecMastersV2 onOpen={(k) => goTo(k === 'audit' ? 'auditchain' : k)} />
  );

  const kpis = (
    <HmsKpiRow
      items={[
        {
          key: 'close',
          label: 'Close readiness',
          value: me ? `${me.readiness_pct}%` : null,
          loading: data.loading,
          unit: me ? me.period : undefined,
          badge: !me ? { text: 'UNAVAILABLE', tone: 'gray' } : me.readiness_pct >= 100 ? { text: 'READY', tone: 'green' } : { text: `${meBlockers} BLOCKING`, tone: 'red' },
          alert: !!me && me.readiness_pct < 100 && (me.status === 'open' || me.status === 'reopened'),
          caption: me ? `${PERIOD_LABEL[me.status] || humanize(me.status)} · target ${me.target_date}` : 'Month-end close unavailable',
          onOpen: () => goTo('monthend', meBlockers ? 'open' : undefined),
          title: 'Open the month-end close',
        },
        {
          key: 'payments',
          label: 'Payments to release',
          value: failed('Payment batches') ? null : m.awaiting.length,
          loading: data.loading,
          unit: `batches · ${cr(awaitingAmt)}`,
          badge: m.failingBatches.length ? { text: `${m.failingBatches.length} CHECKS FAIL`, tone: 'red' } : m.awaiting.length ? { text: 'RELEASE', tone: 'blue' } : { text: 'CLEAR', tone: 'green' },
          caption: failed('Payment batches') ? 'Payment batches unavailable' : m.awaiting.length ? `${m.awaiting.length - m.failingBatches.length} pass every check` : 'Nothing waiting for release',
          onOpen: () => goTo('payments', m.failingBatches.length ? 'blocked' : 'awaiting'),
          title: 'Open payment release',
        },
        {
          key: 'exceptions',
          label: 'Open exceptions',
          value: failed('Exceptions') ? null : m.openExc.length,
          loading: data.loading,
          unit: cr(m.openExc.reduce((a, x) => a + (x.amt || 0), 0)),
          badge: m.unassignedExc.length ? { text: `${m.unassignedExc.length} UNASSIGNED`, tone: 'red' } : m.openExc.length ? { text: 'OWNED', tone: 'amber' } : { text: 'CLEAR', tone: 'green' },
          alert: m.unassignedExc.length > 0,
          caption: failed('Exceptions') ? 'Exceptions unavailable' : `${m.ctlOpen.length} control violation${m.ctlOpen.length === 1 ? '' : 's'} open`,
          captionTone: m.ctlCritical.length ? 'amber' : 'muted',
          onOpen: () => goTo('exceptions', m.unassignedExc.length ? 'unassigned' : 'open'),
          title: 'Open exception governance',
        },
        {
          key: 'bank',
          label: 'Reconciliations approved',
          value: failed('Reconciliations') ? null : `${m.reconOk.length}/${data.recons.length}`,
          loading: data.loading,
          unit: 'bank accounts',
          badge: m.unexplained.length ? { text: 'DIFFERENCES', tone: 'red' } : data.recons.length && m.reconOk.length === data.recons.length ? { text: 'ALL APPROVED', tone: 'green' } : { text: 'TO APPROVE', tone: 'amber' },
          caption: data.recons.length ? (m.frozen.length ? `${m.frozen.length} account${m.frozen.length === 1 ? '' : 's'} frozen` : 'No accounts frozen') : 'No reconciliations submitted',
          captionTone: m.frozen.length ? 'amber' : 'muted',
          onOpen: () => goTo('bank', m.reconOk.length < data.recons.length ? 'open' : undefined),
          title: 'Open bank control',
        },
      ]}
    />
  );

  if (v2) {
    return (
      <CtlShellV2
        activeTab={activeTab}
        todo={{
          overview: { count: data.dash?.pending_actions.length, alert: (data.dash?.risks || []).some((r) => /critical/i.test(r.sev)) },
          monthend: { count: meBlockers, alert: meBlockers > 0 },
          quarterend: { count: m.quarterReview.length },
          yearend: { count: m.yearOpen.length },
          locks: { count: m.reopenReq.length, alert: m.reopenReq.length > 0 },
          payments: { count: m.awaiting.length, alert: m.failingBatches.length > 0 },
          bank: { count: data.recons.length - m.reconOk.length, alert: m.unexplained.length > 0 || m.frozen.length > 0 },
          statements: { count: m.stmtsOpen.length },
          gst: { count: m.taxReady.length },
          auditready: { count: m.pbcGaps.length, alert: m.pbcGaps.length > 0 },
          controls: { count: m.ctlOpen.length, alert: m.ctlCritical.length > 0 },
          highrisk: { count: m.hrAwaiting.length },
          exceptions: { count: m.openExc.length, alert: m.unassignedExc.length > 0 },
          policies: { count: m.policyChanges.length },
        }}
        attention={ctlAttention({
          closeBlockers: meBlockers, failingBatches: m.failingBatches.length, unexplained: m.unexplained.length, criticalControls: m.ctlCritical.length,
          frozen: m.frozen.length, reopenRequests: m.reopenReq.length, unassigned: m.unassignedExc.length, pbcGaps: m.pbcGaps.length,
        })}
        goTo={goTo}
        onMonthEnd={() => goTo('monthend')}
        syncChip={syncChip}
        department={{ name: 'Accounts & Finance', scope: 'Central financial control', roleBadge: 'CONTROLLER', roleName: 'Finance Controller', responsibility: 'Integrity & close · Level 4' }}
        altShortcuts={{ KeyM: () => goTo('monthend'), KeyL: () => goTo('payments'), KeyR: refresh }}
        kpis={kpis}
      >
        <HmsToast toast={toast} onClose={clear} />
        {notice}
        {content}
      </CtlShellV2>
    );
  }

  return (
    <HmsShell
      navLabel="Finance controller navigation"
      navGroups={navGroups}
      activeKey={activeTab}
      onNavigate={goTo}
      department={{ name: 'Accounts & Finance', scope: 'Central financial control', roleBadge: 'CONTROLLER', roleName: 'Finance Controller', responsibility: 'Integrity & close · Level 4' }}
      roleLabel="Finance Controller"
      crumb="Accounts & Finance · Controller"
      crumbChip={
        <span style={{ marginLeft: '8px' }}>
          <HmsBadge tone="green" dot>
            Live
          </HmsBadge>
        </span>
      }
      statusChips={<>{syncChip}</>}
      altShortcuts={{ KeyM: () => goTo('monthend'), KeyL: () => goTo('payments'), KeyR: refresh }}
      shortcutHelp={[
        ['Alt+M  ·  Alt+L', 'Month-end close · Payment release'],
        ['Alt+R', 'Refresh data'],
      ]}
    >
      <HmsToast toast={toast} onClose={clear} />

      <HmsPageHeader
        title="Finance Controller Workspace"
        description="Close the books, release payments, approve reconciliations and statements, and keep compliance, audit and controls clean."
        actions={[
          { label: 'Payment release', icon: Send, onClick: () => goTo('payments'), shortcutKey: 'L' },
          { label: 'Month-end close', icon: CalendarCheck, onClick: () => goTo('monthend'), primary: true, shortcutKey: 'M' },
        ]}
      />

      {kpis}

      {notice}

      {content}
    </HmsShell>
  );
};

export default FinanceControllerWorkspace;
