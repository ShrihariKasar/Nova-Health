// Recovery, hand-off and notes on the case card (ot-plan.md Phase 5). The recovery nurse and anaesthetist score
// Aldrete and pain; the anaesthetist gives fit for ward (Aldrete ≥ 9); the recovery nurse hands over with SBAR, naming
// the ward nurse; the surgeon and anaesthetist sign their notes (a second note is an amendment with a reason); the
// operating surgeon closes the case once both are signed.
import React from 'react';
import { ArrowRightCircle, CheckCircle2, Plus } from 'lucide-react';
import { HMS, SECTION_LABEL, HmsBadge, HmsButton } from '../../components/hms';
import { otService } from '../../services/otService';
import type { CaseCard as Card, IntraOpEntry, IntraOpKind } from '../../services/otService';
import { EntryForm, ROW, hm } from './CaseCard';

const ALDRETE: [string, string][] = [['activity', 'Activity'], ['respiration', 'Respiration'], ['circulation', 'Circulation'],
  ['consciousness', 'Consciousness'], ['spo2', 'O₂ saturation']];
const OP_FIELDS: [string, string][] = [['procedurePerformed', 'Procedure'], ['findings', 'Findings'], ['complications', 'Complications'],
  ['bloodLossMl', 'Blood loss (ml)'], ['specimens', 'Specimens'], ['closure', 'Closure'], ['assistants', 'Assistants'], ['postOpOrders', 'Post-op orders']];
const ANAES_FIELDS: [string, string][] = [['technique', 'Technique'], ['airway', 'Airway'], ['fluids', 'Fluids'],
  ['complications', 'Events / complications'], ['recoveryPlan', 'Recovery plan']];
const SBAR: [string, string][] = [['situation', 'Situation'], ['background', 'Background'], ['assessment', 'Assessment'],
  ['recommendation', 'Recommendation'], ['receivedBy', 'Received by (ward nurse)']];

const NoteView: React.FC<{ rows: IntraOpEntry[]; fields: [string, string][]; title: string }> = ({ rows, fields, title }) => {
  const cur = rows[rows.length - 1];
  if (!cur) return null;
  const v = cur.value as Record<string, string | number>;
  return (
    <div style={{ fontSize: '13px', padding: '6px 0', borderTop: `1px solid ${HMS.border}` }}>
      <div style={{ fontWeight: 600 }}>{title}</div>
      {fields.filter(([k]) => v[k] !== undefined && v[k] !== '').map(([k, label]) => <div key={k}><b>{label}:</b> {String(v[k])}</div>)}
      <div style={{ color: HMS.textSecondary }}>
        Signed by {cur.by}, {new Date(cur.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}{rows.length > 1 ? ` · amended: ${v.amendmentReason}` : ''}
      </div>
    </div>
  );
};

export const RecoverySection: React.FC<{
  c: Card; role: string; canClose: boolean; open: string | null; setOpen: (k: string | null) => void;
  log: (kind: IntraOpKind, body: Record<string, unknown>) => Promise<void>; onMoved: (msg: string) => void; onError: (e: unknown) => void;
}> = ({ c, role, canClose, open, setOpen, log, onMoved, onError }) => {
  const r = c.recovery;
  const may = (k: IntraOpKind) => c.recordedBy[k]?.includes(role);
  const inRecovery = c.status === 'IN_RECOVERY';
  const notesOpen = c.status === 'IN_RECOVERY' || c.status === 'RETURNED_TO_WARD' || (c.status === 'IN_SURGERY' && !!c.times.CLOSURE);
  const head = (title: string, extra?: React.ReactNode) => (
    <div style={{ ...ROW, justifyContent: 'space-between', marginTop: '6px' }}><div style={SECTION_LABEL}>{title}</div>{extra}</div>
  );
  const add = (key: string, kind: IntraOpKind, label: string, show: boolean) =>
    show && may(kind) && open !== key ? <HmsButton size="sm" variant="secondary" icon={Plus} onClick={() => setOpen(key)}>{label}</HmsButton> : null;
  const amendField = (rows: IntraOpEntry[]) => (rows.length ? [{ key: 'reason', label: 'Why amended' }] : []);
  const opNotes = r.opNotes.filter((e) => !e.voided);
  const anaesNotes = r.anaesNotes.filter((e) => !e.voided);

  return (
    <>
      {(inRecovery || c.status === 'RETURNED_TO_WARD') && <>
        {head('Recovery', <div style={ROW}>{add('aldrete', 'ALDRETE', 'Aldrete', inRecovery)}{add('pain', 'PAIN', 'Pain', inRecovery)}</div>)}
        <div style={ROW}>
          <HmsBadge tone={r.latestAldrete === null ? 'gray' : r.latestAldrete >= r.aldreteMin ? 'green' : 'amber'}>ALDRETE {r.latestAldrete ?? '—'} / 10</HmsBadge>
          {r.pain.length > 0 && <HmsBadge tone="gray">PAIN {String(r.pain[r.pain.length - 1].value.score)} / 10</HmsBadge>}
          {r.fitForWard && <HmsBadge tone="green" dot>FIT FOR {String(r.fitForWard.value.destination)} · {r.fitForWard.by}</HmsBadge>}
          {!r.fitForWard && inRecovery && may('FIT_FOR_WARD') && open !== 'fit' && (
            <HmsButton size="sm" variant="primary" disabled={(r.latestAldrete ?? 0) < r.aldreteMin} onClick={() => setOpen('fit')}
              title={`Needs a latest Aldrete of ${r.aldreteMin} or more`}>Fit for ward</HmsButton>
          )}
        </div>
        {open === 'aldrete' && <>
          <EntryForm initial={Object.fromEntries(ALDRETE.map(([k]) => [k, '2']))} onCancel={() => setOpen(null)} onSave={(b) => log('ALDRETE', b)}
            fields={ALDRETE.map(([key, label]) => ({ key, label, type: 'select' as const, options: ['2', '1', '0'] }))} />
          <div style={{ fontSize: '12px', color: HMS.textSecondary }}>2 = full · 1 = partial · 0 = none. Fit for ward needs {r.aldreteMin} or more.</div>
        </>}
        {open === 'pain' && (
          <EntryForm fields={[{ key: 'score', label: 'Pain 0–10', type: 'number' }, { key: 'action', label: 'Action taken' }]}
            onCancel={() => setOpen(null)} onSave={(b) => log('PAIN', b)} />
        )}
        {open === 'fit' && (
          <EntryForm initial={{ destination: 'WARD' }} fields={[{ key: 'destination', label: 'Goes to', type: 'select', options: r.destinations }, { key: 'notes', label: 'Notes' }]}
            onCancel={() => setOpen(null)} onSave={(b) => log('FIT_FOR_WARD', b)} />
        )}
        {r.aldrete.map((e) => (
          <div key={e.id} style={{ fontSize: '13px', color: HMS.textSecondary }}>
            {hm(e.at)} · Aldrete {String(e.value.total)} ({ALDRETE.map(([k, l]) => `${l.split(' ')[0].toLowerCase()} ${e.value[k]}`).join(', ')}) · {e.by}
          </div>
        ))}
        {r.bedRequest && inRecovery && (
          <div style={{ fontSize: '13px', color: '#b45309' }}>
            IPD bed requested ({r.bedRequest.ward}) — {r.bedRequest.status === 'PENDING_ADMISSION' ? 'waiting for the ward to admit; hand over after that.' : r.bedRequest.status.toLowerCase()}
          </div>
        )}
        {inRecovery && !may('HANDOVER') && (
          <div style={{ fontSize: '13px', color: '#475569' }}>
            {r.handoverBlockers.length ? `Not ready to hand over: ${r.handoverBlockers.join('; ')}.` : 'Fit for the ward.'} The OT recovery nurse hands the patient over.
          </div>
        )}
        {inRecovery && may('HANDOVER') && (open === 'handover'
          ? <EntryForm fields={SBAR.map(([key, label]) => ({ key, label }))} onCancel={() => setOpen(null)}
              onSave={async (b) => { const x = await otService.handover(c.surgeryId, b); onMoved(`${x.bookingNumber} handed over`); }} />
          : <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <HmsButton variant="primary" icon={ArrowRightCircle} disabled={r.handoverBlockers.length > 0} onClick={() => setOpen('handover')} title={r.handoverBlockers.join('; ')}>
                Hand over to {r.fitForWard ? String(r.fitForWard.value.destination).toLowerCase() : 'ward'}
              </HmsButton>
            </div>)}
        {r.handover && (
          <div style={{ fontSize: '13px' }}>
            <b>Handed over</b> to {String(r.handover.value.receivedBy)} by {r.handover.by}, {hm(r.handover.at)} · {String(r.handover.value.destination).toLowerCase()}
            {r.handover.value.destination !== 'WARD' && ' — the ward arranges the bed transfer'}
          </div>
        )}
      </>}

      {(notesOpen || opNotes.length > 0 || anaesNotes.length > 0) && <>
        {head('Notes', <div style={ROW}>
          {add('opnote', 'OP_NOTE', opNotes.length ? 'Amend op-note' : 'Operation note', notesOpen)}
          {add('anote', 'ANAES_NOTE', anaesNotes.length ? 'Amend anaesthesia note' : 'Anaesthesia note', notesOpen)}
        </div>)}
        {r.notesMissing.length > 0 && <div style={{ fontSize: '13px', color: '#b45309' }}>Still to sign: {r.notesMissing.join(', ')}.</div>}
        {open === 'opnote' && (
          <EntryForm onCancel={() => setOpen(null)} onSave={(b) => log('OP_NOTE', b)}
            fields={[...OP_FIELDS.map(([key, label]) => ({ key, label, ...(key === 'bloodLossMl' ? { type: 'number' as const } : {}) })), ...amendField(opNotes)]} />
        )}
        {open === 'anote' && (
          <EntryForm onCancel={() => setOpen(null)} onSave={(b) => log('ANAES_NOTE', b)}
            fields={[...ANAES_FIELDS.map(([key, label]) => ({ key, label })), ...amendField(anaesNotes)]} />
        )}
        <NoteView rows={opNotes} fields={OP_FIELDS} title="Operation note" />
        <NoteView rows={anaesNotes} fields={ANAES_FIELDS} title="Anaesthesia note" />
        {c.status === 'RETURNED_TO_WARD' && canClose && (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <HmsButton variant="primary" icon={CheckCircle2} disabled={r.notesMissing.length > 0}
              onClick={() => void otService.close(c.surgeryId).then((x) => onMoved(`${x.bookingNumber} closed`)).catch(onError)}>Close case</HmsButton>
          </div>
        )}
      </>}
    </>
  );
};
