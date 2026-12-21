import React, { useRef } from 'react';
import { Printer, AlertTriangle, ShieldAlert } from 'lucide-react';
import { HmsModal, HmsButton, HMS, HmsBadge } from '../../components/hms';
import { WristbandPayload } from '../../services/ipdService';

interface WristbandPrintModalProps {
  wristband: WristbandPayload;
  onClose: () => void;
}

export const WristbandPrintModal: React.FC<WristbandPrintModalProps> = ({ wristband, onClose }) => {
  const printAreaRef = useRef<HTMLDivElement>(null);

  const handlePrint = () => {
    window.print();
  };

  return (
    <HmsModal
      title="Thermal Patient Wristband"
      description="Standard medical patient identification band with barcode & allergy matrix"
      onClose={onClose}
      width={680}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
          <span style={{ fontSize: '12px', color: HMS.textSecondary }}>Standard 1" x 11" Thermal Healthcare Band</span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <HmsButton variant="secondary" onClick={onClose}>Done</HmsButton>
            <HmsButton variant="primary" icon={Printer} onClick={handlePrint}>Print Wristband</HmsButton>
          </div>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {wristband.hasSevereAllergies && (
          <div style={{
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: '8px',
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            color: '#b91c1c',
            fontSize: '13px',
            fontWeight: 600
          }}>
            <ShieldAlert size={18} />
            <span>CRITICAL ALLERGY ALERT: Patient is allergic to {wristband.allergies.join(', ')}. Red indicator affixed to wristband.</span>
          </div>
        )}

        {/* Printable Wristband Container */}
        <div
          ref={printAreaRef}
          className="printable-wristband"
          style={{
            border: '2px dashed #94a3b8',
            borderRadius: '12px',
            background: '#ffffff',
            padding: '16px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            boxShadow: '0 2px 4px rgba(0,0,0,0.05)',
            fontFamily: 'monospace'
          }}
        >
          {/* Header strip */}
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottom: '2px solid #000000',
            paddingBottom: '8px'
          }}>
            <div>
              <div style={{ fontWeight: 800, fontSize: '13px', letterSpacing: '0.05em' }}>{wristband.hospitalName}</div>
              <div style={{ fontSize: '11px', color: '#475569' }}>INPATIENT IDENTIFICATION BAND</div>
            </div>
            <div style={{ display: 'flex', gap: '6px' }}>
              {wristband.isMlc && (
                <span style={{ background: '#000000', color: '#ffffff', fontSize: '11px', fontWeight: 700, padding: '2px 6px', borderRadius: '4px' }}>
                  MLC: {wristband.mlcNumber}
                </span>
              )}
              {wristband.isolationRequired && (
                <span style={{ background: '#dc2626', color: '#ffffff', fontSize: '11px', fontWeight: 700, padding: '2px 6px', borderRadius: '4px' }}>
                  ISO: {wristband.isolationType}
                </span>
              )}
            </div>
          </div>

          {/* Patient Core Identity */}
          <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '16px', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '18px', fontWeight: 800, color: '#000000' }}>{wristband.patientName}</div>
              <div style={{ fontSize: '13px', fontWeight: 600, color: '#1e293b', marginTop: '2px' }}>
                DOB: {wristband.dateOfBirth} | Gender: {wristband.gender} | Blood: {wristband.bloodGroup}
              </div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#475569', marginTop: '4px' }}>
                Ward: <span style={{ fontWeight: 800, color: '#000000' }}>{wristband.ward}</span> · Bed: <span style={{ fontWeight: 800, color: '#000000' }}>{wristband.bedNumber}</span>
              </div>
              <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                Dr: {wristband.admittingDoctor} | Adm: {wristband.admissionTimestamp}
              </div>
            </div>

            {/* Barcode section */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', padding: '10px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              {/* Simulated 1D Barcode with CSS lines */}
              <div style={{ letterSpacing: '4px', fontSize: '24px', fontWeight: 900, fontFamily: 'Courier New, monospace', userSelect: 'none' }}>
                |||| | ||||| || |||
              </div>
              <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '1px', marginTop: '2px' }}>{wristband.uhid}</div>
              <div style={{ fontSize: '10px', color: '#64748b' }}>ADM: {wristband.admissionNumber}</div>
            </div>
          </div>

          {/* Allergy Banner on Band */}
          {wristband.hasSevereAllergies ? (
            <div style={{
              background: '#dc2626',
              color: '#ffffff',
              padding: '6px 12px',
              borderRadius: '4px',
              fontWeight: 800,
              fontSize: '12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between'
            }}>
              <span>⚠️ ALLERGIES RECORDED:</span>
              <span>{wristband.allergies.join(' · ').toUpperCase()}</span>
            </div>
          ) : (
            <div style={{
              background: '#f1f5f9',
              color: '#475569',
              padding: '4px 10px',
              borderRadius: '4px',
              fontSize: '11px',
              fontWeight: 600
            }}>
              No Known Drug Allergies (NKDA) reported at intake
            </div>
          )}
        </div>
      </div>
    </HmsModal>
  );
};
