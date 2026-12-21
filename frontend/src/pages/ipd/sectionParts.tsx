// Small building blocks shared by the IPD patient-panel sections (HMS design).
import React from 'react';
import { HMS, INPUT } from '../../components/hms';

export const NUM: React.CSSProperties = { ...INPUT, textAlign: 'center', fontVariantNumeric: 'tabular-nums' };
export const AREA: React.CSSProperties = { ...INPUT, height: '64px', paddingTop: '8px', resize: 'vertical' };
const CELL: React.CSSProperties = { padding: '8px 10px', borderBottom: `1px solid ${HMS.divider}`, fontSize: '13px', textAlign: 'left', whiteSpace: 'nowrap' };

export const Body: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '14px' }}>{children}</div>
);

export const Muted: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span style={{ fontSize: '13px', color: HMS.textSecondary }}>{children}</span>
);

export const SubHead: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: HMS.textSecondary, marginTop: '4px' }}>{children}</div>
);

export const Grid: React.FC<{ children: React.ReactNode; min?: number; cols?: string }> = ({ children, min = 150, cols }) => (
  // auto-fit: the fields stretch to fill the row (no empty columns); labels line up at the top. `cols` fixes the columns.
  <div style={{ display: 'grid', gridTemplateColumns: cols || `repeat(auto-fit, minmax(${min}px, 1fr))`, gap: '12px', alignItems: 'start' }}>{children}</div>
);

export const Actions: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>{children}</div>
);

/** Plain HMS table; the last column wraps (remarks). */
export const Table: React.FC<{ head: string[]; rows: React.ReactNode[][] }> = ({ head, rows }) => (
  <div style={{ overflowX: 'auto', border: `1px solid ${HMS.border}`, borderRadius: '8px' }}>
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <thead style={{ background: HMS.subtle }}>
        <tr>{head.map((h) => <th key={h} style={{ ...CELL, fontWeight: 600, color: HMS.textSecondary }}>{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>{r.map((c, j) => <td key={j} style={j === r.length - 1 ? { ...CELL, whiteSpace: 'normal', color: HMS.textSecondary } : CELL}>{c}</td>)}</tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** A button placed in a Grid row of labelled fields: an empty label slot keeps it level with the inputs. */
export const GridButton: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
    <span aria-hidden style={{ fontSize: '13px', lineHeight: '19px' }}>&nbsp;</span>
    {children}
  </div>
);

/** A row of choice buttons (selected one is primary). */
export const Choice: React.FC<{ options: [string, string][]; value: string; onChange: (v: string) => void }> = ({ options, value, onChange }) => (
  <div role="group" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
    {options.map(([k, l]) => (
      <button key={k} type="button" onClick={() => onChange(k)} aria-pressed={value === k}
        style={{ minHeight: '40px', padding: '6px 14px', borderRadius: '8px', fontSize: '13px', fontWeight: 500, cursor: 'pointer',
          border: `1px solid ${value === k ? '#2563EB' : HMS.border}`, background: value === k ? '#2563EB' : '#fff', color: value === k ? '#fff' : HMS.text }}>
        {l}
      </button>
    ))}
  </div>
);
