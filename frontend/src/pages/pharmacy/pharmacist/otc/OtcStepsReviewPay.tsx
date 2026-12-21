// Pharmacy · OTC sale · OtcStepsReviewPay (split from NewOTCSalePage.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Check, CheckCircle2, TriangleAlert, QrCode, CreditCard, Banknote, ShieldCheck, RefreshCw } from 'lucide-react';
import { isClientCopy } from '../../../../components/onboarding/useHospitalBrand';
import type { OtcSale } from './useOtcSale';
import { MONO_FONT, formatINR } from './otcShared';

export const OtcStepReview: React.FC<{ w: OtcSale }> = ({ w }) => {
  const { currentStep, customerName, customerPhone, hasRestrictedItems, isCompliancePassed, prescriberName, prescriberRegNo, restrictedItems, rxConfirmed, rxNumber, setCurrentStep, setPrescriberName, setPrescriberRegNo, setRxConfirmed, setRxNumber } = w;
  return (
    <>
      {currentStep === 3 && (
          <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '28px', maxWidth: '800px', margin: '0 auto' }}>
            <div style={{ marginBottom: '24px' }}>
              <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
                Step 3: Statutory Compliance Verification
              </h2>
              <p style={{ fontSize: '13px', color: '#64748b', marginTop: '4px' }}>
                Verify statutory schedule classification under the Drugs and Cosmetics Act &amp; hospital counter limits
              </p>
            </div>

            {/* Check Status Card */}
            {!hasRestrictedItems ? (
              <div style={{ display: 'flex', gap: '14px', padding: '16px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', marginBottom: '24px' }}>
                <CheckCircle2 size={24} color="#16a34a" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#15803d' }}>
                    Statutory Schedule Check: PASSED
                  </div>
                  <div style={{ fontSize: '13px', color: '#166534', marginTop: '4px' }}>
                    All items in this cart are classified as OTC / General Sales. They are legally approved for sale over the counter without requiring a medical practitioner prescription.
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: '14px', padding: '16px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '10px', marginBottom: '24px' }}>
                <TriangleAlert size={24} color="#b45309" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#b45309' }}>
                    Restricted Schedule Items Detected in Cart ({restrictedItems.length})
                  </div>
                  <div style={{ fontSize: '13px', color: '#92400e', marginTop: '4px' }}>
                    The following items are Schedule H/H1 drugs:
                  </div>
                  <ul style={{ margin: '8px 0 0', paddingLeft: '20px', fontSize: '13px', color: '#92400e' }}>
                    {restrictedItems.map((r) => (
                      <li key={r.medicine_id}>
                        {r.name} (Schedule {r.schedule})
                      </li>
                    ))}
                  </ul>
                  <div style={{ fontSize: '12px', color: '#b45309', marginTop: '6px', fontWeight: 600 }}>
                    As per pharmacy regulations, you must record prescriber details and verify the physical prescription before dispensing.
                  </div>
                </div>
              </div>
            )}

            {/* If Restricted, Show Prescriber Capture Form */}
            {hasRestrictedItems && (
              <div style={{ padding: '20px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '24px' }}>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', marginBottom: '14px' }}>
                  Doctor Prescription Verification Details
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '14px', marginBottom: '14px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
                      Prescription Number <span style={{ color: '#dc2626' }}>*</span>
                    </label>
                    <input
                      value={rxNumber}
                      onChange={(e) => setRxNumber(e.target.value)}
                      placeholder="e.g. RX-2610-8812"
                      style={{ width: '100%', height: '38px', padding: '0 10px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
                      Prescribing Doctor Name <span style={{ color: '#dc2626' }}>*</span>
                    </label>
                    <input
                      value={prescriberName}
                      onChange={(e) => setPrescriberName(e.target.value)}
                      placeholder="e.g. the prescribing doctor's name"
                      style={{ width: '100%', height: '38px', padding: '0 10px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
                      Medical Reg / License No.
                    </label>
                    <input
                      value={prescriberRegNo}
                      onChange={(e) => setPrescriberRegNo(e.target.value)}
                      placeholder="e.g. KMC 48211"
                      style={{ width: '100%', height: '38px', padding: '0 10px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px' }}
                    />
                  </div>
                </div>

                <label
                  onClick={() => setRxConfirmed(!rxConfirmed)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '12px',
                    borderRadius: '8px',
                    border: `1.5px solid ${rxConfirmed ? '#2563eb' : '#cbd5e1'}`,
                    background: rxConfirmed ? '#eff6ff' : '#fff',
                    cursor: 'pointer',
                  }}
                >
                  <span
                    style={{
                      width: '18px',
                      height: '18px',
                      borderRadius: '4px',
                      border: `1.5px solid ${rxConfirmed ? '#2563eb' : '#cbd5e1'}`,
                      background: rxConfirmed ? '#2563eb' : '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {rxConfirmed && <Check size={14} color="#fff" strokeWidth={3} className="hms-tick" />}
                  </span>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>
                    I confirm that I have physically verified the original valid doctor prescription and sighted proper medical credentials.
                  </span>
                </label>
              </div>
            )}

            {/* Checklist of hospital counter standards */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '24px' }}>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Counter Operational Checks:
              </div>
              {[
                { t: 'Batch Expiry Compliance', d: 'All items picked from active, unexpired batches (FEFO compliant)' },
                { t: 'Counter Unit Quantity Limits', d: 'Dispensation quantities adhere to maximum hospital outpatient limits' },
                { t: 'Customer Identification Verified', d: `${customerName} (+91 ${customerPhone || 'N/A'}) recorded in hospital register` },
              ].map((c, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#334155' }}>
                  <CheckCircle2 size={16} color="#16a34a" />
                  <span>
                    <strong>{c.t}:</strong> {c.d}
                  </span>
                </div>
              ))}
            </div>

            {/* Nav buttons */}
            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #e2e8f0', paddingTop: '20px' }}>
              <button
                type="button"
                onClick={() => setCurrentStep(2)}
                style={{ height: '40px', padding: '0 16px', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
              >
                ← Back to Cart
              </button>
              <button
                type="button"
                disabled={!isCompliancePassed}
                onClick={() => setCurrentStep(4)}
                style={{
                  height: '40px',
                  padding: '0 24px',
                  borderRadius: '10px',
                  background: isCompliancePassed ? '#2563eb' : '#cbd5e1',
                  color: '#fff',
                  border: 'none',
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: isCompliancePassed ? 'pointer' : 'not-allowed',
                }}
              >
                {isCompliancePassed ? 'Proceed to Payment →' : 'Verify Prescription Details to Proceed'}
              </button>
            </div>
          </div>
        )}
    </>
  );
};

export const OtcStepPayment: React.FC<{ w: OtcSale }> = ({ w }) => {
  const { cartTotals, cashTendered, changeDue, currentStep, discApproverId, discApproverPassword, discPolicy, discountNeeds, discountReason, eligibleApprovers, handleExecuteSale, isProcessingPayment, maxDiscount, paymentMode, paymentReference, setCashTendered, setCurrentStep, setDiscApproverId, setDiscApproverPassword, setDiscountReason, setPaymentMode, setPaymentReference } = w;
  return (
    <>
      {currentStep === 4 && (
          <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '28px', maxWidth: '800px', margin: '0 auto' }}>
            <div style={{ marginBottom: '24px' }}>
              <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
                Step 4: Counter Payment &amp; Settlement
              </h2>
              <p style={{ fontSize: '13px', color: '#64748b', marginTop: '4px' }}>
                Select customer payment mode and process instant counter billing receipt
              </p>
            </div>

            {/* Net Amount Banner */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '24px' }}>
              <div>
                <span style={{ fontSize: '13px', color: '#64748b' }}>Total Sale Amount Due</span>
                <div style={{ fontSize: '24px', fontWeight: 800, color: '#0f172a' }}>
                  {formatINR(cartTotals.netTotal)}
                </div>
              </div>
              <span style={{ fontSize: '12px', fontWeight: 600, color: '#16a34a', background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '4px 10px', borderRadius: '6px' }}>
                {cartTotals.totalUnits} items in counter cart
              </span>
            </div>

            {/* Payment Method Selector */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px', marginBottom: '24px' }}>
              {[
                { mode: 'CASH', label: 'Cash Tender', icon: Banknote, sub: 'Physical Currency' },
                { mode: 'CARD', label: 'Credit / Debit Card', icon: CreditCard, sub: 'POS EDC Machine' },
                { mode: 'UPI', label: 'UPI QR Scan', icon: QrCode, sub: 'Instant Online Pay' },
              ].map((m) => {
                const isSelected = paymentMode === m.mode;
                const Icon = m.icon;
                return (
                  <button
                    key={m.mode}
                    type="button"
                    onClick={() => setPaymentMode(m.mode as any)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      padding: '14px',
                      borderRadius: '10px',
                      border: `2px solid ${isSelected ? '#2563eb' : '#e2e8f0'}`,
                      background: isSelected ? '#eff6ff' : '#fff',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <Icon size={24} color={isSelected ? '#2563eb' : '#64748b'} />
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: isSelected ? '#1d4ed8' : '#0f172a' }}>{m.label}</div>
                      <div style={{ fontSize: '11px', color: '#64748b' }}>{m.sub}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* CASH SUB-PANEL */}
            {paymentMode === 'CASH' && (
              <div style={{ padding: '20px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '24px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <label style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>Cash Received from Customer</label>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    {[
                      { label: 'Exact', amt: cartTotals.netTotal },
                      { label: '+₹50', amt: Math.ceil(cartTotals.netTotal / 50) * 50 },
                      { label: '+₹100', amt: Math.ceil(cartTotals.netTotal / 100) * 100 },
                      { label: '+₹500', amt: Math.ceil(cartTotals.netTotal / 500) * 500 },
                    ].map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() => setCashTendered(String(chip.amt))}
                        style={{
                          fontSize: '12px',
                          fontWeight: 600,
                          padding: '2px 8px',
                          borderRadius: '4px',
                          border: '1px solid #cbd5e1',
                          background: '#fff',
                          cursor: 'pointer',
                        }}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                </div>

                <input
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                  placeholder={String(cartTotals.netTotal)}
                  style={{ width: '100%', height: '42px', padding: '0 12px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '16px', fontWeight: 700, fontFamily: MONO_FONT }}
                />

                {Number(cashTendered || cartTotals.netTotal) >= cartTotals.netTotal ? (
                  <div style={{ marginTop: '12px', padding: '12px 16px', borderRadius: '8px', background: '#f0fdf4', border: '1px solid #bbf7d0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '14px', fontWeight: 600, color: '#15803d' }}>Change Due to Customer:</span>
                    <span style={{ fontSize: '18px', fontWeight: 800, color: '#15803d' }}>{formatINR(changeDue)}</span>
                  </div>
                ) : (
                  <div style={{ marginTop: '12px', padding: '10px 14px', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', fontSize: '13px', color: '#dc2626', fontWeight: 600 }}>
                    Cash tendered is short by {formatINR(cartTotals.netTotal - Number(cashTendered))}
                  </div>
                )}
              </div>
            )}

            {/* CARD SUB-PANEL */}
            {paymentMode === 'CARD' && (
              <div style={{ padding: '20px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '24px' }}>
                <div style={{ fontSize: '13px', color: '#64748b', marginBottom: '8px' }}>
                  Swipe/Dip card on EDC Terminal (HDFC POS Counter 2). Enter Authorization Approval Code:
                </div>
                <input
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="POS Auth Approval Code (e.g. POS-88421)"
                  style={{ width: '100%', height: '42px', padding: '0 12px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px', fontFamily: MONO_FONT }}
                />
              </div>
            )}

            {/* UPI SUB-PANEL */}
            {paymentMode === 'UPI' && (
              <div style={{ padding: '20px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '24px', display: 'flex', gap: '20px', alignItems: 'center' }}>
                <div style={{ width: '120px', height: '120px', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '8px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                  <QrCode size={80} color="#0f172a" />
                  <span style={{ fontSize: '9px', fontWeight: 700, color: '#2563eb', marginTop: '2px' }}>UPI SCAN &amp; PAY</span>
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '13px', color: '#64748b' }}>Customer scans Dynamic QR with GPay, PhonePe, Paytm:</div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', fontFamily: MONO_FONT, margin: '4px 0 10px' }}>
                    {isClientCopy() ? "Use this counter's own UPI QR" : 'northhospital.pharma@icici'}
                  </div>
                  <input
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    placeholder="Enter UPI UTR / Transaction ID (e.g. 2610-8849)"
                    style={{ width: '100%', height: '38px', padding: '0 10px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', fontFamily: MONO_FONT }}
                  />
                </div>
              </div>
            )}

            {/* Invariant guarantee notice */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#64748b', marginBottom: '24px' }}>
              <ShieldCheck size={16} color="#16a34a" />
              <span>Strict Inventory Invariant: Medicine stock reduces by FEFO only when sale completes in next step.</span>
            </div>

            {maxDiscount > 0 && (
              <div style={{ padding: '14px', border: '1px solid #fde68a', background: '#fffbeb', borderRadius: '10px', display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: 600, color: '#92400e' }}>
                  Discount up to {maxDiscount}% ·{' '}
                  {discountNeeds === 'PHARMACIST' ? 'within your limit' : discountNeeds === 'PHARMACY_ADMIN' ? 'needs a pharmacy admin' : 'needs a hospital admin'}
                  {discPolicy ? ` (you: up to ${discPolicy.pharmacist_limit}%, pharmacy admin: up to ${discPolicy.pharmacy_admin_limit}%)` : ''}
                </div>
                <input value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} placeholder="Reason for the discount (required)"
                  style={{ height: '36px', padding: '0 10px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '13px' }} />
                {discountNeeds !== 'PHARMACIST' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <select value={discApproverId} onChange={(e) => setDiscApproverId(e.target.value)}
                      style={{ height: '36px', padding: '0 8px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '13px', background: '#fff' }}>
                      <option value="">Approver…</option>
                      {eligibleApprovers.map((a) => (
                        <option key={a.id} value={a.id}>{a.name} · {a.tier === 'HOSPITAL_ADMIN' ? 'Hospital admin' : 'Pharmacy admin'}</option>
                      ))}
                    </select>
                    <input type="password" value={discApproverPassword} onChange={(e) => setDiscApproverPassword(e.target.value)} autoComplete="off"
                      placeholder="Approver enters their password"
                      style={{ height: '36px', padding: '0 10px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '13px' }} />
                  </div>
                )}
                <div style={{ fontSize: '11px', color: '#92400e' }}>A price below cost always needs a hospital admin. Every discount is recorded with its reason and approver.</div>
              </div>
            )}

            {/* Nav buttons */}
            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #e2e8f0', paddingTop: '20px' }}>
              <button
                type="button"
                onClick={() => setCurrentStep(3)}
                style={{ height: '40px', padding: '0 16px', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
              >
                ← Back to Compliance
              </button>
              <button
                type="button"
                disabled={isProcessingPayment}
                onClick={handleExecuteSale}
                style={{
                  height: '40px',
                  padding: '0 28px',
                  borderRadius: '10px',
                  background: '#16a34a',
                  color: '#fff',
                  border: 'none',
                  fontSize: '14px',
                  fontWeight: 700,
                  cursor: isProcessingPayment ? 'wait' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                {isProcessingPayment ? <RefreshCw size={16} className="animate-spin" /> : <CheckCircle2 size={18} />}
                Complete Sale &amp; Generate Invoice
              </button>
            </div>
          </div>
        )}
    </>
  );
};
