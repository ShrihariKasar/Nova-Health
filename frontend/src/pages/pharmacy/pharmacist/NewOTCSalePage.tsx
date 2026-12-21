// Pharmacy · OTC sale: the workspace. Its state lives in ./otc/useOtcSale.tsx and each section in its own file under ./otc/
// (split with no change in behaviour, docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { CheckCircle2, TriangleAlert } from 'lucide-react';
import { PatientRegistrationWizardModal } from '../../reception/components/PatientRegistrationWizardModal';
import '../shared/pharmacyMotion.css';
import { useOtcSale } from './otc/useOtcSale';
import type { NewOTCSalePageProps } from './otc/otcShared';
import { OtcHeader, OtcStepper } from './otc/OtcChrome';
import { OtcStepCustomer } from './otc/OtcStepCustomer';
import { OtcStepMedicines } from './otc/OtcStepMedicines';
import { OtcStepReview, OtcStepPayment } from './otc/OtcStepsReviewPay';
import { OtcStepDone } from './otc/OtcStepDone';

export type { NewOTCSalePageProps };

export const NewOTCSalePage: React.FC<NewOTCSalePageProps> = (props) => {
  const w = useOtcSale(props);
  const { customerPhone, embedded, handleFrontdeskPatientRegistered, notification, prefillPatientName, setShowCreatePatientModal, showCreatePatientModal } = w;
  return (
    <div className="hms-motion" style={{ display: 'flex', flexDirection: 'column', minHeight: embedded ? 'auto' : '100vh', background: embedded ? '#fff' : '#f8fafc', borderRadius: embedded ? '12px' : '0', border: embedded ? '1px solid #e5e7eb' : 'none', overflow: 'hidden' }}>
      {/* Top Header */}
      <OtcHeader w={w} />

      {/* Floating Notification */}
      {notification && (
        <div
          key={notification.message}
          role="status"
          className={`hms-toast${notification.type === 'error' ? ' hms-shake' : ''}`}
          style={{
            position: 'fixed',
            top: '20px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 9999,
            background: notification.type === 'error' ? '#991b1b' : '#0f172a',
            color: '#ffffff',
            border: `1px solid ${notification.type === 'error' ? '#ef4444' : '#334155'}`,
            borderRadius: '10px',
            padding: '12px 24px',
            fontSize: '13px',
            fontWeight: 600,
            boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.3)',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          {notification.type === 'error' ? <TriangleAlert size={16} color="#fca5a5" /> : <CheckCircle2 size={16} color="#4ade80" />}
          <span>{notification.message}</span>
        </div>
      )}

      {/* Progress Stepper Bar (5 Steps) */}
      <OtcStepper w={w} />

      {/* Main Workflow Container */}
      <main style={{ flex: 1, padding: '24px 32px', maxWidth: '1280px', width: '100%', margin: '0 auto' }}>
        {/* ====================================================
            STEP 1: CUSTOMER INFORMATION
        ==================================================== */}
        <OtcStepCustomer w={w} />

        {/* ====================================================
            STEP 2: MEDICINE SELECTION & LIVE CART
        ==================================================== */}
        <OtcStepMedicines w={w} />

        {/* ====================================================
            STEP 3: COMPLIANCE CHECK
        ==================================================== */}
        <OtcStepReview w={w} />

        {/* ====================================================
            STEP 4: PAYMENT
        ==================================================== */}
        <OtcStepPayment w={w} />

        {/* ====================================================
            STEP 5: INVOICE & COMPLETE SALE
        ==================================================== */}
        <OtcStepDone w={w} />
      </main>

      {/* Frontdesk 5-Step OPD Patient Registration Wizard Modal */}
      <PatientRegistrationWizardModal
        isOpen={showCreatePatientModal}
        onClose={() => setShowCreatePatientModal(false)}
        initialName={prefillPatientName}
        initialPhone={customerPhone}
        onPatientRegistered={(newP) => {
          handleFrontdeskPatientRegistered(newP);
        }}
        onProceedToPharmacySale={(newP) => {
          handleFrontdeskPatientRegistered(newP);
        }}
      />
    </div>
  );
};

export default NewOTCSalePage;
