// Emergency → IPD at once (bed-management decision D8, 10 Nov 2026). When the patient cannot wait for the Ward Manager to
// reserve a bed, an ED doctor, nurse or the ED admin admits straight into a FREE bed, with the clinical reason and the
// IPD nurse or Ward Manager receiving the patient. The Ward Manager confirms the handover afterwards (IPD → Bed
// requests). The server refuses occupied, reserved, dirty and maintenance beds, and anyone else.
import React, { useEffect, useState } from 'react';
import { Siren } from 'lucide-react';
import { HmsButton, HmsField, HmsModal, HmsNotice, INPUT, TEXTAREA } from '../../components/hms';
import api from '../../services/api';

type FreeBed = { id: string; number: string; ward: string; wardName: string; wardType: string };
type Receiver = { id: string; name: string; role: string };

export const EdEmergencyAdmit: React.FC<{ patientId: string; patientName: string; adviceId: string; wardType: string; diagnosis: string;
  onClose: () => void; onDone: (msg: string) => void }> = ({ patientId, patientName, adviceId, wardType, diagnosis, onClose, onDone }) => {
  const [beds, setBeds] = useState<FreeBed[] | null>(null);
  const [receivers, setReceivers] = useState<Receiver[]>([]);
  const [allowed, setAllowed] = useState(true);
  const [bedId, setBedId] = useState('');
  const [receiverId, setReceiverId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get('/ipd/bed-requests', { params: { patient: patientId } }).then((r) => {
      setAllowed(!!r.data.canEmergencyAdmit);
      setBeds([...(r.data.freeBeds as FreeBed[])].sort((a, b) => Number(b.wardType === wardType) - Number(a.wardType === wardType) || a.number.localeCompare(b.number)));
      setReceivers(r.data.receivers || []);
    }).catch(() => { setBeds([]); setError('Free beds could not be loaded.'); });
  }, [patientId, wardType]);

  const admit = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api.post('/ipd/admissions', { patientId, bedId, referralAdviceId: adviceId, referredFrom: 'EMERGENCY', admittingDiagnosis: diagnosis || 'Emergency admission',
        advanceAmountPaid: 0, emergencyOverride: { reason, receivingStaffId: receiverId } });
      onDone(`${patientName} admitted (${r.data.admissionNumber}). The Ward Manager confirms the handover.`);
      onClose();
    } catch (e) {
      setError(String((e as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Not admitted.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <HmsModal title={`Emergency admission · ${patientName}`} width={620} onClose={onClose} busy={busy}
      description="For a patient who cannot wait for the ward to reserve a bed. Only a free bed; recorded as an emergency override."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="danger" icon={Siren} disabled={busy || !allowed || !bedId || !receiverId || reason.trim().length < 5} onClick={() => void admit()}>{busy ? 'Admitting…' : 'Admit now'}</HmsButton></>}>
      <div style={{ display: 'grid', gap: '12px' }}>
        {!allowed && <HmsNotice tone="red">Only ED doctors, nurses and the ED admin admit as an emergency.</HmsNotice>}
        <HmsField label="Free bed" htmlFor="ea-bed" required hint={`Asked for: ${wardType} (listed first)`}>
          <select id="ea-bed" style={INPUT} value={bedId} onChange={(e) => setBedId(e.target.value)} disabled={!beds}>
            <option value="">{beds ? (beds.length ? '— choose —' : 'No free bed') : 'Loading…'}</option>
            {(beds || []).map((b) => <option key={b.id} value={b.id}>{b.number} · {b.ward} {b.wardName} · {b.wardType}</option>)}
          </select>
        </HmsField>
        <HmsField label="Received on the ward by" htmlFor="ea-recv" required hint="The IPD nurse or Ward Manager taking the patient">
          <select id="ea-recv" style={INPUT} value={receiverId} onChange={(e) => setReceiverId(e.target.value)}>
            <option value="">— choose —</option>
            {receivers.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.role}</option>)}
          </select>
        </HmsField>
        <HmsField label="Why this cannot wait" htmlFor="ea-reason" required hint="At least 5 characters; kept in the audit trail">
          <textarea id="ea-reason" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} />
        </HmsField>
        {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>{error}</div>}
      </div>
    </HmsModal>
  );
};

export default EdEmergencyAdmit;
