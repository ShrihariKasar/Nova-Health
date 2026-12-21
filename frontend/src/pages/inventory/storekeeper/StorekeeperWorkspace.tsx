// Storekeeper workspace — central inventory, HMS design bible Section 19. The store in-charge's day: receive what
// suppliers deliver (record, inspect, post), receive transfers, pick and send approved requisitions, keep the shelves
// right (stock, expiry, cycle counts) and read the store's ledger. A storekeeper never approves, orders or resolves
// differences; every rule is checked on the server (store rights, maker-checker, vault, inspection).
import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowDownToLine, ArrowUpFromLine, Boxes, CalendarClock, ClipboardCheck, LayoutDashboard, PackagePlus, RefreshCw, ScrollText,
  Send, Truck, Warehouse,
} from 'lucide-react';
import { HmsBadge, HmsKpiRow, HmsNotice, HmsPageHeader, HmsShell, HmsToast, INPUT, useHmsToast } from '../../../components/hms';
import type { HmsNavGroup } from '../../../components/hms';
import type { InvGoodsReceipt, InvRequisition, InvTransfer } from '../../../services/inventoryService';
import { InspectDialog } from '../views/InvPurchasingViews';
import { ReceiveDialog } from '../views/InvTransfersView';
import { locName } from '../invFormat';
import { useStoreData, workableStores } from './useStoreData';
import { CountDialog, IssueDialog, RecordDeliveryDialog } from './StoreDialogs';
import {
  StoreCountsView, StoreDeliveriesView, StoreExpiryView, StoreIncomingView, StoreIssueView, StoreLedgerView, StoreOutgoingView,
  StoreStockView, StoreTodayView,
} from './StoreViews';
import type { StoreActions, StoreViewProps } from './StoreViews';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { BillingAttention } from '../../billing/BillingAttention';
import { StoreTodayV2 } from './StoreTodayV2';
import { storeAttention } from './storeRules';
import type { StoreWork } from './storeRules';

const VIEWS: Record<string, React.FC<StoreViewProps>> = {
  today: StoreTodayView, deliveries: StoreDeliveriesView, incoming: StoreIncomingView, issue: StoreIssueView, outgoing: StoreOutgoingView,
  stock: StoreStockView, expiry: StoreExpiryView, counts: StoreCountsView, ledger: StoreLedgerView,
};
const STORE_KEY = 'nh_storekeeper_store';
const readStore = () => {
  try {
    return localStorage.getItem(STORE_KEY) || '';
  } catch {
    return '';
  }
};

type Dialog =
  | { kind: 'delivery'; poId?: string }
  | { kind: 'inspect'; grn: InvGoodsReceipt }
  | { kind: 'issue'; req: InvRequisition }
  | { kind: 'receive'; tr: InvTransfer }
  | { kind: 'count'; batchId?: string }
  | null;

export const StorekeeperWorkspace: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('tab') || 'today';
  const activeTab = VIEWS[requested] ? requested : 'today';
  const initialFilter = searchParams.get('filter') || undefined;
  const [store, setStore] = useState(readStore);
  const { data, loading, failed, reload } = useStoreData(store);
  const { toast, show, clear } = useHmsToast();
  const [dialog, setDialog] = useState<Dialog>(null);
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I4): Today's work table, attention chip, pages as tables

  const stores = workableStores(data.sources.locations);
  // 10 Dec 2026 (gap §30.8 I7): open on a store this person works (the saved one, else their first); never a guessed code
  const firstStore = stores[0]?.code || '';
  const storeKnown = stores.some((s) => s.code === store);
  if (firstStore && !storeKnown) setStore(firstStore);   // adjusts state while rendering (React's own pattern), once
  const chooseStore = (code: string) => {
    setStore(code);
    try {
      localStorage.setItem(STORE_KEY, code);
    } catch { /* per-device convenience only */ }
  };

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

  const act: StoreActions = {
    recordDelivery: (poId) => setDialog({ kind: 'delivery', poId }),
    inspect: (grn) => setDialog({ kind: 'inspect', grn }),
    issue: (req) => setDialog({ kind: 'issue', req }),
    receive: (tr) => setDialog({ kind: 'receive', tr }),
    count: (batchId) => setDialog({ kind: 'count', batchId }),
  };

  const n = <T,>(v: T[] | null) => (v ? v.length : undefined);
  const arriving = data.incoming ? data.incoming.filter((t) => t.status === 'IN_TRANSIT') : null;
  const sentOpen = data.outgoing ? data.outgoing.filter((t) => t.status === 'IN_TRANSIT') : null;
  const expired = data.expiry ? data.expiry.filter((b) => b.daysToExpiry < 0) : null;
  const soon = data.expiry ? data.expiry.filter((b) => b.daysToExpiry <= 30) : null;
  const waitingCounts = data.sources.counts ? data.sources.counts.filter((c) => c.status === 'Pending approval') : null;
  const overdue = data.ordersDue ? data.ordersDue.filter((o) => o.overdue).length : 0;

  const navGroups: HmsNavGroup[] = [
    { label: 'Overview', items: [{ key: 'today', label: "Today's work", icon: LayoutDashboard }] },
    {
      label: 'Receiving',
      items: [
        { key: 'deliveries', label: 'Deliveries', icon: Truck, count: data.ordersDue && data.toInspect ? data.ordersDue.length + data.toInspect.length : undefined, alert: overdue > 0 },
        { key: 'incoming', label: 'Incoming transfers', icon: ArrowDownToLine, count: n(arriving) },
      ],
    },
    {
      label: 'Issuing',
      items: [
        { key: 'issue', label: 'Requisitions to issue', icon: Send, count: n(data.toIssue) },
        { key: 'outgoing', label: 'Sent from store', icon: ArrowUpFromLine, count: n(sentOpen) },
      ],
    },
    {
      label: 'Shelves',
      items: [
        { key: 'stock', label: 'Store stock', icon: Boxes, count: n(data.stock) },
        { key: 'expiry', label: 'Expiry watch', icon: CalendarClock, count: n(soon), alert: !!expired?.length },
        { key: 'counts', label: 'Cycle counts', icon: ClipboardCheck, count: n(waitingCounts) },
      ],
    },
    { label: 'Records', items: [{ key: 'ledger', label: 'Store ledger', icon: ScrollText }] },
  ];

  const View = VIEWS[activeTab];
  // new look: the page title is the rail page; a Today row opens the dialog its old button opened
  const pageLabel = navGroups.flatMap((g) => g.items).find((i) => i.key === activeTab)?.label || "Today's work";
  const openWork = (w: StoreWork) => {
    if (w.kind === 'overdue' || w.kind === 'due') act.recordDelivery(w.id);
    else if (w.kind === 'inspect') { const g = data.toInspect?.find((x) => x.id === w.id); if (g) act.inspect(g); }
    else if (w.kind === 'issue') { const r = data.toIssue?.find((x) => x.id === w.id); if (r) act.issue(r); }
    else { const t = data.incoming?.find((x) => x.id === w.id); if (t) act.receive(t); }
  };
  const attention = storeAttention({ expired: expired?.length || 0, overdue, toInspect: data.toInspect?.length || 0 })
    .map((a) => ({ key: a.key, tone: a.tone, text: a.text, action: { label: 'Open', onClick: () => goTo(a.go.tab, a.go.filter) } }));
  const stockList = data.stock || [];
  const unavailable = (key: string) => (failed.includes(key) ? 'Unavailable' : 'Loading…');

  return (
    <HmsShell
      navLabel="Storekeeper navigation"
      navGroups={navGroups}
      activeKey={activeTab}
      onNavigate={goTo}
      department={{ name: 'Central Inventory & Stores', scope: data.storeName, roleBadge: 'STORES', roleName: 'Storekeeper', responsibility: 'Receive, issue & count' }}
      roleLabel="Storekeeper"
      crumb="Central Stores · Storekeeper"
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone={failed.length ? 'amber' : 'green'} dot>{failed.length ? 'Partly loaded' : 'Live'}</HmsBadge></span>}
      statusChips={
        <>
        {v2 && <BillingAttention items={attention} />}
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#475569' }}>
          <Warehouse size={16} aria-hidden />
          <select aria-label="Store you are working" style={{ ...INPUT, height: '40px', width: 'auto', minWidth: '180px' }} value={store}
            onChange={(e) => chooseStore(e.target.value)} disabled={stores.length <= 1}>
            {(stores.length ? stores : [{ code: store, name: data.storeName }]).map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
          </select>
        </label>
        </>
      }
      altShortcuts={{
        KeyN: () => act.recordDelivery(),
        KeyC: () => act.count(),
        KeyR: () => { void reload().then(() => show('Refreshed from the ledger')); },
        KeyI: () => goTo('issue'),
      }}
      shortcutHelp={[
        ['Alt+N', 'Record a delivery'],
        ['Alt+C', 'Count a batch'],
        ['Alt+I', 'Requisitions to issue'],
        ['Alt+R', 'Refresh from the ledger'],
      ]}
    >
      <HmsToast toast={toast} onClose={clear} />

      <HmsPageHeader
        title={v2 ? pageLabel : 'Storekeeper Workspace'}
        description={`${data.storeName}: receive deliveries and transfers, pick and send approved requisitions, and keep the shelves matching the ledger.`}
        actions={[
          { label: 'Count', icon: ClipboardCheck, onClick: () => act.count(), shortcutKey: 'C' },
          { label: 'Refresh', icon: RefreshCw, onClick: () => { void reload().then(() => show('Refreshed from the ledger')); }, shortcutKey: 'R' },
          { label: 'Record delivery', icon: PackagePlus, onClick: () => act.recordDelivery(), primary: true, shortcutKey: 'N' },
        ]}
      />

      {(!v2 || activeTab === 'today') && <HmsKpiRow
        items={[
          {
            key: 'deliveries', label: 'Deliveries to receive', unit: 'orders · receipts', loading: loading && !data.ordersDue,
            value: data.ordersDue && data.toInspect ? data.ordersDue.length + data.toInspect.length : null,
            badge: overdue ? { text: `${overdue} OVERDUE`, tone: 'red' } : data.toInspect?.length ? { text: 'TO INSPECT', tone: 'amber' } : data.ordersDue?.length ? { text: 'DUE', tone: 'blue' } : { text: 'CLEAR', tone: 'green' },
            alert: overdue > 0,
            caption: data.ordersDue && data.toInspect ? `${data.ordersDue.length} due · ${data.toInspect.length} to inspect` : unavailable('purchaseOrders'),
            onOpen: () => goTo('deliveries', data.toInspect?.length ? 'inspect' : 'due'), title: 'Open deliveries',
          },
          {
            key: 'issue', label: 'Requisitions to issue', unit: 'approved', loading: loading && !data.toIssue,
            value: data.toIssue ? data.toIssue.length : null,
            badge: data.toIssue?.length ? { text: 'TO PICK', tone: 'amber' } : { text: 'CLEAR', tone: 'green' },
            caption: data.toIssue ? (data.toIssue.length ? 'Pick earliest expiry first' : 'Nothing approved waits here') : unavailable('requisitions'),
            onOpen: () => goTo('issue'), title: 'Open requisitions to issue',
          },
          {
            key: 'incoming', label: 'Transfers arriving', unit: 'in transit', loading: loading && !arriving,
            value: arriving ? arriving.length : null,
            badge: arriving?.length ? { text: 'TO RECEIVE', tone: 'blue' } : { text: 'CLEAR', tone: 'green' },
            caption: arriving ? (sentOpen ? `${sentOpen.length} sent from here still in transit` : '') : unavailable('transfers'),
            onOpen: () => goTo('incoming', 'IN_TRANSIT'), title: 'Open incoming transfers',
          },
          {
            key: 'expiry', label: 'Expiring in 30 days', unit: 'batches here', loading: loading && !soon,
            value: soon ? soon.length : null,
            badge: expired?.length ? { text: `${expired.length} EXPIRED`, tone: 'red' } : soon?.length ? { text: 'WATCH', tone: 'amber' } : { text: 'CLEAR', tone: 'green' },
            alert: !!expired?.length,
            caption: expired ? (expired.length ? 'Expired stock is still on the shelves' : 'Nothing expired here') : unavailable('batches'),
            captionTone: expired?.length ? 'amber' : 'muted',
            onOpen: () => goTo('expiry', expired?.length ? 'expired' : 'd30'), title: 'Open the expiry watch',
          },
        ]}
      />}

      {!loading && failed.length > 0 && <HmsNotice tone="amber">Could not load: {failed.join(', ')}. Those figures show as “—” until the next refresh (Alt+R).</HmsNotice>}

      {v2 && activeTab === 'today'
        ? <StoreTodayV2 key={store} data={data} loading={loading} act={act} onNavigate={goTo} onOpen={openWork} />
        : <View key={`${activeTab}-${store}-${initialFilter || ''}`} data={data} loading={loading} initialFilter={initialFilter} act={act} onNavigate={goTo} />}

      {dialog?.kind === 'delivery' && (
        <RecordDeliveryDialog orders={data.ordersDue || []} initialOrder={dialog.poId} onClose={() => setDialog(null)}
          onDone={(grn) => { done(`${grn} recorded: inspect and post it to put the stock on the shelves.`); goTo('deliveries', 'inspect'); }} />
      )}
      {dialog?.kind === 'inspect' && <InspectDialog grn={dialog.grn} onClose={() => setDialog(null)} onDone={() => done(`${dialog.grn.number} posted: the stock is in ${data.storeName}.`)} />}
      {dialog?.kind === 'issue' && (
        <IssueDialog req={dialog.req} stock={stockList} toName={locName(data.sources.locations, dialog.req.to)} onClose={() => setDialog(null)}
          onDone={() => done(`${dialog.req.number} sent: in transit to ${locName(data.sources.locations, dialog.req.to)}.`)} />
      )}
      {dialog?.kind === 'receive' && <ReceiveDialog tr={dialog.tr} onClose={() => setDialog(null)} onDone={() => done(`${dialog.tr.number} received into ${data.storeName}.`)} />}
      {dialog?.kind === 'count' && (
        <CountDialog store={store} stock={stockList} initialBatch={dialog.batchId} onClose={() => setDialog(null)}
          onDone={(posted) => done(posted ? 'Count posted: the ledger now matches the shelf.' : 'Count recorded: the difference waits for an approver.')} />
      )}
    </HmsShell>
  );
};

export default StorekeeperWorkspace;
