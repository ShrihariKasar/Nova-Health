// Lab Admin · Reagents & stock — central inventory phase 3/4b. Stock is the Lab Store balance in the stock ledger:
// old Lab quantities enter it only when the Lab Admin approves a physical opening count; purchases go to Procurement
// and are delivered by inspecting and posting the goods receipt; bench use is recorded (earliest expiry first);
// more can be requested from the Central Store. Every action waits for the server and shows its answer.
import React, { useState } from 'react';
import { Package, Plus, ShoppingCart, Check, X, PackageCheck, PackageMinus, Send, ClipboardCheck } from 'lucide-react';
import {
  HmsMasterDetail, HmsListRow, HmsBadge, HmsButton, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsSection, HmsRow, HmsNotice,
  HmsEmpty, HmsModal, HmsField, INPUT, TEXTAREA, HMS, HmsTone,
} from '../../../components/hms';
import { LabAdminStore, LabStockItem, LabPurchaseRequest, stockState, daysUntil, fmtShort, fmtStamp, inr } from '../data/labAdminStore';
import api from '../../../services/api';
import { LabApi, labApiMode } from '../../../services/labService';
import { inventoryService, serverMessage } from '../../../services/inventoryService';
import { LabAdminViewProps } from './labAdminUi';

const OPEN: LabPurchaseRequest['status'][] = ['Awaiting approval', 'Awaiting Finance', 'Ordered'];
const PR_TONE: Record<LabPurchaseRequest['status'], HmsTone> = {
  'Awaiting approval': 'amber', 'Awaiting Finance': 'amber', Ordered: 'blue', Delivered: 'green', Rejected: 'red',
};
const CHECKS: [string, string][] = [['quantity', 'Quantity matches the delivery note'], ['expiry', 'Expiry dates checked'], ['cold_chain', 'Cold chain kept (if needed)'], ['documents', 'Invoice and documents present']];

type Dialog =
  | { kind: 'purchase'; item: LabStockItem; qty: string; estCost: string }
  | { kind: 'add' }
  | { kind: 'count'; item: LabStockItem }
  | { kind: 'use'; item: LabStockItem }
  | { kind: 'request'; item: LabStockItem }
  | { kind: 'deliver'; pr: LabPurchaseRequest }
  | null;

/** A dialog that runs one server action and shows the server's refusal as it is. */
const ActionModal: React.FC<{ title: string; description?: string; confirm: string; disabled?: boolean; onClose: () => void; onRun: () => Promise<string | null>; children: React.ReactNode }> = ({
  title, description, confirm, disabled, onClose, onRun, children,
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      const err = await onRun();
      if (err) setError(err);
      else onClose();
    } catch (e) {
      setError(serverMessage(e, 'The server refused this.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={title} description={description} onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" onClick={() => void go()} disabled={busy || disabled}>{busy ? 'Saving…' : confirm}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {children}
        {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>{error}</div>}
      </div>
    </HmsModal>
  );
};

export const LabAdminStockView: React.FC<LabAdminViewProps> = ({ data, by, notify, newSignal, initialFilter }) => {
  const { state } = data;
  const { stock, purchases } = state;
  const live = labApiMode();
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'all');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const open = (d: Dialog, init: Record<string, string> = {}) => {
    setForm(init);
    setChecks({});
    setDialog(d);
  };

  // Alt+N from the shell opens "Add item"
  const [seenSignal, setSeenSignal] = useState(newSignal);
  if (newSignal !== seenSignal) {
    setSeenSignal(newSignal);
    if (newSignal > 0) open({ kind: 'add' }, { category: 'Reagent', unit: 'tests', reorderAt: '0', maxLevel: '' });
  }

  /** One Lab Admin change on the server; resolves to the server's own refusal (or null when it worked). Every
   * screen's figures are reloaded either way. */
  const admin = async (path: string, body: unknown) => {
    try {
      await api.post(`/lab/admin/${path}`, body);
      return null;
    } catch (e) {
      return serverMessage(e, 'The server refused this. Nothing was changed.');
    } finally {
      await LabApi.refresh();
    }
  };

  const openPrFor = (id: string) => purchases.filter((p) => p.stockId === id && OPEN.includes(p.status));
  const filters: Record<string, (i: LabStockItem) => boolean> = {
    all: () => true,
    reorder: (i) => i.onHand <= i.reorderAt,
    expiring: (i) => { const d = daysUntil(i.expiry); return d !== null && d <= 30; },
    opening: (i) => !!i.openingPending,
    onorder: (i) => openPrFor(i.id).length > 0,
    Reagent: (i) => i.category === 'Reagent',
    Consumable: (i) => i.category === 'Consumable',
  };
  const q = search.trim().toLowerCase();
  const rank = { 'Below reorder': 0, Expired: 0, 'Expiring soon': 1, 'In stock': 2 } as const;
  const visible = stock
    .filter((i) => (filters[pill] || filters.all)(i) && (!q || [i.name, i.category, i.lot || '', i.supplier || '', i.itemCode || ''].some((v) => v.toLowerCase().includes(q))))
    .sort((a, b) => rank[stockState(a).label] - rank[stockState(b).label] || a.name.localeCompare(b.name));

  const pills = [
    { key: 'all', label: 'All', count: stock.length },
    { key: 'opening', label: 'Opening counts', count: stock.filter(filters.opening).length, tone: 'amber' as const },
    { key: 'reorder', label: 'Below reorder', count: stock.filter(filters.reorder).length, tone: 'red' as const },
    { key: 'expiring', label: 'Expiring ≤30 d', count: stock.filter(filters.expiring).length, tone: 'amber' as const },
    { key: 'onorder', label: 'On order', count: stock.filter(filters.onorder).length },
    { key: 'Reagent', label: 'Reagents', count: stock.filter(filters.Reagent).length },
    { key: 'Consumable', label: 'Consumables', count: stock.filter(filters.Consumable).length },
  ];

  const rows: HmsListRow[] = visible.map((i) => {
    const st = stockState(i);
    const pr = openPrFor(i.id);
    return {
      key: i.id,
      title: i.name,
      badge: i.openingPending ? <HmsBadge tone="amber">COUNT TO APPROVE</HmsBadge> : <HmsBadge tone={st.tone}>{st.label}</HmsBadge>,
      sub: `${i.category}${i.itemCode ? ` · ${i.itemCode}` : ''}${i.lot ? ` · lot ${i.lot}` : ''}${i.expiry ? ` · exp ${fmtShort(i.expiry)}` : ''}`,
      metaLeft: i.openingPending ? `Old record ${i.openingPending.toLocaleString('en-IN')} · not in the ledger yet` : `${i.onHand.toLocaleString('en-IN')} ${i.unit} on hand`,
      metaRight: pr.length ? <span style={{ color: HMS.primaryStrong, fontWeight: 600 }}>{pr[0].code} · {pr[0].status}</span> : `Reorder at ${i.reorderAt.toLocaleString('en-IN')}`,
      progress: { pct: i.maxLevel ? (i.onHand / i.maxLevel) * 100 : 0, doneLabel: 'At max level', tone: i.onHand <= i.reorderAt ? 'red' : 'blue' },
    };
  });

  const decide = async (pr: LabPurchaseRequest, status: 'Ordered' | 'Rejected') => {
    if (!live) {
      LabAdminStore.setPurchaseStatus(pr.id, status, by);
      notify(`${pr.code} ${status === 'Ordered' ? 'approved' : 'rejected'} (demo data in this browser).`);
      return;
    }
    const err = await admin(`purchases/${pr.id}/status/`, { status });
    if (err) notify(err, 'error');
    else notify(status === 'Ordered' ? `${pr.code} approved and sent to Procurement to order.` : `${pr.code} rejected.`);
  };

  const renderDetail = (key: string | null) => {
    const i = stock.find((x) => x.id === key);
    if (!i) return <HmsEmpty>Select a stock item to see levels and purchase requests.</HmsEmpty>;
    const st = stockState(i);
    const d = daysUntil(i.expiry);
    const prs = purchases.filter((p) => p.stockId === i.id);
    const openPrs = prs.filter((p) => OPEN.includes(p.status));
    return (
      <>
        <HmsDetailHeader
          icon={Package}
          title={i.name}
          badge={i.openingPending ? <HmsBadge tone="amber">COUNT TO APPROVE</HmsBadge> : <HmsBadge tone={st.tone}>{st.label}</HmsBadge>}
          subtitle={`${i.category}${i.itemCode ? ` · ${i.itemCode}` : ''}${i.supplier ? ` · ${i.supplier}` : ''}`}
          actions={
            <>
              {live && i.onHand > 0 && <HmsButton icon={PackageMinus} onClick={() => open({ kind: 'use', item: i })}>Record use</HmsButton>}
              {live && i.itemId && <HmsButton icon={Send} onClick={() => open({ kind: 'request', item: i })}>Request from Central Store</HmsButton>}
              <HmsButton variant={i.onHand <= i.reorderAt ? 'primary' : 'secondary'} icon={ShoppingCart}
                onClick={() => open({ kind: 'purchase', item: i, qty: '', estCost: '' }, { qty: String(Math.max(0, i.maxLevel - i.onHand)), estCost: '' })}>
                Raise purchase request
              </HmsButton>
            </>
          }
        />
        <HmsStatStrip
          items={[
            { label: 'On hand', value: `${i.onHand.toLocaleString('en-IN')} ${i.unit}`, note: 'Lab Store ledger', tone: i.onHand <= i.reorderAt ? 'red' : 'default' },
            { label: 'Reorder at', value: i.reorderAt.toLocaleString('en-IN'), note: `Max ${i.maxLevel.toLocaleString('en-IN')}` },
            { label: 'Earliest expiry', value: i.expiry ? fmtShort(i.expiry) : '—', note: d === null ? 'No stock' : d < 0 ? 'Expired' : `${d} days left`, tone: d !== null && d < 0 ? 'red' : d !== null && d <= 30 ? 'amber' : 'default' },
            { label: 'On order', value: openPrs.reduce((n, p) => n + p.qty, 0).toLocaleString('en-IN'), note: openPrs.length ? `${openPrs.length} open request${openPrs.length === 1 ? '' : 's'}` : 'Nothing open' },
          ]}
        />
        <HmsDetailBody>
          {i.openingPending ? (
            <HmsNotice tone="amber" action={live && i.openingCountId ? <HmsButton size="sm" variant="primary" icon={ClipboardCheck} onClick={() => open({ kind: 'count', item: i }, { counted: '', expiry: i.expiry || '', note: '' })}>Count and approve</HmsButton> : undefined}>
              The old Lab list says {i.openingPending.toLocaleString('en-IN')} {i.unit}. It is not in the ledger until you count it and approve the count (it may differ — the difference is recorded).
            </HmsNotice>
          ) : null}
          {i.supplierMatched === false && i.supplier && <HmsNotice tone="amber">Supplier "{i.supplier}" is not on the hospital supplier list yet: Procurement must match it before this item can be ordered.</HmsNotice>}
          {!i.openingPending && i.onHand <= i.reorderAt && openPrs.length === 0 && <HmsNotice tone="red">Below reorder level and nothing on order. Request it from the Central Store or raise a purchase request.</HmsNotice>}
          {d !== null && d < 0 && <HmsNotice tone="red">Lot {i.lot || ''} has expired. Remove it from the bench; the Inventory Manager returns or writes it off.</HmsNotice>}

          <HmsSection title="Purchase requests">
            {prs.length === 0 ? (
              <div style={{ padding: '12px 14px', fontSize: '13px', color: HMS.textSecondary }}>No purchase requests for this item.</div>
            ) : (
              prs.map((p, idx) => (
                <HmsRow
                  key={p.id}
                  last={idx === prs.length - 1}
                  label={`${p.code} · ${p.qty.toLocaleString('en-IN')} ${p.unit} · ${inr(p.estCost)}`}
                  hint={`Raised ${fmtStamp(p.raisedAt)} by ${p.raisedBy}${p.decidedAt ? ` · updated ${fmtStamp(p.decidedAt)}` : ''}${p.status === 'Awaiting Finance' ? ' · over ₹50,000 needs Finance approval' : ''}${p.status === 'Ordered' ? ' · with Procurement; Stores record the delivery' : ''}`}
                  value={
                    p.status === 'Awaiting approval' ? (
                      <span style={{ display: 'flex', gap: '8px' }}>
                        <HmsButton size="sm" variant="danger" icon={X} onClick={() => void decide(p, 'Rejected')}>Reject</HmsButton>
                        <HmsButton size="sm" variant="primary" icon={Check} onClick={() => void decide(p, 'Ordered')}>Approve</HmsButton>
                      </span>
                    ) : p.status === 'Ordered' && live ? (
                      <HmsButton size="sm" icon={PackageCheck} onClick={() => open({ kind: 'deliver', pr: p })}>Inspect delivery</HmsButton>
                    ) : (
                      <HmsBadge tone={PR_TONE[p.status]}>{p.status}</HmsBadge>
                    )
                  }
                />
              ))
            )}
          </HmsSection>

          <HmsSection title="Item details">
            <HmsRow label="Category" value={i.category} />
            <HmsRow label="Unit" value={i.unit} />
            <HmsRow label="Supplier" value={i.supplier || '—'} />
            <HmsRow label="Earliest lot" value={i.lot || '—'} last />
          </HmsSection>
          {!live && <HmsNotice tone="blue">Demo data in this browser: sign in against the server to use the stock ledger.</HmsNotice>}
        </HmsDetailBody>
      </>
    );
  };

  const num = (v: string | undefined) => Number(v || 0);

  return (
    <>
      <HmsMasterDetail
        layout="table"
        tableHeaders={{ title: 'Item', metaLeft: 'Stock', metaRight: 'Requests', badge: 'Status' }}
        listId="lab-stock"
        title="Reagents & stock"
        description="Lab Store stock from the stock ledger. Opening counts, low and expiring stock first; the bar shows level against the max."
        total={stock.length}
        rows={rows}
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search item, code, lot or supplier"
        pills={pills}
        activePill={pill}
        onPill={setPill}
        selectedKey={selected}
        onSelect={setSelected}
        primaryLabel="raise purchase request"
        onPrimary={(id) => {
          const i = stock.find((x) => x.id === id);
          if (i) open({ kind: 'purchase', item: i, qty: '', estCost: '' }, { qty: String(Math.max(0, i.maxLevel - i.onHand)), estCost: '' });
        }}
        headerAction={
          <HmsButton variant="primary" icon={Plus} onClick={() => open({ kind: 'add' }, { category: 'Reagent', unit: 'tests', reorderAt: '0', maxLevel: '' })} title="Add stock item (Alt+N)" aria-keyshortcuts="Alt+N">
            Add item
          </HmsButton>
        }
        detailLabel="Stock item"
        renderDetail={renderDetail}
      />

      {dialog?.kind === 'purchase' && (
        <ActionModal title="Raise purchase request" description={dialog.item.name} confirm="Raise request" onClose={() => setDialog(null)}
          onRun={async () => {
            const qty = num(form.qty), cost = num(form.estCost);
            if (!(qty > 0) || !(cost > 0)) return 'Enter a quantity and an estimated cost above zero.';
            const input = { stockId: dialog.item.id, item: dialog.item.name, qty, unit: dialog.item.unit, estCost: cost };
            if (!live) { notify(`${LabAdminStore.raisePurchase(input, by)} raised (demo data in this browser).`); return null; }
            const err = await admin('purchases/', input);
            if (!err) notify(`Purchase request raised for ${dialog.item.name}${cost > 50000 ? ' · over ₹50,000: Finance approves' : ''}.`);
            return err;
          }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <HmsField label={`Quantity (${dialog.item.unit})`} required hint="Prefilled to reach the max level." htmlFor="lp-qty"><input id="lp-qty" type="number" min={1} style={INPUT} value={form.qty || ''} onChange={(e) => set('qty', e.target.value)} /></HmsField>
            <HmsField label="Estimated cost (₹)" required hint="Over ₹50,000 goes to Finance." htmlFor="lp-cost"><input id="lp-cost" type="number" min={1} style={INPUT} value={form.estCost || ''} onChange={(e) => set('estCost', e.target.value)} /></HmsField>
          </div>
        </ActionModal>
      )}

      {dialog?.kind === 'add' && (
        <ActionModal title="Add stock item" description="A new item starts with no stock: it arrives through a goods receipt, or stock already on the shelf is recorded as an opening count." confirm="Add item" onClose={() => setDialog(null)}
          onRun={async () => {
            const name = (form.name || '').trim(), unit = (form.unit || '').trim(), reorder = num(form.reorderAt), max = num(form.maxLevel);
            if (!name || !unit || max <= 0 || reorder < 0 || reorder >= max) return 'Name, unit and a reorder level below the max level are required.';
            const body = { name, category: form.category || 'Reagent', unit, onHand: 0, reorderAt: reorder, maxLevel: max, supplier: (form.supplier || '').trim() };
            if (!live) { LabAdminStore.addStockItem({ id: `stk-${Date.now()}`, ...body, category: body.category as LabStockItem['category'] }, by); notify(`${name} added (demo data in this browser).`); return null; }
            const err = await admin('stock/', body);
            if (!err) notify(`${name} added to the Lab list${body.supplier ? '' : ' · add its supplier before ordering'}.`);
            return err;
          }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 1fr', gap: '12px' }}>
            <HmsField label="Item name" required htmlFor="la-name"><input id="la-name" style={INPUT} value={form.name || ''} onChange={(e) => set('name', e.target.value)} /></HmsField>
            <HmsField label="Category" htmlFor="la-cat"><select id="la-cat" style={INPUT} value={form.category} onChange={(e) => set('category', e.target.value)}><option>Reagent</option><option>Consumable</option><option>Calibrator</option></select></HmsField>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px' }}>
            <HmsField label="Unit" required htmlFor="la-unit"><input id="la-unit" style={INPUT} value={form.unit || ''} onChange={(e) => set('unit', e.target.value)} /></HmsField>
            <HmsField label="Reorder at" required htmlFor="la-re"><input id="la-re" type="number" min={0} style={INPUT} value={form.reorderAt || ''} onChange={(e) => set('reorderAt', e.target.value)} /></HmsField>
            <HmsField label="Max level" required htmlFor="la-max"><input id="la-max" type="number" min={1} style={INPUT} value={form.maxLevel || ''} onChange={(e) => set('maxLevel', e.target.value)} /></HmsField>
          </div>
          <HmsField label="Supplier" hint="Matched to the hospital supplier list by exact name; otherwise Procurement matches it." htmlFor="la-sup"><input id="la-sup" style={INPUT} value={form.supplier || ''} onChange={(e) => set('supplier', e.target.value)} /></HmsField>
        </ActionModal>
      )}

      {dialog?.kind === 'count' && (
        <ActionModal title={`Opening count · ${dialog.item.name}`} description={`Count what is on the shelf. The old Lab list says ${dialog.item.openingPending} ${dialog.item.unit}; the ledger opens with your count.`} confirm="Approve count" onClose={() => setDialog(null)}
          onRun={async () => {
            if ((form.counted || '') === '') return 'Enter the quantity you counted.';
            await inventoryService.decideOpeningCount(dialog.item.openingCountId as string, true, Number(form.counted), form.expiry || null, form.note || '');
            await LabApi.refresh();
            notify(`${dialog.item.name}: count approved, ${form.counted} ${dialog.item.unit} in the Lab Store ledger.`);
            return null;
          }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <HmsField label="Counted quantity" required htmlFor="oc-n"><input id="oc-n" type="number" min={0} style={INPUT} value={form.counted || ''} onChange={(e) => set('counted', e.target.value)} /></HmsField>
            <HmsField label="Expiry on the stock" hint="Required if the old record has none" htmlFor="oc-exp"><input id="oc-exp" type="date" style={INPUT} value={form.expiry || ''} onChange={(e) => set('expiry', e.target.value)} /></HmsField>
          </div>
          <HmsField label="How it was counted (optional)" htmlFor="oc-note"><textarea id="oc-note" style={TEXTAREA} value={form.note || ''} onChange={(e) => set('note', e.target.value)} /></HmsField>
        </ActionModal>
      )}

      {dialog?.kind === 'use' && (
        <ActionModal title={`Record use · ${dialog.item.name}`} description="Taken from the earliest-expiring usable batch in the Lab Store." confirm="Record use" onClose={() => setDialog(null)}
          onRun={async () => {
            await inventoryService.recordUse(dialog.item.itemId as string, num(form.qty), form.reason || '', 'LAB-STORE');
            await LabApi.refresh();
            notify(`${form.qty} ${dialog.item.unit} of ${dialog.item.name} recorded as used.`);
            return null;
          }}>
          <HmsField label={`Quantity (${dialog.item.unit})`} required hint={`${dialog.item.onHand} on hand`} htmlFor="use-q"><input id="use-q" type="number" min={1} style={INPUT} value={form.qty || ''} onChange={(e) => set('qty', e.target.value)} /></HmsField>
          <HmsField label="What it was used for" required htmlFor="use-r"><input id="use-r" style={INPUT} value={form.reason || ''} onChange={(e) => set('reason', e.target.value)} /></HmsField>
        </ActionModal>
      )}

      {dialog?.kind === 'request' && (
        <ActionModal title={`Request ${dialog.item.name}`} description="From the Central Store to the Lab Store. Approved at the level for its value, then picked and sent." confirm="Raise request" onClose={() => setDialog(null)}
          onRun={async () => {
            const r = await inventoryService.raiseRequisition({ from: 'CS', to: 'LAB-STORE', reason: form.reason || '', lines: [{ itemId: dialog.item.itemId as string, quantity: num(form.qty) }] });
            notify(`${r.number} raised · ${r.requiredLevelLabel} approves.`);
            return null;
          }}>
          <HmsField label={`Quantity (${dialog.item.unit})`} required htmlFor="rq-q"><input id="rq-q" type="number" min={1} style={INPUT} value={form.qty || ''} onChange={(e) => set('qty', e.target.value)} /></HmsField>
          <HmsField label="What it is for" required htmlFor="rq-r"><input id="rq-r" style={INPUT} value={form.reason || ''} onChange={(e) => set('reason', e.target.value)} /></HmsField>
        </ActionModal>
      )}

      {dialog?.kind === 'deliver' && (
        <ActionModal title={`Inspect delivery · ${dialog.pr.code}`} description="Delivered means the goods receipt is inspected and posted at the Lab Store. If any check fails, don't post: tell Procurement." confirm="Post receipt"
          disabled={!CHECKS.every(([k]) => checks[k])} onClose={() => setDialog(null)}
          onRun={async () => {
            const err = await admin(`purchases/${dialog.pr.id}/status/`, { status: 'Delivered', checks });
            if (!err) notify(`${dialog.pr.code} delivered: ${dialog.pr.qty} ${dialog.pr.unit} posted to the Lab Store ledger.`);
            return err;
          }}>
          {CHECKS.map(([k, label]) => (
            <button key={k} type="button" role="checkbox" aria-checked={!!checks[k]} onClick={() => setChecks((c) => ({ ...c, [k]: !c[k] }))}
              style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', borderRadius: '10px', border: `1px solid ${checks[k] ? '#BBF7D0' : '#E5E7EB'}`, background: checks[k] ? '#F0FDF4' : '#fff', fontSize: '14px', textAlign: 'left', cursor: 'pointer' }}>
              <span aria-hidden style={{ width: '18px', height: '18px', borderRadius: '4px', border: '1.5px solid #94A3B8', background: checks[k] ? '#16A34A' : '#fff', color: '#fff', fontSize: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{checks[k] ? '✓' : ''}</span>
              {label}
            </button>
          ))}
        </ActionModal>
      )}
    </>
  );
};

export default LabAdminStockView;
