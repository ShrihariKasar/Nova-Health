import React, { useState, useEffect } from 'react';
import {
  UserPlus,
  BedDouble,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  Printer,
  Scale,
  Calendar,
  CreditCard,
  UserCheck,
  Search,
  Activity,
  Heart,
  FileText,
  BadgeAlert
} from 'lucide-react';
import { HmsModal, HmsButton, HMS, HmsBadge, HmsNotice, HmsTone, INPUT, TEXTAREA, SECTION_LABEL } from '../../components/hms';
import { timeLeft } from './BedRequestsView';
import type { BedQueue } from './BedRequestsView';
import { useCurrency } from '../../config/currency';
import api from '../../services/api';
import {
  ipdService,
  CreateAdmissionPayload,
  InpatientAdmissionRecord,
  AdmissionReferralRecord,
  WristbandPayload,
  AttendantPassRecord,
  InpatientMLCRecord
} from '../../services/ipdService';
import { WristbandPrintModal } from './WristbandPrintModal';
import { AttendantPassPrintModal } from './AttendantPassPrintModal';
import { MlcIntimationPrintModal } from './MlcIntimationPrintModal';

interface IpdAdmissionIntakeModalProps {
  onClose: () => void;
  onSuccess: (admission: InpatientAdmissionRecord) => void;
  initialReferral?: AdmissionReferralRecord | null;
  initialPatientId?: string;
}

export const IpdAdmissionIntakeModal: React.FC<IpdAdmissionIntakeModalProps> = ({
  onClose,
  onSuccess,
  initialReferral,
  initialPatientId
}) => {
  const { format: formatMoney } = useCurrency();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Success State & Print Modals
  const [createdAdmission, setCreatedAdmission] = useState<InpatientAdmissionRecord | null>(null);
  const [showWristbandModal, setShowWristbandModal] = useState(false);
  const [wristbandData, setWristbandData] = useState<WristbandPayload | null>(null);
  const [showAttendantPassModal, setShowAttendantPassModal] = useState(false);
  const [showMlcModal, setShowMlcModal] = useState(false);

  // bed-management Phase 4: this patient's bed request / reservation (the desk never picks a free bed itself)
  const [bedQueue, setBedQueue] = useState<BedQueue | null>(null);
  const [reqWardType, setReqWardType] = useState(initialReferral?.recommendedWardType || 'General Ward');
  const [reqUrgency, setReqUrgency] = useState<string>(initialReferral?.priority || 'ROUTINE');
  const [reqNotes, setReqNotes] = useState('');

  // Doctors & Referral options
  const [doctors, setDoctors] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  const [patientSearch, setPatientSearch] = useState('');
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null);

  // Form State
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>('');
  const [primarySpecialty, setPrimarySpecialty] = useState('General Medicine');
  const [referredFrom, setReferredFrom] = useState<'OPD' | 'EMERGENCY' | 'DIRECT' | 'TRANSFER_IN'>('DIRECT');
  const [admittingDiagnosis, setAdmittingDiagnosis] = useState('');
  const [plannedDischargeDate, setPlannedDischargeDate] = useState('');
  const [isolationRequired, setIsolationRequired] = useState(false);
  const [isolationType, setIsolationType] = useState('NONE');
  const [dietCategory, setDietCategory] = useState('REGULAR');

  // Attendant Form
  const [attendantName, setAttendantName] = useState('');
  const [attendantRelationship, setAttendantRelationship] = useState('Next of Kin');
  const [attendantPhone, setAttendantPhone] = useState('');
  const [attendantGovtIdType, setAttendantGovtIdType] = useState('AADHAAR');
  const [attendantGovtIdNumber, setAttendantGovtIdNumber] = useState('');
  const [issueVisitorPass, setIssueVisitorPass] = useState(true);

  // MLC Form
  const [isMlc, setIsMlc] = useState(false);
  const [mlcIncidentType, setMlcIncidentType] = useState('RTA_ROAD_ACCIDENT');
  const [mlcIncidentLocation, setMlcIncidentLocation] = useState('');
  const [mlcBroughtBy, setMlcBroughtBy] = useState('POLICE');
  const [mlcBroughtByName, setMlcBroughtByName] = useState('');
  const [mlcBroughtByPhone, setMlcBroughtByPhone] = useState('');
  const [policeStationName, setPoliceStationName] = useState('');
  const [policeStationJurisdiction, setPoliceStationJurisdiction] = useState('');
  const [constableNameBadge, setConstableNameBadge] = useState('');
  const [injuryNature, setInjuryNature] = useState('');
  const [evidenceSealed, setEvidenceSealed] = useState(false);
  const [evidenceDescription, setEvidenceDescription] = useState('');

  // Financial Deposit
  const [advanceAmount, setAdvanceAmount] = useState<number>(5000);
  const [isClinicalEmergencyExemption, setIsClinicalEmergencyExemption] = useState(false);
  const [emergencyExemptionReason, setEmergencyExemptionReason] = useState('');

  // Load initial resources
  useEffect(() => {
    loadDoctors();
    loadPatients();

    if (initialReferral) {
      setReferredFrom(initialReferral.referralSource);
      setAdmittingDiagnosis(initialReferral.provisionalDiagnosis || initialReferral.clinicalNotes);
      if (initialReferral.referringDoctorId) {
        setSelectedDoctorId(initialReferral.referringDoctorId);
      }
    }
  }, []);

  const loadBedQueue = async (patientId: string) => {
    try {
      const res = await api.get<BedQueue>('/ipd/bed-requests', { params: { patient: patientId } });
      setBedQueue(res.data);
    } catch (err: any) {
      setBedQueue(null);
      setError(err.response?.data?.error || 'The bed request could not be loaded.');
    }
  };
  useEffect(() => { setBedQueue(null); if (selectedPatient?.id) void loadBedQueue(selectedPatient.id); }, [selectedPatient?.id]);

  const requestBed = async () => {
    if (!selectedPatient) return;
    try {
      setBusy(true);
      setError(null);
      const res = await api.post<BedQueue>('/ipd/bed-requests', { action: 'create', patient_id: selectedPatient.id, wanted_ward_type: reqWardType,
        urgency: reqUrgency, notes: reqNotes, referral_id: initialReferral?.id }, { params: { patient: selectedPatient.id } });
      setBedQueue(res.data);
    } catch (err: any) {
      setError(err.response?.data?.error || 'The bed could not be requested.');
    } finally {
      setBusy(false);
    }
  };

  const loadDoctors = async () => {
    try {
      // /opd/doctors gives doctor-profile ids (what the admission expects) and the front desk may read it;
      // the old staff list is admin-only, so it is only a fallback
      let docs: any[] = [];
      try {
        docs = (await api.get<{ doctors: any[] }>('/opd/doctors/')).data.doctors || [];
      } catch {
        const res = await api.get('/organization/staff');
        docs = (res.data || []).filter((s: any) => s.role === 'DOCTOR' || s.designation?.toLowerCase().includes('consultant'));
      }
      setDoctors(docs);
      if (docs.length > 0 && !selectedDoctorId) {
        setSelectedDoctorId(docs[0].id);
      }
    } catch (err: any) {
      console.error('Failed to load staff/doctors', err);
    }
  };

  const loadPatients = async () => {
    try {
      const res = await api.get('/patients');
      setPatients(res.data || []);
      if (initialPatientId) {
        const found = (res.data || []).find((p: any) => p.id === initialPatientId);
        if (found) setSelectedPatient(found);
      } else if (initialReferral?.patientId) {
        const found = (res.data || []).find((p: any) => p.id === initialReferral.patientId);
        if (found) setSelectedPatient(found);
      }
    } catch (err: any) {
      console.error('Failed to load patients', err);
    }
  };

  const liveRequest = bedQueue?.requests.find((r) => r.status === 'OPEN' || r.status === 'RESERVED') || null;
  const reservation = liveRequest?.status === 'RESERVED' ? liveRequest : null;
  const pendingReferral = bedQueue?.referrals[0] || null;

  // Submission handler
  const handleAdmit = async () => {
    if (!selectedPatient) {
      setError('Please select an inpatient to admit.');
      setStep(1);
      return;
    }
    if (!reservation?.bed) {
      setError('No bed is reserved for this patient yet. Request a bed; the Ward Manager reserves one.');
      setStep(2);
      return;
    }
    if (!admittingDiagnosis.trim()) {
      setError('Admitting diagnosis or clinical reason is required.');
      setStep(1);
      return;
    }
    if (!isClinicalEmergencyExemption && advanceAmount < 0) {
      setError('Advance deposit amount must be valid or Clinical Emergency Exemption must be marked.');
      setStep(4);
      return;
    }
    if (isClinicalEmergencyExemption && !emergencyExemptionReason.trim()) {
      setError('Clinical Emergency Exemption requires an audited medical justification note.');
      setStep(4);
      return;
    }

    try {
      setBusy(true);
      setError(null);

      const payload: CreateAdmissionPayload = {
        patientId: selectedPatient.id,
        bedId: reservation.bed.id,
        bedRequestId: reservation.id,
        admittingDoctorId: selectedDoctorId || undefined,
        primarySpecialty,
        referredFrom,
        referralAdviceId: initialReferral?.id,
        admittingDiagnosis,
        plannedDischargeDate: plannedDischargeDate || undefined,
        isolationRequired,
        isolationType,
        dietCategory,

        advanceAmountPaid: isClinicalEmergencyExemption ? 0 : Number(advanceAmount),
        isClinicalEmergencyExemption,
        emergencyExemptionReason,

        attendantName: attendantName.trim() || undefined,
        attendantRelationship,
        attendantPhone,
        attendantGovtIdType,
        attendantGovtIdNumber,
        issueVisitorPass,

        isMlc,
        mlcIncidentType: isMlc ? mlcIncidentType : undefined,
        mlcIncidentLocation: isMlc ? mlcIncidentLocation : undefined,
        mlcBroughtBy: isMlc ? mlcBroughtBy : undefined,
        mlcBroughtByName: isMlc ? mlcBroughtByName : undefined,
        mlcBroughtByPhone: isMlc ? mlcBroughtByPhone : undefined,
        policeStationName: isMlc ? policeStationName : undefined,
        policeStationJurisdiction: isMlc ? policeStationJurisdiction : undefined,
        constableNameBadge: isMlc ? constableNameBadge : undefined,
        injuryNature: isMlc ? injuryNature : undefined,
        evidenceSealed: isMlc ? evidenceSealed : undefined,
        evidenceDescription: isMlc ? evidenceDescription : undefined,
      };

      const result = await ipdService.createAdmission(payload);
      setCreatedAdmission(result);

      // Pre-fetch wristband data
      try {
        const wb = await ipdService.getWristband(result.id);
        setWristbandData(wb);
      } catch (e) {
        console.error('Failed to pre-fetch wristband', e);
      }

      onSuccess(result);
    } catch (err: any) {
      console.error('Admission failed', err);
      const msg = err.response?.data?.error || err.message || 'Failed to complete inpatient admission.';
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  // SUCCESS SCREEN
  if (createdAdmission) {
    return (
      <>
        <HmsModal
          title="Inpatient Admitted Successfully"
          description={`Admission record ${createdAdmission.admissionNumber} created and bed locked to OCCUPIED.`}
          onClose={onClose}
          width={640}
          footer={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', width: '100%' }}>
              <HmsButton variant="primary" onClick={onClose}>
                Done & View Ward Board
              </HmsButton>
            </div>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', alignItems: 'center', textAlign: 'center', padding: '10px 0' }}>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '50%',
              backgroundColor: '#f0fdf4',
              color: '#15803d',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '2px solid #bbf7d0'
            }}>
              <CheckCircle2 size={36} />
            </div>

            <div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: HMS.text }}>
                {createdAdmission.patientName}
              </div>
              <div style={{ fontSize: '13px', color: HMS.textSecondary, marginTop: '4px' }}>
                UHID: <b>{createdAdmission.uhid}</b> · Admission: <b>{createdAdmission.admissionNumber}</b>
              </div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#1e40af', marginTop: '6px' }}>
                Allocated Bed: {createdAdmission.bedNumber} ({createdAdmission.wardName})
              </div>
            </div>

            {/* Print Action Hub */}
            <div style={{
              width: '100%',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '12px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              textAlign: 'left'
            }}>
              <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', color: HMS.label }}>
                Admission Documentation & Physical Tokens
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setShowWristbandModal(true)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '12px 14px',
                    background: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    textAlign: 'left'
                  }}
                >
                  <Printer size={20} color="#2563eb" />
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: HMS.text }}>Print Wristband</div>
                    <div style={{ fontSize: '11px', color: HMS.textSecondary }}>Thermal barcode bracelet</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setShowAttendantPassModal(true)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '12px 14px',
                    background: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    textAlign: 'left'
                  }}
                >
                  <UserCheck size={20} color="#15803d" />
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: HMS.text }}>Attendant Passes</div>
                    <div style={{ fontSize: '11px', color: HMS.textSecondary }}>Primary + Visitor barcodes</div>
                  </div>
                </button>
              </div>

              {createdAdmission.isMlc && (
                <button
                  type="button"
                  onClick={() => setShowMlcModal(true)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '12px 14px',
                    background: '#fff1f2',
                    border: '1px solid #fecdd3',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    textAlign: 'left',
                    marginTop: '4px'
                  }}
                >
                  <Scale size={20} color="#be123c" />
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: '#9f1239' }}>
                      Print Police Intimation Slip ({createdAdmission.mlcNumber})
                    </div>
                    <div style={{ fontSize: '11px', color: '#be123c' }}>Statutory MLC Police station dispatch form</div>
                  </div>
                </button>
              )}
            </div>
          </div>
        </HmsModal>

        {showWristbandModal && wristbandData && (
          <WristbandPrintModal wristband={wristbandData} onClose={() => setShowWristbandModal(false)} />
        )}
        {showAttendantPassModal && createdAdmission.attendantPasses && (
          <AttendantPassPrintModal
            admission={createdAdmission}
            passes={createdAdmission.attendantPasses}
            onClose={() => setShowAttendantPassModal(false)}
          />
        )}
        {showMlcModal && createdAdmission.mlcRecord && (
          <MlcIntimationPrintModal
            admission={createdAdmission}
            mlc={createdAdmission.mlcRecord}
            onClose={() => setShowMlcModal(false)}
          />
        )}
      </>
    );
  }

  // WIZARD FORM MODAL
  return (
    <HmsModal
      title="Inpatient Admission & Bed Allocation"
      description="Enterprise intake pipeline: Bed locking, Attendant Passes, MLC protocol, and Advance settlement"
      onClose={onClose}
      width={780}
      busy={busy}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
          <div>
            {step > 1 && (
              <HmsButton variant="secondary" onClick={() => setStep((s) => (s - 1) as any)} disabled={busy}>
                Back
              </HmsButton>
            )}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <HmsButton variant="secondary" onClick={onClose} disabled={busy}>
              Cancel
            </HmsButton>
            {step < 4 ? (
              <HmsButton variant="primary" onClick={() => setStep((s) => (s + 1) as any)}>
                Next: {step === 1 ? 'Bed' : step === 2 ? 'Attendant Passes' : 'MLC & Deposit'}
              </HmsButton>
            ) : (
              <HmsButton variant="primary" onClick={handleAdmit} disabled={busy || !reservation} title={reservation ? '' : 'Waiting for a reserved bed'}>
                {busy ? 'Admitting Patient...' : reservation ? `Admit into ${reservation.bed?.number}` : 'Waiting for a reserved bed'}
              </HmsButton>
            )}
          </div>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {error && (
          <div style={{
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: '8px',
            padding: '10px 14px',
            color: '#b91c1c',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}>
            <AlertTriangle size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* Step Indicator */}
        <div style={{ display: 'flex', borderBottom: '1px solid #e2e8f0', paddingBottom: '10px', gap: '12px' }}>
          {[
            { n: 1, label: '1. Patient & Doctor' },
            { n: 2, label: '2. Bed' },
            { n: 3, label: '3. Attendant Passes' },
            { n: 4, label: '4. MLC & Deposit' },
          ].map((s) => (
            <button
              key={s.n}
              type="button"
              onClick={() => setStep(s.n as any)}
              style={{
                background: 'none',
                border: 'none',
                padding: '4px 8px',
                fontSize: '13px',
                fontWeight: step === s.n ? 700 : 500,
                color: step === s.n ? '#2563eb' : HMS.textSecondary,
                borderBottom: step === s.n ? '2px solid #2563eb' : '2px solid transparent',
                cursor: 'pointer'
              }}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* STEP 1: PATIENT & DOCTOR */}
        {step === 1 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Patient Search / Select */}
            <div>
              <label style={SECTION_LABEL}>Select Inpatient (Search Name or UHID)</label>
              {!selectedPatient ? (
                <div style={{ marginTop: '6px' }}>
                  <input
                    type="text"
                    placeholder="Type patient name or UHID..."
                    style={INPUT}
                    value={patientSearch}
                    onChange={(e) => setPatientSearch(e.target.value)}
                  />
                  {patientSearch.trim().length > 0 && (
                    <div style={{
                      maxHeight: '160px',
                      overflowY: 'auto',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      marginTop: '4px',
                      background: '#ffffff'
                    }}>
                      {patients
                        .filter((p) =>
                          `${p.firstName ?? p.first_name} ${p.lastName ?? p.last_name}`.toLowerCase().includes(patientSearch.toLowerCase()) ||
                          p.uhid.toLowerCase().includes(patientSearch.toLowerCase())
                        )
                        .slice(0, 5)
                        .map((p) => (
                          <div
                            key={p.id}
                            onClick={() => {
                              setSelectedPatient(p);
                              setPatientSearch('');
                            }}
                            style={{
                              padding: '8px 12px',
                              cursor: 'pointer',
                              borderBottom: '1px solid #f1f5f9',
                              display: 'flex',
                              justifyContent: 'space-between',
                              fontSize: '13px'
                            }}
                          >
                            <span style={{ fontWeight: 600 }}>{p.firstName ?? p.first_name} {p.lastName ?? p.last_name}</span>
                            <span style={{ color: HMS.textSecondary }}>{p.uhid} · {p.gender}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              ) : (
                <div style={{
                  marginTop: '6px',
                  background: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  borderRadius: '10px',
                  padding: '12px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center'
                }}>
                  <div>
                    <div style={{ fontSize: '15px', fontWeight: 800, color: HMS.text }}>
                      {selectedPatient.firstName ?? selectedPatient.first_name} {selectedPatient.lastName ?? selectedPatient.last_name}
                    </div>
                    <div style={{ fontSize: '12px', color: HMS.textSecondary, marginTop: '2px' }}>
                      UHID: <b>{selectedPatient.uhid}</b> · Gender: <b>{selectedPatient.gender}</b> · Blood: <b>{selectedPatient.blood_group || 'Unknown'}</b>
                    </div>
                    {selectedPatient.allergies && selectedPatient.allergies.length > 0 && (
                      <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ background: '#fef2f2', color: '#dc2626', fontSize: '11px', fontWeight: 700, padding: '2px 6px', borderRadius: '4px' }}>
                          ⚠️ ALLERGIES: {selectedPatient.allergies.join(', ')}
                        </span>
                      </div>
                    )}
                  </div>
                  <HmsButton variant="secondary" onClick={() => setSelectedPatient(null)}>
                    Change
                  </HmsButton>
                </div>
              )}
            </div>

            {/* Doctor & Specialty */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
              <div>
                <label style={SECTION_LABEL}>Admitting Consultant / Doctor</label>
                <select
                  style={{ ...INPUT, marginTop: '4px' }}
                  value={selectedDoctorId}
                  onChange={(e) => setSelectedDoctorId(e.target.value)}
                >
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {(d.name || '').startsWith('Dr.') ? d.name : `Dr. ${d.name || d.user?.first_name || d.designation}`} ({d.department || d.specialty || 'General'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={SECTION_LABEL}>Primary Specialty</label>
                <input
                  type="text"
                  style={{ ...INPUT, marginTop: '4px' }}
                  value={primarySpecialty}
                  onChange={(e) => setPrimarySpecialty(e.target.value)}
                  placeholder="e.g. Internal Medicine, Cardiology"
                />
              </div>
            </div>

            {/* Referral Source & Diagnosis */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
              <div>
                <label style={SECTION_LABEL}>Referral Source</label>
                <select
                  style={{ ...INPUT, marginTop: '4px' }}
                  value={referredFrom}
                  onChange={(e) => setReferredFrom(e.target.value as any)}
                >
                  <option value="OPD">OPD Doctor Consultation</option>
                  <option value="EMERGENCY">Emergency & Trauma Triage</option>
                  <option value="DIRECT">Direct / Walk-In Admission</option>
                  <option value="TRANSFER_IN">External Transfer In</option>
                </select>
              </div>

              <div>
                <label style={SECTION_LABEL}>Planned Discharge Date</label>
                <input
                  type="date"
                  style={{ ...INPUT, marginTop: '4px' }}
                  value={plannedDischargeDate}
                  onChange={(e) => setPlannedDischargeDate(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label style={SECTION_LABEL}>Admitting Diagnosis & Clinical Reason *</label>
              <textarea
                style={{ ...TEXTAREA, marginTop: '4px', minHeight: '60px' }}
                value={admittingDiagnosis}
                onChange={(e) => setAdmittingDiagnosis(e.target.value)}
                placeholder="Document provisional diagnosis, presenting complaints, and admission justification..."
              />
            </div>

            {/* Isolation & Diet */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
              <div>
                <label style={SECTION_LABEL}>Infection Precaution / Isolation</label>
                <select
                  style={{ ...INPUT, marginTop: '4px' }}
                  value={isolationType}
                  onChange={(e) => {
                    setIsolationType(e.target.value);
                    setIsolationRequired(e.target.value !== 'NONE');
                  }}
                >
                  <option value="NONE">No Isolation Required (Standard)</option>
                  <option value="CONTACT">Contact Precautions (MRSA / VRE)</option>
                  <option value="DROPLET">Droplet Precautions (Flu / Meningitis)</option>
                  <option value="AIRBORNE">Airborne Negative Pressure (TB / COVID)</option>
                  <option value="PROTECTIVE">Protective Isolation (Immunocompromised)</option>
                </select>
              </div>

              <div>
                <label style={SECTION_LABEL}>Inpatient Diet Category</label>
                <select
                  style={{ ...INPUT, marginTop: '4px' }}
                  value={dietCategory}
                  onChange={(e) => setDietCategory(e.target.value)}
                >
                  <option value="REGULAR">Regular Normal Diet</option>
                  <option value="DIABETIC">Diabetic Low GI Diet</option>
                  <option value="SOFT">Soft / Low Residue Diet</option>
                  <option value="RENAL">Renal Diet (Low Protein/Low Potassium)</option>
                  <option value="NPO_FASTING">Nil Per Os (NPO / Fasting)</option>
                  <option value="CLEAR_LIQUID">Clear Liquid Diet</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: BED (bed-management Phase 4: the desk requests, the Ward Manager reserves, admission uses it) */}
        {step === 2 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {!selectedPatient ? (
              <HmsNotice tone="amber">Choose the patient first (step 1).</HmsNotice>
            ) : !bedQueue ? (
              <div style={{ padding: '20px', textAlign: 'center', color: HMS.textSecondary }}>Checking this patient's bed request…</div>
            ) : reservation ? (
              <HmsNotice tone="green">
                Bed <b>{reservation.bed?.number}</b> ({reservation.bed?.ward}) is reserved for {selectedPatient.firstName || selectedPatient.first_name} by {reservation.reservedBy} · {timeLeft(reservation.expiresAt)}. Continue to admit into it.
              </HmsNotice>
            ) : liveRequest ? (
              <HmsNotice tone="amber" action={<HmsButton size="sm" onClick={() => void loadBedQueue(selectedPatient.id)}>Check again</HmsButton>}>
                Bed requested ({liveRequest.number}, {liveRequest.urgency.toLowerCase().replace('_', ' ')}{liveRequest.wantedWardType ? `, ${liveRequest.wantedWardType}` : ''}). Waiting for the Ward Manager to reserve a bed; admit once it is reserved.
              </HmsNotice>
            ) : pendingReferral ? (
              <HmsNotice tone="blue" action={<HmsButton size="sm" onClick={() => void loadBedQueue(selectedPatient.id)}>Check again</HmsButton>}>
                This patient's referral ({pendingReferral.source.toLowerCase()}, {pendingReferral.wardType}) is on the Ward Manager's list. Admit once a bed is reserved.
              </HmsNotice>
            ) : (
              <>
                <HmsNotice tone="blue">Ask the ward for a bed. The Ward Manager reserves a suitable free bed for {bedQueue.reservationHours} hours, then you admit into it.</HmsNotice>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}><span style={SECTION_LABEL}>Ward type</span>
                    <select style={INPUT} value={reqWardType} onChange={(e) => setReqWardType(e.target.value)}>
                      {['General Ward', 'Male Ward', 'Female Ward', 'Semi-Private (Twin Sharing)', 'Deluxe Suite', 'Intensive Care Unit (ICU)', 'High Dependency Unit (HDU)',
                        'Neonatal ICU (NICU)', 'Pediatric Ward', 'Maternity Ward', 'Isolation Ward', 'Day Care'].map((w) => <option key={w}>{w}</option>)}
                    </select></label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}><span style={SECTION_LABEL}>Urgency</span>
                    <select style={INPUT} value={reqUrgency} onChange={(e) => setReqUrgency(e.target.value)}>
                      <option value="ROUTINE">Routine</option><option value="URGENT">Urgent</option><option value="STAT_EMERGENCY">Emergency</option>
                    </select></label>
                </div>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}><span style={SECTION_LABEL}>Note for the ward (optional)</span>
                  <input style={INPUT} value={reqNotes} onChange={(e) => setReqNotes(e.target.value)} placeholder="e.g. needs oxygen, isolation, near the nursing station" /></label>
                <div><HmsButton variant="primary" icon={BedDouble} disabled={busy} onClick={() => void requestBed()}>Request a bed</HmsButton></div>
              </>
            )}
          </div>
        )}

        {/* STEP 3: ATTENDANT PASSES */}
        {step === 3 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              padding: '10px 14px',
              fontSize: '12px',
              color: HMS.textSecondary
            }}>
              <b>NABH Security Policy:</b> Every admitted inpatient is entitled to 1 Primary 24x7 Bedside Attendant Pass with barcoded biometric verification.
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '14px' }}>
              <div>
                <label style={SECTION_LABEL}>Primary Attendant Full Name</label>
                <input
                  type="text"
                  style={{ ...INPUT, marginTop: '4px' }}
                  placeholder="e.g. Ramesh Kumar"
                  value={attendantName}
                  onChange={(e) => setAttendantName(e.target.value)}
                />
              </div>

              <div>
                <label style={SECTION_LABEL}>Relationship to Inpatient</label>
                <select
                  style={{ ...INPUT, marginTop: '4px' }}
                  value={attendantRelationship}
                  onChange={(e) => setAttendantRelationship(e.target.value)}
                >
                  <option value="Spouse">Spouse</option>
                  <option value="Parent">Parent / Mother / Father</option>
                  <option value="Child">Son / Daughter</option>
                  <option value="Sibling">Brother / Sister</option>
                  <option value="Next of Kin">Next of Kin</option>
                  <option value="Guardian">Legal Guardian</option>
                  <option value="Relative">Relative</option>
                  <option value="Friend">Friend / Colleague</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
              <div>
                <label style={SECTION_LABEL}>Attendant Contact Phone Number</label>
                <input
                  type="tel"
                  style={{ ...INPUT, marginTop: '4px' }}
                  placeholder="10-digit mobile number"
                  value={attendantPhone}
                  onChange={(e) => setAttendantPhone(e.target.value)}
                />
              </div>

              <div>
                <label style={SECTION_LABEL}>Govt Photo ID Type</label>
                <select
                  style={{ ...INPUT, marginTop: '4px' }}
                  value={attendantGovtIdType}
                  onChange={(e) => setAttendantGovtIdType(e.target.value)}
                >
                  <option value="AADHAAR">Aadhaar Card (UIDAI)</option>
                  <option value="PAN_CARD">PAN Card</option>
                  <option value="VOTER_ID">Election Voter ID</option>
                  <option value="DRIVING_LICENSE">Driving License</option>
                  <option value="PASSPORT">Passport</option>
                </select>
              </div>
            </div>

            <div>
              <label style={SECTION_LABEL}>Govt Photo ID Number / Verification Digits</label>
              <input
                type="text"
                style={{ ...INPUT, marginTop: '4px' }}
                placeholder="e.g. XXXX-XXXX-5821"
                value={attendantGovtIdNumber}
                onChange={(e) => setAttendantGovtIdNumber(e.target.value)}
              />
            </div>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '12px',
              background: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: '8px'
            }}>
              <input
                type="checkbox"
                id="issueVisitorPass"
                checked={issueVisitorPass}
                onChange={(e) => setIssueVisitorPass(e.target.checked)}
                style={{ width: '18px', height: '18px', cursor: 'pointer' }}
              />
              <label htmlFor="issueVisitorPass" style={{ fontSize: '13px', fontWeight: 600, color: HMS.text, cursor: 'pointer' }}>
                Also generate 1 General Visitor Pass for family visiting hours (04:00 PM – 07:00 PM)
              </label>
            </div>
          </div>
        )}

        {/* STEP 4: MLC & ADVANCE DEPOSIT */}
        {step === 4 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Medico-Legal Case Toggle */}
            <div style={{
              border: isMlc ? '2px solid #e11d48' : '1px solid #cbd5e1',
              background: isMlc ? '#fff1f2' : '#f8fafc',
              borderRadius: '10px',
              padding: '14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Scale size={20} color={isMlc ? '#e11d48' : HMS.textSecondary} />
                  <div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: isMlc ? '#9f1239' : HMS.text }}>
                      Medico-Legal Case (MLC) Protocol
                    </div>
                    <div style={{ fontSize: '12px', color: HMS.textSecondary }}>
                      Statutory registration for Road Accidents, Assaults, Burns, Poisonings & Trauma
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={isMlc}
                  onChange={(e) => setIsMlc(e.target.checked)}
                  style={{ width: '20px', height: '20px', cursor: 'pointer' }}
                />
              </div>

              {isMlc && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '6px', borderTop: '1px solid #fecdd3', paddingTop: '12px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={SECTION_LABEL}>Incident Classification</label>
                      <select
                        style={{ ...INPUT, marginTop: '4px' }}
                        value={mlcIncidentType}
                        onChange={(e) => setMlcIncidentType(e.target.value)}
                      >
                        <option value="RTA_ROAD_ACCIDENT">Road Traffic Accident (RTA)</option>
                        <option value="PHYSICAL_ASSAULT">Physical Assault / Violence</option>
                        <option value="BURNS_FIRE">Thermal / Chemical Burns</option>
                        <option value="POISONING_INGESTION">Poisoning / Toxin Ingestion</option>
                        <option value="WORKPLACE_ACCIDENT">Industrial / Workplace Accident</option>
                        <option value="FALL_FROM_HEIGHT">Fall from Height</option>
                        <option value="SUSPECTED_HOMICIDE">Suspected Homicide / Assault</option>
                      </select>
                    </div>

                    <div>
                      <label style={SECTION_LABEL}>Incident Location / Spot</label>
                      <input
                        type="text"
                        style={{ ...INPUT, marginTop: '4px' }}
                        placeholder="e.g. Highway NH-44 near Bypass"
                        value={mlcIncidentLocation}
                        onChange={(e) => setMlcIncidentLocation(e.target.value)}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={SECTION_LABEL}>Police Station Jurisdiction</label>
                      <input
                        type="text"
                        style={{ ...INPUT, marginTop: '4px' }}
                        placeholder="e.g. Sector 14 Police Station"
                        value={policeStationName}
                        onChange={(e) => setPoliceStationName(e.target.value)}
                      />
                    </div>

                    <div>
                      <label style={SECTION_LABEL}>Constable / Officer Name & Badge</label>
                      <input
                        type="text"
                        style={{ ...INPUT, marginTop: '4px' }}
                        placeholder="e.g. Constable R. Yadav #4412"
                        value={constableNameBadge}
                        onChange={(e) => setConstableNameBadge(e.target.value)}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={SECTION_LABEL}>Brought By</label>
                      <select
                        style={{ ...INPUT, marginTop: '4px' }}
                        value={mlcBroughtBy}
                        onChange={(e) => setMlcBroughtBy(e.target.value)}
                      >
                        <option value="POLICE">Police Personnel</option>
                        <option value="108_AMBULANCE">108 / Emergency Ambulance</option>
                        <option value="RELATIVES">Relatives / Family</option>
                        <option value="GOOD_SAMARITAN">Good Samaritan / Passerby</option>
                        <option value="SELF">Self / Walk-in</option>
                      </select>
                    </div>

                    <div>
                      <label style={SECTION_LABEL}>Brought By Name & Contact</label>
                      <input
                        type="text"
                        style={{ ...INPUT, marginTop: '4px' }}
                        placeholder="Name and phone number"
                        value={mlcBroughtByName}
                        onChange={(e) => setMlcBroughtByName(e.target.value)}
                      />
                    </div>
                  </div>

                  <div>
                    <label style={SECTION_LABEL}>Injury Description / Weapon Nature</label>
                    <input
                      type="text"
                      style={{ ...INPUT, marginTop: '4px' }}
                      placeholder="e.g. Laceration right temporal scalp, compound tibia fracture"
                      value={injuryNature}
                      onChange={(e) => setInjuryNature(e.target.value)}
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <input
                      type="checkbox"
                      id="evidenceSealed"
                      checked={evidenceSealed}
                      onChange={(e) => setEvidenceSealed(e.target.checked)}
                      style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                    />
                    <label htmlFor="evidenceSealed" style={{ fontSize: '12px', fontWeight: 700, color: '#9f1239', cursor: 'pointer' }}>
                      Physical forensic evidence (clothes/samples) sealed in tamper-evident bag
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* Financial Advance & Emergency Exemption */}
            <div style={{
              border: isClinicalEmergencyExemption ? '2px solid #d97706' : '1px solid #cbd5e1',
              background: isClinicalEmergencyExemption ? '#fffbeb' : '#ffffff',
              borderRadius: '10px',
              padding: '14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: HMS.text }}>Financial Intake & Advance Deposit</div>
                  <div style={{ fontSize: '12px', color: HMS.textSecondary }}>
                    Initial IPD admission deposit against room rent, medication and nursing charges
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <input
                    type="checkbox"
                    id="emergencyExemption"
                    checked={isClinicalEmergencyExemption}
                    onChange={(e) => setIsClinicalEmergencyExemption(e.target.checked)}
                    style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                  />
                  <label htmlFor="emergencyExemption" style={{ fontSize: '12px', fontWeight: 700, color: '#b45309', cursor: 'pointer' }}>
                    Clinical Emergency Exemption (₹0 Deposit)
                  </label>
                </div>
              </div>

              {!isClinicalEmergencyExemption ? (
                <div>
                  <label style={SECTION_LABEL}>Advance Amount Collected (₹)</label>
                  <input
                    type="number"
                    style={{ ...INPUT, marginTop: '4px' }}
                    value={advanceAmount}
                    onChange={(e) => setAdvanceAmount(Number(e.target.value))}
                    min={0}
                    step={500}
                  />
                  <div style={{ fontSize: '11px', color: HMS.textSecondary, marginTop: '4px' }}>
                    Generates official admission deposit receipt `REC-YYYYMMDD-XXXX` credited to patient ledger.
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={{ ...SECTION_LABEL, color: '#b45309' }}>
                    Clinical Emergency Exemption Justification (Mandatory Audit Trail) *
                  </label>
                  <textarea
                    style={{ ...TEXTAREA, borderColor: '#fde68a', background: '#ffffff', minHeight: '60px' }}
                    value={emergencyExemptionReason}
                    onChange={(e) => setEmergencyExemptionReason(e.target.value)}
                    placeholder="Document clinical emergency state (e.g. Severe septic shock, acute STEMI triage) authorizing zero advance deposit admission..."
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </HmsModal>
  );
};
