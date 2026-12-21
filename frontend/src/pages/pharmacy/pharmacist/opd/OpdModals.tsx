// Pharmacy · OPD counter · OpdModals (split from OPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { TriangleAlert, Receipt, Printer, X } from 'lucide-react';
import { pharmacyOpdService } from '../../../../services/pharmacyOpdService';
import { brandName } from '../../../../components/onboarding/useHospitalBrand';
import { denominationPayload, denominationTotal, PICKUP_THRESHOLD_PERCENT } from '../../../billing/executive/cashierMath';
import type { OpdWorkspace } from './useOpdWorkspace';
import { NoteCount, B, formatINR, MONO_FONT } from './opdShared';
import { HmsButton, HmsModal } from '../../../../components/hms';
import { T } from '../../../../styles/tokens';
import { billLines, printPharmacyBill } from '../pharmacyBill';
import { ExpiryPill } from './OpdItemsV2';

export const OpdAllergyOverrideModal: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { allergyModalOpen, handleAllergyOverrideConfirm, overrideReason, overrideRemarks, setAllergyModalOpen, setOverrideReason, setOverrideRemarks } = w;
  return (
    <>
      {allergyModalOpen && (
        <div className="hms-backdrop"
          onClick={() => setAllergyModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17,24,39,0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100,
            padding: '24px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '480px',
              maxWidth: '100%',
              background: '#fff',
              borderRadius: '12px',
              boxShadow: '0 20px 40px rgba(17,24,39,0.18)',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: '20px 24px', borderBottom: '1px solid #f3f4f6' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 600, color: '#111827' }}>Override allergy warning</h3>
              <p style={{ fontSize: '13px', color: '#4b5563', marginTop: '4px' }}>
                Document justification for dispensing despite registered allergen conflict
              </p>
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', gap: '10px', padding: '12px', borderRadius: '10px', background: '#fef2f2', border: '1px solid #fecaca' }}>
                <TriangleAlert size={18} color="#dc2626" />
                <span style={{ fontSize: '13px', color: '#4b5563' }}>
                  Patient has documented reaction on file. Overriding requires clinical justification and pharmacist sign-off.
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>
                  Override reason <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <select
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  style={{ height: '40px', padding: '0 10px', border: '1px solid #e5e7eb', borderRadius: '10px', fontSize: '13px', background: '#fff' }}
                >
                  <option value="">Select reason</option>
                  <option value="Previously tolerated this drug without reaction">Previously tolerated this drug without reaction</option>
                  <option value="Intolerance on record, not true allergy">Intolerance on record, not true allergy</option>
                  <option value="Prescriber confirmed benefit outweighs risk">Prescriber confirmed benefit outweighs risk</option>
                  <option value="Other — see remarks">Other — see remarks</option>
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>
                  Audit remarks <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <textarea
                  value={overrideRemarks}
                  onChange={(e) => setOverrideRemarks(e.target.value)}
                  rows={3}
                  placeholder="Who confirmed, when, and what monitoring was advised"
                  style={{ padding: '10px 12px', border: '1px solid #e5e7eb', borderRadius: '10px', fontSize: '13px', outline: 'none', resize: 'vertical' }}
                />
              </div>
              <div style={{ fontSize: '12px', color: '#6b7280' }}>
                Logged to the audit trail with your ID, time and reason. The prescribing doctor is notified.
              </div>
            </div>
            <div style={{ padding: '16px 24px', borderTop: '1px solid #e5e7eb', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                onClick={() => setAllergyModalOpen(false)}
                style={{ height: '40px', padding: '0 16px', borderRadius: '10px', background: '#fff', color: '#111827', border: '1px solid #d1d5db', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                onClick={handleAllergyOverrideConfirm}
                style={{ height: '40px', padding: '0 16px', borderRadius: '10px', background: '#dc2626', color: '#fff', border: '1px solid #dc2626', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
              >
                Log override &amp; continue
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

/* new look (section 21, P3): the bill — what was given, how it was paid — and a print of the bill alone */
const RECEIPT_TITLE: Record<string, string> = {
  TAX_INVOICE_RECEIPT: 'Tax invoice & receipt',
  RECEPTION_TOKEN_SLIP: 'Reception billing token',
  TPA_DISPENSE_CERTIFICATE: 'TPA cashless dispense certificate',
  B2B_CORPORATE_VOUCHER: 'Corporate healthcare voucher',
  CREDIT_AUTHORIZATION_SLIP: 'Hospital credit authorisation slip',
  IPD_WARD_ISSUE_SLIP: 'Ward medicine issue slip',
};
const receiptNumber = (rd: any, orderNumber = '') =>
  rd.invoice_number || rd.token_slip_number || rd.preauth_code || rd.voucher_number || orderNumber;
const receiptRows = (rd: any): [string, string][] => {
  const m = (n: unknown) => formatINR(Number(n || 0));
  switch (rd.type) {
    case 'TAX_INVOICE_RECEIPT': return [['Paid by', rd.tender_mode || '—'], ['Amount tendered', m(rd.amount_tendered)], ['Change returned', m(rd.change_due)]];
    case 'RECEPTION_TOKEN_SLIP': return [['Pay at reception', m(rd.amount_due)], ['Hand over', rd.handover_policy === 'PRE_PAID' ? 'After payment (held at counter)' : 'Now, pay later']];
    case 'TPA_DISPENSE_CERTIFICATE': return [['TPA / insurer', rd.tpa_name || '—'], ['Policy / pre-auth', `${rd.policy_number || '—'} / ${rd.preauth_code || '—'}`], ['Cashless claim', m(rd.admissible_claim)], ['Co-pay collected', m(rd.patient_copay)]];
    case 'B2B_CORPORATE_VOUCHER': return [['Corporate', rd.corporate_name || '—'], ['Employee ID', rd.employee_badge_id || '—'], ['Tariff discount', `- ${m(rd.discount_amount)}`], ['Billed to corporate', m(rd.net_amount)]];
    case 'CREDIT_AUTHORIZATION_SLIP': return [['Credit account', rd.account_name || '—'], ['Authorised by', rd.authorizer_name || '—'], ['Reason', rd.justification_note || '—'], ['Authorised charge', m(rd.amount)]];
    case 'IPD_WARD_ISSUE_SLIP': return [['Ward & bed', rd.ward_and_bed || '—'], ['Added to running bill', m(rd.amount_added_to_folio)], ['MAR', rd.mar_status || '—']];
    default: return [];
  }
};

const OpdBillModalV2: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeOrder, completedReceiptData: rd, displayName, receiptOrder, setReceiptModalOpen, showNotice } = w;
  const order = receiptOrder || activeOrder;
  const given = (order?.items || []).filter((it) => Number(it.dispensed_quantity) > 0);
  const lines = billLines(given);
  const total = lines.reduce((s, l) => s + l.amount, 0);
  const title = RECEIPT_TITLE[rd.type] || 'Pharmacy bill';
  const number = receiptNumber(rd, order?.order_number);
  const when = rd.timestamp || new Date().toLocaleString('en-IN');
  const pharmacist = rd.pharmacist_name || order?.dispensed_by_name || displayName;
  const rows = receiptRows(rd);
  const print = () => {
    const ok = printPharmacyBill({
      hospital: brandName('North Hospital'), title, number, when,
      patient: order?.patient_name || '', uhid: order?.patient_uhid || '', doctor: order?.doctor_name || '', pharmacist,
      lines, payment: rows,
    });
    if (!ok) showNotice('The browser blocked the print window. Allow pop-ups for this site, then press Print bill again.', 'error');
  };
  const cell: React.CSSProperties = { padding: '6px 8px', borderBottom: `1px solid ${T.divider}`, verticalAlign: 'top' };
  return (
    <HmsModal title={title} description={`${number} · ${when}`} onClose={() => setReceiptModalOpen(false)} width={640}
      footer={<>
        <HmsButton icon={Printer} onClick={print}>Print bill</HmsButton>
        <HmsButton variant="primary" onClick={() => setReceiptModalOpen(false)}>Done</HmsButton>
      </>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '14px' }}>
        <div>
          <div style={{ fontWeight: 700, color: T.text }}>{order?.patient_name}</div>
          <div style={{ fontSize: '13px', color: T['text-secondary'] }}><span style={{ fontFamily: MONO_FONT }}>{order?.patient_uhid}</span> · {order?.doctor_name}</div>
        </div>
        <div style={{ border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], overflow: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', color: T.text }}>
            <caption style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Medicines given</caption>
            <thead>
              <tr style={{ background: T['surface-subtle'], fontSize: '12px', color: T.label, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                <th scope="col" style={{ ...cell, textAlign: 'left' }}>Medicine</th>
                <th scope="col" style={{ ...cell, textAlign: 'left' }}>Batch · expiry</th>
                <th scope="col" style={{ ...cell, textAlign: 'right' }}>Qty</th>
                <th scope="col" style={{ ...cell, textAlign: 'right' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {given.length === 0 && <tr><td colSpan={4} style={{ ...cell, color: T['text-secondary'] }}>No medicines given on this bill.</td></tr>}
              {given.map((it, i) => (
                <tr key={it.id}>
                  <td style={cell}>{it.medicine_name}</td>
                  <td style={cell}>
                    <div style={{ fontFamily: MONO_FONT, fontSize: '12px' }}>{it.batch_number || '—'}</div>
                    <ExpiryPill expiry={it.expiry_date} />
                  </td>
                  <td style={{ ...cell, textAlign: 'right', fontFamily: MONO_FONT }}>{lines[i].qty}</td>
                  <td style={{ ...cell, textAlign: 'right', fontFamily: MONO_FONT }}>{formatINR(lines[i].amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td colSpan={3} style={{ ...cell, fontWeight: 700, borderBottom: 'none' }}>Total</td><td style={{ ...cell, textAlign: 'right', fontWeight: 700, fontFamily: MONO_FONT, borderBottom: 'none' }}>{formatINR(total)}</td></tr>
            </tfoot>
          </table>
        </div>
        {rows.length > 0 && (
          <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 16px' }}>
            {rows.map(([k, v]) => (
              <React.Fragment key={k}>
                <dt style={{ color: T['text-secondary'] }}>{k}</dt>
                <dd style={{ margin: 0, textAlign: 'right', fontWeight: 600 }}>{v}</dd>
              </React.Fragment>
            ))}
          </dl>
        )}
        <div style={{ fontSize: '13px', color: T['text-secondary'] }}>Pharmacist: {pharmacist}</div>
      </div>
    </HmsModal>
  );
};

export const OpdReceiptModal: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeOrder, completedReceiptData, displayName, receiptModalOpen, setReceiptModalOpen } = w;
  if (w.v2 && receiptModalOpen && completedReceiptData) return <OpdBillModalV2 w={w} />;
  return (
    <>
      {receiptModalOpen && completedReceiptData && (
        <div className="hms-backdrop"
          onClick={() => setReceiptModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17,24,39,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100,
            padding: '24px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '540px',
              maxWidth: '100%',
              background: '#fff',
              borderRadius: '12px',
              boxShadow: '0 20px 40px rgba(17,24,39,0.2)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              maxHeight: '90vh',
            }}
          >
            {/* Header */}
            <div style={{ padding: '20px 24px', background: '#0f172a', color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontSize: '11px', letterSpacing: '0.08em', color: '#94a3b8', fontWeight: 600 }}>{brandName('North Hospital HMS').toUpperCase()} · PHARMACY</div>
                <h3 style={{ fontSize: '17px', fontWeight: 700, color: '#fff', marginTop: '4px' }}>
                  {completedReceiptData.type === 'TAX_INVOICE_RECEIPT' && 'Official Tax Invoice & Cash Receipt'}
                  {completedReceiptData.type === 'RECEPTION_TOKEN_SLIP' && 'Central Reception Billing Token Slip'}
                  {completedReceiptData.type === 'TPA_DISPENSE_CERTIFICATE' && 'TPA Cashless Dispense Certificate'}
                  {completedReceiptData.type === 'B2B_CORPORATE_VOUCHER' && 'Empanelled Corporate Healthcare Voucher'}
                  {completedReceiptData.type === 'CREDIT_AUTHORIZATION_SLIP' && 'Hospital Credit Line Authorization Slip'}
                  {completedReceiptData.type === 'IPD_WARD_ISSUE_SLIP' && 'Inpatient Ward Medicine Issue & MAR Slip'}
                </h3>
              </div>
              <button
                onClick={() => setReceiptModalOpen(false)}
                style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 0 }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Receipt Body */}
            <div style={{ padding: '20px 24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '13px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '12px', borderBottom: '1px dashed #e2e8f0' }}>
                <div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>Patient UHID &amp; Name</div>
                  <div style={{ fontWeight: 600, color: '#0f172a' }}>{activeOrder?.patient_uhid} · {activeOrder?.patient_name}</div>
                  <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>Doctor: {activeOrder?.doctor_name}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>Dispense Timestamp</div>
                  <div style={{ fontWeight: 600, color: '#0f172a', fontFamily: MONO_FONT }}>
                    {completedReceiptData.timestamp || new Date().toLocaleString()}
                  </div>
                  <div style={{ fontSize: '11px', color: '#059669', fontWeight: 600, marginTop: '2px' }}>Counter 2 · Main OPD</div>
                </div>
              </div>

              {/* Specific Content by Engine Type */}
              {completedReceiptData.type === 'TAX_INVOICE_RECEIPT' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#64748b' }}>Invoice Number</span>
                    <span style={{ fontFamily: MONO_FONT, fontWeight: 600 }}>{completedReceiptData.invoice_number}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#64748b' }}>Tender Mode</span>
                    <span style={{ fontWeight: 600 }}>{completedReceiptData.tender_mode}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#64748b' }}>Amount Tendered</span>
                    <span style={{ fontWeight: 600 }}>{formatINR(completedReceiptData.amount_tendered || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#15803d', fontWeight: 600, paddingTop: '6px', borderTop: '1px dashed #cbd5e1' }}>
                    <span>Change Returned to Patient</span>
                    <span>{formatINR(completedReceiptData.change_due || 0)}</span>
                  </div>
                </div>
              )}

              {completedReceiptData.type === 'RECEPTION_TOKEN_SLIP' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '16px', background: '#fffbeb', borderRadius: '8px', border: '1px solid #fde68a', textAlign: 'center' }}>
                  <div style={{ fontSize: '12px', color: '#92400e', fontWeight: 600 }}>PRESENT THIS BARCODE AT RECEPTION CASHIER</div>
                  <div style={{ fontSize: '26px', fontWeight: 800, color: '#78350f', fontFamily: MONO_FONT, letterSpacing: '0.1em' }}>
                    {completedReceiptData.token_slip_number}
                  </div>
                  <div style={{ fontSize: '13px', color: '#92400e' }}>
                    Payable Amount: <span style={{ fontWeight: 700, fontSize: '16px' }}>{formatINR(completedReceiptData.amount_due || 0)}</span>
                  </div>
                  <div style={{ fontSize: '11px', color: '#b45309' }}>
                    Handover Policy: {completedReceiptData.handover_policy === 'PRE_PAID' ? 'Policy A (Pre-Paid Hold at Counter)' : 'Policy B (Post-Paid Handover)'}
                  </div>
                </div>
              )}

              {completedReceiptData.type === 'TPA_DISPENSE_CERTIFICATE' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', background: '#eff6ff', borderRadius: '8px', border: '1px solid #bfdbfe' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#1e40af' }}>TPA / Insurer</span>
                    <span style={{ fontWeight: 600, color: '#1e3a8a' }}>{completedReceiptData.tpa_name}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#1e40af' }}>Policy &amp; Pre-Auth</span>
                    <span style={{ fontFamily: MONO_FONT, fontWeight: 600 }}>{completedReceiptData.policy_number} / {completedReceiptData.preauth_code}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#1e40af' }}>Admissible Cashless Claim</span>
                    <span style={{ fontWeight: 700, color: '#1e40af' }}>{formatINR(completedReceiptData.admissible_claim || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#15803d', fontWeight: 600, paddingTop: '6px', borderTop: '1px dashed #93c5fd' }}>
                    <span>Patient Co-Pay Collected</span>
                    <span>{formatINR(completedReceiptData.patient_copay || 0)}</span>
                  </div>
                </div>
              )}

              {completedReceiptData.type === 'B2B_CORPORATE_VOUCHER' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', background: '#f0fdf4', borderRadius: '8px', border: '1px solid #bbf7d0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#166534' }}>Empanelled Corporate</span>
                    <span style={{ fontWeight: 600, color: '#14532d' }}>{completedReceiptData.corporate_name}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#166534' }}>Employee Badge ID</span>
                    <span style={{ fontFamily: MONO_FONT, fontWeight: 600 }}>{completedReceiptData.employee_badge_id}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#166534' }}>Schedule Tariff Discount</span>
                    <span style={{ fontWeight: 600, color: '#15803d' }}>- {formatINR(completedReceiptData.discount_amount || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: '#14532d', paddingTop: '6px', borderTop: '1px dashed #86efac' }}>
                    <span>Net Billed to Corporate</span>
                    <span>{formatINR(completedReceiptData.net_amount || 0)}</span>
                  </div>
                </div>
              )}

              {completedReceiptData.type === 'CREDIT_AUTHORIZATION_SLIP' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', background: '#faf5ff', borderRadius: '8px', border: '1px solid #e9d5ff' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#6b21a8' }}>Credit Line Account</span>
                    <span style={{ fontWeight: 600, color: '#581c87' }}>{completedReceiptData.account_name}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#6b21a8' }}>Authorizer</span>
                    <span style={{ fontWeight: 600 }}>{completedReceiptData.authorizer_name}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#6b21a8' }}>Justification</span>
                    <span style={{ fontSize: '12px', color: '#4c1d95' }}>{completedReceiptData.justification_note}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: '#581c87', paddingTop: '6px', borderTop: '1px dashed #d8b4fe' }}>
                    <span>Authorized Charge</span>
                    <span>{formatINR(completedReceiptData.amount || 0)}</span>
                  </div>
                </div>
              )}

              {completedReceiptData.type === 'IPD_WARD_ISSUE_SLIP' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', background: '#f0f9ff', borderRadius: '8px', border: '1px solid #bae6fd' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#0369a1' }}>Inpatient Ward &amp; Bed</span>
                    <span style={{ fontWeight: 600, color: '#0c4a6e' }}>{completedReceiptData.ward_and_bed}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#0369a1' }}>Added to Running Bill</span>
                    <span style={{ fontWeight: 700, color: '#0c4a6e' }}>{formatINR(completedReceiptData.amount_added_to_folio || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#059669', fontWeight: 600, paddingTop: '6px', borderTop: '1px dashed #7dd3fc' }}>
                    <span>MAR State</span>
                    <span>{completedReceiptData.mar_status}</span>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '10px', borderTop: '1px solid #f1f5f9', fontSize: '11px', color: '#64748b' }}>
                <span>{brandName('North Hospital')} Pharmacy</span>
                <span>Pharmacist: {displayName}</span>
              </div>
            </div>

            {/* Footer Actions */}
            <div style={{ padding: '16px 24px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', gap: '10px', background: '#f8fafc' }}>
              <button
                onClick={() => window.print()}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  height: '40px',
                  padding: '0 16px',
                  borderRadius: '10px',
                  background: '#fff',
                  border: '1px solid #cbd5e1',
                  fontSize: '14px',
                  fontWeight: 600,
                  color: '#0f172a',
                  cursor: 'pointer',
                }}
              >
                <Printer size={15} />
                Print Document
              </button>
              <button
                onClick={() => setReceiptModalOpen(false)}
                style={{
                  height: '40px',
                  padding: '0 20px',
                  borderRadius: '10px',
                  background: '#2563eb',
                  border: 'none',
                  fontSize: '14px',
                  fontWeight: 600,
                  color: '#fff',
                  cursor: 'pointer',
                }}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OpdShiftDrawerModal: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { closeCounts, displayName, drawerCard, drawerCounter, drawerNote, drawerUpi, loadBillingMetadata, openCounts, setCloseCounts, setDrawerCard, setDrawerCounter, setDrawerNote, setDrawerUpi, setOpenCounts, setShiftDrawerModalOpen, shiftDrawerModalOpen, shiftSummary, showNotice } = w;
  return (
    <>
      {shiftDrawerModalOpen && (
        <div className="hms-backdrop"
          onClick={() => setShiftDrawerModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17,24,39,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100,
            padding: '24px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '720px',
              maxWidth: '100%',
              maxHeight: 'calc(100vh - 48px)',
              display: 'flex',
              flexDirection: 'column',
              background: '#fff',
              borderRadius: '12px',
              boxShadow: '0 20px 40px rgba(17,24,39,0.2)',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: '20px 24px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
              <div>
                <h3 style={{ fontSize: '17px', fontWeight: 700, color: '#0f172a' }}>Pharmacy cash counter shift</h3>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                  {shiftSummary?.has_active_shift
                    ? `${shiftSummary.counter_name} · opened ${shiftSummary.started_at ? new Date(shiftSummary.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''} by ${shiftSummary.cashier_name || displayName}`
                    : 'No shift open: open one to take payments and hand over medicines'}
                </div>
              </div>
              <button
                onClick={() => setShiftDrawerModalOpen(false)}
                style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 0 }}
              >
                <X size={20} />
              </button>
            </div>

            {!shiftSummary?.has_active_shift ? (
              <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '12px', overflowY: 'auto', flex: 1, minHeight: 0 }}>
                <label style={{ fontSize: '12px', fontWeight: 600, color: '#111827' }}>Counter</label>
                <select
                  value={drawerCounter}
                  onChange={(e) => setDrawerCounter(e.target.value)}
                  style={{ height: '38px', padding: '0 10px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '13px', background: '#fff' }}
                >
                  <option value="">Select the pharmacy cash counter…</option>
                  {(shiftSummary?.pharmacy_counters || []).map((c) => (
                    <option key={c.code} value={c.code}>{c.name} ({c.code})</option>
                  ))}
                </select>
                <label style={{ fontSize: '12px', fontWeight: 600, color: '#111827' }}>Count the cash in the drawer now</label>
                <NoteCount value={openCounts} onChange={setOpenCounts} fmt={formatINR} />
                <div style={{ fontSize: '11px', color: '#64748b' }}>This is a Billing counter shift: every sale is a Billing invoice, and the shift closes with a cash count signed off by the Billing supervisor.</div>
              </div>
            ) : (
              <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '12px', overflowY: 'auto', flex: 1, minHeight: 0 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div style={{ padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>Opening float</div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>{formatINR(Number(shiftSummary.opening_float || 0))}</div>
                  </div>
                  <div style={{ padding: '12px', background: '#f0fdf4', borderRadius: '8px', border: '1px solid #bbf7d0' }}>
                    <div style={{ fontSize: '11px', color: '#166534' }}>Expected cash in drawer</div>
                    <div style={{ fontSize: '18px', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>{formatINR(Number(shiftSummary.expected_cash_in_drawer || 0))}</div>
                  </div>
                </div>
                <div style={{ padding: '12px 14px', background: '#fff', borderRadius: '8px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
                  {[
                    ['Cash collected', shiftSummary.cash_collected],
                    ['Card collected', shiftSummary.card_collected],
                    ['UPI collected', shiftSummary.upi_collected],
                    ['Cash refunds paid', -(shiftSummary.cash_refunds || 0)],
                  ].map(([label, v]) => (
                    <div key={label as string} style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#64748b' }}>{label}</span>
                      <span style={{ fontWeight: 600 }}>{formatINR(Number(v || 0))}</span>
                    </div>
                  ))}
                  <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '8px', borderTop: '1px solid #e2e8f0', fontWeight: 700, fontSize: '14px', color: '#0f172a' }}>
                    <span>Total collected</span>
                    <span>{formatINR(Number(shiftSummary.total_collected || 0))}</span>
                  </div>
                </div>
                {(() => {
                  const s = shiftSummary as typeof shiftSummary & { drawer_limit?: number; pending_pickup?: { voucher_number: string } | null };
                  const limit = Number(s.drawer_limit || 50000);
                  const util = Math.round((Number(s.expected_cash_in_drawer || 0) / limit) * 1000) / 10;
                  return (
                    <div style={{ padding: '12px 14px', borderRadius: '8px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#475569' }}>
                        <span>Drawer: {util}% of the {formatINR(limit)} limit</span>
                        <span>Pickup from {PICKUP_THRESHOLD_PERCENT}%</span>
                      </div>
                      <div style={{ height: '6px', borderRadius: '3px', background: '#e5e7eb', overflow: 'hidden' }}>
                        <div style={{ width: `${Math.min(100, util)}%`, height: '100%', background: util >= 100 ? '#dc2626' : util >= PICKUP_THRESHOLD_PERCENT ? '#f59e0b' : '#2563eb' }} />
                      </div>
                      <button
                        type="button"
                        disabled={!!s.pending_pickup || Number(s.expected_cash_in_drawer || 0) <= Number(s.opening_float || 0)}
                        onClick={async () => {
                          if (!window.confirm('Ask the Billing supervisor to collect the extra cash from this drawer?')) return;
                          try {
                            const r = await pharmacyOpdService.requestDrawerPickup();
                            showNotice(r.message);
                            loadBillingMetadata();
                          } catch (e: any) {
                            showNotice(e.response?.data?.error || 'The pickup request failed', 'error');
                          }
                        }}
                        style={{ height: '40px', borderRadius: '10px', border: '1px solid #d1d5db', background: '#fff', fontSize: '14px', fontWeight: 600, color: '#0f172a', cursor: 'pointer', opacity: s.pending_pickup || Number(s.expected_cash_in_drawer || 0) <= Number(s.opening_float || 0) ? 0.5 : 1 }}
                      >
                        {s.pending_pickup ? `Pickup ${s.pending_pickup.voucher_number} requested` : 'Ask the supervisor to collect cash'}
                      </button>
                    </div>
                  );
                })()}
                <div style={{ fontSize: '12px', fontWeight: 600, color: '#111827' }}>Close the shift: count the drawer</div>
                <NoteCount value={closeCounts} onChange={setCloseCounts} fmt={formatINR} />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  {([['Card (EDC) batch total', drawerCard, setDrawerCard], ['UPI settlement total', drawerUpi, setDrawerUpi]] as const).map(([label, value, set]) => (
                    <label key={label} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', fontWeight: 600, color: '#4b5563' }}>
                      {label}
                      <input value={value} onChange={(e) => set(e.target.value)} inputMode="decimal" placeholder="0"
                        style={{ height: '40px', padding: '0 10px', border: '1px solid #d1d5db', borderRadius: '10px', fontSize: '14px' }} />
                    </label>
                  ))}
                </div>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', fontWeight: 600, color: '#4b5563', flexShrink: 0 }}>
                  Reason for any difference
                  <input
                    value={drawerNote}
                    onChange={(e) => setDrawerNote(e.target.value)}
                    placeholder="Required only if the count does not match"
                    style={{ height: '40px', minHeight: '40px', padding: '0 12px', border: '1px solid #d1d5db', borderRadius: '10px', fontSize: '14px', color: '#111827' }}
                  />
                </label>
              </div>
            )}

            <div style={{ padding: '16px 24px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', gap: '8px', background: '#f8fafc', flexShrink: 0 }}>
              <button
                onClick={() => setShiftDrawerModalOpen(false)}
                style={{ height: '40px', padding: '0 16px', borderRadius: '10px', background: '#fff', border: '1px solid #cbd5e1', fontSize: '14px', fontWeight: 600, color: '#0f172a', cursor: 'pointer' }}
              >
                Close
              </button>
              <button
                onClick={async () => {
                  try {
                    if (!shiftSummary?.has_active_shift) {
                      const opening = denominationTotal(openCounts);
                      if (!drawerCounter || opening <= 0) {
                        showNotice('Choose the counter and count the notes in the drawer.', 'error');
                        return;
                      }
                      const r = await pharmacyOpdService.openShiftDrawer(drawerCounter, opening, denominationPayload(openCounts));
                      showNotice(r.message);
                      setOpenCounts({});
                    } else {
                      if (denominationTotal(closeCounts) <= 0 || drawerCard === '' || drawerUpi === '') {
                        showNotice('Count the notes, and enter the card and UPI totals (0 if none).', 'error');
                        return;
                      }
                      const r = await pharmacyOpdService.closeShiftDrawer({
                        physical_cash_count: denominationTotal(closeCounts),
                        denominations: denominationPayload(closeCounts),
                        card_total: drawerCard === '' ? undefined : Number(drawerCard),
                        upi_total: drawerUpi === '' ? undefined : Number(drawerUpi),
                        notes: drawerNote.trim() || undefined,
                      });
                      showNotice(r.message);
                      setCloseCounts({});
                      setDrawerCard('');
                      setDrawerUpi('');
                      setDrawerNote('');
                    }
                    setShiftDrawerModalOpen(false);
                    loadBillingMetadata();
                  } catch (e: any) {
                    showNotice(e.response?.data?.error || 'The shift action failed', 'error');
                  }
                }}
                style={{ height: '40px', padding: '0 16px', borderRadius: '10px', background: shiftSummary?.has_active_shift ? '#dc2626' : '#2563eb', border: 'none', fontSize: '14px', fontWeight: 600, color: '#fff', cursor: 'pointer' }}
              >
                {shiftSummary?.has_active_shift ? 'Submit closing count' : `Open with ${formatINR(denominationTotal(openCounts))}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
