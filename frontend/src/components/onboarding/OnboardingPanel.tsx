// "Onboard your hospital": the side panel a new hospital is set up from (client onboarding Phase 3).
// Six steps and a review page (OnboardingSteps.tsx); nothing is created until "Create hospital" on the review page, and
// the server checks everything again. Afterwards the Hospital Admin's one-time password is shown once.
// Keyboard: Enter = next step, Esc = close (asks first if anything was typed), Tab stays inside the panel.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, X } from 'lucide-react';
import { HMS, HmsBadge, HmsButton, HmsNotice, SECTION_LABEL } from '../hms';
import { OnboardingStep } from './OnboardingSteps';
import { OnboardingRefused, REVIEW, STEPS, emptyForm, onboardingService, stepOf, validateStep } from '../../services/onboardingService';
import type { FieldErrors, OnboardingForm, OnboardingOptions, OnboardingResult } from '../../services/onboardingService';

const BOX: React.CSSProperties = { border: `1px solid ${HMS.border}`, borderRadius: '10px', overflow: 'hidden' };
const BOX_HEAD: React.CSSProperties = { ...SECTION_LABEL, padding: '10px 14px', background: HMS.subtle, borderBottom: `1px solid ${HMS.border}` };

export const OnboardingPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [options, setOptions] = useState<OnboardingOptions | null>(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState<OnboardingForm | null>(null);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [result, setResult] = useState<OnboardingResult | null>(null);
  const [saved, setSaved] = useState(false);
  const [nag, setNag] = useState(false);
  const [copied, setCopied] = useState(false);
  const blank = useMemo(() => (options ? JSON.stringify(emptyForm(options)) : ''), [options]);
  const dirty = !!form && JSON.stringify(form) !== blank;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    onboardingService.options()
      .then((o) => { setOptions(o); setForm(emptyForm(o)); })
      .catch(() => setLoadError('Could not reach the hospital server. Check your connection and try again.'));
    return () => before?.focus?.();   // focus returns to the button that opened the panel
  }, []);

  // a new step starts at its top, on its first field (or on the first field that needs fixing)
  useEffect(() => {
    if (!form || result) return;
    bodyRef.current?.scrollTo({ top: 0 });
    const target = bodyRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]') || bodyRef.current?.querySelector<HTMLElement>('input:not([type="file"]):not(:disabled), select, textarea');
    target?.focus();
  }, [step, !!form, result]);   // eslint-disable-line react-hooks/exhaustive-deps

  const update = (change: (f: OnboardingForm) => OnboardingForm) => {
    setForm((f) => (f ? change(f) : f));
    setConfirmClose(false);
  };

  const tryClose = () => {
    if (busy) return;
    if (result) {
      if (!saved) { setNag(true); return; }
      window.location.assign('/login');   // the sign-in page now shows the hospital
      return;
    }
    if (dirty && !confirmClose) { setConfirmClose(true); return; }
    onClose();
  };

  const goTo = (n: number) => { setErrors({}); setStep(n); };

  const next = () => {
    if (!form || !options) return;
    const found = validateStep(step, form, options);
    setErrors(found);
    if (Object.keys(found).length) {
      window.setTimeout(() => bodyRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0);
      return;
    }
    setStep(step + 1);
    setReached((r) => Math.max(r, step + 1));
  };

  const create = async () => {
    if (!form || !options || busy) return;
    for (let s = 0; s < REVIEW; s++) {
      const found = validateStep(s, form, options);
      if (Object.keys(found).length) { setErrors(found); setStep(s); return; }
    }
    setBusy(true);
    setErrors({});
    try {
      setResult(await onboardingService.create(form));
    } catch (e) {
      const refused = e instanceof OnboardingRefused ? e.errors : { '': 'The hospital could not be set up. Try again.' };
      setErrors(refused);
      setStep(Math.min(...Object.keys(refused).map(stepOf)));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (step === REVIEW) void create();
    else next();
  };

  const trap = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); tryClose(); return; }
    if (e.key !== 'Tab') return;
    const items = panelRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled):not([tabindex="-1"]), select, textarea, a[href]');
    if (!items || !items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const copy = () => {
    if (!result) return;
    navigator.clipboard?.writeText(result.admin.oneTimePassword).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 2500); }).catch(() => undefined);
  };

  const header = (title: string, description: string) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', padding: '20px 24px 16px', borderBottom: `1px solid ${HMS.border}` }}>
      <div>
        <h2 style={{ fontSize: '20px', fontWeight: 600, color: HMS.text, margin: 0 }}>{title}</h2>
        <p style={{ fontSize: '13px', color: HMS.textSecondary, margin: '4px 0 0' }}>{description}</p>
      </div>
      <button type="button" onClick={tryClose} disabled={busy} aria-label="Close (Esc)" title="Close (Esc)" style={{ background: 'none', border: 'none', cursor: 'pointer', color: HMS.textSecondary, padding: '4px', borderRadius: '6px', display: 'flex' }}>
        <X size={20} />
      </button>
    </div>
  );
  const BODY: React.CSSProperties = { flex: 1, overflowY: 'auto', padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: '16px' };
  const FOOT: React.CSSProperties = { padding: '16px 24px', borderTop: `1px solid ${HMS.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' };

  let content: React.ReactNode;
  if (result) {
    content = (
      <>
        {header(`${result.hospital.name} is set up`, `${result.plan} plan · ${result.modules.length} modules switched on.`)}
        <div style={BODY}>
          <HmsNotice tone="green">The hospital is created. Give the sign-in below to the Hospital Admin.</HmsNotice>
          <div style={BOX}>
            <div style={BOX_HEAD}>Hospital Admin sign-in</div>
            <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '14px' }}>
              <div><span style={{ color: HMS.textSecondary }}>Name </span><strong>{result.admin.name}</strong></div>
              <div><span style={{ color: HMS.textSecondary }}>Email </span><strong style={{ overflowWrap: 'anywhere' }}>{result.admin.email}</strong></div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <span style={{ color: HMS.textSecondary }}>One-time password</span>
                <code data-testid="one-time-password" style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '16px', fontWeight: 700, padding: '6px 10px', borderRadius: '8px', background: HMS.subtle, border: `1px solid ${HMS.border}`, letterSpacing: '0.04em' }}>{result.admin.oneTimePassword}</code>
                <HmsButton size="sm" icon={copied ? Check : Copy} onClick={copy}>{copied ? 'Copied' : 'Copy'}</HmsButton>
              </div>
            </div>
          </div>
          <HmsNotice tone="amber">This password is shown only now. Copy it or write it down. It works once: they set their own password at first sign-in.</HmsNotice>
          <div style={BOX}>
            <div style={BOX_HEAD}>Switched on</div>
            <div style={{ padding: '12px 14px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {result.modules.map((m) => <HmsBadge key={m.key} tone={result.addedForANeed.some((a) => a.key === m.key) ? 'amber' : 'blue'}>{m.name}</HmsBadge>)}
            </div>
            {result.addedForANeed.length > 0 && (
              <div style={{ padding: '0 14px 12px', fontSize: '13px', color: HMS.textSecondary }}>Added because another module needs them: {result.addedForANeed.map((m) => m.name).join(', ')}.</div>
            )}
          </div>
          <div style={BOX}>
            <div style={BOX_HEAD}>What happens next</div>
            <ol style={{ margin: 0, padding: '12px 14px 12px 34px', fontSize: '14px', lineHeight: 1.7, color: HMS.text }}>
              <li>The Hospital Admin signs in with the email and one-time password, and sets their own password.</li>
              <li>They build the campus (buildings to beds) and add each department's admin and staff.</li>
              <li>Each department fills in its own setup: prices, tests, medicines and so on.</li>
            </ol>
          </div>
        </div>
        <div style={FOOT}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', color: nag && !saved ? '#dc2626' : HMS.text, cursor: 'pointer' }}>
            <input type="checkbox" checked={saved} onChange={(e) => { setSaved(e.target.checked); setNag(false); }} />
            I have saved the one-time password
          </label>
          <HmsButton variant="primary" icon={ArrowRight} disabled={!saved} onClick={tryClose}>Go to sign in</HmsButton>
        </div>
      </>
    );
  } else if (!options || !form) {
    content = (
      <>
        {header('Onboard your hospital', 'Six short steps set up a new hospital.')}
        <div style={BODY}>{loadError ? <HmsNotice tone="red">{loadError}</HmsNotice> : <div style={{ fontSize: '14px', color: HMS.textSecondary }}>Loading…</div>}</div>
        <div style={{ ...FOOT, justifyContent: 'flex-end' }}><HmsButton onClick={onClose}>Close</HmsButton></div>
      </>
    );
  } else if (options.blocked) {
    content = (
      <>
        {header('Onboard your hospital', 'Six short steps set up a new hospital.')}
        <div style={BODY}><HmsNotice tone="amber">{options.blocked}</HmsNotice></div>
        <div style={{ ...FOOT, justifyContent: 'flex-end' }}><HmsButton onClick={onClose}>Close</HmsButton></div>
      </>
    );
  } else {
    content = (
      <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
        {header('Onboard your hospital', 'Six short steps and a review. Everything can be changed later by the Hospital Admin.')}
        <nav aria-label="Steps" style={{ display: 'flex', gap: '6px', padding: '10px 24px', borderBottom: `1px solid ${HMS.divider}`, overflowX: 'auto', flexShrink: 0 }}>
          {STEPS.map((name, i) => {
            const current = i === step;
            const open = i <= reached && !busy;
            return (
              <button key={name} type="button" disabled={!open} aria-current={current ? 'step' : undefined} title={name} onClick={() => goTo(i)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '32px', padding: '0 10px', borderRadius: '9999px', fontSize: '13px', fontWeight: 600, whiteSpace: 'nowrap', cursor: open ? 'pointer' : 'default',
                  background: current ? HMS.primaryTint : '#ffffff', color: current ? HMS.primaryStrong : open ? HMS.text : HMS.textMuted, border: `1px solid ${current ? HMS.primaryBorder : HMS.border}` }}>
                {i < reached && !current ? <Check size={14} aria-hidden /> : <span aria-hidden>{i + 1}</span>}
                {current && <span>{name}</span>}
              </button>
            );
          })}
        </nav>
        <div ref={bodyRef} style={BODY}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '10px' }}>
            <h3 style={{ fontSize: '16px', fontWeight: 600, margin: 0 }}>{STEPS[step]}</h3>
            <span style={{ fontSize: '12px', color: HMS.textSecondary }}>Step {step + 1} of {STEPS.length}</span>
          </div>
          <OnboardingStep step={step} form={form} update={update} errors={errors} options={options} goTo={goTo} />
        </div>
        <div style={FOOT}>
          {confirmClose ? (
            <>
              <span style={{ fontSize: '14px', color: '#b45309', fontWeight: 600 }}>Close and lose what you typed?</span>
              <span style={{ display: 'flex', gap: '10px' }}>
                <HmsButton onClick={() => setConfirmClose(false)}>Keep editing</HmsButton>
                <HmsButton variant="danger" onClick={onClose}>Discard</HmsButton>
              </span>
            </>
          ) : (
            <>
              <HmsButton icon={ArrowLeft} disabled={step === 0 || busy} onClick={() => goTo(step - 1)}>Back</HmsButton>
              {step === REVIEW
                ? <HmsButton variant="primary" submit disabled={busy}>{busy ? 'Creating…' : 'Create hospital'}</HmsButton>
                : <HmsButton variant="primary" submit>Next <ArrowRight size={18} /></HmsButton>}
            </>
          )}
        </div>
      </form>
    );
  }

  return (
    <div className="hms-side-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) tryClose(); }} onKeyDown={trap}
      style={{ position: 'fixed', inset: 0, background: 'rgba(17,24,39,0.45)', zIndex: 1000, display: 'flex', justifyContent: 'flex-end' }}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-label="Onboard your hospital" tabIndex={-1} className="hms-side-panel"
        style={{ width: '680px', maxWidth: '100%', height: '100%', background: '#ffffff', borderLeft: `1px solid ${HMS.border}`, display: 'flex', flexDirection: 'column', outline: 'none', boxShadow: '-12px 0 32px -12px rgba(15,23,42,0.25)' }}>
        {content}
      </div>
    </div>
  );
};

export default OnboardingPanel;
