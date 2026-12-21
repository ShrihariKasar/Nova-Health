// Care team section of the IPD patient panel (doctor-access plan, Phase 1; HMS design, no pop-ups).
// Who is responsible for the patient and as what; the primary consultant changes by a handover the incoming consultant
// accepts, or by the IPD Admin. The server decides who may do what (`can`); the buttons only follow it.
import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, Check, UserMinus, UserPlus, X } from 'lucide-react';
import { INPUT, HmsBadge, HmsButton, HmsField, HmsNotice } from '../../components/hms';
import { careTeamError, careTeamService } from '../../services/careTeamService';
import type { CareTeam, CareTeamCandidate, CareTeamJob } from '../../services/careTeamService';
import { Actions, Body, Choice, Grid, Muted, SubHead, Table } from './sectionParts';

const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const JOB_TONE: Record<CareTeamJob, 'blue' | 'green' | 'gray' | 'amber'> = {
  PRIMARY: 'blue', SURGEON: 'green', CONSULTANT: 'gray', RESIDENT: 'gray', NURSE_IN_CHARGE: 'amber',
};
const DOCTOR_JOBS: [CareTeamJob, string][] = [['CONSULTANT', 'Consultant'], ['SURGEON', 'Operating surgeon'], ['RESIDENT', 'Resident doctor']];
const NURSE_JOB: [CareTeamJob, string] = ['NURSE_IN_CHARGE', 'Nurse in charge'];

type Form = { kind: 'add' | 'handover' | 'primary'; job: CareTeamJob; userId: string; reason: string } | null;

export const CareTeamSection: React.FC<{ admissionId: string; onChanged?: () => void }> = ({ admissionId, onChanged }) => {
  const [team, setTeam] = useState<CareTeam | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<Form>(null);
  const [people, setPeople] = useState<CareTeamCandidate[]>([]);
  const [ending, setEnding] = useState<{ id: string; reason: string } | null>(null);
  const [declineNote, setDeclineNote] = useState('');
  const [showHistory, setShowHistory] = useState(false);

  const load = useCallback(() => careTeamService.get(admissionId).then((t) => { setTeam(t); setError(''); }).catch((e) => setError(careTeamError(e))), [admissionId]);
  useEffect(() => { void load(); }, [load]);

  const job = form ? (form.kind === 'add' ? form.job : 'PRIMARY') : null;
  useEffect(() => {
    if (!job) return;
    setPeople([]);
    careTeamService.candidates(admissionId, job).then(setPeople).catch((e) => setError(careTeamError(e)));
  }, [admissionId, job]);

  const run = async (fn: () => Promise<CareTeam>) => {
    setBusy(true);
    try {
      setTeam(await fn());
      setError(''); setForm(null); setEnding(null); setDeclineNote('');
      onChanged?.();
    } catch (e) {
      setError(careTeamError(e));
    } finally {
      setBusy(false);
    }
  };

  if (!team) return <Body>{error ? <HmsNotice tone="red">{error}</HmsNotice> : <Muted>Loading the care team…</Muted>}</Body>;
  const { can } = team;
  const addJobs = [...(can.manage ? DOCTOR_JOBS : []), ...(can.setNurse ? [NURSE_JOB] : [])];
  const p = team.pendingHandover;
  const taken = new Set(team.members.filter((m) => form && m.job === (form.kind === 'add' ? form.job : 'PRIMARY')).map((m) => m.userId));
  const choices = people.filter((c) => !taken.has(c.userId));
  const mayEnd = (j: CareTeamJob) => j !== 'PRIMARY' && (can.manage || (j === 'NURSE_IN_CHARGE' && can.setNurse));

  return (
    <Body>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}

      {p && (
        <HmsNotice tone="amber">
          Handover of primary consultant from {p.from} to <b>{p.to}</b>, waiting for {p.to} to accept · {p.reason} · {when(p.createdAt)}
          {(can.decide || can.cancel) && (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px', alignItems: 'center' }}>
              {can.decide && <>
                <HmsButton size="sm" variant="primary" icon={Check} disabled={busy} onClick={() => run(() => careTeamService.decide(p.id, 'accept'))}>Accept and become primary</HmsButton>
                <input style={{ ...INPUT, width: '240px' }} placeholder="Reason to decline" value={declineNote} onChange={(e) => setDeclineNote(e.target.value)} aria-label="Reason to decline" />
                <HmsButton size="sm" disabled={busy || declineNote.trim().length < 5} onClick={() => run(() => careTeamService.decide(p.id, 'decline', declineNote))}>Decline</HmsButton>
              </>}
              {can.cancel && <HmsButton size="sm" variant="ghost" icon={X} disabled={busy} onClick={() => run(() => careTeamService.decide(p.id, 'cancel'))}>Cancel handover</HmsButton>}
            </div>
          )}
        </HmsNotice>
      )}

      <Table
        head={['Job', 'Name', 'Since', 'Added']}
        rows={team.members.map((m) => [
          <HmsBadge key="j" tone={JOB_TONE[m.job]}>{m.jobLabel}</HmsBadge>,
          <span key="n" style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
            {m.name}
            {mayEnd(m.job) && ending?.id !== m.id && (
              <HmsButton size="sm" variant="ghost" icon={UserMinus} aria-label={`End ${m.name}`} title="End this membership" onClick={() => setEnding({ id: m.id, reason: '' })} />
            )}
          </span>,
          when(m.startedAt),
          `${m.addedBy}${m.reason ? ` · ${m.reason}` : ''}`,
        ])}
      />
      {!team.members.length && <Muted>No one on the care team yet.</Muted>}

      {ending && (
        <Grid cols="1fr auto auto">
          <HmsField label={`Why does ${team.members.find((m) => m.id === ending.id)?.name || 'this person'} leave the team?`} required>
            <input style={INPUT} value={ending.reason} onChange={(e) => setEnding({ ...ending, reason: e.target.value })} placeholder="e.g. Opinion given, no longer involved" />
          </HmsField>
          <div style={{ alignSelf: 'end' }}><HmsButton disabled={busy || ending.reason.trim().length < 5} onClick={() => run(() => careTeamService.end(ending.id, ending.reason))}>End membership</HmsButton></div>
          <div style={{ alignSelf: 'end' }}><HmsButton variant="ghost" onClick={() => setEnding(null)}>Keep</HmsButton></div>
        </Grid>
      )}

      {(addJobs.length > 0 || can.handover || can.changePrimary) && !form && (
        <Actions>
          {addJobs.length > 0 && <HmsButton size="sm" icon={UserPlus} onClick={() => setForm({ kind: 'add', job: addJobs[0][0], userId: '', reason: '' })}>Add to team</HmsButton>}
          {can.handover && <HmsButton size="sm" icon={ArrowRightLeft} onClick={() => setForm({ kind: 'handover', job: 'PRIMARY', userId: '', reason: '' })}>Hand over primary</HmsButton>}
          {can.changePrimary && <HmsButton size="sm" icon={ArrowRightLeft} onClick={() => setForm({ kind: 'primary', job: 'PRIMARY', userId: '', reason: '' })}>Change primary (admin)</HmsButton>}
        </Actions>
      )}

      {form && (
        <>
          <SubHead>{form.kind === 'add' ? 'Add to the care team' : form.kind === 'handover' ? 'Hand over as primary consultant' : 'Change the primary consultant'}</SubHead>
          {form.kind === 'handover' && <Muted>You stay primary until the consultant you choose accepts. You stay on the team as Consultant after that, until your membership is ended.</Muted>}
          {form.kind === 'primary' && <Muted>Takes effect now. The current primary stays on the team as Consultant until their membership is ended.</Muted>}
          {form.kind === 'add' && addJobs.length > 1 && <Choice options={addJobs} value={form.job} onChange={(v) => setForm({ ...form, job: v as CareTeamJob, userId: '' })} />}
          <Grid min={220}>
            <HmsField label={form.kind === 'add' ? 'Person' : 'Consultant'} required>
              <select style={INPUT} value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })}>
                <option value="">{people.length ? 'Choose…' : 'Loading…'}</option>
                {choices.map((c) => <option key={c.userId} value={c.userId}>{c.name}{c.specialty ? ` · ${c.specialty}` : ''}</option>)}
              </select>
            </HmsField>
            <HmsField label="Reason" required>
              <input style={INPUT} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder={form.kind === 'add' ? 'e.g. Cardiology opinion' : 'e.g. Surgery done, medical care now'} />
            </HmsField>
          </Grid>
          <Actions>
            <HmsButton variant="ghost" onClick={() => setForm(null)}>Close</HmsButton>
            <HmsButton variant="primary" disabled={busy || !form.userId || form.reason.trim().length < 5}
              onClick={() => run(() => form.kind === 'add' ? careTeamService.add(admissionId, form.userId, form.job, form.reason)
                : form.kind === 'handover' ? careTeamService.startHandover(admissionId, form.userId, form.reason)
                  : careTeamService.changePrimary(admissionId, form.userId, form.reason))}>
              {form.kind === 'add' ? 'Add' : form.kind === 'handover' ? 'Send handover' : 'Change primary'}
            </HmsButton>
          </Actions>
        </>
      )}

      {(team.past.length > 0 || team.changes.length > 0) && (
        <div>
          <HmsButton size="sm" variant="ghost" onClick={() => setShowHistory(!showHistory)} aria-expanded={showHistory}>
            {showHistory ? 'Hide history' : `History (${team.changes.length} primary change${team.changes.length === 1 ? '' : 's'}, ${team.past.length} past member${team.past.length === 1 ? '' : 's'})`}
          </HmsButton>
          {showHistory && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '8px' }}>
              {team.changes.length > 0 && <>
                <SubHead>Primary consultant changes</SubHead>
                <Table head={['When', 'From → to', 'By', 'Status', 'Reason']} rows={team.changes.map((c) => [
                  when(c.createdAt), `${c.from || '—'} → ${c.to}`, `${c.initiatedBy}${c.kind === 'ADMIN' ? ' (IPD Admin)' : ''}`,
                  `${c.statusLabel}${c.decidedBy && c.kind === 'HANDOVER' ? ` · ${c.decidedBy}${c.decidedAt ? `, ${when(c.decidedAt)}` : ''}` : ''}`,
                  `${c.reason}${c.decisionNote ? ` · ${c.decisionNote}` : ''}`,
                ])} />
              </>}
              {team.past.length > 0 && <>
                <SubHead>Past members</SubHead>
                <Table head={['Job', 'Name', 'From', 'To', 'Ended']} rows={team.past.map((m) => [
                  m.jobLabel, m.name, when(m.startedAt), m.endedAt ? when(m.endedAt) : '—', `${m.endedBy || '—'}${m.endReason ? ` · ${m.endReason}` : ''}`,
                ])} />
              </>}
            </div>
          )}
        </div>
      )}
    </Body>
  );
};

/** Handovers waiting for me (the incoming consultant), shown at the top of a doctor's panel wherever they work. */
export const MyHandoversNotice: React.FC<{ onOpen?: (admissionNumber: string) => void }> = ({ onOpen }) => {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof careTeamService.mine>>>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [declining, setDeclining] = useState<{ id: string; note: string } | null>(null);
  const load = useCallback(() => careTeamService.mine().then(setRows).catch(() => setRows([])), []);
  const answer = async (id: string, decision: 'accept' | 'decline', note = '') => {
    setBusy(true);
    try { await careTeamService.decide(id, decision, note); setErr(''); setDeclining(null); await load(); } catch (e) { setErr(careTeamError(e)); } finally { setBusy(false); }
  };
  useEffect(() => { void load(); }, [load]);
  if (!rows.length) return null;
  return (
    <>
      {err && <HmsNotice tone="red">{err}</HmsNotice>}
      {rows.map((h) => (
        <HmsNotice key={h.id} tone="blue" action={
          <span style={{ display: 'inline-flex', gap: '8px' }}>
            {onOpen && <HmsButton size="sm" variant="secondary" onClick={() => onOpen(h.admissionNumber)}>Open patient</HmsButton>}
            <HmsButton size="sm" variant="primary" icon={Check} disabled={busy} onClick={() => answer(h.id, 'accept')}>Accept</HmsButton>
            {declining?.id !== h.id && <HmsButton size="sm" disabled={busy} onClick={() => setDeclining({ id: h.id, note: '' })}>Decline</HmsButton>}
          </span>
        }>
          {h.from} asks you to take over as primary consultant for <b>{h.patient}</b> ({h.admissionNumber} · {h.ward}): {h.reason}.
          {declining?.id === h.id && (
            <div style={{ display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap' }}>
              <input style={{ ...INPUT, width: '280px' }} autoFocus placeholder="Reason to decline" aria-label="Reason to decline"
                value={declining.note} onChange={(e) => setDeclining({ id: h.id, note: e.target.value })} />
              <HmsButton size="sm" disabled={busy || declining.note.trim().length < 5} onClick={() => answer(h.id, 'decline', declining.note)}>Send decline</HmsButton>
              <HmsButton size="sm" variant="ghost" onClick={() => setDeclining(null)}>Keep</HmsButton>
            </div>
          )}
        </HmsNotice>
      ))}
    </>
  );
};
