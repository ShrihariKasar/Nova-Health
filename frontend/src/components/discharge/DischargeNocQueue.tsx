// Discharge clearance for a department (Pharmacy, Lab, Radiology): the inpatients whose discharge waits on its NOC,
// what still blocks each one, and Clear once nothing does. Shown inside that department's own workspace; the server
// checks who may clear which (ipd/services.noc_authority) and re-checks the blockers when Clear is pressed.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, Pill, RefreshCw } from 'lucide-react';
import { DischargeMedicinesPanel } from './DischargeMedicinesPanel';
import { useAuth } from '../../context/AuthContext';
import { RoleType } from '../../types';

// who may withdraw a lab test (lab/permissions.CanCancelOrder): the ordering doctor's side, a pathologist, Lab Admin
const CAN_CANCEL_TEST: string[] = [RoleType.DOCTOR, RoleType.SURGEON, RoleType.PATHOLOGIST, RoleType.DEPARTMENT_ADMIN, RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN];
import { HmsBadge, HmsButton, HmsEmpty, HmsNotice, HmsRow, HmsSection, HMS } from '../hms';
import { ipdService } from '../../services/ipdService';
import type { DischargeNocQueue as Queue } from '../../services/ipdService';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const apiErr = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;

export const DischargeNocQueue: React.FC<{ department: 'PHARMACY' | 'LAB' | 'RADIOLOGY' | 'BLOOD_BANK'; notify?: (m: string, tone?: 'success' | 'error') => void }> = ({ department, notify }) => {
  const [q, setQ] = useState<Queue | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const { user } = useAuth();
  const mayCancel = CAN_CANCEL_TEST.includes(String(user?.role));
  const [medsOpen, setMedsOpen] = useState<string | null>(null);   // Pharmacy: whose stay medicines are shown
  const [cancelling, setCancelling] = useState<{ id: string; reason: string } | null>(null);   // Lab: a test to withdraw
  const cancelTest = async () => {
    if (!cancelling) return;
    setBusy(cancelling.id);
    try {
      await ipdService.cancelLabOrder(cancelling.id, cancelling.reason.trim());
      notify ? notify('Test cancelled; its charge is released or sent for refund') : undefined;
      setCancelling(null);
      await load();
    } catch (e) {
      const m = apiErr(e, 'Could not cancel the test.');
      notify ? notify(m, 'error') : setError(m);
    } finally {
      setBusy('');
    }
  };
  const load = useCallback(() => ipdService.getDischargeNocQueue(department).then((r) => { setQ(r); setError(''); })
    .catch((e) => setError(apiErr(e, 'The discharge list could not be loaded.'))), [department]);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => { void load(); }, 30000);
    return () => window.clearInterval(t);
  }, [load]);

  const clear = async (admissionId: string, patient: string) => {
    setBusy(admissionId);
    try {
      await ipdService.updateDepartmentNoc(admissionId, { department, cleared: true, notes: `${q?.label || department} clearance given from the ${q?.label || department} desk.` });
      notify ? notify(`${patient} cleared for discharge`) : undefined;
      await load();
    } catch (e) {
      const m = apiErr(e, 'Could not clear the patient.');
      notify ? notify(m, 'error') : setError(m);
    } finally {
      setBusy('');
    }
  };

  const waiting = q?.rows.filter((r) => !r.cleared) || [];
  const done = q?.rows.filter((r) => r.cleared) || [];
  return (
    <>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      <HmsSection
        title={`Discharge clearance · waiting (${q ? waiting.length : '—'})`}
        right={<HmsButton size="sm" variant="ghost" icon={RefreshCw} onClick={() => void load()}>Refresh</HmsButton>}
      >
        {!q ? <HmsEmpty>Loading…</HmsEmpty> : !waiting.length ? <HmsEmpty>No inpatient discharge is waiting on {q.label}.</HmsEmpty> : waiting.map((r, i) => (
          <HmsRow
            key={r.admissionId}
            last={i === waiting.length - 1}
            label={<><b>{r.patient}</b> · {r.ward}{r.bed ? ` ${r.bed}` : ''}</>}
            hint={
              <>
                {r.uhid} · {r.admissionNumber} · discharge started {when(r.startedAt)}
                {r.blockers.length > 0 && <span style={{ display: 'block', color: '#b45309', marginTop: '2px' }}>Before clearing: {r.blockers.join(' · ')}</span>}
                {r.pendingTests?.map((t) => (
                  <span key={t.id} style={{ display: 'block', marginTop: '6px', padding: '8px 10px', border: `1px solid ${HMS.border}`, borderRadius: '8px', background: HMS.subtle }}>
                    <span style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <span style={{ color: HMS.text, display: 'inline-flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}><b>{t.tests}</b> · {t.orderNumber} · {t.statusLabel} since {when(t.orderedAt)}{t.source === 'EMERGENCY' && <HmsBadge tone="blue">FROM EMERGENCY</HmsBadge>}{t.paidNotDone && <HmsBadge tone="red">PAID, NOT COLLECTED</HmsBadge>}</span>
                      {t.canCancel && mayCancel && cancelling?.id !== t.id && (
                        <HmsButton size="sm" variant="ghost" onClick={() => setCancelling({ id: t.id, reason: '' })}>Cancel test</HmsButton>
                      )}
                    </span>
                    <span style={{ display: 'block', color: HMS.textSecondary, marginTop: '2px' }}>
                      {t.canCancel ? (mayCancel ? 'Collect and report it as usual, or cancel it if it is no longer needed.' : 'Collect and report it as usual; if it is no longer needed, a pathologist or the ordering doctor cancels it.') : 'Results are in: sign off the report in the review queue.'}
                    </span>
                    {cancelling?.id === t.id && (
                      <span style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
                        <input autoFocus aria-label="Reason to cancel" placeholder="Reason, e.g. patient being discharged, not needed" value={cancelling.reason}
                          onChange={(e) => setCancelling({ id: t.id, reason: e.target.value })}
                          style={{ height: '32px', padding: '0 10px', border: `1px solid ${HMS.border}`, borderRadius: '6px', minWidth: '280px', flex: 1 }} />
                        <HmsButton size="sm" variant="danger" disabled={busy === t.id || cancelling.reason.trim().length < 5} onClick={() => void cancelTest()}>Cancel test</HmsButton>
                        <HmsButton size="sm" variant="ghost" onClick={() => setCancelling(null)}>Keep</HmsButton>
                      </span>
                    )}
                  </span>
                ))}
                {medsOpen === r.admissionId &&<span style={{ display: 'block', marginTop: '8px' }}><DischargeMedicinesPanel admissionId={r.admissionId} /></span>}
              </>
            }
            value={
              <span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
                {department === 'PHARMACY' && (
                  <HmsButton size="sm" variant="ghost" icon={Pill} aria-expanded={medsOpen === r.admissionId}
                    onClick={() => setMedsOpen(medsOpen === r.admissionId ? null : r.admissionId)}>
                    {medsOpen === r.admissionId ? 'Hide medicines' : 'Medicines during stay'}
                  </HmsButton>
                )}
                {r.blockers.length
                  ? <HmsBadge tone="amber">BLOCKED</HmsBadge>
                  : <HmsButton size="sm" variant="primary" icon={Check} disabled={busy === r.admissionId} onClick={() => void clear(r.admissionId, r.patient)}>Clear</HmsButton>}
              </span>
            }
          />
        ))}
      </HmsSection>
      {done.length > 0 && (
        <HmsSection title={`Cleared (${done.length})`} defaultOpen={false}>
          {done.map((r, i) => (
            <HmsRow key={r.admissionId} last={i === done.length - 1}
              label={<><b>{r.patient}</b> · {r.ward}{r.bed ? ` ${r.bed}` : ''}</>}
              hint={`${r.admissionNumber} · cleared${r.clearedBy ? ` by ${r.clearedBy}` : ''} ${when(r.clearedAt)}`}
              value={<HmsBadge tone="green">CLEARED</HmsBadge>} />
          ))}
        </HmsSection>
      )}
      <div style={{ fontSize: '12px', color: HMS.textSecondary }}>
        The ward starts a discharge; each department then clears its part here. The gate pass is issued once every department and Billing have cleared.
      </div>
    </>
  );
};

/** How many discharges wait on this department and are not blocked by it: the count on its menu item. */
export const useDischargeNocCount = (department: 'PHARMACY' | 'LAB' | 'RADIOLOGY' | 'BLOOD_BANK') => {
  const [n, setN] = useState<number | undefined>(undefined);
  useEffect(() => {
    const read = () => ipdService.getDischargeNocQueue(department).then((q) => setN(q.rows.filter((r) => !r.cleared).length)).catch(() => setN(undefined));
    void read();
    const t = window.setInterval(read, 60000);
    return () => window.clearInterval(t);
  }, [department]);
  return n;
};
