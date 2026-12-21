// Pharmacy · controlled-drug register · CdReconcileModal (split from ControlledDrugRegisterWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { ShieldCheck, X } from 'lucide-react';
import type { CdRegister } from './useCdRegister';

export const CdReconcileModal: React.FC<{ w: CdRegister }> = ({ w }) => {
  const { eligibleWitnesses, handleSubmitReconciliation, handleVerifyReconcileWitness, isReconcileOpen, physicalCount, reconcileBatchId, reconcileDiscrepancyNotes, reconcileError, reconcileWitnessId, reconcileWitnessPin, reconcileWitnessVerified, setIsReconcileOpen, setPhysicalCount, setReconcileBatchId, setReconcileDiscrepancyNotes, setReconcileWitnessId, setReconcileWitnessPin, setReconcileWitnessVerified, variance, vaultItems } = w;
  return (
    <>
      {isReconcileOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(17, 24, 39, 0.7)',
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
              maxWidth: '520px',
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
                padding: '16px 20px',
                borderBottom: '1px solid #e5e7eb',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ShieldCheck size={20} color="#2563eb" />
                <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: '#111827' }}>
                  Vault Shelf Physical Count Reconciliation
                </h3>
              </div>
              <button
                onClick={() => setIsReconcileOpen(false)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#6b7280' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>
                  Select Vault Medicine & Batch
                </label>
                <select
                  value={reconcileBatchId}
                  onChange={(e) => {
                    setReconcileBatchId(e.target.value);
                    const b = vaultItems
                      .flatMap((v) => v.batches)
                      .find((b) => b.id === e.target.value);
                    if (b) setPhysicalCount(b.available_quantity);
                  }}
                  style={{
                    width: '100%',
                    height: '38px',
                    borderRadius: '8px',
                    border: '1px solid #d1d5db',
                    padding: '0 10px',
                    fontSize: '13px',
                    marginTop: '4px',
                  }}
                >
                  {vaultItems.map((v) =>
                    v.batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {v.name} ({b.batch_number}) · Reg Balance: {b.available_quantity}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* Physical Count Input and Variance Card */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>
                    Physical Count Verified on Shelf
                  </label>
                  <input
                    type="number"
                    value={physicalCount}
                    onChange={(e) => setPhysicalCount(Number(e.target.value))}
                    style={{
                      width: '100%',
                      height: '38px',
                      borderRadius: '8px',
                      border: '1px solid #d1d5db',
                      padding: '0 10px',
                      fontSize: '14px',
                      fontWeight: 700,
                      marginTop: '4px',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>
                    Audit Variance
                  </label>
                  <div
                    style={{
                      height: '38px',
                      borderRadius: '8px',
                      padding: '0 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: '14px',
                      fontWeight: 700,
                      marginTop: '4px',
                      background: variance === 0 ? '#f0fdf4' : '#fef2f2',
                      border: `1px solid ${variance === 0 ? '#bbf7d0' : '#fecaca'}`,
                      color: variance === 0 ? '#15803d' : '#b91c1c',
                    }}
                  >
                    <span>{variance === 0 ? '0 (Reconciled)' : `${variance} (Discrepancy)`}</span>
                  </div>
                </div>
              </div>

              {/* Discrepancy Note if variance != 0 */}
              {variance !== 0 && (
                <div>
                  <label style={{ fontSize: '12px', fontWeight: 600, color: '#b91c1c' }}>
                    Discrepancy Investigation Reason (Mandatory)
                  </label>
                  <textarea
                    rows={2}
                    value={reconcileDiscrepancyNotes}
                    onChange={(e) => setReconcileDiscrepancyNotes(e.target.value)}
                    placeholder="e.g. 1 vial broken during shelf count, quarantined for write-off"
                    style={{
                      width: '100%',
                      borderRadius: '8px',
                      border: '1px solid #fecaca',
                      padding: '8px 10px',
                      fontSize: '13px',
                      marginTop: '4px',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              )}

              {/* Secondary Witness Countersignature */}
              <div
                style={{
                  padding: '12px',
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  borderRadius: '10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#1e3a8a' }}>
                  Witness Countersignature (PIN 4412)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr auto', gap: '6px' }}>
                  <select
                    value={reconcileWitnessId}
                    onChange={(e) => {
                      setReconcileWitnessId(e.target.value);
                      setReconcileWitnessVerified(false);
                    }}
                    style={{
                      height: '36px',
                      borderRadius: '6px',
                      border: '1px solid #93c5fd',
                      fontSize: '12px',
                      padding: '0 6px',
                    }}
                  >
                    {eligibleWitnesses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.badge})
                      </option>
                    ))}
                  </select>

                  <input
                    type="password"
                    placeholder="PIN"
                    value={reconcileWitnessPin}
                    onChange={(e) => {
                      setReconcileWitnessPin(e.target.value);
                      setReconcileWitnessVerified(false);
                    }}
                    style={{
                      height: '36px',
                      borderRadius: '6px',
                      border: '1px solid #93c5fd',
                      fontSize: '12px',
                      padding: '0 8px',
                      boxSizing: 'border-box',
                    }}
                  />

                  <button
                    type="button"
                    onClick={handleVerifyReconcileWitness}
                    style={{
                      height: '36px',
                      padding: '0 12px',
                      borderRadius: '6px',
                      background: '#1d4ed8',
                      color: '#ffffff',
                      border: 'none',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Verify
                  </button>
                </div>

                {reconcileWitnessVerified && (
                  <div style={{ fontSize: '12px', color: '#15803d', fontWeight: 600 }}>
                    ✓ Witness Verified
                  </div>
                )}
              </div>

              {reconcileError && (
                <div style={{ fontSize: '12px', color: '#b91c1c' }}>{reconcileError}</div>
              )}
            </div>

            {/* Footer */}
            <div
              style={{
                padding: '14px 20px',
                borderTop: '1px solid #e5e7eb',
                background: '#f9fafb',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '10px',
              }}
            >
              <button
                type="button"
                onClick={() => setIsReconcileOpen(false)}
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
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmitReconciliation}
                style={{
                  height: '36px',
                  padding: '0 16px',
                  borderRadius: '6px',
                  background: '#2563eb',
                  border: 'none',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Commit Reconciliation
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
