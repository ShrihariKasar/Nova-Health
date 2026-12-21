// Doctor tasks of the IPD patient panel (HMS design, no pop-ups): SOAP round, CPOE orders, specialist consult.
// Each sends exactly what its old pop-up sent (ClinicalRoundsModal, CpoeDirectivesModal, CrossConsultationModal).
import React, { useCallback, useEffect, useState } from 'react';
import { Ban, Check, Plus, Send, Trash2 } from 'lucide-react';
import { INPUT, HmsBadge, HmsButton, HmsField, HmsNotice, HmsToggle } from '../../components/hms';
import { ipdService } from '../../services/ipdService';
import type {
  CosignFields, InpatientAdmissionRecord, InpatientClinicalRoundRecord, InpatientCpoeDirectiveRecord, InpatientCrossConsultationRecord,
} from '../../services/ipdService';
import { careTeamService } from '../../services/careTeamService';
import { useAuth } from '../../context/AuthContext';
import { RoleType } from '../../types';
import { Actions, AREA, Body, Choice, Grid, GridButton, Muted, SubHead, Table } from './sectionParts';

type Adm = InpatientAdmissionRecord;
const when = (s?: string | null) => (s ? new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const pretty = (s?: string | null) => (s ? s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '—');
const apiError = (e: unknown, fallback: string) => (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;

/* ------------------------------------------------------------------ SOAP round */

const ROUND_TYPES: [string, string][] = [['REGULAR_VISIT', 'Regular ward visit'], ['CHIEF_CONSULTANT', 'Chief consultant round'],
  ['EMERGENCY_CALL', 'Emergency bedside call'], ['CROSS_REFERENCE', 'Cross-reference review'], ['RMO_NIGHT_ROUND', 'RMO night round']];
const ORDER_TYPES: [string, string][] = [['DIET', 'Diet'], ['OXYGEN_THERAPY', 'Oxygen'], ['ACTIVITY', 'Activity'], ['NURSING_CARE', 'Nursing']];
const DIETS: [string, string][] = [['NORMAL_REGULAR', 'Normal regular diet'], ['SOFT', 'Soft diet'], ['DIABETIC', 'Diabetic'], ['RENAL', 'Renal low-protein'],
  ['CLEAR_LIQUID', 'Clear liquid only'], ['HIGH_PROTEIN', 'High protein'], ['NPO', 'Nil by mouth (NPO)']];
const O2: [string, string][] = [['ROOM_AIR', 'Room air'], ['NASAL_CANNULA', 'Nasal cannula'], ['SIMPLE_FACE_MASK', 'Simple face mask'],
  ['NON_REBREATHER_MASK', 'Non-rebreather mask'], ['VENTURI_MASK', 'Venturi mask'], ['HIGH_FLOW_NASAL_CANNULA', 'High-flow (HFNC)'],
  ['BIPAP_NIV', 'BiPAP (NIV)'], ['MECHANICAL_VENTILATOR', 'Ventilator']];
const ACTIVITY: [string, string][] = [['STRICT_BED_REST', 'Strict bed rest'], ['BED_REST_WITH_COMMODE', 'Bed rest with commode'], ['UP_IN_CHAIR', 'Up in chair'],
  ['ASSISTED_AMBULATION', 'Walks with a nurse'], ['AMBULATE_AS_TOLERATED', 'Walks as tolerated']];
type Directive = { orderType: string; directiveText: string; dietCategory?: string; oxygenDevice?: string; oxygenFlowLpm?: string; targetSpo2Percent?: number; activityLimit?: string };

const select = (v: string, set: (x: string) => void, opts: [string, string][]) => (
  <select style={INPUT} value={v} onChange={(e) => set(e.target.value)}>{opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
);

/* ------------------------------------------------------------------ entered for a doctor (doctor-access Phase 6) */

const DOCTOR_ROLES: string[] = [RoleType.DOCTOR, RoleType.SURGEON];
const TEAM_DOCTOR_JOBS = ['PRIMARY', 'SURGEON', 'CONSULTANT', 'RESIDENT'];

/** The patient's care-team doctors a note or order can be entered for, and whether the signed-in person is a doctor
 *  (a doctor may write as themself; an assistant or a nurse always names the doctor). The server checks the rest. */
const useForDoctor = (admissionId: string) => {
  const { user } = useAuth();
  const [team, setTeam] = useState<[string, string][]>([]);
  useEffect(() => {
    careTeamService.get(admissionId)
      .then((t) => setTeam(t.members.filter((m) => TEAM_DOCTOR_JOBS.includes(m.job) && m.userId !== String(user?.id))
        .filter((m, i, all) => all.findIndex((x) => x.userId === m.userId) === i)
        .map((m) => [m.userId, `Dr. ${m.name} · ${m.jobLabel}`] as [string, string])))
      .catch(() => setTeam([]));
  }, [admissionId, user?.id]);
  const isDoctor = DOCTOR_ROLES.includes(String(user?.role));
  return { team, isDoctor, role: String(user?.role || '') };
};

/** Who typed it and its co-sign, under the doctor's name in a list. */
const cosignLine = (r: CosignFields) => {
  if (!r.entryMode) return null;
  const by = r.entryMode === 'VERBAL' ? `verbal order taken by ${r.enteredByName}` : `entered by ${r.enteredByName}`;
  const state = r.cosignStatus === 'SIGNED' ? <HmsBadge tone="green">CO-SIGNED</HmsBadge>
    : r.cosignStatus === 'REJECTED' ? <HmsBadge tone="red">REJECTED</HmsBadge> : <HmsBadge tone="amber">AWAITING CO-SIGN</HmsBadge>;
  return (
    <span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', fontSize: '12px', color: '#64748b' }}>
      {by} {state}{r.cosignStatus === 'REJECTED' && r.cosignNote ? ` ${r.cosignNote}` : ''}
    </span>
  );
};

export const RoundSection: React.FC<{ admission: Adm; onSaved: () => void }> = ({ admission, onSaved }) => {
  const forDr = useForDoctor(admission.id);
  const [forDoctor, setForDoctor] = useState('');
  const [history, setHistory] = useState<InpatientClinicalRoundRecord[]>([]);
  const [roundType, setRoundType] = useState('REGULAR_VISIT');
  const [code, setCode] = useState('FULL_CODE');
  const [codeNotes, setCodeNotes] = useState('');
  const [codeWith, setCodeWith] = useState('');
  const [s, setS] = useState('');
  const [o, setO] = useState('');
  const [a, setA] = useState('');
  const [p, setP] = useState('');
  const [billable, setBillable] = useState(true);
  const [fee, setFee] = useState('');
  const [orders, setOrders] = useState<Directive[]>([]);
  const [oType, setOType] = useState('DIET');
  const [oText, setOText] = useState('');
  const [diet, setDiet] = useState('NORMAL_REGULAR');
  const [o2, setO2] = useState('NASAL_CANNULA');
  const [flow, setFlow] = useState('2.0');
  const [spo2, setSpo2] = useState(95);
  const [act, setAct] = useState('AMBULATE_AS_TOLERATED');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const load = useCallback(() => { ipdService.getRounds(admission.id).then(setHistory).catch(() => setHistory([])); }, [admission.id]);
  useEffect(load, [load]);

  const addOrder = () => {
    let text = oText.trim();
    if (!text) {
      if (oType === 'DIET') text = `Diet order: ${diet.replace(/_/g, ' ')}`;
      else if (oType === 'OXYGEN_THERAPY') text = `${o2.replace(/_/g, ' ')} at ${flow} LPM (Target SpO2 >= ${spo2}%)`;
      else if (oType === 'ACTIVITY') text = `Activity protocol: ${act.replace(/_/g, ' ')}`;
      else text = 'Nursing routine protocol';
    }
    setOrders([...orders, {
      orderType: oType, directiveText: text,
      dietCategory: oType === 'DIET' ? diet : undefined,
      oxygenDevice: oType === 'OXYGEN_THERAPY' ? o2 : undefined,
      oxygenFlowLpm: oType === 'OXYGEN_THERAPY' ? flow : undefined,
      targetSpo2Percent: oType === 'OXYGEN_THERAPY' ? spo2 : undefined,
      activityLimit: oType === 'ACTIVITY' ? act : undefined,
    }]);
    setOText('');
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved('');
    if (!a.trim() && !p.trim() && !s.trim()) { setError('Fill in at least one of Subjective, Assessment or Plan.'); return; }
    if (!forDr.isDoctor && !forDoctor) { setError('Choose the doctor you are writing this round for.'); return; }
    setBusy(true);
    setError('');
    try {
      await ipdService.createRound(admission.id, {
        admissionId: admission.id, roundType, subjectiveNotes: s, objectiveFindings: o, assessment: a, planOfCare: p,
        codeStatus: code, codeStatusDiscussionNotes: codeNotes, codeStatusConfirmedWith: codeWith, isBillable: billable, visitFee: fee, directives: orders,
        doctorId: forDoctor || undefined,
      });
      setS(''); setO(''); setA(''); setP(''); setOrders([]); setCodeNotes(''); setCodeWith('');
      setSaved(forDoctor ? 'Round saved; it waits for the doctor\'s co-sign.' : 'Round signed and recorded.');
      load();
      onSaved();
    } catch (err) {
      setError(apiError(err, 'Could not record the round.'));
    } finally {
      setBusy(false);
    }
  };
  const area = (label: string, v: string, set: (x: string) => void, ph: string) => (
    <HmsField label={label}><textarea style={AREA} value={v} onChange={(e) => set(e.target.value)} placeholder={ph} /></HmsField>
  );

  return (
    <Body>
      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {(forDr.team.length > 0 || !forDr.isDoctor) && (
          <HmsField label="For doctor" required={!forDr.isDoctor}
            hint={forDoctor ? 'Saved now and shown on the record; that doctor co-signs it.' : 'Your own note, signed by you.'}>
            <select style={INPUT} value={forDoctor} onChange={(e) => setForDoctor(e.target.value)}>
              {forDr.isDoctor ? <option value="">Myself</option> : <option value="" disabled>Choose the doctor…</option>}
              {forDr.team.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </HmsField>
        )}
        <Grid min={240}>
          <HmsField label="Round type">{select(roundType, setRoundType, ROUND_TYPES)}</HmsField>
          <HmsField label="Resuscitation status"><Choice options={[['FULL_CODE', 'Full code'], ['DNR', 'DNR'], ['DNI', 'DNI']]} value={code} onChange={setCode} /></HmsField>
        </Grid>
        {code !== 'FULL_CODE' && (
          <Grid min={240}>
            <HmsField label="Discussed with (name, relation)"><input style={INPUT} value={codeWith} onChange={(e) => setCodeWith(e.target.value)} /></HmsField>
            <HmsField label="Discussion notes"><input style={INPUT} value={codeNotes} onChange={(e) => setCodeNotes(e.target.value)} /></HmsField>
          </Grid>
        )}
        <Grid min={320}>
          {area('S · Subjective', s, setS, 'What the patient says: pain, sleep, nausea, bowels')}
          {area('O · Objective', o, setO, 'Examination: chest, abdomen, wound / drain, oedema')}
          {area('A · Assessment', a, setA, 'Improving / stable / worse; working diagnosis')}
          {area('P · Plan', p, setP, 'Plan: tests, medicines, discharge criteria')}
        </Grid>

        {forDr.role !== RoleType.DOCTOR_ASSISTANT && <>
        <SubHead>Orders with this round ({orders.length})</SubHead>
        <Grid min={150}>
          <HmsField label="Order">{select(oType, setOType, ORDER_TYPES)}</HmsField>
          {oType === 'DIET' && <HmsField label="Diet">{select(diet, setDiet, DIETS)}</HmsField>}
          {oType === 'OXYGEN_THERAPY' && <>
            <HmsField label="Device">{select(o2, setO2, O2)}</HmsField>
            <HmsField label="Flow (L/min)"><input style={INPUT} value={flow} onChange={(e) => setFlow(e.target.value)} /></HmsField>
            <HmsField label="Target SpO₂ (%)"><input type="number" style={INPUT} value={spo2} onChange={(e) => setSpo2(Number(e.target.value))} /></HmsField>
          </>}
          {oType === 'ACTIVITY' && <HmsField label="Activity">{select(act, setAct, ACTIVITY)}</HmsField>}
          <HmsField label="Wording"><input style={INPUT} value={oText} onChange={(e) => setOText(e.target.value)} placeholder="Optional" /></HmsField>
          <GridButton><HmsButton icon={Plus} onClick={addOrder}>Add order</HmsButton></GridButton>
        </Grid>
        {orders.length > 0 && (
          <Table head={['Order', 'Instruction', '']} rows={orders.map((d, i) => [
            pretty(d.orderType), d.directiveText,
            <HmsButton key="x" size="sm" variant="secondary" icon={Trash2} onClick={() => setOrders(orders.filter((_, j) => j !== i))}>Remove</HmsButton>,
          ])} />
        )}
        </>}

        <Grid min={240}>
          <HmsField label="Doctor's visit fee">
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '40px' }}>
              <HmsToggle checked={billable} onChange={setBillable} label="Charge a doctor's visit fee" />
              <Muted>{billable ? 'Charged to the running bill' : 'Not charged'}</Muted>
            </div>
          </HmsField>
          <HmsField label="Fee (₹)"><input style={INPUT} value={fee} onChange={(e) => setFee(e.target.value)} disabled={!billable} placeholder="Blank = doctor's set fee" /></HmsField>
        </Grid>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        {saved && <HmsNotice tone="green">{saved}</HmsNotice>}
        <Actions><HmsButton variant="primary" icon={Send} submit disabled={busy}>
          {busy ? 'Saving…' : forDoctor ? `Save for ${forDr.team.find(([k]) => k === forDoctor)?.[1].split(' · ')[0] || 'the doctor'}'s co-sign` : 'Sign and record round'}
        </HmsButton></Actions>
      </form>

      <SubHead>Earlier rounds ({history.length})</SubHead>
      {history.length === 0 ? <Muted>No rounds yet.</Muted> : (
        <Table head={['When', 'Doctor', 'Type', 'Code', 'Assessment · plan']} rows={history.map((r) => [
          when(r.roundTimestamp), <span key="d" style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>{r.doctorName || '—'}{cosignLine(r)}</span>,
          pretty(r.roundType), pretty(r.codeStatus),
          [r.assessment, r.planOfCare].filter(Boolean).join(' · ') || r.subjectiveNotes || '—',
        ])} />
      )}
    </Body>
  );
};

/* ------------------------------------------------------------------ CPOE orders */

export const CpoeSection: React.FC<{ admission: Adm; onChanged: () => void }> = ({ admission, onChanged }) => {
  const forDr = useForDoctor(admission.id);
  const nurse = forDr.role === RoleType.NURSE || forDr.role === RoleType.WARD_MANAGER;
  const canOrder = forDr.isDoctor || nurse;
  const [nType, setNType] = useState('NURSING_CARE');
  const [nText, setNText] = useState('');
  const [nFor, setNFor] = useState('');
  const [readBack, setReadBack] = useState(false);
  const [nBusy, setNBusy] = useState(false);
  const [nSaved, setNSaved] = useState('');
  const [rows, setRows] = useState<InpatientCpoeDirectiveRecord[]>([]);
  const [activeOnly, setActiveOnly] = useState(true);
  const [stopping, setStopping] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => {
    ipdService.getCpoeDirectives(admission.id, { active_only: activeOnly }).then(setRows).catch(() => setRows([]));
  }, [admission.id, activeOnly]);
  useEffect(load, [load]);

  const stop = async (id: string) => {
    if (!reason.trim()) { setError('Give the reason for stopping this order.'); return; }
    setError('');
    try {
      await ipdService.discontinueCpoeDirective(id, reason);
      setStopping(null);
      setReason('');
      load();
      onChanged();
    } catch {
      setError('Could not stop the order.');
    }
  };

  const order = async () => {
    setNSaved('');
    if (!nText.trim()) { setError('Write the order.'); return; }
    if (nurse && !nFor) { setError('Choose the doctor who gave the order.'); return; }
    if (nurse && !readBack) { setError('Read the order back to the doctor and tick the box.'); return; }
    setNBusy(true);
    setError('');
    try {
      await ipdService.createCpoeDirective(admission.id, { orderType: nType, directiveText: nText.trim(), orderedById: nFor || undefined,
        verbalOrder: nurse || undefined, readBack: nurse ? readBack : undefined });
      setNText(''); setReadBack(false);
      setNSaved(nFor ? 'Order in force now; it waits for the doctor\'s co-sign.' : 'Order in force.');
      load();
      onChanged();
    } catch (e) {
      setError(apiError(e, 'Could not record the order.'));
    } finally {
      setNBusy(false);
    }
  };

  return (
    <Body>
      {canOrder && (
        <>
          <SubHead>{nurse ? 'Verbal order from a doctor' : 'New order'}</SubHead>
          <Grid min={200}>
            <HmsField label="Order">{select(nType, setNType, ORDER_TYPES)}</HmsField>
            <HmsField label={nurse ? 'Doctor who gave it' : 'For doctor'} required={nurse}>
              <select style={INPUT} value={nFor} onChange={(e) => setNFor(e.target.value)}>
                {nurse ? <option value="" disabled>Choose the doctor…</option> : <option value="">Myself</option>}
                {forDr.team.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </HmsField>
          </Grid>
          <HmsField label="Order wording" required><input style={INPUT} value={nText} onChange={(e) => setNText(e.target.value)} placeholder="e.g. Soft diet from lunch; sit out of bed twice a day" /></HmsField>
          {nurse && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <HmsToggle checked={readBack} onChange={setReadBack} label="I read the order back to the doctor and they confirmed it" />
              <Muted>I read the order back to the doctor and they confirmed it</Muted>
            </div>
          )}
          {nSaved && <HmsNotice tone="green">{nSaved}</HmsNotice>}
          <Actions><HmsButton variant="primary" icon={Plus} onClick={() => void order()} disabled={nBusy}>{nBusy ? 'Saving…' : nurse ? 'Record verbal order' : nFor ? 'Order for the doctor\'s co-sign' : 'Place order'}</HmsButton></Actions>
        </>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <Muted>Orders also come with a SOAP round. Stop one here, with a reason.</Muted>
        <Choice options={[['active', 'Active'], ['all', 'All, including stopped']]} value={activeOnly ? 'active' : 'all'} onChange={(v) => setActiveOnly(v === 'active')} />
      </div>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      {rows.length === 0 ? <Muted>{activeOnly ? 'No active orders.' : 'No orders yet.'}</Muted> : (
        <Table head={['Ordered', 'Type', 'Instruction', 'By', 'Status']} rows={rows.map((d) => [
          when(d.createdAt), pretty(d.orderType), d.directiveText,
          <span key="b" style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>{d.orderedByName || '—'}{cosignLine(d)}</span>,
          d.isActive
            ? (stopping === d.id
              ? <span key="s" style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <input style={{ ...INPUT, minWidth: '180px' }} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for stopping" autoFocus />
                  <HmsButton size="sm" variant="danger" onClick={() => void stop(d.id)}>Stop</HmsButton>
                  <HmsButton size="sm" variant="secondary" onClick={() => { setStopping(null); setReason(''); }}>Cancel</HmsButton>
                </span>
              : <span key="s" style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <HmsBadge tone="green">ACTIVE</HmsBadge>
                  <HmsButton size="sm" variant="secondary" icon={Ban} onClick={() => setStopping(d.id)}>Stop</HmsButton>
                </span>)
            : `Stopped ${when(d.discontinuedAt)}${d.discontinuationReason ? ` · ${d.discontinuationReason}` : ''}`,
        ])} />
      )}
    </Body>
  );
};

/* ------------------------------------------------------------------ specialist consult */

const SPECIALTIES = ['Internal Medicine', 'Cardiology', 'Pulmonology', 'Nephrology', 'Neurology', 'Gastroenterology', 'General Surgery', 'Orthopedics',
  'Critical Care / ICU', 'Infectious Disease', 'Endocrinology', 'Oncology', 'Psychiatry', 'ENT', 'Ophthalmology'];
const CONSULT_TONE: Record<string, 'blue' | 'amber' | 'green' | 'gray'> = { REQUESTED: 'amber', ACKNOWLEDGED: 'blue', SEEN_COMPLETED: 'green', CANCELLED: 'gray' };

export const ConsultSection: React.FC<{ admission: Adm; onChanged: () => void }> = ({ admission, onChanged }) => {
  const [rows, setRows] = useState<InpatientCrossConsultationRecord[]>([]);
  const [specialty, setSpecialty] = useState('Cardiology');
  const [priority, setPriority] = useState('ROUTINE');
  const [question, setQuestion] = useState('');
  const [fee, setFee] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [findings, setFindings] = useState('');
  const [advice, setAdvice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const load = useCallback(() => { ipdService.getCrossConsultations({ admissionId: admission.id }).then(setRows).catch(() => setRows([])); }, [admission.id]);
  useEffect(load, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string, fail: string) => {
    setBusy(true);
    setError('');
    setDone('');
    try { await fn(); setDone(ok); load(); onChanged(); } catch (e) { setError(apiError(e, fail)); } finally { setBusy(false); }
  };
  const request = (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) { setError('Write the clinical question for the specialist.'); return; }
    void run(async () => {
      await ipdService.createCrossConsultation({ admissionId: admission.id, targetSpecialty: specialty, priority, clinicalQuestion: question, consultationFee: fee });
      setQuestion('');
    }, `Consult sent to ${specialty}.`, 'Could not send the consult request.');
  };
  const complete = (id: string) => {
    if (!findings.trim() && !advice.trim()) { setError('Write the findings or the recommendations.'); return; }
    void run(async () => {
      await ipdService.updateCrossConsultation(id, { status: 'SEEN_COMPLETED', specialistFindings: findings, specialistRecommendations: advice });
      setOpenId(null);
    }, 'Consult completed.', 'Could not complete the consult.');
  };
  const openConsult = (c: InpatientCrossConsultationRecord) => {
    setOpenId(openId === c.id ? null : c.id);
    setFindings(c.specialistFindings || '');
    setAdvice(c.specialistRecommendations || '');
  };
  const current = rows.find((c) => c.id === openId);

  return (
    <Body>
      <form onSubmit={request} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <Grid min={220}>
          <HmsField label="Specialty">{select(specialty, setSpecialty, SPECIALTIES.map((x) => [x, x]))}</HmsField>
          <HmsField label="Priority"><Choice options={[['ROUTINE', 'Routine'], ['URGENT', 'Urgent'], ['STAT_EMERGENCY', 'STAT']]} value={priority} onChange={setPriority} /></HmsField>
          <HmsField label="Consult fee (₹)"><input style={INPUT} value={fee} onChange={(e) => setFee(e.target.value)} placeholder="Blank = doctor's set fee" /></HmsField>
        </Grid>
        <HmsField label="Question for the specialist">
          <textarea style={AREA} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="e.g. new atrial fibrillation after surgery: rate control and anticoagulation?" />
        </HmsField>
        <Actions><HmsButton variant="primary" icon={Send} submit disabled={busy}>Send consult request</HmsButton></Actions>
      </form>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      {done && <HmsNotice tone="green">{done}</HmsNotice>}

      <SubHead>Consults for this patient ({rows.length})</SubHead>
      {rows.length === 0 ? <Muted>No consults yet.</Muted> : (
        <Table head={['Requested', 'Specialty', 'Priority', 'Status', 'Question']} rows={rows.map((c) => [
          when(c.requestedAt), c.targetSpecialty, pretty(c.priority),
          <span key="st" style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <HmsBadge tone={CONSULT_TONE[c.status] || 'gray'}>{pretty(c.status)}</HmsBadge>
            {c.status === 'REQUESTED' && <HmsButton size="sm" variant="secondary" icon={Check} disabled={busy}
              onClick={() => void run(() => ipdService.updateCrossConsultation(c.id, { status: 'ACKNOWLEDGED' }), 'Consult acknowledged.', 'Could not acknowledge.')}>Acknowledge</HmsButton>}
            {c.status !== 'CANCELLED' && <HmsButton size="sm" variant={openId === c.id ? 'primary' : 'secondary'} onClick={() => openConsult(c)}>
              {c.status === 'SEEN_COMPLETED' ? 'View' : 'Findings'}</HmsButton>}
          </span>,
          c.clinicalQuestion,
        ])} />
      )}
      {current && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <SubHead>{current.targetSpecialty} · requested by {current.requestingDoctorName || 'the attending doctor'}</SubHead>
          <Grid min={260}>
            <HmsField label="Specialist findings"><textarea style={AREA} value={findings} onChange={(e) => setFindings(e.target.value)} disabled={current.status === 'SEEN_COMPLETED'} /></HmsField>
            <HmsField label="Recommendations"><textarea style={AREA} value={advice} onChange={(e) => setAdvice(e.target.value)} disabled={current.status === 'SEEN_COMPLETED'} /></HmsField>
          </Grid>
          {current.status !== 'SEEN_COMPLETED' && (
            <Actions><HmsButton variant="primary" icon={Check} disabled={busy} onClick={() => complete(current.id)}>Mark seen and complete</HmsButton></Actions>
          )}
        </div>
      )}
    </Body>
  );
};
