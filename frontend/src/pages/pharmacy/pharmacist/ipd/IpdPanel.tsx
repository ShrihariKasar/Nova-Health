// Pharmacy · IPD ward supply · IpdPanel (split from IPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { PackageOpen, Siren, Pill, ArrowRight, Printer, CheckCircle2, Circle } from 'lucide-react';
import { HmsBadge, HmsButton, HmsStatusPill, PANEL } from '../../../../components/hms';
import { T } from '../../../../styles/tokens';
import { WARD_STATUS, returnStatus, wardStatus, wardWait } from '../pharmacyRules';
import type { IpdWorkspace } from './useIpdWorkspace';
import { PRIO_STYLES, OPERATIONAL_STEPS, RETURN_CLASS_STYLES } from './ipdShared';
import { IpdStepReview } from './IpdStepsReviewAllocate';
import { IpdStepAllocate } from './IpdStepsReviewAllocate';
import { IpdStepIssue } from './IpdStepsIssueHandover';
import { IpdStepHandover } from './IpdStepsIssueHandover';
import { IpdStepComplete } from './IpdStepComplete';

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export const IpdPanel: React.FC<{ w: IpdWorkspace }> = ({ w }) => {
  const { activeOrder, activeReturn, activeTab, cdHandoverRemarks, cdReceiverSig, collectionTimeInput, handleCallNext, handleExecuteIssue, handleProceedToNextPatient, handleProcessReturn, handoverCounted, handoverSigned, labelsAffixed, pickedChecks, receivingNurse, setEmergencyModalOpen, setWizardStep, wizardStep } = w;
  return (
    <>
      <div
              data-hms-detail
              style={w.v2 ? { ...PANEL, width: '100%', minWidth: 0, boxSizing: 'border-box', position: 'sticky', top: '16px', maxHeight: 'calc(100vh - 150px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' } : {
                width: '100%',
                minWidth: 0,
                maxWidth: '100%',
                boxSizing: 'border-box',
                background: '#ffffff',
                border: '1px solid #e5e7eb',
                borderRadius: '12px',
                position: 'sticky',
                top: '70px',
                maxHeight: 'calc(100vh - 120px)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
              }}
            >
              {w.v2 ? (
                <div style={{ padding: '16px 20px', borderBottom: `1px solid ${T['border-card']}`, display: 'flex', flexDirection: 'column', gap: '10px', flexShrink: 0 }}>
                  {activeTab === 'returns' ? (
                    activeReturn ? (
                      <>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <h2 style={{ fontSize: '18px', fontWeight: 700, color: T.text, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{activeReturn.patient || activeReturn.customer_name}</h2>
                            <div style={{ fontSize: '13px', color: T['text-secondary'], marginTop: '2px' }}>
                              <span style={{ fontFamily: MONO }}>{activeReturn.return_number || activeReturn.id}</span>{activeReturn.adm ? <> · <span style={{ fontFamily: MONO }}>{activeReturn.adm}</span></> : null} · {activeReturn.ward || activeReturn.ward_name || 'Ward'} · {activeReturn.bed || activeReturn.bed_number || 'Bed'}
                            </div>
                          </div>
                          <span style={{ whiteSpace: 'nowrap' }}><HmsStatusPill state={returnStatus(activeReturn.status).state} label={returnStatus(activeReturn.status).label} /></span>
                        </div>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                          <HmsBadge tone="gray">{activeReturn.classification || activeReturn.type || 'Unused'}</HmsBadge>
                          <span style={{ fontSize: '13px', color: T['text-secondary'] }}>
                            Credit <strong style={{ color: T.text, fontFamily: MONO }}>₹{Number(activeReturn.total_refund_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong> · {activeReturn.status === 'Credited' ? 'credited to the admission ledger' : 'credited once received and inspected'}
                          </span>
                        </div>
                      </>
                    ) : null
                  ) : activeOrder ? (
                    <>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <h2 style={{ fontSize: '18px', fontWeight: 700, color: T.text, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={activeOrder.patient_name}>{activeOrder.patient_name}</h2>
                          <div style={{ fontSize: '13px', color: T['text-secondary'], marginTop: '2px' }}>
                            {activeOrder.order_number} · {activeOrder.lines.length} item{activeOrder.lines.length === 1 ? '' : 's'} · <span style={{ fontFamily: MONO }}>{activeOrder.admission_number}</span> · {activeOrder.age}y/{activeOrder.gender.slice(0, 1)} · {activeOrder.ward} · {activeOrder.bed} · {activeOrder.doctor_name}
                          </div>
                          <div style={{ fontSize: '12px', color: T['text-secondary'], marginTop: '2px' }}>
                            Sent by {activeOrder.nurse_name} at {activeOrder.created_at_time}{activeOrder.status !== 'DISPENSED' && !activeOrder.is_cancelled ? ` · waiting ${wardWait(activeOrder.wait_minutes)}` : ''}
                          </div>
                        </div>
                        {activeOrder.is_emergency && activeOrder.status !== 'DISPENSED' && (
                          <HmsButton size="sm" variant="danger" icon={Siren} onClick={() => setEmergencyModalOpen(true)}>STAT Fast-Track</HmsButton>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <HmsBadge tone={activeOrder.priority === 'STAT' ? 'red' : activeOrder.priority === 'URGENT' ? 'amber' : 'gray'}>{activeOrder.priority === 'STAT' ? 'STAT' : activeOrder.priority === 'URGENT' ? 'Urgent' : activeOrder.priority === 'DISCHARGE' ? 'Discharge' : 'Routine'}</HmsBadge>
                        <span style={{ whiteSpace: 'nowrap' }}><HmsStatusPill state={WARD_STATUS[wardStatus(activeOrder)].state} label={WARD_STATUS[wardStatus(activeOrder)].label} /></span>
                        {activeOrder.allergies.length > 0 ? <HmsBadge tone="red">Allergies: {activeOrder.allergies.join(', ')}</HmsBadge> : <HmsBadge tone="green">No known allergies</HmsBadge>}
                        {activeOrder.has_cd && <HmsBadge tone="dark">Controlled drug</HmsBadge>}
                        {activeOrder.has_cold_chain && <HmsBadge tone="blue">Cold chain</HmsBadge>}
                        <HmsBadge tone="blue">IPD ledger</HmsBadge>
                        <HmsBadge tone={wizardStep >= 4 || activeOrder.status === 'DISPENSED' ? 'green' : 'amber'}>MAR: {wizardStep >= 4 || activeOrder.status === 'DISPENSED' ? 'Ready to administer' : 'Awaiting supply'}</HmsBadge>
                      </div>
                      {!activeOrder.is_cancelled && (
                        <ol aria-label="Ward issue steps" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                          {OPERATIONAL_STEPS.map((st) => {
                            const done = wizardStep > st.step || activeOrder.status === 'DISPENSED';
                            const now = !done && wizardStep === st.step;
                            return (
                              <li key={st.step} aria-current={now ? 'step' : undefined} title={st.desc}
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
                      {activeOrder.status !== 'DISPENSED' && !activeOrder.is_cancelled && (
                        <div style={{ fontSize: '13px', color: T['text-secondary'] }}>
                          Now: <strong style={{ color: T.text }}>{OPERATIONAL_STEPS[wizardStep - 1]?.label}</strong> · {OPERATIONAL_STEPS[wizardStep - 1]?.desc}
                        </div>
                      )}
                    </>
                  ) : null}
                </div>
              ) : (
              <>
              {/* Header */}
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
                  <PackageOpen size={20} color="#2563eb" />
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#111827', margin: 0 }}>
                        {activeTab === 'returns'
                          ? (activeReturn?.return_number || 'Ward Return Details')
                          : (activeOrder?.order_number || 'Ward Requisition Inspection')}
                      </h3>
                      {activeTab === 'returns' && activeReturn ? (
                        <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '6px', background: (RETURN_CLASS_STYLES[activeReturn.classification || activeReturn.type || 'Unused'] || RETURN_CLASS_STYLES.Unused).bg, color: (RETURN_CLASS_STYLES[activeReturn.classification || activeReturn.type || 'Unused'] || RETURN_CLASS_STYLES.Unused).fg }}>
                          {activeReturn.classification || activeReturn.type || 'Unused'}
                        </span>
                      ) : activeOrder ? (
                        <>
                          <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '6px', background: PRIO_STYLES[activeOrder.priority]?.bg, color: PRIO_STYLES[activeOrder.priority]?.fg }}>
                            {activeOrder.priority}
                          </span>
                          <span style={{ fontSize: '11px', fontWeight: 600, color: '#1d4ed8', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '4px', padding: '1px 6px' }}>
                            Step {wizardStep} of 5 · {OPERATIONAL_STEPS[wizardStep - 1]?.label}
                          </span>
                        </>
                      ) : null}
                    </div>
                    <p style={{ fontSize: '12px', color: '#64748b', margin: '2px 0 0' }}>
                      {activeTab === 'returns'
                        ? 'Inspection and credit return to inpatient admission ledger'
                        : 'MAR clinical check, stock allocation and nurse handover verification'}
                    </p>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {activeOrder && activeOrder.is_emergency && activeOrder.status !== 'DISPENSED' && (
                    <button
                      onClick={() => setEmergencyModalOpen(true)}
                      style={{
                        height: '40px',
                        padding: '0 14px',
                        borderRadius: '10px',
                        border: 'none',
                        background: '#dc2626',
                        color: '#ffffff',
                        fontSize: '14px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <Siren size={15} />
                      STAT Fast-Track
                    </button>
                  )}
                  <button
                    onClick={handleCallNext}
                    style={{
                      height: '40px',
                      padding: '0 16px',
                      borderRadius: '10px',
                      border: 'none',
                      background: '#2563eb',
                      color: '#ffffff',
                      fontSize: '14px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <ArrowRight size={15} />
                    Call Next
                  </button>
                </div>
              </div>

              {/* 4-Box Overview Strip */}
              {activeOrder && activeTab !== 'returns' ? (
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
                      Patient &amp; Admission
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#111827', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {activeOrder.patient_name}
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px', fontFamily: 'monospace' }}>
                      {activeOrder.admission_number} · {activeOrder.age}y/{activeOrder.gender.slice(0, 1)}
                    </div>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                      Location &amp; Care Team
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#111827', marginTop: '2px' }}>
                      {activeOrder.ward} · {activeOrder.bed}
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>
                      {activeOrder.doctor_name}
                    </div>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                      Priority &amp; Turnaround
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: activeOrder.priority === 'STAT' ? '#dc2626' : '#111827', marginTop: '2px' }}>
                      {activeOrder.priority} · {activeOrder.wait_minutes}m wait
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>
                      Req by {activeOrder.nurse_name} at {activeOrder.created_at_time}
                    </div>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                      Clinical Status
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: wizardStep >= 4 || activeOrder.status === 'DISPENSED' ? '#15803d' : '#b45309', marginTop: '2px' }}>
                      MAR: {wizardStep >= 4 || activeOrder.status === 'DISPENSED' ? 'Ready to Administer' : 'Awaiting Supply'}
                    </div>
                    <div style={{ fontSize: '11px', color: activeOrder.allergies.length > 0 ? '#dc2626' : '#16a34a', fontWeight: 600, marginTop: '1px' }}>
                      {activeOrder.allergies.length > 0 ? `Allergies: ${activeOrder.allergies.join(', ')}` : 'No Known Allergies'}
                    </div>
                  </div>
                </div>
              ) : activeReturn ? (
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
                      Patient &amp; UHID
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#111827', marginTop: '2px' }}>
                      {activeReturn.patient || activeReturn.customer_name}
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px', fontFamily: 'monospace' }}>
                      {activeReturn.adm || 'Admission'}
                    </div>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                      Ward Location
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#111827', marginTop: '2px' }}>
                      {activeReturn.ward}
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>
                      Bed: {activeReturn.bed || 'General'}
                    </div>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                      Classification
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#111827', marginTop: '2px' }}>
                      {activeReturn.classification || activeReturn.type || 'Unused'}
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>
                      Reason: {activeReturn.reason}
                    </div>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                      Refund Value
                    </div>
                    <div style={{ fontSize: '16px', fontWeight: 700, color: '#b45309', marginTop: '2px' }}>
                      ₹{Number(activeReturn.total_refund_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </div>
                    <div style={{ fontSize: '11px', color: activeReturn.status === 'Credited' ? '#15803d' : '#2563eb', fontWeight: 600, marginTop: '1px' }}>
                      {activeReturn.status === 'Credited' ? 'Credited to Ledger' : 'Credit Pending Intake'}
                    </div>
                  </div>
                </div>
              ) : null}
              </>
              )}

              {/* Wizard Body Container */}
              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
                {!activeOrder && activeTab !== 'returns' ? (
                  <div style={{ padding: '48px 24px', textAlign: 'center' }}>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827' }}>Nothing selected</div>
                    <div style={{ fontSize: '13px', color: '#6b7280', marginTop: '4px' }}>{w.v2 ? 'Select a request from the list, or press Dispense to open the next one.' : 'Open a row from the left queue'}</div>
                  </div>
                ) : activeTab === 'returns' && activeReturn ? (
                  /* ===================================== */
                  /* RETURNS WIZARD (Right Panel - Req 7)  */
                  /* ===================================== */
                  /* ===================================== */
                  <div style={{ overflowY: 'auto', flex: 1, minHeight: 0 }}>
                    {!w.v2 && (
                    <div style={{ padding: '20px 20px 16px', borderBottom: '1px solid #f3f4f6', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <h3 style={{ fontSize: '20px', fontWeight: 600, color: '#111827' }}>{activeReturn.return_number || activeReturn.id}</h3>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            height: '24px',
                            padding: '0 8px',
                            borderRadius: '6px',
                            fontSize: '12px',
                            fontWeight: 600,
                            background: (RETURN_CLASS_STYLES[activeReturn.classification || activeReturn.type || 'Unused'] || RETURN_CLASS_STYLES.Unused).bg,
                            color: (RETURN_CLASS_STYLES[activeReturn.classification || activeReturn.type || 'Unused'] || RETURN_CLASS_STYLES.Unused).fg,
                            border: `1px solid ${(RETURN_CLASS_STYLES[activeReturn.classification || activeReturn.type || 'Unused'] || RETURN_CLASS_STYLES.Unused).bd}`,
                          }}
                        >
                          {activeReturn.classification || activeReturn.type || 'Unused'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', padding: '12px', background: '#f9fafb', borderRadius: '10px' }}>
                        <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: '#fff', border: '1px solid #e5e7eb', color: '#374151', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', fontWeight: 600, flexShrink: 0 }}>
                          {(activeReturn.patient || 'WP').slice(0, 2).toUpperCase()}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827' }}>{activeReturn.patient || activeReturn.customer_name}</div>
                          <div style={{ fontSize: '12px', color: '#4b5563', fontFamily: 'monospace', marginTop: '2px' }}>{activeReturn.adm}</div>
                          <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>{activeReturn.ward} · {activeReturn.bed}</div>
                        </div>
                      </div>
                    </div>
                    )}

                    <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                      <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>RETURNED ITEMS</div>
                      <div style={{ padding: '12px', background: '#eff6ff', borderRadius: '10px', border: '1px solid #bfdbfe', fontSize: '13px', color: '#1d4ed8' }}>
                        Total credit amount: ₹{Number(activeReturn.total_refund_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </div>
                      <div style={{ fontSize: '13px', color: '#374151' }}>Reason: {activeReturn.reason}</div>
                      {activeReturn.notes && (
                        <div style={{ fontSize: '12px', color: '#6b7280', fontStyle: 'italic' }}>Note: {activeReturn.notes}</div>
                      )}

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '16px' }}>
                        {activeReturn.status === 'Requested' && (
                          <button
                            onClick={() => handleProcessReturn('receive')}
                            style={{ height: '40px', borderRadius: '10px', background: '#2563eb', color: '#fff', fontWeight: 600, fontSize: '14px', cursor: 'pointer', border: 'none' }}
                          >
                            Mark received at pharmacy
                          </button>
                        )}
                        {activeReturn.status === 'Received' && (
                          <>
                            <button
                              onClick={() => handleProcessReturn('complete', 'restock')}
                              style={{ height: '40px', borderRadius: '10px', background: '#16a34a', color: '#fff', fontWeight: 600, fontSize: '14px', cursor: 'pointer', border: 'none' }}
                            >
                              Restock & Credit admission ledger
                            </button>
                            <button
                              onClick={() => handleProcessReturn('complete', 'quarantine')}
                              style={{ height: '40px', borderRadius: '10px', background: '#fff', color: '#dc2626', fontWeight: 600, fontSize: '14px', cursor: 'pointer', border: '1px solid #fecaca' }}
                            >
                              Quarantine (log ward loss)
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  /* ========================================================= */
                  /* INPATIENT REQUISITION 5-STEP LIFECYCLE WIZARD (Req 1,2,3,4,5) */
                  /* ========================================================= */
                  activeOrder && (
                    <div style={{ overflowY: 'auto', flex: 1, minHeight: 0 }}>
                      {/* Right Panel Header Info */}
                      {!w.v2 && (
                      <div style={{ padding: '20px 20px 16px', borderBottom: '1px solid #f3f4f6', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                            <h3 style={{ fontSize: '20px', fontWeight: 600, color: '#111827' }}>
                              {activeOrder.order_number} · {activeOrder.lines.length} item{activeOrder.lines.length > 1 ? 's' : ''}
                            </h3>
                            <span style={{ display: 'inline-flex', alignItems: 'center', height: '24px', padding: '0 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, background: PRIO_STYLES[activeOrder.priority]?.bg, color: PRIO_STYLES[activeOrder.priority]?.fg, border: `1px solid ${PRIO_STYLES[activeOrder.priority]?.bd}` }}>
                              {activeOrder.priority}
                            </span>
                          </div>

                          {/* Requirement 2: Request Lifecycle Indicator */}
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
                            <div style={{ fontSize: '13px', color: '#6b7280' }}>
                              Step {wizardStep} of 5 · <strong style={{ color: '#111827' }}>{OPERATIONAL_STEPS[wizardStep - 1]?.label}</strong>
                            </div>
                            <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '9999px', background: wizardStep === 5 ? '#f0fdf4' : '#eff6ff', color: wizardStep === 5 ? '#15803d' : '#1d4ed8' }}>
                              {wizardStep === 5 ? 'COMPLETED' : 'IN PROGRESS'}
                            </span>
                          </div>

                          {/* 5-Segment Progress Bar (Requirement 2) */}
                          <div style={{ display: 'flex', gap: '4px', marginTop: '10px' }}>
                            {OPERATIONAL_STEPS.map((s) => (
                              <div
                                key={s.step}
                                title={`${s.step}. ${s.label}`}
                                style={{
                                  flex: 1,
                                  height: '4px',
                                  borderRadius: '2px',
                                  background: s.step <= wizardStep ? (wizardStep === 5 ? '#16a34a' : '#2563eb') : '#e5e7eb',
                                  transition: 'background 0.2s',
                                }}
                              />
                            ))}
                          </div>
                        </div>

                        {/* Patient & Location Card */}
                        <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', padding: '12px', background: '#f9fafb', borderRadius: '10px' }}>
                          <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: '#fff', border: '1px solid #e5e7eb', color: '#374151', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', fontWeight: 600, flexShrink: 0 }}>
                            {activeOrder.patient_name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()}
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827' }}>
                              {activeOrder.patient_name} · {activeOrder.age}y · {activeOrder.gender.slice(0, 1)}
                            </div>
                            <div style={{ fontSize: '12px', color: '#4b5563', fontFamily: 'monospace', marginTop: '2px' }}>
                              {activeOrder.admission_number}
                            </div>
                            <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>
                              {activeOrder.ward} · {activeOrder.bed} · {activeOrder.doctor_name}
                            </div>
                            <div style={{ fontSize: '12px', color: '#6b7280' }}>
                              Requested by {activeOrder.nurse_name} at {activeOrder.created_at_time}
                            </div>
                          </div>
                        </div>

                        {/* Chips & MAR Badge (Requirement 5) */}
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          {activeOrder.allergies.length > 0 ? (
                            activeOrder.allergies.map((alg) => (
                              <span key={alg} style={{ display: 'inline-flex', alignItems: 'center', height: '26px', padding: '0 10px', borderRadius: '9999px', fontSize: '12px', fontWeight: 600, background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca' }}>
                                Allergy: {alg}
                              </span>
                            ))
                          ) : (
                            <span style={{ display: 'inline-flex', alignItems: 'center', height: '26px', padding: '0 10px', borderRadius: '9999px', fontSize: '12px', fontWeight: 600, background: '#f9fafb', color: '#374151', border: '1px solid #e5e7eb' }}>
                              No known allergies
                            </span>
                          )}
                          <span style={{ display: 'inline-flex', alignItems: 'center', height: '26px', padding: '0 10px', borderRadius: '9999px', fontSize: '12px', fontWeight: 600, background: '#f0f9ff', color: '#0369a1', border: '1px solid #bae6fd' }}>
                            IPD ledger
                          </span>

                          {/* Live MAR Badge (Requirement 5) */}
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              height: '26px',
                              padding: '0 10px',
                              borderRadius: '9999px',
                              fontSize: '12px',
                              fontWeight: 600,
                              background: wizardStep >= 4 || activeOrder.status === 'DISPENSED' ? '#f0fdf4' : '#fffbeb',
                              color: wizardStep >= 4 || activeOrder.status === 'DISPENSED' ? '#15803d' : '#b45309',
                              border: `1px solid ${wizardStep >= 4 || activeOrder.status === 'DISPENSED' ? '#bbf7d0' : '#fde68a'}`,
                            }}
                          >
                            <Pill size={12} />
                            MAR: {wizardStep >= 4 || activeOrder.status === 'DISPENSED' ? 'Ready To Administer' : 'Awaiting Supply'}
                          </span>
                        </div>
                      </div>
                      )}

                      {/* Wizard Step Content Blocks */}
                      <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                        {/* ========================================== */}
                        {/* STEP 1: REVIEW (CLINICAL & ALLERGIES)      */}
                        {/* ========================================== */}
                        <IpdStepReview w={w} />

                        {/* ========================================== */}
                        {/* STEP 2: ALLOCATE STOCK (FEFO & Req 1, 3)   */}
                        {/* ========================================== */}
                        <IpdStepAllocate w={w} />

                        {/* ========================================== */}
                        {/* STEP 3: ISSUE MEDICINES (PICK & Req 5)     */}
                        {/* ========================================== */}
                        <IpdStepIssue w={w} />

                        {/* ========================================== */}
                        {/* STEP 4: WARD HANDOVER (Req 4)              */}
                        {/* ========================================== */}
                        <IpdStepHandover w={w} />

                        {/* ========================================== */}
                        {/* STEP 5: COMPLETE (AUDIT SUMMARY - Req 4,5) */}
                        {/* ========================================== */}
                        <IpdStepComplete w={w} />
                      </div>

                      {/* Right Panel Footer Action Bar (5-Step Stepper Controls) */}
                      <div style={{ padding: '16px 20px', borderTop: '1px solid #e5e7eb', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          {wizardStep >= 2 && wizardStep <= 4 && (
                            <button
                              onClick={() => {
                                const prevStep = Math.max(1, wizardStep - 1);
                                activeOrder.step = prevStep;
                                setWizardStep(prevStep);
                              }}
                              style={{ height: '40px', padding: '0 16px', borderRadius: '10px', background: 'transparent', color: '#374151', border: '1px solid #d1d5db', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
                            >
                              Back
                            </button>
                          )}

                          {wizardStep === 1 && (
                            <button
                              onClick={() => {
                                activeOrder.step = 2;
                                setWizardStep(2);
                              }}
                              disabled={!activeOrder.allergy_override && !!activeOrder.allergy_conflict}
                              style={{ flex: 1, height: '40px', padding: '0 16px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#fff', background: '#2563eb', border: '1px solid #2563eb', cursor: (!activeOrder.allergy_override && !!activeOrder.allergy_conflict) ? 'not-allowed' : 'pointer', opacity: (!activeOrder.allergy_override && !!activeOrder.allergy_conflict) ? 0.5 : 1 }}
                            >
                              Proceed to stock allocation →
                            </button>
                          )}

                          {wizardStep === 2 && (
                            <button
                              onClick={() => {
                                activeOrder.step = 3;
                                setWizardStep(3);
                              }}
                              style={{ flex: 1, height: '40px', padding: '0 16px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#fff', background: '#2563eb', border: '1px solid #2563eb', cursor: 'pointer' }}
                            >
                              Proceed to issue & packing →
                            </button>
                          )}

                          {wizardStep === 3 && (
                            <button
                              onClick={() => {
                                activeOrder.step = 4;
                                setWizardStep(4);
                              }}
                              disabled={!labelsAffixed || Object.values(pickedChecks).some((v) => !v)}
                              style={{ flex: 1, height: '40px', padding: '0 16px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#fff', background: '#2563eb', border: '1px solid #2563eb', cursor: !labelsAffixed || Object.values(pickedChecks).some((v) => !v) ? 'not-allowed' : 'pointer', opacity: !labelsAffixed || Object.values(pickedChecks).some((v) => !v) ? 0.5 : 1 }}
                            >
                              Proceed to ward handover →
                            </button>
                          )}

                          {wizardStep === 4 && (
                            <button
                              onClick={handleExecuteIssue}
                              disabled={!handoverCounted || !handoverSigned || !receivingNurse.trim() || !collectionTimeInput.trim() || (activeOrder.has_cd && (!cdReceiverSig || cdHandoverRemarks.trim().length < 10))}
                              style={{ flex: 1, height: '40px', padding: '0 16px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#fff', background: '#16a34a', border: '1px solid #16a34a', cursor: !handoverCounted || !handoverSigned || !receivingNurse.trim() || !collectionTimeInput.trim() || (activeOrder.has_cd && (!cdReceiverSig || cdHandoverRemarks.trim().length < 10)) ? 'not-allowed' : 'pointer', opacity: !handoverCounted || !handoverSigned || !receivingNurse.trim() || !collectionTimeInput.trim() || (activeOrder.has_cd && (!cdReceiverSig || cdHandoverRemarks.trim().length < 10)) ? 0.5 : 1 }}
                            >
                              Confirm handover & complete
                            </button>
                          )}

                          {wizardStep === 5 && (
                            <div style={{ display: 'flex', gap: '8px', width: '100%' }}>
                              <button
                                onClick={() => window.print()}
                                style={{
                                  height: '40px',
                                  padding: '0 14px',
                                  borderRadius: '10px',
                                  background: 'transparent',
                                  color: '#374151',
                                  border: '1px solid #d1d5db',
                                  fontSize: '14px',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                <Printer size={15} />
                                Print Slip
                              </button>
                              <button
                                onClick={handleProceedToNextPatient}
                                style={{
                                  flex: 1,
                                  height: '40px',
                                  padding: '0 16px',
                                  borderRadius: '10px',
                                  fontSize: '14px',
                                  fontWeight: 600,
                                  color: '#fff',
                                  background: '#16a34a',
                                  border: '1px solid #16a34a',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: '8px',
                                  boxShadow: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
                                }}
                              >
                                <span>Confirm & Proceed to Next Patient</span>
                                <ArrowRight size={16} />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>
    </>
  );
};
