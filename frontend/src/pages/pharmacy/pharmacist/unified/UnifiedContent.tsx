// Pharmacy · pharmacist workspace · the pages (OPD counter, IPD ward supply, pharmacy stock, controlled drugs): the same in
// the old and the new look (moved from UnifiedPharmacistWorkspace.tsx with no change; docs/HEALTHRAY_GAP.md section 21, phase P1).
import React from 'react';
import { DepartmentStockSection } from '../../../../components/inventory/DepartmentStockSection';
import { DepartmentRequisitions } from '../../../../components/inventory/DepartmentRequisitions';
import { OPDPharmacistWorkspace } from '../OPDPharmacistWorkspace';
import { IPDPharmacistWorkspace } from '../IPDPharmacistWorkspace';
import { ControlledDrugRegisterWorkspace } from '../../controlled/ControlledDrugRegisterWorkspace';
import type { UnifiedWorkspace } from './useUnifiedWorkspace';

export const UnifiedContent: React.FC<{ w: UnifiedWorkspace }> = ({ w }) => {
  const { activeModule, callNextCounter, createOtcTrigger, currentSubTab, drawerSignal, isCdModule, isIpdModule, isOpdModule, opdQueueFilter, selectModule, setCreateOtcTrigger, stockSearchQuery } = w;
  return (
          <div style={{ minHeight: '500px', display: 'flex', flexDirection: 'column' }}>
            {/* 1. OPD MODULES */}
            {isOpdModule && (
              <OPDPharmacistWorkspace
                isEmbedded={true}
                hideSidebar={true}
                hideHeader={true}
                activeSubTab={currentSubTab as any}
                initialQueuePill={opdQueueFilter}
                triggerCallNext={callNextCounter}
                openDrawerSignal={drawerSignal}
                initialStockSearch={stockSearchQuery}
                initialCreateOtc={createOtcTrigger}
                onSubTabChange={(tab) => {
                  if (tab !== 'otc') setCreateOtcTrigger(0);
                  selectModule(`opd-${tab}`);
                }}
              />
            )}

            {/* 2. IPD MODULES */}
            {isIpdModule && (
              <IPDPharmacistWorkspace
                isEmbedded={true}
                hideSidebar={true}
                hideHeader={true}
                activeSubTab={currentSubTab as any}
                triggerCallNext={callNextCounter}
                onSubTabChange={(tab) => selectModule(`ipd-${tab}`)}
              />
            )}

            {/* Central inventory §14.2: the Pharmacy's stock from the ledger, requests to the Central Store, arrivals */}
            {activeModule === 'stock-dept' && <DepartmentStockSection department="PHARMACY" />}
            {activeModule === 'dept-requisitions' && <DepartmentRequisitions department="PHARMACY" />}

            {/* 3. CONTROLLED DRUGS MODULE */}
            {isCdModule && (
              <ControlledDrugRegisterWorkspace
                isEmbedded={true}
                hideSidebar={true}
                hideHeader={true}
              />
            )}
          </div>
  );
};
