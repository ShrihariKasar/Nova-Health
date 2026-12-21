// "Request surgery" from the ward (ot-plan.md Phase 2, spec §2.1 row 1): the surgeon or doctor picks a catalogue
// procedure, the urgency, the surgeon, the anaesthesia and whether blood is needed. The OT Manager then schedules it.
// The patient's open and past surgeries are listed underneath, so the ward sees the date and theatre once booked,
// and fills its part of the pre-op checklist there (Phase 3: nil by mouth, blood readiness).
import React, { useEffect, useState } from 'react';
import { ClipboardCheck, Scissors } from 'lucide-react';
import { HMS, INPUT, SECTION_LABEL, HmsBadge, HmsButton, HmsEmpty, HmsField, HmsModal, HmsNotice } from '../../components/hms';
import type { HmsTone } from '../../components/hms';
import { useAuth } from '../../context/AuthContext';
import { RoleType } from '../../types';
import type { InpatientAdmissionRecord } from '../../services/ipdService';
import { otError, otService } from '../../services/otService';
import type { AnaesthesiaType, OtProcedure, OtStaff, Surgery, SurgeryUrgency } from '../../services/otService';
import { PreOpChecklist } from '../ot/PreOpChecklist';

const URGENCY: { value: SurgeryUrgency; label: string; tone: HmsTone }[] = [
  { value: 'ELECTIVE', label: 'Elective', tone: 'gray' }, { value: 'URGENT', label: 'Urgent', tone: 'amber' }, { value: 'EMERGENCY', label: 'Emergency', tone: 'red' },
];
const ANAESTHESIA: AnaesthesiaType[] = ['GENERAL', 'SPINAL', 'EPIDURAL', 'REGIONAL', 'LOCAL', 'SEDATION'];
const STATUS: Record<string, string> = {
  REQUESTED: 'Waiting for a slot', SCHEDULED: 'Scheduled', RECEIVED_IN_OT: 'In OT', IN_SURGERY: 'In surgery', IN_RECOVERY: 'Recovery',
  RETURNED_TO_WARD: 'Back on ward', CLOSED: 'Closed', CANCELLED: 'Cancelled', ABANDONED: 'Abandoned',
};
const when = (s: Surgery) => (s.scheduledStart
  ? `${s.theatreCode} · ${new Date(s.scheduledStart).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : '');

/** The same request, inside the patient panel's Doctor section (no pop-up); the list refreshes after sending. */
export const SurgerySection: React.FC<{ admission: InpatientAdmissionRecord }> = ({ admission }) => {
  const { user } = useAuth();
  const isSurgeon = user?.role === RoleType.SURGEON;
  const [procedures, setProcedures] = useState<OtProcedure[]>([]);
  const [staff, setStaff] = useState<OtStaff | null>(null);
  const [existing, setExisting] = useState<Surgery[] | null>(null);
  const [procedureId, setProcedureId] = useState('');
  const [urgency, setUrgency] = useState<SurgeryUrgency>('ELECTIVE');
  const [surgeonId, setSurgeonId] = useState('');
  const [anaesthesia, setAnaesthesia] = useState<AnaesthesiaType | ''>('');
  const [blood, setBlood] = useState(false);
  const [diagnosis, setDiagnosis] = useState(admission.admittingDiagnosis || '');
  const [busy, setBusy] = useState(false);
  const [checklistFor, setChecklistFor] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const loadExisting = () => otService.forAdmission(admission.id).then(setExisting).catch(() => setExisting([]));
  useEffect(() => {
    otService.procedures().then(setProcedures).catch((e) => setError(otError(e, 'The OT catalogue could not be loaded.')));
    otService.staff().then(setStaff).catch(() => setStaff(null));
    void loadExisting();
  }, [admission.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const proc = procedures.find((p) => p.id === procedureId);
  const submit = async () => {
    setBusy(true); setError(''); setDone('');
    try {
      const s = await otService.request({
        admissionId: admission.id, procedureId, urgency, surgeonId: surgeonId || undefined,
        anaesthesiaType: anaesthesia || undefined, bloodRequired: blood, preOpDiagnosis: diagnosis,
      });
      setDone(`${s.bookingNumber} sent to the OT list.`);
      setProcedureId('');
      void loadExisting();
    } catch (e) { setError(otError(e)); } finally { setBusy(false); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '14px' }}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px', alignItems: 'start' }}>
          <HmsField label="Procedure" required>
            <select style={INPUT} value={procedureId} onChange={(e) => { setProcedureId(e.target.value); setAnaesthesia(''); }}>
              <option value="">Choose from the OT catalogue</option>
              {procedures.map((p) => <option key={p.id} value={p.id}>{p.name}{p.specialty ? ` · ${p.specialty}` : ''} ({p.expectedMinutes} min)</option>)}
            </select>
          </HmsField>
          <HmsField label="Urgency">
            <div role="group" aria-label="Urgency" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: '6px' }}>
              {URGENCY.map((u) => {
                const on = urgency === u.value;
                return (
                  <button key={u.value} type="button" aria-pressed={on} onClick={() => setUrgency(u.value)}
                    style={{ height: '40px', borderRadius: '8px', fontWeight: 600, fontSize: '13px', cursor: 'pointer',
                      border: `1px solid ${on ? (u.value === 'EMERGENCY' ? '#dc2626' : HMS.primaryBorder) : HMS.border}`,
                      background: on ? (u.value === 'EMERGENCY' ? '#fef2f2' : HMS.primaryTint) : '#fff', color: on ? (u.value === 'EMERGENCY' ? '#b91c1c' : HMS.primaryStrong) : HMS.text }}>
                    {u.label}
                  </button>
                );
              })}
            </div>
          </HmsField>
          <HmsField label="Operating surgeon" required={!isSurgeon}>
            <select style={INPUT} value={surgeonId} onChange={(e) => setSurgeonId(e.target.value)}>
              <option value="">{isSurgeon ? 'Me' : 'Choose the surgeon'}</option>
              {(staff?.surgeons || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </HmsField>
          <HmsField label="Anaesthesia">
            <select style={INPUT} value={anaesthesia} onChange={(e) => setAnaesthesia(e.target.value as AnaesthesiaType | '')}>
              <option value="">{proc ? `Default (${proc.defaultAnaesthesia.toLowerCase()})` : 'Default for the procedure'}</option>
              {ANAESTHESIA.map((a) => <option key={a} value={a}>{a.charAt(0) + a.slice(1).toLowerCase()}</option>)}
            </select>
          </HmsField>
        </div>
        <HmsField label="Pre-op diagnosis"><input style={INPUT} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} /></HmsField>
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px' }}>
          <input type="checkbox" checked={blood} onChange={(e) => setBlood(e.target.checked)} /> Blood needed (cross-match before surgery)
        </label>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        {done && <HmsNotice tone="green">{done}</HmsNotice>}
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <HmsButton variant="primary" icon={Scissors} submit disabled={busy || !procedureId}>Send to OT</HmsButton>
        </div>
      </form>

      <div style={SECTION_LABEL}>This admission's surgeries</div>
      {existing && existing.length === 0 ? <div style={{ fontSize: '13px', color: HMS.textSecondary }}>None yet.</div> : (existing || []).map((s) => (
        <div key={s.id} style={{ padding: '8px 0', borderTop: `1px solid ${HMS.border}`, fontSize: '13px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center' }}>
            <span><b>{s.procedureName}</b> · {s.surgeon || '—'}<span style={{ color: HMS.textSecondary }}>{when(s) ? ` · ${when(s)}` : ''}</span></span>
            <span style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              {s.preop && (
                <HmsButton size="sm" variant={checklistFor === s.id ? 'primary' : 'secondary'} icon={ClipboardCheck} onClick={() => setChecklistFor(checklistFor === s.id ? null : s.id)}>
                  Pre-op {s.preop.done}/{s.preop.required}
                </HmsButton>
              )}
              <HmsBadge tone={s.status === 'CANCELLED' ? 'gray' : s.status === 'REQUESTED' ? 'amber' : 'blue'}>{STATUS[s.status] || s.status}</HmsBadge>
            </span>
          </div>
          {checklistFor === s.id && <div style={{ marginTop: '8px' }}><PreOpChecklist surgeryId={s.id} /></div>}
        </div>
      ))}
    </div>
  );
};

export const RequestSurgeryModal: React.FC<{ admission: InpatientAdmissionRecord; onClose: () => void; onDone: (msg: string) => void }> = ({ admission, onClose, onDone }) => {
  const { user } = useAuth();
  const isSurgeon = user?.role === RoleType.SURGEON;
  const [procedures, setProcedures] = useState<OtProcedure[]>([]);
  const [staff, setStaff] = useState<OtStaff | null>(null);
  const [existing, setExisting] = useState<Surgery[] | null>(null);
  const [procedureId, setProcedureId] = useState('');
  const [urgency, setUrgency] = useState<SurgeryUrgency>('ELECTIVE');
  const [surgeonId, setSurgeonId] = useState('');
  const [anaesthesia, setAnaesthesia] = useState<AnaesthesiaType | ''>('');
  const [blood, setBlood] = useState(false);
  const [diagnosis, setDiagnosis] = useState(admission.admittingDiagnosis || '');
  const [busy, setBusy] = useState(false);
  const [checklistFor, setChecklistFor] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    otService.procedures().then(setProcedures).catch((e) => setError(otError(e, 'The OT catalogue could not be loaded.')));
    otService.staff().then(setStaff).catch(() => setStaff(null));
    otService.forAdmission(admission.id).then(setExisting).catch(() => setExisting([]));
  }, [admission.id]);

  const proc = procedures.find((p) => p.id === procedureId);
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const s = await otService.request({
        admissionId: admission.id, procedureId, urgency, surgeonId: surgeonId || undefined,
        anaesthesiaType: anaesthesia || undefined, bloodRequired: blood, preOpDiagnosis: diagnosis,
      });
      onDone(`${s.bookingNumber} sent to the OT list`);
    } catch (e) { setError(otError(e)); setBusy(false); }
  };

  return (
    <HmsModal title="Request surgery" description={`${admission.patientName} · ${admission.uhid} · ${admission.admissionNumber}`} onClose={onClose} busy={busy} width={640}
      footer={<><HmsButton variant="secondary" onClick={onClose} disabled={busy}>Close</HmsButton>
        <HmsButton variant="primary" icon={Scissors} onClick={() => void submit()} disabled={busy || !procedureId} data-autofocus>Send to OT</HmsButton></>}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <HmsField label="Procedure" required>
          <select style={INPUT} value={procedureId} onChange={(e) => { setProcedureId(e.target.value); setAnaesthesia(''); }}>
            <option value="">Choose from the OT catalogue</option>
            {procedures.map((p) => <option key={p.id} value={p.id}>{p.name}{p.specialty ? ` · ${p.specialty}` : ''} ({p.expectedMinutes} min)</option>)}
          </select>
        </HmsField>
        <div role="group" aria-label="Urgency" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: '8px' }}>
          {URGENCY.map((u) => {
            const on = urgency === u.value;
            return (
              <button key={u.value} type="button" aria-pressed={on} onClick={() => setUrgency(u.value)}
                style={{ height: '44px', borderRadius: '10px', fontWeight: 600, fontSize: '14px', cursor: 'pointer',
                  border: `1px solid ${on ? (u.value === 'EMERGENCY' ? '#dc2626' : HMS.primaryBorder) : HMS.border}`,
                  background: on ? (u.value === 'EMERGENCY' ? '#fef2f2' : HMS.primaryTint) : '#fff', color: on ? (u.value === 'EMERGENCY' ? '#b91c1c' : HMS.primaryStrong) : HMS.text }}>
                {u.label}
              </button>
            );
          })}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <HmsField label="Operating surgeon" required={!isSurgeon} hint={isSurgeon ? 'Leave as you, or choose another' : undefined}>
            <select style={INPUT} value={surgeonId} onChange={(e) => setSurgeonId(e.target.value)}>
              <option value="">{isSurgeon ? 'Me' : 'Choose the surgeon'}</option>
              {(staff?.surgeons || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </HmsField>
          <HmsField label="Anaesthesia" hint={proc ? `Catalogue: ${proc.defaultAnaesthesia.toLowerCase()}` : undefined}>
            <select style={INPUT} value={anaesthesia} onChange={(e) => setAnaesthesia(e.target.value as AnaesthesiaType | '')}>
              <option value="">{proc ? `Default (${proc.defaultAnaesthesia.toLowerCase()})` : 'Default for the procedure'}</option>
              {ANAESTHESIA.map((a) => <option key={a} value={a}>{a.charAt(0) + a.slice(1).toLowerCase()}</option>)}
            </select>
          </HmsField>
        </div>
        <HmsField label="Pre-op diagnosis"><input style={INPUT} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} /></HmsField>
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px' }}>
          <input type="checkbox" checked={blood} onChange={(e) => setBlood(e.target.checked)} /> Blood needed (cross-match before surgery)
        </label>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        <button type="submit" hidden />
      </form>

      <div style={{ marginTop: '18px' }}>
        <div style={{ ...SECTION_LABEL, marginBottom: '8px' }}>This admission's surgeries</div>
        {existing && existing.length === 0 ? <HmsEmpty>None yet.</HmsEmpty> : (existing || []).map((s) => (
          <div key={s.id} style={{ padding: '8px 0', borderTop: `1px solid ${HMS.border}`, fontSize: '13px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center' }}>
              <span><b>{s.procedureName}</b> · {s.surgeon || '—'}<span style={{ color: HMS.textSecondary }}>{when(s) ? ` · ${when(s)}` : ''}</span></span>
              <span style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                {s.preop && (
                  <HmsButton size="sm" variant={checklistFor === s.id ? 'primary' : 'secondary'} icon={ClipboardCheck} onClick={() => setChecklistFor(checklistFor === s.id ? null : s.id)}>
                    Pre-op {s.preop.done}/{s.preop.required}
                  </HmsButton>
                )}
                <HmsBadge tone={s.status === 'CANCELLED' ? 'gray' : s.status === 'REQUESTED' ? 'amber' : 'blue'}>{STATUS[s.status] || s.status}</HmsBadge>
              </span>
            </div>
            {checklistFor === s.id && <div style={{ marginTop: '8px' }}><PreOpChecklist surgeryId={s.id} /></div>}
          </div>
        ))}
      </div>
    </HmsModal>
  );
};
