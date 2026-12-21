// Inventory (Materials Management) workspace — central inventory plan §14.1, HMS design bible Section 19.
// Its own department workspace (it moved out of Pharmacy). Every figure comes from the stock ledger and the
// documents; every action is checked on the server (rights, maker-checker, vault, inspection).
import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity, ArrowLeftRight, BarChart3, Boxes, Building2, CalendarClock, ClipboardCheck, ClipboardList, FileText, MapPin,
  Package, PackageCheck, RefreshCw, Settings2, ShoppingCart, Siren, Truck,
} from 'lucide-react';
import { HmsShell, HmsNavGroup, HmsPageHeader, HmsKpiRow, HmsBadge, HmsToast, useHmsToast } from '../../components/hms';
import { useAuth } from '../../context/AuthContext';
import { useInventoryData } from './useInventoryData';
import { InvOverviewView } from './views/InvOverviewView';
import { InvStockView } from './views/InvStockView';
import { InvLedgerView } from './views/InvLedgerView';
import { InvBatchesView } from './views/InvBatchesView';
import { InvCountsView } from './views/InvCountsView';
import { InvRequisitionsView } from './views/InvRequisitionsView';
import { InvTransfersView } from './views/InvTransfersView';
import { InvPurchaseRequestsView, InvPurchaseOrdersView, InvGoodsReceiptsView } from './views/InvPurchasingViews';
import { InvExceptionsView } from './views/InvExceptionsView';
import { InvItemsView, InvSuppliersView, InvLocationsView } from './views/InvMastersViews';
import { InvReportsView, InvSettingsView } from './views/InvControlViews';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { MgrShellV2 } from './MgrShellV2';
import { MgrTodayV2 } from './MgrTodayV2';
import type { MgrTodo } from './mgrRules';

const TABS = ['overview', 'stock', 'ledger', 'batches', 'counts', 'requisitions', 'transfers', 'purchase-requests', 'orders',
  'receipts', 'exceptions', 'items', 'suppliers', 'locations', 'reports', 'settings'] as const;
type Tab = (typeof TABS)[number];

const PROFILE_LABEL: Record<string, string> = {
  DEPARTMENT_ADMIN: 'Inventory Dept Admin', MANAGER: 'Inventory Manager', STOREKEEPER: 'Storekeeper', PROCUREMENT: 'Procurement Officer',
  STOCK_CONTROLLER: 'Stock Controller', REQUESTER: 'Requester', APPROVER: 'Approver',
};

export const InventoryWorkspace: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('tab') as Tab | null;
  const activeTab: Tab = requested && (TABS as readonly string[]).includes(requested) ? requested : 'overview';
  const initialFilter = searchParams.get('filter') || undefined;
  const initialId = searchParams.get('id') || undefined;  // new look: the requisition a Today row opened
  const v2 = useUiPrefs().theme === 'v2';
  const { user, role } = useAuth();
  const { toast, show, clear } = useHmsToast();
  const { data, loading, failed, reload } = useInventoryData();
  const [newSignal, setNewSignal] = useState(0);

  const goTo = (tab: string, filter?: string, id?: string) => {
    const next: Record<string, string> = {};
    if (tab !== 'overview') next.tab = tab;
    if (filter) next.filter = filter;
    if (id) next.id = id;
    setSearchParams(next);
  };

  const k = data.kpis;
  const profiles = user?.inventoryProfiles || [];
  const roleName = role === 'INVENTORY_MANAGER' ? 'Inventory Manager' : profiles.length ? PROFILE_LABEL[profiles[0]] || 'Inventory' : role === 'HOSPITAL_ADMIN' || role === 'SUPER_ADMIN' ? 'Hospital Admin' : 'Inventory';
  const n = (v: number | undefined) => (v === undefined ? undefined : v);

  const navGroups: HmsNavGroup[] = [
    { label: 'Overview', items: [{ key: 'overview', label: 'Dashboard', icon: Activity }] },
    {
      label: 'Stock',
      items: [
        { key: 'stock', label: 'Stock by location', icon: Boxes, count: n(k?.belowReorder.count), alert: !!k?.belowReorder.outOfStock },
        { key: 'ledger', label: 'Stock ledger', icon: ArrowLeftRight },
        { key: 'batches', label: 'Batches & expiry', icon: CalendarClock, count: n(k?.expiring30.batches), alert: !!k?.expiring30.expiredBatches },
        { key: 'counts', label: 'Counts & adjustments', icon: ClipboardCheck, count: n(k?.openingCountsPending), alert: !!k?.openingCountsPending },
      ],
    },
    {
      label: 'Movement',
      items: [
        { key: 'requisitions', label: 'Requisitions', icon: ClipboardList, count: k ? k.requisitionsWaiting.approval + k.requisitionsWaiting.toSend : undefined },
        { key: 'transfers', label: 'Transfers', icon: Truck, count: n(k?.inTransit), alert: !!k?.differencesOpen },
      ],
    },
    {
      label: 'Purchasing',
      items: [
        { key: 'purchase-requests', label: 'Purchase requests', icon: FileText },
        { key: 'orders', label: 'Purchase orders', icon: ShoppingCart, count: n(k?.deliveriesDue.ordersOpen), alert: !!k?.deliveriesDue.overdueOrders },
        { key: 'receipts', label: 'Goods receipts', icon: PackageCheck, count: n(k?.deliveriesDue.receiptsToInspect) },
        { key: 'exceptions', label: 'Emergency purchases', icon: Siren, count: n(k?.exceptionsWaiting), alert: !!k?.exceptionsWaiting },
      ],
    },
    {
      label: 'Masters',
      items: [
        { key: 'items', label: 'Items', icon: Package, count: data.items?.length },
        { key: 'suppliers', label: 'Suppliers', icon: Building2, count: data.unmatched ? data.unmatched.labSupplierNames.length || undefined : undefined, alert: !!data.unmatched?.labSupplierNames.length },
        { key: 'locations', label: 'Locations', icon: MapPin, count: data.locations?.length },
      ],
    },
    {
      label: 'Control',
      items: [
        { key: 'reports', label: 'Reports', icon: BarChart3, alert: data.reports ? !data.reports.ledgerAgreement.ok : false },
        { key: 'settings', label: 'Settings', icon: Settings2 },
      ],
    },
  ];

  const unavailable = failed.includes('kpis') ? 'Metrics unavailable' : 'Loading…';
  const changed = () => reload();

  const department = { name: 'Materials Management', scope: 'Central Store · Pharmacy · Lab · wards', roleBadge: profiles.length || role === 'INVENTORY_MANAGER' ? 'STORES' : 'VIEW', roleName, responsibility: 'Stores, transfers and purchasing' };
  const newRequest = () => {
    if (activeTab === 'requisitions') setNewSignal((x) => x + 1);
    else goTo('requisitions', 'new');  // the view opens its "new" dialog on arrival
  };
  const altShortcuts = {
    KeyN: newRequest,
    KeyR: () => reload(),
    KeyG: () => goTo('receipts', 'Pending QC'),
    KeyT: () => goTo('transfers', 'IN_TRANSIT'),
  };

  const kpiRow = (
    <HmsKpiRow
      items={[
        {
          key: 'low', label: 'Below reorder', value: k ? k.belowReorder.count : null, loading: loading && !k, unit: 'items',
          badge: k ? (k.belowReorder.outOfStock ? { text: `${k.belowReorder.outOfStock} OUT`, tone: 'red' } : { text: 'CLEAR', tone: 'green' }) : undefined,
          alert: !!k?.belowReorder.outOfStock,
          caption: k ? (k.belowReorder.count ? 'Usable stock below the item or location reorder level' : 'Everything above its reorder level') : unavailable,
          captionTone: k?.belowReorder.count ? 'amber' : 'muted', onOpen: () => goTo('stock', 'low'), title: 'Open stock below reorder',
        },
        {
          key: 'expiring', label: 'Expiring in 30 days', value: k ? k.expiring30.batches : null, loading: loading && !k, unit: 'batches',
          badge: k ? (k.expiring30.expiredBatches ? { text: `${k.expiring30.expiredBatches} EXPIRED`, tone: 'red' } : { text: `${k.expiring30.units} UNITS`, tone: k.expiring30.batches ? 'amber' : 'green' }) : undefined,
          caption: k ? `${k.expiring30.units} units to use, move or return` : unavailable, onOpen: () => goTo('batches', 'soon'), title: 'Open batches expiring in 30 days',
        },
        {
          key: 'reqs', label: 'Requisitions waiting', value: k ? k.requisitionsWaiting.approval + k.requisitionsWaiting.toSend : null, loading: loading && !k, unit: 'requests',
          badge: k ? (k.requisitionsWaiting.escalated ? { text: `${k.requisitionsWaiting.escalated} ESCALATED`, tone: 'red' } : { text: 'TODAY', tone: 'gray' }) : undefined,
          caption: k ? `${k.requisitionsWaiting.approval} to approve · ${k.requisitionsWaiting.toSend} to send` : unavailable,
          onOpen: () => goTo('requisitions', 'SUBMITTED'), title: 'Open requisitions waiting for approval',
        },
        {
          key: 'deliveries', label: 'Deliveries due', value: k ? k.deliveriesDue.ordersOpen + k.deliveriesDue.receiptsToInspect : null, loading: loading && !k, unit: 'open',
          badge: k ? (k.deliveriesDue.overdueOrders ? { text: `${k.deliveriesDue.overdueOrders} OVERDUE`, tone: 'red' } : { text: `${k.deliveriesDue.receiptsToInspect} TO INSPECT`, tone: k.deliveriesDue.receiptsToInspect ? 'amber' : 'green' }) : undefined,
          alert: !!k?.deliveriesDue.overdueOrders,
          caption: k ? `${k.deliveriesDue.ordersOpen} order${k.deliveriesDue.ordersOpen === 1 ? '' : 's'} open · ${k.deliveriesDue.receiptsToInspect} receipt${k.deliveriesDue.receiptsToInspect === 1 ? '' : 's'} to inspect` : unavailable,
          onOpen: () => goTo('receipts', 'Pending QC'), title: 'Open goods receipts to inspect',
        },
      ]}
    />
  );

  // The pages: the same in the old look and the new look (section 22, I2), except the new look's Today page
  const pages = (
    <>
      {activeTab === 'overview' && (v2 ? <MgrTodayV2 data={data} loading={loading} onNavigate={goTo} /> : <InvOverviewView data={data} loading={loading} onNavigate={goTo} />)}
      {activeTab === 'stock' && <InvStockView key={initialFilter} data={data} loading={loading} initialFilter={initialFilter} />}
      {activeTab === 'ledger' && <InvLedgerView data={data} loading={loading} />}
      {activeTab === 'batches' && <InvBatchesView key={initialFilter} data={data} loading={loading} initialFilter={initialFilter} onChanged={changed} notify={show} />}
      {activeTab === 'counts' && <InvCountsView key={initialFilter} data={data} loading={loading} initialFilter={initialFilter} onChanged={changed} notify={show} />}
      {activeTab === 'requisitions' && <InvRequisitionsView key={initialId ? `${initialFilter}:${initialId}` : initialFilter} data={data} loading={loading} initialFilter={initialFilter} initialSelected={initialId} newSignal={newSignal} onChanged={changed} notify={show} />}
      {activeTab === 'transfers' && <InvTransfersView key={initialFilter} data={data} loading={loading} initialFilter={initialFilter} onChanged={changed} notify={show} />}
      {activeTab === 'purchase-requests' && <InvPurchaseRequestsView key={initialFilter} data={data} loading={loading} initialFilter={initialFilter} onChanged={changed} notify={show} />}
      {activeTab === 'orders' && <InvPurchaseOrdersView key={initialFilter} data={data} loading={loading} initialFilter={initialFilter} />}
      {activeTab === 'receipts' && <InvGoodsReceiptsView key={initialFilter} data={data} loading={loading} initialFilter={initialFilter} onChanged={changed} notify={show} />}
      {activeTab === 'exceptions' && <InvExceptionsView data={data} loading={loading} onChanged={changed} notify={show} />}
      {activeTab === 'items' && <InvItemsView data={data} loading={loading} onChanged={changed} notify={show}
        canManage={role === 'INVENTORY_MANAGER' || profiles.includes('MANAGER')} />}
      {activeTab === 'suppliers' && <InvSuppliersView data={data} loading={loading} onChanged={changed} notify={show} />}
      {activeTab === 'locations' && <InvLocationsView data={data} loading={loading} />}
      {activeTab === 'reports' && <InvReportsView data={data} loading={loading} />}
      {activeTab === 'settings' && <InvSettingsView data={data} loading={loading} onChanged={changed} notify={show} />}
    </>
  );

  // New look (phase I2): six rail pages with sub-tabs, one header row with New request, the attention chip
  if (v2) {
    const todo: MgrTodo = k ? {
      outOfStock: k.belowReorder.outOfStock, belowReorder: k.belowReorder.count, expiring: k.expiring30.batches, expired: k.expiring30.expiredBatches,
      countsPending: k.openingCountsPending, reqApprove: k.requisitionsWaiting.approval, reqToSend: k.requisitionsWaiting.toSend,
      escalated: k.requisitionsWaiting.escalated, inTransit: k.inTransit, shortReceipts: k.differencesOpen, ordersOpen: k.deliveriesDue.ordersOpen,
      overdueOrders: k.deliveriesDue.overdueOrders, receiptsToInspect: k.deliveriesDue.receiptsToInspect, exceptions: k.exceptionsWaiting,
      unmatchedSuppliers: data.unmatched?.labSupplierNames.length, ledgerProblem: data.reports ? !data.reports.ledgerAgreement.ok : false,
    } : { unmatchedSuppliers: data.unmatched?.labSupplierNames.length, ledgerProblem: data.reports ? !data.reports.ledgerAgreement.ok : false };
    return (
      <MgrShellV2 activeTab={activeTab} todo={todo} goTo={goTo} onNewRequest={newRequest} onRefresh={() => reload()} failed={failed.length > 0}
        department={department} roleName={roleName} altShortcuts={altShortcuts} kpis={kpiRow}>
        <HmsToast toast={toast} onClose={clear} />
        {pages}
      </MgrShellV2>
    );
  }

  return (
    <HmsShell
      navLabel="Inventory navigation"
      navGroups={navGroups}
      activeKey={activeTab}
      onNavigate={goTo}
      department={department}
      roleLabel={roleName}
      crumb="Inventory"
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone={failed.length ? 'amber' : 'green'} dot>{failed.length ? 'Partly loaded' : 'Live'}</HmsBadge></span>}
      altShortcuts={altShortcuts}
      shortcutHelp={[
        ['Alt+N', 'New requisition'],
        ['Alt+R', 'Refresh from the ledger'],
        ['Alt+G  ·  Alt+T', 'Goods receipts to inspect · Transfers in transit'],
      ]}
    >
      <HmsToast toast={toast} onClose={clear} />

      <HmsPageHeader
        title="Inventory Workspace"
        description="Materials management · stock by location from one ledger, requisitions and transfers between stores, central purchasing and goods receipts."
        actions={[
          { label: 'Receipts to inspect', icon: PackageCheck, onClick: () => goTo('receipts', 'Pending QC'), shortcutKey: 'G' },
          { label: 'In transit', icon: Truck, onClick: () => goTo('transfers', 'IN_TRANSIT'), shortcutKey: 'T' },
          { label: 'Refresh', icon: RefreshCw, onClick: () => reload(), primary: true, shortcutKey: 'R' },
        ]}
      />

      {kpiRow}

      {pages}
    </HmsShell>
  );
};
