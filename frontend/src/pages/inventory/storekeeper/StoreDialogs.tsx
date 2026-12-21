// Storekeeper dialogs: record a delivery against an order, pick and send a requisition, count a batch.
// Every rule is checked on the server; the server's own message is shown when it refuses.
import React, { useMemo, useState } from 'react';
import { PackagePlus, Send, ClipboardCheck } from 'lucide-react';
import { HmsButton, HmsField, HmsModal, HmsNotice, INPUT, TEXTAREA } from '../../../components/hms';
import { inventoryService, serverMessage } from '../../../services/inventoryService';
import type { InvPurchaseOrder, InvRequisition } from '../../../services/inventoryService';
import type { StoreBatch } from './useStoreData';
import { fefoPlan } from './storePlan';
import { day, qty } from '../invFormat';

const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };
const GRID: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) 90px minmax(0, 1fr) 150px', gap: '10px', alignItems: 'end' };
const todayIso = () => new Date().toISOString().slice(0, 10);

/* ------------------------------------------------------------------ record a delivery */

export const RecordDeliveryDialog: React.FC<{ orders: InvPurchaseOrder[]; initialOrder?: string | null; onClose: () => void; onDone: (grn: string) => void }> = ({
  orders, initialOrder, onClose, onDone,
}) => {
  const [poId, setPoId] = useState(initialOrder || (orders.length === 1 ? orders[0].id : ''));
  const po = orders.find((o) => o.id === poId) || null;
  const [invoice, setInvoice] = useState('');
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<Record<string, { quantity: string; batch: string; expiry: string }>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const open = (po?.lines || []).filter((l) => l.outstanding > 0);
  const row = (id: string) => rows[id] || { quantity: '', batch: '', expiry: '' };
  const set = (id: string, patch: Partial<{ quantity: string; batch: string; expiry: string }>) =>
    setRows({ ...rows, [id]: { ...row(id), ...patch } });

  const submit = async () => {
    if (!po) return;
    setBusy(true);
    setError('');
    try {
      const lines = open.map((l) => {
        const r = row(l.id);
        return { poItemId: l.id, quantity: Number(r.quantity) || 0, batchNumber: r.batch.trim(), expiryDate: r.expiry };
      }).filter((l) => l.quantity > 0);
      const grn = await inventoryService.recordDelivery(po.id, invoice.trim(), lines, note.trim());
      onDone(grn.number);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The delivery could not be recorded.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <HmsModal title="Record a delivery" width={760} onClose={onClose} busy={busy}
      description="Enter what the supplier actually brought, from the packs and the delivery note. Nothing enters stock until the receipt is inspected and posted."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={PackagePlus} onClick={() => void submit()} disabled={busy || !po || invoice.trim().length < 3 || !open.some((l) => Number(rows[l.id]?.quantity) > 0)}>{busy ? 'Saving…' : 'Record delivery'}</HmsButton></>}>
      {orders.length === 0 ? (
        <HmsNotice tone="blue">No open order is due at this store.</HmsNotice>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <HmsField label="Purchase order" htmlFor="dl-po" required>
            <select id="dl-po" style={INPUT} value={poId} onChange={(e) => { setPoId(e.target.value); setRows({}); }}>
              <option value="">Choose the order…</option>
              {orders.map((o) => <option key={o.id} value={o.id}>{o.number} · {o.supplier}{o.expected ? ` · due ${day(o.expected)}` : ''}</option>)}
            </select>
          </HmsField>
          <HmsField label="Supplier invoice / delivery note no." htmlFor="dl-inv" required>
            <input id="dl-inv" style={INPUT} value={invoice} onChange={(e) => setInvoice(e.target.value)} placeholder="e.g. INV-24519" />
          </HmsField>
          {open.some((l) => l.controlled) && <HmsNotice tone="amber">This order has controlled drugs: they are received into the Pharmacy Vault by Pharmacy staff, not at this store.</HmsNotice>}
          <div style={{ ...GRID, fontSize: '12px', fontWeight: 600, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            <span>Item (still on order)</span><span>Qty</span><span>Batch no.</span><span>Expiry</span>
          </div>
          {open.map((l) => {
            const r = row(l.id);
            return (
              <div key={l.id} style={GRID}>
                <div style={{ fontSize: '14px', minWidth: 0 }}>
                  <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={l.item}>{l.item}</div>
                  <div style={{ fontSize: '12px', color: '#64748B' }}>{qty(l.outstanding)} of {qty(l.ordered)} to come{l.coldChain ? ' · cold chain' : ''}</div>
                </div>
                <input aria-label={`${l.item} quantity delivered`} type="number" min={0} max={l.outstanding} style={INPUT} value={r.quantity} onChange={(e) => set(l.id, { quantity: e.target.value })} />
                <input aria-label={`${l.item} batch number`} style={INPUT} value={r.batch} onChange={(e) => set(l.id, { batch: e.target.value })} placeholder="From the pack" />
                <input aria-label={`${l.item} expiry date`} type="date" min={todayIso()} style={INPUT} value={r.expiry} onChange={(e) => set(l.id, { expiry: e.target.value })} />
              </div>
            );
          })}
          <HmsField label="Note" htmlFor="dl-note" hint="Optional: damaged cartons, short shipment, driver details">
            <textarea id="dl-note" style={TEXTAREA} value={note} onChange={(e) => setNote(e.target.value)} />
          </HmsField>
          {error && <div role="alert" style={ERR}>{error}</div>}
        </div>
      )}
    </HmsModal>
  );
};

/* ------------------------------------------------------------------ pick and send a requisition */

export const IssueDialog: React.FC<{ req: InvRequisition; stock: StoreBatch[]; toName: string; onClose: () => void; onDone: () => void }> = ({
  req, stock, toName, onClose, onDone,
}) => {
  const plan = useMemo(() => fefoPlan(req, stock), [req, stock]);
  const short = plan.filter((p) => p.short > 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await inventoryService.requisitionAction(req.id, 'send');
      onDone();
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The requisition could not be sent.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={`Pick and send ${req.number}`} width={640} onClose={onClose} busy={busy}
      description={`Pick these batches (earliest expiry first), pack them and send them to ${toName}. The stock leaves this store and is in transit until ${toName} confirms it.`}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={Send} onClick={() => void submit()} disabled={busy || short.length > 0}>{busy ? 'Sending…' : 'Picked · send'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {short.length > 0 && <HmsNotice tone="red">Not enough usable stock here for {short.map((p) => `${p.item} (short ${p.short})`).join(', ')}. Tell the Inventory Manager; nothing is sent.</HmsNotice>}
        {plan.map((p) => (
          <div key={p.item} style={{ border: '1px solid #E5E7EB', borderRadius: '10px', padding: '12px 14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', fontWeight: 600 }}>
              <span>{p.item}</span><span>{qty(p.wanted)}</span>
            </div>
            {p.picks.map((k) => (
              <div key={k.batch} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#475569', marginTop: '6px' }}>
                <span>Batch <span style={{ fontFamily: 'monospace' }}>{k.batch}</span> · exp {day(k.expiry)}</span><span>take {qty(k.take)}</span>
              </div>
            ))}
          </div>
        ))}
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

/* ------------------------------------------------------------------ count a batch */

const COUNT_REASONS = ['Cycle count', 'Spot check', 'Damage found', 'Discrepancy on issue'];

export const CountDialog: React.FC<{ store: string; stock: StoreBatch[]; initialBatch?: string | null; onClose: () => void; onDone: (posted: boolean) => void }> = ({
  store, stock, initialBatch, onClose, onDone,
}) => {
  const countable = stock.filter((b) => !b.controlled);
  const [batchId, setBatchId] = useState(initialBatch && countable.some((b) => b.id === initialBatch) ? initialBatch : countable.length === 1 ? countable[0].id : '');
  const b = countable.find((x) => x.id === batchId) || null;
  const [counted, setCounted] = useState('');
  const [reason, setReason] = useState(COUNT_REASONS[0]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const diff = b && counted !== '' ? Number(counted) - b.here : null;
  const submit = async () => {
    if (!b) return;
    setBusy(true);
    setError('');
    try {
      const r = await inventoryService.raiseCount(b.id, store, Number(counted), reason, note.trim());
      onDone(String((r as { status?: string }).status || '') === 'Posted');
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The count could not be recorded.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title="Count a batch" onClose={onClose} busy={busy}
      description="Count the shelf, then enter what you found. A difference within the limit posts at once; a bigger one waits for an approver. Controlled drugs are counted in the witnessed controlled-drug stock-take."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={ClipboardCheck} onClick={() => void submit()} disabled={busy || !b || counted === '' || Number(counted) < 0}>{busy ? 'Saving…' : 'Record count'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <HmsField label="Batch" htmlFor="ct-batch" required>
          <select id="ct-batch" style={INPUT} value={batchId} onChange={(e) => { setBatchId(e.target.value); setCounted(''); }}>
            <option value="">Choose the batch…</option>
            {countable.map((x) => <option key={x.id} value={x.id}>{x.item} · {x.batch} · exp {day(x.expiry)}</option>)}
          </select>
        </HmsField>
        <HmsField label="Counted on the shelf" htmlFor="ct-qty" required hint={b ? `The ledger says ${qty(b.here)} here${diff !== null && diff !== 0 ? ` · difference ${diff > 0 ? '+' : ''}${diff}` : ''}` : undefined}>
          <input id="ct-qty" type="number" min={0} style={INPUT} value={counted} onChange={(e) => setCounted(e.target.value)} />
        </HmsField>
        <HmsField label="Reason" htmlFor="ct-reason" required>
          <select id="ct-reason" style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)}>
            {COUNT_REASONS.map((r) => <option key={r}>{r}</option>)}
          </select>
        </HmsField>
        <HmsField label="Note" htmlFor="ct-note" hint="Optional: where it was found, damage seen">
          <textarea id="ct-note" style={TEXTAREA} value={note} onChange={(e) => setNote(e.target.value)} />
        </HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};
