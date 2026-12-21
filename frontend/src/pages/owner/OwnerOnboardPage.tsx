// The owner form (client onboarding Phase 3a): the HMS owner sets a client hospital up on this copy with three things:
// the hospital name, the Hospital Admin's email and the plan (plus any extra modules). The admin fills everything else on
// their setup page. Needs the owner key kept in this copy's backend/.env. HMS design bible tokens and shared components.
// Two tabs (docs/HEALTHRAY_GAP.md section 27): Requests — hospitals that asked from the sign-in page, approved or
// declined here (OwnerRequestsPanel) — and Set up directly, this form, unchanged.
import React, { useEffect, useState } from 'react';
import { HMS, HmsBadge, HmsButton, HmsNotice, HmsSubTabs, INPUT, PANEL } from '../../components/hms';
import '../../components/hms/hms.css';
import '../../components/onboarding/onboarding.css';
import { OnboardingRefused, onboardingService, resolveModules } from '../../services/onboardingService';
import type { FieldErrors, OnboardingOptions, OwnerForm, OwnerResult } from '../../services/onboardingService';
import { OwnerResultCard } from './OwnerResultCard';
import { BOX, HEAD } from './ownerStyles';
import { OwnerRequestsPanel } from './OwnerRequestsPanel';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const OwnerOnboardPage: React.FC = () => {
  const [options, setOptions] = useState<OnboardingOptions | null>(null);
  const [loadError, setLoadError] = useState('');
  // local testing only: the key can be pre-filled from frontend/.env.development (git-ignored); a real build never does
  const [f, setF] = useState<OwnerForm>({ ownerKey: import.meta.env.DEV ? import.meta.env.VITE_OWNER_KEY_PREFILL || '' : '', hospitalName: '', adminEmail: '', plan: '', extraModules: [] });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<OwnerResult | null>(null);
  const [tab, setTab] = useState<'requests' | 'direct'>('requests');

  useEffect(() => {
    document.title = 'Set up a client hospital';
    onboardingService.options().then(setOptions).catch(() => setLoadError('Could not reach the hospital server.'));
  }, []);

  const mods = options ? resolveModules(options, f.plan, f.extraModules) : null;
  const nameOf = (k: string) => options?.modules.find((m) => m.key === k)?.name || k;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const found: FieldErrors = {};
    if (!f.ownerKey.trim()) found.ownerKey = 'Enter the owner key.';
    if (f.hospitalName.trim().length < 3) found.hospitalName = 'Enter the hospital name.';
    if (!EMAIL.test(f.adminEmail.trim())) found.adminEmail = "Enter the Hospital Admin's email.";
    if (!f.plan) found.plan = 'Choose a plan.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      setResult(await onboardingService.createHospital({ ...f, hospitalName: f.hospitalName.trim(), adminEmail: f.adminEmail.trim() }));
    } catch (err) {
      setErrors(err instanceof OnboardingRefused ? err.errors : { '': 'The hospital could not be set up.' });
    } finally {
      setBusy(false);
    }
  };

  const err = (k: string) => errors[k] && <span role="alert" style={{ fontSize: '12px', color: '#dc2626' }}>{errors[k]}</span>;
  const field = (k: 'ownerKey' | 'hospitalName' | 'adminEmail', label: string, hint: string, type = 'text') => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <label htmlFor={`ow-${k}`} style={{ fontSize: '13px', fontWeight: 600, color: '#374151' }}>{label} <span style={{ color: '#dc2626' }}>*</span></label>
      <input id={`ow-${k}`} type={type} autoComplete="off" aria-invalid={!!errors[k]} style={{ ...INPUT, ...(errors[k] ? { borderColor: '#fca5a5' } : {}) }}
        value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      {errors[k] ? err(k) : <span style={{ fontSize: '12px', color: HMS.textSecondary }}>{hint}</span>}
    </div>
  );

  let body: React.ReactNode;
  if (result) {
    body = <OwnerResultCard result={result} />;
  } else if (!options) {
    body = loadError ? <HmsNotice tone="red">{loadError}</HmsNotice> : <div style={{ color: HMS.textSecondary }}>Loading…</div>;
  } else if (options.blocked) {
    body = <><h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>Set up a client hospital</h1><HmsNotice tone="amber">{options.blocked}</HmsNotice></>;
  } else if (!options.ownerFormOpen) {
    body = <><h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>Set up a client hospital</h1><HmsNotice tone="amber">The owner form is closed on this copy: no owner key is set in backend/.env. Set HMS_ONBOARDING_KEY, or use the onboard_hospital command.</HmsNotice></>;
  } else {
    body = (
      <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div>
          <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>Set up a client hospital</h1>
          <p style={{ fontSize: '13px', color: HMS.textSecondary, margin: '4px 0 0' }}>For the HMS owner. The Hospital Admin fills in everything else after signing in.</p>
        </div>
        {errors[''] && <div role="alert"><HmsNotice tone="red">{errors['']}</HmsNotice></div>}
        {field('hospitalName', 'Hospital name', 'The admin can change it later.')}
        {field('adminEmail', 'Hospital Admin email', 'Their sign-in. They add their own name later.', 'email')}
        <div style={BOX}>
          <div style={HEAD}>Plan</div>
          <div role="radiogroup" aria-label="Plan" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', padding: '14px' }}>
            {options.plans.map((p) => {
              const on = f.plan === p.key;
              return (
                <button key={p.key} type="button" role="radio" aria-checked={on} className="hms-signin-choice"
                  onClick={() => setF({ ...f, plan: p.key, extraModules: f.extraModules.filter((k) => !p.modules.includes(k)) })}
                  style={{ textAlign: 'left', padding: '10px 12px', borderRadius: '10px', cursor: 'pointer', background: on ? HMS.primaryTint : '#fff', border: `1px solid ${on ? HMS.primaryBorder : HMS.border}` }}>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: on ? HMS.primaryStrong : HMS.text }}>{p.name}</div>
                  <div style={{ fontSize: '12px', color: HMS.textSecondary }}>{p.modules.filter((k) => !options.modules.find((m) => m.key === k)?.always).map(nameOf).join(', ')}</div>
                </button>
              );
            })}
          </div>
          {errors.plan && <div style={{ padding: '0 14px 12px' }}>{err('plan')}</div>}
          <div style={{ padding: '0 14px 12px', fontSize: '12px', color: HMS.textSecondary }}>Every plan includes {options.modules.filter((m) => m.always).map((m) => m.name).join(', ')}.</div>
        </div>
        {f.plan && mods && (
          <div style={BOX}>
            <div style={HEAD}>Extra modules (optional)</div>
            {options.modules.filter((m) => !m.always && !mods.inPlan.has(m.key)).map((m) => {
              const need = mods.added.includes(m.key);
              return (
                <label key={m.key} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '9px 14px', borderBottom: `1px solid ${HMS.divider}`, fontSize: '14px' }}>
                  <input type="checkbox" checked={mods.on.includes(m.key)} disabled={need}
                    onChange={(e) => setF({ ...f, extraModules: e.target.checked ? [...f.extraModules, m.key] : f.extraModules.filter((k) => k !== m.key) })} />
                  <span style={{ flex: 1 }}><strong>{m.name}</strong> <span style={{ color: HMS.textSecondary }}>· {m.about}</span></span>
                  {need && <HmsBadge tone="amber">NEEDED</HmsBadge>}
                </label>
              );
            })}
            {options.modules.every((m) => m.always || mods.inPlan.has(m.key)) && <div style={{ padding: '10px 14px', fontSize: '13px', color: HMS.textSecondary }}>This plan already has every module.</div>}
          </div>
        )}
        {field('ownerKey', 'Owner key', 'From this copy\'s backend/.env (HMS_ONBOARDING_KEY).', 'password')}
        <HmsButton variant="primary" block submit disabled={busy}>{busy ? 'Setting up…' : 'Set up hospital'}</HmsButton>
      </form>
    );
  }

  return (
    <div className="hms-root hms-motion hms-signin" style={{ minHeight: '100vh', background: HMS.page, color: HMS.text, fontSize: '14px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '20px', padding: '40px 16px' }}>
      <div style={{ width: '960px', maxWidth: '100%' }}>
        <HmsSubTabs label="Owner page" value={tab} onChange={(k) => setTab(k as 'requests' | 'direct')}
          items={[{ key: 'requests', label: 'Requests' }, { key: 'direct', label: 'Set up directly' }]} />
      </div>
      {tab === 'requests'
        ? <OwnerRequestsPanel options={options} />
        : <div style={{ ...PANEL, width: '560px', maxWidth: '100%', padding: '28px', display: 'flex', flexDirection: 'column', gap: '16px', height: 'fit-content' }}>{body}</div>}
    </div>
  );
};

export default OwnerOnboardPage;
