import React from 'react';
import { Printer, ShieldCheck, UserCheck, Clock } from 'lucide-react';
import { HmsModal, HmsButton, HMS, HmsBadge } from '../../components/hms';
import { AttendantPassRecord, InpatientAdmissionRecord } from '../../services/ipdService';
import { brandName } from '../../components/onboarding/useHospitalBrand';

interface AttendantPassPrintModalProps {
  admission: InpatientAdmissionRecord;
  passes: AttendantPassRecord[];
  onClose: () => void;
}

export const AttendantPassPrintModal: React.FC<AttendantPassPrintModalProps> = ({ admission, passes, onClose }) => {
  const handlePrint = () => {
    window.print();
  };

  return (
    <HmsModal
      title="Barcoded Attendant & Visitor Passes"
      description={`Official security clearance passes for Inpatient Admission ${admission.admissionNumber}`}
      onClose={onClose}
      width={740}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
          <span style={{ fontSize: '12px', color: HMS.textSecondary }}>Thermal badge stock / Standard card print</span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <HmsButton variant="secondary" onClick={onClose}>Done</HmsButton>
            <HmsButton variant="primary" icon={Printer} onClick={handlePrint}>Print All Passes</HmsButton>
          </div>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {passes.length === 0 ? (
          <div style={{ padding: '24px', textAlign: 'center', color: HMS.textSecondary }}>
            No attendant passes found for this admission.
          </div>
        ) : (
          passes.map((pass) => {
            const isPrimary = pass.passType === 'PRIMARY_ATTENDANT';
            return (
              <div
                key={pass.id}
                style={{
                  border: isPrimary ? '2px solid #2563eb' : '2px dashed #94a3b8',
                  borderRadius: '12px',
                  background: isPrimary ? '#f8faff' : '#ffffff',
                  padding: '16px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  boxShadow: '0 2px 4px rgba(0,0,0,0.04)',
                }}
              >
                {/* Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: '10px' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '13px', color: HMS.text }}>{brandName('North Hospital & Medical Research Center').toUpperCase()}</div>
                    <div style={{ fontSize: '11px', color: HMS.textSecondary }}>SECURITY & VISITOR CONTROL DESK</div>
                  </div>
                  <HmsBadge tone={isPrimary ? 'blue' : 'amber'}>
                    {isPrimary ? '24x7 Bedside Stay Pass' : 'Visitor Pass (Visiting Hours)'}
                  </HmsBadge>
                </div>

                {/* Body: Attendant & Inpatient info */}
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '16px', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontSize: '11px', textTransform: 'uppercase', color: HMS.label, fontWeight: 700 }}>Attendant Name</div>
                    <div style={{ fontSize: '16px', fontWeight: 800, color: HMS.text }}>{pass.attendantName}</div>
                    <div style={{ fontSize: '12px', color: HMS.textSecondary, marginTop: '2px' }}>
                      Relation: <b>{pass.attendantRelationship}</b> {pass.attendantPhone ? `· Ph: ${pass.attendantPhone}` : ''}
                    </div>
                    {pass.attendantGovtIdNumber && (
                      <div style={{ fontSize: '12px', color: HMS.textSecondary, marginTop: '2px' }}>
                        ID: {pass.attendantGovtIdType} - <b>{pass.attendantGovtIdNumber}</b>
                      </div>
                    )}

                    <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px solid #f1f5f9' }}>
                      <div style={{ fontSize: '11px', textTransform: 'uppercase', color: HMS.label, fontWeight: 700 }}>Inpatient Details</div>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: HMS.text }}>
                        {admission.patientName} ({admission.uhid})
                      </div>
                      <div style={{ fontSize: '12px', color: HMS.textSecondary }}>
                        Ward: <b>{admission.wardName}</b> · Bed: <b>{admission.bedNumber}</b>
                      </div>
                    </div>
                  </div>

                  {/* Barcode & Security stamp */}
                  <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: '#ffffff',
                    padding: '12px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1'
                  }}>
                    <div style={{ letterSpacing: '4px', fontSize: '20px', fontWeight: 900, fontFamily: 'Courier New, monospace' }}>
                      ||||| ||| |||| || |||
                    </div>
                    <div style={{ fontSize: '12px', fontWeight: 800, marginTop: '4px', color: HMS.text }}>{pass.passNumber}</div>
                    <div style={{ fontSize: '10px', color: HMS.textSecondary, marginTop: '2px' }}>{pass.passBarcode}</div>

                    <div style={{
                      marginTop: '8px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '11px',
                      color: pass.securityCheckedIn ? '#15803d' : '#64748b',
                      fontWeight: 600
                    }}>
                      <ShieldCheck size={14} />
                      <span>{pass.securityCheckedIn ? 'Checked-In at Ward' : 'Authorized for Security Clearance'}</span>
                    </div>
                  </div>
                </div>

                {/* Footer notes */}
                <div style={{ fontSize: '10px', color: HMS.textSecondary, display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed #e2e8f0', paddingTop: '8px' }}>
                  <span>{isPrimary ? 'Allowed 1 person bedside stay 24x7. Non-transferable.' : 'Valid only during visiting hours: 04:00 PM – 07:00 PM.'}</span>
                  <span>Issued on: {new Date(pass.issuedAt).toLocaleDateString()}</span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </HmsModal>
  );
};
