// Pharmacy · OPD counter · shared helpers (split from OPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Search, Coins } from 'lucide-react';
import { DRAWER_DENOMINATIONS, DenominationInput, denominationTotal } from '../../../billing/executive/cashierMath';
// 18 Nov 2026: the pharmacy drawer is opened and closed by counting notes, the same way as the main billing counter
export const NoteCount: React.FC<{ value: DenominationInput; onChange: (v: DenominationInput) => void; fmt: (n: number) => string }> = ({ value, onChange, fmt }) => {
  const set = (k: keyof DenominationInput, v: string) => onChange({ ...value, [k]: v });
  const row: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 80px 84px', gap: '8px', alignItems: 'center', padding: '5px 0', borderBottom: '1px solid #f1f5f9', fontSize: '13px' };
  const box: React.CSSProperties = { height: '40px', padding: '0 10px', border: '1px solid #d1d5db', borderRadius: '10px', fontSize: '14px', fontWeight: 600, textAlign: 'right' };
  return (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', padding: '6px 14px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', columnGap: '24px' }}>
      {DRAWER_DENOMINATIONS.map((d) => (
        <div key={d} style={row}>
          <span style={{ color: '#374151' }}>₹{d} notes</span>
          <input aria-label={`₹${d} notes`} inputMode="numeric" placeholder="0" style={box} value={value[d] ?? ''} onChange={(e) => set(d, e.target.value.replace(/\D/g, ''))} />
          <span style={{ textAlign: 'right', color: '#64748b' }}>{fmt(d * (parseInt(value[d] || '0') || 0))}</span>
        </div>
      ))}
      <div style={row}>
        <span style={{ color: '#374151' }}>Coins (amount)</span>
        <input aria-label="Coins amount" inputMode="decimal" placeholder="0" style={box} value={value.coins ?? ''} onChange={(e) => set('coins', e.target.value.replace(/[^\d.]/g, ''))} />
        <span style={{ textAlign: 'right', color: '#64748b' }}>{fmt(parseFloat(value.coins || '0') || 0)}</span>
      </div>
      <div style={{ ...row, borderBottom: 'none', fontWeight: 700, color: '#0f172a', fontSize: '14px', gridColumn: '1 / -1', gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
        <span>Total counted</span><span style={{ textAlign: 'right' }}>{fmt(denominationTotal(value))}</span>
      </div>
    </div>
  );
};

// ==========================================
// BADGE STYLES (HMS DESIGN BIBLE)
// ==========================================
export const B = {
  gray: { bg: '#f9fafb', fg: '#374151', bd: '#e5e7eb' },
  blue: { bg: '#eff6ff', fg: '#1d4ed8', bd: '#bfdbfe' },
  amber: { bg: '#fffbeb', fg: '#b45309', bd: '#fde68a' },
  red: { bg: '#fef2f2', fg: '#dc2626', bd: '#fecaca' },
  green: { bg: '#f0fdf4', fg: '#15803d', bd: '#bbf7d0' },
  sky: { bg: '#f0f9ff', fg: '#0369a1', bd: '#bae6fd' },
  dark: { bg: '#111827', fg: '#ffffff', bd: '#111827' },
};

export const formatINR = (n: number) =>
  '₹' + (Math.round(n * 100) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

// Schedule badge helper
export const getScheduleBadge = (sched: string, isCd: boolean) => {
  if (isCd) return { text: `CD · ${sched}`, bg: '#111827', fg: '#ffffff', bd: '#111827' };
  if (sched === 'OTC') return { text: 'OTC', bg: '#f0fdf4', fg: '#15803d', bd: '#bbf7d0' };
  return { text: `Sch. ${sched}`, bg: '#eff6ff', fg: '#1d4ed8', bd: '#bfdbfe' };
};

// Filter pill styling helper matching the HMS Design Bible
export const getPillStyle = (isActive: boolean, customColor?: 'red' | 'dark' | 'amber') => {
  const base = {
    height: '32px',
    padding: '0 12px',
    borderRadius: '9999px',
    fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    fontSize: '13px',
    fontWeight: 600,
    letterSpacing: '-0.01em',
    cursor: 'pointer',
    whiteSpace: 'nowrap' as const,
    outline: 'none',
    transition: 'all 0.15s ease',
  };

  if (customColor === 'red') {
    return {
      ...base,
      background: isActive ? '#dc2626' : '#fef2f2',
      color: isActive ? '#ffffff' : '#dc2626',
      border: `1px solid ${isActive ? '#dc2626' : '#fecaca'}`,
    };
  }
  if (customColor === 'dark') {
    return {
      ...base,
      background: isActive ? '#111827' : '#f3f4f6',
      color: isActive ? '#ffffff' : '#111827',
      border: `1px solid ${isActive ? '#111827' : '#d1d5db'}`,
    };
  }
  if (customColor === 'amber') {
    return {
      ...base,
      background: isActive ? '#d97706' : '#fffbeb',
      color: isActive ? '#ffffff' : '#b45309',
      border: `1px solid ${isActive ? '#d97706' : '#fde68a'}`,
    };
  }
  return {
    ...base,
    background: isActive ? '#2563eb' : '#ffffff',
    color: isActive ? '#ffffff' : '#374151',
    border: `1px solid ${isActive ? '#2563eb' : '#e5e7eb'}`,
  };
};

// Search match highlighter (HMS Design Bible aligned)
export const highlightMatch = (text: string, query: string) => {
  if (!query || !query.trim() || !text) return text;
  const q = query.trim();
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  if (parts.length === 1) return text;
  return (
    <>
      {parts.map((part, i) =>
        regex.test(part) ? (
          <mark
            key={i}
            style={{
              background: '#fef08a',
              color: '#854d0e',
              padding: '0 2px',
              borderRadius: '3px',
              fontWeight: 700,
            }}
          >
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </>
  );
};

export interface OPDPharmacistWorkspaceProps {
  isEmbedded?: boolean;
  activeSubTab?: 'queue' | 'otc' | 'done' | 'returns' | 'stock';
  onSubTabChange?: (tab: string) => void;
  hideSidebar?: boolean;
  hideHeader?: boolean;
  initialQueuePill?: string;
  triggerCallNext?: number;
  openDrawerSignal?: number;
  initialStockSearch?: string;
  initialCreateOtc?: boolean | number;
}
