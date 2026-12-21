// "Stock" inside a department's own workspace (central inventory plan §14.2): my stock (this department's locations),
// request items from the Central Store, my requests, stock arriving (receive it), record use. Staff never leave their
// workspace; every figure comes from the stock ledger and every action is checked on the server.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Boxes, ClipboardList, PackageMinus, Send, Truck } from 'lucide-react';
import {
  HmsMasterDetail, HmsListRow, HmsBadge, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsSection, HmsRow, HmsEmpty, HmsNotice,
  HmsButton, HmsField, HmsModal, HmsToast, INPUT, TEXTAREA, resolveActiveKey, useHmsToast,
} from '../hms';
import { inventoryService, serverMessage, InvBatch, InvItem, InvLocation, InvRequisition, InvTransfer } from '../../services/inventoryService';
import { ReceiveDialog } from '../../pages/inventory/views/InvTransfersView';
import { BatchActions } from './BatchActions';

const STORE: Record<string, string> = { PHARMACY: 'PH-STORE', LAB: 'LAB-STORE' };
const fmt = (n: number) => n.toLocaleString('en-IN');
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

interface Data { items: InvItem[] | null; batches: InvBatch[] | null; locations: InvLocation[] | null; requisitions: InvRequisition[] | null; transfers: InvTransfer[] | null }

type Dialog = { kind: 'request'; item: InvItem } | { kind: 'use'; item: InvItem } | { kind: 'receive'; tr: InvTransfer } | null;

const QtyReasonDialog: React.FC<{
  title: string; description: string; confirm: string; max?: number; onClose: () => void; onSubmit: (qty: number, reason: string) => Promise<void>;
}> = ({ title, description, confirm, max, onClose, onSubmit }) => {
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await onSubmit(Number(qty), reason.trim());
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The server refused this.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={title} description={description} onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" onClick={() => void go()} disabled={busy}>{busy ? 'Saving…' : confirm}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <HmsField label="Quantity" required hint={max !== undefined ? `${fmt(max)} here now` : undefined} htmlFor="ds-qty">
          <input id="ds-qty" type="number" min={1} style={INPUT} value={qty} onChange={(e) => setQty(e.target.value)} />
        </HmsField>
        <HmsField label="What it is for" required htmlFor="ds-reason"><textarea id="ds-reason" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} /></HmsField>
        {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>{error}</div>}
      </div>
    </HmsModal>
  );
};

export const DepartmentStockSection: React.FC<{
  department: 'PHARMACY' | 'LAB';
  /** The workspace's own messages, if it has them; otherwise the section shows its own. */
  notify?: (m: string, t?: 'success' | 'error') => void;
  canRecordUse?: boolean;
  batchActions?: boolean;
}> = ({ department, notify: outer, canRecordUse = false, batchActions = false }) => {
  const own = useHmsToast();
  const notify = outer || own.show;
  const [data, setData] = useState<Data>({ items: null, batches: null, locations: null, requisitions: null, transfers: null });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('stock');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);

  const fetchAll = useCallback(
    () =>
      Promise.allSettled([inventoryService.items(), inventoryService.batches(), inventoryService.locations(), inventoryService.requisitions(), inventoryService.transfers()]).then(
        ([i, b, l, r, t]) => {
          setData({
            items: i.status === 'fulfilled' ? i.value : null,
            batches: b.status === 'fulfilled' ? b.value : null,
            locations: l.status === 'fulfilled' ? l.value : null,
            requisitions: r.status === 'fulfilled' ? r.value : null,
            transfers: t.status === 'fulfilled' ? t.value : null,
          });
          setLoading(false);
        },
      ),
    [],
  );
  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);
  const reload = () => {
    setLoading(true);
    void fetchAll();
  };

  const mine = useMemo(() => new Set((data.locations || []).filter((l) => l.department === department && l.type !== 'TRANSIT').map((l) => l.code)), [data.locations, department]);
  const here = (byLocation: Record<string, number>) => Object.entries(byLocation).filter(([c]) => mine.has(c)).reduce((s, [, n]) => s + n, 0);
  const items = useMemo(() => (data.items || []).filter((i) => (department === 'LAB' ? i.type !== 'MEDICINE' : i.type === 'MEDICINE') && i.active), [data.items, department]);
  const batchesHere = (data.batches || []).filter((b) => Object.keys(b.byLocation).some((c) => mine.has(c)));
  const requests = (data.requisitions || []).filter((r) => mine.has(r.to));
  const arriving = (data.transfers || []).filter((t) => mine.has(t.to) && t.status === 'IN_TRANSIT');
  const low = (i: InvItem) => i.reorderLevel > 0 && here(i.byLocation) < i.reorderLevel;

  const q = search.trim().toLowerCase();
  const m = (s: string) => !q || s.toLowerCase().includes(q);
  let rows: HmsListRow[] = [];
  if (pill === 'stock' || pill === 'low') {
    rows = items.filter((i) => (pill === 'stock' || low(i)) && m(`${i.name} ${i.code}`)).map((i) => {
      const n = here(i.byLocation);
      return {
        key: `i:${i.id}`, title: i.name,
        badge: n === 0 ? <HmsBadge tone="red">OUT</HmsBadge> : low(i) ? <HmsBadge tone="amber">LOW</HmsBadge> : <HmsBadge tone="green">IN STOCK</HmsBadge>,
        sub: <><span style={{ fontFamily: 'monospace' }}>{i.code}</span>{i.controlled ? ' · controlled' : ''}</>,
        metaLeft: Object.entries(i.byLocation).filter(([c]) => mine.has(c)).map(([c, k]) => `${c} ${fmt(k)}`).join(' · ') || 'none here',
        metaRight: `${fmt(n)} ${i.unit.toLowerCase()}`,
      };
    });
  } else if (pill === 'expiring') {
    rows = batchesHere.filter((b) => (b.daysToExpiry <= 30 || b.quarantined) && m(`${b.item} ${b.batch}`)).map((b) => ({
      key: `b:${b.id}`, title: b.item,
      badge: b.daysToExpiry < 0 ? <HmsBadge tone="red">EXPIRED</HmsBadge> : b.quarantined ? <HmsBadge tone="red">QUARANTINE</HmsBadge> : <HmsBadge tone="amber">{b.daysToExpiry} DAYS</HmsBadge>,
      sub: <span style={{ fontFamily: 'monospace' }}>{b.batch}</span>, metaLeft: `expires ${day(b.expiry)}`, metaRight: `${fmt(here(b.byLocation))} here`,
    }));
  } else if (pill === 'requests') {
    rows = requests.filter((r) => m(`${r.number} ${r.lines.map((l) => l.item).join(' ')}`)).map((r) => ({
      key: `r:${r.id}`, title: `${r.number} · ${r.lines.map((l) => l.item).join(', ')}`, badge: <HmsBadge tone={r.status === 'SUBMITTED' ? 'amber' : r.status.startsWith('RECEIVED') ? 'green' : r.status === 'REJECTED' ? 'red' : 'blue'}>{r.statusLabel}</HmsBadge>,
      sub: `${r.from} → ${r.to}`, metaLeft: when(r.requestedAt),
    }));
  } else {
    rows = arriving.filter((t) => m(`${t.number} ${t.lines.map((l) => l.item).join(' ')}`)).map((t) => ({
      key: `t:${t.id}`, title: `${t.number} · from ${t.from}`, badge: <HmsBadge tone="amber">IN TRANSIT</HmsBadge>,
      sub: t.lines.map((l) => `${l.item} × ${l.sent}`).join(', '), metaLeft: when(t.sentAt),
    }));
  }
  const activeKey = resolveActiveKey(rows, selected);
  const item = activeKey?.startsWith('i:') ? items.find((x) => `i:${x.id}` === activeKey) || null : null;
  const batch = activeKey?.startsWith('b:') ? batchesHere.find((x) => `b:${x.id}` === activeKey) || null : null;
  const req = activeKey?.startsWith('r:') ? requests.find((x) => `r:${x.id}` === activeKey) || null : null;
  const tr = activeKey?.startsWith('t:') ? arriving.find((x) => `t:${x.id}` === activeKey) || null : null;
  const store = STORE[department];

  const detail = () => {
    if (item) {
      const n = here(item.byLocation);
      const bs = batchesHere.filter((b) => b.itemId === item.id);
      return (
        <>
          <HmsDetailHeader icon={Boxes} title={item.name} badge={item.controlled ? <HmsBadge tone="red">CONTROLLED</HmsBadge> : undefined} subtitle={<span style={{ fontFamily: 'monospace' }}>{item.code}</span>}
            actions={<>
              {!item.controlled && <HmsButton variant={low(item) ? 'primary' : 'secondary'} icon={Send} onClick={() => setDialog({ kind: 'request', item })}>Request from Central Store</HmsButton>}
              {canRecordUse && n > 0 && <HmsButton icon={PackageMinus} onClick={() => setDialog({ kind: 'use', item })}>Record use</HmsButton>}
            </>} />
          <HmsStatStrip items={[
            { label: 'Here', value: fmt(n), note: item.unit.toLowerCase(), tone: n === 0 ? 'red' : low(item) ? 'amber' : 'default' },
            { label: 'Reorder level', value: item.reorderLevel ? fmt(item.reorderLevel) : '—' },
            { label: 'Hospital total', value: fmt(item.total), note: 'all locations' },
            { label: 'Arriving', value: fmt(arriving.flatMap((t) => t.lines).filter((l) => l.item === item.name).reduce((s, l) => s + l.sent, 0)) },
          ]} />
          <HmsDetailBody>
            <HmsSection title={`Batches here (${bs.length})`}>
              {bs.length === 0 ? <HmsRow label="No batches here" last /> : bs.map((b, i, arr) => (
                <HmsRow key={b.id} label={<span style={{ fontFamily: 'monospace' }}>{b.batch}</span>} hint={`Expires ${day(b.expiry)}${b.daysToExpiry < 0 ? ' · EXPIRED' : ''}${b.quarantined ? ' · quarantined' : ''}`} value={fmt(here(b.byLocation))} last={i === arr.length - 1} />
              ))}
            </HmsSection>
            {item.controlled && <HmsNotice tone="blue">Controlled drug: kept in the Pharmacy Vault, never requested between stores; every movement is in the register.</HmsNotice>}
          </HmsDetailBody>
        </>
      );
    }
    if (batch) {
      return (
        <>
          <HmsDetailHeader icon={Boxes} title={batch.item} subtitle={<span style={{ fontFamily: 'monospace' }}>{batch.batch}</span>} badge={batch.controlled ? <HmsBadge tone="red">CONTROLLED</HmsBadge> : undefined} />
          <HmsStatStrip items={[
            { label: 'Expires', value: day(batch.expiry), tone: batch.daysToExpiry < 0 ? 'red' : 'amber' },
            { label: 'Here', value: fmt(here(batch.byLocation)) }, { label: 'Status', value: batch.quarantined ? 'Quarantined' : batch.status },
          ]} />
          <HmsDetailBody>
            {batchActions ? <HmsSection title="Actions"><div style={{ padding: '12px 14px' }}><BatchActions batch={batch} onChanged={reload} notify={notify} /></div></HmsSection>
              : <HmsNotice tone="amber">Tell the Inventory Manager: they return it to the supplier or write it off.</HmsNotice>}
          </HmsDetailBody>
        </>
      );
    }
    if (req) {
      return (
        <>
          <HmsDetailHeader icon={ClipboardList} title={req.number} badge={<HmsBadge tone="gray">{req.statusLabel}</HmsBadge>} subtitle={`${req.from} → ${req.to} · ${req.requiredLevelLabel}`} />
          <HmsDetailBody>
            <HmsSection title="Lines">{req.lines.map((l, i, arr) => <HmsRow key={l.itemId} label={l.item} value={fmt(l.quantity)} last={i === arr.length - 1} />)}</HmsSection>
            <HmsSection title="Request"><HmsRow label="Raised by" value={req.requestedBy || '—'} hint={when(req.requestedAt)} /><HmsRow label="Decided by" value={req.decidedBy || '—'} /><HmsRow label="Note" value={req.decisionNote || req.reason} last /></HmsSection>
          </HmsDetailBody>
        </>
      );
    }
    if (tr) {
      return (
        <>
          <HmsDetailHeader icon={Truck} title={tr.number} badge={<HmsBadge tone="amber">IN TRANSIT</HmsBadge>} subtitle={`from ${tr.from} · sent by ${tr.sentBy || '—'} · ${when(tr.sentAt)}`}
            actions={<HmsButton variant="primary" onClick={() => setDialog({ kind: 'receive', tr })}>Receive</HmsButton>} />
          <HmsDetailBody>
            <HmsSection title="Lines">{tr.lines.map((l, i, arr) => <HmsRow key={l.id} label={`${l.item} · ${l.batch}`} value={fmt(l.sent)} last={i === arr.length - 1} />)}</HmsSection>
            <HmsNotice tone="blue">Count what arrived; anything short stays in transit for the Inventory Manager. The person who sent it cannot confirm it.</HmsNotice>
          </HmsDetailBody>
        </>
      );
    }
    return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
  };

  const deptName = department === 'LAB' ? 'Lab' : 'Pharmacy';
  return (
    <>
      {!outer && <HmsToast toast={own.toast} onClose={own.clear} />}
      <HmsMasterDetail
        listId={`dept-stock-${department}`}
        title={`${deptName} stock`}
        description={`Stock at the ${deptName}'s own locations, from the stock ledger; request more from the Central Store.`}
        total={items.length}
        rows={rows}
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search item, code or batch"
        pills={[
          { key: 'stock', label: 'My stock', count: items.length },
          { key: 'low', label: 'Below reorder', count: items.filter(low).length, tone: 'amber' },
          { key: 'expiring', label: 'Expiring', count: batchesHere.filter((b) => b.daysToExpiry <= 30 || b.quarantined).length, tone: 'red' },
          { key: 'requests', label: 'My requests', count: requests.length },
          { key: 'arriving', label: 'Arriving', count: arriving.length },
        ]}
        activePill={pill}
        onPill={(k) => { setPill(k); setSelected(null); }}
        selectedKey={activeKey}
        onSelect={setSelected}
        primaryLabel="view"
        detailLabel="Stock"
        emptyText={loading ? 'Loading stock…' : data.items ? 'Nothing here.' : 'Stock could not be loaded.'}
        renderDetail={detail}
      />
      {dialog?.kind === 'request' && (
        <QtyReasonDialog title={`Request ${dialog.item.name}`} description={`From the Central Store to ${store}. Approval at the level for its value; the store then picks and sends it.`} confirm="Raise request"
          onClose={() => setDialog(null)}
          onSubmit={async (qty, reason) => {
            const r = await inventoryService.raiseRequisition({ from: 'CS', to: store, reason, lines: [{ itemId: dialog.item.id, quantity: qty }] });
            notify(`${r.number} raised · ${r.requiredLevelLabel} approves.`);
            reload();
          }} />
      )}
      {dialog?.kind === 'use' && (
        <QtyReasonDialog title={`Record use · ${dialog.item.name}`} description="Taken from the earliest-expiring usable batch here." confirm="Record use" max={here(dialog.item.byLocation)}
          onClose={() => setDialog(null)}
          onSubmit={async (qty, reason) => {
            await inventoryService.recordUse(dialog.item.id, qty, reason, store);
            notify(`${qty} ${dialog.item.unit.toLowerCase()} of ${dialog.item.name} recorded as used.`);
            reload();
          }} />
      )}
      {dialog?.kind === 'receive' && <ReceiveDialog tr={dialog.tr} onClose={() => setDialog(null)} onDone={() => { notify('Receipt recorded.'); reload(); }} />}
    </>
  );
};
