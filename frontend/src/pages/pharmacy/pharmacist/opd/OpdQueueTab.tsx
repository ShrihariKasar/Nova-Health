// Pharmacy · OPD counter · OpdQueueTab (split from OPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import type { OpdWorkspace } from './useOpdWorkspace';
import { OpdQueueList } from './OpdQueueList';
import { OpdQueuePanel } from './OpdQueuePanel';
import { OpdQueueV2 } from './OpdQueueV2';

export const OpdQueueTab: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { currentTab, v2 } = w;
  return (
    <>
      {/* new look (section 21, P2): stage chips, a table and the side panel */}
      {currentTab === 'queue' && (v2 ? <OpdQueueV2 w={w} /> : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(340px, 1fr) minmax(0, 2.3fr)',
                gap: '16px',
                alignItems: 'start',
                width: '100%',
                minWidth: 0,
                boxSizing: 'border-box',
              }}
            >
              {/* LEFT CONTAINER (Matches KPI Card 1 - Column 1 across ALL screens) */}
              <OpdQueueList w={w} />

              {/* RIGHT STICKY CONTEXT INSPECTION DRAWER */}
              <OpdQueuePanel w={w} />
            </div>
          ))}
    </>
  );
};
