// Pharmacy · controlled-drug register: the workspace. Its state lives in ./register/useCdRegister.tsx and each section in its own file under ./register/
// (split with no change in behaviour, docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { useCdRegister } from './register/useCdRegister';
import type { ControlledDrugRegisterWorkspaceProps } from './register/cdShared';
import { CdSidebar, CdHeader } from './register/CdChrome';
import { CdRegisterList } from './register/CdRegisterList';
import { CdEntryPanel } from './register/CdEntryPanel';
import { CdReconcileModal } from './register/CdReconcileModal';
import { CdExportModal } from './register/CdExportModal';
import { CdRegisterV2 } from './register/CdRegisterV2';

export type { ControlledDrugRegisterWorkspaceProps };

export const ControlledDrugRegisterWorkspace: React.FC<ControlledDrugRegisterWorkspaceProps> = (props) => {
  const w = useCdRegister(props);
  // New look (phase P6): inside the new-look pharmacist workspace only; the old look and the stand-alone page stay as they were
  if (w.v2) return <CdRegisterV2 w={w} />;
  const { isEmbedded } = w;
  return (
    <div
      style={{
        display: 'flex',
        height: isEmbedded ? 'auto' : '100vh',
        width: isEmbedded ? '100%' : '100vw',
        overflow: isEmbedded ? 'visible' : 'hidden',
        background: isEmbedded ? 'transparent' : '#f8fafc',
        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      }}
    >
      {/* LEFT NAVIGATION SIDEBAR */}
      <CdSidebar w={w} />

      {/* MAIN CONTENT AREA */}
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: isEmbedded ? 'visible' : 'hidden' }}>
        {/* TOP BAR */}
        <CdHeader w={w} />

      {/* WORKSPACE BODY WITH 4-COLUMN TWO-PANEL LAYOUT */}
      <div style={{ flex: 1, overflowY: isEmbedded ? 'visible' : 'auto', padding: isEmbedded ? '0' : '24px', background: isEmbedded ? 'transparent' : '#f9fafb' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: '16px',
              alignItems: 'start',
              width: '100%',
              minWidth: 0,
              boxSizing: 'border-box',
            }}
          >
            {/* Left Panel: 1 Column */}
            <CdRegisterList w={w} />

            {/* Right Panel: 3 Columns */}
            <CdEntryPanel w={w} />
          </div>
        </div>
      </main>

      {/* RECONCILE SHELF COUNT MODAL */}
      <CdReconcileModal w={w} />

      {/* STATUTORY REGULATORY INSPECTION EXPORT MODAL */}
      <CdExportModal w={w} />
    </div>
  );
};

export default ControlledDrugRegisterWorkspace;
