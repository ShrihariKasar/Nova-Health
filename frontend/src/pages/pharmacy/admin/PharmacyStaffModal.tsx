// Pharmacy · admin · staff pop-up: the workspace. Its state lives in ./staff/useStaffForm.tsx and each section in its own file under ./staff/
// (split with no change in behaviour, docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Users, X } from 'lucide-react';
import { useStaffForm } from './staff/useStaffForm';
import type { PharmacyStaffModalProps } from './staff/staffShared';
import { StaffFormTop, StaffFormFooter } from './staff/StaffFormTop';
import { StaffTabPersonal } from './staff/StaffTabPersonal';
import { StaffTabProfessional, StaffTabStationing } from './staff/StaffTabsRoleStation';
import { StaffTabDocuments } from './staff/StaffTabDocuments';

export type { PharmacyStaffModalProps };

export const PharmacyStaffModal: React.FC<PharmacyStaffModalProps> = (props) => {
  const w = useStaffForm(props);
  if (!w.isOpen) return null;   // closed: draw nothing (the hooks above still run, as before the split)
  const { editingStaff, handleSave, isSubmitting, onClose } = w;
  return (
    <div
      onKeyDown={e => {
        // Esc closes the dialog (keyboard-first staff)
        if (e.key === 'Escape' && !isSubmitting) {
          e.stopPropagation();
          onClose();
        }
      }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(4px)',
        zIndex: 1050,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editingStaff ? `Edit pharmacy staff: ${editingStaff.name}` : 'Add or complete pharmacy staff'}
        tabIndex={-1}
        autoFocus
        style={{
          outline: 'none',
          width: '840px',
          maxWidth: '95vw',
          height: '86vh',
          maxHeight: '820px',
          minHeight: '600px',
          backgroundColor: '#ffffff',
          borderRadius: '16px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}
      >
        {/* Fixed Header */}
        <div
          style={{
            flexShrink: 0,
            padding: '18px 24px',
            borderBottom: '1px solid #e5e7eb',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: '#ffffff'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                backgroundColor: '#eff6ff',
                color: '#2563eb',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <Users size={22} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#111827' }}>
                {editingStaff ? `Edit Pharmacy Staff: ${editingStaff.name}` : 'Add / Complete Pharmacy Staff'}
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: '13px', color: '#6b7280' }}>
                Hospital Admin creates basic records (~30-35% info). Pharmacy Admin completes professional credentials, licensing & service stationing.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close (Esc)"
            title="Close (Esc)"
            style={{
              background: 'none',
              border: 'none',
              color: '#9ca3af',
              cursor: 'pointer',
              padding: '6px',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Form Container spanning fixed sub-header, scrollable body, and fixed footer */}
        <form
          onSubmit={handleSave}
          style={{
            display: 'flex',
            flexDirection: 'column',
            flex: 1,
            minHeight: 0,
            overflow: 'hidden'
          }}
        >
          {/* Fixed Upper Controls: Error, Pool Selector, Completion Meter & Tabs */}
          <StaffFormTop w={w} />

          {/* Scrollable Tab Form Body */}
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '20px 24px',
              minHeight: 0,
              scrollbarWidth: 'thin',
              scrollbarColor: '#cbd5e1 transparent'
            }}
          >
            {/* TAB 1: Personal & Contact Details */}
            <StaffTabPersonal w={w} />

            {/* TAB 2: Role & Professional Credentials */}
            <StaffTabProfessional w={w} />

            {/* TAB 3: Stationing & Shift Window */}
            <StaffTabStationing w={w} />

            {/* TAB 4: Statutory Compliance & Documents */}
            <StaffTabDocuments w={w} />

          </div>

          {/* Fixed Footer */}
          <StaffFormFooter w={w} />
        </form>
      </div>
    </div>
  );
};

export default PharmacyStaffModal;
