// Stock Controller workspace — central inventory, HMS design bible Section 19. Independent stock control: plan and do
// blind cycle counts at every store by value class, review variances (approvers decide them, never the counter), watch
// expiry, quarantine and slow-moving stock, and check the ledger agrees with itself and with transfers.
// The controller counts but never moves stock, never enters the vault and never approves; the server enforces it.
import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CalendarClock, ClipboardCheck, ClipboardList, Hourglass, LayoutDashboard, RefreshCw, Scale, ShieldAlert, ShieldCheck, Truck,
} from 'lucide-react';
import { HmsBadge, HmsKpiRow, HmsNotice, HmsPageHeader, HmsShell, HmsToast, useHmsToast } from '../../../components/hms';
import type { HmsNavGroup } from '../../../components/hms';
import { useControlData } from './useControlData';
import { BlindCountDialog } from './ControlDialogs';
import {
  ControlCountsView, ControlDifferencesView, ControlExpiryView, ControlLedgerView, ControlPlanView, ControlQuarantineView, ControlSlowView,
  ControlTodayView,
} from './ControlViews';
import type { ControlActions, ControlViewProps } from './ControlViews';
import { inr } from '../procurement/procFormat';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { BillingAttention } from '../../billing/BillingAttention';
import { ControlDeskV2 } from './ControlDeskV2';
import { controlAttention } from './controlRules';
import type { ControlWork } from './controlRules';

const VIEWS: Record<string, React.FC<ControlViewProps>> = {
  today: ControlTodayView, plan: ControlPlanView, counts: ControlCountsView, expiry: ControlExpiryView, quarantine: ControlQuarantineView,
  slow: ControlSlowView, ledger: ControlLedgerView, differences: ControlDifferencesView,
};

export const StockControlWorkspace: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('tab') || 'today';
  const activeTab = VIEWS[requested] ? requested : 'today';
  const initialFilter = searchParams.get('filter') || undefined;
  const { data, loading, failed, reload } = useControlData();
  const { toast, show, clear } = useHmsToast();
  const [counting, setCounting] = useState<{ rowId?: string } | null>(null);
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I6): desk table, attention chip, pages as tables

  const goTo = (tab: string, filter?: string) => {
    const next: Record<string, string> = {};
    if (tab !== 'today') next.tab = tab;
    if (filter) next.filter = filter;
    setSearchParams(next);
  };
  const act: ControlActions = { count: (rowId) => setCounting({ rowId }) };
  const refresh = () => { void reload().then(() => show('Refreshed from the ledger')); };

  const n = <T,>(v: T[] | null) => (v ? v.length : undefined);
  const rows = data.rows;
  const expired = rows ? rows.filter((r) => r.daysToExpiry !== null && r.daysToExpiry < 0) : null;
  const quarantined = rows ? rows.filter((r) => r.quarantined) : null;
  const slow = rows ? rows.filter((r) => r.slowMoving) : null;
  const ledger = data.sources.control?.ledger;
  // the plan's own order: overdue first, then by class and value
  const planned = data.countable ? [...data.countable].sort((a, b) => Number(b.countOverdue) - Number(a.countOverdue) || a.cls.localeCompare(b.cls) || Number(b.value) - Number(a.value)) : [];

  const navGroups: HmsNavGroup[] = [
    { label: 'Overview', items: [{ key: 'today', label: 'Control desk', icon: LayoutDashboard }] },
    {
      label: 'Counting',
      items: [
        { key: 'plan', label: 'Count plan', icon: ClipboardList, count: n(data.overdue), alert: !!data.overdue?.length },
        { key: 'counts', label: 'Counts & variances', icon: Scale, count: n(data.waiting) },
      ],
    },
    {
      label: 'Stock health',
      items: [
        { key: 'expiry', label: 'Expiry across stores', icon: CalendarClock, count: n(expired), alert: !!expired?.length },
        { key: 'quarantine', label: 'Quarantined stock', icon: ShieldAlert, count: n(quarantined) },
        { key: 'slow', label: 'Slow-moving stock', icon: Hourglass, count: n(slow) },
      ],
    },
    {
      label: 'Integrity',
      items: [
        { key: 'ledger', label: 'Ledger check', icon: ShieldCheck, count: ledger && !ledger.ok ? ledger.count : undefined, alert: !!ledger && !ledger.ok },
        { key: 'differences', label: 'Transfer differences', icon: Truck, count: n(data.differences), alert: !!data.differences?.length },
      ],
    },
  ];

  const View = VIEWS[activeTab];
  // new look: the page title is the rail page; a desk row opens the Blind count dialog or its page
  const pageLabel = navGroups.flatMap((g) => g.items).find((i) => i.key === activeTab)?.label || 'Control desk';
  const openWork = (w: ControlWork) => {
    if (w.kind === 'due') act.count(w.id);
    else if (w.kind === 'expired') goTo('expiry', 'expired');
    else if (w.kind === 'diff') goTo('differences');
    else goTo('counts', 'Pending approval');
  };
  const attention = controlAttention({
    ledgerProblems: ledger && !ledger.ok ? ledger.count : 0, expired: expired?.length || 0,
    overdueA: data.overdue ? data.overdue.filter((r) => r.cls === 'A').length : 0, differences: data.differences?.length || 0,
  }).map((a) => ({ key: a.key, tone: a.tone, text: a.text, action: { label: 'Open', onClick: () => goTo(a.go.tab, a.go.filter) } }));
  const unavailable = (key: string) => (failed.includes(key) ? 'Unavailable' : 'Loading…');

  return (
    <HmsShell
      navLabel="Stock control navigation"
      navGroups={navGroups}
      activeKey={activeTab}
      onNavigate={goTo}
      department={{ name: 'Central Inventory & Stores', scope: 'All stores (not the vault)', roleBadge: 'CONTROL', roleName: 'Stock Controller', responsibility: 'Counts, variances & integrity' }}
      roleLabel="Stock Controller"
      crumb="Central Stores · Stock control"
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone={failed.length ? 'amber' : 'green'} dot>{failed.length ? 'Partly loaded' : 'Live'}</HmsBadge></span>}
      statusChips={v2 ? <BillingAttention items={attention} /> : undefined}
      altShortcuts={{ KeyN: () => act.count(), KeyL: () => goTo('ledger'), KeyR: refresh }}
      shortcutHelp={[
        ['Alt+N', 'Blind count'],
        ['Alt+L', 'Ledger check'],
        ['Alt+R', 'Refresh from the ledger'],
      ]}
    >
      <HmsToast toast={toast} onClose={clear} />

      <HmsPageHeader
        title={v2 ? pageLabel : 'Stock Control Workspace'}
        description="Independent stock control across every store: cycle counts by value, variances, expiry and slow-moving stock, and the ledger's integrity."
        actions={[
          { label: 'Ledger check', icon: ShieldCheck, onClick: () => goTo('ledger'), shortcutKey: 'L' },
          { label: 'Refresh', icon: RefreshCw, onClick: refresh, shortcutKey: 'R' },
          { label: 'Blind count', icon: ClipboardCheck, onClick: () => act.count(), primary: true, shortcutKey: 'N' },
        ]}
      />

      {(!v2 || activeTab === 'today') && <HmsKpiRow
        items={[
          {
            key: 'due', label: 'Counts due', unit: 'shelves', loading: loading && !data.overdue, value: data.overdue ? data.overdue.length : null,
            badge: data.overdue?.length ? { text: `${data.overdue.filter((r) => r.cls === 'A').length} CLASS A`, tone: 'red' } : { text: 'ON CYCLE', tone: 'green' },
            alert: !!data.overdue?.some((r) => r.cls === 'A'),
            caption: data.countable ? `${data.countable.length} countable shelves` : unavailable('control'),
            onOpen: () => goTo('plan', 'overdue'), title: 'Open the count plan',
          },
          {
            key: 'wait', label: 'Waiting for approval', unit: 'counts', loading: loading && !data.waiting, value: data.waiting ? data.waiting.length : null,
            badge: data.waiting?.length ? { text: 'APPROVER', tone: 'amber' } : { text: 'CLEAR', tone: 'green' },
            caption: data.waiting ? (data.waiting.length ? `${inr(data.waiting.reduce((a, c) => a + Number(c.value), 0))} of differences` : 'Nothing waiting') : unavailable('counts'),
            onOpen: () => goTo('counts', 'Pending approval'), title: 'Open counts waiting for approval',
          },
          {
            key: 'var', label: 'Variance, 30 days', unit: 'at cost', loading: loading && data.varianceValue30 === null,
            value: data.varianceValue30 === null ? null : inr(data.varianceValue30),
            badge: data.variances30?.length ? { text: `${data.variances30.length} COUNTS`, tone: 'amber' } : { text: 'NONE', tone: 'green' },
            caption: data.variances30 ? 'Posted count differences, gains and losses' : unavailable('counts'),
            onOpen: () => goTo('counts', 'variance'), title: 'Open variances',
          },
          {
            key: 'ledger', label: 'Ledger check', unit: ledger ? (ledger.ok ? 'agrees' : 'problems') : undefined, loading: loading && !ledger,
            value: ledger ? (ledger.ok ? '✓' : ledger.count) : null,
            badge: ledger ? (ledger.ok ? { text: 'OK', tone: 'green' } : { text: 'INVESTIGATE', tone: 'red' }) : { text: '—', tone: 'gray' },
            alert: !!ledger && !ledger.ok,
            caption: data.differences ? `${data.differences.length} transfer difference${data.differences.length === 1 ? '' : 's'} open` : unavailable('transfers'),
            onOpen: () => goTo('ledger'), title: 'Open the ledger check',
          },
        ]}
      />}

      {!loading && failed.length > 0 && <HmsNotice tone="amber">Could not load: {failed.join(', ')}. Those figures show as “—” until the next refresh (Alt+R).</HmsNotice>}

      {v2 && activeTab === 'today'
        ? <ControlDeskV2 data={data} loading={loading} act={act} onNavigate={goTo} onOpen={openWork} />
        : <View key={`${activeTab}-${initialFilter || ''}`} data={data} loading={loading} initialFilter={initialFilter} act={act} onNavigate={goTo} />}

      {counting && <BlindCountDialog rows={planned} initialRow={counting.rowId} onClose={() => setCounting(null)} onDone={(m) => { show(m); void reload(); }} />}
    </HmsShell>
  );
};

export default StockControlWorkspace;
