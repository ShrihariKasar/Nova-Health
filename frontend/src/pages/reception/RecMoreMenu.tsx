// "More ▾" in the Reception patient panel's action bar (new look, 18 Dec 2026): the actions that do not fit the one
// row. A menu button: opens upwards (the bar sits at the bottom of the panel), closes on Escape, a click outside or a
// choice, and works from the keyboard (arrow keys move, Enter chooses). Red items are the risky ones (no-show, cancel).
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { HmsButton } from '../../components/hms';
import { T } from '../../styles/tokens';
import type { PanelAction, PanelActionKey } from './recPanelActions';

export const RecMoreMenu: React.FC<{ items: PanelAction[]; onPick: (key: PanelActionKey) => void; block?: boolean }> = ({ items, onPick, block }) => {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    list.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
    const away = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  if (!items.length) return null;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { setOpen(false); e.stopPropagation(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const buttons = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') || []);
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? (at + 1) % buttons.length : (at - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  return (
    <div ref={wrap} style={{ position: 'relative', flexShrink: 0, width: block ? '100%' : undefined }} onKeyDown={onKey}>
      <HmsButton icon={ChevronDown} block={block} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>More</HmsButton>
      {open && (
        <div ref={list} role="menu" aria-label="More actions"
          style={{ position: 'absolute', bottom: '100%', right: 0, marginBottom: '6px', minWidth: '200px', zIndex: 20, display: 'flex', flexDirection: 'column',
            padding: '4px', background: T.surface, border: `1px solid ${T['border-card']}`, borderRadius: T['r-md'], boxShadow: T['sh-menu'] }}>
          {items.map((a) => (
            <button key={a.key} type="button" role="menuitem" disabled={a.disabled} title={a.title}
              onClick={() => { setOpen(false); onPick(a.key); }}
              style={{ all: 'unset', boxSizing: 'border-box', width: '100%', padding: '8px 12px', borderRadius: T['r-control'], fontSize: T['fs-sm'],
                cursor: a.disabled ? 'not-allowed' : 'pointer', opacity: a.disabled ? 0.5 : 1,
                color: a.danger ? T['st-danger-text'] : T.text, outline: 'revert' }}>
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
