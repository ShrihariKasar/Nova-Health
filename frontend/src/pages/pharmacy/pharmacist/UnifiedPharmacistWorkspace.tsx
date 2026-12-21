// Pharmacy · pharmacist workspace (OPD counter + IPD ward supply): the workspace. Its state lives in ./unified/useUnifiedWorkspace.tsx and each section in its own file under ./unified/
// (split with no change in behaviour, docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { RoleType } from '../../../types';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { MyProfileModal } from '../inventory/modals/MyProfileModal';
import { ChangePasswordModal } from '../inventory/modals/ChangePasswordModal';
import '../shared/pharmacyMotion.css';
import { useUnifiedWorkspace } from './unified/useUnifiedWorkspace';
import type { UnifiedPharmacistWorkspaceProps } from './unified/unifiedShared';
import { UnifiedSidebar } from './unified/UnifiedSidebar';
import { UnifiedTopBar, UnifiedHeaderBanner, UnifiedKpiRow } from './unified/UnifiedHeader';
import { UnifiedContent } from './unified/UnifiedContent';
import { UnifiedShellV2 } from './unified/UnifiedShellV2';

export type { UnifiedPharmacistWorkspaceProps };

export const UnifiedPharmacistWorkspace: React.FC<UnifiedPharmacistWorkspaceProps> = (props) => {
  const w = useUnifiedWorkspace(props);
  const v2 = useUiPrefs().theme === 'v2';
  const { designation, displayName, initials, isChangePasswordOpen, isMyProfileOpen, role, setIsChangePasswordOpen, setIsMyProfileOpen, user } = w;
  // new look (section 21, P1): the HMS shell with a rail and one header row; its account menu has My Profile and Change Password
  if (v2) {
    return (
      <UnifiedShellV2 w={w}>
        <UnifiedContent w={w} />
      </UnifiedShellV2>
    );
  }
  return (
    <div
      className="hms-motion"
      style={{
        display: 'flex',
        height: '100vh',
        width: '100vw',
        overflow: 'hidden',
        background: '#f9fafb',
        fontFamily: 'Inter, sans-serif',
      }}
    >
      {/* ============================================================ */}
      {/* UNIFIED NESTED SIDEBAR (260px, Matching Inventory Manager)  */}
      {/* ============================================================ */}
      <UnifiedSidebar w={w} />

      {/* ============================================================ */}
      {/* MAIN CONTENT AREA                                            */}
      {/* ============================================================ */}
      <main
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          overflowY: 'auto',
          background: '#f9fafb',
        }}
      >
        {/* Sticky Top Bar (52px, HMS Design Bible Spec) */}
        <UnifiedTopBar w={w} />

        {/* Master Body Container */}
        <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* ============================================================ */}
          {/* HEADER BANNER CARD                                           */}
          {/* ============================================================ */}
          <UnifiedHeaderBanner w={w} />

          {/* ============================================================ */}
          {/* THE 4 MASTER KPI CARDS (Option C: Strictly 4 Cards)           */}
          {/* ============================================================ */}
          <UnifiedKpiRow w={w} />

          {/* ============================================================ */}
          {/* OPERATIONAL WORKSPACE VIEWS CONTAINER                         */}
          {/* ============================================================ */}
          <UnifiedContent w={w} />
        </div>
      </main>

      {/* Staff Profile Details Modal */}
      <MyProfileModal
        isOpen={isMyProfileOpen}
        onClose={() => setIsMyProfileOpen(false)}
        user={user}
        role={(role || RoleType.PHARMACIST) as RoleType}
        displayName={displayName}
        designation={designation}
        initials={initials}
        onChangePasswordClick={() => setIsChangePasswordOpen(true)}
      />

      {/* Change Password Modal */}
      <ChangePasswordModal
        isOpen={isChangePasswordOpen}
        onClose={() => setIsChangePasswordOpen(false)}
      />
    </div>
  );
};

export default UnifiedPharmacistWorkspace;
