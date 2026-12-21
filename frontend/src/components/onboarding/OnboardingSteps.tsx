// The six steps of "Onboard your hospital" and its review page (client onboarding Phase 3). Fields only: moving between
// steps, checking and sending are the panel's job (OnboardingPanel.tsx). Built from the shared HMS form controls.
import React, { useRef } from 'react';
import { Plus, Trash2, Upload } from 'lucide-react';
import { HMS, HmsBadge, HmsButton, HmsNotice, HmsToggle, INPUT, SECTION_LABEL, TEXTAREA } from '../hms';
import { HospitalMark } from './HospitalMark';
import { DAY_LABELS, SHIFT_LABELS, STEPS, resolveModules } from '../../services/onboardingService';
import type { FieldErrors, OnboardingForm, OnboardingOptions } from '../../services/onboardingService';

const GRID: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' };
const BOX: React.CSSProperties = { border: `1px solid ${HMS.border}`, borderRadius: '10px', overflow: 'hidden' };
const BOX_HEAD: React.CSSProperties = { ...SECTION_LABEL, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '10px 14px', background: HMS.subtle, borderBottom: `1px solid ${HMS.border}` };
const bad = (error?: string): React.CSSProperties => (error ? { borderColor: '#fca5a5' } : {});

const Field: React.FC<{ label: string; id: string; error?: string; hint?: string; required?: boolean; wide?: boolean; children: React.ReactNode }> = ({ label, id, error, hint, required, wide, children }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0, gridColumn: wide ? '1 / -1' : undefined }}>
    <label htmlFor={id} style={{ fontSize: '13px', fontWeight: 600, color: '#374151' }}>
      {label}
      {required ? <span style={{ color: '#dc2626' }}> *</span> : <span style={{ fontWeight: 400, color: HMS.textMuted }}> (optional)</span>}
    </label>
    {children}
    {error ? <span id={`${id}-err`} role="alert" style={{ fontSize: '12px', color: '#dc2626' }}>{error}</span>
      : hint ? <span style={{ fontSize: '12px', color: HMS.textSecondary }}>{hint}</span> : null}
  </div>
);

export interface StepProps {
  step: number;
  form: OnboardingForm;
  update: (change: (f: OnboardingForm) => OnboardingForm) => void;
  errors: FieldErrors;
  options: OnboardingOptions;
  goTo: (step: number) => void;
}

type Group = 'hospital' | 'contact' | 'admin';

export const OnboardingStep: React.FC<StepProps> = ({ step, form, update, errors, options, goTo }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [logoError, setLogoError] = React.useState('');

  const input = (group: Group, key: string, label: string, o: { required?: boolean; hint?: string; placeholder?: string; type?: string; mode?: 'numeric' | 'email' | 'tel' | 'url'; upper?: boolean; wide?: boolean; auto?: string } = {}) => {
    const id = `ob-${group}-${key}`;
    const error = errors[`${group}.${key}`];
    const value = (form[group] as Record<string, string>)[key] || '';
    return (
      <Field label={label} id={id} error={error} hint={o.hint} required={o.required} wide={o.wide}>
        <input id={id} style={{ ...INPUT, ...bad(error) }} type={o.type || 'text'} inputMode={o.mode} autoComplete={o.auto || 'off'} placeholder={o.placeholder}
          aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined} value={value}
          onChange={(e) => { const v = o.upper ? e.target.value.toUpperCase() : e.target.value; update((f) => ({ ...f, [group]: { ...f[group], [key]: v } })); }} />
      </Field>
    );
  };

  const pickLogo = (file: File | undefined) => {
    if (!file) return;
    setLogoError('');
    if (!/\.(png|jpe?g|svg)$/i.test(file.name)) return setLogoError('The logo must be a PNG, JPG or SVG image.');
    if (file.size > options.limits.logoBytes) return setLogoError('The logo is larger than 2 MB.');
    const reader = new FileReader();
    reader.onload = () => update((f) => ({ ...f, hospital: { ...f.hospital, logo: String(reader.result || '').replace(/^data:image\/jpg;/, 'data:image/jpeg;') } }));
    reader.onerror = () => setLogoError('The logo file could not be read.');
    reader.readAsDataURL(file);
  };

  const mods = resolveModules(options, form.plan, form.extraModules);
  const moduleName = (k: string) => options.modules.find((m) => m.key === k)?.name || k;

  if (step === 0) {
    const error = errors['hospital.logo'] || logoError;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={GRID}>
          {input('hospital', 'name', 'Hospital name', { required: true, placeholder: 'Sunrise Multispeciality Hospital', wide: true, auto: 'organization' })}
          {input('hospital', 'shortName', 'Short name', { hint: 'For small spaces; made from the name if left blank.' })}
          <Field label="Type" id="ob-hospital-type" error={errors['hospital.type']} required>
            <select id="ob-hospital-type" style={{ ...INPUT, ...bad(errors['hospital.type']) }} value={form.hospital.type} onChange={(e) => update((f) => ({ ...f, hospital: { ...f.hospital, type: e.target.value } }))}>
              {options.types.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
            </select>
          </Field>
          {input('hospital', 'registrationNo', 'Registration number', { hint: 'Clinical establishment registration.' })}
          {input('hospital', 'gstin', 'GSTIN', { upper: true, placeholder: '27ABCDE1234F1Z5', hint: 'Printed on bills. Can be added later.' })}
          {input('hospital', 'pan', 'PAN', { upper: true, placeholder: 'ABCDE1234F', hint: 'Can be added later.' })}
        </div>
        <div style={BOX}>
          <div style={BOX_HEAD}>Logo <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0, color: HMS.textMuted }}>optional</span></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '14px', flexWrap: 'wrap' }}>
            <HospitalMark name={form.hospital.name} logoUrl={form.hospital.logo} size={56} />
            <div style={{ flex: 1, minWidth: '200px' }}>
              <div style={{ fontSize: '14px', fontWeight: 600 }}>{form.hospital.logo ? 'Your logo' : 'Default logo'}</div>
              <div style={{ fontSize: '13px', color: HMS.textSecondary, marginTop: '2px' }}>
                {form.hospital.logo ? 'Shown on the sign-in page and on printouts.' : 'Used until you add your own: a medical cross with the hospital\'s initials. PNG, JPG or SVG, up to 2 MB.'}
              </div>
              {error && <div role="alert" style={{ fontSize: '12px', color: '#dc2626', marginTop: '4px' }}>{error}</div>}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input ref={fileRef} type="file" accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml" style={{ display: 'none' }} aria-hidden tabIndex={-1}
                onChange={(e) => { pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
              <HmsButton icon={Upload} onClick={() => fileRef.current?.click()}>{form.hospital.logo ? 'Change' : 'Upload logo'}</HmsButton>
              {form.hospital.logo && <HmsButton variant="danger" onClick={() => { setLogoError(''); update((f) => ({ ...f, hospital: { ...f.hospital, logo: '' } })); }}>Remove</HmsButton>}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (step === 1) {
    return (
      <div style={GRID}>
        <Field label="Address" id="ob-contact-address" error={errors['contact.address']} required wide>
          <textarea id="ob-contact-address" style={{ ...TEXTAREA, minHeight: '64px', ...bad(errors['contact.address']) }} autoComplete="street-address" aria-invalid={!!errors['contact.address']}
            value={form.contact.address} onChange={(e) => update((f) => ({ ...f, contact: { ...f.contact, address: e.target.value } }))} />
        </Field>
        {input('contact', 'city', 'City', { required: true })}
        <Field label="State" id="ob-contact-state" error={errors['contact.state']} required>
          <select id="ob-contact-state" style={{ ...INPUT, ...bad(errors['contact.state']) }} value={form.contact.state} onChange={(e) => update((f) => ({ ...f, contact: { ...f.contact, state: e.target.value } }))}>
            <option value="">Choose…</option>
            {options.states.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        {input('contact', 'pin', 'PIN code', { mode: 'numeric', placeholder: '411001' })}
        {input('contact', 'phone', 'Phone', { required: true, mode: 'tel', hint: 'Main reception number.' })}
        {input('contact', 'emergencyPhone', 'Emergency phone', { mode: 'tel' })}
        {input('contact', 'email', 'Email', { required: true, mode: 'email', hint: "The hospital's official email." })}
        {input('contact', 'website', 'Website', { mode: 'url' })}
        <div style={{ gridColumn: '1 / -1', fontSize: '12px', color: HMS.textSecondary }}>Set for India: amounts in rupees (INR), India time, financial year April to March.</div>
      </div>
    );
  }

  if (step === 2) {
    const setCampus = (i: number, key: 'name' | 'address', v: string) => update((f) => ({ ...f, campuses: f.campuses.map((c, n) => (n === i ? { ...c, [key]: v } : c)) }));
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {errors.campuses && <div role="alert"><HmsNotice tone="red">{errors.campuses}</HmsNotice></div>}
        {form.campuses.map((c, i) => (
          <div key={i} style={BOX}>
            <div style={BOX_HEAD}>
              Campus {i + 1}
              {form.campuses.length > 1 && (
                <button type="button" aria-label={`Remove campus ${i + 1}`} title="Remove this campus" onClick={() => update((f) => ({ ...f, campuses: f.campuses.filter((_, n) => n !== i) }))}
                  style={{ display: 'flex', background: 'none', border: 'none', cursor: 'pointer', color: '#dc2626', padding: '4px', borderRadius: '6px' }}>
                  <Trash2 size={16} />
                </button>
              )}
            </div>
            <div style={{ ...GRID, padding: '14px' }}>
              <Field label="Name" id={`ob-campus-${i}-name`} required>
                <input id={`ob-campus-${i}-name`} style={INPUT} value={c.name} onChange={(e) => setCampus(i, 'name', e.target.value)} />
              </Field>
              <Field label="Address" id={`ob-campus-${i}-address`} hint="The hospital's address is used if left blank.">
                <input id={`ob-campus-${i}-address`} style={INPUT} value={c.address} onChange={(e) => setCampus(i, 'address', e.target.value)} />
              </Field>
            </div>
          </div>
        ))}
        <div>
          <HmsButton icon={Plus} disabled={form.campuses.length >= options.limits.campuses} onClick={() => update((f) => ({ ...f, campuses: [...f.campuses, { name: '', address: '' }] }))}>Add campus</HmsButton>
        </div>
        <div style={{ fontSize: '12px', color: HMS.textSecondary }}>Buildings, floors, wards, rooms and beds are built later by the Hospital Admin.</div>
      </div>
    );
  }

  if (step === 3) {
    const neededBy = (k: string) => options.modules.filter((m) => mods.on.includes(m.key) && m.needs.includes(k)).map((m) => m.name).join(', ');
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {errors.plan && <div role="alert"><HmsNotice tone="red">{errors.plan}</HmsNotice></div>}
        <div role="radiogroup" aria-label="Plan" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
          {options.plans.map((p) => {
            const selected = form.plan === p.key;
            const extra = p.modules.filter((k) => !options.modules.find((m) => m.key === k)?.always).map(moduleName);
            return (
              <button key={p.key} type="button" role="radio" aria-checked={selected} className="hms-signin-choice"
                onClick={() => update((f) => ({ ...f, plan: p.key, extraModules: f.extraModules.filter((k) => !p.modules.includes(k)) }))}
                style={{ textAlign: 'left', padding: '12px 14px', borderRadius: '10px', cursor: 'pointer', background: selected ? HMS.primaryTint : '#ffffff', border: `1px solid ${selected ? HMS.primaryBorder : HMS.border}`, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span style={{ fontSize: '14px', fontWeight: 700, color: selected ? HMS.primaryStrong : HMS.text }}>{p.name}</span>
                <span style={{ fontSize: '12px', color: HMS.textSecondary }}>{extra.join(', ')}</span>
              </button>
            );
          })}
        </div>
        <div style={{ fontSize: '12px', color: HMS.textSecondary }}>Every plan includes {options.modules.filter((m) => m.always).map((m) => m.name).join(', ')}.</div>
        <div style={BOX}>
          <div style={BOX_HEAD}>Add more modules <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0, color: HMS.textMuted }}>optional</span></div>
          {options.modules.filter((m) => !m.always).map((m, i, all) => {
            const inPlan = mods.inPlan.has(m.key);
            const need = !inPlan && mods.added.includes(m.key);
            const checked = mods.on.includes(m.key);
            return (
              <label key={m.key} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '10px 14px', borderBottom: i === all.length - 1 ? 'none' : `1px solid ${HMS.divider}`, cursor: inPlan || need ? 'default' : 'pointer' }}>
                <input type="checkbox" checked={checked} disabled={inPlan || need || !form.plan} style={{ marginTop: '3px' }}
                  onChange={(e) => update((f) => ({ ...f, extraModules: e.target.checked ? [...f.extraModules, m.key] : f.extraModules.filter((k) => k !== m.key) }))} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: '14px', fontWeight: 600 }}>{m.name}</span>
                  <span style={{ display: 'block', fontSize: '13px', color: HMS.textSecondary }}>{m.about}{m.needs.length ? ` · needs ${m.needs.map(moduleName).join(' and ')}` : ''}</span>
                </span>
                {inPlan ? <HmsBadge tone="blue">IN THE PLAN</HmsBadge> : need ? <HmsBadge tone="amber" title={`Needed by ${neededBy(m.key)}`}>NEEDED BY {neededBy(m.key).toUpperCase()}</HmsBadge> : null}
              </label>
            );
          })}
        </div>
        {!form.plan && <div style={{ fontSize: '12px', color: HMS.textSecondary }}>Choose a plan first, then add modules to it.</div>}
        <HmsNotice tone="blue">Modules can also be added after setup, from Hospital Admin › Departments. No payment is taken yet (test mode).</HmsNotice>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <HmsToggle checked={form.starterLists} onChange={(v) => update((f) => ({ ...f, starterLists: v }))} label="Start with standard lists" showLabel />
          <span style={{ fontSize: '12px', color: HMS.textSecondary, marginLeft: '50px' }}>Standard lab tests, scans and common medicines, without prices, offered to each department to edit during setup.</span>
        </div>
      </div>
    );
  }

  if (step === 4) {
    const time = (id: string, label: string, value: string, onChange: (v: string) => void, error?: boolean) => (
      <input id={id} aria-label={label} type="time" style={{ ...INPUT, width: '130px', ...(error ? { borderColor: '#fca5a5' } : {}) }} value={value} onChange={(e) => onChange(e.target.value)} />
    );
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={BOX}>
          <div style={BOX_HEAD}>Shift times</div>
          {Object.entries(SHIFT_LABELS).map(([k, label], i, all) => {
            const error = errors[`shifts.${k}`];
            const set = (key: 'from' | 'to', v: string) => update((f) => ({ ...f, shifts: { ...f.shifts, [k]: { ...f.shifts[k], [key]: v } } }));
            return (
              <div key={k} style={{ padding: '10px 14px', borderBottom: i === all.length - 1 ? 'none' : `1px solid ${HMS.divider}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <span style={{ width: '90px', fontSize: '14px', fontWeight: 600 }}>{label}</span>
                  {time(`ob-shift-${k}-from`, `${label} shift starts`, form.shifts[k]?.from || '', (v) => set('from', v), !!error)}
                  <span style={{ fontSize: '13px', color: HMS.textSecondary }}>to</span>
                  {time(`ob-shift-${k}-to`, `${label} shift ends`, form.shifts[k]?.to || '', (v) => set('to', v), !!error)}
                </div>
                {error && <div role="alert" style={{ fontSize: '12px', color: '#dc2626', marginTop: '4px' }}>{error}</div>}
              </div>
            );
          })}
        </div>
        <div style={BOX}>
          <div style={BOX_HEAD}>OPD days and hours</div>
          <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div role="group" aria-label="OPD days" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {options.days.map((d) => {
                const on = form.opd.days.includes(d);
                return (
                  <button key={d} type="button" aria-pressed={on} onClick={() => update((f) => ({ ...f, opd: { ...f.opd, days: on ? f.opd.days.filter((x) => x !== d) : options.days.filter((x) => x === d || f.opd.days.includes(x)) } }))}
                    style={{ height: '32px', padding: '0 14px', borderRadius: '9999px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', background: on ? HMS.primaryTint : '#ffffff', color: on ? HMS.primaryStrong : HMS.textSecondary, border: `1px solid ${on ? HMS.primaryBorder : '#d1d5db'}` }}>
                    {DAY_LABELS[d] || d}
                  </button>
                );
              })}
            </div>
            {errors['opd.days'] && <div role="alert" style={{ fontSize: '12px', color: '#dc2626' }}>{errors['opd.days']}</div>}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <span style={{ width: '90px', fontSize: '14px', fontWeight: 600 }}>Hours</span>
              {time('ob-opd-from', 'OPD opens', form.opd.from, (v) => update((f) => ({ ...f, opd: { ...f.opd, from: v } })), !!errors['opd.hours'])}
              <span style={{ fontSize: '13px', color: HMS.textSecondary }}>to</span>
              {time('ob-opd-to', 'OPD closes', form.opd.to, (v) => update((f) => ({ ...f, opd: { ...f.opd, to: v } })), !!errors['opd.hours'])}
            </div>
            {errors['opd.hours'] && <div role="alert" style={{ fontSize: '12px', color: '#dc2626' }}>{errors['opd.hours']}</div>}
          </div>
        </div>
        {mods.on.includes('EMERGENCY') && <div style={{ fontSize: '13px', color: HMS.textSecondary }}>Emergency runs 24 hours, every day.</div>}
      </div>
    );
  }

  if (step === 5) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{ fontSize: '13px', color: HMS.textSecondary }}>Your own details as the Hospital Admin.</div>
        <div style={GRID}>
          {input('admin', 'name', 'Full name', { required: true, auto: 'name', wide: true })}
          <Field label="Email" id="ob-admin-email" required hint="Your sign-in. Ask the HMS owner to change it.">
            <input id="ob-admin-email" style={{ ...INPUT, background: HMS.subtle, color: HMS.textSecondary }} value={form.admin.email} readOnly aria-readonly />
          </Field>
          {input('admin', 'mobile', 'Mobile', { required: true, mode: 'tel', placeholder: '98000 00000' })}
          {input('admin', 'designation', 'Designation', { placeholder: 'Medical Director, Administrator…' })}
        </div>
      </div>
    );
  }

  // Review: everything as it will be saved, each part with a way back to its step
  const row = (label: string, value: React.ReactNode, last?: boolean) => (
    <div key={label} style={{ display: 'flex', gap: '12px', padding: '9px 14px', borderBottom: last ? 'none' : `1px solid ${HMS.divider}`, fontSize: '14px' }}>
      <span style={{ width: '150px', flexShrink: 0, color: HMS.textSecondary }}>{label}</span>
      <span style={{ flex: 1, minWidth: 0, fontWeight: 500, overflowWrap: 'anywhere' }}>{value || '—'}</span>
    </div>
  );
  const part = (index: number, rows: React.ReactNode[]) => (
    <div key={index} style={BOX}>
      <div style={BOX_HEAD}>
        {STEPS[index]}
        <HmsButton size="sm" variant="ghost" onClick={() => goTo(index)} aria-label={`Edit ${STEPS[index]}`}>Edit</HmsButton>
      </div>
      {rows}
    </div>
  );
  const h = form.hospital;
  const c = form.contact;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {errors[''] && <div role="alert"><HmsNotice tone="red">{errors['']}</HmsNotice></div>}
      {part(0, [
        row('Name', <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}><HospitalMark name={h.name} logoUrl={h.logo} size={28} />{h.name}</span>),
        row('Short name', h.shortName || 'Made from the name'),
        row('Type', options.types.find((t) => t.key === h.type)?.name),
        row('Registration no.', h.registrationNo), row('GSTIN', h.gstin), row('PAN', h.pan),
        row('Logo', h.logo ? 'Uploaded' : 'Default logo', true),
      ])}
      {part(1, [
        row('Address', [c.address, c.city, c.state, c.pin].filter(Boolean).join(', ')),
        row('Phone', [c.phone, c.emergencyPhone && `emergency ${c.emergencyPhone}`].filter(Boolean).join(' · ')),
        row('Email', c.email), row('Website', c.website, true),
      ])}
      {part(2, form.campuses.map((x, i) => row(`Campus ${i + 1}`, [x.name, x.address].filter(Boolean).join(' · '), i === form.campuses.length - 1)))}
      {part(3, [
        row('Plan', options.plans.find((p) => p.key === form.plan)?.name),
        row('Switched on', mods.on.map(moduleName).join(', ')),
        ...(mods.added.length ? [row('Added for a need', mods.added.map(moduleName).join(', '))] : []),
        row('Standard lists', form.starterLists ? 'Yes, without prices' : 'No, start empty', true),
      ])}
      {part(4, [
        ...Object.entries(SHIFT_LABELS).map(([k, label]) => row(`${label} shift`, `${form.shifts[k]?.from} to ${form.shifts[k]?.to}`)),
        row('OPD', `${form.opd.days.map((d) => DAY_LABELS[d]).join(', ')} · ${form.opd.from} to ${form.opd.to}`, true),
      ])}
      {part(5, [
        row('Name', form.admin.name), row('Email (sign-in)', form.admin.email), row('Mobile', form.admin.mobile),
        row('Designation', form.admin.designation, true),
      ])}
    </div>
  );
};

export default OnboardingStep;
