// Billing · "Need attention" tray (new look, docs/HEALTHRAY_GAP.md section 17): one header chip instead of stacked
// warning banners. The chip shows how many things need attention (the full wording is its label) (red when one is urgent) and opens a short list,
// each item with its own button. Nothing to show: no chip.
import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown } from 'lucide-react';
import { HmsButton } from '../../components/hms';
import { T } from '../../styles/tokens';

export interface AttentionItem {
  key: string;
  tone: 'red' | 'amber' | 'blue';
  text: React.ReactNode;
  action?: { label: string; onClick: () => void };
}
const STATE = { red: 'danger', amber: 'waiting', blue: 'new' } as const;

export const BillingAttention: React.FC<{ items: AttentionItem[] }> = ({ items }) => {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); chip.current?.focus(); } };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key); };
  }, [open]);
  if (!items.length) return null;
  const state = STATE[items.some((i) => i.tone === 'red') ? 'red' : items.some((i) => i.tone === 'amber') ? 'amber' : 'blue'];
  const label = `${items.length} need${items.length === 1 ? 's' : ''} attention`;
  return (
    <div ref={box} style={{ position: 'relative' }}>
      <button ref={chip} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)} aria-label={label} title={label}
        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '40px', padding: '0 12px', borderRadius: T['r-control'], cursor: 'pointer', whiteSpace: 'nowrap', fontSize: '13px', fontWeight: 600,
          border: `1px solid var(--st-${state}-border)`, background: `var(--st-${state}-bg)`, color: `var(--st-${state}-text)` }}>
        <AlertTriangle size={16} aria-hidden="true" />
        <span aria-hidden="true">{items.length}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div role="dialog" aria-label={label}
          style={{ position: 'absolute', left: 0, top: 'calc(100% + 8px)', width: '440px', maxWidth: '80vw', zIndex: 50, background: T.surface, border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], boxShadow: T['sh-menu'], overflow: 'hidden' }}>
          <div style={{ padding: '10px 14px', fontSize: T['fs-xs'], fontWeight: 700, color: T.label, textTransform: 'uppercase', letterSpacing: '0.04em', background: T['surface-subtle'], borderBottom: `1px solid ${T['border-card']}` }}>{label}</div>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: '60vh', overflowY: 'auto' }}>
            {items.map((it, i) => (
              <li key={it.key} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 14px', borderTop: i ? `1px solid ${T.divider}` : 'none' }}>
                <span aria-hidden="true" style={{ width: '8px', height: '8px', borderRadius: T['r-full'], flexShrink: 0, background: `var(--st-${STATE[it.tone]}-solid)` }} />
                <span style={{ flex: 1, minWidth: 0, fontSize: '13px', color: T.text }}>{it.text}</span>
                {it.action && <HmsButton size="sm" onClick={() => { setOpen(false); it.action!.onClick(); }}>{it.action.label}</HmsButton>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
