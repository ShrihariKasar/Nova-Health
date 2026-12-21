// Nursing sections of the IPD patient panel (HMS design, no pop-ups): fall & pressure risk, fluid balance, SBAR
// handover, bed transfer. Each sends exactly what its old pop-up sent (PatientRiskAssessmentModal, FluidBalanceModal,
// ShiftHandoverModal, BedTransferModal).
import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, Check, Plus } from 'lucide-react';
import { INPUT, HmsBadge, HmsButton, HmsField, HmsNotice } from '../../components/hms';
import { ipdService } from '../../services/ipdService';
import type {
  InpatientAdmissionRecord, InpatientFluidBalanceRecord, InpatientRiskAssessmentRecord, InpatientShiftHandoverRecord,
} from '../../services/ipdService';
import { Actions, AREA, Body, Choice, Grid, Muted, NUM, SubHead, Table } from './sectionParts';

type Adm = InpatientAdmissionRecord;
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const RISK_TONE: Record<string, 'red' | 'amber' | 'green'> = { HIGH: 'red', MODERATE: 'amber', LOW: 'green' };

/* ------------------------------------------------------------------ fall & pressure-ulcer risk */

type Pick = { label: string; key: string; options: [number, string][] };
const MORSE: Pick[] = [
  { key: 'history_of_falling', label: 'Fallen before (last 3 months)', options: [[0, 'No'], [25, 'Yes']] },
  { key: 'secondary_diagnosis', label: 'More than one diagnosis', options: [[0, 'No'], [15, 'Yes']] },
  { key: 'ambulatory_aid', label: 'Walking aid', options: [[0, 'None / bed rest / nurse assists'], [15, 'Crutches, cane or walker'], [30, 'Holds on to furniture']] },
  { key: 'iv_therapy', label: 'IV line or heparin lock', options: [[0, 'No'], [20, 'Yes']] },
  { key: 'gait', label: 'Gait', options: [[0, 'Normal / bed rest / immobile'], [10, 'Weak'], [20, 'Impaired']] },
  { key: 'mental_status', label: 'Mental status', options: [[0, 'Knows own limits'], [15, 'Overestimates or forgets limits']] },
];
const BRADEN: Pick[] = [
  { key: 'sensory_perception', label: 'Sensory perception', options: [[1, 'Completely limited'], [2, 'Very limited'], [3, 'Slightly limited'], [4, 'No impairment']] },
  { key: 'moisture', label: 'Moisture', options: [[1, 'Constantly moist'], [2, 'Very moist'], [3, 'Occasionally moist'], [4, 'Rarely moist']] },
  { key: 'activity', label: 'Activity', options: [[1, 'Bedfast'], [2, 'Chairfast'], [3, 'Walks occasionally'], [4, 'Walks frequently']] },
  { key: 'mobility', label: 'Mobility', options: [[1, 'Completely immobile'], [2, 'Very limited'], [3, 'Slightly limited'], [4, 'No limitations']] },
  { key: 'nutrition', label: 'Nutrition', options: [[1, 'Very poor'], [2, 'Probably inadequate'], [3, 'Adequate'], [4, 'Excellent']] },
  { key: 'friction_shear', label: 'Friction & shear', options: [[1, 'Problem'], [2, 'Potential problem'], [3, 'No apparent problem']] },
];
const MORSE_ACTIONS = {
  HIGH: ['Bed side-rails locked in elevated position', 'Yellow fall risk identification wristband applied', 'Electric bed adjusted to lowest height setting',
    'Call bell placed within immediate reach', 'Staff-assisted ambulation only'],
  MODERATE: ['Standard fall precautions', 'Non-skid footwear required', 'Bed brakes verified'],
  LOW: ['Routine observation'],
};
const BRADEN_ACTIONS = {
  HIGH: ['2-Hourly turning & repositioning chart activated on nursing kardex', 'Alpha alternating pressure air mattress requisition submitted',
    'Zinc oxide barrier cream applied to pressure points', 'Heel protectors applied', 'Clinical dietitian consult for high-protein wound healing diet'],
  MODERATE: ['Skin barrier moisturizer applied', 'Frequent posture adjustment', 'Adequate hydration encouragement'],
  LOW: ['Daily skin inspection during bath'],
};

export const RiskSection: React.FC<{ admission: Adm; onRecorded: () => void }> = ({ admission, onRecorded }) => {
  const [type, setType] = useState<'MORSE_FALL' | 'BRADEN_PRESSURE_ULCER'>('MORSE_FALL');
  const [morse, setMorse] = useState<Record<string, number>>(Object.fromEntries(MORSE.map((p) => [p.key, 0])));
  const [braden, setBraden] = useState<Record<string, number>>({ sensory_perception: 4, moisture: 4, activity: 4, mobility: 4, nutrition: 3, friction_shear: 3 });
  const [history, setHistory] = useState<InpatientRiskAssessmentRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => { ipdService.getRiskAssessments(admission.id, type).then(setHistory).catch(() => setHistory([])); }, [admission.id, type]);
  useEffect(load, [load]);

  const isMorse = type === 'MORSE_FALL';
  const picks = isMorse ? MORSE : BRADEN;
  const values = isMorse ? morse : braden;
  const setValues = isMorse ? setMorse : setBraden;
  const score = Object.values(values).reduce((a, b) => a + b, 0);
  const level: 'HIGH' | 'MODERATE' | 'LOW' = isMorse ? (score >= 51 ? 'HIGH' : score >= 25 ? 'MODERATE' : 'LOW') : (score <= 12 ? 'HIGH' : score <= 14 ? 'MODERATE' : 'LOW');
  const actions = (isMorse ? MORSE_ACTIONS : BRADEN_ACTIONS)[level];

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await ipdService.recordRiskAssessment(admission.id, {
        assessmentType: type, score, riskLevel: level, scoringBreakdownJson: values, actionPlanInterventionsJson: actions,
      });
      load();
      onRecorded();
    } catch {
      setError('Could not save the assessment.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Body>
      <Choice options={[['MORSE_FALL', 'Fall risk (Morse)'], ['BRADEN_PRESSURE_ULCER', 'Pressure ulcer (Braden)']]} value={type} onChange={(v) => setType(v as typeof type)} />
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <Muted>Score</Muted>
        <span style={{ fontSize: '22px', fontWeight: 700 }}>{score}</span>
        <Muted>{isMorse ? '/ 125 · 51 or more is high risk' : '/ 23 · 12 or less is high risk'}</Muted>
        <HmsBadge tone={RISK_TONE[level]} dot>{`${level} RISK`}</HmsBadge>
      </div>
      <Grid min={220}>
        {picks.map((p) => (
          <HmsField key={p.key} label={p.label}>
            <select style={INPUT} value={values[p.key]} onChange={(e) => setValues({ ...values, [p.key]: Number(e.target.value) })}>
              {p.options.map(([v, l]) => <option key={v} value={v}>{isMorse ? `${l} (${v})` : `${v} · ${l}`}</option>)}
            </select>
          </HmsField>
        ))}
      </Grid>
      <Muted>Care actions saved with it: {actions.join('; ')}.</Muted>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      <Actions><HmsButton variant="primary" icon={Plus} onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Record assessment'}</HmsButton></Actions>
      <SubHead>Earlier assessments ({history.length})</SubHead>
      {history.length === 0 ? <Muted>None yet.</Muted> : (
        <Table head={['When', 'Score', 'Risk', 'By', 'Care actions']} rows={history.map((r) => [
          when(r.assessedAt), r.score, <HmsBadge key="r" tone={RISK_TONE[r.riskLevel] || 'gray'}>{r.riskLevel}</HmsBadge>, r.assessedBy || '—',
          r.actionPlanInterventionsJson?.join('; ') || '—',
        ])} />
      )}
    </Body>
  );
};

/* ------------------------------------------------------------------ fluid balance */

const INTAKE: [string, string][] = [['intakeOralMl', 'Oral'], ['intakeIvMl', 'IV'], ['intakeTubeMl', 'Tube feed'], ['intakeBloodMl', 'Blood']];
const OUTPUT: [string, string][] = [['outputUrineMl', 'Urine'], ['outputDrainMl', 'Drain'], ['outputVomitusMl', 'Vomit'], ['outputStoolMl', 'Stool'], ['outputAspirateMl', 'Aspirate']];
const ZERO = Object.fromEntries([...INTAKE, ...OUTPUT].map(([k]) => [k, 0])) as Record<string, number>;
const ml = (v: string | number | undefined) => Math.round(parseFloat(String(v ?? 0)) || 0);
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export const FluidSection: React.FC<{ admission: Adm }> = ({ admission }) => {
  const [rows, setRows] = useState<InpatientFluidBalanceRecord[]>([]);
  const [f, setF] = useState<Record<string, number>>(ZERO);
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => { ipdService.getFluidBalance(admission.id).then(setRows).catch(() => setRows([])); }, [admission.id]);
  useEffect(load, [load]);

  const inNow = INTAKE.reduce((a, [k]) => a + f[k], 0);
  const outNow = OUTPUT.reduce((a, [k]) => a + f[k], 0);
  const inAll = rows.reduce((a, r) => a + ml(r.totalIntakeMl), 0);
  const outAll = rows.reduce((a, r) => a + ml(r.totalOutputMl), 0);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await ipdService.recordFluidBalance(admission.id, { ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.toFixed(2)])), remarks });
      setF(ZERO);
      setRemarks('');
      load();
    } catch {
      setError('Could not save the entry.');
    } finally {
      setBusy(false);
    }
  };
  const box = ([k, l]: [string, string]) => (
    <HmsField key={k} label={`${l} (ml)`}><input type="number" min={0} style={NUM} value={f[k]} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} /></HmsField>
  );

  return (
    <Body>
      <div style={{ display: 'flex', gap: '18px', flexWrap: 'wrap' }}>
        <Muted>Recorded so far: in <b>{inAll} ml</b> · out <b>{outAll} ml</b> · balance <b>{signed(inAll - outAll)} ml</b></Muted>
      </div>
      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <SubHead>Intake</SubHead>
        <Grid min={120}>{INTAKE.map(box)}</Grid>
        <SubHead>Output</SubHead>
        <Grid min={120}>{OUTPUT.map(box)}</Grid>
        <HmsField label="Remarks"><input style={INPUT} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional" /></HmsField>
        <Muted>This entry: in {inNow} ml · out {outNow} ml · balance {signed(inNow - outNow)} ml</Muted>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        <Actions><HmsButton variant="primary" icon={Plus} submit disabled={busy}>{busy ? 'Saving…' : 'Record entry'}</HmsButton></Actions>
      </form>
      <SubHead>Entries ({rows.length})</SubHead>
      {rows.length === 0 ? <Muted>No entries yet.</Muted> : (
        <Table head={['Time', 'By', 'Oral', 'IV', 'In total', 'Urine', 'Drain', 'Out total', 'Balance', 'Remarks']} rows={rows.map((r) => [
          when(r.recordedAt), r.nurseName || '—', ml(r.intakeOralMl), ml(r.intakeIvMl), ml(r.totalIntakeMl), ml(r.outputUrineMl), ml(r.outputDrainMl),
          ml(r.totalOutputMl), signed(ml(r.netBalanceMl)), r.remarks || '—',
        ])} />
      )}
    </Body>
  );
};

/* ------------------------------------------------------------------ SBAR shift handover */

export const HandoverSection: React.FC<{ admission: Adm }> = ({ admission }) => {
  const [rows, setRows] = useState<InpatientShiftHandoverRecord[]>([]);
  const [shift, setShift] = useState('MORNING');
  const [s, setS] = useState(`Patient ${admission.patientName}, Bed ${admission.bedNumber}. Admitted for ${admission.admittingDiagnosis}.`);
  const [b, setB] = useState(`Admitting Consultant: ${admission.doctor}. Allergies: ${admission.patientAllergies?.join(', ') || 'NKDA'}. Diet: ${admission.dietCategory}.`);
  const [a, setA] = useState('');
  const [r, setR] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => { ipdService.getShiftHandovers({ admission_id: admission.id }).then(setRows).catch(() => setRows([])); }, [admission.id]);
  useEffect(load, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await ipdService.createShiftHandover({ admissionId: admission.id, shiftCode: shift, situation: s, background: b, assessment: a, recommendation: r });
      setA('');
      setR('');
      load();
    } catch {
      setError('Could not save the handover.');
    } finally {
      setBusy(false);
    }
  };
  const acknowledge = async (id: string) => {
    try { await ipdService.acknowledgeShiftHandover(id); load(); } catch { setError('Could not acknowledge the handover.'); }
  };
  const area = (label: string, v: string, set: (x: string) => void, ph?: string) => (
    <HmsField label={label}><textarea style={AREA} value={v} onChange={(e) => set(e.target.value)} placeholder={ph} required /></HmsField>
  );

  return (
    <Body>
      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <HmsField label="Shift"><Choice options={[['MORNING', 'Morning'], ['EVENING', 'Evening'], ['NIGHT', 'Night']]} value={shift} onChange={setShift} /></HmsField>
        <Grid min={260}>
          {area('S · Situation', s, setS)}
          {area('B · Background', b, setB)}
          {area('A · Assessment', a, setA, 'e.g. stable, pain 3/10, wound clean')}
          {area('R · Recommendation', r, setR, 'e.g. vitals 4-hourly, review drain output')}
        </Grid>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        <Actions><HmsButton variant="primary" icon={Plus} submit disabled={busy}>{busy ? 'Saving…' : 'Hand over'}</HmsButton></Actions>
      </form>
      <SubHead>Handovers ({rows.length})</SubHead>
      {rows.length === 0 ? <Muted>No handovers yet.</Muted> : (
        <Table head={['Date', 'Shift', 'From', 'Received', 'Assessment · recommendation']} rows={rows.map((h) => [
          h.shiftDate, String(h.shiftCode).toLowerCase(), h.outgoingNurseName || '—',
          h.acknowledgedAt ? `${h.incomingNurseName || 'Received'}`
            : <HmsButton key="ack" size="sm" variant="secondary" icon={Check} onClick={() => void acknowledge(h.id)}>Acknowledge</HmsButton>,
          `${h.assessment} · ${h.recommendation}`,
        ])} />
      )}
    </Body>
  );
};

/* ------------------------------------------------------------------ bed transfer */

type FreeBed = { id: string; bedNumber?: string; wardName?: string; dailyTariff?: string; daily_tariff?: string; bed_number?: string; ward_name?: string };

export const TransferSection: React.FC<{ admission: Adm; onTransferred: () => void }> = ({ admission, onTransferred }) => {
  const [beds, setBeds] = useState<FreeBed[]>([]);
  const [bedId, setBedId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  useEffect(() => {
    // a bed that is in no ward can't take a patient (the server refuses it), so it isn't offered
    ipdService.getAvailableBeds().then((all: FreeBed[]) => {
      const x = all.filter((b) => b.wardName || b.ward_name);
      setBeds(x);
      if (x.length) setBedId(x[0].id);
    }).catch(() => setBeds([]));
  }, [admission.id]);

  const bed = beds.find((x) => x.id === bedId);
  // a bed's rate comes from Billing's Tariff master; blank = Billing has not priced that bed type yet (null here)
  const rateOf = (v?: string | null) => (v === null || v === undefined || v === '' ? null : parseFloat(v));
  const tariff = (x?: FreeBed) => rateOf(x?.dailyTariff ?? x?.daily_tariff);
  const rateText = (r: number | null) => (r === null ? 'no price yet' : `₹${r.toLocaleString('en-IN')}/day`);
  const now = rateOf(admission.dailyTariff);
  const label = (x: FreeBed) => `${x.bedNumber || x.bed_number} · ${x.wardName || x.ward_name || ''} · ${rateText(tariff(x))}`;
  const next = bed ? tariff(bed) : null;

  const move = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bedId) return;
    setBusy(true);
    setError('');
    try {
      await ipdService.transferBed(admission.id, { toBedId: bedId, transferReason: reason });
      setDone(`Moved to ${bed ? (bed.bedNumber || bed.bed_number) : 'the new bed'}.`);
      onTransferred();
    } catch (err: unknown) {
      setError((err as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Could not complete the bed transfer.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Body>
      <Muted>Now in {admission.bedNumber} · {admission.wardName} · {rateText(now)}</Muted>
      {done && <HmsNotice tone="green">{done}</HmsNotice>}
      <form onSubmit={move} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <Grid min={260}>
          <HmsField label="Move to bed">
            <select style={INPUT} value={bedId} onChange={(e) => setBedId(e.target.value)}>
              {beds.length === 0 && <option value="">No free bed</option>}
              {beds.map((x) => <option key={x.id} value={x.id}>{label(x)}</option>)}
            </select>
          </HmsField>
          <HmsField label="Reason"><input style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} required /></HmsField>
        </Grid>
        {bed && now !== null && next !== null && next !== now && (
          <HmsNotice tone={next > now ? 'amber' : 'blue'}>
            Bed charge changes from ₹{now.toLocaleString('en-IN')} to ₹{next.toLocaleString('en-IN')} a day from the move.
          </HmsNotice>
        )}
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        <Actions><HmsButton variant="primary" icon={ArrowRightLeft} submit disabled={busy || !bedId}>{busy ? 'Moving…' : 'Transfer bed'}</HmsButton></Actions>
      </form>
    </Body>
  );
};
