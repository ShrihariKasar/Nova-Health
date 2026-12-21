// Pharmacy · controlled-drug register · CdExportModal (split from ControlledDrugRegisterWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Printer, X } from 'lucide-react';
import type { CdRegister } from './useCdRegister';

export const CdExportModal: React.FC<{ w: CdRegister }> = ({ w }) => {
  const { exportLoading, inspectionData, isExportOpen, setIsExportOpen } = w;
  return (
    <>
      {isExportOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(17, 24, 39, 0.75)',
            backdropFilter: 'blur(3px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '840px',
              maxHeight: '92vh',
              background: '#ffffff',
              borderRadius: '16px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {/* Header */}
            <div
              style={{
                padding: '16px 24px',
                borderBottom: '1px solid #e5e7eb',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: '#f8fafc',
              }}
            >
              <div>
                <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: '#111827' }}>
                  Statutory Drug Inspector Inspection Register
                </h3>
                <div style={{ fontSize: '12px', color: '#64748b' }}>
                  Compliant with NDPS Act, 1985 & Drugs and Cosmetics Rules (Rule 65 / Schedule X)
                </div>
              </div>
              <button
                onClick={() => setIsExportOpen(false)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#6b7280' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Printable Content */}
            <div style={{ padding: '24px', overflowY: 'auto', flex: 1 }}>
              {exportLoading || !inspectionData ? (
                <div style={{ padding: '40px', textAlign: 'center', color: '#6b7280' }}>
                  Assembling official inspection ledger...
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {/* Facility Details Header */}
                  <div
                    style={{
                      padding: '16px',
                      borderRadius: '10px',
                      border: '1px solid #d1d5db',
                      background: '#ffffff',
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: '10px',
                      fontSize: '12px',
                    }}
                  >
                    <div>
                      <div>
                        Institution: <strong>{inspectionData.hospital_name}</strong>
                      </div>
                      <div>
                        Facility Code: <strong>{inspectionData.facility_code || '—'}</strong>
                      </div>
                      <div>
                        Generated At: {new Date(inspectionData.generated_at).toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div>
                        Drug Licenses: <strong>{inspectionData.drug_license_number || '—'}</strong>
                      </div>
                      <div>
                        NDPS Permit: <strong>{inspectionData.ndps_possession_permit || '—'}</strong>
                      </div>
                      <div>
                        Audit Compliance: <strong>100% Dual Verification Rate</strong>
                      </div>
                    </div>
                  </div>

                  {/* Table of Entries */}
                  <table
                    style={{
                      width: '100%',
                      borderCollapse: 'collapse',
                      fontSize: '12px',
                      textAlign: 'left',
                    }}
                  >
                    <thead>
                      <tr style={{ background: '#f1f5f9', borderBottom: '2px solid #cbd5e1' }}>
                        <th style={{ padding: '8px 10px' }}>Entry #</th>
                        <th style={{ padding: '8px 10px' }}>Date/Time</th>
                        <th style={{ padding: '8px 10px' }}>Medicine</th>
                        <th style={{ padding: '8px 10px' }}>Batch</th>
                        <th style={{ padding: '8px 10px' }}>Patient UHID</th>
                        <th style={{ padding: '8px 10px' }}>Prescriber</th>
                        <th style={{ padding: '8px 10px' }}>Qty</th>
                        <th style={{ padding: '8px 10px' }}>Balance</th>
                        <th style={{ padding: '8px 10px' }}>Signatures</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inspectionData.entries.map((e) => (
                        <tr key={e.entry_number} style={{ borderBottom: '1px solid #e2e8f0' }}>
                          <td style={{ padding: '8px 10px', fontFamily: 'monospace', fontWeight: 600 }}>
                            {e.entry_number}
                          </td>
                          <td style={{ padding: '8px 10px', color: '#64748b' }}>{e.timestamp}</td>
                          <td style={{ padding: '8px 10px', fontWeight: 600 }}>{e.medicine_name}</td>
                          <td style={{ padding: '8px 10px' }}>{e.batch_number}</td>
                          <td style={{ padding: '8px 10px', fontFamily: 'monospace' }}>
                            {e.patient_uhid}
                          </td>
                          <td style={{ padding: '8px 10px' }}>{e.prescribing_doctor}</td>
                          <td style={{ padding: '8px 10px', color: '#dc2626', fontWeight: 700 }}>
                            −{e.quantity_dispensed}
                          </td>
                          <td style={{ padding: '8px 10px', color: '#16a34a', fontWeight: 700 }}>
                            {e.balance_stock_after}
                          </td>
                          <td style={{ padding: '8px 10px', fontSize: '11px', color: '#334155' }}>
                            <div>Ph: {e.primary_pharmacist}</div>
                            <div style={{ color: '#2563eb' }}>Wit: {e.witness_staff}</div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Footer */}
            <div
              style={{
                padding: '14px 24px',
                borderTop: '1px solid #e5e7eb',
                background: '#f8fafc',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div style={{ fontSize: '12px', color: '#64748b' }}>
                Certified true and non-editable statutory digital record.
              </div>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setIsExportOpen(false)}
                  style={{
                    height: '36px',
                    padding: '0 14px',
                    borderRadius: '6px',
                    background: '#ffffff',
                    border: '1px solid #d1d5db',
                    fontSize: '13px',
                    cursor: 'pointer',
                  }}
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  style={{
                    height: '36px',
                    padding: '0 16px',
                    borderRadius: '6px',
                    background: '#111827',
                    border: 'none',
                    color: '#ffffff',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Printer size={15} />
                  Print Inspection Ledger
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
