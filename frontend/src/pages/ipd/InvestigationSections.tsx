// Investigation tasks of the IPD patient panel (HMS design, no pop-ups): lab & imaging orders, blood transfusion.
// Each sends exactly what its old pop-up sent (InpatientInvestigationModal, BloodTransfusionModal).
import React, { useCallback, useEffect, useState } from 'react';
import { AlertOctagon, Check, Droplet, Play, Send, X } from 'lucide-react';
import { INPUT, HmsBadge, HmsButton, HmsField, HmsNotice, HmsToggle } from '../../components/hms';
import { ipdService } from '../../services/ipdService';
import type { InpatientAdmissionRecord, InpatientBloodTransfusionRecord, InpatientInvestigationOrderRecord } from '../../services/ipdService';
import { Actions, AREA, Body, Choice, Grid, Muted, SubHead, Table } from './sectionParts';

type Adm = InpatientAdmissionRecord;
const when = (s?: string | null) => (s ? new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const pretty = (s?: string | null) => (s ? s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '—');
const apiError = (e: unknown, fallback: string) => (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;
const clock = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const Outcome: React.FC<{ error: string; done: string }> = ({ error, done }) => (
  <>{error && <HmsNotice tone="red">{error}</HmsNotice>}{done && <HmsNotice tone="green">{done}</HmsNotice>}</>
);
/** busy / error / done state and a runner that reloads after a successful call */
function useRunner(reload: () => void, onChanged: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const run = async (fn: () => Promise<unknown>, ok: string, fail: string) => {
    setBusy(true); setError(''); setDone('');
    try { await fn(); setDone(ok); reload(); onChanged(); return true; } catch (e) { setError(apiError(e, fail)); return false; } finally { setBusy(false); }
  };
  return { busy, error, done, setError, run };
}

/* ------------------------------------------------------------------ lab & imaging */

const INV_TONE: Record<string, 'blue' | 'amber' | 'green' | 'gray'> = { ORDERED: 'blue', SAMPLE_COLLECTED: 'amber', IN_ANALYSIS: 'amber', COMPLETED: 'green', CANCELLED: 'gray' };

export const InvestigationSection: React.FC<{ admission: Adm; onChanged: () => void }> = ({ admission, onChanged }) => {
  const [orders, setOrders] = useState<InpatientInvestigationOrderRecord[]>([]);
  const [catalog, setCatalog] = useState<{ id: string; testCode: string; name: string }[]>([]);
  const [studies, setStudies] = useState<{ id: string; code: string; name: string }[]>([]);
  const [type, setType] = useState('LAB');
  const [priority, setPriority] = useState('ROUTINE');
  const [portable, setPortable] = useState(false);
  const [test, setTest] = useState('');
  // strict catalogue: the test / study is picked from this hospital's Lab catalogue or Radiology catalogue (the server
  // refuses anything else too); typing only searches
  const [picked, setPicked] = useState<{ id: string; code: string; name: string } | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [indication, setIndication] = useState('');
  const [collectId, setCollectId] = useState<string | null>(null);
  const [wristband, setWristband] = useState(false);
  const [barcode, setBarcode] = useState('');
  const [criticalId, setCriticalId] = useState<string | null>(null);
  const [readBack, setReadBack] = useState(false);
  const [doctor, setDoctor] = useState('');
  const [reportId, setReportId] = useState<string | null>(null);
  const load = useCallback(() => { ipdService.getInvestigationOrders(admission.id).then(setOrders).catch(() => setOrders([])); }, [admission.id]);
  useEffect(load, [load]);
  useEffect(() => {
    ipdService.labCatalog().then(setCatalog).catch(() => setCatalog([]));
    ipdService.radiologyCatalog().then(setStudies).catch(() => setStudies([]));
  }, []);
  const { busy, error, done, setError, run } = useRunner(load, onChanged);

  const order = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!picked) { setError(type === 'LAB' ? 'Choose the test from the lab catalogue.' : 'Choose the study from the radiology catalogue.'); return; }
    const ok = await run(() => ipdService.createInvestigationOrder(admission.id, {
      orderType: type, priority, isBedsidePortable: portable, testName: picked.name,
      ...(type === 'LAB' ? { labTestId: picked.id, testCode: picked.code } : { studyId: picked.id, studyCode: picked.code }),
      clinicalIndication: indication.trim(),
    }), `${picked.name} ordered.`, 'Could not place the order.');
    if (ok) { setTest(''); setPicked(null); setIndication(''); setPortable(false); setPriority('ROUTINE'); }
  };
  const collect = async (o: InpatientInvestigationOrderRecord) => {
    if (!wristband) { setError("Scan or check the patient's wristband before taking the sample."); return; }
    const ok = await run(() => ipdService.collectInvestigationSample(o.id, { wristbandScannedVerified: true, sampleBarcode: barcode || o.sampleBarcode }),
      `Sample for ${o.testName} collected.`, 'Could not record the sample.');
    if (ok) { setCollectId(null); setWristband(false); setBarcode(''); }
  };
  const acknowledge = async (o: InpatientInvestigationOrderRecord) => {
    if (!readBack) { setError('Read the critical value back to the caller first.'); return; }
    if (!doctor.trim()) { setError('Name the doctor you informed.'); return; }
    const ok = await run(() => ipdService.acknowledgeCriticalInvestigationAlert(o.id, { criticalReadBackConfirmed: true, criticalDoctorNotified: doctor.trim() }),
      'Critical result acknowledged.', 'Could not acknowledge the critical result.');
    if (ok) { setCriticalId(null); setReadBack(false); setDoctor(''); }
  };

  const critical = orders.filter((o) => o.isCritical && !o.criticalAcknowledgedAt);
  const all = type === 'LAB' ? catalog.map((t) => ({ id: t.id, code: t.testCode, name: t.name }))
    : studies.map((t) => ({ id: t.id, code: t.code, name: t.name }));
  const q = test.trim().toLowerCase();
  const matches = (q ? all.filter((t) => t.name.toLowerCase().includes(q) || t.code.toLowerCase().includes(q)) : all).slice(0, 15);
  const pickTest = (t: { id: string; code: string; name: string }) => { setPicked(t); setTest(t.name); setListOpen(false); setError(''); };
  const collecting = orders.find((o) => o.id === collectId);
  const criticalOrder = orders.find((o) => o.id === criticalId);
  const report = orders.find((o) => o.id === reportId);

  return (
    <Body>
      {critical.length > 0 && (
        <HmsNotice tone="red">
          {critical.length} critical result{critical.length > 1 ? 's' : ''} not acknowledged: {critical.map((o) => o.testName).join(', ')}.
        </HmsNotice>
      )}
      <form onSubmit={order} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <Grid min={240}>
          <HmsField label="Type"><Choice options={[['LAB', 'Laboratory'], ['RADIOLOGY', 'Radiology / imaging']]} value={type} onChange={(v) => { setType(v); setTest(''); setPicked(null); setListOpen(false); }} /></HmsField>
          <HmsField label="Priority"><Choice options={[['ROUTINE', 'Routine'], ['URGENT', 'Urgent'], ['STAT_EMERGENCY', 'STAT']]} value={priority} onChange={setPriority} /></HmsField>
        </Grid>
        <Grid min={240}>
          <HmsField label="Test" required hint={picked ? `Code ${picked.code}` : `Type and pick from the ${type === 'LAB' ? 'lab' : 'radiology'} catalogue.`}>
            <div style={{ position: 'relative' }}>
              <input style={INPUT} value={test} autoComplete="off" placeholder={type === 'LAB' ? 'Search the lab catalogue, e.g. CBC' : 'Search the radiology catalogue, e.g. chest X-ray'}
                onFocus={() => { if (!picked) setListOpen(true); }}
                onChange={(e) => { setTest(e.target.value); setPicked(null); setListOpen(true); }} />
              {listOpen && !picked && (
                <div role="listbox" style={{ position: 'absolute', zIndex: 20, left: 0, right: 0, top: 'calc(100% + 4px)', background: '#fff',
                  border: '1px solid #d0d5dd', borderRadius: '8px', boxShadow: '0 8px 24px rgba(16,24,40,0.12)', maxHeight: '260px', overflowY: 'auto' }}>
                  {matches.length === 0
                    ? <div style={{ padding: '10px 12px', fontSize: '13px', color: '#b42318' }}>
                        {all.length === 0
                          ? `The ${type === 'LAB' ? 'lab' : 'radiology'} catalogue is empty. The ${type === 'LAB' ? 'Lab' : 'Radiology'} Admin adds tests first.`
                          : `Not in the ${type === 'LAB' ? 'lab' : 'radiology'} catalogue.`}
                      </div>
                    : matches.map((t) => (
                      <button key={t.id} type="button" role="option" aria-selected={false} onClick={() => pickTest(t)}
                        style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', border: 0, borderBottom: '1px solid #f2f4f7', background: 'transparent', cursor: 'pointer' }}>
                        <div style={{ fontSize: '13px', fontWeight: 600 }}>{t.name}</div>
                        <div style={{ fontSize: '12px', color: '#667085' }}>{t.code}</div>
                      </button>
                    ))}
                </div>
              )}
            </div>
          </HmsField>
          <HmsField label="Reason for the test"><input style={INPUT} value={indication} onChange={(e) => setIndication(e.target.value)} placeholder="Optional" /></HmsField>
        </Grid>
        <HmsToggle checked={portable} onChange={setPortable} label="At the bedside (patient can't be moved: bedside sample, portable X-ray or ultrasound)" showLabel />
        <Actions><HmsButton variant="primary" icon={Send} submit disabled={busy}>Place order</HmsButton></Actions>
      </form>

      <SubHead>Orders ({orders.length})</SubHead>
      {orders.length === 0 ? <Muted>No investigations yet.</Muted> : (
        <Table head={['Ordered', 'Test', 'Priority', 'Status', 'Result']} rows={orders.map((o) => [
          when(o.orderedAt), <span key="t">{o.testName}{o.isBedsidePortable ? ' · bedside' : ''}</span>, pretty(o.priority),
          <span key="s" style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <HmsBadge tone={o.isCritical ? 'red' : INV_TONE[o.status] || 'gray'}>{o.isCritical ? 'CRITICAL' : pretty(o.status)}</HmsBadge>
            {o.status === 'ORDERED' && o.orderType === 'LAB' && <HmsButton size="sm" variant={collectId === o.id ? 'primary' : 'secondary'} onClick={() => { setCollectId(collectId === o.id ? null : o.id); setCriticalId(null); setReportId(null); }}>Collect</HmsButton>}
            {o.isCritical && !o.criticalAcknowledgedAt && <HmsButton size="sm" variant={criticalId === o.id ? 'primary' : 'danger'} onClick={() => { setCriticalId(criticalId === o.id ? null : o.id); setCollectId(null); setReportId(null); }}>Acknowledge</HmsButton>}
            {o.status === 'COMPLETED' && <HmsButton size="sm" variant={reportId === o.id ? 'primary' : 'secondary'} onClick={() => { setReportId(reportId === o.id ? null : o.id); setCollectId(null); setCriticalId(null); }}>Report</HmsButton>}
          </span>,
          o.resultsSummary || (o.sampleCollectedAt ? `Sample ${when(o.sampleCollectedAt)}` : '—'),
        ])} />
      )}

      {collecting && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <SubHead>Collect sample · {collecting.testName}</SubHead>
          <Grid min={240}>
            <HmsField label="Wristband check">
              <div style={{ minHeight: '40px', display: 'flex', alignItems: 'center' }}>
                <HmsToggle checked={wristband} onChange={setWristband} label={`Wristband scanned: ${admission.patientName} · ${admission.uhid}`} showLabel />
              </div>
            </HmsField>
            <HmsField label="Sample barcode"><input style={INPUT} value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder={collecting.sampleBarcode || 'Scan or type'} /></HmsField>
          </Grid>
          <Actions>
            <HmsButton variant="secondary" icon={X} onClick={() => setCollectId(null)}>Cancel</HmsButton>
            <HmsButton variant="primary" icon={Check} onClick={() => void collect(collecting)} disabled={busy}>Sample collected</HmsButton>
          </Actions>
        </div>
      )}
      {criticalOrder && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <SubHead>Critical result · {criticalOrder.testName}</SubHead>
          {criticalOrder.criticalAlertDetails && <HmsNotice tone="red">{criticalOrder.criticalAlertDetails}</HmsNotice>}
          <Grid min={240}>
            <HmsField label="Read-back">
              <div style={{ minHeight: '40px', display: 'flex', alignItems: 'center' }}>
                <HmsToggle checked={readBack} onChange={setReadBack} label="I read the value back to the caller and it was confirmed" showLabel />
              </div>
            </HmsField>
            <HmsField label="Doctor informed" required><input style={INPUT} value={doctor} onChange={(e) => setDoctor(e.target.value)} placeholder="Name of the doctor told" /></HmsField>
          </Grid>
          <Actions>
            <HmsButton variant="secondary" icon={X} onClick={() => setCriticalId(null)}>Cancel</HmsButton>
            <HmsButton variant="primary" icon={Check} onClick={() => void acknowledge(criticalOrder)} disabled={busy}>Acknowledge</HmsButton>
          </Actions>
        </div>
      )}
      {report && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <SubHead>Report · {report.testName}</SubHead>
          <Muted>Signed {when(report.reportSignedAt)}{report.reportSignedByName ? ` by ${report.reportSignedByName}` : ''}</Muted>
          <div style={{ fontSize: '14px' }}>{report.resultsSummary || 'No summary.'}</div>
          {report.radiologistPathologistRemarks && <Muted>Remarks: {report.radiologistPathologistRemarks}</Muted>}
          {report.findingsJson && Object.keys(report.findingsJson).length > 0 && (
            <Table head={['Finding', 'Value']} rows={Object.entries(report.findingsJson).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)])} />
          )}
        </div>
      )}
      <Outcome error={error} done={done} />
    </Body>
  );
};

/* ------------------------------------------------------------------ blood transfusion */

type Vit = { temp: string; pulse: string; bp: string; rr: string; spo2: string };
const VIT_FIELDS: [keyof Vit, string][] = [['temp', 'Temp (°F)'], ['pulse', 'Pulse'], ['bp', 'BP'], ['rr', 'Resp. rate'], ['spo2', 'SpO₂ (%)']];
const COMPONENTS: [string, string][] = [['PRBC', 'Packed red cells (PRBC)'], ['FFP', 'Fresh frozen plasma (FFP)'], ['PLATELETS', 'Platelets (RDP / SDP)'],
  ['CRYOPRECIPITATE', 'Cryoprecipitate'], ['WHOLE_BLOOD', 'Whole blood']];
const REACTIONS: [string, string][] = [['FEBRILE_NON_HEMOLYTIC', 'Febrile (fever, rigors)'], ['ALLERGIC_URTICARIAL', 'Allergic (hives, rash)'],
  ['ACUTE_HEMOLYTIC', 'Acute haemolytic (back pain, dark urine, low BP)'], ['ANAPHYLACTIC', 'Anaphylaxis (wheeze, stridor, collapse)'],
  ['TRALI', 'TRALI (acute lung injury)'], ['TACO', 'TACO (fluid overload)'], ['SEPTIC_BACTERIAL', 'Bacterial contamination / sepsis']];
const TX_TONE: Record<string, 'blue' | 'amber' | 'green' | 'red' | 'gray'> = { ORDERED: 'blue', CROSS_MATCHED: 'blue', IN_TRANSFUSION: 'amber', COMPLETED: 'green', STOPPED_REACTION: 'red', CANCELLED: 'gray' };

// readings start blank: the nurse enters what was measured (gap §30.6 follow-up, 9 Dec 2026)
const NO_VIT: Vit = { temp: '', pulse: '', bp: '', rr: '', spo2: '' };

const Vitals: React.FC<{ v: Vit; set: (v: Vit) => void }> = ({ v, set }) => (
  <Grid cols="repeat(5, minmax(0, 1fr))">
    {VIT_FIELDS.map(([k, l]) => <HmsField key={k} label={l}><input style={{ ...INPUT, textAlign: 'center' }} value={v[k]} onChange={(e) => set({ ...v, [k]: e.target.value })} /></HmsField>)}
  </Grid>
);

export const TransfusionSection: React.FC<{ admission: Adm; onChanged: () => void }> = ({ admission, onChanged }) => {
  const [rows, setRows] = useState<InpatientBloodTransfusionRecord[]>([]);
  const [component, setComponent] = useState('PRBC');
  const [units, setUnits] = useState(1);
  const [indication, setIndication] = useState('');
  const [startId, setStartId] = useState<string | null>(null);
  const [bag, setBag] = useState('');
  const [donorGroup, setDonorGroup] = useState('');
  const [xm, setXm] = useState('');
  const [twoNurse, setTwoNurse] = useState(false);
  // the second nurse is chosen from the IPD ward's nurses; the server records exactly that nurse
  const [witness, setWitness] = useState('');
  const [wardNurses, setWardNurses] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => { ipdService.getIpdNurses().then(setWardNurses).catch(() => setWardNurses([])); }, []);
  const [base, setBase] = useState<Vit>(NO_VIT);
  const [watchId, setWatchId] = useState<string | null>(null);
  const [vType, setVType] = useState<'15MIN' | 'HOURLY'>('15MIN');
  const [mon, setMon] = useState<Vit>(NO_VIT);
  const [signs, setSigns] = useState('');
  const [post, setPost] = useState<Vit>(NO_VIT);
  const [stopping, setStopping] = useState(false);
  const [reaction, setReaction] = useState('FEBRILE_NON_HEMOLYTIC');
  const [symptoms, setSymptoms] = useState('');
  const [actions, setActions] = useState('');
  const [bbNotified, setBbNotified] = useState(false);
  const [unitReturned, setUnitReturned] = useState(false);
  const load = useCallback(() => { ipdService.getBloodTransfusions(admission.id).then(setRows).catch(() => setRows([])); }, [admission.id]);
  useEffect(load, [load]);
  const { busy, error, done, setError, run } = useRunner(load, onChanged);

  const request = () => run(() => ipdService.createBloodTransfusion(admission.id, { bloodComponent: component, unitsRequested: units, clinicalIndication: indication }),
    `${units} unit(s) of ${component} requested.`, 'Could not request the blood.');
  const start = async (t: InpatientBloodTransfusionRecord) => {
    if (!bag.trim()) { setError('Enter the bag serial number.'); return; }
    if (!twoNurse) { setError('Two nurses must check the bag and the patient at the bedside first.'); return; }
    if (!witness) { setError('Choose the second nurse who checked the bag and the patient with you.'); return; }
    const ok = await run(() => ipdService.verifyAndStartBloodTransfusion(t.id, {
      bagSerialNumber: bag.trim(), donorBloodGroup: donorGroup.trim() || admission.patientBloodGroup || '', patientBloodGroup: admission.patientBloodGroup || '',
      crossMatchReference: xm.trim(), dualVerificationConfirmed: true, nurseWitnessId: witness, baselineVitalsJson: { ...base, time: clock() },
    }), 'Checked by two nurses; transfusion started.', 'Could not start the transfusion.');
    if (ok) { setStartId(null); setTwoNurse(false); setWitness(''); setBag(''); setXm(''); setBase(NO_VIT); setWatchId(t.id); }
  };
  const logVitals = async (t: InpatientBloodTransfusionRecord) => {
    const ok = await run(() => ipdService.logBloodTransfusionVitals(t.id, { vitalsType: vType, vitals: { ...mon, reactionSigns: signs, time: clock() } }),
      `${vType === '15MIN' ? '15-minute' : 'Hourly'} vitals recorded.`, 'Could not record the vitals.');
    if (ok) { setMon(NO_VIT); setSigns(''); }
  };
  const emergencyStop = async (t: InpatientBloodTransfusionRecord) => {
    const ok = await run(() => ipdService.stopBloodTransfusionReaction(t.id, { reactionType: reaction, reactionSymptoms: symptoms, emergencyInterventions: actions,
      bloodBankNotified: bbNotified, unitReturned }), 'Transfusion stopped and the reaction recorded.', 'Could not stop the transfusion.');
    if (ok) setStopping(false);
  };
  const complete = (t: InpatientBloodTransfusionRecord) => run(() => ipdService.completeBloodTransfusion(t.id, { postVitals: { ...post, time: clock() } }),
    'Transfusion completed.', 'Could not complete the transfusion.');

  const starting = rows.find((t) => t.id === startId);
  const watching = rows.find((t) => t.id === watchId && t.status === 'IN_TRANSFUSION');

  return (
    <Body>
      <Muted>Patient blood group: {admission.patientBloodGroup || 'not recorded'}</Muted>
      <SubHead>Request blood</SubHead>
      <Grid cols="minmax(0, 2fr) minmax(0, 1fr) minmax(0, 3fr)">
        <HmsField label="Component"><select style={INPUT} value={component} onChange={(e) => setComponent(e.target.value)}>{COMPONENTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></HmsField>
        <HmsField label="Units"><input type="number" min={1} style={INPUT} value={units} onChange={(e) => setUnits(Number(e.target.value))} /></HmsField>
        <HmsField label="Reason"><input style={INPUT} value={indication} onChange={(e) => setIndication(e.target.value)} /></HmsField>
      </Grid>
      <Actions><HmsButton variant="primary" icon={Droplet} onClick={() => void request()} disabled={busy}>Request blood</HmsButton></Actions>

      <SubHead>Transfusions ({rows.length})</SubHead>
      {rows.length === 0 ? <Muted>None yet.</Muted> : (
        <Table head={['Number', 'Component', 'Units', 'Status', 'Bag · started']} rows={rows.map((t) => [
          t.transfusionNumber, pretty(t.bloodComponent), t.unitsRequested,
          <span key="s" style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <HmsBadge tone={TX_TONE[t.status] || 'gray'}>{pretty(t.status)}</HmsBadge>
            {(t.status === 'ORDERED' || t.status === 'CROSS_MATCHED') && <HmsButton size="sm" variant={startId === t.id ? 'primary' : 'secondary'} icon={Play}
              onClick={() => { setStartId(startId === t.id ? null : t.id); setWatchId(null); }}>Check & start</HmsButton>}
            {t.status === 'IN_TRANSFUSION' && <HmsButton size="sm" variant={watchId === t.id ? 'primary' : 'secondary'}
              onClick={() => { setWatchId(watchId === t.id ? null : t.id); setStartId(null); setStopping(false); }}>Monitor</HmsButton>}
          </span>,
          t.bagSerialNumber ? `${t.bagSerialNumber} · ${when(t.startedAt)}` : t.reactionObserved ? `Reaction: ${pretty(t.reactionType)}` : '—',
        ])} />
      )}

      {starting && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <SubHead>Check at the bedside and start · {starting.transfusionNumber}</SubHead>
          <Grid min={180}>
            <HmsField label="Bag serial number" required><input style={INPUT} value={bag} onChange={(e) => setBag(e.target.value)} /></HmsField>
            <HmsField label="Donor blood group"><input style={INPUT} value={donorGroup} onChange={(e) => setDonorGroup(e.target.value)} placeholder={admission.patientBloodGroup || 'e.g. B+'} /></HmsField>
            <HmsField label="Cross-match reference"><input style={INPUT} value={xm} onChange={(e) => setXm(e.target.value)} placeholder="from the blood bank slip" /></HmsField>
            <HmsField label="Second nurse" required><select style={INPUT} value={witness} onChange={(e) => setWitness(e.target.value)}>
              <option value="">{wardNurses.length ? 'Choose the nurse who checked with you' : 'No other IPD nurse found'}</option>
              {wardNurses.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
            </select></HmsField>
          </Grid>
          <Muted>Baseline vitals</Muted>
          <Vitals v={base} set={setBase} />
          <HmsToggle checked={twoNurse} onChange={setTwoNurse} label="Two nurses checked the bag, the blood group and the patient's wristband together" showLabel />
          <Actions>
            <HmsButton variant="secondary" icon={X} onClick={() => setStartId(null)}>Cancel</HmsButton>
            <HmsButton variant="primary" icon={Play} onClick={() => void start(starting)} disabled={busy}>Start transfusion</HmsButton>
          </Actions>
        </div>
      )}

      {watching && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <SubHead>Monitor · {watching.transfusionNumber} · started {when(watching.startedAt)}</SubHead>
          <Grid min={240}>
            <HmsField label="Reading"><Choice options={[['15MIN', 'At 15 minutes'], ['HOURLY', 'Hourly']]} value={vType} onChange={(v) => setVType(v as '15MIN' | 'HOURLY')} /></HmsField>
            <HmsField label="Signs of reaction"><input style={INPUT} value={signs} onChange={(e) => setSigns(e.target.value)} /></HmsField>
          </Grid>
          <Vitals v={mon} set={setMon} />
          <Actions><HmsButton variant="secondary" icon={Check} onClick={() => void logVitals(watching)} disabled={busy}>Record vitals</HmsButton></Actions>

          {!stopping ? (
            <>
              <Muted>When the bag is finished: vitals after the transfusion</Muted>
              <Vitals v={post} set={setPost} />
              <Actions>
                <HmsButton variant="danger" icon={AlertOctagon} onClick={() => setStopping(true)}>Reaction: stop now</HmsButton>
                <HmsButton variant="primary" icon={Check} onClick={() => void complete(watching)} disabled={busy}>Transfusion complete</HmsButton>
              </Actions>
            </>
          ) : (
            <>
              <HmsNotice tone="red">Stop the transfusion now. Keep the line open with saline and call the doctor.</HmsNotice>
              <HmsField label="Reaction"><select style={INPUT} value={reaction} onChange={(e) => setReaction(e.target.value)}>{REACTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></HmsField>
              <Grid min={260}>
                <HmsField label="Symptoms"><textarea style={AREA} value={symptoms} onChange={(e) => setSymptoms(e.target.value)} /></HmsField>
                <HmsField label="What was done"><textarea style={AREA} value={actions} onChange={(e) => setActions(e.target.value)} /></HmsField>
              </Grid>
              <HmsToggle checked={bbNotified} onChange={setBbNotified} label="Blood bank told about the reaction" showLabel />
              <HmsToggle checked={unitReturned} onChange={setUnitReturned} label="Bag and line sent back to the blood bank for testing" showLabel />
              <Actions>
                <HmsButton variant="secondary" icon={X} onClick={() => setStopping(false)}>Cancel</HmsButton>
                <HmsButton variant="danger" icon={AlertOctagon} onClick={() => void emergencyStop(watching)} disabled={busy}>Stop transfusion</HmsButton>
              </Actions>
            </>
          )}
        </div>
      )}
      <Outcome error={error} done={done} />
    </Body>
  );
};
