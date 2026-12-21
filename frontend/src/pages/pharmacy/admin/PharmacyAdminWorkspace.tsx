// Pharmacy · admin: the workspace. Its state lives in ./workspace/usePharmacyAdmin.tsx and each section in its own file under ./workspace/
// (split with no change in behaviour, docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { ClientOr } from '../../setup/ClientOr';
import { ImportPanel } from '../../setup/ImportPanel';
import { DepartmentStockSection } from '../../../components/inventory/DepartmentStockSection';
import { DepartmentRequisitions } from '../../../components/inventory/DepartmentRequisitions';
import { NewJoinersSection } from '../../../components/staff/StaffRosterSections';
import { Store, CheckCircle2, X } from 'lucide-react';
import { PharmacyStaffModal } from './PharmacyStaffModal';
import { RoleType } from '../../../types';
import { MyProfileModal } from '../inventory/modals/MyProfileModal';
import { ChangePasswordModal } from '../inventory/modals/ChangePasswordModal';
import '../shared/pharmacyMotion.css';
import { usePharmacyAdmin } from './workspace/usePharmacyAdmin';
import { FOCUS_CSS } from './workspace/adminShared';
import { AdmSidebar, AdmTopBar, AdmBanner, AdmKpiRow } from './workspace/AdmChrome';
import { AdmOverview } from './workspace/AdmOverview';
import { AdmList } from './workspace/AdmList';
import { AdmDetailPanel } from './workspace/AdmDetailPanel';
import { AdmAssignShiftModal, AdmShortcutsModal } from './workspace/AdmModals';
import { AdmShellV2 } from './workspace/AdmShellV2';

export const PharmacyAdminWorkspace: React.FC = () => {
  const w = usePharmacyAdmin();
  const { activeTab, designation, displayName, editingStaffForModal, handleStaffSaved, initials, isChangePasswordOpen, isMyProfileOpen, isStaffModalOpen, md, role, setEditingStaffForModal, setIsChangePasswordOpen, setIsMyProfileOpen, setIsStaffModalOpen, setSuccessToast, successToast, user } = w;
  // The pages and the pop-ups: the same in the old look and the new look (section 21, phase P7)
  const sections = (
    <>
    {/* SECTION A: OVERVIEW TAB CONTENT */}
    <AdmOverview w={w} />

    {/* Central inventory §14.2: the Pharmacy's own stock from the ledger; request from the Central Store; batch
        actions (controlled drugs: the Pharmacy Admin, with a witness) */}
    {activeTab === 'stock' && (
      <>
        {/* client onboarding: before go-live the pharmacy enters the stock already on its shelves (not on the demo) */}
        <ClientOr demo={null} client={<div style={{ marginBottom: '16px' }}><ImportPanel only={['OPENING_STOCK', 'MEDICINES']} title="Medicine list and opening stock" /></div>} />
        <DepartmentStockSection department="PHARMACY" batchActions />
      </>
    )}
    {activeTab === 'requisitions' && <DepartmentRequisitions department="PHARMACY" />}
    {activeTab === 'joiners' && <NewJoinersSection department="PHARMACY" />}

    {/* SECTION M: MASTER-DETAIL — compact list (left) drives a wide detail panel (right) on every list tab */}
    {md && (
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(340px, 1fr) minmax(0, 2.3fr)', gap: '16px', alignItems: 'start' }}>
        {/* Left: list */}
        <AdmList w={w} />

        {/* Right: detail */}
        <AdmDetailPanel w={w} />
      </div>
    )}
    </>
  );
  const assignDialog = (
    <AdmAssignShiftModal w={w} />
  );
  const staffDialog = (
    <PharmacyStaffModal
      isOpen={isStaffModalOpen}
      onClose={() => {
        setIsStaffModalOpen(false);
        setEditingStaffForModal(null);
      }}
      onStaffSaved={handleStaffSaved}
      editingStaff={editingStaffForModal}
    />
  );

  // New look (phase P7): the HMS shell with a short rail; its account menu has My Profile, Change Password and the "?" list
  if (w.v2) {
    return (
      <AdmShellV2 w={w}>
        {sections}
        {assignDialog}
        {staffDialog}
      </AdmShellV2>
    );
  }
  return (
    <div className="pa-root hms-motion" style={{ display: 'flex', height: '100vh', width: '100vw', overflow: 'hidden', background: '#f9fafb', fontFamily: "'Inter', sans-serif", fontSize: '14px', color: '#111827' }}>
      {/* 1. Left Navigation Sidebar (260px, matching Clinical Pharmacist & Inventory Manager) */}
      <style>{FOCUS_CSS}</style>
      <AdmSidebar w={w} />

      {/* 2. Main Workspace Body */}
      <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
        {/* Sticky Top Bar (52px) */}
        <AdmTopBar w={w} />

        {/* Scrollable Content Container */}
        <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Success Toast Banner */}
          {successToast && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 18px',
                borderRadius: '12px',
                backgroundColor: '#f0fdf4',
                border: '1px solid #86efac',
                boxShadow: '0 4px 12px rgba(22, 163, 74, 0.1)',
                animation: 'fadeIn 0.2s ease-in'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: '#dcfce7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <CheckCircle2 size={18} color="#16a34a" />
                </div>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#166534' }}>{successToast.message}</div>
                  {successToast.sub && <div style={{ fontSize: '12px', color: '#15803d', marginTop: '2px' }}>{successToast.sub}</div>}
                </div>
              </div>
              <button
                onClick={() => setSuccessToast(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#16a34a', padding: '4px' }}
              >
                <X size={16} />
              </button>
            </div>
          )}

          {/* Header Banner */}
          <AdmBanner w={w} />

          {/* Exactly 4 KPI cards — Revenue lives in Reports */}
          <AdmKpiRow w={w} />

          {sections}
        </div>
      </main>

      {/* SHIFT ASSIGNMENT MODAL */}
      {assignDialog}
      <MyProfileModal
        isOpen={isMyProfileOpen}
        onClose={() => setIsMyProfileOpen(false)}
        user={user}
        role={(role || RoleType.DEPARTMENT_ADMIN) as RoleType}
        displayName={displayName}
        designation={designation}
        initials={initials}
        onChangePasswordClick={() => {
          setIsMyProfileOpen(false);
          setIsChangePasswordOpen(true);
        }}
      />
      <ChangePasswordModal isOpen={isChangePasswordOpen} onClose={() => setIsChangePasswordOpen(false)} />

      {/* KEYBOARD SHORTCUTS (press ?) */}
      <AdmShortcutsModal w={w} />

      {/* PHARMACY STAFF ADD / EDIT / ONBOARDING MODAL */}
      {staffDialog}
    </div>
  );
};

export default PharmacyAdminWorkspace;
