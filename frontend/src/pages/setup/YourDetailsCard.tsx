// My profile on a client copy (decision 17 Nov 2026): the Hospital Admin's own details (name, mobile, designation), saved on
// the server. Shown only to the Hospital Admin of a client copy; it is the "Your details" line of Onboarding progress.
import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { HMS, HmsButton, HmsNotice, PANEL, SECTION_LABEL } from '../../components/hms';
import api from '../../services/api';
import { instanceInfo } from '../../services/signInService';
import { useAuth } from '../../context/AuthContext';

type Errors = Record<string, string>;
type Key = 'name' | 'mobile' | 'designation';
const INPUT: React.CSSProperties = { width: '100%', height: '40px', padding: '0 12px', border: `1px solid ${HMS.border}`, borderRadius: '8px', fontSize: '14px', boxSizing: 'border-box' };
const LABEL: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px', fontWeight: 600 };

export const YourDetailsCard: React.FC = () => {
  const { user } = useAuth();
  const [show, setShow] = useState(false);
  const [f, setF] = useState({ name: '', email: '', mobile: '', designation: '' });
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');

  useEffect(() => {
    if (!user || !['HOSPITAL_ADMIN', 'SUPER_ADMIN'].includes(String(user.role))) return;
    let live = true;
    instanceInfo()
      .then(async (i) => {
        if (i.instance !== 'client' || !i.onboarded) return;
        const s = (await api.get('/onboarding/setup/')).data;
        if (!live) return;
        setF({ name: s.profile.name || '', email: s.profile.email || '', mobile: s.profile.mobile || '', designation: s.profile.designation || '' });
        setShow(true);
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [user]);
  if (!show) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setSaved('');
    try {
      await api.post('/onboarding/setup/profile/', { name: f.name, mobile: f.mobile, designation: f.designation });
      setSaved('Your details are saved.');
    } catch (err) {
      const d = (err as { response?: { data?: { errors?: Errors } } })?.response?.data;
      setErrors(d?.errors || { '': 'Could not save. Check your connection and try again.' });
    } finally {
      setBusy(false);
    }
  };
  const field = (k: Key, label: string, required = false) => (
    <label style={LABEL}>
      <span>{label}{required ? ' *' : ''}</span>
      <input style={{ ...INPUT, borderColor: errors[k] ? '#dc2626' : HMS.border }} value={f[k]} aria-invalid={!!errors[k]}
        onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      {errors[k] && <span style={{ color: '#dc2626', fontWeight: 500 }}>{errors[k]}</span>}
    </label>
  );

  return (
    <form onSubmit={save} noValidate style={{ ...PANEL, padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px', marginBottom: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={SECTION_LABEL}>Your details</span>
        <HmsButton variant="primary" icon={Save} submit disabled={busy}>{busy ? 'Saving…' : 'Save'}</HmsButton>
      </div>
      {saved && <div role="status"><HmsNotice tone="green">{saved}</HmsNotice></div>}
      {errors[''] && <div role="alert"><HmsNotice tone="red">{errors['']}</HmsNotice></div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
        {field('name', 'Full name', true)}
        <label style={LABEL}>
          <span>Email (sign-in)</span>
          <input style={{ ...INPUT, background: HMS.subtle }} value={f.email} readOnly />
        </label>
        {field('mobile', 'Mobile', true)}
        {field('designation', 'Designation')}
      </div>
    </form>
  );
};

export default YourDetailsCard;
