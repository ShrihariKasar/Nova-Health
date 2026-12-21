// Emergency phase 8: mass-casualty mode (emergency plan rule E1 at scale). The in-charge starts the incident; the desk
// registers casualties in bulk (each an unknown patient with a tag number); triage is one tap per casualty, no vitals.
// Untriaged casualties are listed first. The server enforces who may do what; this only follows it.
import React, { useCallback, useEffect, useState } from 'react';
import { Siren, UserPlus } from 'lucide-react';
import { HMS, INPUT, HmsBadge, HmsButton, HmsEmpty, HmsField, HmsModal, HmsNotice } from '../../components/hms';
import { RoleType } from '../../types';
import { edError, emergencyService } from '../../services/emergencyService';
import type { EdMci, EdVisit, TriageCategory } from '../../services/emergencyService';
import { TRIAGE, TRIAGE_ORDER } from './edTriage';

const ADMINS = [RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN];
const inCharge = (r: RoleType) => [RoleType.DEPARTMENT_ADMIN, ...ADMINS].includes(r);
const registers = (r: RoleType) => [RoleType.RECEPTIONIST, RoleType.NURSE, RoleType.DOCTOR, RoleType.DEPARTMENT_ADMIN, ...ADMINS].includes(r);
const triages = (r: RoleType) => [RoleType.NURSE, RoleType.DOCTOR, RoleType.DEPARTMENT_ADMIN, ...ADMINS].includes(r);

export const MciDialog: React.FC<{ role: RoleType; onClose: () => void; onOpen: (visitId: string) => void; onChanged: (msg: string) => void }> = ({ role, onClose, onOpen, onChanged }) => {
  const [data, setData] = useState<{ event: EdMci | null; casualties: EdVisit[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ title: '', expected: '' });
  const [count, setCount] = useState('10');

  const load = useCallback(() => { emergencyService.mci().then(setData).catch((e) => setError(edError(e, 'Could not load the incident.'))); }, []);
  useEffect(() => { load(); }, [load]);
  const run = (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true); setError('');
    return fn().then(() => { onChanged(msg); load(); }).catch((e) => setError(edError(e))).finally(() => setBusy(false));
  };
  const e = data?.event;

  return (
    <HmsModal title={e ? `Mass casualty · ${e.code}` : 'Mass-casualty incident'} description={e ? e.title : 'Bulk registration with tag numbers and one-tap triage'}
      onClose={onClose} width={860} busy={busy}
      footer={<>{e && inCharge(role) && <HmsButton variant="danger" disabled={busy} onClick={() => { if (window.confirm(`End ${e.code}? Casualties stay on the board.`)) void run(() => emergencyService.endMci(), 'Incident ended'); }}>End incident</HmsButton>}<HmsButton variant="secondary" onClick={onClose}>Close</HmsButton></>}>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      {!data ? <HmsEmpty>Loading…</HmsEmpty> : !e ? (
        inCharge(role) ? (
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr auto', gap: '10px', alignItems: 'end' }}>
            <HmsField label="What and where" required>
              <input aria-label="Incident" placeholder="Bus overturned, NH-48" style={INPUT} value={form.title} onChange={(x) => setForm((f) => ({ ...f, title: x.target.value }))} />
            </HmsField>
            <HmsField label="Expected casualties">
              <input aria-label="Expected casualties" inputMode="numeric" style={INPUT} value={form.expected} onChange={(x) => setForm((f) => ({ ...f, expected: x.target.value }))} />
            </HmsField>
            <HmsButton variant="danger" icon={Siren} disabled={busy || form.title.trim().length < 3} onClick={() => void run(() => emergencyService.startMci(form.title, form.expected), 'Mass-casualty incident started')}>Start incident</HmsButton>
          </div>
        ) : <HmsEmpty>No mass-casualty incident is active. The ED in-charge starts one.</HmsEmpty>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <HmsBadge tone="red" dot>ACTIVE since {new Date(e.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</HmsBadge>
            <HmsBadge tone="blue">{e.registered}{e.expected ? ` / ${e.expected}` : ''} REGISTERED</HmsBadge>
            {e.untriaged > 0 && <HmsBadge tone="amber">{e.untriaged} NOT TRIAGED</HmsBadge>}
            {TRIAGE_ORDER.filter((c) => e.byTriage[c]).map((c) => <HmsBadge key={c} tone="gray">{TRIAGE[c].short} {e.byTriage[c]}</HmsBadge>)}
          </div>
          {registers(role) && (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <input aria-label="How many casualties" inputMode="numeric" style={{ ...INPUT, width: '90px', height: '36px' }} value={count} onChange={(x) => setCount(x.target.value)} />
              <HmsButton icon={UserPlus} disabled={busy || !(Number(count) > 0)} onClick={() => void run(() => emergencyService.mciRegister(Number(count)), `${count} casualties registered`)}>
                Register casualties
              </HmsButton>
              <span style={{ fontSize: '13px', color: HMS.textSecondary }}>Each gets a tag number and a temporary record; identify them later from the visit.</span>
            </div>
          )}
          {data.casualties.length === 0 ? <HmsEmpty>No casualties registered yet.</HmsEmpty> : data.casualties.map((v) => (
            <div key={v.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '8px 10px', border: `1px solid ${HMS.border}`, borderRadius: '8px', flexWrap: 'wrap' }}>
              <button type="button" onClick={() => onOpen(v.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontSize: '14px', padding: 0 }}>
                <b>{v.mciTag}</b> · {v.patient.name}{v.bed ? ` · bed ${v.bed.code}` : ''}{v.state === 'CLOSED' ? ' · left ED' : ''}
              </button>
              {triages(role) && v.state !== 'CLOSED' ? (
                <div style={{ display: 'flex', gap: '4px' }}>
                  {TRIAGE_ORDER.map((c: TriageCategory) => (
                    <button key={c} type="button" disabled={busy} aria-label={`${v.mciTag} ${TRIAGE[c].short}`}
                      onClick={() => void run(() => emergencyService.triage(v.id, { category: c }), `${v.mciTag}: ${TRIAGE[c].short}`)}
                      style={{ minWidth: '64px', height: '36px', borderRadius: '8px', border: `2px solid ${TRIAGE[c].color}`, background: v.triageCategory === c ? TRIAGE[c].color : TRIAGE[c].bg, color: v.triageCategory === c ? '#fff' : TRIAGE[c].color, fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}>
                      {TRIAGE[c].short}
                    </button>
                  ))}
                </div>
              ) : v.triageCategory ? <HmsBadge tone="gray">{TRIAGE[v.triageCategory].short}</HmsBadge> : <HmsBadge tone="amber">NOT TRIAGED</HmsBadge>}
            </div>
          ))}
        </div>
      )}
    </HmsModal>
  );
};
