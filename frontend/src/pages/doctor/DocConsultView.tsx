// Doctor — consultation (design bible §15: three columns). Left: the patient — nurse vitals with NEWS2, allergies,
// conditions, medicines, past visits. Centre: complaint, examination, diagnosis (ICD-10), prescription from the
// pharmacy formulary with stock and allergy checks, investigations, advice, follow-up and referral. Right: alerts,
// this patient's lab reports, outside documents and previous prescriptions. The draft is kept per token, so the
// doctor can send a patient for tests and finish later.
import { moduleOn } from '../../components/onboarding/useHospitalBrand';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ReportsHistory, ResultsWaiting } from '../../components/opd/ResultsWaiting';
import { PatientHistory } from '../../components/opd/PatientHistory';
import { createPortal } from 'react-dom';
import { Megaphone, Save, FlaskConical, Send, CheckCircle2, Trash2, Plus, Repeat, AlertTriangle, ShieldCheck, Search, Eye, Play, ExternalLink } from 'lucide-react';
import { HmsBadge, HmsButton, HmsSection, HmsRow, HmsNotice, HmsEmpty, HmsField, HmsModal, HmsToggle, INPUT, TEXTAREA, HMS, PANEL, initialsOf, HmsPatientStrip, HmsStatusPill } from '../../components/hms';
import type { HmsState } from '../../components/hms/HmsParts';
import { T } from '../../styles/tokens';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { patientJourneyService, PatientDocument, SharedLabOrder, SharedPrescription, SharedQueueToken } from '../../services/patientJourneyService';
import { OpdRecords, openDocumentFile } from '../../services/opdRecords';
import { usePatientPrescriptions } from '../../services/usePatientPrescriptions';
import { saveError } from '../../services/patientSyncBody';
import { OpdApi } from '../../services/opdService';
import { opdActions } from '../../services/opdActions';
import { pharmacyInventoryService, AllergyEvaluationResponse, MedicineItem } from '../../services/pharmacyInventoryService';
import { LabApi, labApiMode } from '../../services/labService';
import { radiologyOrders, serverMessage as radMessage } from '../../services/radiologyService';
import { edError, emergencyService } from '../../services/emergencyService';
import type { RadCatalogueItem } from '../../services/radiologyService';
import { MONO, tokenLabel, fmtDate, sameDoctor } from '../reception/receptionData';
import { NEWS_BAND, bandOfScore, categoryOf, clock } from '../nurse/nurseData';
import { Choice } from '../nurse/NurseModals';
import { isCalledIn, isInChamber } from '../assistant/assistantData';
import { DoctorActions, DoctorData, ConsultDraft, RxLine, emptyDraft, newRxLine, linesFrom, FREQUENCIES, TIMINGS, RADIOLOGY, DEPARTMENTS, ICD10, addDays, localAllergyHit } from './doctorData';

export interface DocConsultViewProps {
  data: DoctorData;
  act: DoctorActions;
  initialSelect?: string;
  /** F18 (15 Dec 2026): 'assistant' when the doctor's assistant writes it (new look); only the doctor signs and closes */
  writer?: 'doctor' | 'assistant';
}

const COL: React.CSSProperties = { ...PANEL, padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0, alignSelf: 'start', position: 'sticky', top: '76px', maxHeight: 'calc(100vh - 100px)', overflowY: 'auto' };
const EXAM = ['General: conscious, oriented, afebrile', 'CVS: S1 S2 heard, no murmur', 'RS: bilateral air entry equal, no added sounds', 'P/A: soft, non-tender, no organomegaly', 'CNS: no focal deficit', 'Throat: congested'];
const SMALL: React.CSSProperties = { ...INPUT, height: '36px', fontSize: '13px', padding: '0 8px' };

const CritAckModal: React.FC<{ order: SharedLabOrder; doctor: string; onClose: () => void; onDone: () => void }> = ({ order, doctor, onClose, onDone }) => {
  const [note, setNote] = useState('');
  const [ok, setOk] = useState(false);
  return (
    <HmsModal
      title={`Acknowledge critical result · ${order.testName}`}
      description={`${order.patientName} · ${order.orderNo}. Recorded in the lab's audit trail.`}
      onClose={onClose}
      footer={
        <>
          <HmsButton onClick={onClose}>Cancel</HmsButton>
          <HmsButton variant="primary" icon={ShieldCheck} disabled={!ok || note.trim().length < 5} onClick={() => { patientJourneyService.acknowledgeCriticalLabOrder(order.id, doctor, note.trim()); onDone(); }}>
            Acknowledge
          </HmsButton>
        </>
      }
    >
      <HmsNotice tone="red">{order.parameters.filter((p) => p.isCritical).map((p) => `${p.paramName} ${p.observedValue} ${p.unit}`.trim()).join(' · ') || 'Critical flag set by the lab'}</HmsNotice>
      <HmsField label="Action taken" htmlFor="ack-note" required>
        <input id="ack-note" style={INPUT} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Patient recalled, potassium replacement started" />
      </HmsField>
      <HmsToggle checked={ok} onChange={setOk} label="I have reviewed the critical value" showLabel />
    </HmsModal>
  );
};

/** Formulary search against the pharmacy server (with stock); free text when offline. */
type RxPick = { byGeneric?: boolean; strength?: string };
/** Matches grouped by generic name + strength + form (12 Nov 2026): the doctor prescribes the generic (the pharmacist
 *  gives a brand in stock) or one brand. Items without a generic name or strength stay on their own. */
const groupHits = (hits: MedicineItem[]) => {
  const groups: { key: string; generic: string; strength: string; form: string; items: MedicineItem[] }[] = [];
  const single: MedicineItem[] = [];
  hits.forEach((m) => {
    if (!m.generic_name || !m.strength) { single.push(m); return; }
    const key = `${m.generic_name.toLowerCase()}|${m.strength.toLowerCase()}|${m.category}`;
    const g = groups.find((x) => x.key === key);
    if (g) g.items.push(m);
    else groups.push({ key, generic: m.generic_name, strength: m.strength, form: (m.category || '').toLowerCase(), items: [m] });
  });
  return { groups, single };
};

const MedicineSearch: React.FC<{ onAdd: (name: string, generic?: string, inStock?: boolean | null, pick?: RxPick) => void }> = ({ onAdd }) => {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<MedicineItem[]>([]);
  const medBox = useRef<HTMLInputElement>(null);
  const online = labApiMode();
  useEffect(() => {
    if (!online || q.trim().length < 2) return;
    let live = true;
    const t = window.setTimeout(() => {
      pharmacyInventoryService
        .getMedicines('all', q.trim())
        .then((r) => live && setHits((r || []).filter((m) => !m.is_archived).slice(0, 8)))
        .catch(() => live && setHits([]));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q, online]);
  const add = (name: string, generic?: string, inStock?: boolean | null, pick?: RxPick) => {
    onAdd(name, generic, inStock, pick);
    setQ('');
    setHits([]);
  };
  return (
    <div style={{ position: 'relative' }}>
      <div style={{ display: 'flex', gap: '8px' }}>
        <div style={{ position: 'relative', flex: 1 }}>
          <Search size={16} color={HMS.primary} style={{ position: 'absolute', left: '12px', top: '12px' }} />
          <input
            ref={medBox}
            aria-label="Search medicine"
            style={{ ...INPUT, paddingLeft: '36px' }}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              if (e.target.value.trim().length < 2) setHits([]);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && q.trim()) {
                e.preventDefault();
                if (hits[0]) add(hits[0].name, hits[0].generic_name || undefined, hits[0].available_stock > 0);
                else add(q.trim(), undefined, null);
              }
            }}
            placeholder={online ? 'Search the pharmacy formulary (name or generic)…' : 'Type a medicine name and press Enter'}
          />
        </div>
        <HmsButton icon={Plus} disabled={!q.trim()} onClick={() => add(q.trim(), undefined, null)}>
          Add
        </HmsButton>
      </div>
      <FloatingList anchor={medBox} show={hits.length > 0} role="listbox" aria-label="Formulary matches" style={{ background: '#ffffff', border: `1px solid ${HMS.border}`, borderRadius: '10px', boxShadow: '0 10px 20px rgba(0,0,0,0.08)', overflow: 'hidden' }}>
          {(() => {
            const { groups, single } = groupHits(hits);
            const row: React.CSSProperties = { display: 'flex', width: '100%', justifyContent: 'space-between', gap: '8px', padding: '10px 12px', border: 'none', borderBottom: `1px solid ${HMS.divider}`, background: '#ffffff', cursor: 'pointer', textAlign: 'left', fontSize: '14px' };
            const stockBadge = (n: number) => (n > 0 ? <HmsBadge tone="green">In stock {n}</HmsBadge> : <HmsBadge tone="red">Out of stock</HmsBadge>);
            const brandRow = (m: MedicineItem, indent: boolean) => (
              <button key={m.id} type="button" role="option" aria-selected={false} onClick={() => add(m.name, m.generic_name || undefined, m.available_stock > 0, { strength: m.strength || undefined })}
                style={{ ...row, paddingLeft: indent ? '28px' : '12px' }}>
                <span>
                  <strong>{m.brand || m.name}</strong>
                  {m.brand && m.brand !== m.name ? <span style={{ color: HMS.textSecondary }}> · {m.name}</span> : null}
                  {!indent && m.generic_name ? <span style={{ color: HMS.textSecondary }}> · {m.generic_name}</span> : null}
                  {m.manufacturer ? <span style={{ color: HMS.textSecondary }}> · {m.manufacturer}</span> : null}
                </span>
                {stockBadge(m.available_stock)}
              </button>
            );
            return (
              <>
                {groups.map((g) => {
                  const label = `${g.generic} ${g.strength}${g.form ? ` ${g.form}` : ''}`;
                  const total = g.items.reduce((s, m) => s + (m.available_stock || 0), 0);
                  return (
                    <React.Fragment key={g.key}>
                      <button type="button" role="option" aria-selected={false} onClick={() => add(label, g.generic, total > 0, { byGeneric: true, strength: g.strength })}
                        style={{ ...row, background: HMS.primaryTint }}>
                        <span><strong>{label}</strong> <span style={{ color: HMS.textSecondary }}>· by generic name · {g.items.length} brand{g.items.length === 1 ? '' : 's'}, pharmacist picks one in stock</span></span>
                        {stockBadge(total)}
                      </button>
                      {g.items.map((m) => brandRow(m, true))}
                    </React.Fragment>
                  );
                })}
                {single.map((m) => brandRow(m, false))}
              </>
            );
          })()}
        </FloatingList>
    </div>
  );
};

export const DocConsultView: React.FC<DocConsultViewProps> = ({ data, act, initialSelect, writer = 'doctor' }) => {
  const closed = ['COMPLETED', 'NO_SHOW', 'CANCELLED'];
  const t = (initialSelect ? data.mine.find((x) => String(x.token) === initialSelect && !closed.includes(x.status)) : undefined) || data.mine.find((x) => isInChamber(x) || isCalledIn(x)) || null;
  if (!t)
    return (
      <div style={{ ...PANEL, padding: '32px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px' }}>
        <HmsEmpty>No patient in the consultation room. Call the next patient from the queue.</HmsEmpty>
        <div style={{ display: 'flex', gap: '10px' }}>
          <HmsButton icon={Megaphone} onClick={() => act.goTo('queue')}>
            Open queue
          </HmsButton>
        </div>
      </div>
    );
  return <ConsultForm key={t.id} t={t} data={data} act={act} writer={writer} />;
};

const ConsultForm: React.FC<{ t: SharedQueueToken; data: DoctorData; act: DoctorActions; writer: 'doctor' | 'assistant' }> = ({ t, data, act, writer }) => {
  const doctor = data.doctor!;
  const [d, setD] = useState<ConsultDraft>(() => patientJourneyService.getConsultDraft<ConsultDraft>(t.id) || emptyDraft(t));
  const [dirty, setDirty] = useState(false);
  const [labQ, setLabQ] = useState('');
  const labBox = useRef<HTMLInputElement>(null);
  const [check, setCheck] = useState<AllergyEvaluationResponse | null>(null);
  const [override, setOverride] = useState(false);
  const [ack, setAck] = useState<SharedLabOrder | null>(null);
  // OPD → ED (emergency plan phase 4): the patient appears on the ED board with this reason as the complaint
  const sendToEmergency = async () => {
    const reason = window.prompt(`Send ${t.patient} to Emergency. Reason:`, d.complaint || '');
    if (!reason || !reason.trim()) return;
    try {
      const v = await emergencyService.transferFromOpd({ uhid: t.uhid, reason: reason.trim(), token: t.token });
      act.notify(`${t.patient} sent to Emergency (${v.edNumber})`);
    } catch (e) { act.notify(edError(e, 'Emergency could not take the patient.'), 'error'); }
  };
  const [busy, setBusy] = useState(false);
  // F18: the draft this screen last sent (to tell its own save from the other person's), and their newer version
  const [lastSent, setLastSent] = useState<string | null>(null);
  const [theirs, setTheirs] = useState<{ draft: ConsultDraft; by: string; at: string } | null>(null);
  const set = <K extends keyof ConsultDraft>(k: K, v: ConsultDraft[K]) => {
    setD((p) => ({ ...p, [k]: v }));
    setDirty(true);
  };
  const setLine = (key: string, patch: Partial<RxLine>) => set('rx', d.rx.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const allergies = useMemo(() => (t.assessment?.allergies?.length ? t.assessment.allergies : t.allergies) || [], [t.assessment, t.allergies]);
  const conditions = t.assessment?.medicalHistory?.length ? t.assessment.medicalHistory : t.chronicConditions || [];
  const meds = t.assessment?.currentMedications?.length ? t.assessment.currentMedications : t.currentMedications || [];
  // this patient's prescriptions from every day, from the server (Job A Task 6); today's stay live in data.prescriptions
  const rxHistory = usePatientPrescriptions(t.uhid, data.prescriptions);
  const rxFailed = rxHistory.failed;
  const pastRx = rxHistory.list.filter((r) => r.tokenId !== t.id);
  const labs = data.labOrders.filter((o) => o.uhid === t.uhid && !o.cancelled);
  const allLabsForPatient = patientJourneyService.getLabOrders().filter((o) => o.uhid === t.uhid);
  // this patient's outside reports, however old (the desk's list covers recent ones only)
  const [patientDocs, setPatientDocs] = useState<PatientDocument[] | null>(null);
  useEffect(() => {
    let live = true;
    OpdRecords.documentsFor(t.uhid).then((x) => live && setPatientDocs(x), () => live && setPatientDocs(null));
    return () => {
      live = false;
    };
  }, [t.uhid, data.documents]);
  const docs = patientDocs ?? data.documents.filter((x) => x.uhid === t.uhid);
  const [seenBusy, setSeenBusy] = useState('');
  const markSeen = async (x: PatientDocument) => {
    setSeenBusy(x.id);
    try {
      await OpdRecords.markDocumentShown(x.id);
      data.reload();
    } catch (err) {
      act.notify(saveError(err, 'report'), 'error');
    } finally {
      setSeenBusy('');
    }
  };
  const band = bandOfScore(t.vitals?.news2);
  const critOpen = allLabsForPatient.filter((o) => o.stage === 'REPORT_GENERATED' && o.isFlaggedCritical && !o.criticalAcknowledged);
  const pendingLabs = labs.filter((o) => o.stage !== 'REPORT_GENERATED');

  // Server allergy check of the prescription (the pharmacy matches the patient's recorded allergies)
  const names = d.rx.map((l) => l.medicineName.trim()).filter(Boolean).join('|');
  useEffect(() => {
    if (!labApiMode() || !names) return;
    let live = true;
    const tm = window.setTimeout(() => {
      pharmacyInventoryService
        .checkAllergies(t.uhid, names.split('|').map((name) => ({ name })))
        .then((r) => live && setCheck(r))
        .catch(() => live && setCheck(null));
    }, 400);
    return () => {
      live = false;
      window.clearTimeout(tm);
    };
  }, [names, t.uhid]);
  const liveCheck = names ? check : null;
  const conflicts = useMemo(() => {
    const out = new Map<string, string>();
    d.rx.forEach((l) => {
      const local = localAllergyHit(allergies, l);
      if (local) out.set(l.key, `Allergy recorded: ${local}`);
      const srv = liveCheck?.medications.find((m) => m.medicine_name.toLowerCase() === l.medicineName.toLowerCase() && m.has_allergy_conflict);
      if (srv) out.set(l.key, `Pharmacy allergy check: conflicts with ${liveCheck?.patient_allergies.join(', ') || 'recorded allergy'}`);
    });
    return out;
  }, [d.rx, allergies, liveCheck]);

  const labSection = useMemo(() => new Map(labApiMode() ? LabApi.catalog().map((c) => [c.name, c.section] as const) : []), []);
  const catalog = useMemo(() => {
    const live = labApiMode() ? LabApi.catalog().filter((c) => c.status === 'Active').map((c) => c.name) : [];
    return live.length ? live : Object.values(patientJourneyService.getLabTariffs()).map((t) => t.testName);   // D7: keyed by code when signed in
  }, []);
  const labHits = labQ.trim() ? catalog.filter((n) => n.toLowerCase().includes(labQ.trim().toLowerCase()) && !d.labTests.includes(n)).slice(0, 8) : [];

  const saveDraft = (msg = true) => {
    setLastSent(JSON.stringify(d));
    setTheirs(null);
    void opdActions.saveDraft(t, d);
    setDirty(false);
    if (msg) act.notify(`Draft saved for ${t.patient}`);
  };
  // F18: the assistant hands the draft to the doctor, who checks it, then signs and closes it
  const sendToDoctor = async () => {
    setBusy(true);
    setLastSent(JSON.stringify(d));
    setTheirs(null);
    const ok = await opdActions.saveDraft(t, d, { readyForSign: true });
    setBusy(false);
    if (!ok) return;
    setDirty(false);
    act.notify(`${t.patient}: sent to ${doctor.name} to sign`);
    act.goTo('queue');
  };

  const sendOrders = (radiologyOnly = false) => {
    const onServer = new Set((radCatalogue || []).map((r) => r.name));
    const all = [...(radiologyOnly ? [] : d.labTests.map((n) => ({ n, radio: false }))), ...d.radiology.filter((n) => !onServer.has(n)).map((n) => ({ n, radio: true }))];
    all.forEach(({ n, radio }, i) => {
      const order = patientJourneyService.addLabOrder(
        {
          id: `lab-${new Date().getTime()}-${i}`,
          orderNo: `${radio ? 'RAD' : 'LAB'}-${new Date().getTime().toString().slice(-8)}-${i}`,
          patientName: t.patient,
          uhid: t.uhid,
          age: t.age,
          gender: t.gender,
          testName: n,
          category: radio ? 'Radiology' : 'Laboratory',
          sampleType: radio ? 'Imaging' : '',
          container: '',
          doctor: doctor.name,
          barcode: '',
          priority: d.orderPriority,
          stage: 'ORDERED',
          price: patientJourneyService.getLabTestPrice(n, d.orderPriority === 'STAT'),
          isFlaggedAbnormal: false,
          parameters: [],
        },
        { location: `OPD ${doctor.room?.roomNumber || t.room}`.trim(), clinicalNotes: [d.diagnosis, d.complaint].filter(Boolean).join(' — ') || undefined },
      );
      // Signed in, Billing stages lab charges when the server creates the order; no browser invoice is kept (Task 6)
      if (!labApiMode()) patientJourneyService.appendLabOrderToBilling(order);
    });
    return all.length;
  };

  const lineOk = (l: RxLine) => l.medicineName.trim() && l.frequency && Number(l.durationDays) > 0;
  const problems = [
    !d.diagnosis.trim() && 'a diagnosis',
    d.rx.some((l) => !lineOk(l)) && 'frequency and days for every medicine',
    conflicts.size > 0 && !override && 'confirmation of the allergy warning',
    !!d.referTo && d.referReason.trim().length < 5 && 'a reason for the referral',
    !!d.admit && (d.admitReason || '').trim().length < 5 && 'a reason for admission',
  ].filter(Boolean) as string[];

  const [confirmTests, setConfirmTests] = useState(false);
  // Signed in, imaging is ordered from Radiology's own catalogue (charged through Billing); ECG / echo stay local
  const [radCatalogue, setRadCatalogue] = useState<RadCatalogueItem[] | null>(null);
  useEffect(() => { if (opdActions.server() && moduleOn('RADIOLOGY')) radiologyOrders.catalogue().then(setRadCatalogue).catch(() => setRadCatalogue(null)); }, []);
  // client onboarding: without Radiology in the plan only ECG / echo (done in OPD) are offered, never a demo list of scans
  const imagingChoices = !moduleOn('RADIOLOGY') ? RADIOLOGY.filter((r) => /ECG|Echo/i.test(r))
    : radCatalogue ? [...radCatalogue.map((r) => r.name), ...RADIOLOGY.filter((r) => /ECG|Echo/i.test(r))] : RADIOLOGY;
  const serverStudies = () => (radCatalogue || []).filter((r) => d.radiology.includes(r.name));
  /** Where an order goes: the lab section, Radiology (modality), or nowhere beyond this screen (imaging not on the server) */
  const destinationOf = (name: string, imaging: boolean) => {
    if (!imaging) return `Lab${labSection.get(name) ? ` · ${labSection.get(name)}` : ''}`;
    const study = (radCatalogue || []).find((r) => r.name === name);
    if (study) return `Radiology · ${study.modality}`;
    return opdActions.server() ? 'Not sent to any desk: arrange it directly' : 'Imaging';
  };
  /** The confirmation line: each desk with the tests sent to it, and the imaging accession numbers */
  const sentSummary = (labNames: string[], accessions: string[]) => {
    const byDesk = new Map<string, string[]>();
    [...labNames.map((n) => [n, false] as const), ...d.radiology.map((n) => [n, true] as const)].forEach(([n, img]) => {
      const desk = destinationOf(n, img);
      byDesk.set(desk, [...(byDesk.get(desk) || []), n]);
    });
    const parts = [...byDesk].map(([desk, names]) => `${desk}: ${names.join(', ')}`);
    return parts.join(' · ') + (accessions.length ? ` (${accessions.join(', ')})` : '');
  };
  /** Imaging on the server for this visit (retry-safe); returns the accession numbers, or null when refused (reason shown). */
  const orderImaging = async (): Promise<string[] | null> => {
    const studies = serverStudies();
    if (!studies.length) return [];
    try {
      const made = await radiologyOrders.orderFromVisit(t.id, studies.map((s) => s.id), d.orderPriority, [d.diagnosis, d.complaint].filter(Boolean).join(' — '));
      return made.map((m) => m.accession);
    } catch (e) {
      act.notify(radMessage(e, 'Radiology could not take the imaging order.'), 'error');
      return null;
    }
  };
  const away = !!t.awaitingReports;
  const nextPatient = () => {
    const next = data.queue
      .filter((q) => q.id !== t.id && sameDoctor(q.doctor, doctor.name) && !q.awaitingReports && !q.chamberHold && (q.status === 'READY_FOR_DOCTOR' || q.status === 'TRIAGED' || q.status === 'WAITING' || q.status === 'EMERGENCY'))
      .sort((a, b) => (a.priority === 'EMERGENCY' ? 0 : 1) - (b.priority === 'EMERGENCY' ? 0 : 1) || a.token - b.token)[0];
    if (next) {
      act.callIn(next);
      act.goTo('queue', undefined, String(next.token));
    } else act.goTo('queue');
  };
  const sendForTests = () => {
    if (!d.labTests.length && !d.radiology.length) return act.notify('Choose the tests first', 'error');
    setConfirmTests(false);
    if (opdActions.server()) {
      // Lab tests go to the server with the visit (charges staged, visit waits for the reports); imaging goes to Radiology
      void (async () => {
        const imaging = await orderImaging();
        if (imaging === null) return;
        const radio = imaging.length + (d.radiology.length ? sendOrders(true) : 0);
        const tests = d.labTests.map((name) => ({ name, priority: d.orderPriority, notes: [d.diagnosis, d.complaint].filter(Boolean).join(' — ') }));
        void (tests.length ? OpdApi.sendForTests(t, tests, { ...d, labTests: [], radiology: [] }) : Promise.resolve(null)).then((v) => {
          data.reload();
          if (tests.length && !v) return;
          const n = tests.length + radio;
          act.notify(`${n} test${n === 1 ? '' : 's'} ordered · ${sentSummary(d.labTests, imaging)} · ${t.patient} will come back with the reports`);
          setDirty(false);
        });
      })();
      return;
    }
    const n = sendOrders();
    patientJourneyService.saveConsultDraft(t.id, { ...d, labTests: [], radiology: [] });
    patientJourneyService.updateQueueToken(t.token, { status: 'READY_FOR_DOCTOR', callingStatus: 'IDLE', chamberHold: `Sent for ${n} test${n === 1 ? '' : 's'} — review with reports` });
    data.reload();
    act.notify(`${n} test${n === 1 ? '' : 's'} ordered · ${t.patient} will come back with the reports`);
    act.goTo('queue');
  };

  const complete = async () => {
    setBusy(true);
    const now = new Date();
    const lines = d.rx.filter(lineOk);
    const rx: SharedPrescription = {
      id: `rx-${now.getTime()}`,
      prescriptionNo: `RX-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getTime()).slice(-6)}`,
      uhid: t.uhid,
      patientName: t.patient,
      age: t.age,
      gender: t.gender,
      doctorName: doctor.name,
      doctorSpecialization: doctor.specialty,
      chamber: doctor.room?.roomNumber || t.room,
      date: now.toISOString().split('T')[0],
      diagnosis: d.diagnosis.trim(),
      diagnosisCode: d.diagnosisCode.trim() || undefined,
      chiefComplaints: d.complaint.trim(),
      clinicalNotes: d.history.trim() || undefined,
      examination: d.examination.trim() || undefined,
      advice: d.advice.trim() || undefined,
      investigations: [...d.labTests, ...d.radiology],
      referral: d.referTo ? `${d.referTo}: ${d.referReason.trim()}` : undefined,
      vitals: t.vitals?.bp ? { bp: t.vitals.bp, pulse: t.vitals.pulse, temp: t.vitals.temp, spo2: t.vitals.spo2, weight: t.vitals.weight } : undefined,
      items: lines.map((l) => ({ medicineName: l.medicineName.trim(), dosage: l.dosage.trim(), frequency: l.frequency, durationDays: Number(l.durationDays), timing: l.timing === '—' ? undefined : l.timing, instructions: l.instructions.trim() || undefined })),
      followUpDate: d.followUpDate || undefined,
      isDispensed: false,
      tokenId: t.id,
    };
    if (opdActions.server()) {
      // One server transaction: consultation, prescription, pharmacy order and lab orders, all on this visit.
      // Imaging goes to Radiology first, while the visit is still open (a retry never orders it twice).
      const imaging = await orderImaging();
      if (imaging === null) { setBusy(false); return; }
      const radio = imaging.length + (d.radiology.length ? sendOrders(true) : 0);
      const v = await OpdApi.complete(t, {
        diagnosis: rx.diagnosis, chief_complaint: rx.chiefComplaints, history: rx.clinicalNotes || '', examination: rx.examination || '',
        icd10_codes: rx.diagnosisCode ? [rx.diagnosisCode] : [], advice: rx.advice || '',
        referral: d.referTo ? { department: d.referTo, reason: d.referReason.trim() } : null,
        follow_up_date: d.followUpDate || null, follow_up_reason: d.followUpReason.trim() || d.diagnosis.trim(), allergy_override_reason: override ? 'Allergy warning confirmed by the doctor' : '',
        medicines: rx.items.map((i) => {
          const line = d.rx.find((l) => l.medicineName.trim() === i.medicineName);   // generic name, and whether prescribed by it
          return { name: i.medicineName, dose: i.dosage, frequency: i.frequency, days: i.durationDays, timing: i.timing || '', instructions: i.instructions || '',
            generic: line?.genericName || '', byGeneric: !!line?.byGeneric, strength: line?.strength || '' };
        }),
        tests: d.labTests.map((name) => ({ name, priority: d.orderPriority })),
        // OPD -> IPD: the advice becomes the IPD referral the ward station admits from
        ...(d.admit ? { admission: { wardType: d.admitWard || 'General Ward', priority: d.admitPriority || 'ROUTINE', notes: (d.admitReason || '').trim() } } : {}),
      });
      setBusy(false);
      if (!v) return; // refused: the reason is shown and the consultation stays open
      const serverRx = v.prescriptions?.[0];
      // the server holds the prescription and the draft is closed with the visit: no browser copy (Job A Task 6)
      if (d.followUpDate) patientJourneyService.addFollowUp({ id: `fu-${now.getTime()}`, uhid: t.uhid, patientName: t.patient, phone: t.phone, doctorName: doctor.name, prescribedOn: rx.date, followUpDate: d.followUpDate, reason: d.followUpReason.trim() || d.diagnosis.trim(), status: 'PENDING_BOOKING' });
      data.reload();
      const disp = serverRx?.dispenseOrders?.[0];
      const n = d.labTests.length + radio;
      act.notify(`${t.patient}: ${serverRx?.number || 'consultation saved'}${n ? ` · ${n} test${n === 1 ? '' : 's'} ordered (${sentSummary(d.labTests, imaging)})` : ''}${d.followUpDate ? ` · follow-up ${fmtDate(d.followUpDate)}` : ''}${disp ? ` · pharmacy order ${disp.number}` : ''}${d.admit ? ' · admission advised (IPD queue)' : ''}`);
      act.goTo('queue');
      return;
    }
    patientJourneyService.addPrescription(rx);
    const orders = sendOrders();
    if (d.followUpDate) patientJourneyService.addFollowUp({ id: `fu-${now.getTime()}`, uhid: t.uhid, patientName: t.patient, phone: t.phone, doctorName: doctor.name, prescribedOn: rx.date, followUpDate: d.followUpDate, reason: d.followUpReason.trim() || d.diagnosis.trim(), status: 'PENDING_BOOKING' });
    patientJourneyService.updateQueueToken(t.token, {
      status: 'COMPLETED',
      callingStatus: 'IDLE',
      chamberHold: undefined,
      checkoutTime: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      ...(d.referTo ? { triageNotes: `Referred to ${d.referTo} by ${doctor.name}: ${d.referReason.trim()}` } : {}),
    });
    patientJourneyService.saveConsultDraft(t.id, null);
    let pharmacy = '';
    if (lines.length && labApiMode()) {
      try {
        const res = await pharmacyInventoryService.enqueueDoctorPrescription({
          uhid: t.uhid,
          encounter_type: 'OPD',
          doctor_name: doctor.name,
          priority: d.orderPriority,
          diagnosis: rx.diagnosis,
          instructions: d.advice.trim() || undefined,
          medications: rx.items.map((i) => ({ medicationName: i.medicineName, dosage: i.dosage, frequency: i.frequency, durationDays: i.durationDays, instructions: [i.timing, i.instructions].filter(Boolean).join(' · ') || undefined })),
        });
        pharmacy = ` · pharmacy order ${res.dispense_order.order_number}`;
      } catch {
        pharmacy = ' · pharmacy did not accept the order — the patient can show the printed prescription';
      }
    }
    setBusy(false);
    data.reload();
    act.notify(`${t.patient}: ${rx.prescriptionNo}${orders ? ` · ${orders} test${orders === 1 ? '' : 's'} ordered` : ''}${d.followUpDate ? ` · follow-up ${fmtDate(d.followUpDate)}` : ''}${pharmacy}`);
    act.goTo('queue');
  };

  const v2 = useUiPrefs().theme === 'v2';
  const asAssistant = writer === 'assistant';
  // F18 (new look only): one shared draft for the doctor and their assistant. The other person's save loads by
  // itself; when this screen has unsaved changes it asks first, so nothing is overwritten silently.
  const live = v2;
  const ready = live && !asAssistant ? t.readyForSign : undefined;
  // checked while rendering when a newer save arrives (React's pattern for following a changed prop, no effect)
  const [seenAt, setSeenAt] = useState(t.draftAt);
  if (live && t.draftAt && t.draftAt !== seenAt) {
    setSeenAt(t.draftAt);
    const server = patientJourneyService.getConsultDraft<ConsultDraft>(t.id);
    const text = server ? JSON.stringify(server) : '';
    if (server && text !== lastSent && text !== JSON.stringify(d)) {   // not this screen's own save, nor the same text
      if (!dirty) {
        setD(server);
        setTheirs(null);
      } else setTheirs({ draft: server, by: t.draftBy || 'Someone', at: t.draftAt });
    }
  }
  // the assistant's typing reaches the doctor's screen a few seconds after the last change
  useEffect(() => {
    if (!live || !asAssistant || !dirty || theirs || busy) return;
    const tm = window.setTimeout(() => saveDraft(false), 4000);
    return () => window.clearTimeout(tm);
  }, [d, dirty, theirs, busy]); // eslint-disable-line react-hooks/exhaustive-deps
  const patientHead = (
    <>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            <div style={{ width: 40, height: 40, borderRadius: '9999px', background: HMS.primaryTint, border: `1.5px solid ${HMS.primaryBorder}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, color: HMS.primaryStrong, flexShrink: 0 }}>{initialsOf(t.patient)}</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '16px', fontWeight: 700 }}>{t.patient}</div>
              <div style={{ fontSize: '12px', color: HMS.textSecondary }}>
                {tokenLabel(t.token)} · {t.age ? `${t.age} y` : 'age —'} · {t.gender || '—'}
              </div>
              <div style={{ ...MONO, color: HMS.textSecondary }}>{t.uhid}</div>
            </div>
          </div>
    </>
  );
  const calledBtn = (
    <>
          {isCalledIn(t) && (
            <HmsButton variant="primary" icon={Play} block onClick={() => act.startConsult(t)}>
              Patient is here — start
            </HmsButton>
          )}
    </>
  );
  const allergyNote = (
    <>
          {allergies.length === 0 ? <HmsNotice tone="amber">Allergies not asked</HmsNotice> : allergies.includes('NKDA') ? <HmsNotice tone="green">No known drug allergies</HmsNotice> : <HmsNotice tone="red">Allergies: {allergies.join(', ')}</HmsNotice>}
    </>
  );
  const vitalsList = (
    <>
          <HmsSection title={`Vitals${t.vitals?.recordedAt ? ` · ${clock(t.vitals.recordedAt)}` : ''}`}>
            {t.vitals?.bp ? (
              <>
                <HmsRow label="BP" value={t.vitals.bp} />
                <HmsRow label="Pulse · SpO₂" value={`${t.vitals.pulse ?? '—'} · ${t.vitals.spo2 ?? '—'}%`} />
                <HmsRow label="Temp · RR" value={`${t.vitals.temp ?? '—'} °F · ${t.vitals.respiratoryRate ?? '—'}`} />
                <HmsRow label="Weight · BMI" value={`${t.vitals.weight ?? '—'} · ${t.vitals.bmi ?? '—'}`} />
                <HmsRow label="NEWS2" value={band ? <HmsBadge tone={NEWS_BAND[band].tone}>{t.vitals.news2}</HmsBadge> : '—'} hint={t.vitals.recordedBy} last />
              </>
            ) : (
              <div style={{ padding: '12px 14px', fontSize: '13px', color: HMS.textSecondary }}>Not recorded{t.triageNotes?.startsWith('Triage skipped') ? ` — ${t.triageNotes}` : ''}.</div>
            )}
          </HmsSection>
    </>
  );
  const patientFile = (
    <>
          {(categoryOf(t.assessment?.triageCategory) || t.assessment?.nurseNotes) && (
            <HmsSection title="Triage">
              {categoryOf(t.assessment?.triageCategory) && <HmsRow label="Category" value={categoryOf(t.assessment?.triageCategory)!.label} />}
              {t.assessment?.painScale !== undefined && <HmsRow label="Pain" value={`${t.assessment.painScale}/10`} />}
              {t.assessment?.fallRisk && <HmsRow label="Fall risk" value={t.assessment.fallRisk.toLowerCase()} />}
              {t.assessment?.pregnancy && <HmsRow label="Pregnancy" value={t.assessment.pregnancy.replace('_', ' ').toLowerCase()} />}
              <HmsRow label="Nurse note" value={t.assessment?.nurseNotes || '—'} last />
            </HmsSection>
          )}
          <HmsSection title="History">
            <HmsRow label="Conditions" value={conditions.length ? conditions.join(', ') : '—'} />
            <HmsRow label="Medicines" value={meds.length ? meds.join(', ') : '—'} last />
          </HmsSection>
          {v2 ? <PatientHistory uhid={t.uhid} /> : (
          <HmsSection title={`Past visits · ${pastRx.length}`}>
            {rxFailed && <HmsNotice tone="red">Earlier visits could not be loaded from the hospital server. Today's are shown.</HmsNotice>}
            {pastRx.length === 0 && !rxFailed && <div style={{ padding: '12px 14px', fontSize: '13px', color: HMS.textSecondary }}>First visit on record.</div>}
            {pastRx.slice(0, 5).map((r, i) => (
              <HmsRow key={r.id} label={fmtDate(r.date)} value={r.diagnosis || '—'} hint={r.doctorName} last={i === Math.min(pastRx.length, 5) - 1} />
            ))}
          </HmsSection>
          )}
    </>
  );
  const reportsCol = (
    <>
          {(critOpen.length > 0 || (band && band !== 'LOW') || t.priority === 'EMERGENCY') && (
            <HmsSection title="Alerts">
              <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {t.priority === 'EMERGENCY' && <HmsNotice tone="red">Emergency token{t.triageNotes?.startsWith('EMERGENCY') ? ` — ${t.triageNotes.replace(/^EMERGENCY:\s*/, '')}` : ''}</HmsNotice>}
                {band && band !== 'LOW' && <HmsNotice tone={band === 'HIGH' ? 'red' : 'amber'}>NEWS2 {t.vitals?.news2}: {NEWS_BAND[band].action}</HmsNotice>}
                {critOpen.map((o) => (
                  <HmsNotice key={o.id} tone="red" action={<HmsButton size="sm" onClick={() => setAck(o)}>Acknowledge</HmsButton>}>
                    Critical {o.testName}
                  </HmsNotice>
                ))}
              </div>
            </HmsSection>
          )}
          {!asAssistant && moduleOn('EMERGENCY') && <HmsButton variant="danger" icon={AlertTriangle} onClick={() => void sendToEmergency()}>Send to Emergency</HmsButton>}
          {!v2 && <ReportsHistory uhid={t.uhid} />}
          <HmsSection title={`Lab reports · ${allLabsForPatient.length}`}>
            {allLabsForPatient.length === 0 && <div style={{ padding: '12px 14px', fontSize: '13px', color: HMS.textSecondary }}>No lab tests on record.</div>}
            {allLabsForPatient.map((o, i) => (
              <div key={o.id} style={{ padding: '10px 14px', borderBottom: i === allLabsForPatient.length - 1 ? 'none' : `1px solid ${HMS.divider}`, fontSize: '13px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', alignItems: 'center' }}>
                  <strong style={{ fontSize: '13px' }}>{o.testName}</strong>
                  {o.stage === 'REPORT_GENERATED' ? <HmsBadge tone={o.isFlaggedCritical ? 'red' : o.isFlaggedAbnormal ? 'amber' : 'green'}>{o.isFlaggedCritical ? 'Critical' : o.isFlaggedAbnormal ? 'Abnormal' : 'Normal'}</HmsBadge> : <HmsBadge tone="blue">Pending</HmsBadge>}
                </div>
                {o.stage === 'REPORT_GENERATED' &&
                  o.parameters.map((p) => (
                    <div key={p.paramName} style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', marginTop: '4px', color: p.isCritical ? '#dc2626' : p.isAbnormal ? '#b45309' : HMS.text, fontWeight: p.isAbnormal || p.isCritical ? 600 : 400 }}>
                      <span>{p.paramName}</span>
                      <span>
                        {p.observedValue} {p.unit}
                        {p.referenceRange ? <span style={{ color: HMS.textMuted, fontWeight: 400 }}> ({p.referenceRange})</span> : null}
                      </span>
                    </div>
                  ))}
                {o.approvedAt && <div style={{ fontSize: '12px', color: HMS.textMuted, marginTop: '4px' }}>Signed {o.approvedAt}</div>}
              </div>
            ))}
          </HmsSection>
          {pendingLabs.length > 0 && <HmsNotice tone="blue">{pendingLabs.length} test{pendingLabs.length === 1 ? '' : 's'} still in the lab.</HmsNotice>}
          <HmsSection title={`Outside reports · ${docs.length}`}>
            {docs.length === 0 && <div style={{ padding: '12px 14px', fontSize: '13px', color: HMS.textSecondary }}>None attached.</div>}
            {docs.map((x, i) => (
              <HmsRow
                key={x.id}
                label={x.title}
                hint={`${x.source} · ${x.reportDate}`}
                value={
                  <span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
                    {x.fileId && (
                      <HmsButton size="sm" icon={ExternalLink} onClick={() => void openDocumentFile(x, act.notify)}>
                        Open
                      </HmsButton>
                    )}
                    {x.shownToDoctorAt ? (
                      <HmsBadge tone="green">Seen</HmsBadge>
                    ) : (
                      <HmsButton size="sm" icon={Eye} disabled={seenBusy === x.id} onClick={() => void markSeen(x)}>
                        Seen
                      </HmsButton>
                    )}
                  </span>
                }
                last={i === docs.length - 1}
              />
            ))}
          </HmsSection>
          <HmsSection title={`Previous prescriptions · ${pastRx.length}`}>
            {rxFailed && <HmsNotice tone="red">Earlier prescriptions could not be loaded from the hospital server. Today's are shown.</HmsNotice>}
            {pastRx.length === 0 && !rxFailed && <div style={{ padding: '12px 14px', fontSize: '13px', color: HMS.textSecondary }}>None.</div>}
            {pastRx.slice(0, 4).map((r, i) => (
              <div key={r.id} style={{ padding: '10px 14px', borderBottom: i === Math.min(pastRx.length, 4) - 1 ? 'none' : `1px solid ${HMS.divider}`, fontSize: '13px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', alignItems: 'center' }}>
                  <strong>{fmtDate(r.date)}</strong>
                  {r.items.length > 0 && (
                    <HmsButton size="sm" icon={Repeat} onClick={() => set('rx', [...d.rx, ...linesFrom(r)])}>
                      Repeat
                    </HmsButton>
                  )}
                </div>
                <div style={{ color: HMS.textSecondary }}>{r.diagnosis || '—'} · {r.doctorName}</div>
                {r.items.map((it) => (
                  <div key={it.medicineName}>• {it.medicineName} {it.frequency} × {it.durationDays} d</div>
                ))}
              </div>
            ))}
          </HmsSection>
    </>
  );
  const stripStatus: { state: HmsState; label: string } = isCalledIn(t) ? { state: 'new', label: 'Called in' } : away ? { state: 'blocked', label: 'Tests pending' } : { state: 'engaged', label: 'In consultation' };
  const vit = t.vitals;
  const vitalsBand = (
    <section aria-label="Vital signs" style={{ ...PANEL, padding: '10px 16px', display: 'flex', alignItems: 'center', gap: '8px 20px', flexWrap: 'wrap', borderLeft: '3px solid var(--st-engaged-text)' }}>
      <span style={{ fontSize: T['fs-xs'], fontWeight: 700, color: 'var(--st-engaged-text)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Vitals</span>
      {vit?.bp ? (
        <>
          {([['BP', vit.bp, 'mmHg'], ['Pulse', vit.pulse, 'bpm'], ['SpO₂', vit.spo2, '%'], ['Temp', vit.temp, '°F'], ['RR', vit.respiratoryRate, '/min'], ['Weight', vit.weight, 'kg'], ['BMI', vit.bmi, '']] as [string, unknown, string][]).map(([k, v, u]) => (
            <span key={k} style={{ display: 'inline-flex', alignItems: 'baseline', gap: '4px', fontSize: T['fs-sm'] }}>
              <span style={{ color: T['text-secondary'] }}>{k}</span>
              <strong style={{ ...MONO, fontSize: T['fs-md'], color: T.text }}>{v === undefined || v === null || v === '' ? '—' : String(v)}</strong>
              {u && <span style={{ fontSize: T['fs-xs'], color: T['text-muted'] }}>{u}</span>}
            </span>
          ))}
          {band && <HmsStatusPill state={band === 'HIGH' ? 'danger' : band === 'LOW' ? 'done' : 'waiting'} label={`NEWS2 ${vit.news2} · ${NEWS_BAND[band].label}`} />}
          <span style={{ marginLeft: 'auto', fontSize: T['fs-xs'], color: T['text-muted'] }}>{vit.recordedAt ? clock(vit.recordedAt) : ''}{vit.recordedBy ? ` · ${vit.recordedBy}` : ''}</span>
        </>
      ) : (
        <span style={{ fontSize: T['fs-sm'], color: T['text-secondary'] }}>Not recorded{t.triageNotes?.startsWith('Triage skipped') ? ` — ${t.triageNotes}` : ''}.</span>
      )}
    </section>
  );

  return (
    <>
      {v2 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '16px' }}>
          <div style={{ ...PANEL, overflow: 'hidden' }}>
            <HmsPatientStrip
              name={t.patient}
              chips={[tokenLabel(t.token), t.uhid, `${t.age ? `${t.age} y` : 'age —'} · ${t.gender || '—'}`]}
              status={stripStatus}
              meta={allergies.length === 0 ? <HmsStatusPill state="waiting" label="Allergies not asked" /> : allergies.includes('NKDA') ? <HmsStatusPill state="done" label="No known drug allergies" /> : <HmsStatusPill state="danger" label={`Allergies: ${allergies.join(', ')}`} />}
              actions={isCalledIn(t) ? <HmsButton variant="primary" icon={Play} onClick={() => act.startConsult(t)}>Patient is here — start</HmsButton> : undefined}
            />
          </div>
          {vitalsBand}
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: v2 ? 'minmax(0, 1fr) minmax(300px, 360px)' : 'minmax(240px, 1fr) minmax(0, 2.75fr) minmax(260px, 1.25fr)', gap: '16px', alignItems: 'start' }}>
        {/* ---------- left: patient ---------- */}
        {!v2 && (
          <aside aria-label="Patient" style={COL}>
            {patientHead}
            {calledBtn}
            <ResultsWaiting uhid={t.uhid} />
            {allergyNote}
            {vitalsList}
            {patientFile}
          </aside>
        )}

        {/* ---------- centre: the consultation ---------- */}
        <section aria-label="Consultation" style={{ ...PANEL, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <div style={{ padding: '16px 20px', borderBottom: `1px solid ${HMS.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
            <div>
              <div style={{ fontSize: '18px', fontWeight: 700 }}>Consultation · {t.patient}</div>
              <div style={{ fontSize: '12px', color: HMS.textSecondary }}>
                {doctor.name} · {doctor.room?.roomNumber || t.room}
                {t.seatedAt ? ` · started ${clock(t.seatedAt)}` : ''}
              </div>
            </div>
            {live ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {t.draftAt && <span style={{ fontSize: '12px', color: HMS.textSecondary }}>Last saved {clock(t.draftAt)} by {t.draftBy || '—'}</span>}
                {dirty ? <HmsBadge tone="amber">Unsaved</HmsBadge> : patientJourneyService.getConsultDraft(t.id) ? <HmsBadge tone="blue">Draft saved</HmsBadge> : null}
              </div>
            ) : dirty ? <HmsBadge tone="amber">Unsaved</HmsBadge> : patientJourneyService.getConsultDraft(t.id) ? <HmsBadge tone="blue">Draft saved</HmsBadge> : null}
          </div>
          <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {t.chamberHold && <HmsNotice tone="blue">{t.chamberHold}</HmsNotice>}
            {live && asAssistant && <HmsNotice tone="blue">Writing for {doctor.name}. The doctor signs and closes.</HmsNotice>}
            {ready && <HmsNotice tone="amber">Prepared by {ready.by} · ready to sign. Check it, then press Sign & close.</HmsNotice>}
            {theirs && (
              <HmsNotice
                tone="amber"
                action={
                  <span style={{ display: 'inline-flex', gap: '6px' }}>
                    <HmsButton size="sm" onClick={() => { setD(theirs.draft); setDirty(false); setTheirs(null); }}>Load theirs</HmsButton>
                    <HmsButton size="sm" variant="ghost" onClick={() => setTheirs(null)}>Keep mine</HmsButton>
                  </span>
                }
              >
                {theirs.by} saved a newer version at {clock(theirs.at)}.
              </HmsNotice>
            )}
            <HmsSection title="Complaint & history">
              <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <HmsField label="Chief complaint" htmlFor="cs-complaint" hint={t.assessment?.chiefComplaint ? 'From the nurse’s triage — edit as needed.' : undefined}>
                  <textarea id="cs-complaint" style={{ ...TEXTAREA, minHeight: '60px' }} value={d.complaint} onChange={(e) => set('complaint', e.target.value)} />
                </HmsField>
                <HmsField label="History of present illness" htmlFor="cs-history">
                  <textarea id="cs-history" style={{ ...TEXTAREA, minHeight: '60px' }} value={d.history} onChange={(e) => set('history', e.target.value)} placeholder="Onset, duration, progression, relevant negatives" />
                </HmsField>
              </div>
            </HmsSection>

            <HmsSection title="Examination">
              <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div role="group" aria-label="Insert examination line" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {EXAM.map((x) => (
                    <button key={x} type="button" onClick={() => set('examination', d.examination ? `${d.examination}\n${x}` : x)} style={{ height: '30px', padding: '0 10px', borderRadius: '9999px', border: `1px solid ${HMS.border}`, background: '#ffffff', fontSize: '12px', fontWeight: 600, cursor: 'pointer', color: '#374151' }}>
                      + {x.split(':')[0]}
                    </button>
                  ))}
                </div>
                <textarea aria-label="Examination findings" style={TEXTAREA} value={d.examination} onChange={(e) => set('examination', e.target.value)} placeholder="Findings on examination" />
              </div>
            </HmsSection>

            <HmsSection title="Diagnosis">
              <div style={{ padding: '14px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 140px', gap: '12px' }}>
                <HmsField label="Diagnosis" htmlFor="cs-dx" required>
                  <DiagnosisInput
                    value={d.diagnosis}
                    onChange={(v, code) => {
                      // a code picked with its diagnosis no longer fits once the doctor edits that text: clear it (12 Nov 2026)
                      const picked = ICD10.some(([c, n]) => c === d.diagnosisCode && n === d.diagnosis);
                      setD((p) => ({ ...p, diagnosis: v, diagnosisCode: code ?? (picked && v !== p.diagnosis ? '' : p.diagnosisCode) }));
                      setDirty(true);
                    }}
                  />
                </HmsField>
                <HmsField label="ICD-10" htmlFor="cs-icdcode">
                  <input id="cs-icdcode" style={INPUT} value={d.diagnosisCode} onChange={(e) => set('diagnosisCode', e.target.value.toUpperCase())} placeholder="e.g. J06.9" />
                </HmsField>
              </div>
            </HmsSection>

            <HmsSection title={`Prescription · ${d.rx.length}`}>
              <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: '260px' }}>
                    <MedicineSearch onAdd={(name, generic, inStock, pick) => set('rx', [...d.rx, newRxLine(name, generic, inStock, pick)])} />
                  </div>
                  {pastRx[0] && pastRx[0].items.length > 0 && (
                    <HmsButton icon={Repeat} onClick={() => set('rx', [...d.rx, ...linesFrom(pastRx[0])])} title={`Repeat ${pastRx[0].prescriptionNo} from ${fmtDate(pastRx[0].date)}`}>
                      Repeat last
                    </HmsButton>
                  )}
                </div>
                {d.rx.length === 0 && <div style={{ fontSize: '13px', color: HMS.textSecondary }}>No medicines yet.</div>}
                {v2 ? (d.rx.length > 0 && (
                  <div style={{ overflowX: 'auto', border: `1px solid ${T['border-card']}`, borderRadius: T['r-sm'] }}>
                    <table aria-label="Prescription" style={{ width: '100%', borderCollapse: 'collapse', fontSize: T['fs-sm'] }}>
                      <thead>
                        <tr style={{ background: T['surface-subtle'], textAlign: 'left', color: T['text-secondary'], fontSize: T['fs-xs'], textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                          <th style={{ padding: '8px', width: '28px' }}>#</th>
                          <th style={{ padding: '8px', minWidth: '180px' }}>Medicine</th>
                          <th style={{ padding: '8px', width: '96px' }}>Dose</th>
                          <th style={{ padding: '8px', width: '116px' }}>Frequency</th>
                          <th style={{ padding: '8px', width: '128px' }}>When</th>
                          <th style={{ padding: '8px', width: '64px' }}>Days</th>
                          <th style={{ padding: '8px', minWidth: '140px' }}>Instructions</th>
                          <th aria-label="Remove" style={{ padding: '8px', width: '40px' }} />
                        </tr>
                      </thead>
                      <tbody>
                        {d.rx.map((l, i) => {
                          const bad = conflicts.has(l.key);
                          return (
                            <tr key={l.key} style={{ borderTop: `1px solid ${T['border-card']}`, background: bad ? 'var(--st-danger-bg)' : undefined, verticalAlign: 'top' }}>
                              <td style={{ padding: '8px', ...MONO, color: T['text-muted'] }}>{i + 1}</td>
                              <td style={{ padding: '8px' }}>
                                <div style={{ fontWeight: 600, color: T.text }}>{l.medicineName}</div>
                                {l.genericName && <div style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>{l.genericName}</div>}
                                {l.inStock === false && <HmsStatusPill state="waiting" label="Not in stock" />}
                                {bad && <div style={{ fontSize: T['fs-xs'], color: 'var(--st-danger-text)', display: 'flex', gap: '4px', alignItems: 'center', marginTop: '4px' }}><AlertTriangle size={13} /> {conflicts.get(l.key)}</div>}
                              </td>
                              <td style={{ padding: '6px' }}><input aria-label={`Dose for ${l.medicineName}`} style={SMALL} value={l.dosage} onChange={(e) => setLine(l.key, { dosage: e.target.value })} placeholder="1 tab" /></td>
                              <td style={{ padding: '6px' }}>
                                <select aria-label={`Frequency for ${l.medicineName}`} style={SMALL} value={l.frequency} onChange={(e) => setLine(l.key, { frequency: e.target.value })}>
                                  {Array.from(new Set([l.frequency, ...FREQUENCIES].filter(Boolean))).map((f) => <option key={f}>{f}</option>)}
                                </select>
                              </td>
                              <td style={{ padding: '6px' }}>
                                <select aria-label={`When to take ${l.medicineName}`} style={SMALL} value={l.timing} onChange={(e) => setLine(l.key, { timing: e.target.value })}>
                                  {Array.from(new Set([l.timing, ...TIMINGS].filter(Boolean))).map((f) => <option key={f}>{f}</option>)}
                                </select>
                              </td>
                              <td style={{ padding: '6px' }}><input aria-label={`Days for ${l.medicineName}`} inputMode="numeric" style={SMALL} value={l.durationDays} onChange={(e) => setLine(l.key, { durationDays: e.target.value.replace(/\D/g, '') })} placeholder="5" /></td>
                              <td style={{ padding: '6px' }}><input aria-label={`Instructions for ${l.medicineName}`} style={SMALL} value={l.instructions} onChange={(e) => setLine(l.key, { instructions: e.target.value })} placeholder="with warm water" /></td>
                              <td style={{ padding: '6px' }}>
                                <button type="button" aria-label={`Remove ${l.medicineName}`} title={`Remove ${l.medicineName}`} onClick={() => set('rx', d.rx.filter((x) => x.key !== l.key))} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: T['text-secondary'], display: 'flex', padding: '8px', borderRadius: T['r-sm'] }}>
                                  <Trash2 size={16} />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )) : (
                <>
                {d.rx.map((l, i) => (
                  <div key={l.key} style={{ border: `1px solid ${conflicts.has(l.key) ? '#fecaca' : HMS.border}`, background: conflicts.has(l.key) ? '#fef2f2' : '#ffffff', borderRadius: '10px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <div style={{ fontSize: '14px', fontWeight: 600, minWidth: 0 }}>
                        {i + 1}. {l.medicineName}
                        {l.genericName ? <span style={{ fontWeight: 400, color: HMS.textSecondary }}> · {l.genericName}</span> : null}{' '}
                        {l.inStock === false && <HmsBadge tone="amber">Not in stock</HmsBadge>}
                      </div>
                      <button type="button" aria-label={`Remove ${l.medicineName}`} title={`Remove ${l.medicineName}`} onClick={() => set('rx', d.rx.filter((x) => x.key !== l.key))} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: HMS.textSecondary, display: 'flex', padding: '6px', borderRadius: '6px' }}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                    {conflicts.has(l.key) && (
                      <div style={{ fontSize: '12px', color: '#b91c1c', display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <AlertTriangle size={14} /> {conflicts.get(l.key)}
                      </div>
                    )}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '8px' }}>
                      <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', fontWeight: 600, color: HMS.textSecondary }}>
                        Dose
                        <input aria-label={`Dose for ${l.medicineName}`} style={SMALL} value={l.dosage} onChange={(e) => setLine(l.key, { dosage: e.target.value })} placeholder="e.g. 1 tab" />
                      </label>
                      <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', fontWeight: 600, color: HMS.textSecondary }}>
                        Frequency
                        <select aria-label={`Frequency for ${l.medicineName}`} style={SMALL} value={l.frequency} onChange={(e) => setLine(l.key, { frequency: e.target.value })}>
                          {Array.from(new Set([l.frequency, ...FREQUENCIES].filter(Boolean))).map((f) => (
                            <option key={f}>{f}</option>
                          ))}
                        </select>
                      </label>
                      <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', fontWeight: 600, color: HMS.textSecondary }}>
                        When to take
                        <select aria-label={`When to take ${l.medicineName}`} style={SMALL} value={l.timing} onChange={(e) => setLine(l.key, { timing: e.target.value })}>
                          {Array.from(new Set([l.timing, ...TIMINGS].filter(Boolean))).map((f) => (
                            <option key={f}>{f}</option>
                          ))}
                        </select>
                      </label>
                      <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', fontWeight: 600, color: HMS.textSecondary }}>
                        Days
                        <input aria-label={`Days for ${l.medicineName}`} inputMode="numeric" style={SMALL} value={l.durationDays} onChange={(e) => setLine(l.key, { durationDays: e.target.value.replace(/\D/g, '') })} placeholder="e.g. 5" />
                      </label>
                      <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', fontWeight: 600, color: HMS.textSecondary, gridColumn: 'span 2' }}>
                        Instructions
                        <input aria-label={`Instructions for ${l.medicineName}`} style={SMALL} value={l.instructions} onChange={(e) => setLine(l.key, { instructions: e.target.value })} placeholder="e.g. with warm water" />
                      </label>
                    </div>
                  </div>
                ))}
                </>
                )}
                {conflicts.size > 0 && <HmsToggle checked={override} onChange={setOverride} label="I have reviewed the allergy warning and still want to prescribe" showLabel />}
              </div>
            </HmsSection>

            <HmsSection title={`Investigations · ${d.labTests.length + d.radiology.length}`}>
              <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ position: 'relative' }}>
                  <input ref={labBox} aria-label="Search lab tests" style={INPUT} value={labQ} onChange={(e) => setLabQ(e.target.value)} placeholder={`Search ${catalog.length} lab tests…`} />
                  <FloatingList anchor={labBox} show={labHits.length > 0} role="listbox" aria-label="Lab tests" style={{ background: '#ffffff', border: `1px solid ${HMS.border}`, borderRadius: '10px', boxShadow: '0 10px 20px rgba(0,0,0,0.08)', overflow: 'hidden' }}>
                      {labHits.map((n) => (
                        <button key={n} type="button" role="option" aria-selected={false} onClick={() => { set('labTests', [...d.labTests, n]); setLabQ(''); }} style={{ display: 'block', width: '100%', padding: '10px 12px', border: 'none', borderBottom: `1px solid ${HMS.divider}`, background: '#ffffff', textAlign: 'left', cursor: 'pointer', fontSize: '14px' }}>
                          {n}
                        </button>
                      ))}
                    </FloatingList>
                </div>
                {d.labTests.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {d.labTests.map((n) => (
                      <span key={n} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '4px 6px 4px 10px', borderRadius: '9999px', fontSize: '13px', fontWeight: 600, background: HMS.primaryTint, color: HMS.primaryStrong, border: `1px solid ${HMS.primaryBorder}` }}>
                        {n}
                        <button type="button" aria-label={`Remove ${n}`} onClick={() => set('labTests', d.labTests.filter((x) => x !== n))} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'inherit', display: 'flex' }}>
                          <Trash2 size={13} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div style={{ fontSize: '13px', fontWeight: 600, color: '#374151' }}>{moduleOn('RADIOLOGY') ? 'Imaging & ECG' : 'ECG & echo'}</div>
                <div role="group" aria-label="Imaging" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {imagingChoices.map((r) => {
                    const on = d.radiology.includes(r);
                    return (
                      <button key={r} type="button" role="checkbox" aria-checked={on} onClick={() => { setD((p) => ({ ...p, radiology: p.radiology.includes(r) ? p.radiology.filter((x) => x !== r) : [...p.radiology, r] })); setDirty(true); }} style={{ height: '32px', padding: '0 12px', borderRadius: '9999px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', border: `1px solid ${on ? HMS.primaryBorder : HMS.border}`, background: on ? HMS.primaryTint : '#ffffff', color: on ? HMS.primaryStrong : '#374151' }}>
                        {r}
                      </button>
                    );
                  })}
                </div>
                <HmsField label="Priority">
                  <Choice label="Order priority" value={d.orderPriority} options={[{ key: 'ROUTINE', label: 'Routine' }, { key: 'URGENT', label: 'Urgent', tone: 'amber' }, { key: 'STAT', label: 'STAT', tone: 'red' }]} onChange={(v) => set('orderPriority', v)} />
                </HmsField>
              </div>
            </HmsSection>

            <HmsSection title="Advice & follow-up">
              <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <textarea aria-label="Advice to the patient" style={{ ...TEXTAREA, minHeight: '60px' }} value={d.advice} onChange={(e) => set('advice', e.target.value)} placeholder="Diet, rest, warning signs to come back for" />
                <div role="group" aria-label="Follow-up in" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#374151', marginRight: '4px' }}>Follow-up</span>
                  {[3, 7, 15, 30].map((n) => (
                    <button key={n} type="button" aria-pressed={d.followUpDate === addDays(n)} onClick={() => set('followUpDate', addDays(n))} style={{ height: '32px', padding: '0 12px', borderRadius: '9999px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', border: `1px solid ${d.followUpDate === addDays(n) ? HMS.primary : HMS.border}`, background: d.followUpDate === addDays(n) ? HMS.primary : '#ffffff', color: d.followUpDate === addDays(n) ? '#ffffff' : '#374151' }}>
                      {n} days
                    </button>
                  ))}
                  <input aria-label="Follow-up date" type="date" min={addDays(1)} style={{ ...INPUT, width: '170px', height: '32px' }} value={d.followUpDate} onChange={(e) => set('followUpDate', e.target.value)} />
                  {d.followUpDate && (
                    <HmsButton size="sm" onClick={() => set('followUpDate', '')}>
                      No follow-up
                    </HmsButton>
                  )}
                </div>
                {d.followUpDate && <input aria-label="Follow-up reason" style={INPUT} value={d.followUpReason} onChange={(e) => set('followUpReason', e.target.value)} placeholder="Reason, e.g. review with fasting sugar report" />}
              </div>
            </HmsSection>

            {moduleOn('IPD') && <HmsSection title="Advise admission" defaultOpen={!!d.admit}>
              <div style={{ padding: '14px', display: 'grid', gridTemplateColumns: '160px 200px minmax(0, 1fr)', gap: '12px', alignItems: 'end' }}>
                <HmsField label="Admit" htmlFor="cs-admit">
                  <select id="cs-admit" style={INPUT} value={d.admit ? 'yes' : 'no'} onChange={(e) => set('admit', e.target.value === 'yes')}>
                    <option value="no">Not needed</option>
                    <option value="yes">Advise admission</option>
                  </select>
                </HmsField>
                <HmsField label="Ward and priority" htmlFor="cs-admit-ward">
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <select id="cs-admit-ward" style={INPUT} disabled={!d.admit} value={d.admitWard} onChange={(e) => set('admitWard', e.target.value)}>
                      {['General Ward', 'Medical Ward', 'Surgical Ward', 'ICU', 'HDU', 'Paediatric Ward', 'Maternity'].map((w) => <option key={w}>{w}</option>)}
                    </select>
                    <select aria-label="Admission priority" style={INPUT} disabled={!d.admit} value={d.admitPriority} onChange={(e) => set('admitPriority', e.target.value as ConsultDraft['admitPriority'])}>
                      <option value="ROUTINE">Routine</option>
                      <option value="URGENT">Urgent</option>
                      <option value="STAT_EMERGENCY">Emergency</option>
                    </select>
                  </div>
                </HmsField>
                <HmsField label="Reason for admission" htmlFor="cs-admit-why">
                  <input id="cs-admit-why" style={INPUT} disabled={!d.admit} value={d.admitReason} onChange={(e) => set('admitReason', e.target.value)} placeholder="Why the patient needs a bed, e.g. SpO2 88%, needs oxygen" />
                </HmsField>
              </div>
            </HmsSection>}
            <HmsSection title="Referral" defaultOpen={!!d.referTo}>
              <div style={{ padding: '14px', display: 'grid', gridTemplateColumns: '220px minmax(0, 1fr)', gap: '12px' }}>
                <HmsField label="Refer to" htmlFor="cs-refer">
                  <select id="cs-refer" style={INPUT} value={d.referTo} onChange={(e) => set('referTo', e.target.value)}>
                    <option value="">No referral</option>
                    {DEPARTMENTS.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </HmsField>
                <HmsField label="Reason" htmlFor="cs-refer-why">
                  <input id="cs-refer-why" style={INPUT} disabled={!d.referTo} value={d.referReason} onChange={(e) => set('referReason', e.target.value)} placeholder="What the other doctor should look at" />
                </HmsField>
              </div>
            </HmsSection>
          </div>
          <div style={{ position: 'sticky', bottom: 0, background: '#ffffff', borderTop: `1px solid ${HMS.border}`, padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: '8px', borderRadius: '0 0 12px 12px' }}>
            {away ? (
              <>
                <HmsNotice tone="blue">Sent for tests — {t.chamberHold ? t.chamberHold.replace(/^Waiting for reports · /, '') : 'reports pending'}. {t.patient} comes back to your queue when every report is signed; finish the consultation then.</HmsNotice>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '10px' }}>
                  <HmsButton icon={Save} block onClick={() => saveDraft()}>
                    Save notes
                  </HmsButton>
                  {asAssistant ? (
                    <HmsButton variant="primary" block onClick={() => act.goTo('queue')}>
                      Back to queue
                    </HmsButton>
                  ) : (
                    <HmsButton variant="primary" icon={CheckCircle2} block onClick={nextPatient}>
                      Close — next patient
                    </HmsButton>
                  )}
                </div>
              </>
            ) : (
            <>
            {problems.length > 0 && <div style={{ fontSize: '12px', color: HMS.textSecondary }}>{asAssistant ? 'Before signing, the doctor needs' : 'To complete, add'} {problems.join(', ')}.</div>}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px' }}>
              <HmsButton icon={Save} block onClick={() => saveDraft()}>
                Save draft
              </HmsButton>
              <HmsButton icon={FlaskConical} block disabled={!d.labTests.length && !d.radiology.length} title="Order the tests now; the patient comes back with the reports" onClick={() => setConfirmTests(true)}>
                Send for tests
              </HmsButton>
              {asAssistant ? (
                <HmsButton variant="primary" icon={Send} block disabled={busy} title="The doctor checks it, then signs and closes" onClick={() => void sendToDoctor()}>
                  Send to doctor to sign
                </HmsButton>
              ) : (
                <HmsButton variant="primary" icon={d.referTo ? Send : CheckCircle2} block disabled={problems.length > 0 || busy || isCalledIn(t)} title={isCalledIn(t) ? 'Start when the patient is in the room' : undefined} onClick={complete}>
                  {busy ? 'Saving…' : ready ? 'Sign & close' : 'Complete consultation'}
                </HmsButton>
              )}
            </div>
            </>
            )}
          </div>
        </section>
        {confirmTests && (
          <HmsModal
            title={`Send ${t.patient} for tests?`}
            description="The tests are ordered now and their charges go to the cash counter. The patient leaves your room and comes back to your queue when every report is signed; your notes are kept."
            onClose={() => setConfirmTests(false)}
            footer={
              <>
                <HmsButton onClick={() => setConfirmTests(false)}>Cancel</HmsButton>
                <HmsButton variant="primary" icon={FlaskConical} onClick={sendForTests}>
                  Confirm — send for tests
                </HmsButton>
              </>
            }
          >
            <HmsSection title="Ordering">
              {[...d.labTests.map((n) => [n, destinationOf(n, false)]), ...d.radiology.map((n) => [n, destinationOf(n, true)])].map(([n, desk], i, arr) => (
                <HmsRow key={n} label={n} value={desk} last={i === arr.length - 1} />
              ))}
            </HmsSection>
            <div style={{ marginTop: '10px', fontSize: '13px', color: HMS.textSecondary }}>Priority: {d.orderPriority.toLowerCase()}</div>
          </HmsModal>
        )}

        {/* ---------- right: reports & alerts (new look: one patient file column) ---------- */}
        {v2 ? (
          <aside aria-label="Patient file" style={COL}>
            <ResultsWaiting uhid={t.uhid} />
            {patientFile}
            {reportsCol}
          </aside>
        ) : (
          <aside aria-label="Reports and alerts" style={COL}>
            {reportsCol}
          </aside>
        )}
      </div>
      {ack && (
        <CritAckModal
          order={ack}
          doctor={doctor.name}
          onClose={() => setAck(null)}
          onDone={() => {
            setAck(null);
            data.reload();
            act.notify(`Critical ${ack.testName} acknowledged`);
          }}
        />
      )}
    </>
  );
};


/** A suggestion list drawn over the page under its input (`anchor`): the sections around the inputs hide anything that
 *  spills out of them, which cut these lists off. */
const FloatingList: React.FC<{ anchor: React.RefObject<HTMLElement | null>; show: boolean; style?: React.CSSProperties; children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>> = ({ anchor, show, style, children, ...rest }) => {
  const [at, setAt] = useState<{ top: number; left: number; width: number } | null>(null);
  useEffect(() => {
    if (!show) return;
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (r) setAt({ top: r.bottom + 4, left: r.left, width: r.width });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
  }, [show, anchor]);
  if (!show || !at) return null;
  return createPortal(<div {...rest} style={{ ...style, position: 'fixed', zIndex: 1000, top: at.top, left: at.left, width: at.width }}>{children}</div>, document.body);
};

/** Diagnosis box with common ICD-10 suggestions in the HMS style (not the browser's own popup). */
const DiagnosisInput: React.FC<{ value: string; onChange: (v: string, code?: string) => void }> = ({ value, onChange }) => {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const q = value.trim().toLowerCase();
  // closest first: a word starting with what was typed, then the ICD code, then the letters anywhere in the name
  // (one letter matched "anywhere" left the same list on screen, so typing looked like it did nothing)
  const rank = ([code, name]: [string, string]) =>
    name.toLowerCase().startsWith(q) ? 0 : name.toLowerCase().split(/[\s,()\-/]+/).some((w) => w.startsWith(q)) ? 1 : code.toLowerCase().startsWith(q) ? 2 : name.toLowerCase().includes(q) ? 3 : 9;
  const hits = (q ? ICD10.map((x) => [x, rank(x)] as const).filter(([, r]) => r < 9).sort((a, b) => a[1] - b[1]).map(([x]) => x) : ICD10).slice(0, 8);
  const pick = (code: string, name: string) => {
    onChange(name, code);
    setOpen(false);
  };
  const box = useRef<HTMLInputElement>(null);
  return (
    <div style={{ position: 'relative' }}>
      <input
        ref={box}
        id="cs-dx"
        style={INPUT}
        value={value}
        autoComplete="off"
        role="combobox"
        aria-expanded={open && hits.length > 0}
        aria-controls="cs-dx-list"
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setHi(0);
        }}
        onKeyDown={(e) => {
          if (!open || !hits.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, hits.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === 'Enter') { e.preventDefault(); pick(hits[hi][0], hits[hi][1]); }
          else if (e.key === 'Escape') setOpen(false);
        }}
        placeholder="Type or pick a common diagnosis"
      />
      <FloatingList anchor={box} show={open && hits.length > 0} id="cs-dx-list" role="listbox" style={{ background: '#ffffff', border: `1px solid ${HMS.border}`, borderRadius: '10px', boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)', maxHeight: '280px', overflowY: 'auto' }}>
          {hits.map(([code, name], i) => (
            <button
              key={code}
              type="button"
              role="option"
              aria-selected={i === hi}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setHi(i)}
              onClick={() => pick(code, name)}
              style={{ width: '100%', display: 'flex', justifyContent: 'space-between', gap: '12px', padding: '9px 12px', border: 'none', borderBottom: `1px solid ${HMS.divider}`, background: i === hi ? HMS.primaryTint : '#ffffff', cursor: 'pointer', fontSize: '13px', color: HMS.text, textAlign: 'left' }}
            >
              <span>{name}</span>
              <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: '12px', color: HMS.textSecondary }}>{code}</span>
            </button>
          ))}
      </FloatingList>
    </div>
  );
};
