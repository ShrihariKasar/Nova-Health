// Hospital Admin › Hospital profile on a client copy (decision 17 Nov 2026): the one permanent place to edit the hospital's
// own details, before and after go-live. Tabs as the older demo screen (General · Contact · Address · Branding and formats ·
// Licences · Operational · Shifts), every field on the real record (server: onboarding/sections.py). Campuses are built in
// Campus & beds. Each tab groups its fields with what they are for, and a live preview shows how the bill header prints.
// Completion is not shown as "to do" here: it lives on Onboarding progress.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Building2, Clock, FileBadge, Image as ImageIcon, Lock, MapPin, Phone, Plus, Save, Settings2, Trash2,
} from 'lucide-react';
import { HMS, HmsBadge, HmsButton, HmsComingSoon, HmsField, HmsNotice, INPUT, PANEL, SECTION_LABEL, TEXTAREA } from '../../components/hms';
import { HospitalMark } from '../../components/onboarding/HospitalMark';
import { refreshHospitalBrand } from '../../components/onboarding/useHospitalBrand';
import api from '../../services/api';
import { formFrom, setupService } from '../../services/setupService';
import type { SetupState } from '../../services/setupService';
import type { FieldErrors, OnboardingForm } from '../../services/onboardingService';
import { instanceInfo } from '../../services/signInService';
import { ShiftManager } from './ShiftManager';

type Tab = 'general' | 'contact' | 'address' | 'branding' | 'licences' | 'operational' | 'shifts';
type Dict = Record<string, string>;
interface LicenceRow { name: string; number: string; validTill: string; status?: string; daysLeft?: number | null }
interface ProfileState extends SetupState {
  hospital: SetupState['hospital'] & { code: string; codeSuggestion: string; codeLocked: boolean; legalName: string; stateLicense: string; nabhNo: string; establishedOn: string };
  contact: SetupState['contact'] & { secondaryPhone: string; ambulancePhone: string; adminEmail: string; billingEmail: string };
  branding: { letterhead: string; billFormat: string; rxFormat: string; labFormat: string };
  operational: { fyStartMonth: number; weekStart: string; country: string; currency: string; timezone: string };
  licences: LicenceRow[];
}

const TABS: { key: Tab; label: string; icon: React.ElementType; fields?: [string, string[]] }[] = [
  { key: 'general', label: 'General', icon: Building2, fields: ['general', ['name', 'shortName', 'type', 'code', 'legalName', 'establishedOn', 'registrationNo', 'stateLicense', 'nabhNo', 'gstin', 'pan']] },
  { key: 'contact', label: 'Contact', icon: Phone, fields: ['contact', ['phone', 'secondaryPhone', 'emergencyPhone', 'ambulancePhone', 'email', 'adminEmail', 'billingEmail', 'website']] },
  { key: 'address', label: 'Address', icon: MapPin, fields: ['contact', ['address', 'city', 'state', 'pin']] },
  { key: 'branding', label: 'Branding and formats', icon: ImageIcon },
  { key: 'licences', label: 'Licences', icon: FileBadge },
  { key: 'operational', label: 'Operational', icon: Settings2 },
  { key: 'shifts', label: 'Shifts and hours', icon: Clock },
];
const PREVIEW_TABS: Tab[] = ['general', 'contact', 'address', 'branding'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY_NAMES: Dict = { MON: 'Monday', TUE: 'Tuesday', WED: 'Wednesday', THU: 'Thursday', FRI: 'Friday', SAT: 'Saturday', SUN: 'Sunday' };
const BILL = [['A4', 'A4 page'], ['A5', 'A5 half page'], ['THERMAL', 'Thermal receipt (80 mm)']];
const RX = [['A4', 'A4 page'], ['A5', 'A5 half page']];
const LAB = [['ONE_COLUMN', 'One column'], ['TWO_COLUMN', 'Two columns']];
/** Licences most Indian hospitals must hold; one click adds a row to fill in. */
const COMMON_LICENCES = [
  'Clinical establishment registration', 'Fire NOC', 'Biomedical waste authorisation', 'Pollution control consent (CTO)',
  'Pharmacy drug licence (Form 20/21)', 'AERB licence (X-ray / CT)', 'PC-PNDT registration (ultrasound)', 'Blood bank licence',
  'Lift licence', 'Trade licence',
];
const GRID: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' };
const LOGO_MAX = 2 * 1024 * 1024;

const errText = (e: unknown): FieldErrors => {
  const d = (e as { response?: { data?: { errors?: FieldErrors } } })?.response?.data;
  return d?.errors || { '': 'Could not save. Check your connection and try again.' };
};

/** A titled group of fields: what it is and where it is used. */
const Group: React.FC<{ title: string; about: string; children: React.ReactNode; right?: React.ReactNode }> = ({ title, about, children, right }) => (
  <section style={{ border: `1px solid ${HMS.border}`, borderRadius: '12px', overflow: 'hidden', background: '#fff' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', padding: '12px 16px', background: HMS.subtle, borderBottom: `1px solid ${HMS.border}` }}>
      <div>
        <div style={{ fontSize: '14px', fontWeight: 700, color: HMS.text }}>{title}</div>
        <div style={{ fontSize: '12px', color: HMS.textSecondary, marginTop: '2px' }}>{about}</div>
      </div>
      {right}
    </div>
    <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>{children}</div>
  </section>
);

/** How the hospital's header prints on a bill, from what is typed now. Missing items show as "add …". */
const PrintPreview: React.FC<{ g: Dict; c: Dict; b: Dict; logo: string }> = ({ g, c, b, logo }) => {
  const missing = (label: string) => <span style={{ color: '#b45309', fontStyle: 'italic' }}>add {label}</span>;
  const place = [c.address, c.city, c.state && `${c.state}${c.pin ? ` ${c.pin}` : ''}`].filter(Boolean).join(', ');
  return (
    <aside style={{ position: 'sticky', top: '76px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={SECTION_LABEL}>How it prints · bill header</div>
      <div style={{ ...PANEL, padding: '16px', fontSize: '12px', lineHeight: 1.55, color: HMS.text }}>
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center', paddingBottom: '10px', borderBottom: `2px solid ${HMS.primary}` }}>
          <HospitalMark name={g.name || 'Hospital'} logoUrl={logo} size={40} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '15px', fontWeight: 700 }}>{g.name || missing('hospital name')}</div>
            <div style={{ color: HMS.textSecondary }}>{b.letterhead || missing('letterhead line')}</div>
          </div>
        </div>
        <div style={{ paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <div>{place || missing('address')}</div>
          <div>Phone: {c.phone || missing('reception phone')}{c.emergencyPhone ? ` · Emergency: ${c.emergencyPhone}` : ''}</div>
          <div>Email: {c.billingEmail || c.email || missing('email')}</div>
          <div>GSTIN: {g.gstin ? g.gstin.toUpperCase() : missing('GSTIN')}{g.legalName ? ` · ${g.legalName}` : ''}</div>
          <div style={{ color: HMS.textSecondary }}>Reg. no. {g.registrationNo || missing('registration no.')}</div>
        </div>
        <div style={{ marginTop: '10px', padding: '6px 8px', borderRadius: '6px', background: HMS.subtle, color: HMS.textSecondary, display: 'flex', justifyContent: 'space-between' }}>
          <span>Bill no. {(g.code || 'CODE').toUpperCase()}/25-26/000123</span>
          <span>{BILL.find(([k]) => k === b.billFormat)?.[1] || 'A4 page'}</span>
        </div>
      </div>
      <div style={{ fontSize: '12px', color: HMS.textSecondary }}>Items in amber are not filled yet. They are optional unless marked *, but bills look complete with them.</div>
    </aside>
  );
};

export const HospitalProfilePage: React.FC = () => {
  const [s, setS] = useState<ProfileState | null>(null);
  const [tab, setTab] = useState<Tab>('general');
  const [draft, setDraft] = useState<Record<string, Dict>>({});
  const [licences, setLicences] = useState<LicenceRow[]>([]);
  const [form, setForm] = useState<OnboardingForm | null>(null);
  const [logo, setLogo] = useState<{ url: string; changed: boolean }>({ url: '', changed: false });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');
  const [loadError, setLoadError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const fill = useCallback((st: ProfileState, logoUrl: string) => {
    setS(st);
    const h = st.hospital;
    const c = st.contact;
    setDraft({
      general: { name: h.name, shortName: h.shortName, type: h.type || 'HOSPITAL', code: h.code || h.codeSuggestion, legalName: h.legalName, registrationNo: h.registrationNo,
        stateLicense: h.stateLicense, nabhNo: h.nabhNo, gstin: h.gstin, pan: h.pan, establishedOn: h.establishedOn },
      contact: { phone: c.phone, secondaryPhone: c.secondaryPhone, emergencyPhone: c.emergencyPhone, ambulancePhone: c.ambulancePhone,
        email: c.email, adminEmail: c.adminEmail, billingEmail: c.billingEmail, website: c.website, address: c.address, city: c.city, state: c.state, pin: c.pin },
      branding: { ...st.branding },
      operational: { fyStartMonth: String(st.operational.fyStartMonth), weekStart: st.operational.weekStart },
    });
    setLicences(st.licences.map((l) => ({ ...l })));
    setForm(formFrom(st, logoUrl));
    setLogo({ url: h.hasLogo ? logoUrl : '', changed: false });
  }, []);

  useEffect(() => {
    Promise.all([api.get('/onboarding/setup/'), instanceInfo()])
      .then(([r, info]) => fill(r.data as ProfileState, info.hospital?.logoUrl || ''))
      .catch(() => setLoadError('The hospital profile could not be loaded. Check your connection and try again.'));
  }, [fill]);

  if (loadError) return <HmsNotice tone="red">{loadError}</HmsNotice>;
  if (!s || !form) return null;

  const set = (group: string, key: string, value: string) => setDraft((d) => ({ ...d, [group]: { ...d[group], [key]: value } }));
  const pick = (t: Tab) => { setTab(t); setErrors({}); setSaved(''); };
  const filled = (t: (typeof TABS)[number]) => {
    if (!t.fields) return null;
    const [group, keys] = t.fields;
    return `${keys.filter((k) => String(draft[group]?.[k] ?? '').trim()).length}/${keys.length}`;
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setSaved('');
    try {
      let st: ProfileState;
      if (tab === 'shifts') {
        st = (await setupService.save('shifts', form, false)) as ProfileState;
      } else {
        const section = tab === 'general' ? 'hospital' : tab === 'address' ? 'contact' : tab;
        const payload: Record<string, unknown> =
          tab === 'general' ? { ...draft.general, ...(logo.changed ? { logo: logo.url } : {}) }
            : tab === 'contact' || tab === 'address' ? { ...draft.contact, part: tab }
              : tab === 'licences' ? { licences: licences.map(({ name, number, validTill }) => ({ name, number, validTill })) }
                : tab === 'operational' ? { fyStartMonth: Number(draft.operational.fyStartMonth), weekStart: draft.operational.weekStart }
                  : draft.branding;
        st = (await api.post(`/onboarding/setup/${section}/`, payload)).data;
      }
      const info = await instanceInfo().catch(() => null);
      fill(st, info?.hospital?.logoUrl || '');
      if (tab === 'general') refreshHospitalBrand();
      setSaved(tab === 'shifts' ? 'OPD days and hours saved.' : `${TABS.find((t) => t.key === tab)?.label} saved.`);
    } catch (err) {
      setErrors(err instanceof Error && 'errors' in err ? (err as unknown as { errors: FieldErrors }).errors : errText(err));
    } finally {
      setBusy(false);
    }
  };

  const text = (group: string, key: string, label: string, opts: { required?: boolean; hint?: string; type?: string; disabled?: boolean; upper?: boolean; placeholder?: string } = {}) => (
    <HmsField label={label} required={opts.required} hint={errors[key] ? undefined : opts.hint} htmlFor={`hp-${key}`}>
      <input id={`hp-${key}`} type={opts.type || 'text'} disabled={opts.disabled} aria-invalid={!!errors[key]} placeholder={opts.placeholder}
        style={{ ...INPUT, ...(errors[key] ? { borderColor: '#dc2626' } : {}), ...(opts.disabled ? { background: HMS.subtle, color: HMS.textSecondary } : {}), ...(opts.upper ? { textTransform: 'uppercase' } : {}) }}
        value={draft[group]?.[key] ?? ''} onChange={(e) => set(group, key, e.target.value)} />
      {errors[key] && <span role="alert" style={{ fontSize: '12px', color: '#dc2626' }}>{errors[key]}</span>}
    </HmsField>
  );
  const select = (group: string, key: string, label: string, options: string[][], hint?: string) => (
    <HmsField label={label} required hint={errors[key] ? undefined : hint} htmlFor={`hp-${key}`}>
      <select id={`hp-${key}`} style={{ ...INPUT, ...(errors[key] ? { borderColor: '#dc2626' } : {}) }} value={draft[group]?.[key] ?? ''} onChange={(e) => set(group, key, e.target.value)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {errors[key] && <span role="alert" style={{ fontSize: '12px', color: '#dc2626' }}>{errors[key]}</span>}
    </HmsField>
  );
  const readOnly = (label: string, value: string) => (
    <HmsField label={label} hint="Fixed for India">
      <input style={{ ...INPUT, background: HMS.subtle, color: HMS.textSecondary }} value={value} readOnly />
    </HmsField>
  );

  const chooseLogo = (file?: File) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/svg+xml'].includes(file.type)) { setErrors({ logo: 'Use a PNG, JPG or SVG file.' }); return; }
    if (file.size > LOGO_MAX) { setErrors({ logo: 'The logo must be 2 MB or smaller.' }); return; }
    const reader = new FileReader();
    reader.onload = () => setLogo({ url: String(reader.result), changed: true });
    reader.readAsDataURL(file);
  };

  const body = () => {
    switch (tab) {
      case 'general':
        return (
          <>
            <Group title="Identity" about="The name patients see, on every screen, bill and report.">
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                <HospitalMark name={draft.general?.name || 'Hospital'} logoUrl={logo.url} size={56} />
                <div style={{ display: 'flex', gap: '8px' }}>
                  <HmsButton size="sm" onClick={() => fileRef.current?.click()}>{logo.url ? 'Change logo' : 'Upload logo'}</HmsButton>
                  {logo.url && <HmsButton size="sm" icon={Trash2} onClick={() => setLogo({ url: '', changed: true })}>Remove</HmsButton>}
                </div>
                <span style={{ fontSize: '12px', color: errors.logo ? '#dc2626' : HMS.textSecondary }}>{errors.logo || 'PNG, JPG or SVG, up to 2 MB. Without one, the initials are used.'}</span>
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/svg+xml" hidden onChange={(e) => { chooseLogo(e.target.files?.[0]); e.target.value = ''; }} />
              </div>
              <div style={GRID}>
                {text('general', 'name', 'Hospital name', { required: true, placeholder: 'e.g. Sunrise Multispeciality Hospital' })}
                {text('general', 'shortName', 'Short name', { hint: 'For small spaces; made from the name if blank', placeholder: 'e.g. Sunrise' })}
                {select('general', 'type', 'Type', s.options.types.map((t) => [t.key, t.name]))}
                {text('general', 'code', 'Hospital code', { required: true, upper: true, disabled: s.hospital.codeLocked, placeholder: s.hospital.codeSuggestion,
                  hint: s.hospital.codeLocked ? 'Locked after go-live. The HMS owner can change it.' : 'Starts every bill and patient ID. Locked once the hospital goes live.' })}
              </div>
            </Group>
            <Group title="Legal entity" about="The company or trust that runs the hospital, as on its registration.">
              <div style={GRID}>
                {text('general', 'legalName', 'Legal entity name', { placeholder: 'e.g. Sunrise Health Pvt Ltd' })}
                {text('general', 'establishedOn', 'Date of establishment', { type: 'date' })}
              </div>
            </Group>
            <Group title="Registrations and tax" about="Printed on bills and needed for insurance (TPA) and audits. Add them as you get them.">
              <div style={GRID}>
                {text('general', 'registrationNo', 'Clinical establishment reg. no.', { placeholder: 'State registration number' })}
                {text('general', 'stateLicense', 'State healthcare licence no.')}
                {text('general', 'nabhNo', 'NABH accreditation no.', { hint: 'Only if accredited' })}
                {text('general', 'gstin', 'GSTIN', { upper: true, placeholder: '27ABCDE1234F1Z5', hint: '15 characters' })}
                {text('general', 'pan', 'PAN', { upper: true, placeholder: 'ABCDE1234F' })}
              </div>
            </Group>
            <HmsComingSoon title="Registrations & IDs" items={['ABDM Health Facility ID', 'ROHINI ID', 'TAN', 'PM-JAY / scheme empanelment', 'NABL']} note="Used on insurance claims and letterheads." />
          </>
        );
      case 'contact':
        return (
          <>
            <Group title="Phones" about="Reception is printed on bills; emergency and ambulance numbers on reports and the patient slip.">
              <div style={GRID}>
                {text('contact', 'phone', 'Reception phone', { required: true, placeholder: '020 4000 1000' })}
                {text('contact', 'secondaryPhone', 'Second phone')}
                {text('contact', 'emergencyPhone', 'Emergency number', { hint: 'Open 24 hours' })}
                {text('contact', 'ambulancePhone', 'Ambulance helpline')}
              </div>
            </Group>
            <Group title="Email and web" about="Where patients, insurers and suppliers write to the hospital.">
              <div style={GRID}>
                {text('contact', 'email', 'Hospital email', { required: true, type: 'email', placeholder: 'info@hospital.in' })}
                {text('contact', 'adminEmail', 'Administration email', { type: 'email' })}
                {text('contact', 'billingEmail', 'Billing email', { type: 'email', hint: 'Shown on bills for payment questions' })}
                {text('contact', 'website', 'Website', { placeholder: 'www.hospital.in' })}
              </div>
            </Group>
          </>
        );
      case 'address':
        return (
          <Group title="Registered address" about="Printed on bills, prescriptions and reports. Each campus's own address is kept in Campus & beds.">
            <HmsField label="Address" required htmlFor="hp-address">
              <textarea id="hp-address" placeholder="Building, street, area" style={{ ...TEXTAREA, ...(errors.address ? { borderColor: '#dc2626' } : {}) }} value={draft.contact?.address ?? ''} onChange={(e) => set('contact', 'address', e.target.value)} />
              {errors.address && <span role="alert" style={{ fontSize: '12px', color: '#dc2626' }}>{errors.address}</span>}
            </HmsField>
            <div style={GRID}>
              {text('contact', 'city', 'City', { required: true })}
              {select('contact', 'state', 'State', [['', 'Choose the state'], ...s.options.states.map((x) => [x, x])])}
              {text('contact', 'pin', 'PIN code', { placeholder: '411001' })}
              {readOnly('Country', s.operational.country)}
            </div>
          </Group>
        );
      case 'branding':
        return (
          <>
            <Group title="Letterhead" about="One line under the hospital name on every printed page.">
              {text('branding', 'letterhead', 'Letterhead line', { placeholder: 'e.g. A unit of Sunrise Health · NABH accredited' })}
            </Group>
            <Group title="Print layouts" about="The paper each document prints on. Match it to the printers at the counters.">
              <div style={GRID}>
                {select('branding', 'billFormat', 'Bills', BILL, 'Thermal for small counter printers')}
                {select('branding', 'rxFormat', 'Prescriptions', RX)}
                {select('branding', 'labFormat', 'Lab reports', LAB, 'Two columns fits more tests on a page')}
              </div>
            </Group>
            <HmsComingSoon title="Bank details & authorised signatory" items={['Bank account for invoices', 'Signatory name', 'Signature / seal image', 'Footer terms']} note="Printed on bills and receipts." />
            <HmsComingSoon title="Letterhead extras & print previews" items={['Tagline', 'NABH / NABL logos', 'Prescription preview', 'Lab report preview', 'Discharge summary preview']} note="See every printout before going live." />
          </>
        );
      case 'operational':
        return (
          <>
            <Group title="Calendar" about="Used by Accounts for the year-end close and by reports for 'this week'.">
              <div style={GRID}>
                {select('operational', 'fyStartMonth', 'Financial year starts in', MONTHS.map((m, i) => [String(i + 1), m]), 'April for most Indian hospitals')}
                {select('operational', 'weekStart', 'Week starts on', Object.entries(DAY_NAMES))}
              </div>
            </Group>
            <Group title="Region" about="Fixed for hospitals in India.">
              <div style={GRID}>
                {readOnly('Currency', s.operational.currency === 'INR' ? 'Indian rupee (Rs.)' : s.operational.currency)}
                {readOnly('Time zone', s.operational.timezone === 'Asia/Kolkata' ? 'India (IST)' : s.operational.timezone)}
              </div>
            </Group>
          </>
        );
      case 'licences': {
        const have = new Set(licences.map((l) => l.name.trim().toLowerCase()));
        const suggestions = COMMON_LICENCES.filter((n) => !have.has(n.toLowerCase()));
        return (
          <>
            <Group title="Licence register" about="Licences and registrations the hospital must keep valid. The overview warns you from 30 days before one expires."
              right={<HmsButton size="sm" icon={Plus} onClick={() => setLicences((rows) => [...rows, { name: '', number: '', validTill: '' }])}>Add licence</HmsButton>}>
              {licences.length === 0 && <div style={{ fontSize: '13px', color: HMS.textMuted }}>No licences yet. Add the ones the hospital holds, or pick from the common list below.</div>}
              {licences.map((l, i) => {
                const upd = (k: keyof LicenceRow, v: string) => setLicences((rows) => rows.map((r, j) => (j === i ? { ...r, [k]: v, status: undefined } : r)));
                return (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 2fr) minmax(130px, 1fr) minmax(150px, 1fr) 120px auto', gap: '10px', alignItems: 'center' }}>
                    <input aria-label="Licence name" placeholder="e.g. Fire NOC" style={{ ...INPUT, ...(errors[`licences.${i}.name`] ? { borderColor: '#dc2626' } : {}) }} value={l.name} onChange={(e) => upd('name', e.target.value)} />
                    <input aria-label="Licence number" placeholder="Licence no." style={INPUT} value={l.number} onChange={(e) => upd('number', e.target.value)} />
                    <input aria-label="Valid till" type="date" style={INPUT} value={l.validTill} onChange={(e) => upd('validTill', e.target.value)} />
                    <span>{l.status === 'EXPIRED' ? <HmsBadge tone="red">EXPIRED</HmsBadge>
                      : l.status === 'EXPIRING' ? <HmsBadge tone="amber">{`${l.daysLeft} DAYS LEFT`}</HmsBadge>
                        : l.status === 'VALID' ? <HmsBadge tone="green">VALID</HmsBadge>
                          : l.status === 'NO_DATE' ? <HmsBadge tone="gray">NO DATE</HmsBadge> : <HmsBadge tone="gray">NOT SAVED</HmsBadge>}</span>
                    <HmsButton size="sm" icon={Trash2} onClick={() => setLicences((rows) => rows.filter((_, j) => j !== i))}>Remove</HmsButton>
                  </div>
                );
              })}
              {Object.keys(errors).some((k) => k.startsWith('licences.')) && <HmsNotice tone="red">Every licence needs a name, and a valid date if one is given.</HmsNotice>}
            </Group>
            <HmsComingSoon title="Licence documents & expiry reminders" items={['Clinical Establishments registration', 'Fire NOC', 'Biomedical waste authorisation', 'Pharmacy drug licence', 'PCPNDT']} note="Upload each certificate; reminders before it expires." />
            {suggestions.length > 0 && (
              <Group title="Common licences" about="Most hospitals in India need these. Click one to add it, then fill its number and date.">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {suggestions.map((n) => (
                    <HmsButton key={n} size="sm" icon={Plus} onClick={() => setLicences((rows) => [...rows, { name: n, number: '', validTill: '' }])}>{n}</HmsButton>
                  ))}
                </div>
              </Group>
            )}
          </>
        );
      }
      case 'shifts': {
        const opd = form.opd;
        const setOpd = (o: Partial<typeof opd>) => setForm((f) => (f ? { ...f, opd: { ...f.opd, ...o } } : f));
        return (
          <>
            <ShiftManager />
            <Group title="OPD days and hours" about="When the OPD takes patients. Appointments and tokens are offered only in these hours. Emergency runs 24 hours, every day.">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {s.options.days.map((day) => {
                  const on = opd.days.includes(day);
                  return (
                    <button key={day} type="button" aria-pressed={on} onClick={() => setOpd({ days: on ? opd.days.filter((x) => x !== day) : [...opd.days, day] })}
                      style={{ height: '32px', minWidth: '56px', padding: '0 12px', borderRadius: '9999px', fontSize: '13px', fontWeight: 600, cursor: 'pointer',
                        border: `1px solid ${on ? HMS.primary : HMS.border}`, background: on ? HMS.primaryTint : '#fff', color: on ? HMS.primaryStrong : HMS.textSecondary }}>
                      {DAY_NAMES[day]?.slice(0, 3) || day}
                    </button>
                  );
                })}
              </div>
              {errors['opd.days'] && <span role="alert" style={{ fontSize: '12px', color: '#dc2626' }}>{errors['opd.days']}</span>}
              <div style={GRID}>
                <HmsField label="Opens" required htmlFor="hp-opd-from"><input id="hp-opd-from" type="time" style={INPUT} value={opd.from} onChange={(e) => setOpd({ from: e.target.value })} /></HmsField>
                <HmsField label="Closes" required htmlFor="hp-opd-to"><input id="hp-opd-to" type="time" style={INPUT} value={opd.to} onChange={(e) => setOpd({ to: e.target.value })} /></HmsField>
              </div>
              {errors['opd.hours'] && <span role="alert" style={{ fontSize: '12px', color: '#dc2626' }}>{errors['opd.hours']}</span>}
            </Group>
          </>
        );
      }
      default:
        return null;
    }
  };

  const withPreview = PREVIEW_TABS.includes(tab);
  // errors about fields that live on another tab (Contact and Address are one save on the server)
  const elsewhere = TABS.filter((t) => t.key !== tab && t.fields).map((t) => ({
    tab: t.key, label: t.label, messages: t.fields![1].filter((k) => errors[k]).map((k) => errors[k]),
  })).filter((x) => x.messages.length);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div>
        <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>Hospital profile</h1>
        <p style={{ fontSize: '13px', color: HMS.textSecondary, margin: '4px 0 0' }}>Your hospital's details, as printed on bills, prescriptions and reports. Each tab is saved on its own. Fields marked * are required.</p>
      </div>
      <form onSubmit={save} noValidate style={{ ...PANEL, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <div role="tablist" aria-label="Hospital profile" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', padding: '16px 20px', borderBottom: `1px solid ${HMS.border}` }}>
          {TABS.map((t) => {
            const on = t.key === tab;
            const Icon = t.icon;
            const count = t.key === 'licences' ? (s.licences.length ? String(s.licences.length) : null) : filled(t);
            return (
              <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => pick(t.key)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '34px', padding: '0 14px', borderRadius: '9999px', cursor: 'pointer', fontSize: '13px', fontWeight: 600,
                  border: `1px solid ${on ? HMS.primary : HMS.border}`, background: on ? HMS.primary : '#fff', color: on ? '#fff' : HMS.textSecondary }}>
                <Icon size={14} />{t.label}
                {count && <span style={{ fontSize: '11px', fontWeight: 600, padding: '1px 6px', borderRadius: '9999px', background: on ? 'rgba(255,255,255,0.2)' : HMS.subtle, color: on ? '#fff' : HMS.textSecondary }}>{count}</span>}
              </button>
            );
          })}
        </div>
        <div style={{ padding: '20px', display: 'grid', gridTemplateColumns: withPreview ? 'minmax(0, 1fr) minmax(260px, 340px)' : 'minmax(0, 1fr)', gap: '20px', alignItems: 'start' }} className="hms-profile-grid">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
            {saved && <div role="status"><HmsNotice tone="green">{saved}</HmsNotice></div>}
            {errors[''] && <div role="alert"><HmsNotice tone="red">{errors['']}</HmsNotice></div>}
            {elsewhere.length > 0 && (
              // Contact and Address are saved together: a refusal can be about fields on the other tab, which would
              // otherwise be invisible here and make Save look broken
              <div role="alert">
                <HmsNotice tone="red" action={<HmsButton size="sm" onClick={() => { const keep = errors; setTab(elsewhere[0].tab); setErrors(keep); }}>Open {elsewhere[0].label}</HmsButton>}>
                  Not saved. {elsewhere.map((e) => `On the ${e.label} tab: ${e.messages.join(' ')}`).join(' ')}
                </HmsNotice>
              </div>
            )}
            {tab === 'general' && s.hospital.codeLocked && <HmsNotice tone="blue"><Lock size={13} style={{ verticalAlign: '-2px' }} /> The hospital is live: its code is locked.</HmsNotice>}
            {body()}
          </div>
          {withPreview && <PrintPreview g={draft.general || {}} c={draft.contact || {}} b={draft.branding || {}} logo={logo.url} />}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '12px 20px', borderTop: `1px solid ${HMS.border}`, background: HMS.subtle }}>
          <HmsButton variant="primary" icon={Save} submit disabled={busy}>{busy ? 'Saving…' : tab === 'shifts' ? 'Save OPD hours' : `Save ${TABS.find((t) => t.key === tab)?.label.toLowerCase()}`}</HmsButton>
        </div>
      </form>
      <style>{'@media (max-width: 1100px) { .hms-profile-grid { grid-template-columns: 1fr !important; } .hms-profile-grid aside { position: static !important; } }'}</style>
    </div>
  );
};

export default HospitalProfilePage;
