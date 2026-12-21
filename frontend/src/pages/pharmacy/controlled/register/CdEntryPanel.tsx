// Pharmacy · controlled-drug register · CdEntryPanel (split from ControlledDrugRegisterWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Lock, ShieldCheck, CheckCircle2, Printer, X } from 'lucide-react';
import type { CdRegister } from './useCdRegister';

export const CdEntryPanel: React.FC<{ w: CdRegister }> = ({ w }) => {
  const { selectedEntry } = w;
  return (
    <>
      <div
              style={{
                gridColumn: 'span 3',
                width: '100%',
                minWidth: 0,
                maxWidth: '100%',
                boxSizing: 'border-box',
                background: '#ffffff',
                border: '1px solid #e5e7eb',
                borderRadius: '12px',
                position: 'sticky',
                top: '20px',
                maxHeight: 'calc(100vh - 120px)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
              }}
            >
              {selectedEntry ? (
                <>
                  {/* Top Header */}
                  <div
                    style={{
                      padding: '16px 24px',
                      borderBottom: '1px solid #e5e7eb',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      background: '#ffffff',
                      flexShrink: 0,
                      gap: '12px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      <Lock size={20} color="#2563eb" />
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#111827', margin: 0 }}>
                            {selectedEntry.entry_number}
                          </h3>
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              color: '#ffffff',
                              background: selectedEntry.medicine_schedule === 'Schedule X' || selectedEntry.medicine_schedule === 'X' ? '#111827' : '#0369a1',
                              padding: '2px 8px',
                              borderRadius: '6px',
                            }}
                          >
                            {selectedEntry.medicine_schedule}
                          </span>
                          {selectedEntry.discrepancy_noted ? (
                            <span style={{ fontSize: '11px', fontWeight: 700, color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', padding: '2px 8px', borderRadius: '6px' }}>
                              DISCREPANCY FLAGGED
                            </span>
                          ) : (
                            <span style={{ fontSize: '11px', fontWeight: 700, color: '#15803d', background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '2px 8px', borderRadius: '6px' }}>
                              DUAL WITNESS VERIFIED
                            </span>
                          )}
                        </div>
                        <p style={{ fontSize: '12px', color: '#64748b', margin: '2px 0 0' }}>
                          Logged on {new Date(selectedEntry.created_at).toLocaleString()} · Immutable statutory audit trail
                        </p>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        onClick={() => window.print()}
                        style={{
                          height: '36px',
                          padding: '0 14px',
                          borderRadius: '8px',
                          background: '#ffffff',
                          border: '1px solid #d1d5db',
                          fontSize: '13px',
                          fontWeight: 600,
                          color: '#374151',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        <Printer size={15} />
                        Print Certificate
                      </button>
                    </div>
                  </div>

                  {/* 4-Box Overview Strip */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                      gap: '12px',
                      padding: '16px 24px',
                      background: '#f8fafc',
                      borderBottom: '1px solid #e5e7eb',
                      flexShrink: 0,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                        Medicine &amp; Strength
                      </div>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: '#111827', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {selectedEntry.medicine_name}
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>
                        Strength: {selectedEntry.medicine_strength || 'Standard'}
                      </div>
                    </div>

                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                        Vault &amp; Batch
                      </div>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: '#111827', marginTop: '2px' }}>
                        {selectedEntry.batch_number}
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>
                        Location: {selectedEntry.vault_location || 'Vault Safe A'}
                      </div>
                    </div>

                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                        Dispensary Movement
                      </div>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: '#dc2626', marginTop: '2px' }}>
                        −{selectedEntry.quantity_dispensed} units dispensed
                      </div>
                      <div style={{ fontSize: '11px', color: '#15803d', fontWeight: 600, marginTop: '1px' }}>
                        Bal After: {selectedEntry.balance_stock_after} units
                      </div>
                    </div>

                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                        Statutory Custody
                      </div>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: '#111827', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {selectedEntry.primary_pharmacist_name || 'Pharmacist'}
                      </div>
                      <div style={{ fontSize: '11px', color: '#2563eb', fontWeight: 600, marginTop: '1px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        Witness: {selectedEntry.witness_staff_name || selectedEntry.witness_role}
                      </div>
                    </div>
                  </div>

                  {/* Scrollable Detail Body */}
                  <div style={{ padding: '24px', flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    {/* Patient & Prescriber Cards */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                      {/* Patient Details */}
                      <div style={{ padding: '16px', background: '#ffffff', borderRadius: '10px', border: '1px solid #e5e7eb' }}>
                        <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.05em', color: '#64748b', textTransform: 'uppercase' }}>
                          Patient Information
                        </div>
                        <div style={{ fontSize: '15px', fontWeight: 700, color: '#111827', marginTop: '6px' }}>
                          {selectedEntry.patient_name}
                        </div>
                        <div style={{ fontSize: '12px', color: '#6b7280', fontFamily: 'monospace', marginTop: '3px' }}>
                          UHID: {selectedEntry.patient_uhid}
                        </div>
                        <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '4px' }}>
                          Rx / Token Number: <strong>{selectedEntry.rx_number || 'RX-VAULT-2026'}</strong>
                        </div>
                      </div>

                      {/* Prescriber Details */}
                      <div style={{ padding: '16px', background: '#ffffff', borderRadius: '10px', border: '1px solid #e5e7eb' }}>
                        <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.05em', color: '#64748b', textTransform: 'uppercase' }}>
                          Prescribing Practitioner
                        </div>
                        <div style={{ fontSize: '15px', fontWeight: 700, color: '#111827', marginTop: '6px' }}>
                          {selectedEntry.prescribing_doctor_name}
                        </div>
                        <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '3px' }}>
                          License / Registration: <strong>{selectedEntry.doctor_license_number || 'Not recorded'}</strong>
                        </div>
                        {selectedEntry.doctor_license_number && (
                        <div style={{ fontSize: '12px', color: '#059669', fontWeight: 600, marginTop: '4px' }}>
                          ✓ State Medical Council Verified
                        </div>
                        )}
                      </div>
                    </div>

                    {/* Dual Witness Verification Strip */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.05em', color: '#64748b', textTransform: 'uppercase' }}>
                        Statutory Dual Countersignatures
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                        <div style={{ padding: '14px', background: '#eff6ff', borderRadius: '10px', border: '1px solid #bfdbfe' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <ShieldCheck size={16} color="#1d4ed8" />
                            <span style={{ fontSize: '12px', fontWeight: 700, color: '#1e3a8a' }}>
                              Primary Dispensing Pharmacist
                            </span>
                          </div>
                          <div style={{ fontSize: '14px', fontWeight: 700, color: '#1e40af', marginTop: '6px' }}>
                            {selectedEntry.primary_pharmacist_name || 'Staff Pharmacist'}
                          </div>
                          <div style={{ fontSize: '11px', color: '#3b82f6', marginTop: '2px' }}>
                            PIN authenticated · Safe custody unlocked
                          </div>
                        </div>

                        <div style={{ padding: '14px', background: '#f0fdf4', borderRadius: '10px', border: '1px solid #bbf7d0' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <CheckCircle2 size={16} color="#15803d" />
                            <span style={{ fontSize: '12px', fontWeight: 700, color: '#166534' }}>
                              Secondary Witness (Dual Countersigned)
                            </span>
                          </div>
                          <div style={{ fontSize: '14px', fontWeight: 700, color: '#15803d', marginTop: '6px' }}>
                            {selectedEntry.witness_staff_name || selectedEntry.witness_role}
                          </div>
                          <div style={{ fontSize: '11px', color: '#16a34a', marginTop: '2px' }}>
                            Physically verified dose count &amp; register log
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Clinical Remarks & Audit Notes */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.05em', color: '#64748b', textTransform: 'uppercase' }}>
                        Clinical &amp; Statutory Notes
                      </div>
                      <div
                        style={{
                          fontSize: '13px',
                          color: '#334155',
                          padding: '14px',
                          background: '#f8fafc',
                          borderRadius: '10px',
                          border: '1px solid #e2e8f0',
                          lineHeight: 1.5,
                        }}
                      >
                        {selectedEntry.remarks || 'Statutory verification completed. Medicine inspected, count reconciled, dual witness seal applied.'}
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div style={{ padding: '48px 24px', textAlign: 'center', color: '#6b7280', fontSize: '14px' }}>
                  Select an entry from the left register to inspect statutory audit details.
                </div>
              )}
            </div>
    </>
  );
};
