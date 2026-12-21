// Procurement Officer workspace — central inventory, HMS design bible Section 19. The buyer's day: turn approved
// requests into purchase orders on agreed terms, chase deliveries (new promised dates, cancellations), see what needs
// buying, choose suppliers on their record, and keep an eye on budgets, emergency purchases and receipts.
// The buyer never approves requests, never receives goods and never moves stock; every rule is checked on the server.
import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ClipboardList, FilePlus2, LayoutDashboard, PackageSearch, RefreshCw, ShoppingCart, Siren, Truck, Users, Wallet,
} from 'lucide-react';
import { HmsBadge, HmsKpiRow, HmsNotice, HmsPageHeader, HmsShell, HmsToast, useHmsToast } from '../../../components/hms';
import type { HmsNavGroup } from '../../../components/hms';
import type { InvPurchaseOrder, InvPurchaseRequest } from '../../../services/inventoryService';
import { useProcurementData } from './useProcurementData';
import { CancelPoDialog, IssuePoDialog, RaiseRequestDialog, RescheduleDialog } from './ProcDialogs';
import {
  ProcBudgetsView, ProcEmergencyView, ProcOrdersView, ProcReceiptsView, ProcReorderView, ProcRequestsView, ProcSuppliersView, ProcTodayView,
} from './ProcViews';
import type { ProcActions, ProcViewProps } from './ProcViews';
import { inr } from './procFormat';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { BillingAttention } from '../../billing/BillingAttention';
import { ProcDeskV2 } from './ProcDeskV2';
import { procAttention } from './procRules';
import type { ProcWork } from './procRules';

const VIEWS: Record<string, React.FC<ProcViewProps>> = {
  today: ProcTodayView, requests: ProcRequestsView, orders: ProcOrdersView, reorder: ProcReorderView, suppliers: ProcSuppliersView,
  budgets: ProcBudgetsView, emergency: ProcEmergencyView, receipts: ProcReceiptsView,
};

type Dialog =
  | { kind: 'issue'; pr: InvPurchaseRequest }
  | { kind: 'reschedule'; po: InvPurchaseOrder }
  | { kind: 'cancel'; po: InvPurchaseOrder }
  | { kind: 'raise'; itemId?: string; suggested?: number }
  | null;

export const ProcurementWorkspace: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('tab') || 'today';
  const activeTab = VIEWS[requested] ? requested : 'today';
  const initialFilter = searchParams.get('filter') || undefined;
  const { data, loading, failed, reload } = useProcurementData();
  const { toast, show, clear } = useHmsToast();
  const [dialog, setDialog] = useState<Dialog>(null);
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I5): desk table, attention chip, pages as tables

  const goTo = (tab: string, filter?: string) => {
    const next: Record<string, string> = {};
    if (tab !== 'today') next.tab = tab;
    if (filter) next.filter = filter;
    setSearchParams(next);
  };
  const done = (message: string) => {
    show(message);
    void reload();
  };
  const act: ProcActions = {
    issue: (pr) => setDialog({ kind: 'issue', pr }),
    reschedule: (po) => setDialog({ kind: 'reschedule', po }),
    cancel: (po) => setDialog({ kind: 'cancel', po }),
    raise: (itemId, suggested) => setDialog({ kind: 'raise', itemId, suggested }),
  };
  const refresh = () => { void reload().then(() => show('Refreshed')); };

  const n = <T,>(v: T[] | null) => (v ? v.length : undefined);
  const uncovered = data.needs ? data.needs.filter((x) => !x.covered) : null;
  const pending = data.sources.requests ? data.sources.requests.filter((r) => r.status === 'Pending approval') : null;
  const emergency = data.sources.exceptions ? data.sources.exceptions.filter((e) => e.status === 'AWAITING_APPROVAL') : null;
  const lateSuppliers = data.sources.suppliers ? data.sources.suppliers.filter((s) => s.ordersOverdue > 0) : null;
  const openValue = data.openOrders ? data.openOrders.reduce((a, o) => a + Number(o.total || 0), 0) : null;

  const navGroups: HmsNavGroup[] = [
    { label: 'Overview', items: [{ key: 'today', label: 'Procurement desk', icon: LayoutDashboard }] },
    {
      label: 'Buying',
      items: [
        { key: 'requests', label: 'Purchase requests', icon: ClipboardList, count: n(data.toOrder) },
        { key: 'orders', label: 'Purchase orders', icon: ShoppingCart, count: n(data.openOrders), alert: !!data.overdue?.length },
      ],
    },
    {
      label: 'Planning',
      items: [
        { key: 'reorder', label: 'Reorder needs', icon: PackageSearch, count: n(uncovered), alert: !!uncovered?.length },
        { key: 'suppliers', label: 'Suppliers', icon: Users, count: n(lateSuppliers), alert: !!lateSuppliers?.length },
      ],
    },
    {
      label: 'Control',
      items: [
        { key: 'budgets', label: 'Department budgets', icon: Wallet },
        { key: 'emergency', label: 'Emergency purchases', icon: Siren, count: n(emergency), alert: !!emergency?.length },
        { key: 'receipts', label: 'Goods receipts', icon: Truck },
      ],
    },
  ];

  const View = VIEWS[activeTab];
  // new look: the page title is the rail page; a desk row opens what its old button opened
  const pageLabel = navGroups.flatMap((g) => g.items).find((i) => i.key === activeTab)?.label || 'Procurement desk';
  const openWork = (w: ProcWork) => {
    if (w.kind === 'late') { const o = data.overdue?.find((x) => x.id === w.id); if (o) act.reschedule(o); }
    else if (w.kind === 'order') { const r = data.toOrder?.find((x) => x.id === w.id); if (r) act.issue(r); }
    else if (w.kind === 'need') { if (w.action === 'Raise request') act.raise(w.id, w.suggest); else goTo('reorder', 'uncovered'); }
    else goTo('orders', 'soon');
  };
  const attention = procAttention({
    overdue: data.overdue?.length || 0, outNotOrdered: uncovered ? uncovered.filter((x) => x.item.total === 0).length : 0,
    emergency: emergency?.length || 0, lateSuppliers: lateSuppliers?.length || 0,
  }).map((a) => ({ key: a.key, tone: a.tone, text: a.text, action: { label: 'Open', onClick: () => goTo(a.go.tab, a.go.filter) } }));
  const unavailable = (key: string) => (failed.includes(key) ? 'Unavailable' : 'Loading…');

  return (
    <HmsShell
      navLabel="Procurement navigation"
      navGroups={navGroups}
      activeKey={activeTab}
      onNavigate={goTo}
      department={{ name: 'Central Inventory & Stores', scope: 'Central purchasing', roleBadge: 'PURCHASE', roleName: 'Procurement Officer', responsibility: 'Orders, suppliers & follow-up' }}
      roleLabel="Procurement Officer"
      crumb="Central Stores · Procurement"
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone={failed.length ? 'amber' : 'green'} dot>{failed.length ? 'Partly loaded' : 'Live'}</HmsBadge></span>}
      statusChips={v2 ? <BillingAttention items={attention} /> : undefined}
      altShortcuts={{
        KeyN: () => act.raise(),
        KeyO: () => goTo('requests', 'Approved'),
        KeyL: () => goTo('orders', 'overdue'),
        KeyR: refresh,
      }}
      shortcutHelp={[
        ['Alt+N', 'Raise a purchase request'],
        ['Alt+O', 'Approved requests to order'],
        ['Alt+L', 'Late deliveries'],
        ['Alt+R', 'Refresh'],
      ]}
    >
      <HmsToast toast={toast} onClose={clear} />

      <HmsPageHeader
        title={v2 ? pageLabel : 'Procurement Workspace'}
        description="Central purchasing: order approved requests on agreed terms, chase deliveries, choose suppliers on their record and keep stock from running out."
        actions={[
          { label: 'Late deliveries', icon: AlertTriangle, onClick: () => goTo('orders', 'overdue'), shortcutKey: 'L' },
          { label: 'Refresh', icon: RefreshCw, onClick: refresh, shortcutKey: 'R' },
          { label: 'Raise request', icon: FilePlus2, onClick: () => act.raise(), primary: true, shortcutKey: 'N' },
        ]}
      />

      {(!v2 || activeTab === 'today') && <HmsKpiRow
        items={[
          {
            key: 'order', label: 'Requests to order', unit: 'approved', loading: loading && !data.toOrder, value: data.toOrder ? data.toOrder.length : null,
            badge: data.toOrder?.length ? { text: 'TO ORDER', tone: 'amber' } : { text: 'CLEAR', tone: 'green' },
            caption: data.toOrder ? (pending ? `${pending.length} awaiting approval` : '') : unavailable('requests'),
            onOpen: () => goTo('requests', 'Approved'), title: 'Open approved requests',
          },
          {
            key: 'late', label: 'Overdue deliveries', unit: 'orders', loading: loading && !data.overdue, value: data.overdue ? data.overdue.length : null,
            badge: data.overdue?.length ? { text: 'CHASE', tone: 'red' } : { text: 'ON TIME', tone: 'green' }, alert: !!data.overdue?.length,
            caption: data.openOrders ? `${data.openOrders.length} open · ${inr(openValue)}` : unavailable('orders'),
            onOpen: () => goTo('orders', 'overdue'), title: 'Open overdue orders',
          },
          {
            key: 'soon', label: 'Due in 7 days', unit: 'orders', loading: loading && !data.dueSoon, value: data.dueSoon ? data.dueSoon.length : null,
            badge: data.dueSoon?.length ? { text: 'THIS WEEK', tone: 'blue' } : { text: 'NONE', tone: 'gray' },
            caption: data.dueSoon ? 'Confirm dispatch with suppliers' : unavailable('orders'),
            onOpen: () => goTo('orders', 'soon'), title: 'Open orders due this week',
          },
          {
            key: 'reorder', label: 'Below reorder, not on order', unit: 'items', loading: loading && !uncovered, value: uncovered ? uncovered.length : null,
            badge: uncovered?.length ? { text: 'RAISE', tone: 'red' } : { text: 'COVERED', tone: 'green' }, alert: !!uncovered?.length,
            caption: data.needs ? `${data.needs.length} below reorder in all` : unavailable('items'), captionTone: uncovered?.length ? 'amber' : 'muted',
            onOpen: () => goTo('reorder', 'uncovered'), title: 'Open reorder needs',
          },
        ]}
      />}

      {!loading && failed.length > 0 && <HmsNotice tone="amber">Could not load: {failed.join(', ')}. Those figures show as “—” until the next refresh (Alt+R).</HmsNotice>}

      {v2 && activeTab === 'today'
        ? <ProcDeskV2 data={data} loading={loading} act={act} onNavigate={goTo} onOpen={openWork} />
        : <View key={`${activeTab}-${initialFilter || ''}`} data={data} loading={loading} initialFilter={initialFilter} act={act} onNavigate={goTo} />}

      {dialog?.kind === 'issue' && <IssuePoDialog pr={dialog.pr} suppliers={data.sources.suppliers || []} onClose={() => setDialog(null)} onDone={(m) => { done(m); goTo('orders'); }} />}
      {dialog?.kind === 'reschedule' && <RescheduleDialog po={dialog.po} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'cancel' && <CancelPoDialog po={dialog.po} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'raise' && (
        <RaiseRequestDialog items={data.sources.items || []} suppliers={data.sources.suppliers || []} initialItem={dialog.itemId} suggested={dialog.suggested}
          onClose={() => setDialog(null)} onDone={done} />
      )}
    </HmsShell>
  );
};

export default ProcurementWorkspace;
