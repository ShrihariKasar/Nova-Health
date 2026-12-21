// Pharmacy · OPD counter · OpdStepsPay (split from OPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Check, TriangleAlert, Wallet, Receipt, BedDouble, ShieldCheck, Info, Building2, QrCode } from 'lucide-react';
import { isClientCopy } from '../../../../components/onboarding/useHospitalBrand';
import type { OpdWorkspace } from './useOpdWorkspace';
import { formatINR, MONO_FONT } from './opdShared';

export const OpdStepPaySource: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { billableItems, billableTotal, handleStep3SelectMode, paymentModeChoice, prescriptionOutcome, wizardStep } = w;
  return (
    <>
      {wizardStep === 3 && (
                          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
                                PAYMENT SOURCE · 6 SETTLEMENT ENGINES
                              </div>
                              <span style={{ fontSize: '11px', fontWeight: 600, color: '#2563eb', background: '#eff6ff', padding: '2px 6px', borderRadius: '4px' }}>
                                Phase 5
                              </span>
                            </div>

                            {[
                              { mode: 'PAY_AT_PHARMACY', label: '1. Pay at Counter', sub: 'Instant POS · Cash with change calculator, Card, or UPI QR', icon: Wallet, badge: 'Instant POS' },
                              { mode: 'PAY_AT_RECEPTION', label: '2. Pay at Reception', sub: 'Token for the cashier · medicines handed over once Billing shows paid', icon: Receipt, badge: 'Pay first' },
                              { mode: 'INSURANCE', label: '3. Insurance / TPA', sub: 'Approved TPA account + pre-authorisation · co-pay paid first', icon: ShieldCheck, badge: 'Approved TPA' },
                              { mode: 'CORPORATE', label: '4. Corporate B2B', sub: 'Approved corporate account within its credit limit · employee ID', icon: Building2, badge: 'Approved account' },
                              { mode: 'IPD_RUNNING_BILL', label: '5. IPD Running Folio', sub: 'Inpatient admission ledger · Deposit check & MAR sync', icon: BedDouble, badge: 'Ward Bed' },
                            ].map((m) => {
                              const isSelected = paymentModeChoice === m.mode;
                              const Icon = m.icon;
                              return (
                                <div
                                  key={m.mode}
                                  onClick={() => handleStep3SelectMode(m.mode)}
                                  style={{
                                    display: 'flex',
                                    gap: '12px',
                                    alignItems: 'center',
                                    padding: '12px 14px',
                                    borderRadius: '10px',
                                    border: `1px solid ${isSelected ? '#2563eb' : '#e5e7eb'}`,
                                    background: isSelected ? '#eff6ff' : '#fff',
                                    cursor: 'pointer',
                                    transition: 'all 0.15s ease',
                                  }}
                                >
                                  <span
                                    style={{
                                      width: '18px',
                                      height: '18px',
                                      flexShrink: 0,
                                      borderRadius: '50%',
                                      border: `2px solid ${isSelected ? '#2563eb' : '#d1d5db'}`,
                                      background: '#fff',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                    }}
                                  >
                                    {isSelected && <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#2563eb' }} />}
                                  </span>
                                  <Icon size={18} color={isSelected ? '#2563eb' : '#4b5563'} />
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                      <div style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>{m.label}</div>
                                      <span style={{ fontSize: '10px', fontWeight: 600, color: isSelected ? '#1d4ed8' : '#6b7280', background: isSelected ? '#dbeafe' : '#f3f4f6', padding: '1px 6px', borderRadius: '4px' }}>
                                        {m.badge}
                                      </span>
                                    </div>
                                    <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '2px' }}>{m.sub}</div>
                                  </div>
                                </div>
                              );
                            })}

                            {/* Dynamic Settlement Breakdown Preview */}
                            <div style={{ marginTop: '6px', padding: '12px 14px', background: '#f9fafb', borderRadius: '10px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px', border: '1px solid #e5e7eb' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <span style={{ color: '#4b5563' }}>
                                  {prescriptionOutcome === 'PARTIAL_PURCHASE'
                                    ? `Partial dispense gross total (${billableItems.length} items)`
                                    : 'Prescription gross total'}
                                </span>
                                <span style={{ color: '#111827', fontWeight: 600 }}>{formatINR(billableTotal)}</span>
                              </div>

                              {paymentModeChoice === 'CORPORATE' && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#16a34a' }}>
                                  <span>Schedule discount (15%)</span>
                                  <span>- {formatINR(billableTotal * 0.15)}</span>
                                </div>
                              )}

                              {paymentModeChoice === 'INSURANCE' && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#2563eb' }}>
                                  <span>Admissible TPA cover (80%)</span>
                                  <span>{formatINR(billableTotal * 0.8)}</span>
                                </div>
                              )}

                              {paymentModeChoice === 'CREDIT' && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#7c3aed' }}>
                                  <span>Hospital credit authorization</span>
                                  <span>{formatINR(billableTotal)} (100%)</span>
                                </div>
                              )}

                              {paymentModeChoice === 'PAY_AT_RECEPTION' && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#b45309' }}>
                                  <span>Receivable at Central Reception Desk</span>
                                  <span>{formatINR(billableTotal)}</span>
                                </div>
                              )}

                              {paymentModeChoice === 'IPD_RUNNING_BILL' && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0369a1' }}>
                                  <span>Inpatient Folio Debit</span>
                                  <span>{formatINR(billableTotal)}</span>
                                </div>
                              )}

                              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '6px', borderTop: '1px solid #e5e7eb' }}>
                                <span style={{ fontWeight: 600, color: '#111827' }}>Net collect at this counter</span>
                                <span style={{ fontWeight: 700, fontSize: '15px', color: '#111827' }}>
                                  {formatINR(
                                    paymentModeChoice === 'INSURANCE'
                                      ? billableTotal * 0.2
                                      : paymentModeChoice === 'CORPORATE'
                                      ? 0
                                      : paymentModeChoice === 'CREDIT'
                                      ? 0
                                      : paymentModeChoice === 'PAY_AT_RECEPTION'
                                      ? 0
                                      : paymentModeChoice === 'IPD_RUNNING_BILL'
                                      ? 0
                                      : billableTotal
                                  )}
                                </span>
                              </div>
                            </div>
                          </div>
                        )}
    </>
  );
};

export const OpdStepPayment: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeOrder, billableTotal, copayMethod, corpBadgeId, corpDirectory, ipdAdmissionStatus, paymentModeChoice, prescriptionOutcome, selectedCorpId, selectedTpaId, setCopayMethod, setCorpBadgeId, setSelectedCorpId, setSelectedTpaId, setTenderAmount, setTenderMethod, setTenderRef, setTpaPolicyNo, setTpaPreauthCode, tenderAmount, tenderMethod, tenderRef, tpaDirectory, tpaPolicyNo, tpaPreauthCode, wizardStep } = w;
  return (
    <>
      {wizardStep === 4 && (
                          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Settlement Engine</div>
                                <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827' }}>
                                  {paymentModeChoice === 'PAY_AT_PHARMACY' && '1. Counter POS (Instant Cash / Card / UPI)'}
                                  {paymentModeChoice === 'PAY_AT_RECEPTION' && '2. Pay at Reception (Token Slip Deferred)'}
                                  {paymentModeChoice === 'INSURANCE' && '3. Insurance / TPA (Cashless Co-Pay Split)'}
                                  {paymentModeChoice === 'CORPORATE' && '4. Corporate B2B (Institutional Tariff)'}
                                  {paymentModeChoice === 'CREDIT' && '5. Hospital Credit Facility (Staff/VIP/Indigent)'}
                                  {paymentModeChoice === 'IPD_RUNNING_BILL' && '6. IPD Running Folio (Inpatient Ledger)'}
                                </div>
                              </div>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  height: '26px',
                                  padding: '0 10px',
                                  borderRadius: '6px',
                                  fontSize: '12px',
                                  fontWeight: 600,
                                  background: activeOrder.payment_status === 'PAID' ? '#f0fdf4' : '#fffbeb',
                                  color: activeOrder.payment_status === 'PAID' ? '#15803d' : '#b45309',
                                  border: `1px solid ${activeOrder.payment_status === 'PAID' ? '#bbf7d0' : '#fde68a'}`,
                                }}
                              >
                                {activeOrder.payment_status}
                              </span>
                            </div>

                            {/* SUB-PANEL 1: PAY AT PHARMACY COUNTER */}
                            {paymentModeChoice === 'PAY_AT_PHARMACY' && (
                              <div style={{ padding: '14px', border: '1px solid #e5e7eb', borderRadius: '10px', display: 'flex', flexDirection: 'column', gap: '12px', background: '#fff' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                                  <span style={{ fontSize: '13px', color: '#4b5563' }}>
                                    {prescriptionOutcome === 'PARTIAL_PURCHASE' ? 'Partial Amount due' : 'Amount due'}
                                  </span>
                                  <span style={{ fontSize: '20px', fontWeight: 700, color: '#111827' }}>{formatINR(billableTotal)}</span>
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                                  {(['Cash', 'Card', 'UPI'] as const).map((m) => (
                                    <button
                                      key={m}
                                      onClick={() => setTenderMethod(m)}
                                      style={{
                                        height: '40px',
                                        borderRadius: '10px',
                                        fontSize: '14px',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        background: tenderMethod === m ? '#eff6ff' : '#fff',
                                        color: tenderMethod === m ? '#1d4ed8' : '#374151',
                                        border: `1px solid ${tenderMethod === m ? '#2563eb' : '#d1d5db'}`,
                                      }}
                                    >
                                      {m}
                                    </button>
                                  ))}
                                </div>

                                {tenderMethod === 'Cash' && (
                                  <>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <label style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>Cash Tendered</label>
                                        <div style={{ display: 'flex', gap: '4px' }}>
                                          {[
                                            { label: 'Exact', amt: billableTotal },
                                            { label: '+₹50', amt: Math.ceil(billableTotal / 50) * 50 },
                                            { label: '+₹100', amt: Math.ceil(billableTotal / 100) * 100 },
                                            { label: '+₹500', amt: Math.ceil(billableTotal / 500) * 500 },
                                          ].map((chip) => (
                                            <button
                                              key={chip.label}
                                              type="button"
                                              onClick={() => setTenderAmount(String(chip.amt))}
                                              style={{
                                                fontSize: '12px',
                                                fontWeight: 600,
                                                padding: '2px 6px',
                                                borderRadius: '4px',
                                                border: '1px solid #d1d5db',
                                                background: '#f9fafb',
                                                color: '#374151',
                                                cursor: 'pointer',
                                              }}
                                            >
                                              {chip.label}
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                      <input
                                        value={tenderAmount}
                                        onChange={(e) => setTenderAmount(e.target.value)}
                                        placeholder={String(billableTotal)}
                                        style={{ height: '40px', padding: '0 12px', border: '1px solid #e5e7eb', borderRadius: '10px', fontSize: '14px', fontWeight: 600, outline: 'none' }}
                                      />
                                    </div>

                                    {/* Calculated Change Due */}
                                    {Number(tenderAmount || billableTotal) >= billableTotal ? (
                                      <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#f0fdf4', border: '1px solid #bbf7d0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <span style={{ fontSize: '13px', fontWeight: 600, color: '#15803d' }}>Change Due to Patient</span>
                                        <span style={{ fontSize: '16px', fontWeight: 700, color: '#15803d' }}>
                                          {formatINR(Math.max(0, Number(tenderAmount || billableTotal) - billableTotal))}
                                        </span>
                                      </div>
                                    ) : (
                                      <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', fontSize: '12px', color: '#dc2626', fontWeight: 500 }}>
                                        Insufficient cash tendered (Short {formatINR(billableTotal - Number(tenderAmount))})
                                      </div>
                                    )}
                                  </>
                                )}

                                {tenderMethod === 'Card' && (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                    <div style={{ fontSize: '12px', color: '#6b7280' }}>
                                      Swipe or tap on this counter's card machine
                                    </div>
                                    <input
                                      value={tenderRef}
                                      onChange={(e) => setTenderRef(e.target.value)}
                                      placeholder="POS Auth Code / Approval Ref (e.g. POS-88219)"
                                      style={{ height: '40px', padding: '0 12px', border: '1px solid #e5e7eb', borderRadius: '10px', fontSize: '13px', outline: 'none', fontFamily: MONO_FONT }}
                                    />
                                  </div>
                                )}

                                {tenderMethod === 'UPI' && (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'center', padding: '12px', background: '#f9fafb', borderRadius: '10px', border: '1px dashed #cbd5e1' }}>
                                    <div style={{ width: '100px', height: '100px', background: '#fff', border: '1px solid #d1d5db', borderRadius: '8px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '6px' }}>
                                      <QrCode size={64} color="#0f172a" />
                                      <span style={{ fontSize: '9px', fontWeight: 700, color: '#2563eb', marginTop: '2px' }}>UPI SCAN &amp; PAY</span>
                                    </div>
                                    <div style={{ textAlign: 'center' }}>
                                      <div style={{ fontSize: '11px', color: '#64748b' }}>Dynamic QR for Counter 2</div>
                                      <div style={{ fontSize: '12px', fontWeight: 600, color: '#0f172a', fontFamily: MONO_FONT }}>
                                        {isClientCopy() ? "Use this counter's own UPI QR" : 'northhospital.pharma@icici'}
                                      </div>
                                    </div>
                                    <input
                                      value={tenderRef}
                                      onChange={(e) => setTenderRef(e.target.value)}
                                      placeholder="Txn ID / UTR (e.g. 2610-8849)"
                                      style={{ width: '100%', height: '36px', padding: '0 10px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '12px', outline: 'none', fontFamily: MONO_FONT }}
                                    />
                                  </div>
                                )}

                                <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#eff6ff', border: '1px solid #bfdbfe', fontSize: '12px', color: '#1e40af' }}>
                                  The payment is recorded in Billing on your pharmacy counter shift when you press Dispense; the medicines are handed over only after it goes through.
                                </div>
                              </div>
                            )}

                            {/* SUB-PANEL 2: PAY AT RECEPTION */}
                            {paymentModeChoice === 'PAY_AT_RECEPTION' && (
                              <div style={{ padding: '14px', border: '1px solid #e5e7eb', borderRadius: '10px', display: 'flex', flexDirection: 'column', gap: '12px', background: '#fff' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                                  <span style={{ fontSize: '13px', color: '#4b5563' }}>Payable at Central Cashier</span>
                                  <span style={{ fontSize: '20px', fontWeight: 700, color: '#111827' }}>{formatINR(Number(activeOrder.total_amount))}</span>
                                </div>

                                {/* Rule E: the token goes to the cashier; nothing is handed over until Billing shows it paid */}
                                <div style={{ padding: '12px 14px', borderRadius: '8px', background: '#fffbeb', border: '1px solid #fde68a', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                  <div>
                                    <div style={{ fontSize: '11px', color: '#92400e', fontWeight: 600 }}>CASHIER TOKEN</div>
                                    <div style={{ fontSize: '18px', fontWeight: 700, color: '#78350f', fontFamily: MONO_FONT, letterSpacing: '0.05em' }}>
                                      {activeOrder.token_slip_number || 'Issued when you press Dispense'}
                                    </div>
                                  </div>
                                  <span style={{ fontSize: '11px', background: '#fef3c7', color: '#92400e', padding: '3px 8px', borderRadius: '6px', fontWeight: 600 }}>
                                    {activeOrder.payment_status === 'PAID' ? 'PAID AT CASHIER' : 'PAY FIRST'}
                                  </span>
                                </div>
                                <ol style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', color: '#374151', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                  <li>Press Dispense: the chosen medicines go on a token for the cashier. Nothing leaves the counter yet.</li>
                                  <li>The patient pays the token at the cashier.</li>
                                  <li>Press Dispense again: once Billing shows the token paid, the medicines are handed over.</li>
                                </ol>
                              </div>
                            )}

                            {/* SUB-PANEL 3: INSURANCE / TPA (rule E: approved TPA account + pre-authorisation; co-pay paid first) */}
                            {paymentModeChoice === 'INSURANCE' && (() => {
                              const tpa = tpaDirectory.find((t) => t.id === selectedTpaId);
                              const copayPct = Number(tpa?.co_pay_pct ?? 0);
                              const copay = Math.round(billableTotal * copayPct) / 100;
                              return (
                              <div style={{ padding: '14px', border: '1px solid #e5e7eb', borderRadius: '10px', display: 'flex', flexDirection: 'column', gap: '12px', background: '#fff' }}>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                  <label style={{ fontSize: '12px', fontWeight: 600, color: '#111827' }}>Approved TPA / Insurer</label>
                                  <select
                                    value={selectedTpaId}
                                    onChange={(e) => setSelectedTpaId(e.target.value)}
                                    style={{ height: '38px', padding: '0 10px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '13px', background: '#fff' }}
                                  >
                                    <option value="">Select the insurer…</option>
                                    {tpaDirectory.map((t) => (
                                      <option key={t.id} value={t.id}>
                                        {t.name} · co-pay {t.co_pay_pct}% · available {formatINR(Number(t.available_credit || 0))}
                                      </option>
                                    ))}
                                  </select>
                                  {tpaDirectory.length === 0 && (
                                    <span style={{ fontSize: '11px', color: '#b45309' }}>No active TPA accounts in Billing. The patient pays at the counter.</span>
                                  )}
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                    <label style={{ fontSize: '11px', fontWeight: 600, color: '#4b5563' }}>Policy Number</label>
                                    <input
                                      value={tpaPolicyNo}
                                      onChange={(e) => setTpaPolicyNo(e.target.value)}
                                      placeholder="Policy on the insurance card"
                                      style={{ height: '36px', padding: '0 10px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '12px', fontFamily: MONO_FONT }}
                                    />
                                  </div>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                    <label style={{ fontSize: '11px', fontWeight: 600, color: '#4b5563' }}>Pre-authorisation number <span style={{ color: '#dc2626' }}>*</span></label>
                                    <input
                                      value={tpaPreauthCode}
                                      onChange={(e) => setTpaPreauthCode(e.target.value)}
                                      placeholder="From the insurer's approval"
                                      style={{ height: '36px', padding: '0 10px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '12px', fontFamily: MONO_FONT }}
                                    />
                                  </div>
                                </div>

                                <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#eff6ff', border: '1px solid #bfdbfe', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                                    <span style={{ color: '#1e40af' }}>Claimed from the insurer</span>
                                    <span style={{ fontWeight: 600, color: '#1e40af' }}>{formatINR(billableTotal - copay)}</span>
                                  </div>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', paddingTop: '4px', borderTop: '1px dashed #bfdbfe' }}>
                                    <span style={{ fontWeight: 700, color: '#1e3a8a' }}>Patient co-pay, paid now ({copayPct}%)</span>
                                    <span style={{ fontWeight: 700, color: '#1e3a8a' }}>{formatINR(copay)}</span>
                                  </div>
                                </div>

                                {copay > 0 && (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                    <span style={{ fontSize: '12px', color: '#111827' }}>Co-pay by</span>
                                    {(['Cash', 'Card', 'UPI'] as const).map((m) => (
                                      <button
                                        key={m}
                                        type="button"
                                        onClick={() => setCopayMethod(m)}
                                        style={{
                                          fontSize: '12px', fontWeight: 600, padding: '2px 8px', borderRadius: '4px', cursor: 'pointer',
                                          background: copayMethod === m ? '#2563eb' : '#fff', color: copayMethod === m ? '#fff' : '#4b5563',
                                          border: `1px solid ${copayMethod === m ? '#2563eb' : '#d1d5db'}`,
                                        }}
                                      >
                                        {m}
                                      </button>
                                    ))}
                                    {copayMethod !== 'Cash' && (
                                      <input
                                        value={tenderRef}
                                        onChange={(e) => setTenderRef(e.target.value)}
                                        placeholder="Card approval / UPI reference"
                                        style={{ flex: 1, minWidth: '160px', height: '32px', padding: '0 10px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '12px', fontFamily: MONO_FONT }}
                                      />
                                    )}
                                  </div>
                                )}
                              </div>
                              );
                            })()}

                            {/* SUB-PANEL 4: CORPORATE (rule E: approved account within its credit limit) */}
                            {paymentModeChoice === 'CORPORATE' && (
                              <div style={{ padding: '14px', border: '1px solid #e5e7eb', borderRadius: '10px', display: 'flex', flexDirection: 'column', gap: '12px', background: '#fff' }}>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                  <label style={{ fontSize: '12px', fontWeight: 600, color: '#111827' }}>Approved corporate account</label>
                                  <select
                                    value={selectedCorpId}
                                    onChange={(e) => setSelectedCorpId(e.target.value)}
                                    style={{ height: '38px', padding: '0 10px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '13px', background: '#fff' }}
                                  >
                                    <option value="">Select the company…</option>
                                    {corpDirectory.map((c) => (
                                      <option key={c.id} value={c.id}>
                                        {c.name} · available {formatINR(Number(c.available_credit || 0))}
                                      </option>
                                    ))}
                                  </select>
                                  {corpDirectory.length === 0 && (
                                    <span style={{ fontSize: '11px', color: '#b45309' }}>No active corporate accounts in Billing. The patient pays at the counter.</span>
                                  )}
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                  <label style={{ fontSize: '11px', fontWeight: 600, color: '#4b5563' }}>Employee ID <span style={{ color: '#dc2626' }}>*</span></label>
                                  <input
                                    value={corpBadgeId}
                                    onChange={(e) => setCorpBadgeId(e.target.value)}
                                    placeholder="As on the employee card"
                                    style={{ height: '36px', padding: '0 10px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '12px', fontFamily: MONO_FONT }}
                                  />
                                </div>
                                <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#f0fdf4', border: '1px solid #bbf7d0', fontSize: '12px', color: '#166534' }}>
                                  {formatINR(billableTotal)} goes on the company's account. It is refused if the account is inactive, expired or over its credit limit.
                                </div>
                              </div>
                            )}

                            {/* SUB-PANEL 6: IPD RUNNING BILL */}
                            {paymentModeChoice === 'IPD_RUNNING_BILL' && (
                              <div style={{ padding: '14px', border: '1px solid #e5e7eb', borderRadius: '10px', display: 'flex', flexDirection: 'column', gap: '12px', background: '#fff' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>
                                    Inpatient Admission Ledger
                                  </span>
                                  <span style={{ fontSize: '11px', fontWeight: 600, color: '#0369a1', background: '#f0f9ff', padding: '2px 8px', borderRadius: '4px' }}>
                                    {ipdAdmissionStatus?.ward || 'ICU'} · {ipdAdmissionStatus?.bed || 'Bed 04'}
                                  </span>
                                </div>

                                {/* Deposit Gauge */}
                                <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                                    <span style={{ color: '#64748b' }}>Advance Deposit Balance</span>
                                    <span style={{ fontWeight: 600, color: '#0f172a' }}>
                                      {formatINR(ipdAdmissionStatus?.advance_deposit_total || 25000)}
                                    </span>
                                  </div>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                                    <span style={{ color: '#64748b' }}>Cumulative IPD Bill</span>
                                    <span style={{ fontWeight: 600, color: '#0f172a' }}>
                                      {formatINR(ipdAdmissionStatus?.cumulative_bill || 19400)}
                                    </span>
                                  </div>

                                  {/* Progress bar */}
                                  <div style={{ width: '100%', height: '6px', background: '#e2e8f0', borderRadius: '3px', overflow: 'hidden', marginTop: '2px' }}>
                                    <div
                                      style={{
                                        width: `${Math.min(100, ipdAdmissionStatus?.deposit_utilization_pct || 77.6)}%`,
                                        height: '100%',
                                        background: (ipdAdmissionStatus?.deposit_utilization_pct || 77.6) >= 80 ? '#f59e0b' : '#2563eb',
                                      }}
                                    />
                                  </div>
                                  <div style={{ fontSize: '11px', color: '#64748b', textAlign: 'right' }}>
                                    Deposit Utilization: {ipdAdmissionStatus?.deposit_utilization_pct || 77.6}%
                                  </div>
                                </div>

                                {(ipdAdmissionStatus?.threshold_warning || (ipdAdmissionStatus?.deposit_utilization_pct || 77.6) >= 80) && (
                                  <div style={{ padding: '8px 10px', borderRadius: '6px', background: '#fffbeb', border: '1px solid #fde68a', display: 'flex', gap: '8px', alignItems: 'center' }}>
                                    <TriangleAlert size={14} color="#b45309" />
                                    <span style={{ fontSize: '11px', color: '#92400e', fontWeight: 600 }}>
                                      Deposit balance utilization near 80% threshold — alert billing cashier.
                                    </span>
                                  </div>
                                )}

                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '12px', color: '#0369a1' }}>
                                  <Check size={14} color="#0369a1" />
                                  <span>Nurse MAR sync: Medication status will flip to READY_TO_ADMINISTER upon dispense.</span>
                                </div>
                              </div>
                            )}

                            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '12px', color: '#6b7280' }}>
                              <Info size={14} />
                              <span>Strict Read-Only Handoff Invariant: Pharmacy charge reaches Billing ledger on dispense (Step 7), not before.</span>
                            </div>
                          </div>
                        )}
    </>
  );
};
