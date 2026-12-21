// "Register your hospital" (docs/HEALTHRAY_GAP.md section 27, plan Task 3): a hospital asks to be set up. Nothing is
// created here: the request waits on the owner page (/owner → Requests), where the owner approves it (creates the
// hospital and its Hospital Admin login with a one-time password) or declines it. The reply is the same whether or not
// the email already has a login. Until the server takes requests (gap doc section 27.1) Send says so.
// Self sign-up (13 Dec 2026, test copies with HMS_SELF_SIGNUP): the server creates the hospital at once, and this page
// shows the owner's result card (hospital code, admin email, one-time password) instead of "Request received".
import React, { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { HmsButton, HmsNotice, PANEL } from '../../components/hms';
import { OnboardingRefused } from '../../services/onboardingService';
import type { OwnerResult } from '../../services/onboardingService';
import { registerHospital } from '../../services/accountRequestService';
import { T } from '../../styles/tokens';
import { OwnerResultCard } from '../owner/OwnerResultCard';
import { AuthLayout } from './AuthLayout';
import { AuthField, AuthRow, BackToSignIn, RequestSent, TrapField } from './AuthForm';
import { checkRegister, focusFirstError, topError } from './authRules';
import type { FieldErrors, RegisterForm } from './authRules';

const ORDER = ['hospitalName', 'city', 'beds', 'contactName', 'email', 'phone', 'note'];
const EMPTY: RegisterForm = { hospitalName: '', city: '', contactName: '', email: '', phone: '', beds: '', note: '', website: '' };

export const RegisterHospitalPage: React.FC = () => {
  const [f, setF] = useState<RegisterForm>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [created, setCreated] = useState<OwnerResult | null>(null);

  useEffect(() => { document.title = 'Register your hospital'; }, []);

  const set = (k: keyof RegisterForm) => (v: string) => {
    setF((old) => ({ ...old, [k]: v }));
    if (errors[k]) setErrors((old) => { const next = { ...old }; delete next[k]; return next; });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const found = checkRegister(f);
    setErrors(found);
    if (Object.keys(found).length) { focusFirstError(found, ORDER, 'rg'); return; }
    setBusy(true);
    try {
      const result = await registerHospital(f);
      if (result) setCreated(result);
      else setSent(true);
    } catch (err) {
      const refused = err instanceof OnboardingRefused ? err.errors : { '': 'The server could not take the request. Try again.' };
      setErrors(refused);
      focusFirstError(refused, ORDER, 'rg');
    } finally {
      setBusy(false);
    }
  };

  const top = topError(errors, ORDER);
  const field = (k: keyof RegisterForm, label: string, extra: Partial<React.ComponentProps<typeof AuthField>> = {}) => (
    <AuthField id={`rg-${k}`} label={label} value={f[k]} onChange={set(k)} error={errors[k]} {...extra} />
  );

  return (
    <AuthLayout>
      <div className="hms-signin-card" style={{ ...PANEL, width: '480px', maxWidth: '100%', padding: '28px 28px 24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {created ? (
          <OwnerResultCard result={created} />
        ) : sent ? (
          <RequestSent>
            Thank you, {f.contactName.trim()}. We will contact you at <strong>{f.email.trim()}</strong> to set up <strong>{f.hospitalName.trim()}</strong>.
            Once it is set up, the Hospital Admin gets a sign-in with a one-time password.
          </RequestSent>
        ) : (
          <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: '16px', position: 'relative' }}>
            <BackToSignIn />
            <div>
              <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>Register your hospital</h1>
              <p style={{ fontSize: '13px', color: T['text-secondary'], margin: '4px 0 0' }}>Send your hospital's details to get started.</p>
            </div>
            {top && <div role="alert"><HmsNotice tone="red">{top}</HmsNotice></div>}
            {field('hospitalName', 'Hospital name', { required: true, autoComplete: 'organization', maxLength: 200 })}
            <AuthRow>
              {field('city', 'City', { required: true, autoComplete: 'address-level2', maxLength: 100 })}
              {field('beds', 'Number of beds', { inputMode: 'numeric', maxLength: 5 })}
            </AuthRow>
            {field('contactName', 'Your name', { required: true, autoComplete: 'name', maxLength: 150 })}
            <AuthRow>
              {field('email', 'Email', { required: true, type: 'email', autoComplete: 'email', inputMode: 'email', maxLength: 254 })}
              {field('phone', 'Mobile number', { required: true, type: 'tel', autoComplete: 'tel', inputMode: 'tel', maxLength: 16 })}
            </AuthRow>
            {field('note', 'Anything we should know', { multiline: true, maxLength: 500, hint: 'Departments you need, when you want to start. Up to 500 characters.' })}
            <TrapField value={f.website} onChange={set('website')} />
            <HmsButton variant="primary" icon={Send} block submit disabled={busy}>{busy ? 'Sending…' : 'Send request'}</HmsButton>
          </form>
        )}
      </div>
    </AuthLayout>
  );
};

export default RegisterHospitalPage;
