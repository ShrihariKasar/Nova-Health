// Pharmacy · IPD ward supply · IpdModals (split from IPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Siren, Check, Stethoscope, X } from 'lucide-react';
import type { IpdWorkspace } from './useIpdWorkspace';

export const IpdSubstitutionModal: React.FC<{ w: IpdWorkspace }> = ({ w }) => {
  const { activeOrder, handleAuthorizeSubstitution, prescriberApprovalNotes, prescriberApprovedCheck, selectedSubstitute, setPrescriberApprovalNotes, setPrescriberApprovedCheck, setSubstitutionModalOpen, substitutingItem, substitutionModalOpen } = w;
  return (
    <>
      {substitutionModalOpen && substitutingItem && selectedSubstitute && (
        <div className="hms-backdrop" style={{ position: 'fixed', inset: 0, background: 'rgba(17, 24, 39, 0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
          <div style={{ background: '#fff', width: '500px', maxWidth: '92vw', borderRadius: '14px', padding: '24px', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Stethoscope size={20} color="#2563eb" />
                <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#111827' }}>Prescriber Approval for Substitution</h3>
              </div>
              <X size={20} style={{ cursor: 'pointer' }} onClick={() => setSubstitutionModalOpen(false)} />
            </div>

            <div style={{ padding: '12px', background: '#eff6ff', borderRadius: '10px', border: '1px solid #bfdbfe', fontSize: '13px', color: '#1d4ed8' }}>
              Therapeutic substitution requires attending prescriber authorization before dispensing. A permanent audit record will be logged with MAR and clinical pharmacy governance.
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', padding: '12px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0', fontSize: '12px' }}>
              <div>
                <div style={{ color: '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '10px' }}>Original Prescribed</div>
                <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '13px', marginTop: '2px' }}>{substitutingItem.name}</div>
                <div style={{ color: '#dc2626', marginTop: '2px' }}>{substitutingItem.available_stock} in stock (Stock shortage)</div>
              </div>
              <div>
                <div style={{ color: '#059669', fontWeight: 600, textTransform: 'uppercase', fontSize: '10px' }}>Proposed Alternative</div>
                <div style={{ fontWeight: 700, color: '#059669', fontSize: '13px', marginTop: '2px' }}>{selectedSubstitute.name}</div>
                <div style={{ color: '#059669', marginTop: '2px' }}>{selectedSubstitute.stock} available in Central Store</div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>
                Prescriber
              </label>
              <input
                value={activeOrder?.doctor_name || ''}
                disabled
                style={{ height: '38px', padding: '0 12px', border: '1px solid #e5e7eb', borderRadius: '10px', fontSize: '13px', background: '#f9fafb', color: '#374151' }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>
                Clinical Rationale & Prescriber Remarks
              </label>
              <textarea
                rows={2}
                value={prescriberApprovalNotes}
                onChange={(e) => setPrescriberApprovalNotes(e.target.value)}
                placeholder="Clinical reason, dose equivalence verified, prescriber phone/verbal approval note"
                style={{ padding: '10px 12px', border: '1px solid #e5e7eb', borderRadius: '10px', fontSize: '13px', outline: 'none' }}
              />
            </div>

            <div
              onClick={() => setPrescriberApprovedCheck(!prescriberApprovedCheck)}
              style={{ display: 'flex', gap: '10px', alignItems: 'center', padding: '12px', borderRadius: '10px', border: '1px solid #e5e7eb', background: prescriberApprovedCheck ? '#eff6ff' : '#fff', cursor: 'pointer' }}
            >
              <span style={{ width: '18px', height: '18px', borderRadius: '4px', border: `1.5px solid ${prescriberApprovedCheck ? '#2563eb' : '#d1d5db'}`, background: prescriberApprovedCheck ? '#2563eb' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {prescriberApprovedCheck && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
              </span>
              <span style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>
                Prescriber verbal / electronic approval verified
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
              <button
                onClick={() => setSubstitutionModalOpen(false)}
                style={{ height: '40px', padding: '0 16px', borderRadius: '10px', background: '#fff', border: '1px solid #d1d5db', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                onClick={handleAuthorizeSubstitution}
                disabled={!prescriberApprovedCheck}
                style={{ height: '40px', padding: '0 16px', borderRadius: '10px', background: '#2563eb', color: '#fff', border: 'none', fontSize: '14px', fontWeight: 600, cursor: prescriberApprovedCheck ? 'pointer' : 'not-allowed', opacity: prescriberApprovedCheck ? 1 : 0.5 }}
              >
                Authorize & Record Audit
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const IpdEmergencyModal: React.FC<{ w: IpdWorkspace }> = ({ w }) => {
  const { activeOrder, emergencyCdRemarks, emergencyModalOpen, emergencyNurseInput, emergencyReasonInput, handleExecuteEmergency, setEmergencyCdRemarks, setEmergencyModalOpen, setEmergencyNurseInput, setEmergencyReasonInput } = w;
  return (
    <>
      {emergencyModalOpen && (
        <div className="hms-backdrop" style={{ position: 'fixed', inset: 0, background: 'rgba(17, 24, 39, 0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
          <div style={{ background: '#fff', width: '480px', maxWidth: '90vw', borderRadius: '14px', padding: '24px', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Siren size={20} color="#dc2626" />
                <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#111827' }}>STAT Emergency Release</h3>
              </div>
              <X size={20} style={{ cursor: 'pointer' }} onClick={() => setEmergencyModalOpen(false)} />
            </div>

            <div style={{ padding: '12px', background: '#fef2f2', borderRadius: '10px', border: '1px solid #fecaca', fontSize: '13px', color: '#dc2626' }}>
              Immediate release with abbreviated checks. Stock will decrement and charge will post to admission ledger automatically. Full clinical and MAR validation is flagged for retrospective review within 24 hours.
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>
                Reason for Emergency Release <span style={{ color: '#dc2626' }}>*</span>
              </label>
              <textarea
                rows={2}
                value={emergencyReasonInput}
                onChange={(e) => setEmergencyReasonInput(e.target.value)}
                placeholder="e.g. Acute arrhythmia crisis, verbal order Dr. Morgan"
                style={{ padding: '10px 12px', border: '1px solid #e5e7eb', borderRadius: '10px', fontSize: '13px', outline: 'none' }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>
                Received by Nurse <span style={{ color: '#dc2626' }}>*</span>
              </label>
              <input
                value={emergencyNurseInput}
                onChange={(e) => setEmergencyNurseInput(e.target.value)}
                placeholder="Nurse name"
                style={{ height: '38px', padding: '0 12px', border: '1px solid #e5e7eb', borderRadius: '10px', fontSize: '13px', outline: 'none' }}
              />
            </div>

            {activeOrder?.has_cd && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>
                  Controlled Drug Remarks <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <input
                  value={emergencyCdRemarks}
                  onChange={(e) => setEmergencyCdRemarks(e.target.value)}
                  placeholder="Schedule X seal and register page"
                  style={{ height: '38px', padding: '0 12px', border: '1px solid #e5e7eb', borderRadius: '10px', fontSize: '13px', outline: 'none' }}
                />
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
              <button
                onClick={() => setEmergencyModalOpen(false)}
                style={{ height: '40px', padding: '0 16px', borderRadius: '10px', background: '#fff', border: '1px solid #d1d5db', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                onClick={handleExecuteEmergency}
                style={{ height: '40px', padding: '0 16px', borderRadius: '10px', background: '#dc2626', color: '#fff', border: 'none', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
              >
                Release Immediately
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
