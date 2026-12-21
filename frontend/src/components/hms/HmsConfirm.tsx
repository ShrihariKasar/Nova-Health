// Confirm pop-up (UI redesign Phase 2c): replaces window.confirm / window.alert.
// Always says what will happen and names both choices; the safe choice gets focus first.
import React, { useCallback, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { T } from '../../styles/tokens';
import { HmsButton } from './HmsPrimitives';

export interface HmsConfirmProps {
  title: string;
  /** what happens if they confirm */
  body?: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const HmsConfirm: React.FC<HmsConfirmProps> = ({ title, body, confirmLabel, cancelLabel = 'Keep it', danger, busy, onConfirm, onCancel }) => {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = 'hms-confirm-title';
  const bodyId = 'hms-confirm-body';
  return (
    <div
      className="hms-backdrop"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel(); }}
      onKeyDown={(e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onCancel(); } }}
      style={{ position: 'fixed', inset: 0, background: T.overlay, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200, padding: T['sp-4'] }}
    >
      <div
        ref={(el) => { ref.current = el; el?.querySelector<HTMLElement>('[data-autofocus]')?.focus(); }}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={body ? bodyId : undefined}
        style={{ background: T.surface, borderRadius: T['r-xl'], width: '440px', maxWidth: '100%', boxShadow: T['sh-3'], padding: T['sp-6'], display: 'flex', flexDirection: 'column', gap: T['sp-4'] }}
      >
        <div style={{ display: 'flex', gap: T['sp-3'], alignItems: 'flex-start' }}>
          {danger && (
            <span aria-hidden="true" style={{ width: '36px', height: '36px', borderRadius: T['r-full'], background: T['st-danger-bg'], color: T['st-danger-text'], display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <AlertTriangle size={18} />
            </span>
          )}
          <div style={{ minWidth: 0 }}>
            <h3 id={titleId} style={{ margin: 0, fontSize: T['fs-lg'], fontWeight: 700, color: T.text }}>{title}</h3>
            {body && <div id={bodyId} style={{ marginTop: T['sp-1'], fontSize: T['fs-md'], color: T['text-secondary'] }}>{body}</div>}
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: T['sp-2'], flexWrap: 'wrap' }}>
          <HmsButton onClick={onCancel} disabled={busy} data-autofocus>{cancelLabel}</HmsButton>
          <HmsButton
            variant={danger ? 'danger' : 'primary'}
            onClick={onConfirm}
            disabled={busy}
            style={danger ? { background: T['st-danger-text'], color: T['on-primary'], borderColor: T['st-danger-text'] } : undefined}
          >
            {busy ? 'Working…' : confirmLabel}
          </HmsButton>
        </div>
      </div>
    </div>
  );
};

type Ask = Omit<HmsConfirmProps, 'onConfirm' | 'onCancel' | 'busy'>;

/** `const { confirm, dialog } = useConfirm()` → `if (await confirm({...})) …` and render `{dialog}` once. */
export const useConfirm = () => {
  const [ask, setAsk] = useState<(Ask & { resolve: (ok: boolean) => void }) | null>(null);
  const confirm = useCallback((a: Ask) => new Promise<boolean>((resolve) => setAsk({ ...a, resolve })), []);
  const close = (ok: boolean) => {
    ask?.resolve(ok);
    setAsk(null);
  };
  const dialog = ask ? <HmsConfirm {...ask} onConfirm={() => close(true)} onCancel={() => close(false)} /> : null;
  return { confirm, dialog };
};
