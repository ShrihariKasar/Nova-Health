// The owner page's Requests tab (docs/HEALTHRAY_GAP.md section 27, plan Task 4): hospitals that asked to be set up from
// the sign-in page ("Register your hospital"). The owner opens the list with the owner key, reads a request, and either
// approves it — choosing the plan and any extra modules, which creates the hospital and its Hospital Admin login with a
// one-time password (the same result as the direct form) — or declines it with a reason. Until the server takes
// requests (gap doc section 27.1) opening the list says "This server does not take requests yet."
import React, { useState } from 'react';
import { Check, FolderOpen, RefreshCw, X } from 'lucide-react';
import { HmsBadge, HmsButton, HmsChoiceChips, HmsCountChips, HmsModal, HmsNotice, HmsStatusPill, HmsTable, INPUT, PANEL } from '../../components/hms';
import type { HmsColumn } from '../../components/hms';
import { approveRequest, declineRequest, ownerRequests } from '../../services/accountRequestService';
import type { HospitalRequest } from '../../services/accountRequestService';
import { OnboardingRefused, resolveModules } from '../../services/onboardingService';
import type { FieldErrors, OnboardingOptions, OwnerResult } from '../../services/onboardingService';
import { T } from '../../styles/tokens';
import { requestCounts, requestFilter, requestPill } from '../auth/authRules';
import type { RequestFilter } from '../auth/authRules';
import { OwnerResultCard } from './OwnerResultCard';

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const refusal = (err: unknown): FieldErrors => (err instanceof OnboardingRefused ? err.errors : { '': 'The server could not take the request. Try again.' });
const LABEL: React.CSSProperties = { fontSize: '13px', fontWeight: 600, color: T['text-strong'] };
const MUTED: React.CSSProperties = { fontSize: '12px', color: T['text-secondary'] };
const fieldError = (text?: string) => text && <span role="alert" style={{ fontSize: '12px', color: T['st-danger-text'] }}>{text}</span>;

type Mode = 'view' | 'approve' | 'decline';

export const OwnerRequestsPanel: React.FC<{ options: OnboardingOptions | null }> = ({ options }) => {
  // local testing only: the key can be pre-filled from frontend/.env.development (git-ignored), as on the direct form
  const [key, setKey] = useState<string>(import.meta.env.DEV ? import.meta.env.VITE_OWNER_KEY_PREFILL || '' : '');
  const [rows, setRows] = useState<HospitalRequest[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState('');
  const [filter, setFilter] = useState<RequestFilter>('PENDING');
  const [notice, setNotice] = useState('');

  const [open, setOpen] = useState<HospitalRequest | null>(null);
  const [mode, setMode] = useState<Mode>('view');
  const [plan, setPlan] = useState('');
  const [extras, setExtras] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<OwnerResult | null>(null);

  const load = async () => {
    if (!key.trim()) { setListError('Enter the owner key.'); return; }
    setLoading(true);
    setListError('');
    try {
      setRows(await ownerRequests(key.trim()));
    } catch (err) {
      setRows(null);
      setListError(Object.values(refusal(err)).join(' '));
    } finally {
      setLoading(false);
    }
  };

  const show = (r: HospitalRequest) => {
    setOpen(r); setMode('view'); setPlan(''); setExtras([]); setName(r.hospitalName); setReason(''); setErrors({}); setResult(null);
  };
  const close = () => {
    if (busy) return;
    const changed = Boolean(result);
    setOpen(null);
    if (changed) void load();   // the approved request moves to Approved
  };

  const approve = async () => {
    if (!open || busy) return;
    const found: FieldErrors = {};
    if (name.trim().length < 3) found.hospitalName = 'Enter the hospital name.';
    if (!plan) found.plan = 'Choose a plan.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      setResult(await approveRequest(key.trim(), open.id, { plan, extraModules: extras, hospitalName: name }));
    } catch (err) {
      setErrors(refusal(err));
    } finally {
      setBusy(false);
    }
  };

  const decline = async () => {
    if (!open || busy) return;
    if (!reason.trim()) { setErrors({ reason: 'Enter a reason for declining.' }); return; }
    setBusy(true);
    try {
      await declineRequest(key.trim(), open.id, reason);
      setOpen(null);
      setNotice(`The request from ${open.hospitalName} was declined.`);
      void load();
    } catch (err) {
      setErrors(refusal(err));
    } finally {
      setBusy(false);
    }
  };

  const counts = rows ? requestCounts(rows) : null;
  const shown = rows ? requestFilter(rows, filter) : [];
  const mods = options && plan ? resolveModules(options, plan, extras) : null;
  const moduleName = (k: string) => options?.modules.find((m) => m.key === k)?.name || k;

  const columns: HmsColumn<HospitalRequest>[] = [
    { key: 'hospital', header: 'Hospital', render: (r) => (
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 700 }}>{r.hospitalName}</div>
        <div style={MUTED}>{r.city}</div>
      </div>
    ) },
    { key: 'contact', header: 'Contact', render: (r) => (
      <div style={{ minWidth: 0 }}>
        <div>{r.contactName}</div>
        <div style={MUTED}>{r.email} · {r.phone}</div>
      </div>
    ) },
    { key: 'beds', header: 'Beds', width: '80px', align: 'right', render: (r) => (r.beds ?? '—') },
    { key: 'received', header: 'Received', width: '130px', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{day(r.receivedAt)}</span> },
    { key: 'status', header: 'Status', width: '130px', render: (r) => <HmsStatusPill {...requestPill(r.status)} /> },
  ];

  const detail = (label: string, value: React.ReactNode) => (
    <div style={{ display: 'grid', gridTemplateColumns: '130px minmax(0, 1fr)', gap: '12px', padding: '8px 0', borderBottom: `1px solid ${T.divider}`, fontSize: '14px' }}>
      <span style={{ color: T['text-secondary'] }}>{label}</span>
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{value}</span>
    </div>
  );

  let body: React.ReactNode = null;
  let footer: React.ReactNode = null;
  if (open && result) {
    body = <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}><OwnerResultCard result={result} /></div>;
    footer = <HmsButton onClick={close}>Close</HmsButton>;
  } else if (open && mode === 'approve') {
    body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {errors[''] && <div role="alert"><HmsNotice tone="red">{errors['']}</HmsNotice></div>}
        {open.emailHasLogin && <HmsNotice tone="amber">This email already has a login at a hospital. Contact them before approving.</HmsNotice>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label htmlFor="rq-name" style={LABEL}>Hospital name</label>
          <input id="rq-name" style={{ ...INPUT, ...(errors.hospitalName ? { borderColor: T['border-invalid'] } : {}) }} aria-invalid={errors.hospitalName ? true : undefined}
            value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
          {errors.hospitalName ? fieldError(errors.hospitalName) : <span style={MUTED}>As it should appear in the system. The Hospital Admin can change it later.</span>}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <span style={LABEL}>Plan</span>
          {options
            ? <HmsChoiceChips label="Plan" value={plan} onChange={(k) => { setPlan(k); setExtras((old) => old.filter((m) => !options.plans.find((p) => p.key === k)?.modules.includes(m))); }}
                items={options.plans.map((p) => ({ key: p.key, label: p.name, hint: p.modules.filter((k) => !options.modules.find((m) => m.key === k)?.always).map(moduleName).join(', ') }))} />
            : <HmsNotice tone="amber">The plans could not be loaded from the server.</HmsNotice>}
          {fieldError(errors.plan || errors.extraModules)}
        </div>
        {options && mods && (
          <fieldset style={{ border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], padding: '8px 14px', margin: 0 }}>
            <legend style={{ ...LABEL, padding: '0 4px' }}>Extra modules (optional)</legend>
            {options.modules.filter((m) => !m.always && !mods.inPlan.has(m.key)).map((m) => {
              const need = mods.added.includes(m.key);
              return (
                <label key={m.key} style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '36px', fontSize: '14px' }}>
                  <input type="checkbox" checked={mods.on.includes(m.key)} disabled={need}
                    onChange={(e) => setExtras((old) => (e.target.checked ? [...old, m.key] : old.filter((k) => k !== m.key)))} />
                  <span style={{ flex: 1 }}><strong>{m.name}</strong> <span style={{ color: T['text-secondary'] }}>· {m.about}</span></span>
                  {need && <HmsBadge tone="amber">NEEDED</HmsBadge>}
                </label>
              );
            })}
            {options.modules.every((m) => m.always || mods.inPlan.has(m.key)) && <div style={{ ...MUTED, padding: '6px 0' }}>This plan already has every module.</div>}
          </fieldset>
        )}
        <div style={MUTED}>Approving creates the hospital and a Hospital Admin login for <strong>{open.email}</strong> with a one-time password, shown once.</div>
      </div>
    );
    footer = <>
      <HmsButton onClick={() => { setMode('view'); setErrors({}); }} disabled={busy}>Back</HmsButton>
      <HmsButton variant="primary" icon={Check} onClick={approve} disabled={busy}>{busy ? 'Setting up…' : 'Approve and set up'}</HmsButton>
    </>;
  } else if (open && mode === 'decline') {
    body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {errors[''] && <div role="alert" style={{ marginBottom: '10px' }}><HmsNotice tone="red">{errors['']}</HmsNotice></div>}
        <label htmlFor="rq-reason" style={LABEL}>Reason</label>
        <textarea id="rq-reason" style={{ ...INPUT, minHeight: '96px', padding: '10px 12px', resize: 'vertical', ...(errors.reason ? { borderColor: T['border-invalid'] } : {}) }}
          aria-invalid={errors.reason ? true : undefined} maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
        {errors.reason ? fieldError(errors.reason) : <span style={MUTED}>Kept with the request. Nothing is sent to {open.contactName}.</span>}
      </div>
    );
    footer = <>
      <HmsButton onClick={() => { setMode('view'); setErrors({}); }} disabled={busy}>Back</HmsButton>
      <HmsButton variant="danger" icon={X} onClick={decline} disabled={busy}>{busy ? 'Declining…' : 'Decline request'}</HmsButton>
    </>;
  } else if (open) {
    body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {open.emailHasLogin && <HmsNotice tone="amber">This email already has a login at a hospital. Contact them before approving.</HmsNotice>}
        <div>
          {detail('Status', <HmsStatusPill {...requestPill(open.status)} />)}
          {detail('City', open.city || '—')}
          {detail('Beds', open.beds ?? '—')}
          {detail('Contact', open.contactName)}
          {detail('Email', open.email)}
          {detail('Mobile', open.phone || '—')}
          {detail('Note', open.note || '—')}
          {open.status === 'APPROVED' && detail('Hospital code', <strong>{open.hospitalCode || '—'}</strong>)}
          {open.status !== 'PENDING' && detail('Decided', day(open.decidedAt))}
          {open.status === 'DECLINED' && detail('Reason', open.declineReason || '—')}
        </div>
      </div>
    );
    footer = open.status === 'PENDING'
      ? <>
          <HmsButton onClick={close}>Close</HmsButton>
          <HmsButton variant="danger" icon={X} onClick={() => { setMode('decline'); setErrors({}); }}>Decline…</HmsButton>
          <HmsButton variant="primary" icon={Check} onClick={() => { setMode('approve'); setErrors({}); }}>Approve…</HmsButton>
        </>
      : <HmsButton onClick={close}>Close</HmsButton>;
  }

  return (
    <section aria-label="Hospital requests" style={{ ...PANEL, width: '960px', maxWidth: '100%', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div>
        <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>Hospital requests</h1>
        <p style={{ fontSize: '13px', color: T['text-secondary'], margin: '4px 0 0' }}>
          Hospitals that asked to be set up from the sign-in page. Approving one creates the hospital and its Hospital Admin login.
        </p>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void load(); }} style={{ display: 'flex', alignItems: 'flex-end', gap: '10px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: '1 1 260px', maxWidth: '360px' }}>
          <label htmlFor="rq-key" style={LABEL}>Owner key</label>
          <input id="rq-key" type="password" autoComplete="off" style={INPUT} value={key} onChange={(e) => setKey(e.target.value)} />
        </div>
        <HmsButton variant={rows ? 'secondary' : 'primary'} icon={rows ? RefreshCw : FolderOpen} submit disabled={loading}>
          {loading ? 'Opening…' : rows ? 'Refresh' : 'Open requests'}
        </HmsButton>
      </form>
      {listError && <div role="alert"><HmsNotice tone="red">{listError}</HmsNotice></div>}
      {notice && <div role="status"><HmsNotice tone="green">{notice}</HmsNotice></div>}
      {rows && counts && (
        <>
          <HmsCountChips label="Show requests" value={filter} onChange={(k) => setFilter(k as RequestFilter)}
            items={[
              { key: 'PENDING', label: 'Waiting', count: counts.PENDING, state: 'new' },
              { key: 'APPROVED', label: 'Approved', count: counts.APPROVED, state: 'done' },
              { key: 'DECLINED', label: 'Declined', count: counts.DECLINED },
              { key: 'ALL', label: 'All', count: counts.ALL },
            ]} />
          <HmsTable<HospitalRequest> caption={`Hospital requests (${shown.length})`} columns={columns} rows={shown} rowKey={(r) => r.id}
            empty={filter === 'PENDING' ? 'No hospital is waiting. New requests from the sign-in page appear here.' : 'No requests here.'}
            onRowClick={show} />
        </>
      )}
      {open && (
        <HmsModal title={result ? 'Hospital set up' : open.hospitalName} width={640}
          description={result ? undefined : `Asked on ${day(open.receivedAt)} by ${open.contactName}`}
          onClose={close} busy={busy} footer={footer}>
          {body}
        </HmsModal>
      )}
    </section>
  );
};

export default OwnerRequestsPanel;
