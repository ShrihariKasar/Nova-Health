// Pharmacy · OPD counter: the workspace. Its state lives in ./opd/useOpdWorkspace.tsx and each section in its own file under ./opd/
// (split with no change in behaviour, docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { CircleCheck, TriangleAlert, AlertCircle } from 'lucide-react';
import '../shared/pharmacyMotion.css';
import { useOpdWorkspace } from './opd/useOpdWorkspace';
import type { OPDPharmacistWorkspaceProps } from './opd/opdShared';
import { OpdSidebar, OpdTopBar, OpdHeaderBanner, OpdKpiRow } from './opd/OpdChrome';
import { OpdQueueTab } from './opd/OpdQueueTab';
import { OpdOtcTab } from './opd/OpdOtcTab';
import { OpdCompletedTab } from './opd/OpdCompletedTab';
import { OpdReturnsTab } from './opd/OpdReturnsTab';
import { OpdStockTab } from './opd/OpdStockTab';
import { OpdAllergyOverrideModal, OpdReceiptModal, OpdShiftDrawerModal } from './opd/OpdModals';

export type { OPDPharmacistWorkspaceProps };

export const OPDPharmacistWorkspace: React.FC<OPDPharmacistWorkspaceProps> = (props) => {
  const w = useOpdWorkspace(props);
  const { isEmbedded, notification, v2 } = w;
  return (
    <div className="hms-motion" style={{ display: 'flex', height: isEmbedded ? 'auto' : '100vh', width: isEmbedded ? '100%' : '100vw', overflow: isEmbedded ? 'visible' : 'hidden', background: '#f9fafb', fontFamily: 'Inter, sans-serif' }}>
      {/* Toast Notification */}
      {notification && (
        <div
          key={notification.message}
          role="status"
          className={`hms-toast${notification.type === 'success' ? '' : ' hms-shake'}`}
          style={{
            position: 'fixed',
            top: '20px',
            right: '24px',
            zIndex: 100,
            padding: '12px 18px',
            borderRadius: '10px',
            background: notification.type === 'success' ? '#15803d' : '#dc2626',
            color: '#fff',
            fontSize: '14px',
            fontWeight: 600,
            boxShadow: '0 10px 25px rgba(0,0,0,0.15)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          {notification.type === 'success' ? <CircleCheck size={18} /> : <AlertCircle size={18} />}
          <span>{notification.message}</span>
        </div>
      )}

      {/* ==========================================
          SIDEBAR (260px)
      ========================================== */}
      <OpdSidebar w={w} />

      {/* ==========================================
          MAIN AREA
      ========================================== */}
      <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflowY: isEmbedded ? 'visible' : 'auto' }}>
        {/* Sticky Top Bar (52px) */}
        <OpdTopBar w={w} />

        {/* Floating Toast Notification (new look: shown once, by the toast above) */}
        {notification && !v2 && (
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
            {notification.type === 'error' ? <TriangleAlert size={16} color="#fca5a5" /> : <CircleCheck size={16} color="#4ade80" />}
            <span>{notification.message}</span>
          </div>
        )}

        {/* Content Body */}
        <div style={{ padding: isEmbedded ? '0' : '24px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Header Card */}
          <OpdHeaderBanner w={w} />

          {/* ==========================================
              KPI ROW (5 CARDS, EXACT SPEC)
          ========================================== */}
          <OpdKpiRow w={w} />

          {/* ==========================================
              TAB 1: DISPENSING QUEUE + RIGHT ACTIVE PANEL
          ========================================== */}
          <OpdQueueTab w={w} />

          {/* ==========================================
              TAB 2: OTC / WALK-IN SALES
          ========================================== */}
          <OpdOtcTab w={w} />

          {/* ==========================================
              TAB 3: COMPLETED TODAY
          ========================================== */}
          <OpdCompletedTab w={w} />

          {/* ==========================================
              TAB 4: RETURNS & REFUNDS
          ========================================== */}
          <OpdReturnsTab w={w} />

          {/* ==========================================
              TAB 5: STOCK LOOKUP (READ-ONLY)
          ========================================== */}
          <OpdStockTab w={w} />
        </div>
      </main>

      {/* ==========================================
          ALLERGY OVERRIDE MODAL
      ========================================== */}
      <OpdAllergyOverrideModal w={w} />

      {/* ==========================================
          PHASE 5: STATUTORY RECEIPT & CERTIFICATE MODAL
      ========================================== */}
      <OpdReceiptModal w={w} />

      {/* ==========================================
          PHASE 5: SHIFT DRAWER RECONCILIATION MODAL
      ========================================== */}
      <OpdShiftDrawerModal w={w} />
    </div>
  );
};

export default OPDPharmacistWorkspace;
