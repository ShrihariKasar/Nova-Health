// Pharmacy · IPD ward supply · IpdStepsIssueHandover (split from IPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Check } from 'lucide-react';
import type { IpdWorkspace } from './useIpdWorkspace';

export const IpdStepIssue: React.FC<{ w: IpdWorkspace }> = ({ w }) => {
  const { activeOrder, cdRegisterBag, coldPackBox, labelsAffixed, pickedChecks, setCdRegisterBag, setColdPackBox, setLabelsAffixed, setPickedChecks, wizardStep } = w;
  return (
    <>
      {wizardStep === 3 && (
                          <>
                            {/* MAR Validation Before Issue */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                                MAR VALIDATION · PRIOR TO ISSUE
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f3f4f6' }}>
                                <div>
                                  <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Admission active</div>
                                  <div style={{ fontSize: '12px', color: '#6b7280' }}>{activeOrder.admission_number}</div>
                                </div>
                                <span style={{ display: 'inline-flex', alignItems: 'center', height: '22px', padding: '0 6px', borderRadius: '4px', fontSize: '11px', fontWeight: 600, background: activeOrder.mar_validation?.admission_active ? '#f0fdf4' : '#fef2f2', color: activeOrder.mar_validation?.admission_active ? '#15803d' : '#dc2626' }}>
                                  {activeOrder.mar_validation?.admission_active ? 'Verified' : 'Failed'}
                                </span>
                              </div>

                              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f3f4f6' }}>
                                <div>
                                  <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Doctor order active on MAR</div>
                                  <div style={{ fontSize: '12px', color: '#6b7280' }}>{activeOrder.doctor_name} · current MAR</div>
                                </div>
                                <span style={{ display: 'inline-flex', alignItems: 'center', height: '22px', padding: '0 6px', borderRadius: '4px', fontSize: '11px', fontWeight: 600, background: activeOrder.mar_validation?.order_active ? '#f0fdf4' : '#fef2f2', color: activeOrder.mar_validation?.order_active ? '#15803d' : '#dc2626' }}>
                                  {activeOrder.mar_validation?.order_active ? 'Verified' : 'Failed'}
                                </span>
                              </div>

                              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f3f4f6' }}>
                                <div>
                                  <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Patient not discharged</div>
                                  <div style={{ fontSize: '12px', color: '#6b7280' }}>
                                    {activeOrder.mar_validation?.patient_discharged ? `Discharged at ${activeOrder.mar_validation?.discharged_at || '10:15'}` : 'Inpatient'}
                                  </div>
                                </div>
                                <span style={{ display: 'inline-flex', alignItems: 'center', height: '22px', padding: '0 6px', borderRadius: '4px', fontSize: '11px', fontWeight: 600, background: !activeOrder.mar_validation?.patient_discharged ? '#f0fdf4' : '#fef2f2', color: !activeOrder.mar_validation?.patient_discharged ? '#15803d' : '#dc2626' }}>
                                  {!activeOrder.mar_validation?.patient_discharged ? 'Verified' : 'Failed'}
                                </span>
                              </div>
                            </div>

                            {/* Pick & Label Checkboxes */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                                UNIT-DOSE PICK & LABEL
                              </div>
                              {activeOrder.lines.map((l) => {
                                const isPicked = !!pickedChecks[l.id];
                                return (
                                  <div
                                    key={l.id}
                                    onClick={() => setPickedChecks({ ...pickedChecks, [l.id]: !isPicked })}
                                    style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', border: '1px solid #e5e7eb', borderRadius: '10px', cursor: 'pointer', background: isPicked ? '#eff6ff' : '#fff' }}
                                  >
                                    <span style={{ width: '18px', height: '18px', flexShrink: 0, marginTop: '1px', borderRadius: '5px', border: `1.5px solid ${isPicked ? '#2563eb' : '#d1d5db'}`, background: isPicked ? '#2563eb' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                      {isPicked && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                    </span>
                                    <div>
                                      <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>
                                        {l.name} × {l.prescribed_quantity}
                                      </div>
                                      <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>
                                        {l.allocations && l.allocations.length > 0 ? l.allocations.map((a) => `${a.batch_number} · Exp ${a.expiry_date}`).join(', ') : 'Unit dose picked'}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}

                              {/* Labelled check */}
                              <div
                                onClick={() => setLabelsAffixed(!labelsAffixed)}
                                style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', border: '1px solid #e5e7eb', borderRadius: '10px', cursor: 'pointer', background: labelsAffixed ? '#eff6ff' : '#fff' }}
                              >
                                <span style={{ width: '18px', height: '18px', flexShrink: 0, marginTop: '1px', borderRadius: '5px', border: `1.5px solid ${labelsAffixed ? '#2563eb' : '#d1d5db'}`, background: labelsAffixed ? '#2563eb' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                  {labelsAffixed && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                </span>
                                <div>
                                  <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Labelled with patient, bed and admission ID</div>
                                  <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>
                                    {activeOrder.ward} · {activeOrder.bed} · {activeOrder.admission_number}
                                  </div>
                                </div>
                              </div>

                              {/* Cold chain box check */}
                              {activeOrder.has_cold_chain && (
                                <div
                                  onClick={() => setColdPackBox(!coldPackBox)}
                                  style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', border: '1px solid #e5e7eb', borderRadius: '10px', cursor: 'pointer', background: coldPackBox ? '#eff6ff' : '#fff' }}
                                >
                                  <span style={{ width: '18px', height: '18px', flexShrink: 0, marginTop: '1px', borderRadius: '5px', border: `1.5px solid ${coldPackBox ? '#2563eb' : '#d1d5db'}`, background: coldPackBox ? '#2563eb' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    {coldPackBox && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                  </span>
                                  <div>
                                    <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Cold-chain box packed</div>
                                    <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>2–8 °C with temperature strip</div>
                                  </div>
                                </div>
                              )}

                              {/* CD issued against register check */}
                              {activeOrder.has_cd && (
                                <div
                                  onClick={() => setCdRegisterBag(!cdRegisterBag)}
                                  style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', border: '1px solid #e5e7eb', borderRadius: '10px', cursor: 'pointer', background: cdRegisterBag ? '#eff6ff' : '#fff' }}
                                >
                                  <span style={{ width: '18px', height: '18px', flexShrink: 0, marginTop: '1px', borderRadius: '5px', border: `1.5px solid ${cdRegisterBag ? '#2563eb' : '#d1d5db'}`, background: cdRegisterBag ? '#2563eb' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    {cdRegisterBag && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                  </span>
                                  <div>
                                    <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>CD issued against ward CD register</div>
                                    <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>Sealed bag · count recorded</div>
                                  </div>
                                </div>
                              )}
                            </div>
                          </>
                        )}
    </>
  );
};

export const IpdStepHandover: React.FC<{ w: IpdWorkspace }> = ({ w }) => {
  const { activeOrder, cdHandoverRemarks, cdReceiverSig, collectionTimeInput, handoverCounted, handoverFridge, handoverSigned, pharmacistName, receivingNurse, setCdHandoverRemarks, setCdReceiverSig, setCollectionTimeInput, setHandoverCounted, setHandoverFridge, setHandoverSigned, setReceivingNurse, wizardStep } = w;
  return (
    <>
      {wizardStep === 4 && (
                          <>
                            {/* Requirement 4: Ward Handover Tracking Form */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                                WARD HANDOVER TRACKING
                              </div>

                              {/* Handed Over By (Pharmacist) */}
                              <div style={{ padding: '10px 12px', background: '#f9fafb', borderRadius: '10px', border: '1px solid #e5e7eb' }}>
                                <span style={{ fontSize: '11px', color: '#6b7280', textTransform: 'uppercase', fontWeight: 600 }}>
                                  Handed Over By (Pharmacist)
                                </span>
                                <div style={{ fontSize: '13px', fontWeight: 600, color: '#111827', marginTop: '2px' }}>
                                  {pharmacistName}
                                </div>
                              </div>

                              {/* Collected By (Nurse) */}
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>
                                  Collected By (Nurse) <span style={{ color: '#dc2626' }}>*</span>
                                </label>
                                <input
                                  value={receivingNurse}
                                  onChange={(e) => setReceivingNurse(e.target.value)}
                                  placeholder="Receiving nurse name"
                                  style={{ height: '36px', padding: '0 12px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
                                />
                                <div style={{ display: 'flex', gap: '6px', marginTop: '4px', flexWrap: 'wrap' }}>
                                  {[activeOrder.nurse_name, 'Charge Nurse on Duty'].filter((n): n is string => !!n).map((n) => (
                                    <button
                                      key={n}
                                      onClick={() => setReceivingNurse(n)}
                                      style={{
                                        height: '32px',
                                        padding: '0 8px',
                                        borderRadius: '8px',
                                        fontSize: '13px',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        background: receivingNurse === n ? '#eff6ff' : '#f3f4f6',
                                        color: receivingNurse === n ? '#1d4ed8' : '#374151',
                                        border: `1px solid ${receivingNurse === n ? '#bfdbfe' : '#e5e7eb'}`,
                                      }}
                                    >
                                      {n}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              {/* Collection Time */}
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                  <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>
                                    Collection Time <span style={{ color: '#dc2626' }}>*</span>
                                  </label>
                                  <button
                                    onClick={() => setCollectionTimeInput(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))}
                                    style={{ fontSize: '12px', color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600, padding: 0 }}
                                  >
                                    Set to Now
                                  </button>
                                </div>
                                <input
                                  value={collectionTimeInput}
                                  onChange={(e) => setCollectionTimeInput(e.target.value)}
                                  placeholder="e.g. 08:45"
                                  style={{ height: '36px', padding: '0 12px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
                                />
                              </div>
                            </div>

                            {/* Handover Verification Checks */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                                HANDOVER VERIFICATION CHECKS
                              </div>
                              <div
                                onClick={() => setHandoverCounted(!handoverCounted)}
                                style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', border: '1px solid #e5e7eb', borderRadius: '10px', cursor: 'pointer', background: handoverCounted ? '#eff6ff' : '#fff' }}
                              >
                                <span style={{ width: '18px', height: '18px', flexShrink: 0, marginTop: '1px', borderRadius: '5px', border: `1.5px solid ${handoverCounted ? '#2563eb' : '#d1d5db'}`, background: handoverCounted ? '#2563eb' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                  {handoverCounted && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                </span>
                                <div>
                                  <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Items and quantities counted with receiving nurse</div>
                                  <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>Per bed, per item</div>
                                </div>
                              </div>

                              <div
                                onClick={() => setHandoverSigned(!handoverSigned)}
                                style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', border: '1px solid #e5e7eb', borderRadius: '10px', cursor: 'pointer', background: handoverSigned ? '#eff6ff' : '#fff' }}
                              >
                                <span style={{ width: '18px', height: '18px', flexShrink: 0, marginTop: '1px', borderRadius: '5px', border: `1.5px solid ${handoverSigned ? '#2563eb' : '#d1d5db'}`, background: handoverSigned ? '#2563eb' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                  {handoverSigned && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                </span>
                                <div>
                                  <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Ward copy signed</div>
                                  <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>Nurse name, ID and time on the issue slip</div>
                                </div>
                              </div>

                              {activeOrder.has_cold_chain && (
                                <div
                                  onClick={() => setHandoverFridge(!handoverFridge)}
                                  style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', border: '1px solid #e5e7eb', borderRadius: '10px', cursor: 'pointer', background: handoverFridge ? '#eff6ff' : '#fff' }}
                                >
                                  <span style={{ width: '18px', height: '18px', flexShrink: 0, marginTop: '1px', borderRadius: '5px', border: `1.5px solid ${handoverFridge ? '#2563eb' : '#d1d5db'}`, background: handoverFridge ? '#2563eb' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    {handoverFridge && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                  </span>
                                  <div>
                                    <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Cold items placed in ward fridge</div>
                                    <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>Fridge log updated</div>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Controlled Drug Handover */}
                            {activeOrder.has_cd && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>CONTROLLED DRUG HANDOVER</div>
                                <div
                                  onClick={() => setCdReceiverSig(!cdReceiverSig)}
                                  style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', border: '1px solid #e5e7eb', borderRadius: '10px', cursor: 'pointer', background: cdReceiverSig ? '#eff6ff' : '#fff' }}
                                >
                                  <span style={{ width: '18px', height: '18px', flexShrink: 0, marginTop: '1px', borderRadius: '5px', border: `1.5px solid ${cdReceiverSig ? '#2563eb' : '#d1d5db'}`, background: cdReceiverSig ? '#2563eb' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    {cdReceiverSig && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                  </span>
                                  <div>
                                    <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Receiver signature captured</div>
                                    <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>Signed in ward CD register and on issue slip</div>
                                  </div>
                                </div>
                                <textarea
                                  rows={2}
                                  value={cdHandoverRemarks}
                                  onChange={(e) => setCdHandoverRemarks(e.target.value)}
                                  placeholder="CD remarks · count, seal number, register page (min 10 characters)"
                                  style={{ padding: '10px 12px', border: '1px solid #e5e7eb', borderRadius: '10px', fontSize: '13px', outline: 'none', resize: 'vertical' }}
                                />
                              </div>
                            )}
                          </>
                        )}
    </>
  );
};
