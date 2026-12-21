// Procurement Officer dialogs: order an approved request on agreed terms, move a promised date, cancel an order,
// raise a purchase request. Every rule is checked on the server; its own message is shown when it refuses.
import React, { useState } from 'react';
import { CalendarClock, FilePlus2, ShoppingCart, XCircle } from 'lucide-react';
import { HmsButton, HmsField, HmsModal, HmsNotice, INPUT, TEXTAREA } from '../../../components/hms';
import { inventoryService, serverMessage } from '../../../services/inventoryService';
import type { InvItem, InvPurchaseOrder, InvPurchaseRequest, InvSupplierRecord } from '../../../services/inventoryService';
import { day, qty } from '../invFormat';
import { DEPARTMENTS, inr, PO_TOLERANCE, plusDays } from './procFormat';

const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };
const GRID: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) 80px 140px minmax(0, 1fr)', gap: '10px', alignItems: 'center' };

/* ------------------------------------------------------------------ order an approved request */

export const IssuePoDialog: React.FC<{ pr: InvPurchaseRequest; suppliers: InvSupplierRecord[]; onClose: () => void; onDone: (msg: string) => void }> = ({
  pr, suppliers, onClose, onDone,
}) => {
  const active = suppliers.filter((s) => s.active && (s.status || 'Active').toLowerCase() === 'active');
  const [supplierId, setSupplierId] = useState(pr.supplierId && active.some((s) => s.id === pr.supplierId) ? pr.supplierId : '');
  const sup = active.find((s) => s.id === supplierId) || null;
  const [expected, setExpected] = useState('');   // the date the supplier promised; never guessed
  const [prices, setPrices] = useState<Record<string, string>>(Object.fromEntries(pr.lines.map((l) => [l.id, l.unitCost])));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const approved = pr.lines.reduce((a, l) => a + l.quantity * Number(l.unitCost), 0);
  const total = pr.lines.reduce((a, l) => a + l.quantity * (Number(prices[l.id]) || 0), 0);
  const limit = approved * (1 + PO_TOLERANCE);
  const over = total > limit + 0.001;
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await inventoryService.issuePurchaseOrder(pr.id, { supplierId, expectedDate: expected, prices, note: note.trim() });
      onDone(`${r.poNumber || 'Order'} issued to ${sup?.name || 'the supplier'} for ${inr(total)}.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The order could not be issued.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={`Order ${pr.number}`} width={780} onClose={onClose} busy={busy}
      description={`Approved for ${inr(approved)}. Confirm the supplier, the delivery date they promised and the price agreed per unit. The order may cost at most ${Math.round(PO_TOLERANCE * 100)}% more than approved.`}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={ShoppingCart} onClick={() => void submit()} disabled={busy || !sup || !expected || over}>{busy ? 'Issuing…' : `Issue order · ${inr(total)}`}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 200px', gap: '12px' }}>
          <HmsField label="Supplier" htmlFor="po-sup" required hint={sup ? `${sup.onTimePct === null ? 'No delivery history' : `${sup.onTimePct}% on time`} · lead ${sup.leadDays} days · pays in ${sup.termsDays} days` : undefined}>
            <select id="po-sup" style={INPUT} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">Choose the supplier…</option>
              {active.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
            </select>
          </HmsField>
          <HmsField label="Promised delivery" htmlFor="po-date" required>
            <input id="po-date" type="date" min={plusDays(0)} style={INPUT} value={expected} onChange={(e) => setExpected(e.target.value)} />
          </HmsField>
        </div>
        <div style={{ ...GRID, fontSize: '12px', fontWeight: 600, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          <span>Item</span><span>Qty</span><span>Agreed ₹ / unit</span><span>Approved · last paid</span>
        </div>
        {pr.lines.map((l) => (
          <div key={l.id} style={GRID}>
            <div style={{ fontSize: '14px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={l.item}>{l.item}</div>
            <div style={{ fontSize: '14px' }}>{qty(l.quantity)}</div>
            <input aria-label={`${l.item} agreed unit price`} type="number" min={0} step="0.01" style={INPUT} value={prices[l.id]} onChange={(e) => setPrices({ ...prices, [l.id]: e.target.value })} />
            <div style={{ fontSize: '12px', color: '#64748B' }}>
              {inr(l.unitCost)} approved
              <br />
              {l.lastPaid ? `${inr(l.lastPaid.price)} last paid · ${l.lastPaid.supplier}` : 'Never bought before'}
            </div>
          </div>
        ))}
        {over && <HmsNotice tone="red">{inr(total)} is more than {inr(limit)} (approved value + {Math.round(PO_TOLERANCE * 100)}%). Negotiate the price down or send the request back for approval at the new price.</HmsNotice>}
        <HmsField label="Note to the order" htmlFor="po-note" hint="Optional: quotation reference, who agreed the rate">
          <textarea id="po-note" style={TEXTAREA} value={note} onChange={(e) => setNote(e.target.value)} />
        </HmsField>
        {active.length === 0 && <HmsNotice tone="amber">No active supplier: the supplier master needs one before anything can be ordered.</HmsNotice>}
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

/* ------------------------------------------------------------------ move a promised date / cancel */

export const RescheduleDialog: React.FC<{ po: InvPurchaseOrder; onClose: () => void; onDone: (msg: string) => void }> = ({ po, onClose, onDone }) => {
  const [date, setDate] = useState(po.expected && po.expected >= plusDays(0) ? po.expected : '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await inventoryService.reschedulePurchaseOrder(po.id, date, reason.trim());
      onDone(`${po.number} now due ${day(date)}.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The date could not be changed.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={`New delivery date · ${po.number}`} onClose={onClose} busy={busy}
      description={`Record the date ${po.supplier} has now promised (was ${day(po.expected)}), and what they said. It stays in the order's history.`}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={CalendarClock} onClick={() => void submit()} disabled={busy || !date || reason.trim().length < 5}>{busy ? 'Saving…' : 'Save new date'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <HmsField label="Promised delivery" htmlFor="rs-date" required><input id="rs-date" type="date" min={plusDays(0)} style={INPUT} value={date} onChange={(e) => setDate(e.target.value)} /></HmsField>
        <HmsField label="What the supplier said" htmlFor="rs-why" required hint="At least 5 characters"><textarea id="rs-why" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} /></HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

export const CancelPoDialog: React.FC<{ po: InvPurchaseOrder; onClose: () => void; onDone: (msg: string) => void }> = ({ po, onClose, onDone }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await inventoryService.cancelPurchaseOrder(po.id, reason.trim());
      onDone(`${po.number} cancelled. ${po.prNumber || 'Its request'} is back with Approved requests to order again.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The order could not be cancelled.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={`Cancel ${po.number}`} onClose={onClose} busy={busy}
      description="Only an order nothing has arrived against. Tell the supplier first. Its request returns to Approved so it can be ordered again, e.g. from another supplier."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Keep the order</HmsButton><HmsButton variant="danger" icon={XCircle} onClick={() => void submit()} disabled={busy || reason.trim().length < 5}>{busy ? 'Cancelling…' : 'Cancel order'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <HmsField label="Reason" htmlFor="cx-why" required hint="At least 5 characters"><textarea id="cx-why" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} /></HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

/* ------------------------------------------------------------------ raise a purchase request */

export const RaiseRequestDialog: React.FC<{ items: InvItem[]; suppliers: InvSupplierRecord[]; initialItem?: string | null; suggested?: number; onClose: () => void; onDone: (msg: string) => void }> = ({
  items, suppliers, initialItem, suggested, onClose, onDone,
}) => {
  const choices = items.filter((i) => i.active && !i.controlled).sort((a, b) => a.name.localeCompare(b.name));
  const [itemId, setItemId] = useState(initialItem && choices.some((i) => i.id === initialItem) ? initialItem : choices.length === 1 ? choices[0].id : '');
  const item = choices.find((i) => i.id === itemId) || null;
  const active = suppliers.filter((s) => s.active);
  const defaultSupplier = (it: InvItem | null) => active.find((s) => s.name === it?.supplier)?.id || '';
  const [supplierId, setSupplierId] = useState(defaultSupplier(item));
  const [quantity, setQuantity] = useState(suggested ? String(suggested) : '');
  const [department, setDepartment] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await inventoryService.raisePurchaseRequest({ itemId, quantity: Number(quantity), supplierId: supplierId || null, department, notes: notes.trim() });
      onDone(`${r.number} raised and sent for approval.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The request could not be raised.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title="Raise a purchase request" onClose={onClose} busy={busy}
      description="A request for stock to buy. It goes for approval at the level its value needs; you order it once it is approved. Controlled drugs are bought by Pharmacy."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={FilePlus2} onClick={() => void submit()} disabled={busy || !item || !department || !(Number(quantity) > 0)}>{busy ? 'Raising…' : 'Raise and submit'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <HmsField label="Item" htmlFor="rq-item" required hint={item ? `${qty(item.total)} in stock · reorder at ${qty(item.reorderLevel)}` : undefined}>
          <select id="rq-item" style={INPUT} value={itemId} onChange={(e) => { setItemId(e.target.value); setSupplierId(defaultSupplier(choices.find((i) => i.id === e.target.value) || null)); }}>
            <option value="">Choose an item…</option>
            {choices.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.code})</option>)}
          </select>
        </HmsField>
        <div style={{ display: 'grid', gridTemplateColumns: '140px minmax(0, 1fr)', gap: '12px' }}>
          <HmsField label="Quantity" htmlFor="rq-qty" required><input id="rq-qty" type="number" min={1} style={INPUT} value={quantity} onChange={(e) => setQuantity(e.target.value)} /></HmsField>
          <HmsField label="For" htmlFor="rq-dept" required>
            <select id="rq-dept" style={INPUT} value={department} onChange={(e) => setDepartment(e.target.value)}>
              <option value="">Choose…</option>
              {DEPARTMENTS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </HmsField>
        </div>
        <HmsField label="Preferred supplier" htmlFor="rq-sup">
          <select id="rq-sup" style={INPUT} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">No preference</option>
            {active.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </HmsField>
        <HmsField label="Notes" htmlFor="rq-notes" hint="Optional: why now, consumption trend"><textarea id="rq-notes" style={TEXTAREA} value={notes} onChange={(e) => setNotes(e.target.value)} /></HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};
