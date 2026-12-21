// Pharmacy · OPD counter · OpdQueuePanel (split from OPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Search, Check, PackageX, CheckCircle2, Circle } from 'lucide-react';
import { HmsBadge, HmsButton, PANEL } from '../../../../components/hms';
import { T } from '../../../../styles/tokens';
import type { OpdWorkspace } from './useOpdWorkspace';
import { MONO_FONT } from './opdShared';
import { OpdStepVerify } from './OpdStepsCheck';
import { OpdStepSafety } from './OpdStepsCheck';
import { OpdStepPaySource } from './OpdStepsPay';
import { OpdStepPayment } from './OpdStepsPay';
import { OpdStepPick } from './OpdStepsGive';
import { OpdStepCounsel } from './OpdStepsGive';
import { OpdStepDispense } from './OpdStepsGive';
import { OpdDoneV2 } from './OpdDoneV2';

const STEP_NOW = ['Check the prescription', 'Check the prescription', 'Take payment', 'Take payment', 'Pick the medicines', 'Advise the patient', 'Give the medicines'];
const STAGES = [
  { n: 1, label: 'Check', from: 1, to: 2 },
  { n: 2, label: 'Pay', from: 3, to: 4 },
  { n: 3, label: 'Give', from: 5, to: 7 },
];
const SETTLEMENT_LABEL = (mode: string) => (mode === 'INSURANCE' ? 'Insurance TPA' : mode === 'PAY_AT_RECEPTION' ? 'Pay at reception' : mode === 'IPD_RUNNING_BILL' ? 'IPD Running Bill' : 'Pay at counter');

export const OpdQueuePanel: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeOrder, handleCallNext, handleConfirmPurchasedOutside, handleDispenseAndComplete, handleOutcomeChange, handlePutOnHold, handleResumeOrder, handleStep1Verify, handleStep2Continue, handleStep3Continue, handleStep4Continue, handleStep5Continue, handleStep6Continue, isCounselingComplete, outsideNotes, outsideReason, prescriptionOutcome, setOutsideNotes, setOutsideReason, setShowOutcomes, setTab, setWizardStep, showOutcomes, wizardStep } = w;
  // new look: right after "Give medicines & finish" the panel shows what was given and Call next (the order may have left the list)
  const done = w.v2 && w.justGiven && w.selectedOrderId === w.justGiven.order.id ? w.justGiven : null;
  return (
    <>
      <div
                data-hms-detail
                style={{
                  width: '100%',
                  minWidth: 0,
                  maxWidth: '100%',
                  boxSizing: 'border-box',
                  position: 'sticky',
                  top: w.v2 ? '16px' : '70px',
                }}
              >
                {/* new look (section 21, P2): the panel's own header says what this is, so no label row above it */}
                {!w.v2 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                    PRESCRIPTION
                  </span>
                  <span style={{ fontSize: '12px', fontWeight: 600, color: '#1d4ed8', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '4px', padding: '1px 6px' }}>
                    Stock reduces when medicines are given
                  </span>
                </div>
                )}

                <div
                  style={w.v2 ? { ...PANEL, overflow: 'hidden', maxHeight: 'calc(100vh - 150px)', display: 'flex', flexDirection: 'column' } : {
                    background: '#ffffff',
                    border: '1px solid #e5e7eb',
                    borderRadius: '12px',
                    overflow: 'hidden',
                    maxHeight: 'calc(100vh - 120px)',
                    display: 'flex',
                    flexDirection: 'column',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
                  }}
                >
                  {done ? (
                    <OpdDoneV2 w={w} done={done} />
                  ) : !activeOrder ? (
                    <div style={{ padding: '60px 24px', textAlign: 'center' }}>
                      <div style={{ fontSize: '15px', fontWeight: 600, color: '#111827' }}>No prescription selected</div>
                      <div style={{ fontSize: '13px', color: '#6b7280', marginTop: '6px' }}>
                        {w.v2 ? 'Select a prescription from the list, or press Dispense to open the next one.' : 'Select a prescription from the queue on the left or click "Call Next" to process the next waiting patient.'}
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Active Prescription Header & Stepper */}
                      <div style={{ overflowY: 'auto', flex: 1, minHeight: 0 }}>
                        <div style={{ padding: '20px 24px 16px', borderBottom: '1px solid #f3f4f6', display: 'flex', flexDirection: 'column', gap: '14px', background: '#ffffff' }}>
                          {w.v2 ? (
                            <>
                              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <h2 style={{ fontSize: '18px', fontWeight: 700, color: T.text, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={activeOrder.patient_name}>{activeOrder.patient_name}</h2>
                                  <div style={{ fontSize: '13px', color: T['text-secondary'], marginTop: '2px' }}>
                                    {activeOrder.order_number} · <span style={{ fontFamily: MONO_FONT }}>{activeOrder.patient_uhid}</span> · {activeOrder.doctor_name}{activeOrder.diagnosis ? ` · ${activeOrder.diagnosis}` : ''}
                                  </div>
                                </div>
                                <HmsButton size="sm" variant="secondary" icon={Search} onClick={() => setTab('stock')}>Find a substitute</HmsButton>
                              </div>
                              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                <HmsBadge tone={activeOrder.priority === 'STAT' ? 'red' : activeOrder.priority === 'URGENT' ? 'amber' : 'gray'}>{activeOrder.priority === 'STAT' ? 'STAT' : activeOrder.priority === 'URGENT' ? 'Urgent' : 'Routine'}</HmsBadge>
                                <HmsBadge tone="blue">{SETTLEMENT_LABEL(activeOrder.settlement_mode)}</HmsBadge>
                                {activeOrder.has_allergy_warning ? <HmsBadge tone="red">Allergy alert</HmsBadge> : <HmsBadge tone="green">No allergies</HmsBadge>}
                                {activeOrder.items?.some((it) => it.is_narcotic || it.medicine_schedule === 'H1') && <HmsBadge tone="dark">Schedule H1 / CD</HmsBadge>}
                                {activeOrder.expired && <HmsBadge tone="gray">Expired: not collected within 7 days</HmsBadge>}
                                {(activeOrder.same_medicine_elsewhere || []).map((d) => (
                                  <HmsBadge key={d.order_number} tone="amber">Same medicine on {d.order_number}: {d.medicines.join(', ')}. Dispense once.</HmsBadge>
                                ))}
                              </div>
                              {activeOrder.status !== 'PURCHASED_OUTSIDE' && activeOrder.status !== 'CANCELLED' && (
                              <ol aria-label="Prescription steps" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                {STAGES.map((st) => {
                                  const done = wizardStep > st.to || activeOrder.status === 'DISPENSED';
                                  const now = !done && wizardStep >= st.from;
                                  return (
                                    <li key={st.n} aria-current={now ? 'step' : undefined}
                                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '4px 10px', borderRadius: T['r-pill'], fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap',
                                        background: done ? 'var(--st-done-bg)' : now ? 'var(--st-new-bg)' : T['surface-subtle'],
                                        color: done ? 'var(--st-done-text)' : now ? 'var(--st-new-text)' : T['text-muted'],
                                        border: `1px solid ${now ? 'var(--st-new-border)' : 'transparent'}` }}>
                                      {done ? <CheckCircle2 size={13} aria-hidden="true" /> : <Circle size={13} aria-hidden="true" />}
                                      {st.label}
                                      <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{done ? ' (done)' : now ? ' (now)' : ''}</span>
                                    </li>
                                  );
                                })}
                              </ol>
                              )}
                              {activeOrder.status !== 'DISPENSED' && activeOrder.status !== 'PURCHASED_OUTSIDE' && (
                                <div style={{ fontSize: '13px', color: T['text-secondary'] }}>
                                  Now: <strong style={{ color: T.text }}>{STEP_NOW[wizardStep - 1]}</strong> · stock reduces when the medicines are given
                                </div>
                              )}
                            </>
                          ) : (
                          <>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' }}>
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <h3 style={{ fontSize: '22px', fontWeight: 700, color: '#111827', margin: 0 }}>
                                  {activeOrder.order_number}
                                </h3>
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    height: '24px',
                                    padding: '0 8px',
                                    borderRadius: '6px',
                                    fontSize: '12px',
                                    fontWeight: 600,
                                    background: activeOrder.priority === 'STAT' ? '#fef2f2' : activeOrder.priority === 'URGENT' ? '#fffbeb' : '#f9fafb',
                                    color: activeOrder.priority === 'STAT' ? '#dc2626' : activeOrder.priority === 'URGENT' ? '#b45309' : '#374151',
                                    border: `1px solid ${activeOrder.priority === 'STAT' ? '#fecaca' : activeOrder.priority === 'URGENT' ? '#fde68a' : '#e5e7eb'}`,
                                  }}
                                >
                                  {activeOrder.priority}
                                </span>
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    height: '24px',
                                    padding: '0 8px',
                                    borderRadius: '6px',
                                    fontSize: '12px',
                                    fontWeight: 600,
                                    background: '#eff6ff',
                                    color: '#1d4ed8',
                                    border: '1px solid #bfdbfe',
                                  }}
                                >
                                  {activeOrder.settlement_mode === 'INSURANCE'
                                    ? 'Insurance TPA'
                                    : activeOrder.settlement_mode === 'PAY_AT_RECEPTION'
                                    ? 'Pay at reception'
                                    : activeOrder.settlement_mode === 'IPD_RUNNING_BILL'
                                    ? 'IPD Running Bill'
                                    : 'Pay at counter'}
                                </span>
                              </div>
                              <div style={{ fontSize: '13px', color: '#6b7280', marginTop: '4px' }}>
                                <strong style={{ color: '#111827' }}>
                                  {[
                                    'Check the prescription',
                                    'Check the prescription',
                                    'Take payment',
                                    'Take payment',
                                    'Pick the medicines',
                                    'Advise the patient',
                                    'Give the medicines',
                                  ][wizardStep - 1]}
                                </strong>
                              </div>
                            </div>

                            {/* Quick Action Button */}
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                              <button
                                onClick={() => setTab('stock')}
                                style={{
                                  height: '40px',
                                  padding: '0 12px',
                                  borderRadius: '10px',
                                  background: '#ffffff',
                                  color: '#374151',
                                  border: '1px solid #d1d5db',
                                  fontSize: '14px',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                }}
                              >
                                <Search size={14} color="#2563eb" />
                                <span>Find a substitute</span>
                              </button>
                            </div>
                          </div>

                          {/* Three stages: Check (steps 1-2) -> Pay (3-4) -> Give (5-7) */}
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                            {[
                              { n: 1, label: 'Check', from: 1, to: 2 },
                              { n: 2, label: 'Pay', from: 3, to: 4 },
                              { n: 3, label: 'Give', from: 5, to: 7 },
                            ].map((s) => {
                              const done = wizardStep > s.to || activeOrder.status === 'DISPENSED';
                              const now = !done && wizardStep >= s.from;
                              return (
                                <div key={s.n} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                  <div style={{ height: '4px', borderRadius: '2px', background: done || now ? '#2563eb' : '#e5e7eb', transition: 'background-color 0.2s ease' }} />
                                  <span style={{ fontSize: '12px', fontWeight: now ? 700 : 600, color: done ? '#15803d' : now ? '#1d4ed8' : '#9ca3af' }}>
                                    {done ? '✓ ' : `${s.n}. `}{s.label}
                                  </span>
                                </div>
                              );
                            })}
                          </div>

                          {/* Patient Summary & Clinical Metadata Overview (4 Columns matching Inventory Manager's metric row) */}
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                              gap: '12px',
                              padding: '12px 16px',
                              background: '#f8fafc',
                              border: '1px solid #e2e8f0',
                              borderRadius: '10px',
                            }}
                          >
                            <div>
                              <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Patient</div>
                              <div style={{ fontSize: '14px', fontWeight: 700, color: '#111827', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {activeOrder.patient_name}
                              </div>
                              <div style={{ fontSize: '11px', color: '#64748b', fontFamily: MONO_FONT }}>{activeOrder.patient_uhid}</div>
                            </div>
                            <div>
                              <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Prescribing Doctor</div>
                              <div style={{ fontSize: '13px', fontWeight: 600, color: '#111827', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {activeOrder.doctor_name}
                              </div>
                              <div style={{ fontSize: '11px', color: '#64748b' }}>Outpatient Department</div>
                            </div>
                            <div>
                              <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Diagnosis / Encounter</div>
                              <div style={{ fontSize: '13px', fontWeight: 600, color: '#111827', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {activeOrder.diagnosis || 'Acute Outpatient Care'}
                              </div>
                              <div style={{ fontSize: '11px', color: '#64748b' }}>Order #{activeOrder.order_number}</div>
                            </div>
                            <div>
                              <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Clinical Flags</div>
                              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '4px' }}>
                                {(activeOrder.same_medicine_elsewhere || []).map((d) => (
                                  <span key={d.order_number} style={{ fontSize: '11px', fontWeight: 700, borderRadius: '4px', padding: '1px 6px', background: '#fffbeb', color: '#b45309', border: '1px solid #fde68a' }}>
                                    Same medicine on {d.order_number}: {d.medicines.join(', ')}. Dispense once.
                                  </span>
                                ))}
                                {activeOrder.expired && (
                                  <span style={{ fontSize: '11px', fontWeight: 700, borderRadius: '4px', padding: '1px 6px', background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1' }}>
                                    Expired: not collected within 7 days
                                  </span>
                                )}
                                {activeOrder.has_allergy_warning ? (
                                  <span style={{ fontSize: '11px', fontWeight: 700, borderRadius: '4px', padding: '1px 6px', background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca' }}>
                                    Allergy Alert
                                  </span>
                                ) : (
                                  <span style={{ fontSize: '11px', fontWeight: 600, borderRadius: '4px', padding: '1px 6px', background: '#f0fdf4', color: '#15803d', border: '1px solid #bbf7d0' }}>
                                    No Allergies
                                  </span>
                                )}
                                {activeOrder.items?.some((it) => it.is_narcotic || it.medicine_schedule === 'H1') && (
                                  <span style={{ fontSize: '11px', fontWeight: 700, borderRadius: '4px', padding: '1px 6px', background: '#111827', color: '#ffffff' }}>
                                    Schedule H1 / CD
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          </>
                          )}

                          {/* PRESCRIPTION OUTCOME (Requirement 1, 2, 3) */}
                          {activeOrder.status !== 'DISPENSED' && activeOrder.status !== 'PURCHASED_OUTSIDE' && (
                            <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              {!showOutcomes && prescriptionOutcome === 'FULL_PURCHASE' ? (
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                                  <span style={{ fontSize: '13px', color: '#374151' }}>
                                    Patient buys: <strong style={{ color: '#111827' }}>all prescribed medicines</strong>
                                  </span>
                                  <button type="button" onClick={() => setShowOutcomes(true)} style={{ border: 'none', background: 'none', color: '#2563eb', fontSize: '13px', fontWeight: 600, cursor: 'pointer', padding: 0 }}>
                                    Change
                                  </button>
                                </div>
                              ) : (
                              <>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.05em', color: '#4b5563', textTransform: 'uppercase' }}>
                                  WHAT THE PATIENT BUYS
                                </span>
                              </div>
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' }}>
                                {[
                                  { key: 'FULL_PURCHASE', label: 'All medicines', desc: 'Everything prescribed' },
                                  { key: 'PARTIAL_PURCHASE', label: 'Some medicines', desc: 'Pick which ones' },
                                  { key: 'PURCHASED_OUTSIDE', label: 'Buying outside', desc: 'From another store' },
                                  { key: 'DECIDE_LATER', label: 'Decide later', desc: 'Patient will confirm' },
                                ].map((opt) => {
                                  const isSelected = prescriptionOutcome === opt.key;
                                  return (
                                    <div
                                      key={opt.key}
                                      onClick={() => handleOutcomeChange(opt.key as any)}
                                      style={{
                                        display: 'flex',
                                        alignItems: 'flex-start',
                                        gap: '8px',
                                        padding: '8px 10px',
                                        borderRadius: '8px',
                                        cursor: 'pointer',
                                        border: `1.5px solid ${isSelected ? '#2563eb' : '#e5e7eb'}`,
                                        background: isSelected ? '#eff6ff' : '#fff',
                                        transition: 'all 0.15s ease',
                                      }}
                                    >
                                      <span
                                        style={{
                                          width: '14px',
                                          height: '14px',
                                          marginTop: '2px',
                                          borderRadius: '50%',
                                          flexShrink: 0,
                                          border: `2px solid ${isSelected ? '#2563eb' : '#d1d5db'}`,
                                          background: '#fff',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                        }}
                                      >
                                        {isSelected && (
                                          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#2563eb' }} />
                                        )}
                                      </span>
                                      <div style={{ minWidth: 0 }}>
                                        <div style={{ fontSize: '12px', fontWeight: 600, color: isSelected ? '#1d4ed8' : '#111827' }}>
                                          {opt.label}
                                        </div>
                                        <div style={{ fontSize: '10px', color: '#6b7280', marginTop: '1px' }}>
                                          {opt.desc}
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                              </>
                              )}

                              {/* If PURCHASED OUTSIDE selected, show reason selector & confirm button */}
                              {prescriptionOutcome === 'PURCHASED_OUTSIDE' && (
                                <div style={{ marginTop: '10px', padding: '12px', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                  <div style={{ fontSize: '12px', fontWeight: 600, color: '#991b1b' }}>
                                    Reason for Outside Purchase:
                                  </div>
                                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '6px' }}>
                                    {[
                                      { key: 'PATIENT_CHOICE', label: 'Patient Choice' },
                                      { key: 'PRICE_CONCERN', label: 'Price Concern' },
                                      { key: 'OUT_OF_STOCK', label: 'Out Of Stock' },
                                      { key: 'INSURANCE_RESTRICTION', label: 'Insurance Restriction' },
                                    ].map((r) => (
                                      <label
                                        key={r.key}
                                        onClick={() => setOutsideReason(r.key as any)}
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: '6px',
                                          fontSize: '11px',
                                          cursor: 'pointer',
                                          padding: '6px 8px',
                                          borderRadius: '6px',
                                          background: outsideReason === r.key ? '#fff' : 'transparent',
                                          border: `1px solid ${outsideReason === r.key ? '#ef4444' : '#fee2e2'}`,
                                          color: outsideReason === r.key ? '#991b1b' : '#4b5563',
                                          fontWeight: outsideReason === r.key ? 600 : 400,
                                        }}
                                      >
                                        <input
                                          type="radio"
                                          name="outside_reason"
                                          checked={outsideReason === r.key}
                                          onChange={() => setOutsideReason(r.key as any)}
                                          style={{ width: '12px', height: '12px' }}
                                        />
                                        <span>{r.label}</span>
                                      </label>
                                    ))}
                                  </div>
                                  <input
                                    value={outsideNotes}
                                    onChange={(e) => setOutsideNotes(e.target.value)}
                                    placeholder="Pharmacist audit remarks (optional)"
                                    style={{ height: '34px', padding: '0 10px', borderRadius: '6px', border: '1px solid #fca5a5', fontSize: '12px', background: '#fff' }}
                                  />
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <span style={{ fontSize: '11px', color: '#6b7280' }}>
                                      Prescription will close without stock or billing impact.
                                    </span>
                                    <button
                                      onClick={handleConfirmPurchasedOutside}
                                      style={{
                                        height: '32px',
                                        padding: '0 14px',
                                        borderRadius: '8px',
                                        background: '#dc2626',
                                        color: '#fff',
                                        border: 'none',
                                        fontSize: '13px',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                      }}
                                    >
                                      Mark as Purchased Outside
                                    </button>
                                  </div>
                                </div>
                              )}

                              {/* If DECIDE LATER selected */}
                              {prescriptionOutcome === 'DECIDE_LATER' && (
                                <div style={{ marginTop: '8px', padding: '10px 12px', borderRadius: '6px', background: '#fffbeb', border: '1px solid #fde68a', fontSize: '12px', color: '#92400e' }}>
                                  Patient needs time to decide. No stock reserved and no invoice created. Prescription stays in queue for counter revisit.
                                </div>
                              )}
                            </div>
                          )}

                          {/* If prescription was already marked PURCHASED_OUTSIDE */}
                          {activeOrder.status === 'PURCHASED_OUTSIDE' && (
                            <div style={{ marginTop: '10px', padding: '10px 12px', borderRadius: '8px', background: '#f3f4f6', border: '1px solid #e5e7eb', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 700, color: '#374151' }}>
                                Closed · Purchased Outside
                              </div>
                              <div style={{ fontSize: '11px', color: '#6b7280' }}>
                                Reason: {activeOrder.purchased_outside_reason?.replace(/_/g, ' ') || 'Patient Choice'}
                              </div>
                              {activeOrder.purchased_outside_notes && (
                                <div style={{ fontSize: '11px', color: '#6b7280' }}>
                                  Notes: {activeOrder.purchased_outside_notes}
                                </div>
                              )}
                            </div>
                          )}

                          {/* If prescription is PARTIALLY_DISPENSED */}
                          {activeOrder.status === 'PARTIALLY_DISPENSED' && (
                            <div style={{ marginTop: '10px', padding: '10px 12px', borderRadius: '8px', background: '#fffbeb', border: '1px solid #fde68a', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 700, color: '#b45309' }}>
                                Status: Partially Dispensed
                              </div>
                              <div style={{ fontSize: '11px', color: '#78350f' }}>
                                Remaining uncollected medicines remain available for future collection.
                              </div>
                            </div>
                          )}
                        </div>

                        {/* If On Hold */}
                        {activeOrder.status === 'AWAITING_STOCK' && (
                          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <div style={{ display: 'flex', gap: '10px', padding: '12px', borderRadius: '10px', background: '#fffbeb', border: '1px solid #fde68a' }}>
                              <PackageX size={18} color="#b45309" />
                              <div>
                                <div style={{ fontSize: '14px', fontWeight: 600, color: '#b45309' }}>Held · Awaiting stock</div>
                                <div style={{ fontSize: '13px', color: '#4b5563', marginTop: '2px' }}>
                                  {activeOrder.hold_reason || 'Levothyroxine 75 mcg out of stock · awaiting central warehouse transfer'}
                                </div>
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: '8px' }}>
                              <button
                                onClick={() => setTab('stock')}
                                style={{ flex: 1, height: '40px', borderRadius: '10px', background: '#fff', color: '#111827', border: '1px solid #d1d5db', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
                              >
                                Review alternatives
                              </button>
                              <button
                                onClick={handleResumeOrder}
                                style={{ flex: 1, height: '40px', borderRadius: '10px', background: '#2563eb', color: '#fff', border: '1px solid #2563eb', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
                              >
                                Stock received
                              </button>
                            </div>
                          </div>
                        )}

                        {/* STEP 1: VERIFY PRESCRIPTION */}
                        <OpdStepVerify w={w} />

                        {/* STEP 2: SAFETY CHECKS */}
                        <OpdStepSafety w={w} />

                        {/* STEP 3: PAYMENT SOURCE (6 SETTLEMENT ENGINES) */}
                        <OpdStepPaySource w={w} />

                        {/* STEP 4: PAYMENT VERIFICATION (ADAPTIVE SUB-PANELS) */}
                        <OpdStepPayment w={w} />


                        {/* STEP 5: PICK & LABEL */}
                        <OpdStepPick w={w} />

                        {/* STEP 6: COUNSELING */}
                        <OpdStepCounsel w={w} />

                        {/* STEP 7: DISPENSE PREVIEW */}
                        <OpdStepDispense w={w} />
                      </div>

                      {/* Sticky Panel Footer with Actions */}
                      <div style={{ padding: '16px 20px', borderTop: '1px solid #e5e7eb', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          {wizardStep > 1 && activeOrder.status !== 'DISPENSED' && (
                            <button
                              onClick={() => setWizardStep((prev) => Math.max(1, prev - 1))}
                              style={{ height: '40px', padding: '0 16px', borderRadius: '10px', background: 'transparent', color: '#374151', border: '1px solid transparent', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
                            >
                              Back
                            </button>
                          )}

                          {wizardStep === 1 && (
                            <button
                              onClick={handleStep1Verify}
                              style={{ flex: 1, height: '40px', padding: '0 16px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#fff', background: '#2563eb', border: '1px solid #2563eb', cursor: 'pointer' }}
                            >
                              Check prescription
                            </button>
                          )}
                          {wizardStep === 2 && (
                            <div style={{ display: 'flex', gap: '8px', flex: 1 }}>
                              <button
                                onClick={handlePutOnHold}
                                style={{ height: '40px', padding: '0 14px', borderRadius: '10px', background: '#fff', color: '#b45309', border: '1px solid #fde68a', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
                              >
                                Put on hold
                              </button>
                              <button
                                onClick={handleStep2Continue}
                                style={{ flex: 1, height: '40px', padding: '0 16px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#fff', background: '#2563eb', border: '1px solid #2563eb', cursor: 'pointer' }}
                              >
                                Continue to payment
                              </button>
                            </div>
                          )}
                          {wizardStep === 3 && (
                            <button
                              onClick={handleStep3Continue}
                              style={{ flex: 1, height: '40px', padding: '0 16px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#fff', background: '#2563eb', border: '1px solid #2563eb', cursor: 'pointer' }}
                            >
                              Go to payment
                            </button>
                          )}
                          {wizardStep === 4 && (
                            <button
                              onClick={handleStep4Continue}
                              style={{ flex: 1, height: '40px', padding: '0 16px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#fff', background: '#2563eb', border: '1px solid #2563eb', cursor: 'pointer' }}
                            >
                              Payment received · pick medicines
                            </button>
                          )}
                          {wizardStep === 5 && (
                            <button
                              onClick={handleStep5Continue}
                              style={{ flex: 1, height: '40px', padding: '0 16px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#fff', background: '#2563eb', border: '1px solid #2563eb', cursor: 'pointer' }}
                            >
                              Picked · advise patient
                            </button>
                          )}
                          {wizardStep === 6 && (
                            <button
                              onClick={handleStep6Continue}
                              disabled={!isCounselingComplete}
                              style={{
                                flex: 1,
                                height: '40px',
                                padding: '0 16px',
                                borderRadius: '10px',
                                fontSize: '14px',
                                fontWeight: 600,
                                color: '#fff',
                                background: isCounselingComplete ? '#2563eb' : '#9ca3af',
                                border: `1px solid ${isCounselingComplete ? '#2563eb' : '#9ca3af'}`,
                                cursor: isCounselingComplete ? 'pointer' : 'not-allowed',
                              }}
                            >
                              {isCounselingComplete ? 'Proceed to dispense' : 'Complete 4-point counseling to proceed'}
                            </button>
                          )}
                          {wizardStep === 7 && activeOrder.status !== 'DISPENSED' && (
                            <button
                              onClick={handleDispenseAndComplete}
                              style={{ flex: 1, height: '40px', padding: '0 16px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#fff', background: '#16a34a', border: '1px solid #16a34a', cursor: 'pointer' }}
                            >
                              Give medicines &amp; finish
                            </button>
                          )}
                          {activeOrder.status === 'DISPENSED' && (
                            <button
                              onClick={handleCallNext}
                              style={{ flex: 1, height: '40px', padding: '0 16px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#fff', background: '#2563eb', border: '1px solid #2563eb', cursor: 'pointer' }}
                            >
                              Call next patient
                            </button>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
    </>
  );
};
