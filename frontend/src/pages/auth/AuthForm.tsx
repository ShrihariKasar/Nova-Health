// Parts shared by the request pages before sign-in (docs/HEALTHRAY_GAP.md section 27, plan Task 3): "Register your
// hospital" and "Request access". A field with its label, hint and its own error under it (linked with
// aria-describedby), the hidden trap field, the "Back to sign in" link, the "Request received" panel, and moving focus to
// the first wrong field after Send (focusFirstError, in ./authRules.ts). Design tokens only.
import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { INPUT } from '../../components/hms';
import { T } from '../../styles/tokens';

type FieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: string;
  required?: boolean;
  type?: string;
  autoComplete?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  maxLength?: number;
  multiline?: boolean;
  options?: { key: string; label: string }[];
  autoCapitalize?: string;
};

export const AuthField: React.FC<FieldProps> = ({ id, label, value, onChange, error, hint, required, type = 'text', autoComplete, inputMode, maxLength, multiline, options, autoCapitalize }) => {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const common = {
    id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy, 'aria-required': required || undefined,
    style: { ...INPUT, ...(error ? { borderColor: T['border-invalid'] } : {}), ...(multiline ? { minHeight: '88px', padding: '10px 12px', resize: 'vertical' as const } : {}) },
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
      <label htmlFor={id} style={{ fontSize: '13px', fontWeight: 600, color: T['text-strong'] }}>
        {label}{required ? <span aria-hidden="true" style={{ color: T['st-danger-text'] }}> *</span> : <span style={{ fontWeight: 400, color: T['text-muted'] }}> (optional)</span>}
      </label>
      {options ? (
        <select {...common} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose…</option>
          {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      ) : multiline ? (
        <textarea {...common} value={value} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input {...common} type={type} value={value} autoComplete={autoComplete} inputMode={inputMode} maxLength={maxLength} autoCapitalize={autoCapitalize}
          spellCheck={type === 'email' || autoCapitalize === 'characters' ? false : undefined} onChange={(e) => onChange(e.target.value)} />
      )}
      {error
        ? <span id={`${id}-error`} role="alert" style={{ fontSize: '12px', color: T['st-danger-text'] }}>{error}</span>
        : hint && <span id={`${id}-hint`} style={{ fontSize: '12px', color: T['text-secondary'] }}>{hint}</span>}
    </div>
  );
};

/** Two fields side by side on wide cards, one under the other on narrow ones (auth.css). */
export const AuthRow: React.FC<{ children: React.ReactNode }> = ({ children }) => <div className="hms-auth-row">{children}</div>;

/** The trap field: off screen and out of the tab order, so people never fill it; the server drops a request that has it. */
export const TrapField: React.FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => (
  <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: '1px', height: '1px', overflow: 'hidden' }}>
    <label>Website<input name="website" type="text" tabIndex={-1} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} /></label>
  </div>
);

export const BackToSignIn: React.FC = () => (
  <Link className="hms-auth-link" to="/login" style={{ alignSelf: 'flex-start', gap: '6px', marginLeft: '-4px' }}>
    <ArrowLeft size={16} aria-hidden="true" />Back to sign in
  </Link>
);

/** After Send: the same panel whatever the server found (it never says whether the email already has a login). */
export const RequestSent: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div role="status" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
    <span style={{ width: '44px', height: '44px', borderRadius: 'var(--r-full)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: T['st-done-bg'], color: T['st-done-text'] }}>
      <CheckCircle2 size={24} aria-hidden="true" />
    </span>
    <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>Request received</h1>
    <div style={{ fontSize: '14px', lineHeight: 1.6, color: T['text-secondary'] }}>{children}</div>
    <Link className="hms-auth-link" to="/login" style={{ alignSelf: 'flex-start', marginLeft: '-4px' }}>Back to sign in</Link>
  </div>
);
