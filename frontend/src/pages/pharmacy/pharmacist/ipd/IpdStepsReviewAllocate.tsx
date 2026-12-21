// Pharmacy · IPD ward supply · IpdStepsReviewAllocate (split from IPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { CheckCircle2, Siren, Check, AlertTriangle, XCircle, Layers } from 'lucide-react';
import type { IpdWorkspace } from './useIpdWorkspace';

export const IpdStepReview: React.FC<{ w: IpdWorkspace }> = ({ w }) => {
  const { activeOrder, allergyOverrideOpen, allergyOverrideText, handleQueryPrescriber, orderReviewDup, orderReviewMar, setAllergyOverrideOpen, setAllergyOverrideText, setEmergencyModalOpen, setOrderReviewDup, setOrderReviewMar, showNotice, wizardStep } = w;
  return (
    <>
      {wizardStep === 1 && (
                          <>
                            {/* Requirement 1: Allocation Visibility in Step 1 */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                                REQUESTED ITEMS & ALLOCATION
                              </div>
                              {activeOrder.lines.map((l) => {
                                const reqQty = l.prescribed_quantity;
                                const allocQty = l.allocated_quantity ?? (l.available_stock >= reqQty ? reqQty : l.available_stock);
                                const remQty = l.remaining_quantity ?? Math.max(0, reqQty - allocQty);
                                const backorderQty = l.backordered_quantity ?? (l.available_stock < reqQty ? reqQty - l.available_stock : 0);

                                return (
                                  <div key={l.id} style={{ display: 'flex', flexDirection: 'column', padding: '10px 0', borderBottom: '1px solid #f3f4f6' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
                                      <div style={{ minWidth: 0 }}>
                                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                                          <span style={{ fontSize: '14px', fontWeight: 600, color: '#111827' }}>{l.name}</span>
                                          {l.is_cd && <span style={{ fontSize: '11px', fontWeight: 700, color: '#fff', background: '#111827', borderRadius: '4px', padding: '1px 6px' }}>CD</span>}
                                          {l.mar_status && (
                                            <span style={{ fontSize: '10px', fontWeight: 700, color: '#0369a1', background: '#f0f9ff', borderRadius: '4px', padding: '1px 6px' }}>
                                              {l.mar_status}
                                            </span>
                                          )}
                                        </div>
                                        <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>
                                          {l.dose} · MAR order
                                        </div>
                                      </div>
                                      <span style={{ display: 'inline-flex', alignItems: 'center', height: '24px', padding: '0 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap', background: l.available_stock === 0 ? '#fef2f2' : l.available_stock < reqQty ? '#fffbeb' : '#f0fdf4', color: l.available_stock === 0 ? '#dc2626' : l.available_stock < reqQty ? '#b45309' : '#15803d', border: `1px solid ${l.available_stock === 0 ? '#fecaca' : l.available_stock < reqQty ? '#fde68a' : '#bbf7d0'}` }}>
                                        {l.available_stock === 0 ? 'Out of stock' : l.available_stock < reqQty ? `Partial · ${l.available_stock} of ${reqQty}` : `Available · ${l.available_stock}`}
                                      </span>
                                    </div>

                                    {/* Requirement 1: 4-Badge Allocation Strip */}
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginTop: '8px', padding: '6px 8px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '11px' }}>
                                      <div style={{ textAlign: 'center' }}>
                                        <div style={{ color: '#64748b', fontSize: '10px', textTransform: 'uppercase', fontWeight: 600 }}>Requested</div>
                                        <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '13px' }}>{reqQty}</div>
                                      </div>
                                      <div style={{ textAlign: 'center' }}>
                                        <div style={{ color: '#059669', fontSize: '10px', textTransform: 'uppercase', fontWeight: 600 }}>Allocated</div>
                                        <div style={{ fontWeight: 700, color: '#059669', fontSize: '13px' }}>{allocQty}</div>
                                      </div>
                                      <div style={{ textAlign: 'center' }}>
                                        <div style={{ color: remQty > 0 ? '#b45309' : '#64748b', fontSize: '10px', textTransform: 'uppercase', fontWeight: 600 }}>Remaining</div>
                                        <div style={{ fontWeight: 700, color: remQty > 0 ? '#b45309' : '#64748b', fontSize: '13px' }}>{remQty}</div>
                                      </div>
                                      <div style={{ textAlign: 'center' }}>
                                        <div style={{ color: backorderQty > 0 ? '#dc2626' : '#64748b', fontSize: '10px', textTransform: 'uppercase', fontWeight: 600 }}>Backordered</div>
                                        <div style={{ fontWeight: 700, color: backorderQty > 0 ? '#dc2626' : '#64748b', fontSize: '13px' }}>{backorderQty}</div>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            {/* Allergy Check */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>ALLERGY CHECK</div>
                              {!activeOrder.allergy_conflict ? (
                                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', borderRadius: '10px', background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                                  <CheckCircle2 size={18} color="#15803d" />
                                  <div>
                                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#15803d' }}>No allergy conflict</div>
                                    <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '2px' }}>
                                      {activeOrder.allergies.length ? `Checked against: ${activeOrder.allergies.join(', ')}` : 'No allergies on admission record'}
                                    </div>
                                  </div>
                                </div>
                              ) : activeOrder.allergy_override ? (
                                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', borderRadius: '10px', background: '#fffbeb', border: '1px solid #fde68a' }}>
                                  <AlertTriangle size={18} color="#b45309" />
                                  <div>
                                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#b45309' }}>Override logged</div>
                                    <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '2px' }}>{activeOrder.allergy_override}</div>
                                  </div>
                                </div>
                              ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                  <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', borderRadius: '10px', background: '#fef2f2', border: '1px solid #fecaca' }}>
                                    <XCircle size={18} color="#dc2626" />
                                    <div>
                                      <div style={{ fontSize: '14px', fontWeight: 600, color: '#dc2626' }}>
                                        {activeOrder.allergy_conflict.allergen} allergy — {activeOrder.allergy_conflict.item_name}
                                      </div>
                                      <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '2px' }}>{activeOrder.allergy_conflict.note}</div>
                                    </div>
                                  </div>
                                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                    <button
                                      onClick={handleQueryPrescriber}
                                      style={{ height: '40px', padding: '0 12px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, cursor: 'pointer', background: '#fff', color: '#374151', border: '1px solid #d1d5db' }}
                                    >
                                      Query prescriber
                                    </button>
                                    <button
                                      onClick={() => setAllergyOverrideOpen(!allergyOverrideOpen)}
                                      style={{ height: '40px', padding: '0 12px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, cursor: 'pointer', background: allergyOverrideOpen ? '#eff6ff' : '#fff', color: allergyOverrideOpen ? '#1d4ed8' : '#374151', border: '1px solid #d1d5db' }}
                                    >
                                      Override with reason
                                    </button>
                                  </div>
                                  {allergyOverrideOpen && (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                      <textarea
                                        rows={2}
                                        value={allergyOverrideText}
                                        onChange={(e) => setAllergyOverrideText(e.target.value)}
                                        placeholder="Override reason · min 10 characters, then confirm"
                                        style={{ padding: '10px 12px', border: '1px solid #e5e7eb', borderRadius: '10px', fontSize: '13px', outline: 'none', resize: 'vertical' }}
                                      />
                                      <button
                                        onClick={() => {
                                          if (allergyOverrideText.trim().length >= 10) {
                                            activeOrder.allergy_override = allergyOverrideText.trim();
                                            setAllergyOverrideOpen(false);
                                            showNotice('Allergy override recorded');
                                          }
                                        }}
                                        disabled={allergyOverrideText.trim().length < 10}
                                        style={{ height: '32px', borderRadius: '8px', background: '#dc2626', color: '#fff', fontSize: '12px', fontWeight: 600, border: 'none', cursor: allergyOverrideText.trim().length >= 10 ? 'pointer' : 'not-allowed', opacity: allergyOverrideText.trim().length >= 10 ? 1 : 0.5 }}
                                      >
                                        Confirm override
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>

                            {/* Clinical Appropriateness Checks */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>CLINICAL MAR REVIEW</div>
                              <div
                                onClick={() => setOrderReviewMar(!orderReviewMar)}
                                style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', border: '1px solid #e5e7eb', borderRadius: '10px', cursor: 'pointer', background: orderReviewMar ? '#eff6ff' : '#fff' }}
                              >
                                <span style={{ width: '18px', height: '18px', flexShrink: 0, marginTop: '1px', borderRadius: '5px', border: `1.5px solid ${orderReviewMar ? '#2563eb' : '#d1d5db'}`, background: orderReviewMar ? '#2563eb' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                  {orderReviewMar && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                </span>
                                <div>
                                  <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Dose, route and frequency appropriate</div>
                                  <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>Clinical check against weight, renal function and indication</div>
                                </div>
                              </div>

                              <div
                                onClick={() => setOrderReviewDup(!orderReviewDup)}
                                style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', border: '1px solid #e5e7eb', borderRadius: '10px', cursor: 'pointer', background: orderReviewDup ? '#eff6ff' : '#fff' }}
                              >
                                <span style={{ width: '18px', height: '18px', flexShrink: 0, marginTop: '1px', borderRadius: '5px', border: `1.5px solid ${orderReviewDup ? '#2563eb' : '#d1d5db'}`, background: orderReviewDup ? '#2563eb' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                  {orderReviewDup && <Check size={12} color="#fff" strokeWidth={3} className="hms-tick" />}
                                </span>
                                <div>
                                  <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>No duplicate issue in last 24 h</div>
                                  <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>Ward stock and previous issues verified</div>
                                </div>
                              </div>
                            </div>

                            {/* STAT Emergency Shortcut */}
                            {activeOrder.priority === 'STAT' && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#dc2626' }}>EMERGENCY RELEASE SHORTCUT</div>
                                <button
                                  onClick={() => setEmergencyModalOpen(true)}
                                  style={{ height: '40px', padding: '0 12px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, cursor: 'pointer', background: '#fff', color: '#dc2626', border: '1px solid #fecaca', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                                >
                                  <Siren size={14} color="#dc2626" />
                                  Emergency issue · immediate release
                                </button>
                              </div>
                            )}
                          </>
                        )}
    </>
  );
};

export const IpdStepAllocate: React.FC<{ w: IpdWorkspace }> = ({ w }) => {
  const { activeOrder, handleOpenSubstitutionModal, itemDecisions, setItemDecisions, wizardStep } = w;
  return (
    <>
      {wizardStep === 2 && (
                          <>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                                FEFO STOCK ALLOCATION & BREAKDOWN
                              </div>
                              <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px', borderRadius: '10px', background: '#eff6ff', border: '1px solid #bfdbfe' }}>
                                <Layers size={18} color="#1d4ed8" />
                                <div>
                                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#1d4ed8' }}>Stock Allocation Status</div>
                                  <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '2px' }}>
                                    {activeOrder.lines.filter((l) => l.available_stock >= l.prescribed_quantity).length} of {activeOrder.lines.length} items fully allocated · partial and substitution supported
                                  </div>
                                </div>
                              </div>

                              {activeOrder.lines.map((l) => {
                                const reqQty = l.prescribed_quantity;
                                const allocQty = l.allocated_quantity ?? (l.available_stock >= reqQty ? reqQty : l.available_stock);
                                const remQty = l.remaining_quantity ?? Math.max(0, reqQty - allocQty);
                                const backorderQty = l.backordered_quantity ?? (l.available_stock < reqQty ? reqQty - l.available_stock : 0);

                                return (
                                  <div key={l.id} style={{ display: 'flex', flexDirection: 'column', padding: '10px 0', borderBottom: '1px solid #f3f4f6' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
                                      <div style={{ minWidth: 0 }}>
                                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                                          <span style={{ fontSize: '14px', fontWeight: 600, color: '#111827' }}>{l.name}</span>
                                        </div>
                                        <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>
                                          {l.allocations && l.allocations.length > 0
                                            ? l.allocations.map((a) => `${a.batch_number} · Exp ${a.expiry_date} × ${a.allocated_quantity}`).join(', ')
                                            : 'No batch assigned'}
                                        </div>
                                      </div>
                                      <span style={{ display: 'inline-flex', alignItems: 'center', height: '24px', padding: '0 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap', background: l.available_stock === 0 ? '#fef2f2' : l.available_stock < reqQty ? '#fffbeb' : '#f0fdf4', color: l.available_stock === 0 ? '#dc2626' : l.available_stock < reqQty ? '#b45309' : '#15803d', border: `1px solid ${l.available_stock === 0 ? '#fecaca' : l.available_stock < reqQty ? '#fde68a' : '#bbf7d0'}` }}>
                                        {l.available_stock === 0 ? 'Out of stock' : l.available_stock < reqQty ? `Partial · ${l.available_stock}` : `Available · ${l.available_stock}`}
                                      </span>
                                    </div>

                                    {/* Requirement 1: 4-Segment Allocation Visibility Strip */}
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginTop: '8px', padding: '6px 8px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '11px' }}>
                                      <div style={{ textAlign: 'center' }}>
                                        <div style={{ color: '#64748b', fontSize: '10px', textTransform: 'uppercase', fontWeight: 600 }}>Requested</div>
                                        <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '13px' }}>{reqQty}</div>
                                      </div>
                                      <div style={{ textAlign: 'center' }}>
                                        <div style={{ color: '#059669', fontSize: '10px', textTransform: 'uppercase', fontWeight: 600 }}>Allocated</div>
                                        <div style={{ fontWeight: 700, color: '#059669', fontSize: '13px' }}>{allocQty}</div>
                                      </div>
                                      <div style={{ textAlign: 'center' }}>
                                        <div style={{ color: remQty > 0 ? '#b45309' : '#64748b', fontSize: '10px', textTransform: 'uppercase', fontWeight: 600 }}>Remaining</div>
                                        <div style={{ fontWeight: 700, color: remQty > 0 ? '#b45309' : '#64748b', fontSize: '13px' }}>{remQty}</div>
                                      </div>
                                      <div style={{ textAlign: 'center' }}>
                                        <div style={{ color: backorderQty > 0 ? '#dc2626' : '#64748b', fontSize: '10px', textTransform: 'uppercase', fontWeight: 600 }}>Backordered</div>
                                        <div style={{ fontWeight: 700, color: backorderQty > 0 ? '#dc2626' : '#64748b', fontSize: '13px' }}>{backorderQty}</div>
                                      </div>
                                    </div>

                                    {/* Substitution Audit Display if exists (Requirement 3) */}
                                    {l.substitution_audit && (
                                      <div style={{ marginTop: '8px', padding: '8px 10px', background: '#f0fdf4', borderRadius: '8px', border: '1px solid #bbf7d0', fontSize: '12px', color: '#15803d' }}>
                                        <div style={{ fontWeight: 600 }}>Substitution Audit Logged</div>
                                        <div>Prescriber: {l.substitution_audit.prescriber_name} · Approved at {l.substitution_audit.approved_at || l.substitution_audit.requested_at}</div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>

                            {/* Requirement 3: Shortage & Alternative Medicine Workflow */}
                            {activeOrder.lines
                              .filter((l) => l.available_stock < l.prescribed_quantity)
                              .map((l) => {
                                const d = itemDecisions[l.id];
                                return (
                                  <div key={l.id} style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', background: '#fffbeb', borderRadius: '10px', border: '1px solid #fde68a' }}>
                                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#b45309' }}>
                                      STOCK SHORTAGE · {l.name.toUpperCase()}
                                    </div>
                                    <div style={{ fontSize: '13px', color: '#374151' }}>
                                      Available: {l.available_stock} of {l.prescribed_quantity} requested
                                    </div>
                                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                                      {l.available_stock > 0 && (
                                        <button
                                          onClick={() => setItemDecisions({ ...itemDecisions, [l.id]: 'partial' })}
                                          style={{ height: '32px', padding: '0 10px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', background: d === 'partial' ? '#eff6ff' : '#fff', color: d === 'partial' ? '#1d4ed8' : '#374151', border: `1px solid ${d === 'partial' ? '#2563eb' : '#d1d5db'}` }}
                                        >
                                          Allocate {l.available_stock}, backorder {l.prescribed_quantity - l.available_stock}
                                        </button>
                                      )}
                                      <button
                                        onClick={() => setItemDecisions({ ...itemDecisions, [l.id]: 'hold' })}
                                        style={{ height: '32px', padding: '0 10px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', background: d === 'hold' ? '#eff6ff' : '#fff', color: d === 'hold' ? '#1d4ed8' : '#374151', border: `1px solid ${d === 'hold' ? '#2563eb' : '#d1d5db'}` }}
                                      >
                                        Hold line
                                      </button>
                                    </div>

                                    {/* Alternatives List & Prescriber Approval Trigger (Requirement 3) */}
                                    {l.alternatives && l.alternatives.length > 0 && (
                                      <div style={{ marginTop: '8px', borderTop: '1px solid #fde68a', paddingTop: '8px' }}>
                                        <div style={{ fontSize: '12px', fontWeight: 600, color: '#6b7280' }}>
                                          AVAILABLE FORMULARY SUBSTITUTES:
                                        </div>
                                        {l.alternatives.map((alt) => (
                                          <div key={alt.code} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', padding: '8px', background: '#fff', borderRadius: '8px', border: '1px solid #fde68a' }}>
                                            <div>
                                              <span style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>{alt.name}</span>
                                              <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '1px' }}>
                                                {alt.reason} · <strong>{alt.stock} in stock</strong>
                                              </div>
                                            </div>
                                            <button
                                              onClick={() => handleOpenSubstitutionModal(l, alt)}
                                              style={{ height: '32px', padding: '0 10px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', cursor: 'pointer', whiteSpace: 'nowrap' }}
                                            >
                                              Request prescriber approval
                                            </button>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                          </>
                        )}
    </>
  );
};
