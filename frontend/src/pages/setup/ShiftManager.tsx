// The hospital's shifts (decision 17 Nov 2026), one list for attendance and the duty roster (server: onboarding/shifts.py,
// HR's shift table). Shown in Hospital profile › Shifts and hours (Hospital Admin) and in HR › Attendance › Shifts (HR).
// Hospital Admin changes anything at once and approves HR's requests; HR Admin adds department shifts at once, and its
// hospital-wide changes wait for the Hospital Admin.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, Moon, Pencil, Plus, Trash2, X } from 'lucide-react';
import { HMS, HmsBadge, HmsButton, HmsField, HmsModal, HmsNotice, INPUT, PANEL, SECTION_LABEL } from '../../components/hms';
import api from '../../services/api';

interface Dept { code: string; name: string }
interface Shift { code: string; name: string; start: string; end: string; grace: number; halfDay: number; fullDay: number; builtIn: boolean; crossesMidnight: boolean; departments: Dept[]; hospitalWide: boolean }
interface Pending { id: string; action: string; code: string; data: Partial<Draft>; reason: string; requestedBy: string; at: string }
interface Listing { shifts: Shift[]; pending: Pending[]; departments: Dept[]; canEdit: boolean; canApprove: boolean }
interface Draft { name: string; start: string; end: string; grace: string; halfDay: string; fullDay: string; departments: string[] }
type Errors = Record<string, string>;

const EMPTY: Draft = { name: '', start: '08:00', end: '20:00', grace: '15', halfDay: '4', fullDay: '7.5', departments: [] };
const hm = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const hours = (a: string, b: string) => {
  const [ah, am] = a.split(':').map(Number);
  const [bh, bm] = b.split(':').map(Number);
  let m = bh * 60 + bm - (ah * 60 + am);
  if (m <= 0) m += 24 * 60;
  return Math.round((m / 60) * 10) / 10;
};
const errorsOf = (e: unknown): Errors => (e as { response?: { data?: { errors?: Errors } } })?.response?.data?.errors || { '': 'Could not save. Check your connection and try again.' };

export const ShiftManager: React.FC<{ notify?: (m: string, t?: 'success' | 'error') => void }> = ({ notify }) => {
  const [d, setD] = useState<Listing | null>(null);
  const [loadError, setLoadError] = useState('');
  const [editing, setEditing] = useState<{ code?: string; draft: Draft; wide: boolean } | null>(null);
  const [removing, setRemoving] = useState<Shift | null>(null);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try { setD((await api.get('/onboarding/shifts/')).data); } catch { setLoadError('The shifts could not be loaded.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (loadError) return <HmsNotice tone="red">{loadError}</HmsNotice>;
  if (!d) return null;

  const tell = (m: string) => { setMessage(m); notify?.(m); };
  const send = async (body: Record<string, unknown>, path = '/onboarding/shifts/') => {
    setBusy(true);
    setErrors({});
    try {
      const r = (await api.post(path, body)).data;
      setD(r);
      return r as { done?: string; requested?: string; status?: string };
    } catch (e) {
      setErrors(errorsOf(e));
      return null;
    } finally {
      setBusy(false);
    }
  };
  const open = (s?: Shift) => {
    setErrors({});
    setReason('');
    setEditing(s
      ? { code: s.code, wide: s.hospitalWide, draft: { name: s.name, start: s.start, end: s.end, grace: String(s.grace), halfDay: String(s.halfDay), fullDay: String(s.fullDay), departments: s.departments.map((x) => x.code) } }
      : { wide: false, draft: { ...EMPTY } });
  };
  const saveShift = async () => {
    if (!editing) return;
    const dr = editing.draft;
    const r = await send({ action: editing.code ? 'EDIT' : 'ADD', code: editing.code, reason,
      data: { ...dr, grace: Number(dr.grace), halfDay: Number(dr.halfDay), fullDay: Number(dr.fullDay), departments: editing.wide ? [] : dr.departments } });
    if (!r) return;
    setEditing(null);
    tell(r.requested ? 'Sent to the Hospital Admin for approval: it changes every department.' : `${dr.name} saved.`);
  };
  const removeShift = async () => {
    if (!removing) return;
    const r = await send({ action: 'REMOVE', code: removing.code, reason });
    if (!r) return;
    tell(r.requested ? 'Removal sent to the Hospital Admin for approval.' : `${removing.name} removed.`);
    setRemoving(null);
  };
  const decide = async (p: Pending, approve: boolean) => {
    const r = await send({ id: p.id, approve }, '/onboarding/shifts/decide/');
    if (r) tell(approve ? 'Change approved and applied.' : 'Change rejected.');
  };

  const deptName = (c: string) => d.departments.find((x) => x.code === c)?.name || c;
  const describe = (p: Pending) => {
    const s = d.shifts.find((x) => x.code === p.code);
    const what = p.action === 'ADD' ? `Add "${p.data.name}"` : p.action === 'REMOVE' ? `Remove "${s?.name || p.code}"` : `Change "${s?.name || p.code}"`;
    const times = p.action !== 'REMOVE' && p.data.start ? ` · ${hm(String(p.data.start))} to ${hm(String(p.data.end))}` : '';
    return `${what}${times}`;
  };
  const isHr = d.canEdit && !d.canApprove;
  const field = (k: keyof Draft, label: string, type = 'text', hint?: string) => editing && (
    <HmsField label={label} required htmlFor={`sh-${k}`} hint={errors[k] ? undefined : hint}>
      <input id={`sh-${k}`} type={type} step={type === 'number' ? '0.5' : undefined} style={{ ...INPUT, ...(errors[k] ? { borderColor: '#dc2626' } : {}) }}
        value={String(editing.draft[k])} onChange={(e) => setEditing({ ...editing, draft: { ...editing.draft, [k]: e.target.value } })} />
      {errors[k] && <span role="alert" style={{ fontSize: '12px', color: '#dc2626' }}>{errors[k]}</span>}
    </HmsField>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {message && <div role="status"><HmsNotice tone="green">{message}</HmsNotice></div>}
      {errors[''] && !editing && !removing && <div role="alert"><HmsNotice tone="red">{errors['']}</HmsNotice></div>}

      {d.pending.length > 0 && (
        <section style={{ ...PANEL, overflow: 'hidden', borderColor: '#fde68a' }}>
          <div style={{ ...SECTION_LABEL, padding: '12px 16px', background: '#fffbeb', borderBottom: '1px solid #fde68a' }}>
            {d.canApprove ? 'Waiting for your approval' : 'Waiting for the Hospital Admin'} · {d.pending.length}
          </div>
          {d.pending.map((p) => (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 16px', borderTop: `1px solid ${HMS.divider}` }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: '14px' }}>{describe(p)}</div>
                <div style={{ fontSize: '12px', color: HMS.textSecondary }}>Asked by {p.requestedBy}{p.reason ? ` · "${p.reason}"` : ''} · applies to every department</div>
              </div>
              {d.canApprove ? (
                <>
                  <HmsButton size="sm" icon={X} disabled={busy} onClick={() => void decide(p, false)}>Reject</HmsButton>
                  <HmsButton size="sm" variant="primary" icon={Check} disabled={busy} onClick={() => void decide(p, true)}>Approve</HmsButton>
                </>
              ) : <HmsBadge tone="amber">WAITING</HmsBadge>}
            </div>
          ))}
        </section>
      )}

      <section style={{ ...PANEL, overflow: 'hidden' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '12px 16px', background: HMS.subtle, borderBottom: `1px solid ${HMS.border}` }}>
          <div>
            <div style={{ fontSize: '14px', fontWeight: 700 }}>Shifts</div>
            <div style={{ fontSize: '12px', color: HMS.textSecondary }}>Used by attendance (late marks, half and full day) and the duty roster. Shifts may overlap for handover.</div>
          </div>
          {d.canEdit && <HmsButton size="sm" icon={Plus} onClick={() => open()}>Add shift</HmsButton>}
        </div>
        {d.shifts.map((s) => (
          <div key={s.code} style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 1.4fr) minmax(170px, 1fr) minmax(150px, 1fr) minmax(160px, 1.2fr) auto', gap: '12px', alignItems: 'center', padding: '12px 16px', borderTop: `1px solid ${HMS.divider}` }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: '14px' }}>{s.name}</div>
              <div style={{ fontSize: '12px', color: HMS.textMuted }}>Code {s.code}{s.builtIn ? ' · built in' : ''}</div>
            </div>
            <div style={{ fontSize: '13px' }}>
              {hm(s.start)} to {hm(s.end)} {s.crossesMidnight && <Moon size={12} style={{ verticalAlign: '-1px' }} aria-label="ends next day" />}
              <div style={{ fontSize: '12px', color: HMS.textSecondary }}>{hours(s.start, s.end)} hours{s.crossesMidnight ? ' · ends next day' : ''}</div>
            </div>
            <div style={{ fontSize: '12px', color: HMS.textSecondary }}>Late after {s.grace} min<br />Half day {s.halfDay} h · full day {s.fullDay} h</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
              {s.hospitalWide ? <HmsBadge tone="blue">ALL DEPARTMENTS</HmsBadge> : s.departments.map((x) => <HmsBadge key={x.code} tone="gray">{x.name}</HmsBadge>)}
            </div>
            <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
              {d.canEdit && <HmsButton size="sm" icon={Pencil} onClick={() => open(s)}>Edit</HmsButton>}
              {d.canEdit && !s.builtIn && <HmsButton size="sm" icon={Trash2} onClick={() => { setErrors({}); setReason(''); setRemoving(s); }}>Remove</HmsButton>}
            </div>
          </div>
        ))}
      </section>

      {editing && (
        <HmsModal title={editing.code ? `Edit ${editing.draft.name || 'shift'}` : 'Add a shift'} onClose={() => setEditing(null)} busy={busy} width={620}
          footer={<><HmsButton onClick={() => setEditing(null)} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" onClick={() => void saveShift()} disabled={busy}>{busy ? 'Saving…' : isHr && editing.wide ? 'Send for approval' : 'Save shift'}</HmsButton></>}>
          {errors[''] && <div role="alert"><HmsNotice tone="red">{errors['']}</HmsNotice></div>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '14px' }}>
            {field('name', 'Name', 'text')}
            {field('start', 'Starts', 'time')}
            {field('end', 'Ends', 'time', editing.draft.end <= editing.draft.start ? 'Ends the next day' : undefined)}
            {field('grace', 'Late after (minutes)', 'number')}
            {field('halfDay', 'Half day (hours)', 'number')}
            {field('fullDay', 'Full day (hours)', 'number')}
          </div>
          <div style={{ fontSize: '12px', color: HMS.textSecondary }}>{editing.draft.start && editing.draft.end ? `${hours(editing.draft.start, editing.draft.end)} hours long.` : ''}</div>
          <HmsField label="Used by" required>
            {editing.code && d.shifts.find((x) => x.code === editing.code)?.builtIn ? (
              <div style={{ fontSize: '13px', color: HMS.textSecondary }}>All departments (built-in shifts are hospital-wide).</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {[['dept', 'Some departments'], ['wide', 'All departments']].map(([k, l]) => {
                    const on = (k === 'wide') === editing.wide;
                    return <button key={k} type="button" onClick={() => setEditing({ ...editing, wide: k === 'wide' })} aria-pressed={on}
                      style={{ height: '32px', padding: '0 14px', borderRadius: '9999px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', border: `1px solid ${on ? HMS.primary : HMS.border}`, background: on ? HMS.primaryTint : '#fff', color: on ? HMS.primaryStrong : HMS.textSecondary }}>{l}</button>;
                  })}
                </div>
                {!editing.wide && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {d.departments.map((x) => {
                      const on = editing.draft.departments.includes(x.code);
                      return <button key={x.code} type="button" aria-pressed={on}
                        onClick={() => setEditing({ ...editing, draft: { ...editing.draft, departments: on ? editing.draft.departments.filter((c) => c !== x.code) : [...editing.draft.departments, x.code] } })}
                        style={{ height: '30px', padding: '0 12px', borderRadius: '9999px', fontSize: '12px', fontWeight: 600, cursor: 'pointer', border: `1px solid ${on ? HMS.primary : HMS.border}`, background: on ? HMS.primary : '#fff', color: on ? '#fff' : HMS.textSecondary }}>{x.name}</button>;
                    })}
                  </div>
                )}
                {errors.departments && <span role="alert" style={{ fontSize: '12px', color: '#dc2626' }}>{errors.departments}</span>}
                {!editing.wide && editing.draft.departments.length === 0 && <span style={{ fontSize: '12px', color: '#b45309' }}>Pick at least one department, or choose All departments.</span>}
              </div>
            )}
          </HmsField>
          {isHr && (editing.wide || d.shifts.find((x) => x.code === editing.code)?.hospitalWide) && (
            <>
              <HmsNotice tone="amber">This shift is for every department, so the Hospital Admin approves it before it applies.</HmsNotice>
              <HmsField label="Reason for the Hospital Admin"><input style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. night staff asked for an earlier handover" /></HmsField>
            </>
          )}
          {!editing.wide && editing.draft.departments.length > 0 && <div style={{ fontSize: '12px', color: HMS.textSecondary }}>Used by: {editing.draft.departments.map(deptName).join(', ')}.</div>}
        </HmsModal>
      )}

      {removing && (
        <HmsModal title={`Remove ${removing.name}`} onClose={() => setRemoving(null)} busy={busy} width={480}
          footer={<><HmsButton onClick={() => setRemoving(null)} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={Trash2} onClick={() => void removeShift()} disabled={busy}>{busy ? 'Removing…' : isHr && removing.hospitalWide ? 'Send for approval' : 'Remove'}</HmsButton></>}>
          <div style={{ fontSize: '14px', lineHeight: 1.6 }}>Staff can no longer be put on this shift. Past attendance and rosters keep it.</div>
          {isHr && removing.hospitalWide && <HmsField label="Reason for the Hospital Admin"><input style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} /></HmsField>}
          {errors[''] && <div role="alert"><HmsNotice tone="red">{errors['']}</HmsNotice></div>}
        </HmsModal>
      )}
    </div>
  );
};

export default ShiftManager;
