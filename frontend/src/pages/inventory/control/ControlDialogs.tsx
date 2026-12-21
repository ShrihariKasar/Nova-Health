// Stock Controller: the blind count. The ledger quantity is not shown while counting (best practice: count what is on
// the shelf, not what the system expects); the difference is shown after it is saved. The server decides whether it
// posts at once or waits for an approver.
import React, { useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { HmsButton, HmsField, HmsModal, HmsNotice, INPUT, TEXTAREA } from '../../../components/hms';
import { inventoryService, serverMessage } from '../../../services/inventoryService';
import type { InvControlRow } from '../../../services/inventoryService';
import { day } from '../invFormat';

const REASONS = ['Cycle count', 'Spot check', 'Blind recount', 'Damage found', 'Investigation'];

export const BlindCountDialog: React.FC<{ rows: InvControlRow[]; initialRow?: string | null; onClose: () => void; onDone: (msg: string) => void }> = ({
  rows, initialRow, onClose, onDone,
}) => {
  const [rowId, setRowId] = useState(initialRow && rows.some((r) => r.id === initialRow) ? initialRow : rows.length === 1 ? rows[0].id : '');
  const row = rows.find((r) => r.id === rowId) || null;
  const [counted, setCounted] = useState('');
  const [reason, setReason] = useState(REASONS[0]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    if (!row) return;
    setBusy(true);
    setError('');
    try {
      const r = (await inventoryService.raiseCount(row.batchId, row.location, Number(counted), reason, note.trim())) as { number?: string; status?: string; difference?: number };
      const diff = r.difference ?? 0;
      onDone(`${r.number || 'Count'}: ${diff === 0 ? 'matches the ledger' : `difference ${diff > 0 ? '+' : ''}${diff}`} · ${r.status === 'Posted' ? 'posted' : 'waits for an approver'}.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The count could not be recorded.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title="Blind count" onClose={onClose} busy={busy}
      description="Count what is physically on the shelf. The ledger quantity stays hidden until you save, so the count isn't influenced by it."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={ClipboardCheck} onClick={() => void submit()} disabled={busy || !row || counted === '' || Number(counted) < 0}>{busy ? 'Saving…' : 'Record count'}</HmsButton></>}>
      {rows.length === 0 ? <HmsNotice tone="blue">Nothing on the shelves to count.</HmsNotice> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <HmsField label="Shelf (location · item · batch)" htmlFor="bc-row" required>
            <select id="bc-row" style={INPUT} value={rowId} onChange={(e) => { setRowId(e.target.value); setCounted(''); }}>
              <option value="">Choose the shelf…</option>
              {rows.map((r) => <option key={r.id} value={r.id}>{r.locationName} · {r.item} · {r.batch}{r.countOverdue ? ' · DUE' : ''}</option>)}
            </select>
          </HmsField>
          {row && <div style={{ fontSize: '13px', color: '#64748B' }}>{row.code} · class {row.cls} · expires {day(row.expiry)} · last counted {row.lastCounted ? day(row.lastCounted) : 'never'}</div>}
          <HmsField label="Counted on the shelf" htmlFor="bc-qty" required>
            <input id="bc-qty" type="number" min={0} style={INPUT} value={counted} onChange={(e) => setCounted(e.target.value)} />
          </HmsField>
          <HmsField label="Reason" htmlFor="bc-reason" required>
            <select id="bc-reason" style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select>
          </HmsField>
          <HmsField label="Note" htmlFor="bc-note" hint="Optional: what you saw (damage, wrong bin, open packs)">
            <textarea id="bc-note" style={TEXTAREA} value={note} onChange={(e) => setNote(e.target.value)} />
          </HmsField>
          {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>{error}</div>}
        </div>
      )}
    </HmsModal>
  );
};
