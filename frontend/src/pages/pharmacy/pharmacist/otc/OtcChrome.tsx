// Pharmacy · OTC sale · OtcChrome (split from NewOTCSalePage.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { ArrowLeft, Check, UserCheck, Building } from 'lucide-react';
import type { OtcSale } from './useOtcSale';

export const OtcHeader: React.FC<{ w: OtcSale }> = ({ w }) => {
  const { embedded, navigate, onClose, pharmacistName } = w;
  return (
    <>
      {embedded ? (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '16px 20px',
            background: '#fff',
            borderBottom: '1px solid #e2e8f0',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <button
              onClick={() => {
                if (onClose) onClose();
                else navigate('/pharmacy/opd');
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                height: '40px',
                padding: '0 12px',
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                background: '#fff',
                color: '#334155',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={15} /> Back to OTC Sales List
            </button>
            <div style={{ height: '20px', width: '1px', background: '#e2e8f0' }} />
            <div>
              <h2 style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
                Hospital Pharmacy Counter · New OTC &amp; Walk-in Sale
              </h2>
              <p style={{ fontSize: '12px', color: '#64748b', margin: 0 }}>
                Walk-in patient billing, non-prescription dispensing &amp; FEFO stock reduction
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#0284c7', background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '6px', padding: '3px 10px' }}>
              Counter 2 · Main OPD Desk
            </span>
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#16a34a', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '6px', padding: '3px 10px' }}>
              {pharmacistName}
            </span>
          </div>
        </div>
      ) : (
        <header
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            height: '56px',
            padding: '0 24px',
            background: '#fff',
            borderBottom: '1px solid #e2e8f0',
            position: 'sticky',
            top: 0,
            zIndex: 40,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <button
              onClick={() => {
                if (onClose) onClose();
                else navigate('/pharmacy/opd');
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                height: '40px',
                padding: '0 12px',
                borderRadius: '10px',
                border: '1px solid #e2e8f0',
                background: '#fff',
                color: '#334155',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={16} /> Return to OPD Queue
            </button>
            <div style={{ height: '24px', width: '1px', background: '#e2e8f0' }} />
            <div>
              <h1 style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
                Hospital Pharmacy Counter · New OTC Sale
              </h1>
              <p style={{ fontSize: '11px', color: '#64748b', margin: 0 }}>
                Over-the-counter dispense, walk-in patient billing &amp; instant FEFO inventory ledger update
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: '#0284c7',
                background: '#f0f9ff',
                border: '1px solid #bae6fd',
                borderRadius: '6px',
                padding: '3px 10px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Building size={14} /> Counter 2 · Main OPD Desk
            </span>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: '#16a34a',
                background: '#f0fdf4',
                border: '1px solid #bbf7d0',
                borderRadius: '6px',
                padding: '3px 10px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <UserCheck size={14} /> {pharmacistName}
            </span>
          </div>
        </header>
      )}
    </>
  );
};

export const OtcStepper: React.FC<{ w: OtcSale }> = ({ w }) => {
  const { currentStep } = w;
  return (
    <>
      <div style={{ background: '#fff', borderBottom: '1px solid #e2e8f0', padding: '12px 32px' }}>
        <div style={{ maxWidth: '1000px', margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          {[
            { step: 1, title: 'Customer Info', desc: 'Walk-in / UHID' },
            { step: 2, title: 'Medicine Selection', desc: 'Formulary & FEFO' },
            { step: 3, title: 'Compliance Check', desc: 'Schedule & Limits' },
            { step: 4, title: 'Payment', desc: 'Cash / Card / UPI' },
            { step: 5, title: 'Invoice & Complete', desc: 'Receipt & Stock' },
          ].map((item, idx) => {
            const isActive = currentStep === item.step;
            const isDone = currentStep > item.step;
            return (
              <React.Fragment key={item.step}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      background: isDone ? '#16a34a' : isActive ? '#2563eb' : '#f1f5f9',
                      color: isDone || isActive ? '#ffffff' : '#64748b',
                      border: `1.5px solid ${isDone ? '#16a34a' : isActive ? '#2563eb' : '#cbd5e1'}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '13px',
                      fontWeight: 700,
                    }}
                  >
                    {isDone ? <Check size={16} strokeWidth={3} /> : item.step}
                  </div>
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: isActive ? 700 : 600, color: isActive ? '#0f172a' : isDone ? '#16a34a' : '#64748b' }}>
                      {item.title}
                    </div>
                    <div style={{ fontSize: '11px', color: '#94a3b8' }}>{item.desc}</div>
                  </div>
                </div>
                {idx < 4 && (
                  <div
                    style={{
                      flex: 1,
                      height: '2px',
                      background: isDone ? '#16a34a' : '#e2e8f0',
                      margin: '0 12px',
                      borderRadius: '1px',
                    }}
                  />
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </>
  );
};
