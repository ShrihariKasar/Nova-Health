// HMS workspace standard — shared building blocks (HMS design bible, Section 19).
// Every department workspace composes these so sizes, colours and behaviour stay identical.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, ChevronDown, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { T } from '../../styles/tokens';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { useHmsShellSlots } from './hmsSlots';

/* ------------------------------------------------------------------ */
/* Tokens                                                              */
/* ------------------------------------------------------------------ */

// Values live in src/styles/tokens.css (docs/UI_TOKEN_SPEC.md); these are var() references.
export const HMS = {
  primary: T.primary,
  primaryStrong: T['primary-strong'],
  primaryTint: T['primary-tint'],
  primaryBorder: T['primary-border'],
  border: T['border-card'],
  divider: T.divider,
  subtle: T['surface-subtle'],
  page: T.page,
  text: T.text,
  textSecondary: T['text-secondary'],
  textMuted: T['text-muted'],
  label: T.label,
} as const;

export const PANEL: React.CSSProperties = {
  background: T.surface,
  border: `1px solid ${HMS.border}`,
  borderRadius: T['r-lg'],
  boxShadow: T['sh-1'],
  minWidth: 0,
};

export type HmsTone = 'gray' | 'green' | 'amber' | 'red' | 'blue' | 'dark' | 'orange';

// Each tone is one state of the status table (spec 3.3)
const st = (state: string) => ({ bg: `var(--st-${state}-bg)`, fg: `var(--st-${state}-text)`, bd: `var(--st-${state}-border)` });
const TONES: Record<HmsTone, { bg: string; fg: string; bd: string }> = {
  gray: st('neutral'),
  green: st('done'),
  amber: st('waiting'),
  red: st('danger'),
  blue: st('new'),
  orange: st('blocked'),
  dark: { bg: T['st-occupied-solid'], fg: T['on-primary'], bd: T['st-occupied-solid'] },
};

export const toneColors = (tone: HmsTone) => TONES[tone];

/** Uppercase label used for section headers, stat-strip labels and form groups (12px / 700). */
export const SECTION_LABEL: React.CSSProperties = {
  fontSize: '12px',
  fontWeight: 700,
  color: HMS.label,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
};

/** Text input / select styling (40px, radius 10, 14px). */
export const INPUT: React.CSSProperties = {
  width: '100%',
  height: T['control-h'],
  padding: '0 12px',
  border: '1px solid var(--border-field)',
  borderRadius: T['r-control'],
  fontSize: '14px',
  color: HMS.text,
  background: T.surface,
  outline: 'none',
  boxSizing: 'border-box',
};

export const TEXTAREA: React.CSSProperties = { ...INPUT, height: 'auto', minHeight: '84px', padding: '10px 12px', lineHeight: 1.5, resize: 'vertical' };

export const initialsOf = (name: string) =>
  name
    .replace(/^(Dr\.?|Mr\.?|Ms\.?|Mrs\.?)\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || '—';

/* ------------------------------------------------------------------ */
/* Badge                                                               */
/* ------------------------------------------------------------------ */

export const HmsBadge: React.FC<{ tone?: HmsTone; children: React.ReactNode; title?: string; dot?: boolean }> = ({
  tone = 'gray',
  children,
  title,
  dot,
}) => {
  const c = TONES[tone];
  return (
    <span
      title={title}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '5px',
        fontSize: '12px',
        fontWeight: 600,
        lineHeight: '18px',
        padding: '1px 8px',
        borderRadius: T['r-pill'],
        whiteSpace: 'nowrap',
        background: c.bg,
        color: c.fg,
        border: `1px solid ${c.bd}`,
      }}
    >
      {dot && <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: c.fg }} />}
      {children}
    </span>
  );
};

/* ------------------------------------------------------------------ */
/* Button                                                              */
/* ------------------------------------------------------------------ */

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

export interface HmsButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  icon?: LucideIcon;
  shortcut?: string;
  block?: boolean;
  submit?: boolean;
}

export const HmsButton = React.forwardRef<HTMLButtonElement, HmsButtonProps>(
  ({ variant = 'secondary', size = 'md', icon: Icon, shortcut, block, submit, children, style, ...rest }, ref) => {
    const palette: Record<ButtonVariant, React.CSSProperties> = {
      primary: { background: HMS.primary, color: T['on-primary'], border: `1px solid ${HMS.primary}` },
      secondary: { background: T.surface, color: HMS.text, border: '1px solid var(--border-field)' },
      danger: { background: T.surface, color: T['st-danger-text'], border: '1px solid var(--st-danger-border)' },
      ghost: { background: 'transparent', color: HMS.primary, border: '1px solid transparent' },
    };
    const sm = size === 'sm';
    return (
      <button
        ref={ref}
        type={submit ? 'submit' : 'button'}
        aria-keyshortcuts={shortcut}
        {...rest}
        style={{
          display: block ? 'flex' : 'inline-flex',
          width: block ? '100%' : undefined,
          alignItems: 'center',
          justifyContent: 'center',
          gap: sm ? '6px' : '8px',
          height: sm ? T['control-h-sm'] : T['control-h'],
          padding: sm ? '0 12px' : '0 16px',
          borderRadius: sm ? T['r-control-sm'] : T['r-control'],
          fontSize: sm ? '13px' : '14px',
          fontWeight: 600,
          whiteSpace: 'nowrap',
          cursor: rest.disabled ? 'not-allowed' : 'pointer',
          opacity: rest.disabled ? 0.55 : 1,
          flexShrink: 0,
          ...palette[variant],
          ...style,
        }}
      >
        {Icon && <Icon size={sm ? 16 : 18} />}
        {children}
        {shortcut && (
          <span
            className="hms-kbd"
            style={
              variant === 'primary'
                ? { background: T['on-primary-chip-bg'], borderColor: T['on-primary-chip-border'], color: T['on-primary'] }
                : undefined
            }
          >
            {shortcut}
          </span>
        )}
      </button>
    );
  }
);
HmsButton.displayName = 'HmsButton';

/* ------------------------------------------------------------------ */
/* Page header (19.4)                                                  */
/* ------------------------------------------------------------------ */

export interface HmsHeaderAction {
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  primary?: boolean;
  /** Alt+{key} shortcut, e.g. "R" → Alt+R. Registered by the shell. */
  shortcutKey?: string;
}

const PageHeaderV1: React.FC<{ title: string; description: string; actions?: HmsHeaderAction[] }> = ({
  title,
  description,
  actions = [],
}) => (
  <div
    style={{
      ...PANEL,
      padding: '22px 26px',
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: '16px',
      flexWrap: 'wrap',
    }}
  >
    <div style={{ minWidth: 0 }}>
      <h1 style={{ fontSize: T['fs-title'], fontWeight: 700, color: HMS.text, letterSpacing: '-0.01em', margin: 0 }}>{title}</h1>
      <p style={{ fontSize: '14px', color: T['text-secondary'], marginTop: '6px', marginBottom: 0 }}>{description}</p>
    </div>
    {actions.length > 0 && (
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        {actions.map((a) => (
          <HmsButton
            key={a.label}
            variant={a.primary ? 'primary' : 'secondary'}
            icon={a.icon}
            onClick={a.onClick}
            shortcut={a.shortcutKey ? `Alt+${a.shortcutKey}` : undefined}
          >
            {a.label}
          </HmsButton>
        ))}
      </div>
    )}
  </div>
);

/** v2: the title sits on the page (no card); actions on the right of the title, wrapping under it on narrow screens. */
const PageHeaderV2: React.FC<{ title: string; description: string; actions?: HmsHeaderAction[]; sub?: boolean }> = ({ title, description, actions = [], sub }) => {
  // sub: a section header inside a page that already has one, so the top chips are not shown twice
  const { statusChips: top } = useHmsShellSlots();
  const statusChips = sub ? null : top;
  return (
    <div data-look="v2" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', padding: '2px 2px 0' }}>
      {React.createElement(sub ? 'h2' : 'h1', { title: description, style: { fontSize: sub ? T['fs-lg'] : T['fs-title'], fontWeight: 700, color: HMS.text, letterSpacing: '-0.02em', margin: 0, lineHeight: 1.2, minWidth: 0 } }, title)}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        {statusChips && <div className="hms-topchips" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>{statusChips}</div>}
        {actions.map((a) => (
          <HmsButton key={a.label} variant={a.primary ? 'primary' : 'secondary'} icon={a.icon} onClick={a.onClick} shortcut={a.shortcutKey ? `Alt+${a.shortcutKey}` : undefined}>
            {a.label}
          </HmsButton>
        ))}
      </div>
    </div>
  );
};

export const HmsPageHeader: React.FC<{ title: string; description: string; actions?: HmsHeaderAction[]; sub?: boolean }> = (props) =>
  useUiPrefs().theme === 'v2' ? <PageHeaderV2 {...props} /> : <PageHeaderV1 {...props} />;

/* ------------------------------------------------------------------ */
/* KPI row (19.5) — exactly four equal, clickable cards                */
/* ------------------------------------------------------------------ */

export interface HmsKpi {
  key: string;
  label: string;
  /** null while loading or unavailable — never an invented number. */
  value: React.ReactNode | null;
  unit?: string;
  caption?: string;
  captionTone?: 'muted' | 'amber';
  badge?: { text: string; tone: HmsTone };
  alert?: boolean;
  loading?: boolean;
  onOpen: () => void;
  title: string;
}

const KpiRowV1: React.FC<{ items: [HmsKpi, HmsKpi, HmsKpi, HmsKpi] }> = ({ items }) => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '16px' }}>
    {items.map((k) => (
      <div
        key={k.key}
        role="button"
        tabIndex={0}
        className="hms-kpi"
        title={k.title}
        onClick={k.onOpen}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            k.onOpen();
          }
        }}
        style={{
          ...PANEL,
          padding: '18px 20px',
          minHeight: '120px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: '10px',
          cursor: 'pointer',
          border: k.alert ? '1.5px solid var(--st-danger-border)' : PANEL.border,
          boxShadow: k.alert ? T['sh-alert'] : PANEL.boxShadow,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
          <span style={{ fontSize: '14px', fontWeight: 600, color: k.alert ? T['st-danger-text'] : T['text-secondary'] }}>{k.label}</span>
          {k.badge && <HmsBadge tone={k.badge.tone}>{k.badge.text}</HmsBadge>}
        </div>
        <div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
            <span style={{ fontSize: '28px', fontWeight: 700, color: HMS.text, lineHeight: 1.15 }}>
              {k.loading ? (
                <span className="hms-skel" aria-label="Loading" style={{ width: '72px', height: '28px' }} />
              ) : k.value === null || k.value === undefined ? (
                '—'
              ) : (
                k.value
              )}
            </span>
            {k.unit && <span style={{ fontSize: '12px', color: HMS.textSecondary }}>{k.unit}</span>}
          </div>
          {k.caption && (
            <div style={{ fontSize: '12px', marginTop: '2px', color: k.captionTone === 'amber' ? T['st-waiting-text'] : HMS.textMuted }}>
              {k.caption}
            </div>
          )}
        </div>
      </div>
    ))}
  </div>
);

/** v2: lighter cards with a coloured left edge that follows the card's state; the state is also written in the badge. */
const KpiRowV2: React.FC<{ items: [HmsKpi, HmsKpi, HmsKpi, HmsKpi] }> = ({ items }) => (
  <div data-look="v2" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
    {items.map((k) => {
      const edge = k.alert ? T['st-danger-text'] : k.badge ? TONES[k.badge.tone].fg : T.primary;
      return (
        <div
          key={k.key}
          role="button"
          tabIndex={0}
          className="hms-kpi"
          title={k.title}
          onClick={k.onOpen}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); k.onOpen(); } }}
          style={{ ...PANEL, borderLeft: `4px solid ${edge}`, padding: '14px 16px', minHeight: '96px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '6px', cursor: 'pointer' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '13px', fontWeight: 600, color: k.alert ? T['st-danger-text'] : T['text-secondary'] }}>{k.label}</span>
            {k.badge && <HmsBadge tone={k.badge.tone}>{k.badge.text}</HmsBadge>}
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: T['fs-2xl'], fontWeight: 700, color: HMS.text, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
              {k.loading ? <span className="hms-skel" aria-label="Loading" style={{ width: '64px', height: '26px' }} /> : k.value === null || k.value === undefined ? '—' : k.value}
            </span>
            {k.unit && <span style={{ fontSize: '12px', color: T['text-secondary'] }}>{k.unit}</span>}
          </div>
          {k.caption && <div style={{ fontSize: '12px', color: k.captionTone === 'amber' ? T['st-waiting-text'] : T['text-muted'] }}>{k.caption}</div>}
        </div>
      );
    })}
  </div>
);

export const HmsKpiRow: React.FC<{ items: [HmsKpi, HmsKpi, HmsKpi, HmsKpi] }> = (props) =>
  useUiPrefs().theme === 'v2' ? <KpiRowV2 {...props} /> : <KpiRowV1 {...props} />;

/* ------------------------------------------------------------------ */
/* Completion bar — hidden once complete (19.6)                        */
/* ------------------------------------------------------------------ */

export const HmsProgress: React.FC<{ pct: number; doneLabel: string; label?: string; height?: number; tone?: 'blue' | 'amber' | 'red'; showLabel?: boolean }> = ({
  pct,
  doneLabel,
  label,
  height = 6,
  tone = 'blue',
  showLabel,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  if (clamped >= 100) {
    return (
      <span className="hms-fade-in" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', fontWeight: 600, color: T['st-done-text'] }}>
        <CheckCircle2 size={14} /> {showLabel && label ? `${label} · ${doneLabel}` : doneLabel}
      </span>
    );
  }
  const fill = tone === 'red' ? T['st-danger-solid'] : tone === 'amber' ? T['st-waiting-fill'] : HMS.primary;
  const bar = (
    <span
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label || `${clamped}% complete`}
      style={{ display: 'block', height: `${height}px`, borderRadius: `${height / 2}px`, background: HMS.divider, overflow: 'hidden' }}
    >
      <span className="hms-bar" style={{ display: 'block', height: `${height}px`, width: `${clamped}%`, borderRadius: `${height / 2}px`, background: fill }} />
    </span>
  );
  if (!showLabel || !label) return bar;
  // Visible caption: what the bar measures on the left, the value on the right
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <span style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '13px', color: HMS.textSecondary }}>
        <span>{label}</span>
        <span style={{ fontWeight: 600, color: HMS.text }}>{clamped}%</span>
      </span>
      {bar}
    </span>
  );
};

/* ------------------------------------------------------------------ */
/* Detail panel parts (19.6 right box)                                 */
/* ------------------------------------------------------------------ */

export const HmsDetailHeader: React.FC<{
  avatar?: string;
  icon?: LucideIcon;
  title: string;
  badge?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ avatar, icon: Icon, title, badge, subtitle, actions }) => {
  const v2 = useUiPrefs().theme === 'v2';
  return (
  <div data-look={v2 ? 'v2' : undefined} style={{ padding: v2 ? '18px 24px' : '16px 24px', borderBottom: `1px solid ${v2 ? T.divider : HMS.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexShrink: 0, flexWrap: 'wrap' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
      <span
        style={{
          width: v2 ? '44px' : '40px',
          height: v2 ? '44px' : '40px',
          borderRadius: Icon && !v2 ? T['r-md'] : '50%',
          background: HMS.primaryTint,
          color: HMS.primaryStrong,
          border: v2 ? 'none' : `1.5px solid ${HMS.primaryBorder}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '13px',
          fontWeight: 700,
          flexShrink: 0,
        }}
      >
        {Icon ? <Icon size={20} /> : avatar}
      </span>
      <div style={{ minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <h3 aria-live="polite" style={{ fontSize: v2 ? T['fs-xl'] : '18px', fontWeight: 700, color: HMS.text, margin: 0, letterSpacing: v2 ? '-0.01em' : undefined }}>{title}</h3>
          {badge}
        </div>
        {subtitle && <div style={{ fontSize: v2 ? T['fs-sm'] : '12px', color: v2 ? T['text-secondary'] : T['text-muted'], marginTop: '2px' }}>{subtitle}</div>}
      </div>
    </div>
    {actions && <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>{actions}</div>}
  </div>
  );
};

export interface HmsStat {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  tone?: 'default' | 'green' | 'amber' | 'red';
}

const StatStripV1: React.FC<{ items: HmsStat[] }> = ({ items }) => (
  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, items.length)}, minmax(0, 1fr))`, gap: '12px', padding: '16px 24px', background: HMS.subtle, borderBottom: `1px solid ${HMS.border}`, flexShrink: 0 }}>
    {items.map((b) => (
      <div key={b.label} style={{ minWidth: 0 }}>
        <div style={SECTION_LABEL}>{b.label}</div>
        <div
          style={{
            fontSize: '18px',
            fontWeight: 700,
            marginTop: '2px',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            color: b.tone === 'green' ? T['st-done-text'] : b.tone === 'amber' ? T['st-waiting-text'] : b.tone === 'red' ? T['st-danger-solid'] : HMS.text,
          }}
        >
          {b.value}
        </div>
        {b.note && <div style={{ fontSize: '12px', color: T['text-muted'], marginTop: '1px' }}>{b.note}</div>}
      </div>
    ))}
  </div>
);

const statColor = (b: HmsStat) => (b.tone === 'green' ? T['st-done-text'] : b.tone === 'amber' ? T['st-waiting-text'] : b.tone === 'red' ? T['st-danger-text'] : HMS.text);

/** v2: the numbers as small tiles with sentence-case labels, on the panel's own background. */
const StatStripV2: React.FC<{ items: HmsStat[] }> = ({ items }) => (
  <div data-look="v2" style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(130px, 1fr))`, gap: '10px', padding: '14px 24px', borderBottom: `1px solid ${T.divider}`, flexShrink: 0 }}>
    {items.map((b) => (
      <div key={b.label} style={{ minWidth: 0, padding: '10px 12px', border: `1px solid ${T['border-card']}`, borderRadius: T['r-md'], background: T.surface }}>
        <div style={{ fontSize: T['fs-xs'], fontWeight: 600, color: T['text-secondary'] }}>{b.label}</div>
        <div style={{ fontSize: T['fs-lg'], fontWeight: 700, marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontVariantNumeric: 'tabular-nums', color: statColor(b) }}>{b.value}</div>
        {b.note && <div style={{ fontSize: T['fs-xs'], color: T['text-muted'], marginTop: '1px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.note}</div>}
      </div>
    ))}
  </div>
);

export const HmsStatStrip: React.FC<{ items: HmsStat[] }> = (props) => (useUiPrefs().theme === 'v2' ? <StatStripV2 {...props} /> : <StatStripV1 {...props} />);

export const HmsDetailBody: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '18px' }}>{children}</div>
);

export const HmsDetailFooter: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const v2 = useUiPrefs().theme === 'v2';
  return <div style={{ padding: v2 ? '14px 24px' : '16px 20px', borderTop: `1px solid ${v2 ? T.divider : HMS.border}`, background: v2 ? T['surface-subtle'] : undefined, display: 'flex', gap: '10px', flexWrap: 'wrap', flexShrink: 0 }}>{children}</div>;
};

/** Inner section card with a var(--surface-subtle) header strip. Click the header to collapse / expand (animated). */
export const HmsSection: React.FC<{ title: string; right?: React.ReactNode; children: React.ReactNode; padded?: boolean; defaultOpen?: boolean; lazy?: boolean }> = ({
  title,
  right,
  children,
  padded,
  defaultOpen = true,
  lazy,
}) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [open, setOpen] = useState(defaultOpen);
  // lazy: the body is only mounted once the section has been opened (it may load data)
  const [mounted, setMounted] = useState(defaultOpen);
  useEffect(() => { if (open) setMounted(true); }, [open]);
  const ref = useRef<HTMLElement>(null);
  const toggle = () => {
    const opening = !open;
    setOpen(opening);
    // Once it has expanded, scroll just enough to bring the whole section into view (top first if it is taller)
    if (opening) {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      window.setTimeout(() => ref.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' }), reduce ? 0 : 220);
    }
  };
  return (
    <section ref={ref} data-look={v2 ? 'v2' : undefined} style={{ border: `1px solid ${HMS.border}`, borderRadius: T['r-md'], overflow: 'hidden', flexShrink: 0, scrollMarginTop: '12px', scrollMarginBottom: '12px' }}>
      <div style={{ background: v2 ? T.surface : HMS.subtle, borderBottom: open ? `1px solid ${v2 ? T.divider : HMS.border}` : '1px solid transparent', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', paddingRight: right ? '10px' : 0, transition: 'border-color 200ms ease-out' }}>
        <button
          type="button"
          className="hms-group-header"
          onClick={toggle}
          aria-expanded={open}
          title={open ? `Collapse ${title.toLowerCase()}` : `Expand ${title.toLowerCase()}`}
          style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 14px', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left' }}
        >
          <ChevronDown size={16} color={HMS.textSecondary} className="hms-chev" style={{ transform: open ? 'none' : 'rotate(-90deg)', flexShrink: 0 }} />
          <span style={v2 ? { fontSize: T['fs-sm'], fontWeight: 700, color: T.text } : SECTION_LABEL}>{title}</span>
        </button>
        {right}
      </div>
      <div className="hms-collapse" data-open={open ? 'true' : 'false'}>
        <div style={{ minHeight: 0, overflow: 'hidden' }} inert={!open}>
          <div style={padded ? { padding: '14px' } : undefined}>{lazy && !mounted ? null : children}</div>
        </div>
      </div>
    </section>
  );
};

/** One label / value line inside an HmsSection. */
export const HmsRow: React.FC<{ label: React.ReactNode; hint?: React.ReactNode; value?: React.ReactNode; last?: boolean }> = ({
  label,
  hint,
  value,
  last,
}) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: 'var(--row-pad-y) var(--cell-pad-x)', borderBottom: last ? 'none' : `1px solid ${HMS.divider}` }}>
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: '14px', fontWeight: 500, color: HMS.text }}>{label}</div>
      {hint && <div style={{ fontSize: '12px', color: HMS.textSecondary, marginTop: '1px' }}>{hint}</div>}
    </div>
    {value !== undefined && <div style={{ flexShrink: 0, fontSize: '14px', color: HMS.text, textAlign: 'right' }}>{value}</div>}
  </div>
);

export const HmsEmpty: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ padding: '48px 24px', textAlign: 'center', color: HMS.textSecondary, fontSize: '14px' }}>{children}</div>
);

/** Inline notice used inside detail panels (amber or red tint). */
export const HmsNotice: React.FC<{ tone?: 'amber' | 'red' | 'blue' | 'green'; children: React.ReactNode; action?: React.ReactNode }> = ({
  tone = 'amber',
  children,
  action,
}) => {
  const c = TONES[tone];
  return (
    <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px 14px', borderRadius: T['r-md'], background: c.bg, border: `1px solid ${c.bd}`, color: c.fg, fontSize: '13px', fontWeight: 500 }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
        {tone !== 'green' && tone !== 'blue' && <AlertTriangle size={16} style={{ flexShrink: 0 }} />}
        <span>{children}</span>
      </span>
      {action}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Form controls                                                       */
/* ------------------------------------------------------------------ */

export const HmsField: React.FC<{ label: string; hint?: string; required?: boolean; children: React.ReactNode; htmlFor?: string }> = ({
  label,
  hint,
  required,
  children,
  htmlFor,
}) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
    <label htmlFor={htmlFor} style={{ fontSize: '13px', fontWeight: 600, color: T['text-strong'] }}>
      {label}
      {required && <span style={{ color: T['st-danger-text'] }}> *</span>}
    </label>
    {children}
    {hint && <span style={{ fontSize: '12px', color: HMS.textSecondary }}>{hint}</span>}
  </div>
);

export const HmsToggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; showLabel?: boolean }> = ({
  checked,
  onChange,
  label,
  disabled,
  showLabel,
}) => {
  const control = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="hms-switch"
      style={{
        position: 'relative',
        width: '40px',
        height: '24px',
        borderRadius: T['r-full'],
        border: 'none',
        padding: 0,
        background: checked ? HMS.primary : T['switch-off'],
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.6 : 1,
        flexShrink: 0,
      }}
    >
      {/* Knob slides with transform (19.10: 150ms ease-out, opacity/transform only) */}
      <span className="hms-switch-knob" style={{ transform: checked ? 'translateX(16px)' : 'translateX(0)' }} />
    </button>
  );
  if (!showLabel) return control;
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '14px', color: HMS.text, cursor: disabled ? 'not-allowed' : 'pointer' }}>
      {control}
      <span>{label}</span>
    </label>
  );
};

/* ------------------------------------------------------------------ */
/* Dialog (19.8 — role, focus, Esc)                                    */
/* ------------------------------------------------------------------ */

export const HmsModal: React.FC<{
  title: string;
  description?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
  busy?: boolean;
}> = ({ title, description, onClose, children, footer, width = 560, busy }) => {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const first = panelRef.current?.querySelector<HTMLElement>('input, select, textarea, button[data-autofocus]');
    (first || panelRef.current)?.focus();
  }, []);
  return (
    <div
      className="hms-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !busy) {
          e.stopPropagation();
          onClose();
        }
      }}
      style={{ position: 'fixed', inset: 0, background: T.overlay, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px' }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        style={{ background: T.surface, borderRadius: T['r-xl'], width: `${width}px`, maxWidth: '100%', maxHeight: '90vh', display: 'flex', flexDirection: 'column', boxShadow: T['sh-3'], outline: 'none' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', padding: '20px 24px 0' }}>
          <div>
            <h3 style={{ fontSize: '20px', fontWeight: 600, color: HMS.text, margin: 0 }}>{title}</h3>
            {description && <p style={{ fontSize: '13px', color: HMS.textSecondary, margin: '4px 0 0' }}>{description}</p>}
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close (Esc)" title="Close (Esc)" style={{ background: 'none', border: 'none', cursor: 'pointer', color: HMS.textSecondary, padding: '4px', borderRadius: T['r-sm'], display: 'flex' }}>
            <X size={20} />
          </button>
        </div>
        <div style={{ padding: '16px 24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>{children}</div>
        {footer && <div style={{ padding: '16px 24px', borderTop: `1px solid ${HMS.border}`, display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>{footer}</div>}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Toast                                                               */
/* ------------------------------------------------------------------ */

export interface HmsToastState {
  id: number;
  message: string;
  tone: 'success' | 'error';
  /** the key result of the action, shown as a badge (e.g. "Token #07") */
  badge?: string;
}

export const useHmsToast = () => {
  const [toast, setToast] = useState<HmsToastState | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = useCallback((message: string, tone: 'success' | 'error' = 'success', badge?: string) => {
    window.clearTimeout(timer.current);
    setToast({ id: Date.now(), message, tone, badge });
    // Errors stay until closed (spec 5.6); confirmations clear themselves
    if (tone === 'success') timer.current = window.setTimeout(() => setToast(null), 3500);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { toast, show, clear: () => setToast(null) };
};

export const HmsToast: React.FC<{ toast: HmsToastState | null; onClose: () => void }> = ({ toast, onClose }) => {
  if (!toast) return null;
  const error = toast.tone === 'error';
  return (
    <div
      key={toast.id}
      role={error ? 'alert' : 'status'}
      aria-live={error ? 'assertive' : 'polite'}
      className={`hms-toast${error ? ' hms-shake' : ''}`}
      style={{ position: 'fixed', top: '64px', right: '24px', zIndex: 1100, display: 'flex', alignItems: 'center', gap: '10px', maxWidth: '420px', padding: '12px 14px 12px 16px', borderRadius: T['r-md'], background: error ? T['toast-error-bg'] : T['toast-bg'], color: T['on-primary'], fontSize: '14px', fontWeight: 500, boxShadow: T['sh-toast'] }}
    >
      {error ? <AlertTriangle size={18} color={T['toast-icon-error']} /> : <CheckCircle2 size={18} color={T['toast-icon-ok']} />}
      <span style={{ flex: 1 }}>{toast.message}</span>
      {toast.badge && <span style={{ background: T.surface, color: T.text, borderRadius: T['r-sm'], padding: '2px 8px', fontWeight: 700, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{toast.badge}</span>}
      <button type="button" onClick={onClose} aria-label="Dismiss" style={{ background: 'none', border: 'none', color: T['toast-close'], cursor: 'pointer', padding: '2px', display: 'flex' }}>
        <X size={16} />
      </button>
    </div>
  );
};
