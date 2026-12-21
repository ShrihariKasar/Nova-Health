// Pharmacy · OTC sale · OtcStepDone (split from NewOTCSalePage.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { CheckCircle2, Plus, Printer, MessageCircle, Phone } from 'lucide-react';
import { brandName, isClientCopy } from '../../../../components/onboarding/useHospitalBrand';
import type { OtcSale } from './useOtcSale';
import { printReceiptOnly, MONO_FONT, formatINR } from './otcShared';

export const OtcStepDone: React.FC<{ w: OtcSale }> = ({ w }) => {
  const { cart, cartTotals, completedSale, currentStep, embedded, handleSendWhatsApp, navigate, onClose, pharmacistName, resetForNewSale } = w;
  return (
    <>
      {currentStep === 5 && completedSale && (
          <div style={{ maxWidth: '780px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Top Success Banner */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <CheckCircle2 size={24} color="#16a34a" />
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 700, color: '#15803d' }}>
                    Sale Completed Successfully · Invoice #{completedSale.sale_number}
                  </div>
                  <div style={{ fontSize: '12px', color: '#166534' }}>
                    FEFO inventory decremented atomically · Cashier shift ledger updated
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => (isClientCopy() ? printReceiptOnly() : window.print())}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    height: '40px',
                    padding: '0 12px',
                    borderRadius: '10px',
                    border: '1px solid #cbd5e1',
                    background: '#fff',
                    color: '#0f172a',
                    fontSize: '14px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <Printer size={15} /> Print Receipt
                </button>
                <button
                  type="button"
                  onClick={handleSendWhatsApp}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    height: '40px',
                    padding: '0 12px',
                    borderRadius: '10px',
                    border: '1px solid #16a34a',
                    background: '#16a34a',
                    color: '#fff',
                    fontSize: '14px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <MessageCircle size={15} /> WhatsApp
                </button>
              </div>
            </div>

            {/* Printable Tax Invoice Slip (Hospital Standard) */}
            <div
              id="printable-receipt"
              style={{
                background: '#fff',
                border: '1px solid #cbd5e1',
                borderRadius: '10px',
                padding: '28px',
                boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)',
              }}
            >
              {/* Receipt Header */}
              <div style={{ textAlign: 'center', borderBottom: '1px dashed #94a3b8', paddingBottom: '16px', marginBottom: '16px' }}>
                <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a', margin: '0 0 2px' }}>{brandName('North Hospital').toUpperCase()}</h3>
                <div style={{ fontSize: '12px', color: '#475569' }}>{isClientCopy() ? 'Pharmacy' : 'Outpatient Department Pharmacy · Ground Floor Counter 2'}</div>
                {!isClientCopy() && (
                <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                  DL No: KA-BLR-PH-2026-8812 · GSTIN: 29AAAAA0000A1Z5 · Tel: +91 80 4412 8800
                </div>
                )}
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a', marginTop: '6px' }}>
                  TAX INVOICE / CASH BILL
                </div>
              </div>

              {/* Meta Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '12px', marginBottom: '16px', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
                <div>
                  <span style={{ color: '#64748b' }}>Invoice No: </span>
                  <strong style={{ fontFamily: MONO_FONT }}>{completedSale.sale_number}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748b' }}>Date &amp; Time: </span>
                  <strong>{new Date().toLocaleString('en-IN')}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748b' }}>Customer Name: </span>
                  <strong>{completedSale.customer_name}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748b' }}>Phone: </span>
                  <span style={{ fontFamily: MONO_FONT }}>{completedSale.customer_phone || 'N/A'}</span>
                </div>
                <div>
                  <span style={{ color: '#64748b' }}>Payment Mode: </span>
                  <strong>{completedSale.payment_mode}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748b' }}>Pharmacist: </span>
                  <strong>{pharmacistName}</strong>
                </div>
              </div>

              {/* Line Items Table */}
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', marginBottom: '16px' }}>
                <thead>
                  <tr style={{ borderBottom: '1.5px solid #cbd5e1', textAlign: 'left', color: '#475569' }}>
                    <th style={{ padding: '6px 4px' }}>Item Description</th>
                    <th style={{ padding: '6px 4px', textAlign: 'center' }}>Qty</th>
                    <th style={{ padding: '6px 4px', textAlign: 'right' }}>Rate (₹)</th>
                    <th style={{ padding: '6px 4px', textAlign: 'right' }}>Amount (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {cart.map((item, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '6px 4px' }}>
                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{item.name}</div>
                        <div style={{ fontSize: '10px', color: '#64748b' }}>{item.generic_name}</div>
                      </td>
                      <td style={{ padding: '6px 4px', textAlign: 'center', fontFamily: MONO_FONT }}>{item.quantity}</td>
                      <td style={{ padding: '6px 4px', textAlign: 'right', fontFamily: MONO_FONT }}>{Number(item.unit_price).toFixed(2)}</td>
                      <td style={{ padding: '6px 4px', textAlign: 'right', fontWeight: 600, fontFamily: MONO_FONT }}>{Number(item.line_total).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Bill Totals */}
              <div style={{ borderTop: '1.5px solid #cbd5e1', paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#64748b' }}>Subtotal:</span>
                  <span style={{ fontFamily: MONO_FONT }}>{formatINR(cartTotals.grossSubtotal)}</span>
                </div>
                {cartTotals.totalDiscount > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#16a34a' }}>
                    <span>Discount:</span>
                    <span style={{ fontFamily: MONO_FONT }}>- {formatINR(cartTotals.totalDiscount)}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b' }}>
                  <span>CGST 6% + SGST 6% (Inclusive):</span>
                  <span style={{ fontFamily: MONO_FONT }}>{formatINR(cartTotals.gstIncluded)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '15px', fontWeight: 800, color: '#0f172a', paddingTop: '6px', borderTop: '1px dashed #cbd5e1' }}>
                  <span>Grand Total:</span>
                  <span>{formatINR(cartTotals.netTotal)}</span>
                </div>
              </div>

              {/* Receipt Footer */}
              <div style={{ textAlign: 'center', marginTop: '20px', paddingTop: '12px', borderTop: '1px dashed #94a3b8', fontSize: '11px', color: '#64748b' }}>
                <div>Thank you for choosing {brandName('North Hospital')} Pharmacy.</div>
                <div>Goods once sold can only be returned within 48 hours with original receipt and intact packaging.</div>
              </div>
            </div>

            {/* Bottom Actions */}
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '10px' }}>
              <button
                type="button"
                onClick={resetForNewSale}
                style={{
                  height: '40px',
                  padding: '0 20px',
                  borderRadius: '10px',
                  background: '#2563eb',
                  color: '#fff',
                  border: 'none',
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Plus size={16} /> Start Next OTC Sale
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onClose) onClose();
                  else navigate('/pharmacy/opd');
                }}
                style={{
                  height: '40px',
                  padding: '0 20px',
                  borderRadius: '10px',
                  border: '1px solid #cbd5e1',
                  background: '#fff',
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {embedded ? 'Back to OTC Sales List' : 'Return to OPD Dispensing Queue'}
              </button>
            </div>
          </div>
        )}
    </>
  );
};
