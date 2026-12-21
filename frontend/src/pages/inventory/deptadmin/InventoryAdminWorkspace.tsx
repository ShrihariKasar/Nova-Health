// Inventory Department Admin workspace — central inventory, HMS design bible Section 19. The head of Materials
// Management: decides approvals up to the department level (requisitions, purchases, emergency purchases, counts),
// governs budgets and reorder rules, watches performance, the team and the audit trail. Daily operations stay in the
// Inventory workspace (one click away). Every rule is checked on the server (level, maker-checker, who may set what).
import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BarChart3, CalendarDays, ClipboardCheck, Gauge, LayoutDashboard, RefreshCw, ScrollText, Users, Wallet, Warehouse } from 'lucide-react';
import { HmsBadge, HmsKpiRow, HmsNotice, HmsPageHeader, HmsShell, HmsToast, useHmsToast } from '../../../components/hms';
import type { HmsNavGroup } from '../../../components/hms';
import { useDeptAdminData } from './useDeptAdminData';
import type { Approval } from './useDeptAdminData';
import { BudgetDialog, DecisionDialog, ReorderRuleDialog } from './AdminDialogs';
import {
  AdminApprovalsView, AdminAuditView, AdminBudgetsView, AdminOverviewView, AdminPerformanceView, AdminRulesView, AdminTeamView,
} from './AdminViews';
import type { AdminActions, AdminViewProps } from './AdminViews';
import { inr } from '../procurement/procFormat';
import { DutySchedulingSection, StaffCredentialsSection } from '../../../components/staff/StaffRosterSections';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { BillingAttention } from '../../billing/BillingAttention';
import { AdminDeskV2 } from './AdminDeskV2';
import { adminAttention } from './adminRules';

const VIEWS: Record<string, React.FC<AdminViewProps>> = {
  overview: AdminOverviewView, approvals: AdminApprovalsView, budgets: AdminBudgetsView, rules: AdminRulesView,
  performance: AdminPerformanceView, team: AdminTeamView, audit: AdminAuditView,
  staff: ({ notify }) => <StaffCredentialsSection department="INVENTORY" notify={notify} />,
  scheduling: ({ notify }) => <DutySchedulingSection department="INVENTORY" notify={notify} />,
};

type Dialog =
  | { kind: 'decide'; item: Approval; approve: boolean }
  | { kind: 'budget'; initial?: { department: string; amount: string } }
  | { kind: 'rule'; initial?: { itemId: string; location: string; min: number; max: number } }
  | null;

export const InventoryAdminWorkspace: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('tab') || 'overview';
  const activeTab = VIEWS[requested] ? requested : 'overview';
  const initialFilter = searchParams.get('filter') || undefined;
  const initialSelected = searchParams.get('id') || undefined;
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I7): approvals desk, attention chip, pages as tables
  const { data, loading, failed, reload } = useDeptAdminData();
  const { toast, show, clear } = useHmsToast();
  const [dialog, setDialog] = useState<Dialog>(null);

  const goTo = (tab: string, filter?: string, id?: string) => {
    const next: Record<string, string> = {};
    if (tab !== 'overview') next.tab = tab;
    if (filter) next.filter = filter;
    if (id) next.id = id;
    setSearchParams(next);
  };
  const done = (m: string) => { show(m); void reload(); };
  const refresh = () => { void reload().then(() => show('Refreshed')); };
  const act: AdminActions = {
    decide: (item, approve) => setDialog({ kind: 'decide', item, approve }),
    budget: (initial) => setDialog({ kind: 'budget', initial }),
    rule: (initial) => setDialog({ kind: 'rule', initial }),
  };

  const s = data.sources;
  const approvals = data.approvals;
  const overdue = approvals ? approvals.filter((a) => a.overdue) : null;
  const escalated = s.requisitions ? s.requisitions.filter((r) => r.status === 'SUBMITTED' && r.splitSuspected) : null;
  const budgetTotals = s.budgets ? s.budgets.reduce((a, b) => ({ amount: a.amount + Number(b.amount), committed: a.committed + Number(b.committed) }), { amount: 0, committed: 0 }) : null;
  const alerts = s.reorderAlerts;

  const navGroups: HmsNavGroup[] = [
    { label: 'Overview', items: [{ key: 'overview', label: 'Department overview', icon: LayoutDashboard }] },
    { label: 'Decisions', items: [{ key: 'approvals', label: 'Approvals', icon: ClipboardCheck, count: approvals ? approvals.length : undefined, alert: !!overdue?.length }] },
    {
      label: 'Governance',
      items: [
        { key: 'budgets', label: 'Department budgets', icon: Wallet, count: s.budgets ? s.budgets.length : undefined },
        { key: 'rules', label: 'Reorder rules', icon: Gauge, count: alerts ? alerts.length : undefined, alert: !!alerts?.length },
        { key: 'performance', label: 'Performance', icon: BarChart3, alert: !!s.reports && !s.reports.ledgerAgreement.ok },
      ],
    },
    {
      label: 'Staff & roster',
      items: [
        { key: 'staff', label: 'Staff & credentials', icon: Users },
        { key: 'scheduling', label: 'Duty scheduling', icon: CalendarDays },
      ],
    },
    {
      label: 'People & records',
      items: [
        { key: 'team', label: 'Team & permissions', icon: Users, count: s.team ? s.team.length : undefined },
        { key: 'audit', label: 'Audit trail', icon: ScrollText },
      ],
    },
  ];

  const View = VIEWS[activeTab];
  // new look: the page title is the rail page; the attention chip replaces the red ledger banner
  const pageLabel = navGroups.flatMap((g) => g.items).find((i) => i.key === activeTab)?.label || 'Department overview';
  const ledger = s.reports?.ledgerAgreement;
  const attention = adminAttention({
    ledgerProblems: ledger && !ledger.ok ? ledger.problems.length || 1 : 0, overdue: overdue?.length || 0,
    overBudget: s.budgets ? s.budgets.filter((b) => Number(b.amount) > 0 && Number(b.committed) > Number(b.amount)).length : 0,
    splits: escalated?.length || 0, belowMin: alerts?.length || 0,
  }).map((a) => ({ key: a.key, tone: a.tone, text: a.text, action: { label: 'Open', onClick: () => goTo(a.go.tab, a.go.filter) } }));
  const unavailable = (k: string) => (failed.includes(k) ? 'Unavailable' : 'Loading…');

  return (
    <HmsShell
      navLabel="Inventory admin navigation"
      navGroups={navGroups}
      activeKey={activeTab}
      onNavigate={goTo}
      department={{ name: 'Central Inventory & Stores', scope: 'Materials Management', roleBadge: 'ADMIN', roleName: 'Inventory Department Admin', responsibility: 'Approvals to ₹1,00,000 · governance' }}
      roleLabel="Inventory Admin"
      crumb="Central Stores · Department Admin"
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone={failed.length ? 'amber' : 'green'} dot>{failed.length ? 'Partly loaded' : 'Live'}</HmsBadge></span>}
      statusChips={v2 ? <BillingAttention items={attention} /> : undefined}
      altShortcuts={{ KeyA: () => goTo('approvals'), KeyO: () => navigate('/inventory'), KeyR: refresh }}
      shortcutHelp={[['Alt+A', 'Approvals'], ['Alt+O', 'Operations (Inventory workspace)'], ['Alt+R', 'Refresh']]}
    >
      <HmsToast toast={toast} onClose={clear} />

      <HmsPageHeader
        title={v2 ? pageLabel : 'Inventory Admin Workspace'}
        description="Materials Management governance: approvals up to ₹1,00,000, budgets and reorder rules, performance, the team and the audit trail."
        actions={[
          { label: 'Operations', icon: Warehouse, onClick: () => navigate('/inventory'), shortcutKey: 'O' },
          { label: 'Refresh', icon: RefreshCw, onClick: refresh, shortcutKey: 'R' },
          { label: 'Approvals', icon: ClipboardCheck, onClick: () => goTo('approvals'), primary: true, shortcutKey: 'A' },
        ]}
      />

      {(!v2 || activeTab === 'overview') && <HmsKpiRow
        items={[
          {
            key: 'approvals', label: 'Waiting for a decision', unit: 'items', loading: loading && !approvals, value: approvals ? approvals.length : null,
            badge: overdue?.length ? { text: `${overdue.length} OVERDUE`, tone: 'red' } : approvals?.length ? { text: 'DECIDE', tone: 'amber' } : { text: 'CLEAR', tone: 'green' },
            alert: !!overdue?.length, caption: approvals ? inr(approvals.reduce((a, x) => a + x.value, 0)) : unavailable('requisitions'),
            onOpen: () => goTo('approvals'), title: 'Open approvals',
          },
          {
            key: 'stock', label: 'Stock value', unit: 'at cost', loading: loading && data.stockValue === null, value: data.stockValue === null ? null : inr(data.stockValue),
            badge: s.reports ? (s.reports.ledgerAgreement.ok ? { text: 'LEDGER OK', tone: 'green' } : { text: 'LEDGER ISSUE', tone: 'red' }) : { text: '—', tone: 'gray' },
            alert: !!s.reports && !s.reports.ledgerAgreement.ok,
            caption: s.reports ? `${s.reports.valueByLocation.length} locations holding stock` : unavailable('reports'),
            onOpen: () => goTo('performance'), title: 'Open performance',
          },
          {
            key: 'budget', label: 'Budget committed', unit: 'this month', loading: loading && !budgetTotals,
            value: budgetTotals ? (budgetTotals.amount ? `${Math.round((100 * budgetTotals.committed) / budgetTotals.amount)}%` : '—') : null,
            badge: budgetTotals && budgetTotals.amount ? (budgetTotals.committed > budgetTotals.amount ? { text: 'OVER', tone: 'red' } : { text: 'WITHIN', tone: 'green' }) : { text: 'NOT SET', tone: 'gray' },
            caption: budgetTotals ? (budgetTotals.amount ? `${inr(budgetTotals.committed)} of ${inr(budgetTotals.amount)}` : 'No budget set') : unavailable('budgets'),
            onOpen: () => goTo('budgets'), title: 'Open budgets',
          },
          {
            key: 'reorder', label: 'Below minimum', unit: 'rules', loading: loading && !alerts, value: alerts ? alerts.length : null,
            badge: alerts?.length ? { text: 'REFILL', tone: 'amber' } : { text: 'OK', tone: 'green' },
            caption: escalated?.length ? `${escalated.length} requisition${escalated.length === 1 ? '' : 's'} flagged as possible splits` : 'Against the reorder rules',
            captionTone: escalated?.length ? 'amber' : 'muted',
            onOpen: () => goTo('rules'), title: 'Open reorder rules',
          },
        ]}
      />}

      {!loading && failed.length > 0 && <HmsNotice tone="amber">Could not load: {failed.join(', ')}. Those figures show as “—” until the next refresh (Alt+R).</HmsNotice>}

      {v2 && activeTab === 'overview'
        ? <AdminDeskV2 data={data} loading={loading} act={act} onNavigate={goTo} notify={show} onOpen={(w) => goTo('approvals', undefined, w.key)} />
        : <View key={`${activeTab}-${initialFilter || ''}-${initialSelected || ''}`} data={data} loading={loading} initialFilter={initialFilter} initialSelected={initialSelected} act={act} onNavigate={goTo} notify={show} />}

      {dialog?.kind === 'decide' && <DecisionDialog item={dialog.item} approve={dialog.approve} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'budget' && <BudgetDialog initial={dialog.initial} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'rule' && <ReorderRuleDialog items={s.items || []} locations={s.locations || []} initial={dialog.initial} onClose={() => setDialog(null)} onDone={done} />}
    </HmsShell>
  );
};

export default InventoryAdminWorkspace;
