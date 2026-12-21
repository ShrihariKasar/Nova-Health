// Pharmacy · OTC sale · OtcStepCustomer (split from NewOTCSalePage.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Search } from 'lucide-react';
import { brandName } from '../../../../components/onboarding/useHospitalBrand';
import type { OtcSale } from './useOtcSale';
import { MONO_FONT } from './otcShared';
import { OtcPatientPicker } from './OtcPatientPicker';

export const OtcStepCustomer: React.FC<{ w: OtcSale }> = ({ w }) => {
  const { currentStep, customerGender, customerName, customerNotes, customerPhone, setCurrentStep, setCustomerGender, setCustomerName, setCustomerNotes, setCustomerPhone, showNotice } = w;
  return (
    <>
      {currentStep === 1 && (
          <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '28px' }}>
            <div style={{ marginBottom: '24px' }}>
              <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
                Step 1: Customer &amp; Patient Information
              </h2>
              <p style={{ fontSize: '13px', color: '#64748b', marginTop: '4px' }}>
                Capture walk-in customer details or look up an existing {brandName('North Hospital')} registered patient record
              </p>
            </div>

            {/* Unified Patient Search & Verification Section */}
            <div style={{ marginBottom: '24px' }}>
              <OtcPatientPicker w={w} />
            </div>

            {/* Form Fields */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px', marginBottom: '24px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Customer Name <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g. Rajesh Kumar"
                  style={{ width: '100%', height: '42px', padding: '0 12px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px', outline: 'none' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Customer Mobile Number (for e-Receipt) <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <div style={{ display: 'flex', alignItems: 'center', border: '1px solid #cbd5e1', borderRadius: '8px', background: '#fff' }}>
                  <span style={{ padding: '0 10px', fontSize: '13px', color: '#64748b', fontWeight: 600 }}>+91</span>
                  <input
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="9876543210"
                    maxLength={10}
                    style={{ flex: 1, height: '40px', padding: '0 8px', border: 'none', fontSize: '14px', outline: 'none', fontFamily: MONO_FONT }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Gender
                </label>
                <select
                  value={customerGender}
                  onChange={(e) => setCustomerGender(e.target.value as any)}
                  style={{ width: '100%', height: '42px', padding: '0 12px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px', background: '#fff' }}
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                Counter Notes / Remarks (Optional)
              </label>
              <input
                value={customerNotes}
                onChange={(e) => setCustomerNotes(e.target.value)}
                placeholder="Walk-in counter purchase, attendant notes..."
                style={{ width: '100%', height: '40px', padding: '0 12px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
              />
            </div>

            {/* Stepper Next button */}
            <div style={{ marginTop: '28px', display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid #e2e8f0', paddingTop: '20px' }}>
              <button
                type="button"
                onClick={() => {
                  if (!customerName.trim()) {
                    showNotice('Customer name is required', 'error');
                    return;
                  }
                  setCurrentStep(2);
                }}
                style={{
                  height: '40px',
                  padding: '0 24px',
                  borderRadius: '10px',
                  background: '#2563eb',
                  color: '#fff',
                  border: 'none',
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Proceed to Medicine Selection →
              </button>
            </div>
          </div>
        )}
    </>
  );
};
