// My profile card, opened from the name in the top bar of every workspace (HmsShell, Pharmacy workspaces).
// 17 Dec 2026: it shows only the person's own sign-in record — the same details as the profile page's "Sign-in" section.
// Before, it matched the person against a browser-only staff list and filled every gap with sample data (a birth date,
// an address, an emergency contact, a joining date, a department…), so every new staff member saw the same invented
// details. A value the record does not hold says "Not recorded". The HR record (joining date, contract, leave) is on the
// profile page under Self service; it is not read here because opening it creates a draft HR record for a new login.
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, KeyRound } from 'lucide-react';
import { HmsBadge, HmsButton, HmsModal, HmsRow, HmsSection, HMS } from '../../../../components/hms';
import { User, RoleType } from '../../../../types';
import { brandName } from '../../../../components/onboarding/useHospitalBrand';

interface MyProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  role: RoleType;
  displayName: string;
  designation: string;
  initials: string;
  onChangePasswordClick?: () => void;
}

const NOT_RECORDED = 'Not recorded';
const shown = (v?: string | null) => (v && v.trim()) || NOT_RECORDED;
const roleLabel = (r: string) => r.toLowerCase().split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

export const MyProfileModal: React.FC<MyProfileModalProps> = ({ isOpen, onClose, user, role, displayName, onChangePasswordClick }) => {
  const navigate = useNavigate();
  if (!isOpen) return null;

  const name = (user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : '') || displayName || user?.email || '';
  const depts = user?.assignedDepartments?.length ? user.assignedDepartments : user?.departmentName ? [user.departmentName] : [];
  const systemRole = String(user?.role || role || '');

  return (
    <HmsModal title="My profile" description={`${brandName('North Hospital')} · your sign-in details`} onClose={onClose} width={620}
      footer={<>
        {onChangePasswordClick && (
          <HmsButton icon={KeyRound} onClick={() => { onClose(); onChangePasswordClick(); }}>Change password</HmsButton>
        )}
        <HmsButton icon={ExternalLink} onClick={() => { onClose(); navigate('/profile'); }}>Open my profile page</HmsButton>
        <HmsButton variant="primary" onClick={onClose}>Close</HmsButton>
      </>}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
        <strong style={{ fontSize: '16px', color: HMS.text }}>{shown(name)}</strong>
        {systemRole && <HmsBadge tone="blue">{roleLabel(systemRole)}</HmsBadge>}
      </div>
      <HmsSection title="Sign-in">
        <HmsRow label="Full name" value={shown(name)} />
        <HmsRow label="Email (sign-in)" value={shown(user?.email)} />
        <HmsRow label="Username" value={shown(user?.username)} />
        <HmsRow label="Mobile" value={shown(user?.phoneNumber)} />
        <HmsRow label="Role" value={systemRole ? roleLabel(systemRole) : NOT_RECORDED} />
        <HmsRow label="Departments" value={depts.length ? depts.join(', ') : NOT_RECORDED} />
        <HmsRow label="Designation" value={shown(user?.designation)} />
        <HmsRow label="Employee ID" value={shown(user?.employeeId)} last />
      </HmsSection>
      <p style={{ fontSize: '13px', color: HMS.textSecondary, margin: '12px 0 0' }}>
        Joining date, contract and leave are on your profile page under Self service.
      </p>
    </HmsModal>
  );
};

export default MyProfileModal;
