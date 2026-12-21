// OPD nurse (new look): the vital signs as one compact band in the patient panel — BP, pulse, temperature,
// SpO₂, respiratory rate, weight, height, blood sugar, consciousness and oxygen — with the NEWS2 score and BMI
// worked out as the nurse types (docs/HEALTHRAY_GAP.md section 11, rule 16 "work in place").
import React from 'react';
import { T } from '../../styles/tokens';
import { HmsStatusPill } from '../../components/hms/HmsParts';
import type { HmsState } from '../../components/hms/HmsParts';
import { getVitalFlagDetails } from './vitalRanges';
import { news2, obsOf, NEWS_BAND, ObsForm } from './triageRules';

export interface BandExtra {
  weight: string;
  height: string;
  rbs: string;
}

const AVPU: { key: Exclude<ObsForm['avpu'], ''>; label: string; title: string }[] = [
  { key: 'A', label: 'Alert', title: 'Alert' },
  { key: 'C', label: 'C', title: 'New confusion' },
  { key: 'V', label: 'V', title: 'Responds to voice' },
  { key: 'P', label: 'P', title: 'Responds to pain' },
  { key: 'U', label: 'U', title: 'Unresponsive' },
];

const NUM = (v: string) => v.replace(/[^0-9.]/g, '');
const MONO: React.CSSProperties = { fontFamily: T['font-mono'], fontVariantNumeric: 'tabular-nums' };
const LABEL: React.CSSProperties = { display: 'block', fontSize: T['fs-xs'], fontWeight: 600, color: T.label, marginBottom: '4px', whiteSpace: 'nowrap' };
const UNIT: React.CSSProperties = { fontWeight: 400, color: T['text-muted'] };

/** Border colour of an input from the adult range flags (red = critical, amber = outside normal). */
const edge = (field: string | null, value: string, age?: number): { border: string; flag?: string } => {
  const f = field && value ? getVitalFlagDetails(field, value, age) : null;
  if (!f) return { border: T['border-field'] };
  return { border: f.level === 'critical' ? T['st-danger-text'] : T['st-waiting-text'], flag: f.label };
};

const box = (border: string): React.CSSProperties => ({
  ...MONO, width: '100%', minWidth: 0, height: T['control-h-sm'], padding: '0 8px', borderRadius: T['r-control-sm'],
  border: `1px solid ${border}`, background: T.surface, color: T.text, fontSize: T['fs-md'], boxSizing: 'border-box',
});

export const VitalsBand: React.FC<{
  value: ObsForm;
  extra: BandExtra;
  onChange: (v: ObsForm) => void;
  onExtra: (k: keyof BandExtra, v: string) => void;
  age?: number;
  idPrefix: string;
}> = ({ value: f, extra, onChange, onExtra, age, idPrefix }) => {
  const set = (k: keyof ObsForm, v: string | boolean) => onChange({ ...f, [k]: v });
  const r = news2(obsOf(f), age);
  const child = age !== undefined && age > 0 && age < 16;
  const newsState: HmsState = !r ? 'neutral' : r.band === 'HIGH' ? 'danger' : r.band === 'LOW' ? 'done' : 'waiting';
  const hM = Number(extra.height) / 100;
  const bmi = hM > 0 && Number(extra.weight) > 0 ? Math.round((Number(extra.weight) / (hM * hM)) * 10) / 10 : null;

  const field = (key: string, label: string, unit: string, val: string, flagKey: string | null, onVal: (v: string) => void, ph: string) => {
    const e = edge(flagKey, val, age);
    return (
      <div key={key} style={{ minWidth: 0 }}>
        <label htmlFor={`${idPrefix}-${key}`} style={LABEL}>
          {label} <span style={UNIT}>{unit}</span>
        </label>
        <input id={`${idPrefix}-${key}`} inputMode="decimal" style={box(e.border)} placeholder={ph} value={val} onChange={(ev) => onVal(NUM(ev.target.value))} aria-invalid={e.flag ? true : undefined} title={e.flag} />
      </div>
    );
  };

  return (
    <section aria-label="Vital signs" style={{ background: T['surface-subtle'], borderLeft: `3px solid var(--st-engaged-text)`, borderRadius: T['r-sm'], padding: `${T['sp-3']} ${T['sp-3']}`, display: 'flex', flexDirection: 'column', gap: T['sp-3'] }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: T['sp-2'], flexWrap: 'wrap' }}>
        <span style={{ fontSize: T['fs-xs'], fontWeight: 700, color: 'var(--st-engaged-text)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Vitals</span>
        <span style={{ display: 'inline-flex', gap: T['sp-2'], alignItems: 'center' }} aria-live="polite">
          {bmi !== null && <span style={{ ...MONO, fontSize: T['fs-xs'], color: T['text-secondary'] }}>BMI {bmi}</span>}
          <HmsStatusPill state={newsState} label={r ? `NEWS2 ${r.score} · ${NEWS_BAND[r.band].label}` : child ? 'NEWS2 — (under 16)' : 'NEWS2 —'} />
        </span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: `${T['sp-2']} ${T['sp-3']}` }}>
        <div style={{ minWidth: 0 }}>
          <label htmlFor={`${idPrefix}-sys`} style={LABEL}>
            BP <span style={UNIT}>mmHg</span>
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <input id={`${idPrefix}-sys`} aria-label="Systolic" inputMode="numeric" style={box(T['border-field'])} placeholder="120" value={f.sys} onChange={(e) => set('sys', NUM(e.target.value))} />
            <span aria-hidden="true" style={{ color: T['text-muted'] }}>/</span>
            <input aria-label="Diastolic" inputMode="numeric" style={box(T['border-field'])} placeholder="80" value={f.dia} onChange={(e) => set('dia', NUM(e.target.value))} />
          </div>
        </div>
        {field('pulse', 'Pulse', 'bpm', f.pulse, 'pulse', (v) => set('pulse', v), '72')}
        {field('temp', 'Temp', '°F', f.temp, 'temp', (v) => set('temp', v), '98.6')}
        {field('spo2', 'SpO₂', '%', f.spo2, 'spo2', (v) => set('spo2', v), '98')}
        {field('rr', 'RR', '/min', f.rr, 'respiratoryRate', (v) => set('rr', v), '16')}
        {field('w', 'Weight', 'kg', extra.weight, null, (v) => onExtra('weight', v), '—')}
        {field('h', 'Height', 'cm', extra.height, null, (v) => onExtra('height', v), '—')}
        {field('rbs', 'Sugar', 'mg/dL', extra.rbs, 'rbs', (v) => onExtra('rbs', v), 'RBS')}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: T['sp-3'], flexWrap: 'wrap' }}>
        <div role="radiogroup" aria-label="Consciousness" style={{ display: 'inline-flex', gap: '4px' }}>
          {AVPU.map((a) => {
            const on = f.avpu === a.key;
            const tone: HmsState = a.key === 'A' ? 'done' : 'danger';
            return (
              <button
                key={a.key}
                type="button"
                role="radio"
                aria-checked={on}
                title={a.title}
                onClick={() => set('avpu', a.key)}
                style={{ height: T['control-h-sm'], minWidth: '36px', padding: '0 10px', borderRadius: T['r-pill'], fontSize: T['fs-sm'], fontWeight: 600, cursor: 'pointer',
                  border: `1px solid ${on ? `var(--st-${tone}-text)` : T['border-field']}`, background: on ? `var(--st-${tone}-bg)` : T.surface, color: on ? `var(--st-${tone}-text)` : T.text }}
              >
                {a.label}
              </button>
            );
          })}
        </div>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: T['fs-sm'], color: T.text, cursor: 'pointer' }}>
          <input type="checkbox" checked={f.onOxygen} onChange={(e) => set('onOxygen', e.target.checked)} style={{ width: '16px', height: '16px', accentColor: T.primary }} />
          On oxygen
        </label>
      </div>
    </section>
  );
};
