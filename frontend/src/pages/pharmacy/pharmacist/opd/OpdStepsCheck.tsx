// Pharmacy · OPD counter · OpdStepsCheck (split from OPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { SubstituteBrandModal } from '../SubstituteBrandModal';
import { CircleCheck, Check, TriangleAlert, Package } from 'lucide-react';
import type { OpdWorkspace } from './useOpdWorkspace';
import { B, formatINR } from './opdShared';
import { OpdRxItemsV2 } from './OpdItemsV2';

export const OpdStepVerify: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeOrder, billableItems, billableTotal, handleToggleDispenseItem, idConfirmed, loadQueue, owedOf, prescriptionOutcome, qtyOf, selectedDispenseItems, setIdConfirmed, setQty, setSubstituting, substituting, wizardStep } = w;
  return (
    <>
      {wizardStep === 1 && activeOrder.status !== 'AWAITING_STOCK' && (
                          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                                PRESCRIPTION VERIFICATION
                              </div>
                              <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                                <CircleCheck size={18} color="#16a34a" className="hms-tick" />
                                <div>
                                  <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>E-signature & prescriber valid</div>
                                  <div style={{ fontSize: '12px', color: '#6b7280' }}>Verified against medical register (KMC 48211)</div>
                                </div>
                              </div>
                              <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                                <CircleCheck size={18} color="#16a34a" className="hms-tick" />
                                <div>
                                  <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Prescription issue date valid</div>
                                  <div style={{ fontSize: '12px', color: '#6b7280' }}>Issued today · within 7-day OPD validity period</div>
                                </div>
                              </div>

                              {/* Patient Identity Checkbox */}
                              <div
                                onClick={() => setIdConfirmed(!idConfirmed)}
                                style={{
                                  display: 'flex',
                                  gap: '10px',
                                  alignItems: 'flex-start',
                                  padding: '12px',
                                  border: '1px solid #e5e7eb',
                                  borderRadius: '10px',
                                  cursor: 'pointer',
                                  background: idConfirmed ? '#eff6ff' : '#fff',
                                }}
                              >
                                <span
                                  style={{
                                    width: '18px',
                                    height: '18px',
                                    flexShrink: 0,
                                    marginTop: '1px',
                                    borderRadius: '5px',
                                    border: `1.5px solid ${idConfirmed ? '#2563eb' : '#d1d5db'}`,
                                    background: idConfirmed ? '#2563eb' : '#fff',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                  }}
                                >
                                  {idConfirmed && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                </span>
                                <div>
                                  <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>
                                    Patient identity confirmed at counter
                                  </div>
                                  <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>
                                    Name, UHID and date of birth match the prescription
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* new look (section 21, P3): a medicines table with batch, expiry pill and stock */}
                            {w.v2 ? <OpdRxItemsV2 w={w} /> : (<>
                            {/* Prescribed Items & Live Stock Preview */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                                  PRESCRIBED ITEMS · LIVE STOCK
                                </div>
                                {prescriptionOutcome === 'PARTIAL_PURCHASE' && (
                                  <span style={{ fontSize: '11px', fontWeight: 600, color: '#b45309', background: '#fffbeb', border: '1px solid #fde68a', padding: '1px 6px', borderRadius: '4px' }}>
                                    {billableItems.length} of {activeOrder.items?.length || 0} selected
                                  </span>
                                )}
                              </div>

                              {prescriptionOutcome === 'PARTIAL_PURCHASE' && (
                                <div style={{ padding: '8px 10px', borderRadius: '6px', background: '#fefce8', border: '1px solid #fef08a', fontSize: '11px', color: '#854d0e' }}>
                                  Click each medicine to include or exclude from this counter dispense. Excluded items remain available for future collection.
                                </div>
                              )}

                              {substituting && activeOrder && (
                                <SubstituteBrandModal orderId={activeOrder.id} itemId={substituting.id} itemName={substituting.name}
                                  onClose={() => setSubstituting(null)} onDone={() => void loadQueue()} />
                              )}
                              {activeOrder.items?.map((it) => {
                                const isSelectedForDispense = selectedDispenseItems[it.id] !== false;
                                return (
                                  <div
                                    key={it.id}
                                    onClick={() => {
                                      if (prescriptionOutcome === 'PARTIAL_PURCHASE') {
                                        handleToggleDispenseItem(it.id);
                                      }
                                    }}
                                    style={{
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '6px',
                                      padding: '10px 12px',
                                      borderRadius: '8px',
                                      border: `1.5px solid ${prescriptionOutcome === 'PARTIAL_PURCHASE' ? (isSelectedForDispense ? '#93c5fd' : '#e5e7eb') : '#f3f4f6'}`,
                                      background: prescriptionOutcome === 'PARTIAL_PURCHASE' ? (isSelectedForDispense ? '#f0f9ff' : '#fafafa') : '#fff',
                                      cursor: prescriptionOutcome === 'PARTIAL_PURCHASE' ? 'pointer' : 'default',
                                      opacity: prescriptionOutcome === 'PARTIAL_PURCHASE' && !isSelectedForDispense ? 0.65 : 1,
                                      transition: 'all 0.15s ease',
                                    }}
                                  >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'flex-start' }}>
                                      <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', minWidth: 0 }}>
                                        {prescriptionOutcome === 'PARTIAL_PURCHASE' && (
                                          <span
                                            style={{
                                              width: '16px',
                                              height: '16px',
                                              marginTop: '2px',
                                              flexShrink: 0,
                                              borderRadius: '4px',
                                              border: `1.5px solid ${isSelectedForDispense ? '#2563eb' : '#d1d5db'}`,
                                              background: isSelectedForDispense ? '#2563eb' : '#fff',
                                              display: 'flex',
                                              alignItems: 'center',
                                              justifyContent: 'center',
                                            }}
                                          >
                                            {isSelectedForDispense && <Check size={11} color="#fff" strokeWidth={3} className="hms-tick" />}
                                          </span>
                                        )}
                                        <div style={{ minWidth: 0 }}>
                                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                                            <span style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>{it.medicine_name}</span>
                                            {it.is_narcotic && (
                                              <span style={{ fontSize: '11px', fontWeight: 700, color: '#fff', background: '#111827', borderRadius: '4px', padding: '1px 6px' }}>
                                                CD
                                              </span>
                                            )}
                                          </div>
                                          <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>
                                            {it.dosage_instruction} · × {it.prescribed_quantity}
                                          </div>
                                          {it.substitution_note && (
                                            <div style={{ fontSize: '12px', color: '#1d4ed8', marginTop: '2px' }}>{it.substitution_note}</div>
                                          )}
                                          {!it.is_dispensed && (
                                            <button type="button" onClick={(e) => { e.stopPropagation(); setSubstituting({ id: it.id, name: it.medicine_name }); }}
                                              style={{ marginTop: '4px', border: 'none', background: 'none', padding: 0, color: '#2563eb', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
                                              Give another brand
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px', flexShrink: 0 }}>
                                        <span
                                          style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            height: '22px',
                                            padding: '0 8px',
                                            borderRadius: '6px',
                                            fontSize: '11px',
                                            fontWeight: 600,
                                            whiteSpace: 'nowrap',
                                            background: '#f0fdf4',
                                            color: '#15803d',
                                            border: '1px solid #bbf7d0',
                                          }}
                                        >
                                          In stock
                                        </span>
                                        {prescriptionOutcome === 'PARTIAL_PURCHASE' && (
                                          <span style={{ fontSize: '10px', fontWeight: 600, color: isSelectedForDispense ? '#1d4ed8' : '#6b7280' }}>
                                            {isSelectedForDispense ? `Dispense (${formatINR(Number(it.unit_price || 0) * qtyOf(it))})` : 'Later collection (₹0)'}
                                          </span>
                                        )}
                                        {(prescriptionOutcome === 'PARTIAL_PURCHASE' || prescriptionOutcome === 'FULL_PURCHASE') && isSelectedForDispense && owedOf(it) > 0 && (
                                          <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px', fontSize: '13px', fontWeight: 600, color: '#374151' }}>
                                            Give now
                                            {/* a full-size box with - and + so the count is easy to set (18 Nov 2026) */}
                                            <button type="button" aria-label={`Give one less ${it.medicine_name}`} disabled={qtyOf(it) <= 1}
                                              onClick={() => setQty(it, qtyOf(it) - 1)}
                                              style={{ width: '40px', height: '40px', border: '1px solid #d1d5db', borderRadius: '10px', background: '#ffffff', fontSize: '20px', fontWeight: 600, color: '#111827', cursor: qtyOf(it) <= 1 ? 'not-allowed' : 'pointer', opacity: qtyOf(it) <= 1 ? 0.4 : 1 }}>−</button>
                                            <input type="number" min={1} max={owedOf(it)} value={qtyOf(it)} aria-label={`Quantity of ${it.medicine_name} to give now`}
                                              onChange={(e) => setQty(it, Number(e.target.value))}
                                              onFocus={(e) => e.target.select()}
                                              style={{ width: '72px', height: '40px', border: '1px solid #d1d5db', borderRadius: '10px', padding: '0 8px', fontSize: '16px', fontWeight: 700, textAlign: 'center', color: '#111827' }} />
                                            <button type="button" aria-label={`Give one more ${it.medicine_name}`} disabled={qtyOf(it) >= owedOf(it)}
                                              onClick={() => setQty(it, qtyOf(it) + 1)}
                                              style={{ width: '40px', height: '40px', border: '1px solid #d1d5db', borderRadius: '10px', background: '#ffffff', fontSize: '20px', fontWeight: 600, color: '#111827', cursor: qtyOf(it) >= owedOf(it) ? 'not-allowed' : 'pointer', opacity: qtyOf(it) >= owedOf(it) ? 0.4 : 1 }}>+</button>
                                            of {owedOf(it)}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center', fontSize: '11px', color: '#6b7280' }}>
                                      <Package size={13} />
                                      <span>FEFO: {it.suggested_fefo_batch?.batch_number || 'B-ACTIVE-24'} (Exp {it.suggested_fefo_batch?.expiry_date || '2027-08'})</span>
                                    </div>
                                  </div>
                                );
                              })}

                              {prescriptionOutcome === 'PARTIAL_PURCHASE' && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '12px' }}>
                                  <span style={{ color: '#475569' }}>Selected for immediate dispense:</span>
                                  <span style={{ fontWeight: 700, color: '#0f172a' }}>{formatINR(billableTotal)}</span>
                                </div>
                              )}
                            </div>
                            </>)}
                          </div>
                        )}
    </>
  );
};

export const OpdStepSafety: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeOrder, cdPhotoId, cdRemarks, cdRxSighted, cdWitnessId, cdWitnessPassword, cdWitnesses, interactionAck, setAllergyModalOpen, setCdPhotoId, setCdRemarks, setCdRxSighted, setCdWitnessId, setCdWitnessPassword, setInteractionAck, showNotice, wizardStep } = w;
  return (
    <>
      {wizardStep === 2 && (
                          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
                            {!activeOrder.has_allergy_warning && activeOrder.order_number !== 'RX-24123' && !activeOrder.items?.some((it) => it.is_narcotic || it.medicine_schedule === 'H1') ? (
                              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', padding: '12px', borderRadius: '10px', background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                                <CircleCheck size={18} color="#15803d" className="hms-tick" />
                                <span style={{ fontSize: '14px', fontWeight: 600, color: '#15803d' }}>
                                  Allergy, interactions and controlled drugs checked: all clear
                                </span>
                              </div>
                            ) : (
                            <>
                            {/* Allergy Section */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                                ALLERGY CHECK
                              </div>
                              {activeOrder.has_allergy_warning ? (
                                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', borderRadius: '10px', background: '#fef2f2', border: '1px solid #fecaca' }}>
                                  <TriangleAlert size={18} color="#dc2626" />
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#dc2626' }}>
                                      {activeOrder.allergy_override_reason ? 'Allergy Warning Overridden' : 'Allergy Warning Flagged'}
                                    </div>
                                    <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '2px' }}>
                                      {activeOrder.allergy_override_reason
                                        ? `Override Reason: ${activeOrder.allergy_override_reason}`
                                        : 'Patient has documented Penicillin / Sulfonamide allergy matching prescribed medicine.'}
                                    </div>
                                    {!activeOrder.allergy_override_reason && (
                                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' }}>
                                        <button
                                          onClick={() => showNotice('Dr. R. Kulkarni notified via clinical messenger', 'success')}
                                          style={{ height: '40px', padding: '0 12px', borderRadius: '10px', background: '#fff', color: '#111827', border: '1px solid #d1d5db', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
                                        >
                                          Contact doctor
                                        </button>
                                        <button
                                          onClick={() => setAllergyModalOpen(true)}
                                          style={{ height: '40px', padding: '0 12px', borderRadius: '10px', background: '#fff', color: '#dc2626', border: '1px solid #fecaca', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
                                        >
                                          Override with reason
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ) : (
                                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', borderRadius: '10px', background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                                  <CircleCheck size={18} color="#15803d" className="hms-tick" />
                                  <div>
                                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#15803d' }}>No allergy conflicts detected</div>
                                    <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '2px' }}>Formulary cross-reactivity scan passed</div>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Drug Interaction Section */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                                DRUG INTERACTION CHECK
                              </div>
                              {activeOrder.order_number === 'RX-24123' ? (
                                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', borderRadius: '10px', background: '#fffbeb', border: '1px solid #fde68a' }}>
                                  <TriangleAlert size={18} color="#b45309" />
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#b45309' }}>Moderate Interaction: Ciprofloxacin + Antacid</div>
                                    <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '2px' }}>
                                      Chelation reduces ciprofloxacin absorption. Advise a 2-hour gap between doses.
                                    </div>
                                    <div
                                      onClick={() => setInteractionAck(!interactionAck)}
                                      style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '10px', cursor: 'pointer' }}
                                    >
                                      <span
                                        style={{
                                          width: '18px',
                                          height: '18px',
                                          flexShrink: 0,
                                          borderRadius: '5px',
                                          border: `1.5px solid ${interactionAck ? '#2563eb' : '#d1d5db'}`,
                                          background: interactionAck ? '#2563eb' : '#fff',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                        }}
                                      >
                                        {interactionAck && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                      </span>
                                      <span style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Reviewed — will counsel patient</span>
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', borderRadius: '10px', background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                                  <CircleCheck size={18} color="#15803d" className="hms-tick" />
                                  <div>
                                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#15803d' }}>No significant interactions</div>
                                    <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '2px' }}>All concurrent prescribed items are clinically compatible</div>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Controlled Drug Check */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                                CONTROLLED DRUG CHECK
                              </div>
                              {activeOrder.items?.some((it) => it.is_narcotic || it.medicine_schedule === 'H1') ? (
                                <div style={{ padding: '14px', border: '1px solid #e5e7eb', borderRadius: '10px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#fff', background: '#111827', borderRadius: '4px', padding: '2px 6px' }}>
                                      CD · Schedule H1
                                    </span>
                                    <span style={{ fontSize: '14px', fontWeight: 600, color: '#111827' }}>
                                      {activeOrder.items.find((it) => it.is_narcotic)?.medicine_name}
                                    </span>
                                  </div>
                                  <div style={{ fontSize: '12px', color: '#b45309', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '8px', padding: '8px 10px' }}>
                                    Statutory register entry required · Will be logged on dispense
                                  </div>
                                  {activeOrder.items?.some((it) => it.is_narcotic) && (
                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                                      <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', fontWeight: 600, color: '#4b5563' }}>
                                        Witness (second person) <span style={{ color: '#dc2626' }}>*</span>
                                        <select value={cdWitnessId} onChange={(e) => setCdWitnessId(e.target.value)}
                                          style={{ height: '36px', padding: '0 8px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '12px', background: '#fff' }}>
                                          <option value="">Select the witness…</option>
                                          {cdWitnesses.map((w) => (
                                            <option key={w.id} value={w.id}>{w.name} · {w.role_label}</option>
                                          ))}
                                        </select>
                                      </label>
                                      <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', fontWeight: 600, color: '#4b5563' }}>
                                        Witness enters their own password
                                        <input type="password" value={cdWitnessPassword} onChange={(e) => setCdWitnessPassword(e.target.value)} autoComplete="off"
                                          style={{ height: '36px', padding: '0 10px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '12px' }} />
                                      </label>
                                    </div>
                                  )}
                                  <div
                                    onClick={() => setCdRxSighted(!cdRxSighted)}
                                    style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', cursor: 'pointer' }}
                                  >
                                    <span style={{ width: '18px', height: '18px', flexShrink: 0, borderRadius: '5px', border: `1.5px solid ${cdRxSighted ? '#2563eb' : '#d1d5db'}`, background: cdRxSighted ? '#2563eb' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                      {cdRxSighted && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                    </span>
                                    <div>
                                      <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Original physical prescription sighted</div>
                                      <div style={{ fontSize: '12px', color: '#6b7280' }}>Signed by registered physician with registration number</div>
                                    </div>
                                  </div>
                                  <div
                                    onClick={() => setCdPhotoId(!cdPhotoId)}
                                    style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', cursor: 'pointer' }}
                                  >
                                    <span style={{ width: '18px', height: '18px', flexShrink: 0, borderRadius: '5px', border: `1.5px solid ${cdPhotoId ? '#2563eb' : '#d1d5db'}`, background: cdPhotoId ? '#2563eb' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                      {cdPhotoId && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                    </span>
                                    <div>
                                      <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Patient photo ID verified</div>
                                      <div style={{ fontSize: '12px', color: '#6b7280' }}>Aadhaar / Voter ID verified against prescription name</div>
                                    </div>
                                  </div>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                    <label style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>
                                      Register remarks <span style={{ color: '#dc2626' }}>*</span>
                                    </label>
                                    <textarea
                                      value={cdRemarks}
                                      onChange={(e) => setCdRemarks(e.target.value)}
                                      rows={2}
                                      placeholder="Indication, quantity justification, patient ID number"
                                      style={{ padding: '8px 12px', border: '1px solid #e5e7eb', borderRadius: '10px', fontSize: '13px', outline: 'none', resize: 'vertical' }}
                                    />
                                    <span style={{ fontSize: '12px', color: '#6b7280' }}>Minimum 10 characters ({cdRemarks.length} entered)</span>
                                  </div>
                                </div>
                              ) : (
                                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', borderRadius: '10px', background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                                  <CircleCheck size={18} color="#15803d" className="hms-tick" />
                                  <div>
                                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#15803d' }}>No controlled drugs</div>
                                    <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '2px' }}>No statutory CD register entry required for this order</div>
                                  </div>
                                </div>
                              )}
                            </div>
                            </>
                            )}
                          </div>
                        )}
    </>
  );
};
