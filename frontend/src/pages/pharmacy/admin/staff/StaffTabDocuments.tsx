// Pharmacy · admin · staff pop-up · StaffTabDocuments (split from PharmacyStaffModal.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { X } from 'lucide-react';
import type { StaffForm } from './useStaffForm';

export const StaffTabDocuments: React.FC<{ w: StaffForm }> = ({ w }) => {
  const { aadhaarNumber, coldChainCertified, modalTab, ndpsScheduleXClearance, panNumber, setAadhaarNumber, setColdChainCertified, setNdpsScheduleXClearance, setPanNumber, setSpcVerified, spcVerified } = w;
  return (
    <>
      {modalTab === 'documents' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px' }}>
                      Aadhaar Number (12 Digits)
                    </label>
                    <input
                      type="text"
                      maxLength={14}
                      value={aadhaarNumber}
                      onChange={e => setAadhaarNumber(e.target.value)}
                      placeholder="4521 8834 9912"
                      style={{ width: '100%', height: '38px', padding: '0 12px', border: '1px solid #d1d5db', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px' }}>
                      PAN Card Number (10 Alphanumeric)
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      value={panNumber}
                      onChange={e => setPanNumber(e.target.value.toUpperCase())}
                      placeholder="ABCDE1234F"
                      style={{ width: '100%', height: '38px', padding: '0 12px', border: '1px solid #d1d5db', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
                    />
                  </div>
                </div>

                <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: '#1e293b' }}>
                    Clinical & Regulatory Clearances
                  </h4>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      padding: '12px 14px',
                      backgroundColor: '#f8fafc',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      border: '1px solid #e2e8f0'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={spcVerified}
                      onChange={e => setSpcVerified(e.target.checked)}
                      style={{ width: '18px', height: '18px', accentColor: '#2563eb' }}
                    />
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: '#1e293b' }}>
                        State Pharmacy Council Registration Verified
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>
                        Pharmacist license is active and eligible for statutory counter dispensing under the Drugs & Cosmetics Act.
                      </div>
                    </div>
                  </label>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      padding: '12px 14px',
                      backgroundColor: '#f8fafc',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      border: '1px solid #e2e8f0'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={ndpsScheduleXClearance}
                      onChange={e => setNdpsScheduleXClearance(e.target.checked)}
                      style={{ width: '18px', height: '18px', accentColor: '#2563eb' }}
                    />
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: '#1e293b' }}>
                        NDPS Act Schedule X Authorized Custodian
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>
                        Authorized to access vault safe, witness narcotic transactions, and countersign the statutory controlled drug register.
                      </div>
                    </div>
                  </label>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      padding: '12px 14px',
                      backgroundColor: '#f8fafc',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      border: '1px solid #e2e8f0'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={coldChainCertified}
                      onChange={e => setColdChainCertified(e.target.checked)}
                      style={{ width: '18px', height: '18px', accentColor: '#2563eb' }}
                    />
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: '#1e293b' }}>
                        Cold-Chain Biologicals & Insulin Storage Training Certified
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>
                        Trained on temperature loggers (2°C to 8°C) and handling emergency refrigerator alarms.
                      </div>
                    </div>
                  </label>
                </div>
              </div>
            )}
    </>
  );
};
