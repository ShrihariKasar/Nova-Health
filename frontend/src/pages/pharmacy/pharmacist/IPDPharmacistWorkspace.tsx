// Pharmacy · IPD ward supply: the workspace. Its state lives in ./ipd/useIpdWorkspace.tsx and each section in its own file under ./ipd/
// (split with no change in behaviour, docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { X } from 'lucide-react';
import '../shared/pharmacyMotion.css';
import { useIpdWorkspace } from './ipd/useIpdWorkspace';
import type { IPDPharmacistWorkspaceProps } from './ipd/ipdShared';
import { IpdSidebar, IpdTopBar, IpdHeaderBanner, IpdKpiRow } from './ipd/IpdChrome';
import { IpdList } from './ipd/IpdList';
import { IpdListV2 } from './ipd/IpdListV2';
import { IpdPanel } from './ipd/IpdPanel';
import { IpdSubstitutionModal, IpdEmergencyModal } from './ipd/IpdModals';

export type { IPDPharmacistWorkspaceProps };
export { OPERATIONAL_STEPS, PENDING_STATUS_FILTERS, PENDING_STATUS_STYLES, WARD_RETURN_CLASSIFICATIONS, RETURN_CLASS_STYLES, MAR_STATUS_STYLES } from './ipd/ipdShared';

export const IPDPharmacistWorkspace: React.FC<IPDPharmacistWorkspaceProps> = (props) => {
  const w = useIpdWorkspace(props);
  const { isEmbedded, notice, setNotice } = w;
  return (
    <div className="hms-motion" style={{ display: 'flex', height: isEmbedded ? 'auto' : '100vh', width: isEmbedded ? '100%' : '100vw', overflow: isEmbedded ? 'visible' : 'hidden', background: '#f9fafb', fontFamily: 'Inter, sans-serif' }}>
      {/* ------------------------------------------ */}
      {/* LEFT NAVIGATION SIDEBAR (260px)            */}
      {/* ------------------------------------------ */}
      <IpdSidebar w={w} />

      {/* ------------------------------------------ */}
      {/* MAIN CONTENT AREA                          */}
      {/* ------------------------------------------ */}
      <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflowY: isEmbedded ? 'visible' : 'auto' }}>
        {/* Sticky Breadcrumb Bar */}
        <IpdTopBar w={w} />

        {/* Body Container */}
        <div style={{ padding: isEmbedded ? '0' : '24px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Notification Toast */}
          {notice && (
            <div
              style={{
                padding: '12px 16px',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: 600,
                background: notice.type === 'error' ? '#fef2f2' : '#f0fdf4',
                color: notice.type === 'error' ? '#dc2626' : '#15803d',
                border: `1px solid ${notice.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span>{notice.msg}</span>
              <X size={16} style={{ cursor: 'pointer' }} onClick={() => setNotice(null)} />
            </div>
          )}

          {/* Screen Header Banner */}
          <IpdHeaderBanner w={w} />

          {/* 5 Real-Time KPI Cards (Retained Exact Design) */}
          <IpdKpiRow w={w} />

          {/* ------------------------------------------------------------- */}
          {/* STANDARDIZED 4-COLUMN TWO-PANEL WORKSPACE (1 COL : 3 COLS)    */}
          {/* ------------------------------------------------------------- */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: w.v2 ? 'minmax(0, 1fr) minmax(520px, 1.2fr)' : 'minmax(340px, 1fr) minmax(0, 2.3fr)',
              gap: '16px',
              alignItems: 'start',
              width: '100%',
              minWidth: 0,
              boxSizing: 'border-box',
            }}
          >
            {/* Left Panel: 1 Column (new look: a table, phase P4) */}
            {w.v2 ? <IpdListV2 w={w} /> : <IpdList w={w} />}

            {/* Right Panel: 3 Columns */}
            <IpdPanel w={w} />
          </div>
        </div>
      </main>

      {/* ------------------------------------------------------------- */}
      {/* REQUIREMENT 3: ALTERNATIVE PRESCRIBER APPROVAL MODAL          */}
      {/* ------------------------------------------------------------- */}
      <IpdSubstitutionModal w={w} />

      {/* ------------------------------------------ */}
      {/* EMERGENCY STAT RELEASE MODAL               */}
      {/* ------------------------------------------ */}
      <IpdEmergencyModal w={w} />
    </div>
  );
};

export default IPDPharmacistWorkspace;
