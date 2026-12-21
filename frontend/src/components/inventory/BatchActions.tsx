// Batch actions shared by the Inventory workspace and the department Stock sections: quarantine, return to the
// supplier, destroy. A controlled drug needs a witness picked from real, active staff (never yourself, never a typed
// name — phase 1a). The server decides who may do each (Inventory Manager / Pharmacy Admin; controlled drugs:
// Pharmacy staff only) and its message is shown as it is.
import React, { useEffect, useState } from 'react';
import { Ban, Flame, Undo2 } from 'lucide-react';
import { HmsButton, HmsField, HmsModal, HmsNotice, INPUT, TEXTAREA } from '../hms';
import { inventoryService, serverMessage, InvBatch } from '../../services/inventoryService';

type Kind = 'quarantine' | 'return' | 'destroy';
const METHODS = ['High-temperature incineration (CPCB authorised)', 'Chemical neutralisation', 'Return to manufacturer for destruction'];

const ActionDialog: React.FC<{ kind: Kind; batch: InvBatch; onClose: () => void; onDone: (msg: string) => void }> = ({ kind, batch, onClose, onDone }) => {
  const [reason, setReason] = useState('');
  const [witness, setWitness] = useState('');
  const [witnesses, setWitnesses] = useState<{ id: string; name: string; roleLabel: string }[] | null>(batch.controlled ? null : []);
  const [supplier, setSupplier] = useState(batch.supplier || '');
  const [debitNote, setDebitNote] = useState('');
  const held = Object.entries(batch.byLocation).filter(([c, n]) => c !== 'TRANSIT' && n > 0);
  const [from, setFrom] = useState(held.sort((a, b) => b[1] - a[1])[0]?.[0] || '');
  const [quantity, setQuantity] = useState(String(held.find(([c]) => c === from)?.[1] ?? batch.total));
  const [certificate, setCertificate] = useState('');
  const [method, setMethod] = useState(METHODS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!batch.controlled || kind === 'quarantine') return;
    let live = true;
    inventoryService
      .witnesses()
      .then((w) => live && setWitnesses(w))
      .catch((e) => live && (setWitnesses([]), setError(serverMessage(e, 'The witness list could not be loaded.'))));
    return () => {
      live = false;
    };
  }, [batch.controlled, kind]);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      if (kind === 'quarantine') await inventoryService.quarantineBatch(batch.id, reason);
      else if (kind === 'return')
        await inventoryService.returnToSupplier(batch.id, { supplierName: supplier, debitNote, quantity: Number(quantity), reason, witnessId: witness || undefined, location: from || undefined });
      else await inventoryService.destroyBatch(batch.id, { certificateId: certificate, method, reason, witnessId: witness || undefined });
      onDone(kind === 'quarantine' ? `${batch.batch} quarantined.` : kind === 'return' ? `${batch.batch} returned to ${supplier}.` : `${batch.batch} destroyed (certificate ${certificate}).`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The server refused this action.'));
    } finally {
      setBusy(false);
    }
  };

  const needsWitness = batch.controlled && kind !== 'quarantine';
  const title = kind === 'quarantine' ? 'Quarantine batch' : kind === 'return' ? 'Return to supplier' : 'Destroy batch';
  return (
    <HmsModal
      title={`${title} · ${batch.batch}`}
      description={`${batch.item} · ${batch.total} units${batch.controlled ? ' · controlled drug' : ''}`}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
          <HmsButton variant={kind === 'quarantine' ? 'primary' : 'danger'} onClick={() => void submit()} disabled={busy || (needsWitness && !witness)}>
            {busy ? 'Saving…' : title}
          </HmsButton>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {kind === 'return' && held.length > 1 && (
          <HmsField label="Return from" required hint="The store sending it back" htmlFor="ba-from">
            <select id="ba-from" style={INPUT} value={from} onChange={(e) => { setFrom(e.target.value); setQuantity(String(held.find(([c]) => c === e.target.value)?.[1] ?? '')); }}>
              {held.map(([c, n]) => <option key={c} value={c}>{c} · {n} held</option>)}
            </select>
          </HmsField>
        )}
        {kind === 'return' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 0.8fr', gap: '12px' }}>
            <HmsField label="Supplier" required htmlFor="ba-sup"><input id="ba-sup" style={INPUT} value={supplier} onChange={(e) => setSupplier(e.target.value)} /></HmsField>
            <HmsField label="Debit note no." required htmlFor="ba-dn"><input id="ba-dn" style={INPUT} value={debitNote} onChange={(e) => setDebitNote(e.target.value)} /></HmsField>
            <HmsField label="Quantity" required htmlFor="ba-qty"><input id="ba-qty" type="number" min={1} max={batch.total} style={INPUT} value={quantity} onChange={(e) => setQuantity(e.target.value)} /></HmsField>
          </div>
        )}
        {kind === 'destroy' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: '12px' }}>
            <HmsField label="Destruction certificate no." required htmlFor="ba-cert"><input id="ba-cert" style={INPUT} value={certificate} onChange={(e) => setCertificate(e.target.value)} /></HmsField>
            <HmsField label="Method" required htmlFor="ba-method">
              <select id="ba-method" style={INPUT} value={method} onChange={(e) => setMethod(e.target.value)}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select>
            </HmsField>
          </div>
        )}
        {needsWitness && (
          <HmsField label="Witness" required hint="Another active pharmacist, nurse or admin — never yourself. They are recorded by name in the register." htmlFor="ba-witness">
            <select id="ba-witness" style={INPUT} value={witness} onChange={(e) => setWitness(e.target.value)} disabled={witnesses === null}>
              <option value="">{witnesses === null ? 'Loading staff…' : 'Choose the witness…'}</option>
              {(witnesses || []).map((w) => <option key={w.id} value={w.id}>{w.name} · {w.roleLabel}</option>)}
            </select>
          </HmsField>
        )}
        <HmsField label="Reason" required htmlFor="ba-reason"><textarea id="ba-reason" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} /></HmsField>
        {needsWitness && <HmsNotice tone="amber">Controlled drug: done by the Pharmacy Admin with a witness; the stock change and the register entry are written together.</HmsNotice>}
        {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>{error}</div>}
      </div>
    </HmsModal>
  );
};

export const BatchActions: React.FC<{ batch: InvBatch; onChanged: () => void; notify: (m: string, t?: 'success' | 'error') => void }> = ({ batch, onChanged, notify }) => {
  const [kind, setKind] = useState<Kind | null>(null);
  if (batch.total <= 0) return null;
  return (
    <>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {!batch.quarantined && <HmsButton icon={Ban} onClick={() => setKind('quarantine')}>Quarantine</HmsButton>}
        <HmsButton icon={Undo2} onClick={() => setKind('return')}>Return to supplier</HmsButton>
        <HmsButton variant="danger" icon={Flame} onClick={() => setKind('destroy')}>Destroy</HmsButton>
      </div>
      {kind && <ActionDialog kind={kind} batch={batch} onClose={() => setKind(null)} onDone={(m) => { notify(m); onChanged(); }} />}
    </>
  );
};
