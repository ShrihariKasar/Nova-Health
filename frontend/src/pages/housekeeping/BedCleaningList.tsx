// Housekeeping · Bed cleaning (bed-management plan Phase 5, decisions D3 and D10). The dirty beds in the wards this person
// works: Start, then Finish with the checklist. Finished beds wait for the Ward Manager to check them; a bed sent back
// shows why. Housekeeping never frees a bed: the server checks every step.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, Play, Sparkles } from 'lucide-react';
import { HmsBadge, HmsButton, HmsEmpty, HmsModal, HmsNotice, HmsRow, HmsSection } from '../../components/hms';
import type { HmsTone } from '../../components/hms';
import api from '../../services/api';

export type CleaningTicket = {
  id: string; ticket: string; stage: string; type: string; isolation: boolean; bed: { id: string; number: string; status: string };
  ward: { id: string; code: string; name: string }; since: string; startedAt: string | null; startedBy: string; finishedAt: string | null;
  finishedBy: string; sentBack: { by: string; at: string; reason: string } | null; timesSentBack: number; canClean: boolean; canVerify: boolean;
};
export type CleaningList = { tickets: CleaningTicket[]; alerts: { toClean: number; toVerify: number } };

export const STAGE: Record<string, { label: string; tone: HmsTone }> = {
  DIRTY_CLEANING: { label: 'To clean', tone: 'amber' }, INSPECTION_FAILED: { label: 'To clean again', tone: 'red' },
  IN_PROGRESS: { label: 'Being cleaned', tone: 'blue' }, AWAITING_CHECK: { label: 'Waiting for the Ward Manager', tone: 'green' },
};
const STEPS: [string, string, boolean][] = [
  ['mattressSanitized', 'Mattress sanitised', true], ['linenChanged', 'Linen changed', true], ['disinfected', 'Rails, side table and monitors wiped', true],
  ['bathroomSanitized', 'Bathroom cleaned', false], ['curtainsChanged', 'Curtains changed', false], ['uvCycle', 'UV cycle run', false],
];
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.floor(m / 60)} h ${m % 60} min ago`;
  return `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h ago`;
};
const err = (e: unknown, f: string) => String((e as { response?: { data?: { error?: string } } })?.response?.data?.error || f);

export const BedCleaningList: React.FC<{ notify: (m: string, tone?: 'success' | 'error') => void; onAlerts?: (a: CleaningList['alerts']) => void }> = ({ notify, onAlerts }) => {
  const [data, setData] = useState<CleaningList | null>(null);
  const [failed, setFailed] = useState('');
  const [finishing, setFinishing] = useState<CleaningTicket | null>(null);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const take = useCallback((d: CleaningList) => { setData(d); onAlerts?.(d.alerts); }, [onAlerts]);
  const load = useCallback(() => api.get<CleaningList>('/ipd/cleaning').then((r) => { take(r.data); setFailed(''); })
    .catch((e) => setFailed(err(e, 'The cleaning list could not be loaded.'))), [take]);
  useEffect(() => { void load(); const t = window.setInterval(() => { void load(); }, 60000); return () => window.clearInterval(t); }, [load]);

  const act = async (t: CleaningTicket, body: Record<string, unknown>, done: string) => {
    setBusy(true);
    setError('');
    try {
      take((await api.post<CleaningList>(`/ipd/cleaning/${t.id}`, body)).data);
      notify(done);
      setFinishing(null);
    } catch (e) {
      const m = err(e, 'Not saved.');
      if (finishing) setError(m); else notify(m, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (failed && !data) return <HmsNotice tone="red">{failed}</HmsNotice>;
  if (!data) return <HmsEmpty>Loading…</HmsEmpty>;
  const toDo = data.tickets.filter((t) => t.stage !== 'AWAITING_CHECK');
  const done = data.tickets.filter((t) => t.stage === 'AWAITING_CHECK');
  const required = (t: CleaningTicket) => STEPS.filter(([k, , req]) => req || (k === 'uvCycle' && t.isolation)).map(([k]) => k);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <HmsNotice tone="blue">Start a bed when you begin and finish it with the checklist. The Ward Manager then checks it; only then is it free for the next patient.</HmsNotice>
      <HmsSection title={`To clean (${toDo.length})`}>
        {!toDo.length && <HmsRow label="No dirty beds in your wards" value="—" last />}
        {toDo.map((t, i) => (
          <HmsRow key={t.id} last={i === toDo.length - 1}
            label={<>Bed {t.bed.number} · {t.ward.code} {t.ward.name}{t.isolation && <span style={{ marginLeft: '6px' }}><HmsBadge tone="red">Isolation</HmsBadge></span>}</>}
            hint={[`${t.ticket}`, `vacated ${ago(t.since)}`, t.stage === 'IN_PROGRESS' && t.startedAt ? `started by ${t.startedBy} ${ago(t.startedAt)}` : '',
              t.sentBack ? `sent back: "${t.sentBack.reason}"` : ''].filter(Boolean).join(' · ')}
            value={<span style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <HmsBadge tone={t.sentBack && t.stage === 'DIRTY_CLEANING' ? 'red' : STAGE[t.stage]?.tone || 'gray'}>{t.sentBack && t.stage === 'DIRTY_CLEANING' ? 'Clean again' : STAGE[t.stage]?.label || t.stage}</HmsBadge>
              {t.canClean && t.stage !== 'IN_PROGRESS' && <HmsButton size="sm" icon={Play} disabled={busy} onClick={() => void act(t, { action: 'start' }, `Started bed ${t.bed.number}.`)}>Start</HmsButton>}
              {t.canClean && t.stage === 'IN_PROGRESS' && <HmsButton size="sm" variant="primary" icon={Check} disabled={busy}
                onClick={() => { setFinishing(t); setTicks({}); setError(''); }}>Finish</HmsButton>}
            </span>} />
        ))}
      </HmsSection>
      <HmsSection title={`Finished, waiting for the Ward Manager (${done.length})`}>
        {!done.length && <HmsRow label="Nothing waiting" value="—" last />}
        {done.map((t, i) => (
          <HmsRow key={t.id} last={i === done.length - 1} label={`Bed ${t.bed.number} · ${t.ward.code} ${t.ward.name}`}
            hint={`Finished by ${t.finishedBy || '—'}${t.finishedAt ? ` ${ago(t.finishedAt)}` : ''}`} value={<HmsBadge tone="green">Waiting for check</HmsBadge>} />
        ))}
      </HmsSection>
      {finishing && (
        <HmsModal title={`Finish · bed ${finishing.bed.number}`} description="Tick what was done. The Ward Manager checks the bed next." onClose={() => setFinishing(null)} busy={busy}
          footer={<><HmsButton onClick={() => setFinishing(null)} disabled={busy}>Back</HmsButton>
            <HmsButton variant="primary" icon={Sparkles} disabled={busy || required(finishing).some((k) => !ticks[k])}
              onClick={() => void act(finishing, { action: 'finish', checklist: ticks }, `Bed ${finishing.bed.number} cleaned; the Ward Manager checks it next.`)}>{busy ? 'Saving…' : 'Finished'}</HmsButton></>}>
          <div style={{ display: 'grid', gap: '8px' }}>
            {STEPS.map(([k, label, req]) => {
              const needed = req || (k === 'uvCycle' && finishing.isolation);
              return (
                <label key={k} style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px' }}>
                  <input type="checkbox" checked={!!ticks[k]} onChange={(e) => setTicks({ ...ticks, [k]: e.target.checked })} />
                  {label}{needed ? <span style={{ color: '#dc2626' }}>*</span> : <span style={{ color: '#94a3b8', fontSize: '12px' }}>(if done)</span>}
                </label>
              );
            })}
          </div>
          {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px', marginTop: '10px' }}>{error}</div>}
        </HmsModal>
      )}
    </div>
  );
};

export default BedCleaningList;
