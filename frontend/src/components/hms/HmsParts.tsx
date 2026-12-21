// HMS kit v2 parts (UI redesign Phase 2b, docs/UI_TOKEN_SPEC.md section 5.10).
// Presentation only: screens pass data in; nothing here calls the server. Colours come from a state, never a hex.
import React from 'react';
import { Check } from 'lucide-react';
import { T } from '../../styles/tokens';
import { initialsOf } from './HmsPrimitives';

/** The status table (spec 3.3): pick a state, never a colour. */
export type HmsState = 'new' | 'waiting' | 'engaged' | 'checkout' | 'done' | 'danger' | 'blocked' | 'occupied' | 'neutral';
/** Today's badge tones are states of the same table: lets a screen move from HmsBadge to HmsStatusPill unchanged. */
export const stateOfTone = (tone: 'gray' | 'green' | 'amber' | 'red' | 'blue' | 'dark' | 'orange'): HmsState =>
  ({ gray: 'neutral', green: 'done', amber: 'waiting', red: 'danger', blue: 'new', dark: 'occupied', orange: 'blocked' } as const)[tone];
const st = (state: HmsState, part: 'bg' | 'text' | 'border' | 'solid') => `var(--st-${state}-${part})`;

const MONO: React.CSSProperties = { fontFamily: T['font-mono'], fontVariantNumeric: 'tabular-nums' };

/* ------------------------------------------------------------------ */
/* Status pill                                                         */
/* ------------------------------------------------------------------ */

export const HmsStatusPill: React.FC<{ state: HmsState; label: string; dot?: boolean }> = ({ state, label, dot = true }) => (
  <span
    style={{
      display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '2px 10px', borderRadius: T['r-pill'],
      fontSize: T['fs-xs'], fontWeight: 600, lineHeight: '18px', whiteSpace: 'nowrap',
      background: st(state, 'bg'), color: st(state, 'text'), border: `1px solid ${st(state, 'border')}`,
    }}
  >
    {dot && <span aria-hidden="true" style={{ width: '6px', height: '6px', borderRadius: T['r-full'], background: st(state, 'text') }} />}
    {label}
  </span>
);

/* ------------------------------------------------------------------ */
/* Patient strip                                                       */
/* ------------------------------------------------------------------ */

export interface HmsPatientStripProps {
  name: string;
  /** UHID, age / sex, token, IP number … shown as mono chips */
  chips?: string[];
  status?: { state: HmsState; label: string };
  /** right side, e.g. the doctor */
  meta?: React.ReactNode;
  actions?: React.ReactNode;
}

export const HmsPatientStrip: React.FC<HmsPatientStripProps> = ({ name, chips = [], status, meta, actions }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: T['sp-3'], padding: `${T['sp-3']} ${T['sp-5']}`, background: T.surface, borderBottom: `1px solid ${T['border-card']}`, flexWrap: 'wrap', minWidth: 0 }}>
    <span aria-hidden="true" style={{ width: '40px', height: '40px', borderRadius: T['r-full'], background: T['primary-tint'], color: T['primary-strong'], display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: T['fs-sm'], flexShrink: 0 }}>
      {initialsOf(name)}
    </span>
    <div style={{ minWidth: 0, flex: '1 1 240px' }}>
      <div style={{ fontSize: T['fs-lg'], fontWeight: 700, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={name}>{name}</div>
      {chips.length > 0 && (
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '4px' }}>
          {chips.map((c) => (
            <span key={c} style={{ ...MONO, fontSize: T['fs-xs'], color: st('neutral', 'text'), background: st('neutral', 'bg'), border: `1px solid ${st('neutral', 'border')}`, borderRadius: T['r-sm'], padding: '1px 8px' }}>{c}</span>
          ))}
        </div>
      )}
    </div>
    {(status || meta) && (
      // marginLeft auto: when a narrow panel drops this column to its own line it stays at the right edge (18 Dec 2026)
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px', flexShrink: 0, marginLeft: 'auto' }}>
        {status && <HmsStatusPill state={status.state} label={status.label} />}
        {meta && <span style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>{meta}</span>}
      </div>
    )}
    {actions && <div style={{ display: 'flex', gap: T['sp-2'], flexShrink: 0 }}>{actions}</div>}
  </div>
);

/* ------------------------------------------------------------------ */
/* Count chips (filter a list by its existing filters)                 */
/* ------------------------------------------------------------------ */

export interface HmsCountChip {
  key: string;
  label: string;
  count?: number | null;
  state?: HmsState;
}

export const HmsCountChips: React.FC<{ items: HmsCountChip[]; value: string; onChange: (key: string) => void; label: string }> = ({ items, value, onChange, label }) => (
  <div role="group" aria-label={label} style={{ display: 'flex', gap: T['sp-2'], flexWrap: 'wrap' }}>
    {items.map((c) => {
      const on = c.key === value;
      const s = c.state ?? 'neutral';
      return (
        <button
          key={c.key}
          type="button"
          aria-pressed={on}
          onClick={() => onChange(c.key)}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: '8px', height: T['control-h-sm'], padding: '0 12px', borderRadius: T['r-pill'],
            fontSize: T['fs-sm'], fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
            background: on ? T['selected-strong'] : T.surface, color: on ? T['on-primary'] : T.text,
            border: `1px solid ${on ? T['selected-strong'] : T['border-card']}`,
          }}
        >
          {c.label}
          {c.count !== undefined && (
            <span style={{ ...MONO, fontSize: T['fs-xs'], padding: '0 6px', borderRadius: T['r-pill'], background: on ? T['on-primary-chip-bg'] : st(s, 'bg'), color: on ? T['on-primary'] : st(s, 'text') }}>
              {c.count ?? '—'}
            </span>
          )}
        </button>
      );
    })}
  </div>
);

/* ------------------------------------------------------------------ */
/* Table                                                               */
/* ------------------------------------------------------------------ */

export interface HmsColumn<R> {
  key: string;
  header: string;
  render?: (row: R) => React.ReactNode;
  align?: 'left' | 'right' | 'center';
  /** codes, money, vitals: mono with even digits */
  mono?: boolean;
  width?: string;
}

export interface HmsTableProps<R> {
  caption: string;
  /** show the caption on screen (default: screen readers only) */
  showCaption?: boolean;
  columns: HmsColumn<R>[];
  rows: R[];
  rowKey: (row: R) => string;
  empty: React.ReactNode;
  loading?: boolean;
  onRowClick?: (row: R) => void;
  selectedKey?: string | null;
}

const SR_ONLY: React.CSSProperties = { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' };

export function HmsTable<R>({ caption, showCaption, columns, rows, rowKey, empty, loading, onRowClick, selectedKey }: HmsTableProps<R>) {
  const cell = (c: HmsColumn<R>): React.CSSProperties => ({
    padding: `var(--row-pad-y) var(--cell-pad-x)`, textAlign: c.align ?? 'left', width: c.width, ...(c.mono ? MONO : null),
  });
  return (
    <div style={{ border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], overflow: 'auto', background: T.surface }}>
      <table aria-busy={loading || undefined} style={{ width: '100%', borderCollapse: 'collapse', fontSize: T['fs-md'], color: T.text }}>
        <caption style={showCaption ? { textAlign: 'left', padding: `${T['sp-3']} ${T['sp-4']}`, fontWeight: 700 } : SR_ONLY}>{caption}</caption>
        <thead>
          <tr style={{ background: T['surface-subtle'] }}>
            {columns.map((c) => (
              <th key={c.key} scope="col" style={{ ...cell(c), fontFamily: 'inherit', fontSize: T['fs-xs'], fontWeight: 700, color: T.label, textTransform: 'uppercase', letterSpacing: '0.04em', borderBottom: `1px solid ${T['border-card']}`, whiteSpace: 'nowrap' }}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading
            ? [0, 1, 2].map((i) => (
                <tr key={`s${i}`}>
                  {columns.map((c) => (
                    <td key={c.key} style={{ ...cell(c), borderBottom: `1px solid ${T.divider}` }}>
                      <span className="hms-skel" style={{ width: '70%', height: '12px' }} />
                    </td>
                  ))}
                </tr>
              ))
            : rows.length === 0
              ? (
                <tr>
                  <td colSpan={columns.length} style={{ padding: `${T['sp-7']} ${T['sp-4']}`, textAlign: 'center', color: T['text-secondary'] }}>{empty}</td>
                </tr>
              )
              : rows.map((r) => {
                  const k = rowKey(r);
                  const sel = selectedKey === k;
                  return (
                    <tr
                      key={k}
                      className={onRowClick ? 'hms-row' : undefined}
                      tabIndex={onRowClick ? 0 : undefined}
                      aria-selected={onRowClick ? sel : undefined}
                      onClick={onRowClick ? () => onRowClick(r) : undefined}
                      onKeyDown={onRowClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRowClick(r); } } : undefined}
                      style={{ cursor: onRowClick ? 'pointer' : undefined, background: sel ? T['selected-bg'] : undefined, boxShadow: sel ? `inset 3px 0 0 ${T['selected-border']}` : undefined }}
                    >
                      {columns.map((c) => (
                        <td key={c.key} style={{ ...cell(c), borderBottom: `1px solid ${T.divider}` }}>
                          {c.render ? c.render(r) : String((r as Record<string, unknown>)[c.key] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  );
                })}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Summary card (bill, settlement)                                     */
/* ------------------------------------------------------------------ */

export const HmsSummaryCard: React.FC<{
  title: string;
  lines: { label: React.ReactNode; value: React.ReactNode; hint?: React.ReactNode }[];
  total?: { label: string; value: React.ReactNode; state: HmsState };
  footer?: React.ReactNode;
}> = ({ title, lines, total, footer }) => (
  <section style={{ border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], background: T.surface, overflow: 'hidden' }}>
    <h3 style={{ margin: 0, padding: `${T['sp-3']} ${T['sp-4']}`, fontSize: T['fs-xs'], fontWeight: 700, color: T.label, textTransform: 'uppercase', letterSpacing: '0.04em', background: T['surface-subtle'], borderBottom: `1px solid ${T['border-card']}` }}>{title}</h3>
    <dl style={{ margin: 0 }}>
      {lines.map((l, i) => (
        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: T['sp-3'], padding: `var(--row-pad-y) ${T['sp-4']}`, borderBottom: `1px solid ${T.divider}` }}>
          <dt style={{ color: T['text-secondary'] }}>{l.label}{l.hint && <div style={{ fontSize: T['fs-xs'], color: T['text-muted'] }}>{l.hint}</div>}</dt>
          <dd style={{ margin: 0, ...MONO, color: T.text }}>{l.value}</dd>
        </div>
      ))}
    </dl>
    {total && (
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: T['sp-3'], padding: `${T['sp-3']} ${T['sp-4']}`, background: st(total.state, 'bg'), color: st(total.state, 'text'), fontWeight: 700 }}>
        <span>{total.label}</span>
        <span style={{ ...MONO, fontSize: T['fs-lg'] }}>{total.value}</span>
      </div>
    )}
    {footer && <div style={{ padding: `${T['sp-3']} ${T['sp-4']}`, borderTop: `1px solid ${T['border-card']}` }}>{footer}</div>}
  </section>
);

/* ------------------------------------------------------------------ */
/* Coming soon: a locked card for an item that will be built later     */
/* ------------------------------------------------------------------ */

export const HmsComingSoon: React.FC<{ title: string; items: string[]; note: string }> = ({ title, items, note }) => (
  <section aria-label={title} style={{ border: `1px dashed ${T['border-card']}`, borderRadius: T['r-lg'], background: T['surface-subtle'], padding: `${T['sp-3']} ${T['sp-4']}` }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: T['sp-3'] }}>
      <h3 style={{ margin: 0, fontSize: T['fs-md'], fontWeight: 700, color: T.text }}>{title}</h3>
      <HmsStatusPill state="neutral" label="Coming soon" dot={false} />
    </div>
    <ul style={{ margin: `${T['sp-2']} 0`, paddingLeft: T['sp-4'], color: T['text-secondary'] }}>
      {items.map((x) => <li key={x}>{x}</li>)}
    </ul>
    <p style={{ margin: 0, fontSize: T['fs-xs'], color: T['text-muted'] }}>{note}</p>
  </section>
);

/* ------------------------------------------------------------------ */
/* Steps (who did what, when)                                          */
/* ------------------------------------------------------------------ */

export interface HmsStep {
  label: string;
  done?: boolean;
  current?: boolean;
  by?: string;
  at?: string;
}

export const HmsSteps: React.FC<{ steps: HmsStep[] }> = ({ steps }) => (
  <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
    {steps.map((s, i) => {
      const last = i === steps.length - 1;
      return (
        <li key={s.label} aria-current={s.current ? 'step' : undefined} style={{ display: 'flex', gap: T['sp-3'], position: 'relative', paddingBottom: last ? 0 : T['sp-4'] }}>
          {!last && <span aria-hidden="true" style={{ position: 'absolute', left: '11px', top: '24px', bottom: 0, width: '2px', background: s.done ? st('done', 'solid') : T['border-card'] }} />}
          <span
            aria-hidden="true"
            className={s.done ? 'hms-tick' : undefined}
            style={{
              width: '24px', height: '24px', borderRadius: T['r-full'], flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: s.done ? st('done', 'solid') : T.surface, color: T['on-primary'],
              border: `2px solid ${s.done ? st('done', 'solid') : s.current ? T.primary : T['border-field']}`,
            }}
          >
            {s.done && <Check size={14} strokeWidth={3} />}
          </span>
          <div style={{ minWidth: 0, paddingTop: '2px' }}>
            <div style={{ fontWeight: s.current ? 700 : 600, color: s.done || s.current ? T.text : T['text-secondary'] }}>
              {s.label}
              <span style={SR_ONLY}>{s.done ? ' (done)' : s.current ? ' (current)' : ' (to do)'}</span>
            </div>
            {s.done && (s.by || s.at) && <div style={{ fontSize: T['fs-xs'], color: T['text-muted'], marginTop: '2px' }}>{[s.by, s.at].filter(Boolean).join(' · ')}</div>}
          </div>
        </li>
      );
    })}
  </ol>
);

/* ------------------------------------------------------------------ */
/* Band (vitals, complaints, diagnosis): neutral with a coloured edge  */
/* ------------------------------------------------------------------ */

export const HmsBand: React.FC<{ label: string; state?: HmsState; children: React.ReactNode }> = ({ label, state = 'new', children }) => (
  <div style={{ background: T['surface-subtle'], borderLeft: `3px solid ${st(state, 'text')}`, borderRadius: T['r-sm'], padding: `${T['sp-2']} ${T['sp-3']}` }}>
    <div style={{ fontSize: T['fs-xs'], fontWeight: 700, color: st(state, 'text'), textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</div>
    <div style={{ marginTop: '2px', color: T.text }}>{children}</div>
  </div>
);

/* ------------------------------------------------------------------ */
/* Bed card                                                            */
/* ------------------------------------------------------------------ */

export type HmsBedState = 'vacant' | 'occupied' | 'cleaning' | 'blocked' | 'reserved';
const BED: Record<HmsBedState, { state: HmsState; word: string }> = {
  vacant: { state: 'done', word: 'Vacant' },
  occupied: { state: 'occupied', word: 'Occupied' },
  cleaning: { state: 'blocked', word: 'Cleaning' },
  blocked: { state: 'danger', word: 'Blocked' },
  reserved: { state: 'new', word: 'Reserved' },
};

export const HmsBedCard: React.FC<{ bed: string; state: HmsBedState; patient?: string; meta?: React.ReactNode; onClick?: () => void; selected?: boolean }> = ({ bed, state, patient, meta, onClick, selected }) => {
  const b = BED[state];
  const body = (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: T['sp-2'], padding: `6px ${T['sp-3']}`, background: st(b.state, 'solid'), color: T['on-primary'] }}>
        <span style={{ ...MONO, fontWeight: 700 }}>{bed}</span>
        <span style={{ fontSize: T['fs-xs'], fontWeight: 700 }}>{b.word}</span>
      </div>
      <div style={{ padding: `${T['sp-2']} ${T['sp-3']}`, minHeight: '44px', textAlign: 'left' }}>
        <div style={{ fontWeight: 600, color: patient ? T.text : T['text-muted'], overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{patient || '—'}</div>
        {meta && <div style={{ fontSize: T['fs-xs'], color: T['text-secondary'], marginTop: '2px' }}>{meta}</div>}
      </div>
    </>
  );
  const frame: React.CSSProperties = {
    display: 'block', width: '100%', padding: 0, overflow: 'hidden', background: T.surface, borderRadius: T['r-md'], fontSize: T['fs-sm'],
    border: `1px solid ${selected ? T['selected-border'] : T['border-card']}`, boxShadow: selected ? `0 0 0 2px ${T['selected-border']}` : T['sh-1'],
  };
  return onClick ? (
    <button type="button" aria-pressed={!!selected} onClick={onClick} style={{ ...frame, cursor: 'pointer', fontFamily: 'inherit' }}>{body}</button>
  ) : (
    <div style={frame}>{body}</div>
  );
};

/* ------------------------------------------------------------------ */
/* Skeleton                                                            */
/* ------------------------------------------------------------------ */

export const HmsSkeleton: React.FC<{ width?: number | string; height?: number | string }> = ({ width = '100%', height = 12 }) => (
  <span className="hms-skel" aria-hidden="true" style={{ width, height }} />
);

/* ------------------------------------------------------------------ */
/* Sub-tabs: sections of one menu item (e.g. Live queue · Appointments) */
/* ------------------------------------------------------------------ */

export interface HmsSubTab {
  key: string;
  label: string;
  count?: number;
  alert?: boolean;
}

export const HmsSubTabs: React.FC<{ items: HmsSubTab[]; value: string; onChange: (key: string) => void; label: string }> = ({ items, value, onChange, label }) => (
  <div role="tablist" aria-label={label} style={{ display: 'flex', gap: '4px', borderBottom: `1px solid ${T['border-card']}`, overflowX: 'auto' }}>
    {items.map((t) => {
      const on = t.key === value;
      return (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={on}
          tabIndex={on ? 0 : -1}
          onClick={() => onChange(t.key)}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
            const i = items.findIndex((x) => x.key === value);
            const next = items[(i + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length];
            onChange(next.key);
          }}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 14px', marginBottom: '-1px', background: 'transparent', cursor: 'pointer', whiteSpace: 'nowrap',
            border: 'none', borderBottom: `2px solid ${on ? T.primary : 'transparent'}`, color: on ? T['primary-strong'] : T['text-secondary'], fontSize: T['fs-md'], fontWeight: on ? 700 : 600,
          }}
        >
          {t.label}
          {t.count !== undefined && (
            <span style={{ ...MONO, fontSize: T['fs-xs'], padding: '0 7px', borderRadius: T['r-pill'], background: t.alert ? st('danger', 'bg') : on ? T['primary-tint'] : st('neutral', 'bg'), color: t.alert ? st('danger', 'text') : on ? T['primary-strong'] : st('neutral', 'text') }}>{t.count}</span>
          )}
        </button>
      );
    })}
  </div>
);

/* ------------------------------------------------------------------ */
/* Count tiles: small coloured boxes that filter a list                 */
/* ------------------------------------------------------------------ */

export const HmsCountTiles: React.FC<{ items: HmsCountChip[]; value: string; onChange: (key: string) => void; label: string }> = ({ items, value, onChange, label }) => (
  <div role="group" aria-label={label} style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`, gap: '8px' }}>
    {items.map((c) => {
      const on = c.key === value;
      const s = c.state ?? 'neutral';
      return (
        <button
          key={c.key}
          type="button"
          aria-pressed={on}
          onClick={() => onChange(c.key)}
          style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', padding: '8px 6px', borderRadius: T['r-md'], cursor: 'pointer', minWidth: 0,
            background: st(s, 'bg'), color: st(s, 'text'), border: `1.5px solid ${on ? st(s, 'text') : st(s, 'border')}`, boxShadow: on ? `0 0 0 1px ${st(s, 'text')}` : 'none',
          }}
        >
          <span style={{ ...MONO, fontSize: T['fs-lg'], fontWeight: 700, lineHeight: 1.1 }}>{c.count ?? '—'}</span>
          <span style={{ fontSize: T['fs-xs'], fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{c.label}</span>
        </button>
      );
    })}
  </div>
);

/* ------------------------------------------------------------------ */
/* List card: an item worked through in time order (appointment, order) */
/* ------------------------------------------------------------------ */

export const HmsListCard: React.FC<{
  title: string;
  time?: string;
  tag?: { label: string; state: HmsState };
  code?: string;
  status?: React.ReactNode;
  /** a short number shown big on the right, e.g. the token */
  big?: string;
  state: HmsState;
  selected?: boolean;
  onClick: () => void;
}> = ({ title, time, tag, code, status, big, state, selected, onClick }) => (
  <button
    type="button"
    aria-pressed={!!selected}
    onClick={onClick}
    style={{
      display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '4px 10px', width: '100%', textAlign: 'left', padding: '10px 12px', cursor: 'pointer', fontFamily: 'inherit',
      background: selected ? T['selected-bg'] : T.surface, borderRadius: T['r-md'], borderLeft: `4px solid ${st(state, 'text')}`,
      borderTop: `1px solid ${selected ? T['selected-border'] : T['border-card']}`, borderRight: `1px solid ${selected ? T['selected-border'] : T['border-card']}`, borderBottom: `1px solid ${selected ? T['selected-border'] : T['border-card']}`,
      boxShadow: selected ? `0 0 0 1px ${T['selected-border']}` : T['sh-1'],
    }}
  >
    <span style={{ fontWeight: 700, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={title}>{title}</span>
    <span style={{ ...MONO, fontSize: T['fs-xs'], color: T['text-secondary'], justifySelf: 'end' }}>{time}</span>
    <span style={{ display: 'flex', gap: '6px', alignItems: 'center', minWidth: 0, flexWrap: 'wrap' }}>
      {tag && <span style={{ fontSize: T['fs-xs'], fontWeight: 600, padding: '1px 8px', borderRadius: T['r-sm'], background: st(tag.state, 'bg'), color: st(tag.state, 'text') }}>{tag.label}</span>}
      {code && <span style={{ ...MONO, fontSize: T['fs-xs'], color: T['text-muted'] }}>{code}</span>}
    </span>
    <span />
    <span style={{ ...MONO, fontSize: T['fs-xs'], color: T['text-secondary'], overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{status}</span>
    <span style={{ ...MONO, fontSize: T['fs-lg'], fontWeight: 700, color: T['primary-strong'], justifySelf: 'end', alignSelf: 'end' }}>{big}</span>
  </button>
);

/* ------------------------------------------------------------------ */
/* Day calendar: one row per time step, events placed by minute         */
/* ------------------------------------------------------------------ */

export interface HmsCalendarEvent {
  key: string;
  /** minutes from midnight */
  minute: number;
  label: string;
  state: HmsState;
  selected?: boolean;
}

const clock = (min: number) => `${(Math.floor(min / 60) % 12) || 12}:${String(min % 60).padStart(2, '0')} ${min < 720 ? 'AM' : 'PM'}`;

export const HmsDayCalendar: React.FC<{
  label: string;
  /** first and last minute shown (from midnight) */
  start: number;
  end: number;
  step: number;
  events: HmsCalendarEvent[];
  onEvent: (key: string) => void;
  /** empty row clicked: book at this minute */
  onSlot?: (minute: number) => void;
}> = ({ label, start, end, step, events, onEvent, onSlot }) => {
  const rows: number[] = [];
  for (let m = start; m < end; m += step) rows.push(m);
  return (
    <div role="table" aria-label={label} style={{ border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], background: T.surface, overflow: 'hidden' }}>
      {rows.map((m) => {
        const inRow = events.filter((e) => e.minute >= m && e.minute < m + step).sort((a, b) => a.minute - b.minute);
        return (
          <div key={m} role="row" style={{ display: 'grid', gridTemplateColumns: '88px minmax(0, 1fr)', minHeight: '48px', borderBottom: `1px solid ${T.divider}` }}>
            <div role="rowheader" style={{ fontVariantNumeric: 'tabular-nums', fontSize: T['fs-sm'], color: T['text-muted'], padding: '14px 12px' }}>{clock(m)}</div>
            <div role="cell" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', padding: '6px 10px' }}>
              {inRow.map((e) => (
                <button
                  key={e.key}
                  type="button"
                  aria-pressed={!!e.selected}
                  onClick={() => onEvent(e.key)}
                  title={`${clock(e.minute)} · ${e.label}`}
                  style={{ padding: '6px 10px', borderRadius: T['r-sm'], cursor: 'pointer', fontSize: T['fs-sm'], fontWeight: 600, fontFamily: 'inherit',
                    background: st(e.state, 'bg'), color: st(e.state, 'text'), border: 'none', borderLeft: `3px solid ${st(e.state, 'text')}`,
                    boxShadow: e.selected ? `0 0 0 2px ${T['selected-border']}` : 'none' }}
                >
                  {e.label}
                </button>
              ))}
              {inRow.length === 0 && onSlot && (
                <button type="button" aria-label={`Book at ${clock(m)}`} onClick={() => onSlot(m)} className="hms-slot-free"
                  style={{ flex: 1, alignSelf: 'stretch', minHeight: '34px', background: 'transparent', border: `1px dashed transparent`, borderRadius: T['r-sm'], cursor: 'pointer', color: T['text-muted'], fontSize: T['fs-xs'], textAlign: 'left', padding: '0 8px' }}>
                  <span className="hms-slot-hint">+ Book</span>
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Choice chips: a small fixed set of options (visit type, payment)     */
/* ------------------------------------------------------------------ */

export const HmsChoiceChips: React.FC<{
  items: { key: string; label: string; disabled?: boolean; hint?: string }[];
  value: string;
  onChange: (key: string) => void;
  label: string;
}> = ({ items, value, onChange, label }) => (
  <div role="radiogroup" aria-label={label} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
    {items.map((c) => {
      const on = c.key === value;
      return (
        <button
          key={c.key}
          type="button"
          role="radio"
          aria-checked={on}
          disabled={c.disabled}
          title={c.hint}
          onClick={() => onChange(c.key)}
          style={{
            height: T['control-h-sm'], padding: '0 14px', borderRadius: T['r-sm'], fontSize: T['fs-sm'], fontWeight: 600, cursor: c.disabled ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit',
            background: on ? T['selected-strong'] : T.surface, color: on ? T['on-primary'] : c.disabled ? T['text-disabled'] : T.text,
            border: `1px solid ${on ? T['selected-strong'] : T['border-field']}`,
          }}
        >
          {c.label}
        </button>
      );
    })}
  </div>
);

/* ------------------------------------------------------------------ */
/* Panel: a titled dashboard section with an optional count and action  */
/* ------------------------------------------------------------------ */

export const HmsPanel: React.FC<{ title: string; count?: number; countState?: HmsState; action?: React.ReactNode; children: React.ReactNode; pad?: boolean }> = ({ title, count, countState = 'neutral', action, children, pad = true }) => (
  <section style={{ background: T.surface, border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], boxShadow: T['sh-1'], display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 16px', borderBottom: `1px solid ${T.divider}` }}>
      <h2 style={{ margin: 0, fontSize: T['fs-md'], fontWeight: 700, color: T.text }}>{title}</h2>
      {count !== undefined && <span style={{ ...MONO, fontSize: T['fs-xs'], fontWeight: 700, padding: '0 8px', borderRadius: T['r-pill'], background: st(countState, 'bg'), color: st(countState, 'text') }}>{count}</span>}
      <span style={{ flex: 1 }} />
      {action}
    </div>
    <div style={pad ? { padding: '12px 16px' } : undefined}>{children}</div>
  </section>
);

/* ------------------------------------------------------------------ */
/* Mini bars: a small bar chart (e.g. tokens per hour); busiest bar in the main colour */
/* ------------------------------------------------------------------ */

export const HmsMiniBars: React.FC<{ label: string; items: { label: string; value: number }[]; height?: number }> = ({ label, items, height = 64 }) => {
  const max = Math.max(1, ...items.map((i) => i.value));
  const peak = items.reduce((p, i) => (i.value > p ? i.value : p), 0);
  const sentence = `${label}: ${items.map((i) => `${i.label}:00 ${i.value}`).join(', ')}`;
  return (
    <div role="img" aria-label={sentence} style={{ display: 'flex', alignItems: 'flex-end', gap: '4px', height: `${height + 18}px` }}>
      {items.map((i) => (
        <div key={i.label} title={`${i.label}:00 · ${i.value}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', minWidth: 0 }}>
          <div style={{ width: '100%', height: `${Math.max(3, Math.round((i.value / max) * height))}px`, borderRadius: '3px 3px 0 0', background: i.value === peak && peak > 0 ? T.primary : st('new', 'bg'), border: `1px solid ${i.value === peak && peak > 0 ? T.primary : st('new', 'border')}` }} />
          <span aria-hidden="true" style={{ fontSize: '11px', color: T['text-muted'], fontVariantNumeric: 'tabular-nums' }}>{i.label}</span>
        </div>
      ))}
    </div>
  );
};
