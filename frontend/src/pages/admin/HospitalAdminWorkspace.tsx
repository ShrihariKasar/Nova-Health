// Hospital Admin workspace — HMS design bible Section 19 (reference: Lab Admin, pages/lab/admin/).
// The old top tabs (Executive Overview · Hospital Setup · System Setup) are now sidebar sections, and the
// sidebar lists only the admin's own work. Every figure comes from the server; nothing is typed in.
import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  Building2,
  Layers,
  LayoutGrid,
  Users,
  Sparkles,
  Shield,
  Bell,
  ScrollText,
  RefreshCw,
  KeyRound,
  UserPlus,
  Inbox,
  Scale,
  IndianRupee,
  BarChart3,
} from 'lucide-react';
import { HMS, HmsShell, HmsNotice, HmsNavGroup, HmsPageHeader, HmsKpiRow, HmsBadge, HmsToast, useHmsToast } from '../../components/hms';
import { useCurrency } from '../../config/currency';
import { hospitalAdminService, AdminOverview } from '../../services/hospitalAdminService';
import { AdminOverviewView } from './views/AdminOverviewView';
import { AdminAuditTrailView } from './views/AdminAuditTrailView';
import { AdminCampusView } from './views/AdminCampusView';
import { AdminFinanceView, AdminReportsView } from './views/AdminFinanceReportsView';
import { AdminSetupFrame } from './views/AdminSetupFrame';
import { AdminStaffView } from './views/AdminStaffView';
import { AdminInventoryPermissionsView } from './views/AdminInventoryPermissionsView';
import { AdminJoiningRequestsView } from './views/AdminJoiningRequestsView';
import { AdminApprovalsView } from './views/AdminApprovalsView';
import { AdminDepartmentsView } from './views/AdminDepartmentsView';
import { AdminStaffBoardView } from './views/AdminStaffBoardView';
import { AdminAuthorityView } from './views/AdminAuthorityView';
import { ApprovalLimitsRegister } from '../../components/governance/ApprovalLimitsRegister';
import { approvalsService } from '../../services/hospitalAdminService';
import { ProfileSection } from './setup/organization/ProfileSection';
import { ClientProfileTab } from '../setup/ClientProfileTab';
import { LicenceAlerts } from '../setup/LicenceAlerts';
import { ClientOr } from '../setup/ClientOr';
import { OnboardingProgressSection } from './setup/organization/OnboardingProgressSection';
import { ClientOnboardingTab } from '../setup/ClientOnboardingTab';
import { ModulesPanel } from '../setup/ModulesPanel';
import { SystemSetup } from './setup/SystemSetup';
import api from '../../services/api';
import { instanceInfo } from '../../services/signInService';
import { campusService } from '../../services/campusService';
import { staffRosterService } from '../../services/staffRosterService';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { T } from '../../styles/tokens';
import { HaShellV2 } from './HaShellV2';
import { HaTodayV2 } from './HaTodayV2';
import { HaOnboardingDemoV2 } from './HaOnboardingDemoV2';
import './haLegacyV2.css';
import { haAttention, haMainAction, haTag, haTodoFromRows, haWorkRows } from './haRules';
import type { HaWorkCounts, HaWorkSource } from './haRules';

const TABS = ['overview', 'approvals', 'limits', 'finance', 'reports', 'accounts', 'access', 'invperm', 'joining', 'onboarding', 'profile', 'campus', 'departments', 'staff', 'messaging', 'audit'] as const;
type Tab = (typeof TABS)[number];

const ONBOARDING_TAB: Record<string, Tab> = {
  profile: 'profile',
  infrastructure: 'campus',
  departments: 'departments',
  staff: 'staff',
  onboarding: 'onboarding',
};

const DEPARTMENT = { name: 'Hospital Administration', scope: 'All departments · Main campus', roleBadge: 'ADMIN', roleName: 'Hospital Admin', responsibility: 'Hospital-wide oversight' };

/** New look: the setup counts behind Home's work table (joining, licences, Fire NOC, beds not in a ward). */
type SetupCounts = Pick<HaWorkCounts, 'joiningPending' | 'licencesExpired' | 'licencesExpiring' | 'fireNocNotApproved' | 'bedsNotInWard'> & { notLoaded: HaWorkSource[] };

export const HospitalAdminWorkspace: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('tab') as Tab | null;
  const activeTab: Tab = requested && (TABS as readonly string[]).includes(requested) ? requested : 'overview';
  const initialFilter = searchParams.get('filter') || undefined;
  const { format: money } = useCurrency();
  const { toast, show, clear } = useHmsToast();

  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const v2 = useUiPrefs().theme === 'v2';
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [syncKey, setSyncKey] = useState(0);   // new look: the Synced chip also reloads the open page's list

  const fetchOverview = useCallback(
    () =>
      hospitalAdminService
        .getOverview()
        .then((d) => {
          setData(d);
          setFailed(false);
          setLastSync(new Date());
        })
        .catch(() => {
          setFailed(true);
          show('Hospital figures could not be loaded from the server.', 'error');
        })
        .finally(() => setLoading(false)),
    [show],
  );

  // first load: state starts as "loading", so nothing is set synchronously here
  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const load = () => {
    setLoading(true);
    void fetchOverview();
  };

  const [newSignal, setNewSignal] = useState(0);
  const [deptsKey, setDeptsKey] = useState(0);   // client onboarding: reload the departments list after a module is added

  const goTo = (tab: string, filter?: string) => {
    const next: Record<string, string> = {};
    if (tab !== 'overview') next.tab = tab;
    if (filter) next.filter = filter;
    setSearchParams(next);
  };

  const critical = data?.lab?.criticalUnacknowledged ?? 0;
  // requests escalated to the Hospital Admin (the sidebar count; the inbox refreshes it when opened)
  const [forYou, setForYou] = useState(0);
  const [overdue, setOverdue] = useState(0);
  const [inboxFailed, setInboxFailed] = useState(false);
  const fetchInbox = useCallback(
    () => approvalsService.inbox().then((d) => { setForYou(d.counts.escalated); setOverdue(d.counts.overdue); setInboxFailed(false); })
      .catch(() => setInboxFailed(true)),
    [],
  );
  useEffect(() => {
    void fetchInbox();
  }, [fetchInbox]);

  // New look only: the counts for Home's "Today's work", from calls the setup pages already make. Old look: unused.
  const [setup, setSetup] = useState<SetupCounts | null>(null);
  const fetchSetup = useCallback(async (): Promise<SetupCounts> => {
    // a call that fails is marked not loaded (Home says so), never counted as 0 (gap §30.11 HA1)
    const notLoaded: HaWorkSource[] = [];
    const [joining, licences, campus] = await Promise.all([
      staffRosterService.joiningRequests().then((r) => r.filter((j) => j.status === 'PENDING').length).catch(() => { notLoaded.push('joining'); return 0; }),
      instanceInfo()
        .then(async (i) => (i.instance === 'client' && i.onboarded ? ((await api.get('/onboarding/setup/')).data.licences || []) as { status: string }[] : []))
        .catch(() => { notLoaded.push('licences'); return [] as { status: string }[]; }),
      campusService.get().catch(() => { notLoaded.push('campus'); return null; }),
    ]);
    return {
      notLoaded,
      joiningPending: joining,
      licencesExpired: licences.filter((l) => l.status === 'EXPIRED').length,
      licencesExpiring: licences.filter((l) => l.status === 'EXPIRING').length,
      fireNocNotApproved: campus ? campus.buildings.filter((b) => b.fireNocStatus !== 'APPROVED').length : 0,
      bedsNotInWard: campus ? campus.unplacedBeds.length : 0,
    };
  }, []);
  const loadSetup = useCallback(() => fetchSetup().then(setSetup), [fetchSetup]);
  useEffect(() => {
    if (v2) void fetchSetup().then(setSetup);
  }, [v2, fetchSetup]);
  const navGroups: HmsNavGroup[] = [
    {
      label: 'Overview',
      items: [
        { key: 'overview', label: 'Hospital overview', icon: Activity, count: critical || undefined, alert: critical > 0 },
        { key: 'approvals', label: 'Approvals', icon: Inbox, count: forYou || undefined, alert: forYou > 0 },
      ],
    },
    {
      label: 'People & access',
      items: [
        { key: 'accounts', label: 'Staff & logins', icon: KeyRound, count: data?.staff?.activeAccounts },
        { key: 'joining', label: 'Joining requests', icon: UserPlus },
        { key: 'access', label: 'Roles & permissions', icon: Shield },
        { key: 'limits', label: 'Approval limits', icon: Scale },
        { key: 'invperm', label: 'Inventory permissions', icon: KeyRound },
      ],
    },
    {
      label: 'Hospital setup',
      items: [
        { key: 'onboarding', label: 'Onboarding progress', icon: Sparkles },
        { key: 'profile', label: 'Hospital profile', icon: Building2 },
        { key: 'campus', label: 'Campus & beds', icon: Layers, count: data?.beds?.total },
        { key: 'departments', label: 'Departments', icon: LayoutGrid, count: data?.departments.length },
        { key: 'staff', label: 'Staff on duty', icon: Users },
      ],
    },
    {
      label: 'Finance & reports',
      items: [
        { key: 'finance', label: 'Finance summary', icon: IndianRupee },
        { key: 'reports', label: 'Monthly report', icon: BarChart3 },
      ],
    },
    {
      label: 'Communication',
      items: [{ key: 'messaging', label: 'Notifications & messaging', icon: Bell }],
    },
    {
      label: 'Governance',
      items: [{ key: 'audit', label: 'Audit trail', icon: ScrollText }],
    },
  ];

  const unavailable = failed ? 'Metrics unavailable' : 'Loading…';
  const opd = data?.opd;
  const billing = data?.billing;
  const beds = data?.beds;
  // new look: the KPI badges in sentence case ("3 IN QUEUE" → "3 in queue"); old look as before
  const word = (text: string) => (v2 ? haTag('gray', text).label : text);

  const kpis = (
    <HmsKpiRow
      items={[
        {
          key: 'opd',
          label: 'OPD visits today',
          value: opd ? opd.visitsToday : null,
          loading: loading && !data,
          unit: 'visits',
          badge: opd ? { text: word(`${opd.inQueue} IN QUEUE`), tone: opd.inQueue ? 'blue' : 'gray' } : undefined,
          caption: opd ? `${opd.completed} completed · ${opd.noShowOrCancelled} no-show or cancelled` : unavailable,
          onOpen: () => goTo('overview', 'opd'),
          title: 'Open OPD in the hospital overview',
        },
        {
          key: 'collected',
          label: 'Collected today',
          value: billing ? money(billing.collectedToday) : null,
          loading: loading && !data,
          badge: billing ? { text: word('TODAY'), tone: 'gray' } : undefined,
          caption: billing ? `${billing.paymentsToday} payment${billing.paymentsToday === 1 ? '' : 's'} · ${billing.unpaidInvoices} invoices unpaid` : unavailable,
          captionTone: billing && billing.unpaidInvoices ? 'amber' : 'muted',
          onOpen: () => goTo('overview', 'billing'),
          title: 'Open Billing in the hospital overview',
        },
        {
          key: 'beds',
          label: 'Beds occupied',
          value: beds ? `${beds.occupied}/${beds.total}` : null,
          loading: loading && !data,
          unit: 'beds',
          badge: beds ? { text: word(`${beds.available} FREE`), tone: beds.available ? 'green' : 'red' } : undefined,
          alert: !!beds && beds.total > 0 && beds.available === 0,
          caption: data?.ipd ? `${data.ipd.admittedNow} patients admitted · ${beds?.maintenance ?? 0} under maintenance` : unavailable,
          onOpen: () => goTo('overview', 'ipd'),
          title: 'Open IPD & beds in the hospital overview',
        },
        {
          key: 'critical',
          label: 'Critical results open',
          value: data?.lab ? critical : null,
          loading: loading && !data,
          unit: 'not read back',
          badge: data?.lab ? (critical ? { text: word('ACTION'), tone: 'red' } : { text: word('CLEAR'), tone: 'green' }) : undefined,
          alert: critical > 0,
          caption: data?.lab ? (critical ? 'Critical lab values waiting for a doctor to read back' : 'Every critical value has been read back') : unavailable,
          captionTone: critical ? 'amber' : 'muted',
          onOpen: () => goTo('overview', 'lab'),
          title: 'Open the Laboratory in the hospital overview',
        },
      ]}
    />
  );

  const content = (
    <>
    {activeTab === 'overview' && <LicenceAlerts onOpenProfile={() => goTo('profile')} />}
    {activeTab === 'overview' && <AdminOverviewView key={v2 ? initialFilter : undefined} data={data} loading={loading} failed={failed} initialFilter={initialFilter} onNavigateTab={goTo} />}
    {activeTab === 'audit' && <AdminAuditTrailView notify={show} initialFilter={initialFilter} />}
    {activeTab === 'accounts' && (
      <AdminStaffView departments={data?.departments || []} newSignal={newSignal} initialFilter={initialFilter} notify={show} onChanged={load}
        addForDept={searchParams.get('dept') || undefined} />
    )}
    {activeTab === 'onboarding' && (
      <ClientOnboardingTab onOpenTab={(t) => goTo(t)} demo={(
        <AdminSetupFrame storage="browser">
          {v2 ? <HaOnboardingDemoV2 onNavigateToTab={(t) => goTo(ONBOARDING_TAB[t] || 'onboarding')} />
            : <OnboardingProgressSection onNavigateToTab={(t) => goTo(ONBOARDING_TAB[t] || 'onboarding')} />}
        </AdminSetupFrame>
      )} />
    )}
    {activeTab === 'profile' && (
      <AdminSetupFrame storage="server">
        <ClientProfileTab demo={v2 ? <div className="ha-legacy-v2"><ProfileSection /></div> : <ProfileSection />} />
      </AdminSetupFrame>
    )}
    {activeTab === 'campus' && <AdminCampusView key={v2 ? initialFilter : undefined} pillFilter={initialFilter} notify={show} roomFor={initialFilter?.startsWith('room-for:') ? initialFilter.slice(9) : undefined} onCloseGuide={() => goTo('campus')} />}
    {activeTab === 'finance' && <AdminFinanceView />}
    {activeTab === 'reports' && <AdminReportsView notify={show} />}
    {activeTab === 'departments' && (
      <>
        <ModulesPanel notify={show} onChanged={() => { setDeptsKey((k) => k + 1); load(); }} />
        <AdminDepartmentsView key={deptsKey} notify={show} onAddStaff={() => goTo('accounts')}
          onOpenCampus={(deptName) => goTo('campus', deptName ? `room-for:${deptName}` : undefined)} onChanged={load} />
      </>
    )}
    {activeTab === 'staff' && <AdminStaffBoardView onNavigateTab={goTo} />}
    {activeTab === 'invperm' && <AdminInventoryPermissionsView notify={show} />}
    {activeTab === 'joining' && <AdminJoiningRequestsView key={v2 ? initialFilter : undefined} notify={show} initialFilter={initialFilter} />}
    {activeTab === 'approvals' && <AdminApprovalsView key={v2 ? initialFilter : undefined} notify={show} onCount={setForYou} initialFilter={initialFilter} />}
    {activeTab === 'access' && <AdminAuthorityView onNavigateTab={goTo} />}
    {activeTab === 'limits' && <ApprovalLimitsRegister notify={show} table />}
    {activeTab === 'messaging' && (
      <ClientOr demo={(
        <AdminSetupFrame storage="demo">
          {v2 ? <div className="ha-legacy-v2"><SystemSetup group="messaging" /></div> : <SystemSetup group="messaging" />}
        </AdminSetupFrame>
      )} client={<HmsNotice tone="blue">Notifications and messaging (email and SMS to patients and staff) are switched on once the hospital's email and SMS sender is chosen. Until then nothing is sent. Bills, reports and messages already carry your hospital's name.</HmsNotice>} />
    )}
    </>
  );

  if (v2) {
    const counts: HaWorkCounts | null = setup
      ? { approvalsForYou: forYou, approvalsOverdue: overdue, criticalUnread: critical, ...setup, notLoaded: [...(inboxFailed ? ['approvals' as const] : []), ...setup.notLoaded] }
      : null;
    const rows = counts ? haWorkRows(counts) : null;
    const refresh = () => {
      setLoading(true);
      setSyncKey((k) => k + 1);
      void Promise.all([fetchOverview(), fetchInbox(), loadSetup()]).then(() => show('Refreshed'));
    };
    const syncChip = (
      <button type="button" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '40px', padding: '0 12px', border: `1px solid ${HMS.border}`,
        borderRadius: '10px', fontSize: '13px', color: failed ? T['st-danger-text'] : HMS.label, background: T.surface, whiteSpace: 'nowrap', cursor: 'pointer' }}
        onClick={refresh} title="Refresh hospital figures (Alt+R)" aria-keyshortcuts="Alt+R">
        <RefreshCw size={16} />
        {failed ? 'Not loaded' : lastSync ? `Synced ${lastSync.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Syncing…'}
      </button>
    );
    return (
      <HaShellV2
        activeTab={activeTab}
        todo={rows ? haTodoFromRows(rows) : {}}
        attention={counts ? haAttention(counts) : []}
        goTo={goTo}
        mainAction={haMainAction({ forYou, overdue })}
        syncChip={syncChip}
        department={DEPARTMENT}
        roleLabel="Hospital Admin"
        altShortcuts={{
          KeyN: () => {
            if (activeTab === 'accounts') setNewSignal((n) => n + 1);
            else goTo('accounts');
          },
          KeyR: refresh,
          KeyL: () => goTo('audit'),
          KeyO: () => goTo('onboarding'),
        }}
        shortcutHelp={[
          ['Alt+R', 'Refresh hospital figures'],
          ['Alt+N', 'Add a staff login'],
          ['Alt+L  ·  Alt+O', 'Audit trail · Onboarding'],
        ]}
        kpis={kpis}
      >
        <HmsToast toast={toast} onClose={clear} />
        {activeTab === 'overview' && <HaTodayV2 rows={rows} onOpen={goTo} />}
        <React.Fragment key={syncKey}>{content}</React.Fragment>
      </HaShellV2>
    );
  }

  return (
    <HmsShell
      navLabel="Hospital admin navigation"
      navGroups={navGroups}
      activeKey={activeTab}
      onNavigate={goTo}
      department={DEPARTMENT}
      roleLabel="Hospital Admin"
      crumb="Hospital · Admin"
      crumbChip={
        <span style={{ marginLeft: '8px' }}>
          <HmsBadge tone={failed ? 'red' : 'green'} dot>
            {failed ? 'Offline' : 'Live'}
          </HmsBadge>
        </span>
      }
      altShortcuts={{
        KeyN: () => {
          if (activeTab === 'accounts') setNewSignal((n) => n + 1);
          else goTo('accounts');
        },
        KeyR: () => void load(),
        KeyA: () => goTo('approvals'),
        KeyL: () => goTo('audit'),
        KeyO: () => goTo('onboarding'),
      }}
      shortcutHelp={[
        ['Alt+N', 'Add a staff login'],
        ['Alt+R', 'Refresh hospital figures'],
        ['Alt+A', 'Approvals waiting for you'],
        ['Alt+L  ·  Alt+O', 'Audit trail · Onboarding progress'],
      ]}
    >
      <HmsToast toast={toast} onClose={clear} />

      <HmsPageHeader
        title="Hospital Admin Workspace"
        description="Hospital-wide oversight · today's activity across departments, hospital setup and onboarding, staff and access, and the audit trail."
        actions={[
          { label: 'Approvals', icon: Inbox, onClick: () => goTo('approvals'), shortcutKey: 'A' },
          { label: 'Audit trail', icon: ScrollText, onClick: () => goTo('audit'), shortcutKey: 'L' },
          { label: 'Onboarding', icon: Sparkles, onClick: () => goTo('onboarding'), shortcutKey: 'O' },
          { label: 'Refresh', icon: RefreshCw, onClick: () => void load(), primary: true, shortcutKey: 'R' },
        ]}
      />

      {kpis}

      {content}
    </HmsShell>
  );
};
