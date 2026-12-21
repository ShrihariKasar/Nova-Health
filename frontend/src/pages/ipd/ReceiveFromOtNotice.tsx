// A patient in an IPD bed whom the OT still shows "in recovery" (the OT handover was missed): the ward nurse receives
// them here, so the surgeon can close the case and its charges reach the bill (decision 9 Nov 2026).
import React, { useCallback, useEffect, useState } from 'react';
import { HmsButton, HmsNotice, INPUT } from '../../components/hms';
import { useAuth } from '../../context/AuthContext';
import { RoleType } from '../../types';
import { ipdService } from '../../services/ipdService';
import type { OtRecoveryCase } from '../../services/ipdService';

const RECEIVERS: string[] = [RoleType.NURSE, RoleType.WARD_MANAGER];
const since = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

export const ReceiveFromOtNotice: React.FC<{ admissionId: string; onReceived: () => void }> = ({ admissionId, onReceived }) => {
  const { user } = useAuth();
  const [cases, setCases] = useState<OtRecoveryCase[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => ipdService.getOtRecoveryCases(admissionId).then(setCases).catch(() => setCases([])), [admissionId]);
  useEffect(() => { void load(); }, [load]);

  if (!cases.length) return null;
  const canReceive = RECEIVERS.includes(String(user?.role));
  const receive = async (id: string) => {
    setBusy(true); setError('');
    try {
      await ipdService.receiveFromOt(admissionId, id, note.trim());
      setOpen(null); setNote('');
      await load();
      onReceived();
    } catch (e) {
      setError((e as { response?: { data?: { error?: string; detail?: string } } })?.response?.data?.error || 'The patient could not be received.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {cases.map((c) => (
        <HmsNotice key={c.surgeryId} tone="amber"
          action={canReceive && open !== c.surgeryId ? <HmsButton size="sm" variant="primary" onClick={() => { setOpen(c.surgeryId); setNote(''); }}>Receive from OT</HmsButton> : undefined}>
          The OT still shows this patient in recovery after <b>{c.procedure}</b> ({c.bookingNumber}{c.inRecoverySince ? `, since ${since(c.inRecoverySince)}` : ''}): the OT handover was not done.
          {canReceive ? ' If the patient is here on the ward, receive them so the surgeon can close the case.' : ' A ward nurse receives the patient.'}
          {open === c.surgeryId && (
            <span style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
              <input autoFocus aria-label="Condition on arrival" placeholder="Condition on arrival, e.g. stable, wound clean, drain in place"
                value={note} onChange={(e) => setNote(e.target.value)} style={{ ...INPUT, flex: 1, minWidth: '260px', height: '34px' }} />
              <HmsButton size="sm" variant="primary" disabled={busy || note.trim().length < 2} onClick={() => void receive(c.surgeryId)}>Receive patient</HmsButton>
              <HmsButton size="sm" variant="ghost" onClick={() => setOpen(null)}>Cancel</HmsButton>
            </span>
          )}
          {error && open === c.surgeryId && <span style={{ display: 'block', color: '#b91c1c', marginTop: '6px' }}>{error}</span>}
        </HmsNotice>
      ))}
    </>
  );
};
