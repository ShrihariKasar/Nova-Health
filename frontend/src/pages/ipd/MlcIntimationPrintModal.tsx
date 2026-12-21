import React from 'react';
import { Printer, Scale, ShieldAlert, FileText } from 'lucide-react';
import { HmsModal, HmsButton, HMS, HmsBadge } from '../../components/hms';
import { InpatientMLCRecord, InpatientAdmissionRecord } from '../../services/ipdService';
import { brandName } from '../../components/onboarding/useHospitalBrand';

interface MlcIntimationPrintModalProps {
  admission: InpatientAdmissionRecord;
  mlc: InpatientMLCRecord;
  onClose: () => void;
}

export const MlcIntimationPrintModal: React.FC<MlcIntimationPrintModalProps> = ({ admission, mlc, onClose }) => {
  const handlePrint = () => {
    window.print();
  };

  return (
    <HmsModal
      title="Medico-Legal Case (MLC) Police Intimation Slip"
      description={`Official statutory police intimation form for MLC Case ${mlc.mlcNumber}`}
      onClose={onClose}
      width={760}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
          <span style={{ fontSize: '12px', color: HMS.textSecondary }}>Statutory Medical-Legal Documentation</span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <HmsButton variant="secondary" onClick={onClose}>Done</HmsButton>
            <HmsButton variant="primary" icon={Printer} onClick={handlePrint}>Print Intimation Slip</HmsButton>
          </div>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{
          border: '2px solid #1e293b',
          borderRadius: '10px',
          background: '#ffffff',
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          fontFamily: 'serif',
          color: '#0f172a'
        }}>
          {/* Header */}
          <div style={{ textAlign: 'center', borderBottom: '2px solid #0f172a', paddingBottom: '12px' }}>
            <div style={{ fontSize: '18px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {brandName('North Hospital & Medical Research Center').toUpperCase()}
            </div>
            <div style={{ fontSize: '13px', fontWeight: 600 }}>DEPARTMENT OF EMERGENCY & FORENSIC MEDICINE</div>
            <div style={{ fontSize: '15px', fontWeight: 800, textTransform: 'uppercase', marginTop: '6px', textDecoration: 'underline' }}>
              POLICE INTIMATION OF MEDICO-LEGAL CASE (MLC)
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '8px', fontSize: '13px', fontWeight: 700 }}>
              <span>MLC NO: <b>{mlc.mlcNumber}</b></span>
              <span>ADMISSION NO: <b>{admission.admissionNumber}</b></span>
              <span>DATE: <b>{new Date().toLocaleDateString('en-IN')}</b></span>
            </div>
          </div>

          {/* Recipient */}
          <div style={{ fontSize: '14px', lineHeight: 1.6 }}>
            <div>To,</div>
            <div style={{ fontWeight: 700 }}>The Station House Officer (SHO),</div>
            <div>Police Station: <b>{mlc.policeStationName || 'Jurisdictional Police Station'}</b></div>
            <div>Jurisdiction: <b>{mlc.policeStationJurisdiction || 'Local District'}</b></div>
          </div>

          {/* Statement */}
          <div style={{ fontSize: '14px', lineHeight: 1.6 }}>
            Sir / Madam,
            <br />
            This is to intimate that the following patient has been admitted to this hospital as a <b>Medico-Legal Case</b> for medical treatment and observation:
          </div>

          {/* Patient Details Table */}
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <tbody>
              <tr style={{ borderBottom: '1px solid #cbd5e1' }}>
                <td style={{ padding: '6px 8px', fontWeight: 700, width: '30%', background: '#f8fafc' }}>Patient Full Name:</td>
                <td style={{ padding: '6px 8px' }}>{admission.patientName}</td>
                <td style={{ padding: '6px 8px', fontWeight: 700, width: '20%', background: '#f8fafc' }}>UHID:</td>
                <td style={{ padding: '6px 8px' }}>{admission.uhid}</td>
              </tr>
              <tr style={{ borderBottom: '1px solid #cbd5e1' }}>
                <td style={{ padding: '6px 8px', fontWeight: 700, background: '#f8fafc' }}>Age / Gender:</td>
                <td style={{ padding: '6px 8px' }}>{admission.patientAge || '—'} Yrs / {admission.patientGender}</td>
                <td style={{ padding: '6px 8px', fontWeight: 700, background: '#f8fafc' }}>Ward / Bed:</td>
                <td style={{ padding: '6px 8px' }}>{admission.wardName} · Bed {admission.bedNumber}</td>
              </tr>
              <tr style={{ borderBottom: '1px solid #cbd5e1' }}>
                <td style={{ padding: '6px 8px', fontWeight: 700, background: '#f8fafc' }}>Nature of Incident:</td>
                <td style={{ padding: '6px 8px' }} colSpan={3}><b>{mlc.incidentType.replace(/_/g, ' ')}</b></td>
              </tr>
              <tr style={{ borderBottom: '1px solid #cbd5e1' }}>
                <td style={{ padding: '6px 8px', fontWeight: 700, background: '#f8fafc' }}>Date & Time of Incident:</td>
                <td style={{ padding: '6px 8px' }}>{mlc.incidentDateTime ? new Date(mlc.incidentDateTime).toLocaleString('en-IN') : 'As reported'}</td>
                <td style={{ padding: '6px 8px', fontWeight: 700, background: '#f8fafc' }}>Place of Incident:</td>
                <td style={{ padding: '6px 8px' }}>{mlc.incidentLocation || 'Not specified'}</td>
              </tr>
              <tr style={{ borderBottom: '1px solid #cbd5e1' }}>
                <td style={{ padding: '6px 8px', fontWeight: 700, background: '#f8fafc' }}>Brought By:</td>
                <td style={{ padding: '6px 8px' }}>{mlc.broughtBy} {mlc.broughtByName ? `(${mlc.broughtByName})` : ''}</td>
                <td style={{ padding: '6px 8px', fontWeight: 700, background: '#f8fafc' }}>Contact:</td>
                <td style={{ padding: '6px 8px' }}>{mlc.broughtByPhone || '—'}</td>
              </tr>
              <tr style={{ borderBottom: '1px solid #cbd5e1' }}>
                <td style={{ padding: '6px 8px', fontWeight: 700, background: '#f8fafc' }}>Injuries / Condition:</td>
                <td style={{ padding: '6px 8px' }} colSpan={3}>{mlc.injuryNature || admission.admittingDiagnosis}</td>
              </tr>
              <tr>
                <td style={{ padding: '6px 8px', fontWeight: 700, background: '#f8fafc' }}>Physical Evidence:</td>
                <td style={{ padding: '6px 8px' }} colSpan={3}>
                  {mlc.evidenceSealed ? `SEALED & PRESERVED: ${mlc.evidenceDescription || 'Clothes / gastric aspirate'}` : 'No physical evidence sealed'}
                </td>
              </tr>
            </tbody>
          </table>

          {/* Signatures */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', marginTop: '30px', paddingTop: '20px', borderTop: '1px solid #cbd5e1' }}>
            <div>
              <div style={{ height: '40px' }}></div>
              <div style={{ borderTop: '1px solid #000000', width: '220px', fontSize: '13px', fontWeight: 700 }}>
                Medical Officer / Superintendent
              </div>
              <div style={{ fontSize: '12px', color: '#475569' }}>{brandName('North Hospital & Medical Research Center')}</div>
            </div>

            <div>
              <div style={{ height: '40px' }}></div>
              <div style={{ borderTop: '1px solid #000000', width: '220px', fontSize: '13px', fontWeight: 700 }}>
                Police Acknowledgment Receipt
              </div>
              <div style={{ fontSize: '12px', color: '#475569' }}>
                Name: {mlc.constableNameBadge || 'Constable / Officer on duty'}
              </div>
              <div style={{ fontSize: '12px', color: '#475569' }}>
                Belt / Badge No: ________________
              </div>
            </div>
          </div>
        </div>
      </div>
    </HmsModal>
  );
};
