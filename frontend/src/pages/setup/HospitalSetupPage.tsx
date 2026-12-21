// "Set up your hospital" (client onboarding Phase 3b): the Hospital Admin's first page after signing in, until their part
// is done. Left: progress and the sections (each saved on its own, in any order). Right: the chosen section's form, built
// from the shared step screens. Below: the other departments, which need their admin and staff (Hospital Admin ›
// Departments). HMS design bible tokens and shared components; white and blue.
import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Circle, LayoutDashboard, Save } from 'lucide-react';
import { HMS, HmsBadge, HmsButton, HmsNotice, PANEL, SECTION_LABEL } from '../../components/hms';
import '../../components/hms/hms.css';
import '../../components/onboarding/onboarding.css';
import { HospitalMark } from '../../components/onboarding/HospitalMark';
import { refreshHospitalBrand } from '../../components/onboarding/useHospitalBrand';
import { OnboardingStep } from '../../components/onboarding/OnboardingSteps';
import { OnboardingRefused, resolveModules } from '../../services/onboardingService';
import type { FieldErrors, OnboardingForm } from '../../services/onboardingService';
import { STEP_OF, formFrom, setupService } from '../../services/setupService';
import type { SectionKey, SetupState } from '../../services/setupService';
import { instanceInfo } from '../../services/signInService';

const HEAD: React.CSSProperties = { ...SECTION_LABEL, padding: '12px 16px', borderBottom: `1px solid ${HMS.border}`, background: HMS.subtle };

/** `embedded`: shown inside the Hospital Admin workspace (its Onboarding progress tab), without the page's own top bar. */
/** `only`: show just these sections, as a plain details page (Hospital Admin › Hospital profile): no progress, no departments. */
export const HospitalSetupPage: React.FC<{ onOpenWorkspace?: () => void; embedded?: boolean; only?: SectionKey[]; title?: string }> = ({ onOpenWorkspace, embedded, only, title }) => {
  const [state, setState] = useState<SetupState | null>(null);
  const [loadError, setLoadError] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [section, setSection] = useState<SectionKey>(only?.[0] || 'hospital');
  const [form, setForm] = useState<OnboardingForm | null>(null);
  const [logoChanged, setLogoChanged] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');

  const load = useCallback(async () => {
    try {
      const [s, info] = await Promise.all([setupService.state(), instanceInfo()]);
      const url = info.hospital?.logoUrl || '';
      setLogoUrl(url);
      setState(s);
      setForm(formFrom(s, url));
      setLogoChanged(false);
      const firstOpen = s.progress.mine.find((m) => !m.done && (!only || only.includes(m.key)));
      if (firstOpen) setSection(firstOpen.key);
    } catch {
      setLoadError('The setup could not be loaded. Check your connection and try again.');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!embedded) document.title = 'Set up your hospital'; }, [embedded]);

  const pick = (k: SectionKey) => {
    if (busy || !state) return;
    setSection(k);
    setErrors({});
    setSaved('');
    setForm(formFrom(state, logoUrl));   // unsaved changes in another section are dropped on purpose: one section at a time
    setLogoChanged(false);
  };

  const update = (change: (f: OnboardingForm) => OnboardingForm) => {
    setForm((f) => {
      if (!f) return f;
      const next = change(f);
      if (next.hospital.logo !== f.hospital.logo) setLogoChanged(true);
      return next;
    });
    setSaved('');
  };

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!form || !state || busy) return;
    setBusy(true);
    setErrors({});
    try {
      const s = await setupService.save(section, form, logoChanged);
      setState(s);
      let url = logoUrl;
      if (section === 'hospital') {
        const info = await instanceInfo().catch(() => null);
        url = info?.hospital?.logoUrl || '';
        setLogoUrl(url);
        refreshHospitalBrand();   // the workspace frame shows the new name and logo
      }
      setForm(formFrom(s, url));
      setLogoChanged(false);
      const title = s.progress.mine.find((m) => m.key === section)?.title || 'Section';
      setSaved(`${title} saved.`);
      const next = s.progress.mine.find((m) => !m.done);
      if (next && next.key !== section) window.setTimeout(() => { setSection(next.key); setSaved(`${title} saved. Next: ${next.title}.`); }, 600);
    } catch (err) {
      setErrors(err instanceof OnboardingRefused ? err.errors : { '': 'Not saved. Try again.' });
    } finally {
      setBusy(false);
    }
  };

  if (!state || !form) {
    return (
      <div className="hms-root" style={{ minHeight: '100vh', background: HMS.page, padding: '24px' }}>
        {loadError ? <HmsNotice tone="red">{loadError}</HmsNotice> : <div style={{ color: HMS.textSecondary }}>Loading…</div>}
      </div>
    );
  }

  const p = state.progress;
  const mods = resolveModules(state.options, form.plan, form.extraModules);
  const current = p.mine.find((m) => m.key === section);

  return (
    <div className="hms-root hms-motion hms-signin" style={embedded ? { color: HMS.text, fontSize: '14px' } : { minHeight: '100vh', background: HMS.page, color: HMS.text, fontSize: '14px' }}>
      {!embedded && <header style={{ height: '64px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', padding: '0 24px', background: '#fff', borderBottom: `1px solid ${HMS.border}` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
          <HospitalMark name={state.hospital.name} logoUrl={logoUrl} />
          <div style={{ fontSize: '14px', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{state.hospital.name}</div>
        </div>
        {onOpenWorkspace && <HmsButton icon={LayoutDashboard} onClick={onOpenWorkspace} title="Open the Hospital Admin workspace; this setup stays under Onboarding progress">Open admin workspace</HmsButton>}
      </header>}

      <main style={embedded ? { display: 'flex', flexDirection: 'column', gap: '20px' } : { padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '1280px', margin: '0 auto' }}>
        <div>
          <h1 style={{ fontSize: embedded ? '20px' : '32px', fontWeight: 700, letterSpacing: '-0.01em', margin: 0 }}>{title || 'Set up your hospital'}</h1>
          <p style={{ fontSize: '13px', color: HMS.textSecondary, margin: '4px 0 0' }}>{only ? "Your hospital's details, as printed on bills and reports. Each section is saved on its own." : 'Fill each section in any order; each is saved on its own. Everything can be changed later.'}</p>
        </div>
        {!p.ready && !only && <HmsNotice tone="amber">Setup mode: not for real patients until your part is complete.</HmsNotice>}

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 340px) minmax(0, 1fr)', gap: '20px', alignItems: 'start' }} className="hms-setup-grid">
          <aside style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {!only && <div style={{ ...PANEL, padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <span style={SECTION_LABEL}>Overall progress</span>
                <span style={{ fontSize: '28px', fontWeight: 700 }}>{p.percent}%</span>
              </div>
              <div role="progressbar" aria-valuenow={p.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Overall setup progress" style={{ height: '8px', borderRadius: '9999px', background: HMS.divider, overflow: 'hidden' }}>
                <div style={{ width: `${p.percent}%`, height: '100%', background: p.percent === 100 ? '#16a34a' : HMS.primary, transition: 'width 300ms ease-out' }} />
              </div>
              <div style={{ fontSize: '12px', color: HMS.textSecondary }}>Your part {p.mineDone} of {p.mineTotal} · departments {p.departmentsDone} of {p.departmentsTotal}</div>
            </div>}
            <nav aria-label="Setup sections" style={{ ...PANEL, overflow: 'hidden' }}>
              <div style={HEAD}>{only ? 'Sections' : 'Your part'}</div>
              {p.mine.filter((m) => !only || only.includes(m.key)).map((m) => {
                const active = m.key === section;
                return (
                  <button key={m.key} type="button" onClick={() => pick(m.key)} aria-current={active ? 'step' : undefined} className="hms-signin-choice"
                    style={{ display: 'flex', width: '100%', alignItems: 'center', gap: '10px', height: '44px', padding: '0 16px', border: 'none', borderBottom: `1px solid ${HMS.divider}`, cursor: 'pointer', textAlign: 'left', fontSize: '14px',
                      background: active ? HMS.primaryTint : '#fff', color: active ? HMS.primaryStrong : HMS.text, fontWeight: active ? 600 : 500 }}>
                    {m.done ? <CheckCircle2 size={18} color="#16a34a" aria-label="done" /> : <Circle size={18} color={HMS.textMuted} aria-label="to do" />}
                    <span style={{ flex: 1 }}>{m.title}</span>
                  </button>
                );
              })}
            </nav>
          </aside>

          <section style={{ ...PANEL, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <form onSubmit={save} noValidate style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '16px 20px', borderBottom: `1px solid ${HMS.border}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <h2 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>{current?.title}</h2>
                  {current?.done ? <HmsBadge tone="green">DONE</HmsBadge> : <HmsBadge tone="amber">TO DO</HmsBadge>}
                </div>
                <HmsButton variant="primary" icon={Save} submit disabled={busy}>{busy ? 'Saving…' : 'Save'}</HmsButton>
              </div>
              <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {saved && <div role="status"><HmsNotice tone="green">{saved}</HmsNotice></div>}
                {errors[''] && <div role="alert"><HmsNotice tone="red">{errors['']}</HmsNotice></div>}
                {section === 'modules' && (
                  <HmsNotice tone="blue">You can move to a bigger plan or add modules (test mode, no payment). Switching a module off is done by the HMS owner.</HmsNotice>
                )}
                <OnboardingStep step={STEP_OF[section]} form={form} update={update} errors={errors} options={state.options} goTo={() => undefined} />
                {section === 'modules' && <div style={{ fontSize: '12px', color: HMS.textSecondary }}>On now: {state.modules.on.map((k) => state.options.modules.find((m) => m.key === k)?.name || k).join(', ')}{mods.on.length > state.modules.on.length ? ` · adding ${mods.on.filter((k) => !state.modules.on.includes(k)).map((k) => state.options.modules.find((m) => m.key === k)?.name || k).join(', ')}` : ''}</div>}
              </div>
            </form>
          </section>
        </div>

        {!only && <section style={{ ...PANEL, overflow: 'hidden' }}>
          <div style={{ ...HEAD, display: 'flex', justifyContent: 'space-between' }}>
            <span>Other departments</span>
            <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 600 }}>{p.departmentsDone} of {p.departmentsTotal} ready</span>
          </div>
          <div style={{ padding: '10px 16px', fontSize: '13px', color: HMS.textSecondary }}>Each department needs its admin and staff, added in Hospital Admin › Departments. Their own setup (prices, tests, medicines) is listed here later.</div>
          {p.departments.map((d, i) => (
            <div key={d.code} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 16px', borderTop: `1px solid ${HMS.divider}`, borderBottom: i === p.departments.length - 1 ? 'none' : undefined }}>
              {d.done ? <CheckCircle2 size={18} color="#16a34a" aria-label="ready" /> : <Circle size={18} color={HMS.textMuted} aria-label="not ready" />}
              <span style={{ flex: 1, fontWeight: 600 }}>{d.name}</span>
              <HmsBadge tone={d.admins ? 'green' : 'gray'}>{d.admins ? `${d.admins} admin${d.admins === 1 ? '' : 's'}` : 'no admin'}</HmsBadge>
              <HmsBadge tone={d.staff ? 'green' : 'gray'}>{d.staff ? `${d.staff} staff` : 'no staff'}</HmsBadge>
            </div>
          ))}
        </section>}
      </main>
      <style>{'@media (max-width: 900px) { .hms-setup-grid { grid-template-columns: 1fr !important; } }'}</style>
    </div>
  );
};

export default HospitalSetupPage;
