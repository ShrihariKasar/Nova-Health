// The pre-op checklist of one surgery (ot-plan.md Phase 3; spec §6.1). Shared by the OT case panel and the ward's
// "Request surgery" dialog: each row shows the current entry (who, when, how it was verified) and, for the role that
// records it, a one-line form. Entries are never overwritten: recording again adds a correction.
// D4 consent: patient / representative / emergency exception (emergency cases only, second clinician, reviewed).
// D6: blood and lab/imaging are checked against the IPD records; manual entry only for an emergency, with a reason.
import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Circle, PenLine, XCircle } from 'lucide-react';
import { HMS, INPUT, HmsBadge, HmsButton, HmsField, HmsNotice } from '../../components/hms';
import { useAuth } from '../../context/AuthContext';
import { otError, otService } from '../../services/otService';
import type { OtStaff, PreOpChecklist as Checklist, PreOpItem, PreOpRecord } from '../../services/otService';

const pad = (n: number) => String(n).padStart(2, '0');
const nowLocal = (minusHours = 0) => {
  const d = new Date(Date.now() - minusHours * 3600000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
const hoursSince = (iso: string) => Math.floor((Date.now() - +new Date(iso)) / 3600000);

/** One line saying what was recorded. */
const summary = (item: PreOpItem, r: PreOpRecord): string => {
  const raw = r.value;
  const v = Object.fromEntries(Object.entries(raw).map(([k, x]) => [k, typeof x === 'string' || typeof x === 'number' ? String(x) : x ? 'yes' : ''])) as Record<string, string>;
  const units = (Array.isArray(raw.units) ? raw.units : []) as { units: number; reference: string }[];
  switch (item) {
    case 'SURGICAL_CONSENT':
    case 'ANAESTHESIA_CONSENT':
      if (v.basis === 'PATIENT') return `Signed by the patient (${v.signedBy})`;
      if (v.basis === 'REPRESENTATIVE') return `Signed by ${v.signedBy} (${v.relationship}) — ${v.whyNotPatient}`;
      return `Emergency exception: ${v.policy}. Confirmed by ${v.secondClinician}. ${v.justification}`;
    case 'NIL_BY_MOUTH': return `Since ${when(v.since)} (${hoursSince(v.since)} h)`;
    case 'SITE_MARKED': return `${v.site} · ${String(v.side).replace('_', ' ').toLowerCase()}`;
    case 'FITNESS': return `${String(v.fitness).replace(/_/g, ' ').toLowerCase()} · ASA ${v.asa}${v.emergencyModifier ? 'E' : ''}${v.risks ? ` · ${v.risks}` : ''}`;
    case 'BLOOD':
      if (v.state === 'NOT_REQUIRED') return 'Not required for this surgery';
      if (v.state === 'CROSS_MATCHED') return `Cross-matched: ${units.map((u) => `${u.units} unit(s) ${u.reference}`).join(', ')}`;
      return `Manual: ${v.manualReason}`;
    case 'INVESTIGATIONS': return v.manualReason ? `Manual: ${v.manualReason}` : `${v.completed || 0} report(s) complete${v.notes ? ` · ${v.notes}` : ''}`;
    default: return '';
  }
};

// ---------------------------------------------------------------- the per-item forms

const ItemForm: React.FC<{ item: PreOpItem; c: Checklist; staff: OtStaff | null; userId: string; onSave: (body: Record<string, unknown>) => Promise<void>; onCancel: () => void }> = ({ item, c, staff, userId, onSave, onCancel }) => {
  const emergency = c.urgency === 'EMERGENCY';
  const [f, setF] = useState<Record<string, unknown>>(item === 'NIL_BY_MOUTH' ? { since: nowLocal(6) } : item.endsWith('CONSENT') ? { basis: 'PATIENT' } : item === 'FITNESS' ? { fitness: 'FIT', asa: '2' } : item === 'SITE_MARKED' ? { side: 'RIGHT' } : {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const str = (k: string) => String(f[k] ?? '');
  const save = async () => {
    setBusy(true); setError('');
    const body = { ...f };
    if (item === 'NIL_BY_MOUTH') body.since = new Date(str('since')).toISOString();
    try { await onSave(body); } catch (e) { setError(otError(e)); setBusy(false); }
  };
  const text = (k: string, label: string, ph = '') => (
    <HmsField label={label}><input style={INPUT} value={str(k)} onChange={(e) => set(k, e.target.value)} placeholder={ph} /></HmsField>
  );
  const clinicians = [...(staff?.surgeons || []).map((s) => ({ id: s.userId, name: s.name })), ...(staff?.anaesthetists || [])].filter((x) => x.id && x.id !== userId);

  let body: React.ReactNode = null;
  if (item === 'SURGICAL_CONSENT' || item === 'ANAESTHESIA_CONSENT') {
    const basis = str('basis');
    body = (
      <>
        <div role="group" aria-label="Consent given by" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {[['PATIENT', 'Patient'], ['REPRESENTATIVE', 'Representative'], ...(emergency ? [['EMERGENCY_EXCEPTION', 'Emergency exception']] : [])].map(([k, l]) => (
            <HmsButton key={k} size="sm" variant={basis === k ? 'primary' : 'secondary'} onClick={() => set('basis', k)}>{l}</HmsButton>
          ))}
        </div>
        {basis !== 'EMERGENCY_EXCEPTION' && text('signedBy', basis === 'PATIENT' ? 'Signed by (patient)' : "Representative's name")}
        {basis === 'REPRESENTATIVE' && <>{text('relationship', 'Relationship', 'e.g. wife, son')}{text('whyNotPatient', 'Why the patient could not consent')}</>}
        {basis === 'EMERGENCY_EXCEPTION' && (
          <>
            <HmsNotice tone="amber">Only when surgery cannot wait for the patient or a representative, under hospital policy. It is flagged for the OT in-charge to review (D4).</HmsNotice>
            <HmsField label="Policy reason">
              <select style={INPUT} value={str('policyCode')} onChange={(e) => set('policyCode', e.target.value)}>
                <option value="">Choose</option>
                {Object.entries(c.exceptionPolicies).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </HmsField>
            <HmsField label="Justification" hint="At least 20 characters: why surgery cannot wait">
              <textarea style={{ ...INPUT, height: '64px', paddingTop: '8px' }} value={str('justification')} onChange={(e) => set('justification', e.target.value)} />
            </HmsField>
            {text('representativeAttempt', 'Attempts to reach a representative', 'e.g. 3 calls to the number on the ID')}
            <HmsField label="Second clinician confirming">
              <select style={INPUT} value={str('secondClinicianId')} onChange={(e) => set('secondClinicianId', e.target.value)}>
                <option value="">Choose</option>
                {clinicians.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </HmsField>
          </>
        )}
      </>
    );
  } else if (item === 'NIL_BY_MOUTH') {
    body = <HmsField label="Nil by mouth since"><input type="datetime-local" style={INPUT} value={str('since')} onChange={(e) => set('since', e.target.value)} /></HmsField>;
  } else if (item === 'SITE_MARKED') {
    body = (
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 160px', gap: '8px' }}>
        {text('site', 'Site', 'e.g. right inguinal region')}
        <HmsField label="Side">
          <select style={INPUT} value={str('side')} onChange={(e) => set('side', e.target.value)}>
            {['LEFT', 'RIGHT', 'BILATERAL', 'MIDLINE', 'NOT_APPLICABLE'].map((s) => <option key={s} value={s}>{s.replace('_', ' ').toLowerCase()}</option>)}
          </select>
        </HmsField>
      </div>
    );
  } else if (item === 'FITNESS') {
    body = (
      <>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {[['FIT', 'Fit'], ['FIT_WITH_RISK', 'Fit with risk'], ['UNFIT', 'Unfit']].map(([k, l]) => (
            <HmsButton key={k} size="sm" variant={str('fitness') === k ? (k === 'UNFIT' ? 'danger' : 'primary') : 'secondary'} onClick={() => set('fitness', k)}>{l}</HmsButton>
          ))}
          <span style={{ width: '12px' }} />
          {[1, 2, 3, 4, 5, 6].map((n) => <HmsButton key={n} size="sm" variant={str('asa') === String(n) ? 'primary' : 'secondary'} onClick={() => set('asa', String(n))}>ASA {n}</HmsButton>)}
        </div>
        {emergency && <label style={{ fontSize: '13px', display: 'flex', gap: '6px', alignItems: 'center' }}><input type="checkbox" checked={!!f.emergencyModifier} onChange={(e) => set('emergencyModifier', e.target.checked)} /> Emergency (E)</label>}
        {str('fitness') === 'FIT_WITH_RISK' && text('risks', 'Risks', 'e.g. difficult airway, full stomach')}
        {text('notes', 'Notes')}
      </>
    );
  } else if (item === 'BLOOD') {
    const xm = c.blood.crossMatched;
    body = xm.length ? <HmsNotice tone="green">IPD transfusion record: {xm.map((u) => `${u.units} unit(s) ${u.component} · ${u.reference || u.number}`).join(', ')}</HmsNotice>
      : <>
        <HmsNotice tone={emergency ? 'amber' : 'red'}>No cross-matched blood on the IPD transfusion record.{emergency ? ' Emergency: record a manual verification with the reason.' : ' Raise the cross-match from the ward first.'}</HmsNotice>
        {emergency && <>{text('manualReason', 'Reason for manual verification', 'e.g. blood bank confirmed 2 units O-neg by phone')}{text('unitsNote', 'Units / reference')}</>}
      </>;
  } else if (item === 'INVESTIGATIONS') {
    const inv = c.investigations;
    const blocked = inv.pending.length > 0 || inv.unacknowledgedCritical.length > 0;
    body = (
      <>
        {blocked ? (
          <HmsNotice tone={emergency ? 'amber' : 'red'}>
            {inv.pending.length > 0 && `Pending: ${inv.pending.map((o) => `${o.test} (${o.status.replace(/_/g, ' ').toLowerCase()})`).join(', ')}. `}
            {inv.unacknowledgedCritical.length > 0 && `Critical value not acknowledged: ${inv.unacknowledgedCritical.map((o) => o.test).join(', ')}. `}
            {emergency ? 'Emergency: record a manual verification with the reason.' : 'Wait for the reports.'}
          </HmsNotice>
        ) : <HmsNotice tone="green">{inv.completed ?? 0} IPD lab / imaging report(s) complete, nothing pending.</HmsNotice>}
        {blocked && emergency && text('manualReason', 'Reason for manual verification', 'e.g. wet read by radiologist on phone')}
        {text('notes', 'Review notes', 'e.g. Hb 12.8, INR 1.0')}
      </>
    );
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }} style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '10px', background: HMS.subtle, borderRadius: '8px', marginTop: '6px' }}>
      {body}
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
        <HmsButton size="sm" variant="secondary" onClick={onCancel} disabled={busy}>Cancel</HmsButton>
        <HmsButton size="sm" variant="primary" submit disabled={busy}>Save</HmsButton>
      </div>
    </form>
  );
};

// ---------------------------------------------------------------- the checklist

export const PreOpChecklist: React.FC<{ surgeryId: string; onChanged?: (c: Checklist) => void }> = ({ surgeryId, onChanged }) => {
  const { user } = useAuth();
  const role = String(user?.role || '');
  const userId = String(user?.id ?? '');
  const [c, setC] = useState<Checklist | null>(null);
  const [staff, setStaff] = useState<OtStaff | null>(null);
  const [editing, setEditing] = useState<PreOpItem | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => otService.preop(surgeryId).then((x) => { setC(x); onChanged?.(x); }).catch((e) => setError(otError(e))), [surgeryId, onChanged]);
  useEffect(() => { void load(); otService.staff().then(setStaff).catch(() => setStaff(null)); }, [load]);

  if (error) return <HmsNotice tone="red">{error}</HmsNotice>;
  if (!c) return <div style={{ fontSize: '13px', color: HMS.textSecondary }}>Loading the checklist…</div>;
  const required = c.items.filter((i) => i.required);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
        <HmsBadge tone={c.ready ? 'green' : c.unfit ? 'red' : 'amber'} dot>{c.ready ? 'READY FOR OT' : c.unfit ? 'UNFIT' : `${required.filter((i) => i.done).length} OF ${required.length} DONE`}</HmsBadge>
        {!c.open && <span style={{ fontSize: '12px', color: HMS.textSecondary }}>Closed: the patient has reached OT.</span>}
      </div>
      {c.items.filter((i) => i.required || i.current).map((i) => {
        const mine = c.open && i.recordedBy.includes(role);
        return (
          <div key={i.item} style={{ borderTop: `1px solid ${HMS.border}`, padding: '8px 0' }}>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
              {i.done ? <CheckCircle2 size={18} color="#16a34a" /> : i.current ? <XCircle size={18} color="#dc2626" /> : <Circle size={18} color="#9ca3af" />}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '14px', fontWeight: 600, color: HMS.text, display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                  {i.label}
                  {i.current?.verification === 'SYSTEM' && <HmsBadge tone="green">VERIFIED</HmsBadge>}
                  {i.current?.verification === 'MANUAL' && <HmsBadge tone="amber">MANUAL</HmsBadge>}
                  {i.current?.needsReview && <HmsBadge tone="red">REVIEW</HmsBadge>}
                </div>
                <div style={{ fontSize: '13px', color: HMS.textSecondary }}>
                  {i.current ? <>{summary(i.item, i.current)} <span style={{ whiteSpace: 'nowrap' }}>· {i.current.by}, {when(i.current.at)}</span>{i.history.length > 1 ? ` · ${i.history.length - 1} earlier` : ''}</>
                    : `Not recorded · by the ${i.recordedBy.map((r) => r.toLowerCase().replace('_', ' ')).join(' or ')}`}
                </div>
              </div>
              {mine && editing !== i.item && <HmsButton size="sm" variant="secondary" icon={PenLine} onClick={() => setEditing(i.item)}>{i.current ? 'Correct' : 'Record'}</HmsButton>}
            </div>
            {editing === i.item && (
              <ItemForm item={i.item} c={c} staff={staff} userId={userId} onCancel={() => setEditing(null)}
                onSave={async (body) => { const x = await otService.recordPreop(surgeryId, i.item, body); setEditing(null); setC(x); onChanged?.(x); }} />
            )}
          </div>
        );
      })}
    </div>
  );
};
