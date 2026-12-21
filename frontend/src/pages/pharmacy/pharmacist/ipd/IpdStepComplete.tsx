// Pharmacy · IPD ward supply · IpdStepComplete (split from IPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { CheckCircle2, Siren, Pill, Boxes, History } from 'lucide-react';
import type { IpdWorkspace } from './useIpdWorkspace';
import { BADGE_STYLES } from './ipdShared';

export const IpdStepComplete: React.FC<{ w: IpdWorkspace }> = ({ w }) => {
  const { activeOrder, collectionTimeInput, pharmacistName, receivingNurse, wizardStep } = w;
  return (
    <>
      {wizardStep === 5 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', borderRadius: '10px', background: activeOrder.is_emergency ? '#fef2f2' : '#f0fdf4', border: `1px solid ${activeOrder.is_emergency ? '#fecaca' : '#bbf7d0'}` }}>
                              {activeOrder.is_emergency ? <Siren size={18} color="#dc2626" /> : <CheckCircle2 size={18} color="#15803d" />}
                              <div>
                                <div style={{ fontSize: '14px', fontWeight: 600, color: activeOrder.is_emergency ? '#dc2626' : '#15803d' }}>
                                  {activeOrder.is_emergency ? 'Emergency Issued' : 'Issued to Ward'}
                                </div>
                                <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '2px' }}>
                                  {receivingNurse} · {activeOrder.ward} · Bedside MAR Synchronized
                                </div>
                              </div>
                            </div>

                            {/* Requirement 4: Ward Handover History Card */}
                            <div style={{ padding: '12px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                                <History size={14} color="#64748b" />
                                WARD HANDOVER CUSTODY DETAILS
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', paddingBottom: '4px', borderBottom: '1px dashed #e2e8f0' }}>
                                <span style={{ color: '#64748b' }}>Order Number</span>
                                <span style={{ fontWeight: 600, color: '#0f172a' }}>{activeOrder.order_number}</span>
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', paddingBottom: '4px', borderBottom: '1px dashed #e2e8f0' }}>
                                <span style={{ color: '#64748b' }}>Patient</span>
                                <span style={{ fontWeight: 600, color: '#0f172a' }}>{activeOrder.patient_name} ({activeOrder.admission_number})</span>
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', paddingBottom: '4px', borderBottom: '1px dashed #e2e8f0' }}>
                                <span style={{ color: '#64748b' }}>Ward & Bed</span>
                                <span style={{ fontWeight: 600, color: '#0f172a' }}>{activeOrder.ward} · Bed {activeOrder.bed}</span>
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', paddingBottom: '4px', borderBottom: '1px dashed #e2e8f0' }}>
                                <span style={{ color: '#64748b' }}>Collected By (Nurse)</span>
                                <span style={{ fontWeight: 600, color: '#0f172a' }}>{receivingNurse}</span>
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', paddingBottom: '4px', borderBottom: '1px dashed #e2e8f0' }}>
                                <span style={{ color: '#64748b' }}>Collection Time</span>
                                <span style={{ fontWeight: 600, color: '#0f172a' }}>{collectionTimeInput}</span>
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', paddingBottom: '4px', borderBottom: '1px dashed #e2e8f0' }}>
                                <span style={{ color: '#64748b' }}>Handed Over By</span>
                                <span style={{ fontWeight: 600, color: '#0f172a' }}>{pharmacistName}</span>
                              </div>
                              {activeOrder.has_cd && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', paddingBottom: '4px', borderBottom: '1px dashed #e2e8f0' }}>
                                  <span style={{ color: '#64748b' }}>Controlled Drug</span>
                                  <span style={{ fontWeight: 600, color: '#15803d' }}>Count Verified & Signed</span>
                                </div>
                              )}
                              {activeOrder.has_cold_chain && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                                  <span style={{ color: '#64748b' }}>Cold Chain</span>
                                  <span style={{ fontWeight: 600, color: '#0369a1' }}>2–8 °C Cold-Pack Box Verified</span>
                                </div>
                              )}
                            </div>

                            {/* Dispensed Items & Batches Summary */}
                            <div style={{ padding: '12px', background: '#fff', borderRadius: '10px', border: '1px solid #e5e7eb', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                                <Boxes size={14} color="#64748b" />
                                DISPENSED MEDICINES & ALLOCATED BATCHES ({activeOrder.lines.length})
                              </div>
                              {activeOrder.lines.map((l) => (
                                <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', padding: '6px 0', borderBottom: '1px dashed #f1f5f9' }}>
                                  <div>
                                    <span style={{ fontWeight: 600, color: '#0f172a' }}>{l.name}</span>
                                    <span style={{ color: '#64748b', marginLeft: '6px' }}>× {l.prescribed_quantity}</span>
                                    <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '1px' }}>
                                      {l.allocations && l.allocations.length > 0
                                        ? l.allocations.map((a) => `${a.batch_number} · Exp ${a.expiry_date} (Qty ${a.allocated_quantity})`).join(', ')
                                        : 'Unit-dose verified'}
                                    </div>
                                  </div>
                                  <span style={{ fontSize: '11px', fontWeight: 600, padding: '2px 8px', borderRadius: '6px', background: '#f0fdf4', color: '#16a34a', border: '1px solid #bbf7d0' }}>
                                    Dispensed
                                  </span>
                                </div>
                              ))}
                            </div>

                            {/* Requirement 5: Live MAR Status in Step 5 */}
                            <div style={{ padding: '12px', background: '#f0f9ff', borderRadius: '10px', border: '1px solid #bae6fd', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <Pill size={16} color="#0369a1" />
                                <div>
                                  <div style={{ fontSize: '13px', fontWeight: 600, color: '#0369a1' }}>MAR Integration: Ready To Administer</div>
                                  <div style={{ fontSize: '11px', color: '#0284c7' }}>Bedside workstation synchronized · Nurse administration enabled</div>
                                </div>
                              </div>
                              <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '6px', background: '#0369a1', color: '#fff' }}>
                                LIVE
                              </span>
                            </div>

                            {/* Requirement 3: Substitution Audit Trail in Step 5 if any */}
                            {activeOrder.substitution_history && activeOrder.substitution_history.length > 0 && (
                              <div style={{ padding: '12px', background: '#fffbeb', borderRadius: '10px', border: '1px solid #fde68a', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                <div style={{ fontSize: '12px', fontWeight: 700, color: '#b45309' }}>
                                  RECORDED SUBSTITUTION AUDIT
                                </div>
                                {activeOrder.substitution_history.map((sa) => (
                                  <div key={sa.id} style={{ fontSize: '12px', color: '#4b5563' }}>
                                    <strong>{sa.original_name}</strong> substituted with <strong>{sa.substitute_name}</strong> · Approved by {sa.prescriber_name} at {sa.approved_at || sa.requested_at}
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Summary Cards */}
                            {activeOrder.receipt_data?.result_summary?.map((r, idx) => {
                              const b = BADGE_STYLES[r.badge] || BADGE_STYLES.gray;
                              return (
                                <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', padding: '10px 0', borderBottom: '1px solid #f3f4f6' }}>
                                  <div>
                                    <div style={{ fontSize: '14px', fontWeight: 500, color: '#111827' }}>{r.title}</div>
                                    <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>{r.detail}</div>
                                  </div>
                                  <span style={{ display: 'inline-flex', alignItems: 'center', height: '24px', padding: '0 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, background: b.bg, color: b.fg, border: `1px solid ${b.bd}` }}>
                                    {r.status}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
    </>
  );
};
