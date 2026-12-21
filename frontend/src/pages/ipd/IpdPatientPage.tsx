// One inpatient, for a doctor on their care team (doctor-access plan, Phase 2). The server opens the IPD endpoints for
// this admission only (permissions.care_team_access); IPD staff see the full panel here too.
// IpdPatientPanel opens inside the workspace the doctor is in (My patients keeps the OT / OPD menu); the page at
// /ipd/patient/:id wraps the same panel for a direct link.
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Users } from 'lucide-react';
import { HmsButton, HmsEmpty, HmsNotice, HmsShell } from '../../components/hms';
import type { HmsNavGroup } from '../../components/hms';
import { useAuth } from '../../context/AuthContext';
import { useCurrency } from '../../config/currency';
import { RoleType } from '../../types';
import { ipdService } from '../../services/ipdService';
import type { InpatientAdmissionRecord } from '../../services/ipdService';
import { PatientDetail } from './IpdDashboard';

const IPD_ALWAYS = [RoleType.WARD_MANAGER, RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN];

const useAdmission = (id: string) => {
  const [a, setA] = useState<InpatientAdmissionRecord | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => ipdService.getAdmission(id).then((r) => { setA(r); setError(''); }).catch((e) => {
    const code = e?.response?.status;
    setError(code === 403 ? 'This patient is not on your care team, so you cannot open their record.' : 'The patient could not be loaded.');
  }), [id]);
  useEffect(() => { void load(); }, [load]);
  return { a, error, load };
};

/** The patient panel with a way back, for use inside any workspace. */
export const IpdPatientPanel: React.FC<{ admissionId: string; onBack: () => void; backLabel?: string }> = ({ admissionId, onBack, backLabel = 'Back to my patients' }) => {
  const { user } = useAuth();
  const { format } = useCurrency();
  const { a, error, load } = useAdmission(admissionId);
  const ipdStaff = !!user && (IPD_ALWAYS.includes(user.role as RoleType) || (user.assignedDepartments || []).includes('IPD_WARD'));
  return (
    <>
      <div><HmsButton size="sm" variant="ghost" icon={ArrowLeft} onClick={onBack}>{backLabel}</HmsButton></div>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      {!a && !error && <HmsEmpty>Loading the patient…</HmsEmpty>}
      {a && (
        <div style={{ border: '1px solid #E5E7EB', borderRadius: '12px', background: '#fff', overflow: 'hidden' }}>
          <PatientDetail a={a} focus="rounds" open={() => undefined} onPrintWristband={() => undefined} money={format}
            onChanged={() => { void load(); }} limited={user?.role === RoleType.DOCTOR_ASSISTANT ? 'assistant' : !ipdStaff} />
        </div>
      )}
    </>
  );
};

export const IpdPatientPage: React.FC = () => {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { a } = useAdmission(id);
  const ipdStaff = !!user && (IPD_ALWAYS.includes(user.role as RoleType) || (user.assignedDepartments || []).includes('IPD_WARD'));
  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/'));
  const navGroups: HmsNavGroup[] = [{ label: 'Doctor', items: [{ key: 'patient', label: a ? a.patientName : 'Patient', icon: Users }] }];
  return (
    <HmsShell
      navLabel="Patient navigation" navGroups={navGroups} activeKey="patient" onNavigate={() => undefined}
      department={{ name: 'Inpatient', scope: a ? `${a.wardName || ''} · ${a.bedNumber || ''}` : 'Inpatient record', roleBadge: 'CARE TEAM', roleName: ipdStaff ? 'IPD staff' : 'Care-team doctor', responsibility: 'This patient only' }}
      roleLabel="Care team"
      crumb={`Inpatient · ${a ? a.admissionNumber : '…'}`}
    >
      <IpdPatientPanel admissionId={id} onBack={back} />
    </HmsShell>
  );
};

export default IpdPatientPage;
