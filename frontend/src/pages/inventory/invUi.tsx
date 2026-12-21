// Shared bits for the Inventory workspace views. Declared before use (HMS bible 19.9).
import React, { useState } from 'react';
import { HmsBadge, HmsButton, HmsField, HmsModal, HmsStatusPill, INPUT, TEXTAREA } from '../../components/hms';
import type { HmsTone } from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { pretty, statusTone } from './invFormat';
import { statusPill, tagPill } from './invRules';

export const StatusBadge: React.FC<{ status: string; label?: string }> = ({ status, label }) => (
  <HmsBadge tone={statusTone(status)}>{label || pretty(status)}</HmsBadge>
);

/** Manager pages (section 22, I3): the old badge in the old look, a sentence-case pill in the new look. */
export const InvStatus: React.FC<{ status: string; label?: string }> = ({ status, label }) => {
  const v2 = useUiPrefs().theme === 'v2';
  if (!v2) return <StatusBadge status={status} label={label} />;
  const p = statusPill(status, label);
  return <HmsStatusPill state={p.state} label={p.label} />;
};
/** A word badge (OVERDUE, MERGED …): unchanged in the old look, a sentence-case pill in the new look. */
export const InvTag: React.FC<{ tone: HmsTone; children: string }> = ({ tone, children }) => {
  const v2 = useUiPrefs().theme === 'v2';
  if (!v2) return <HmsBadge tone={tone}>{children}</HmsBadge>;
  const p = tagPill(tone, children);
  return <HmsStatusPill state={p.state} label={p.label} />;
};

/** One reason / note dialog for every decide-with-a-reason action. The server decides; its message is shown. */
export const ReasonDialog: React.FC<{
  title: string;
  description: string;
  label?: string;
  required?: boolean;
  confirm: string;
  danger?: boolean;
  onClose: () => void;
  onSubmit: (text: string) => Promise<void>;
  children?: React.ReactNode;
}> = ({ title, description, label = 'Reason', required = true, confirm, danger, onClose, onSubmit, children }) => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    if (required && text.trim().length < 5) {
      setError('Give the reason (at least 5 characters).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit(text.trim());
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The server refused this action.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal
      title={title}
      description={description}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
          <HmsButton variant={danger ? 'danger' : 'primary'} onClick={() => void go()} disabled={busy}>
            {busy ? 'Saving…' : confirm}
          </HmsButton>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {children}
        <HmsField label={label} required={required} htmlFor="inv-reason">
          <textarea id="inv-reason" style={TEXTAREA} value={text} onChange={(e) => setText(e.target.value)} />
        </HmsField>
        {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>{error}</div>}
      </div>
    </HmsModal>
  );
};

export const NumberInput: React.FC<{ id: string; value: string; onChange: (v: string) => void; min?: number }> = ({ id, value, onChange, min = 0 }) => (
  <input id={id} type="number" min={min} style={INPUT} value={value} onChange={(e) => onChange(e.target.value)} />
);
