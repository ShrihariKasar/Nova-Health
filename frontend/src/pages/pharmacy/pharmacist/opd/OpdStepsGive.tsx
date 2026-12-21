// Pharmacy · OPD counter · OpdStepsGive (split from OPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { CircleCheck, Check, Package, Receipt, FileText } from 'lucide-react';
import type { OpdWorkspace } from './useOpdWorkspace';
import { B, formatINR } from './opdShared';
import { OpdPickItemsV2 } from './OpdItemsV2';

export const OpdStepPick: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeOrder, billableItems, labelsAffixed, pickedLines, prescriptionOutcome, setLabelsAffixed, setPickedLines, wizardStep } = w;
  return (
    <>
      {wizardStep === 5 && (
                          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                                PICK &amp; LABEL · FEFO ALLOCATION
                              </div>
                              {prescriptionOutcome === 'PARTIAL_PURCHASE' && (
                                <span style={{ fontSize: '11px', fontWeight: 600, color: '#b45309', background: '#fffbeb', border: '1px solid #fde68a', padding: '1px 6px', borderRadius: '4px' }}>
                                  Picking {billableItems.length} selected items
                                </span>
                              )}
                            </div>

                            {/* new look (section 21, P3): the same rows with batch and expiry pill */}
                            {w.v2 ? <OpdPickItemsV2 w={w} /> : (<>
                            {billableItems.map((it) => {
                              const isPicked = !!pickedLines[it.id];
                              return (
                                <div
                                  key={it.id}
                                  onClick={() => setPickedLines({ ...pickedLines, [it.id]: !isPicked })}
                                  style={{
                                    display: 'flex',
                                    gap: '10px',
                                    alignItems: 'flex-start',
                                    padding: '12px',
                                    border: '1px solid #e5e7eb',
                                    borderRadius: '10px',
                                    cursor: 'pointer',
                                    background: isPicked ? '#eff6ff' : '#fff',
                                  }}
                                >
                                  <span
                                    style={{
                                      width: '18px',
                                      height: '18px',
                                      flexShrink: 0,
                                      borderRadius: '5px',
                                      border: `1.5px solid ${isPicked ? '#2563eb' : '#d1d5db'}`,
                                      background: isPicked ? '#2563eb' : '#fff',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                    }}
                                  >
                                    {isPicked && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                  </span>
                                  <div style={{ minWidth: 0 }}>
                                    <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>
                                      {it.medicine_name} × {it.prescribed_quantity}
                                    </div>
                                    <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>
                                      Batch {it.suggested_fefo_batch?.batch_number || 'B-ACTIVE-24'} (Exp {it.suggested_fefo_batch?.expiry_date || '2027-08'})
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                            </>)}

                            {prescriptionOutcome === 'PARTIAL_PURCHASE' && activeOrder.items && activeOrder.items.length > billableItems.length && (
                              <div style={{ padding: '8px 10px', borderRadius: '6px', background: '#f8fafc', border: '1px dashed #cbd5e1', fontSize: '11px', color: '#64748b' }}>
                                {activeOrder.items.length - billableItems.length} unselected medicine(s) excluded from batch allocation. No stock will be deducted for them.
                              </div>
                            )}

                            <div
                              onClick={() => setLabelsAffixed(!labelsAffixed)}
                              style={{
                                display: 'flex',
                                gap: '10px',
                                alignItems: 'flex-start',
                                padding: '12px',
                                border: '1px solid #e5e7eb',
                                borderRadius: '10px',
                                cursor: 'pointer',
                                background: labelsAffixed ? '#eff6ff' : '#fff',
                              }}
                            >
                              <span style={{ width: '18px', height: '18px', flexShrink: 0, borderRadius: '5px', border: `1.5px solid ${labelsAffixed ? '#2563eb' : '#d1d5db'}`, background: labelsAffixed ? '#2563eb' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                {labelsAffixed && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                              </span>
                              <div>
                                <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Dosage labels printed and affixed</div>
                                <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>
                                  Patient name, dose, timing, and storage instructions affixed on every pack
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
    </>
  );
};

export const OpdStepCounsel: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { counselChecks, counselLang, setCounselChecks, setCounselLang, wizardStep } = w;
  return (
    <>
      {wizardStep === 6 && (
                          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                                PATIENT COUNSELING · BEFORE DISPENSE
                              </span>
                              <span style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>
                                {Object.values(counselChecks).filter(Boolean).length} of 4
                              </span>
                            </div>

                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                              <span style={{ fontSize: '13px', color: '#4b5563' }}>Language</span>
                              <select
                                value={counselLang}
                                onChange={(e) => setCounselLang(e.target.value)}
                                style={{ height: '36px', padding: '0 10px', border: '1px solid #e5e7eb', borderRadius: '10px', fontSize: '13px', background: '#fff' }}
                              >
                                <option>English</option>
                                <option>Hindi</option>
                                <option>Kannada</option>
                                <option>Tamil</option>
                                <option>Telugu</option>
                              </select>
                            </div>

                            {[
                              { key: 'dosage', t: 'Dosage and route', s: 'Explained how many units per dose and method of intake' },
                              { key: 'timing', t: 'Timing and meal relationship', s: 'Explained before/after food, spacing, and duration' },
                              { key: 'side_effects', t: 'Common side effects & precautions', s: 'Explained drowsiness, hydration, and when to contact doctor' },
                              { key: 'storage', t: 'Storage conditions', s: 'Room temperature / refrigeration guidance confirmed' },
                            ].map((c) => {
                              const checked = counselChecks[c.key];
                              return (
                                <div
                                  key={c.key}
                                  onClick={() => setCounselChecks({ ...counselChecks, [c.key]: !checked })}
                                  style={{
                                    display: 'flex',
                                    gap: '10px',
                                    alignItems: 'flex-start',
                                    padding: '10px 12px',
                                    border: '1px solid #e5e7eb',
                                    borderRadius: '10px',
                                    cursor: 'pointer',
                                    background: checked ? '#eff6ff' : '#fff',
                                  }}
                                >
                                  <span style={{ width: '18px', height: '18px', flexShrink: 0, borderRadius: '5px', border: `1.5px solid ${checked ? '#2563eb' : '#d1d5db'}`, background: checked ? '#2563eb' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    {checked && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                  </span>
                                  <div>
                                    <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>{c.t}</div>
                                    <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>{c.s}</div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
    </>
  );
};

export const OpdStepDispense: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeOrder, billableItems, billableTotal, owedOf, prescriptionOutcome, qtyOf, wizardStep } = w;
  // new look: count only medicines still owed (a part-given prescription also lists what was handed over before)
  const givingNow = billableItems.filter((it) => owedOf(it) > 0 && qtyOf(it) > 0);
  const leftAfter = (activeOrder?.items || []).filter((it) => owedOf(it) > 0 && !givingNow.some((g) => g.id === it.id && qtyOf(g) >= owedOf(g))).length;
  return (
    <>
      {wizardStep === 7 && (
                          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            {activeOrder.status === 'DISPENSED' ? (
                              <div style={{ display: 'flex', gap: '10px', padding: '12px', borderRadius: '10px', background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                                <CircleCheck size={18} color="#15803d" className="hms-tick" />
                                <div>
                                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#15803d' }}>Dispensed and handed over</div>
                                  <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '2px' }}>
                                    Prescription marked Fulfilled · moved to Completed today
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <>
                                <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                                  ON DISPENSE, THE SYSTEM WILL
                                </div>
                                {w.v2 && prescriptionOutcome === 'PARTIAL_PURCHASE' && (
                                  <div style={{ padding: '10px 12px', borderRadius: '8px', background: leftAfter > 0 ? 'var(--st-waiting-bg)' : 'var(--st-done-bg)', border: `1px solid ${leftAfter > 0 ? 'var(--st-waiting-border)' : 'var(--st-done-border)'}`, fontSize: '13px', color: 'var(--text)' }}>
                                    {leftAfter > 0
                                      ? <>Giving <strong>{givingNow.length} {givingNow.length === 1 ? 'medicine' : 'medicines'}</strong> now ({formatINR(billableTotal)}). <strong>{leftAfter}</strong> {leftAfter === 1 ? 'stays' : 'stay'} open for the patient to collect later.</>
                                      : <>Giving the last <strong>{givingNow.length} {givingNow.length === 1 ? 'medicine' : 'medicines'}</strong> ({formatINR(billableTotal)}). Nothing is left to collect, so the prescription closes.</>}
                                  </div>
                                )}
                                {!w.v2 && prescriptionOutcome === 'PARTIAL_PURCHASE' && (
                                  <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#fffbeb', border: '1px solid #fde68a', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                    <div style={{ fontSize: '13px', fontWeight: 600, color: '#b45309' }}>
                                      Partial Dispense Confirmation
                                    </div>
                                    <div style={{ fontSize: '12px', color: '#78350f' }}>
                                      Dispensing {billableItems.length} selected items ({formatINR(billableTotal)}). {activeOrder.items ? activeOrder.items.length - billableItems.length : 0} unselected items remain open for future collection. Status will transition to PARTIALLY DISPENSED.
                                    </div>
                                  </div>
                                )}
                                {[
                                  { t: 'Deduct batch inventory by FEFO', s: 'Batches updated atomically in live pharmacy ledger', icon: Package },
                                  { t: 'Post charge to Billing Ledger', s: 'Invoice items generated with payment status', icon: Receipt },
                                  { t: 'Update Patient Clinical Record', s: 'Medications recorded as Dispensed in EHR', icon: FileText },
                                  { t: 'Log statutory audit trail', s: 'Pharmacist ID, time, and counseling recorded', icon: CircleCheck },
                                ].map((x, idx) => {
                                  const Icon = x.icon;
                                  return (
                                    <div key={idx} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '10px 0', borderBottom: '1px solid #f3f4f6' }}>
                                      <Icon size={16} color="#4b5563" />
                                      <div>
                                        <div style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>{x.t}</div>
                                        <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>{x.s}</div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </>
                            )}
                          </div>
                        )}
    </>
  );
};
