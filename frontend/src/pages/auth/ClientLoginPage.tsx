// The plain sign-in page (client onboarding Phase 2; HMS design bible Section 19 tokens, buttons, forms, motion).
// Email and password only: no department cards and no staff names before sign-in. The server decides where each person
// lands; someone with more than one workspace chooses after signing in. A login on a temporary password is asked for a
// new one by the app's password gate. A new hospital is set up by the owner, not from this page (decided 17 Nov 2026);
// the new-hospital sign-up link (6 Dec 2026) was hidden again on 18 Dec 2026 — our team onboards hospitals — and
// "Request access" was removed on 13 Dec 2026, so the page offers Sign in only. It sits in AuthLayout (brand panel +
// form card) for everyone.
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, LogIn } from 'lucide-react';
import { HMS, HmsBadge, HmsButton, HmsField, HmsModal, HmsNotice, INPUT, PANEL } from '../../components/hms';
import '../../components/hms/hms.css';
import '../../components/onboarding/onboarding.css';
import { useAuth } from '../../context/AuthContext';
import { refreshHospitalBrand } from '../../components/onboarding/useHospitalBrand';
import { T } from '../../styles/tokens';
import { SignInRefused, signIn } from '../../services/signInService';
import type { InstanceInfo } from '../../services/signInService';
import type { User } from '../../types';
import { lastWorkspace, preferredHome, rememberWorkspace } from '../../utils/workspaceMemory';
import { AuthLayout } from './AuthLayout';

const PRODUCT = 'Hospital Management System';
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export const ClientLoginPage: React.FC<{ info: InstanceInfo | null }> = ({ info }) => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { login, user: session } = useAuth();
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [triesLeft, setTriesLeft] = useState<number | null>(null);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [forgot, setForgot] = useState(false);
  const [choose, setChoose] = useState<User | null>(null);
  const [shake, setShake] = useState(0);
  const [entering, setEntering] = useState<{ id: string; route: string } | null>(null);
  const idRef = useRef<HTMLInputElement>(null);

  const hospital = info?.hospital || null;
  const notSetUp = info?.instance === 'client' && !info.onboarded;
  const lockedFor = Math.max(Math.ceil((lockedUntil - now) / 1000), 0);

  useEffect(() => { idRef.current?.focus(); }, []);
  useEffect(() => { document.title = hospital?.name ? `Sign in · ${hospital.name}` : `Sign in · ${PRODUCT}`; }, [hospital?.name]);
  useEffect(() => {
    if (!lockedUntil) return;
    const t = window.setInterval(() => {
      const at = Date.now();
      setNow(at);
      if (at >= lockedUntil) { setLockedUntil(0); setError(''); }   // the wait is over: the form opens again
    }, 1000);
    return () => window.clearInterval(t);
  }, [lockedUntil]);

  // Open the workspace only once the session holds this person: opened in the same step as sign-in, the route guard can
  // still see "nobody signed in" and send them back here.
  useEffect(() => {
    if (entering && session?.id === entering.id) navigate(entering.route);
  }, [entering, session?.id, navigate]);

  const open = (user: User, route: string) => {
    rememberWorkspace(user, route);
    navigate(route);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || lockedFor) return;
    if (!id.trim() || !password) {
      setError(!id.trim() ? 'Enter your email.' : 'Enter your password.');
      setShake((n) => n + 1);
      return;
    }
    setBusy(true);
    setError('');
    setTriesLeft(null);
    try {
      const { token, user } = await signIn(id.trim(), password);
      login(token, user);
      // Step 3 L8 (9 Dec 2026): the name and logo were read at page load, before the browser knew the hospital; read
      // them again now that the sign-in has named it, so the frame shows this hospital instead of "Hospital".
      refreshHospitalBrand();
      setPassword('');
      if ((user.workspaces || []).length > 1) {
        setChoose(user);
        setBusy(false);
      } else setEntering({ id: user.id, route: preferredHome(user) });   // stays "Signing in…" until the workspace has opened
    } catch (err) {
      setBusy(false);
      const refused = err instanceof SignInRefused ? err : new SignInRefused('Sign-in was refused.');
      if (refused.lockedSeconds) {
        setNow(Date.now());
        setLockedUntil(Date.now() + refused.lockedSeconds * 1000);
        setError('');
      } else {
        setError(refused.message);
        setTriesLeft(refused.triesLeft ?? null);
        setShake((n) => n + 1);
      }
    }
  };

  // the workspace the keyboard starts on: the one opened last in this browser, else the person's main one
  const start = choose ? preferredHome(choose) : '';
  const last = lastWorkspace(choose);

  return (
    <AuthLayout hospitalName={hospital?.name} logoUrl={hospital?.logoUrl}>
        <div className="hms-signin-card" style={{ ...PANEL, width: '420px', maxWidth: '100%', padding: '28px 28px 24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {choose ? (
            <>
              <div>
                <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>Continue as</h1>
                <p style={{ fontSize: '13px', color: HMS.textSecondary, margin: '4px 0 0' }}>
                  {`${choose.firstName} ${choose.lastName}`.trim() || choose.email}, you work in more than one place. Choose where to start; you can switch later.
                </p>
              </div>
              <div role="list" style={{ border: `1px solid ${HMS.border}`, borderRadius: '10px', overflow: 'hidden' }}>
                {(choose.workspaces || []).map((w, i, all) => (
                  <button key={w.route} type="button" role="listitem" className="hms-signin-choice" autoFocus={w.route === start || (!all.some((x) => x.route === start) && i === 0)}
                    onClick={() => open(choose, w.route)}
                    style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '12px 14px', background: T.surface, border: 'none', borderBottom: i === all.length - 1 ? 'none' : `1px solid ${HMS.divider}`, cursor: 'pointer', textAlign: 'left', fontSize: '14px', fontWeight: 600, color: HMS.text }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{w.name}</span>
                      {w.route === last ? <HmsBadge tone="blue">LAST USED</HmsBadge> : w.route === choose.homeRoute ? <HmsBadge tone="gray">MAIN</HmsBadge> : null}
                    </span>
                    <ArrowRight size={18} color={HMS.textMuted} aria-hidden />
                  </button>
                ))}
              </div>
            </>
          ) : (
            <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>Sign in</h1>
                <p style={{ fontSize: '13px', color: HMS.textSecondary, margin: '4px 0 0' }}>Use the email and password your hospital gave you.</p>
              </div>
              {params.get('loggedOut') === 'true' && !error && !lockedFor && <HmsNotice tone="green">You have signed out.</HmsNotice>}
              {notSetUp && <HmsNotice tone="blue">This system is not set up for a hospital yet. You will get your sign-in once it is.</HmsNotice>}
              {lockedFor > 0 && (
                <div role="alert"><HmsNotice tone="red">Too many wrong passwords. Try again in {clock(lockedFor)}, or ask your Hospital Admin to reset your password.</HmsNotice></div>
              )}
              {error && !lockedFor && (
                <div role="alert" key={shake} className="hms-signin-shake">
                  <HmsNotice tone="red">{error}{triesLeft !== null && triesLeft <= 2 ? ` ${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'} left before a 15-minute wait.` : ''}</HmsNotice>
                </div>
              )}
              <HmsField label="Email" htmlFor="si-id">
                <input id="si-id" ref={idRef} style={INPUT} type="text" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false}
                  value={id} onChange={(e) => setId(e.target.value)} placeholder="name@hospital.in" />
              </HmsField>
              <HmsField label="Password" htmlFor="si-pw">
                <div style={{ position: 'relative' }}>
                  <input id="si-pw" style={{ ...INPUT, paddingRight: '44px' }} type={showPassword ? 'text' : 'password'} autoComplete="current-password"
                    value={password} onChange={(e) => setPassword(e.target.value)} />
                  <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} title={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}
                    style={{ position: 'absolute', right: '4px', top: '4px', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: 'none', borderRadius: '8px', cursor: 'pointer', color: HMS.textSecondary }}>
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </HmsField>
              <HmsButton variant="primary" icon={LogIn} block submit disabled={busy || lockedFor > 0}>
                {busy ? 'Signing in…' : 'Sign in'}
              </HmsButton>
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <HmsButton variant="ghost" onClick={() => setForgot(true)}>Forgot password?</HmsButton>
              </div>
              {/* Sign in only: staff get their login from their Hospital Admin, and our team onboards new hospitals
                  (the new-hospital sign-up link hidden 18 Dec 2026; its page still exists). */}
            </form>
          )}
        </div>

      {forgot && (
        <HmsModal title="Forgot your password?" onClose={() => setForgot(false)} width={480}
          footer={<HmsButton variant="primary" data-autofocus onClick={() => setForgot(false)}>OK</HmsButton>}>
          <div style={{ fontSize: '14px', lineHeight: 1.6, color: HMS.text }}>
            Ask your <strong>Hospital Admin</strong> (or HR) to reset it. They will give you a one-time password. Sign in with it and you will be asked to set your own password straight away.
          </div>
          <HmsNotice tone="blue">Nobody at the hospital will ask you for your own password, by phone or message.</HmsNotice>
        </HmsModal>
      )}
    </AuthLayout>
  );
};

export default ClientLoginPage;
