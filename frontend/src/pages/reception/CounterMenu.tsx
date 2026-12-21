// Reception redesign (new look): the counter's own things — shift & cash, lobby TV, refresh — in one menu
// instead of a row of chips across the top (docs/HEALTHRAY_GAP.md, rule 10).
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Store } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { T } from '../../styles/tokens';

export interface CounterMenuItem {
  label: string;
  hint?: string;
  icon: LucideIcon;
  onClick: () => void;
  shortcut?: string;
}

/** icon, title and menuLabel default to the reception counter; other desks pass their own (nurse: the shift). */
export const CounterMenu: React.FC<{ label: string; warn?: boolean; items: CounterMenuItem[]; icon?: LucideIcon; title?: string; menuLabel?: string }> = ({ label, warn, items, icon: Icon = Store, title = 'Counter: shift & cash, lobby TV, refresh', menuLabel = 'Counter' }) => {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus());
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={box} style={{ position: 'relative' }}>
      <button
        ref={btn}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title={title}
        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: T['control-h'], padding: '0 12px', borderRadius: T['r-control'], fontSize: T['fs-sm'], fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
          background: warn ? T['st-waiting-bg'] : T.surface, color: warn ? T['st-waiting-text'] : T['text-strong'], border: `1px solid ${warn ? T['st-waiting-border'] : T['border-field']}` }}
      >
        <Icon size={16} />
        {label}
        <ChevronDown size={14} className="hms-chev" style={{ transform: open ? 'rotate(180deg)' : 'none' }} />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={menuLabel}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            e.preventDefault();
            const all = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
            const i = all.indexOf(document.activeElement as HTMLElement);
            all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
          }}
          style={{ position: 'absolute', top: 'calc(100% + 6px)', right: 0, minWidth: '240px', background: T.surface, border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], boxShadow: T['sh-menu'], zIndex: 100, padding: '6px' }}
        >
          {items.map((it) => {
            const ItemIcon = it.icon;
            return (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                className="hms-menu-item"
                aria-keyshortcuts={it.shortcut}
                onClick={() => { setOpen(false); it.onClick(); }}
                style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%', padding: '8px 10px', border: 'none', background: 'transparent', borderRadius: T['r-sm'], cursor: 'pointer', textAlign: 'left', fontSize: T['fs-md'], color: T['text-strong'] }}
              >
                <ItemIcon size={16} style={{ color: T['text-muted'], flexShrink: 0 }} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  {it.label}
                  {it.hint && <span style={{ display: 'block', fontSize: T['fs-xs'], color: T['text-muted'] }}>{it.hint}</span>}
                </span>
                {it.shortcut && <span className="hms-kbd">{it.shortcut}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
