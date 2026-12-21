// My profile on a client copy (demo-data sweep, 17 Nov 2026). The demo's profile page matches the signed-in person against
// North Hospital's sample staff list, so a client's staff would see a demo person's details. Here everything comes from the
// person's own sign-in record; the HR self-service part (leave, attendance, payslips…) is the same, server-backed portal.
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, KeyRound, LogOut } from 'lucide-react';
import { HMS, HmsBadge, HmsButton, HmsNotice, HmsRow, HmsSection, PANEL, initialsOf } from '../../components/hms';
import { HospitalMark } from '../../components/onboarding/HospitalMark';
import { useHospitalBrand } from '../../components/onboarding/useHospitalBrand';
import { useAuth } from '../../context/AuthContext';
import { ChangePasswordModal } from '../pharmacy/inventory/modals/ChangePasswordModal';
import { SelfServicePortal } from '../profile/SelfServicePortal';
import { YourDetailsCard } from './YourDetailsCard';

const roleLabel = (r: string) => r.toLowerCase().split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

export const ClientMyProfilePage: React.FC = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const brand = useHospitalBrand();
  const [tab, setTab] = useState<'profile' | 'self'>('profile');
  const [pwOpen, setPwOpen] = useState(false);
  const [toast, setToast] = useState('');
  if (!user) return null;
  const name = `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email;
  const depts = user.assignedDepartments?.length ? user.assignedDepartments : user.departmentName ? [user.departmentName] : [];
  const show = (m: string) => { setToast(m); setTimeout(() => setToast(''), 3000); };

  return (
    <div className="hms-root" style={{ minHeight: '100vh', background: HMS.page, color: HMS.text, fontSize: '14px' }}>
      <header style={{ height: '64px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', padding: '0 24px', background: '#fff', borderBottom: `1px solid ${HMS.border}` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <HmsButton size="sm" icon={ArrowLeft} onClick={() => navigate(-1)}>Back</HmsButton>
          {brand && <HospitalMark name={brand.name} logoUrl={brand.logoUrl} size={32} />}
          <span style={{ fontWeight: 700 }}>{brand?.name}</span>
        </div>
        <HmsButton size="sm" icon={LogOut} onClick={() => { logout(); navigate('/login'); }}>Sign out</HmsButton>
      </header>
      <main style={{ maxWidth: '1100px', margin: '24px auto 48px', padding: '0 24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <section style={{ ...PANEL, padding: '20px', display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
          <div aria-hidden style={{ width: '56px', height: '56px', borderRadius: '9999px', background: HMS.primaryTint, color: HMS.primaryStrong, display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: '18px' }}>{initialsOf(name)}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ fontSize: '22px', fontWeight: 700, margin: 0 }}>{name}</h1>
            <div style={{ color: HMS.textSecondary, marginTop: '2px' }}>{roleLabel(String(user.role))}{depts.length ? ` · ${depts.join(', ')}` : ''}</div>
          </div>
          <HmsBadge tone="green">ACTIVE</HmsBadge>
          <HmsButton size="sm" icon={KeyRound} onClick={() => setPwOpen(true)}>Change password</HmsButton>
        </section>

        <div role="tablist" style={{ display: 'flex', gap: '8px' }}>
          {([['profile', 'My details'], ['self', 'Leave, attendance and payslips']] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
              style={{ height: '34px', padding: '0 14px', borderRadius: '9999px', fontSize: '13px', fontWeight: 600, cursor: 'pointer',
                border: `1px solid ${tab === k ? HMS.primary : HMS.border}`, background: tab === k ? HMS.primary : '#fff', color: tab === k ? '#fff' : HMS.textSecondary }}>{l}</button>
          ))}
        </div>

        {toast && <div role="status"><HmsNotice tone="green">{toast}</HmsNotice></div>}
        {tab === 'profile' ? (
          <>
            <YourDetailsCard />
            <section style={PANEL}>
              <HmsSection title="Sign-in">
                <HmsRow label="Email (sign-in)" value={user.email || '—'} />
                <HmsRow label="Username" value={user.username || '—'} />
                <HmsRow label="Mobile" value={user.phoneNumber || '—'} />
                <HmsRow label="Role" value={roleLabel(String(user.role))} />
                <HmsRow label="Departments" value={depts.join(', ') || '—'} last />
              </HmsSection>
            </section>
            <div style={{ fontSize: '12px', color: HMS.textSecondary }}>Employment details (designation, joining date, grade) are kept by HR on your staff record.</div>
          </>
        ) : (
          <SelfServicePortal onShowToast={show} />
        )}
      </main>
      <ChangePasswordModal isOpen={pwOpen} onClose={() => setPwOpen(false)} onSuccess={() => show('Your password has been changed.')} />
    </div>
  );
};

export default ClientMyProfilePage;
