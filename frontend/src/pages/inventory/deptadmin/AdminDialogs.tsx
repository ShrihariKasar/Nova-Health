// Inventory Department Admin dialogs: decide an approval, set a department budget, set a reorder rule.
// The server checks the approval level, maker-checker and who may set budgets and rules; its message is shown as is.
import React, { useState } from 'react';
import { Check, Gauge, Wallet, X } from 'lucide-react';
import { HmsButton, HmsField, HmsModal, HmsNotice, INPUT, TEXTAREA } from '../../../components/hms';
import { inventoryService, serverMessage } from '../../../services/inventoryService';
import type { InvItem, InvLocation } from '../../../services/inventoryService';
import type { Approval } from './useDeptAdminData';
import { KIND_LABEL } from './useDeptAdminData';
import { DEPARTMENTS, inr } from '../procurement/procFormat';

const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };

const decide = (a: Approval, approve: boolean, note: string) => {
  switch (a.kind) {
    case 'requisition': return inventoryService.requisitionAction(a.id, approve ? 'approve' : 'reject', note);
    case 'purchase': return inventoryService.purchaseRequestAction(a.id, approve ? 'approve' : 'reject', note);
    case 'emergency': return inventoryService.decideException(a.id, approve, note);
    default: return inventoryService.decideCount(a.id, approve, note);
  }
};

export const DecisionDialog: React.FC<{ item: Approval; approve: boolean; onClose: () => void; onDone: (msg: string) => void }> = ({ item, approve, onClose, onDone }) => {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await decide(item, approve, note.trim());
      onDone(`${item.number} ${approve ? 'approved' : 'rejected'}.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The decision could not be recorded.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={`${approve ? 'Approve' : 'Reject'} ${item.number}`} onClose={onClose} busy={busy}
      description={`${KIND_LABEL[item.kind]} · ${item.title} · ${inr(item.value)}. ${approve ? 'You confirm it is needed and the value is right.' : 'Say why, so the requester can act on it.'}`}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant={approve ? 'primary' : 'danger'} icon={approve ? Check : X} onClick={() => void submit()} disabled={busy || (!approve && note.trim().length < 5)}>
          {busy ? 'Saving…' : approve ? 'Approve' : 'Reject'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {item.needsFinance && approve && <HmsNotice tone="amber">Above ₹1,00,000 this needs the Finance authority; the server will refuse it at department level.</HmsNotice>}
        <HmsField label={approve ? 'Note' : 'Reason'} htmlFor="dd-note" required={!approve} hint={approve ? 'Optional' : 'At least 5 characters'}>
          <textarea id="dd-note" style={TEXTAREA} value={note} onChange={(e) => setNote(e.target.value)} />
        </HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export const BudgetDialog: React.FC<{ initial?: { department: string; amount: string } | null; onClose: () => void; onDone: (msg: string) => void }> = ({ initial, onClose, onDone }) => {
  const [department, setDepartment] = useState(initial?.department || '');
  const [period, setPeriod] = useState(thisMonth());
  const [amount, setAmount] = useState(initial ? String(Number(initial.amount)) : '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await inventoryService.setBudget(department, period, Number(amount), reason.trim());
      onDone(`Budget for ${department} ${period} set to ${inr(amount)}.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The budget could not be set.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title="Set a department budget" onClose={onClose} busy={busy}
      description="What a department may commit in the month. A request over what is left goes one approval level up."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={Wallet} onClick={() => void submit()} disabled={busy || !department || !(Number(amount) > 0) || reason.trim().length < 5}>{busy ? 'Saving…' : 'Set budget'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 150px', gap: '12px' }}>
          <HmsField label="Department" htmlFor="bd-dept" required>
            <select id="bd-dept" style={INPUT} value={department} onChange={(e) => setDepartment(e.target.value)}><option value="">Choose…</option>{DEPARTMENTS.map(([c, l]) => <option key={c} value={c}>{l}</option>)}</select>
          </HmsField>
          <HmsField label="Month" htmlFor="bd-period" required><input id="bd-period" type="month" style={INPUT} value={period} onChange={(e) => setPeriod(e.target.value)} /></HmsField>
        </div>
        <HmsField label="Amount (₹)" htmlFor="bd-amt" required><input id="bd-amt" type="number" min={1} style={INPUT} value={amount} onChange={(e) => setAmount(e.target.value)} /></HmsField>
        <HmsField label="Reason" htmlFor="bd-why" required hint="At least 5 characters"><textarea id="bd-why" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} /></HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

export const ReorderRuleDialog: React.FC<{ items: InvItem[]; locations: InvLocation[]; initial?: { itemId: string; location: string; min: number; max: number } | null; onClose: () => void; onDone: (msg: string) => void }> = ({
  items, locations, initial, onClose, onDone,
}) => {
  const stores = locations.filter((l) => l.active && l.type !== 'TRANSIT' && !l.restricted);
  const choices = items.filter((i) => i.active && !i.controlled).sort((a, b) => a.name.localeCompare(b.name));
  const [itemId, setItemId] = useState(initial?.itemId || (choices.length === 1 ? choices[0].id : ''));
  const [location, setLocation] = useState(initial?.location || (stores.length === 1 ? stores[0].code : ''));
  const [min, setMin] = useState(initial ? String(initial.min) : '');
  const [max, setMax] = useState(initial ? String(initial.max) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const bad = !(Number(min) >= 0) || !(Number(max) > 0) || Number(max) < Number(min);
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await inventoryService.setReorderRule(itemId, location, Number(min), Number(max));
      onDone('Reorder rule saved.');
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The rule could not be saved.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title="Reorder rule" onClose={onClose} busy={busy}
      description="When a location falls to its minimum, it should be refilled up to its maximum. Alerts and requisitions follow these rules."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={Gauge} onClick={() => void submit()} disabled={busy || bad || !itemId || !location}>{busy ? 'Saving…' : 'Save rule'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <HmsField label="Item" htmlFor="rr-item" required>
          <select id="rr-item" style={INPUT} value={itemId} onChange={(e) => setItemId(e.target.value)}><option value="">Choose an item…</option>{choices.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.code})</option>)}</select>
        </HmsField>
        <HmsField label="Location" htmlFor="rr-loc" required>
          <select id="rr-loc" style={INPUT} value={location} onChange={(e) => setLocation(e.target.value)}><option value="">Choose a store…</option>{stores.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select>
        </HmsField>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <HmsField label="Minimum" htmlFor="rr-min" required><input id="rr-min" type="number" min={0} style={INPUT} value={min} onChange={(e) => setMin(e.target.value)} /></HmsField>
          <HmsField label="Maximum" htmlFor="rr-max" required hint={Number(max) < Number(min) ? 'Must be at least the minimum' : undefined}><input id="rr-max" type="number" min={1} style={INPUT} value={max} onChange={(e) => setMax(e.target.value)} /></HmsField>
        </div>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};
