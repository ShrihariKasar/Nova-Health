// Discharge desk of the IPD patient panel (HMS design, no pop-up). Sends exactly what DischargeDeskModal sent:
// start discharge and three steps (simplified 24 Nov 2026: no department approvals; what is still pending shows as a
// warning): 1 the doctor signs the summary, 2 Billing settles (read-only here), 3 Patient left (bedside checks + exit pass),
// physical exit, non-standard discharges, terminal bed cleaning and the medical-records dossier.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, CheckCircle2, Circle, DoorOpen, FileSignature, LogOut, Plus, Printer, Save, ShieldCheck, Sparkles, Trash2, X } from 'lucide-react';import { HMS, INPUT, HmsBadge, HmsButton, HmsField, HmsNotice, HmsToggle } from '../../components/hms';
import { useAuth } from '../../context/AuthContext';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { brandName } from '../../components/onboarding/useHospitalBrand';
import { dischargeSummaryHtml } from './ipdRules';
import { RoleType } from '../../types';
import { ipdService } from '../../services/ipdService';
import type {
  DischargeGateClearanceRecord, DischargeSummaryRecord, InpatientAdmissionRecord, MedicalRecordsDossierRecord, NonStandardDischargeRecord,
  TerminalBedCleaningTicketRecord,
} from '../../services/ipdService';
import { Actions, AREA, Body, Choice, Grid, GridButton, Muted, SubHead, Table } from './sectionParts';

type Adm = InpatientAdmissionRecord;
type Med = { medicineName: string; dosage: string; frequency: string; duration: string; instructions: string };
const when = (s?: string | null) => (s ? new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const rs = (n?: string | number | null) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const apiError = (e: unknown, fallback: string) => (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;
const txt = (v: string, set: (x: string) => void, ph?: string) => <input style={INPUT} value={v} onChange={(e) => set(e.target.value)} placeholder={ph} />;
const area = (v: string, set: (x: string) => void, ph?: string) => <textarea style={AREA} value={v} onChange={(e) => set(e.target.value)} placeholder={ph} />;

/* The clearance read (GET .../discharge-clearance) answers with the whole discharge record, the gates nested and in
   snake_case: { gate_clearance: { gate1_clinical: {...}, gate2_department_nocs: {...}, gate3_financial, exit_gate_pass } }.
   The gate actions answer with the flat record. Both become the flat record here. */
type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const sAny = (s: unknown) => s as Raw;
type OpenSurgery = { bookingNumber: string; procedure: string; status: string; waiting: string };

function toClearance(raw: unknown): DischargeGateClearanceRecord | null {
  const r = raw as Raw | null;
  if (!r) return null;
  if (!r.gate_clearance && !r.gate1_clinical) return r as DischargeGateClearanceRecord;   // already flat
  const g: Raw | null = r.gate_clearance ?? r;
  if (!g || !g.id) return null;
  const c = g.gate1_clinical || {}, n = g.gate2_department_nocs || {}, f = g.gate3_financial || {}, x = g.exit_gate_pass || {};
  const ph = n.pharmacy || {}, lab = n.lab || {}, rad = n.radiology || {}, nu = n.nursing || {};
  return {
    id: g.id, admissionId: '', admissionNumber: '', dischargeType: g.discharge_type, initiatedAt: g.initiated_at, initiatedBy: null, initialNotes: '',
    clinicalCleared: !!c.cleared, clinicalClearedAt: c.cleared_at, clinicalClearedBy: null, dischargeSummarySigned: !!c.summary_signed, clinicalNotes: c.notes || '',
    pharmacyCleared: !!ph.cleared, pharmacyClearedAt: ph.cleared_at, pharmacyClearedBy: null, pharmacyUnusedMedicationsReturned: !!ph.unconsumed_meds_returned,
    pharmacyPendingIndentsResolved: !!ph.cleared, pharmacyNotes: ph.notes || '',
    labCleared: !!lab.cleared, labClearedAt: lab.cleared_at, labClearedBy: null, labPendingTestsResolved: !!lab.pending_tests_resolved, labNotes: lab.notes || '',
    radiologyCleared: !!rad.cleared, radiologyClearedAt: rad.cleared_at, radiologyClearedBy: null, radiologyNotes: rad.notes || '',
    nursingCleared: !!nu.cleared, nursingClearedAt: nu.cleared_at, nursingClearedBy: null, cannulaRemoved: !!nu.cannula_removed,
    linenAndBadgesCollected: !!nu.linen_and_badges_collected, dischargeSummaryHandedOver: !!nu.discharge_summary_handed_over,
    dischargeVitalsStable: !!nu.discharge_vitals_stable, nursingNotes: nu.notes || '',
    bloodBankCleared: !!n.blood_bank?.cleared, bloodBankClearedAt: n.blood_bank?.cleared_at ?? null,
    billingCleared: !!f.cleared, billingClearedAt: f.cleared_at, billingClearedBy: f.cleared_by || null, finalBillAmount: String(f.bill_amount ?? 0),
    depositApplied: String(f.deposit_applied ?? 0), tpaSettled: String(f.tpa_settled ?? 0), patientPaid: String(f.patient_paid ?? 0), billingNotes: f.notes || '',
    billingReceipt: f.receipt || '', billingWithBalanceDue: !!f.with_balance_due,
    gatePassIssued: !!x.gate_pass_issued, gatePassNumber: x.gate_pass_number, gatePassIssuedAt: x.issued_at, physicalExitConfirmed: !!x.physical_exit_confirmed,
    physicalExitAt: x.exit_confirmed_at, securityGuardName: x.guard_name || '', securityExitGate: x.exit_gate || '', isAllGatesCleared: !!g.is_all_gates_cleared,
  };
}

/** One gate row: done tick, label, who / when, and its action on the right. */
const Gate: React.FC<{ done: boolean; label: string; note?: string; children?: React.ReactNode }> = ({ done, label, note, children }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 0', borderTop: `1px solid ${HMS.divider}`, flexWrap: 'wrap' }}>
    {done ? <CheckCircle2 size={18} color="#16a34a" /> : <Circle size={18} color="#9ca3af" />}
    <div style={{ flex: 1, minWidth: '200px' }}>
      <div style={{ fontSize: '14px', fontWeight: 600 }}>{label}</div>
      {note && <Muted>{note}</Muted>}
    </div>
    {children}
  </div>
);

// 23 Nov 2026 (discharge redesign): the money is settled only at Billing → Discharges to settle; this gate shows it,
// read-only, and refreshes on its own so the ward sees the moment Billing clears the stay
const GATE_POLL_MS = 30000;
const Waiting: React.FC<{ who: string }> = ({ who }) => (
  <span style={{ fontSize: '12px', color: '#64748b', whiteSpace: 'nowrap' }}>Waiting for {who}</span>
);

/** `summaryOnly`: a care-team doctor from My patients reviews and signs the discharge summary; the gates stay with IPD. */
export const DischargeSection: React.FC<{ admission: Adm; onChanged: () => void; summaryOnly?: boolean }> = ({ admission, onChanged, summaryOnly }) => {
  const { user } = useAuth();
  const v2 = useUiPrefs().theme === 'v2';
  // a doctor signs the summary; ward staff write and save the draft
  const canSign = user?.role === RoleType.DOCTOR || user?.role === RoleType.SURGEON;
  const [view, setView] = useState(summaryOnly ? 'SUMMARY' : 'GATES');
  const [openSurgeries, setOpenSurgeries] = useState<OpenSurgery[]>([]);
  const [cl, setCl] = useState<DischargeGateClearanceRecord | null>(null);
  const [summary, setSummary] = useState<DischargeSummaryRecord | null>(null);
  const [nonStd, setNonStd] = useState<NonStandardDischargeRecord | null>(null);
  const [tickets, setTickets] = useState<TerminalBedCleaningTicketRecord[]>([]);
  const [mrd, setMrd] = useState<MedicalRecordsDossierRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // new look: the signed summary the patient takes home, printed from the browser (docs/HEALTHRAY_GAP.md section 18)
  const printSummary = () => {
    if (!summary) return;
    const w = window.open('', '_blank', 'width=800,height=900');
    if (!w) return setError('Allow pop-ups to print the discharge summary.');
    const day = (x?: string | null) => (x ? new Date(x).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
    const r = sAny(summary);
    w.document.write(dischargeSummaryHtml({
      hospital: brandName('North Hospital'), number: summary.summaryNumber || '', patient: admission.patientName, uhid: admission.uhid,
      admissionNumber: admission.admissionNumber, ward: [admission.wardName, admission.bedNumber].filter(Boolean).join(' · '),
      consultant: summary.consultantName || admission.doctor || '—', admitted: day(admission.admissionDate), discharged: day(admission.dischargeDate) || 'Still in hospital',
      condition: (summary.dischargeCondition || '').replace(/_/g, ' ').toLowerCase(), finalDiagnosis: summary.finalDiagnosis || admission.admittingDiagnosis || '',
      course: summary.hospitalCourse || '', procedures: r.proceduresSummary || summary.proceduresPerformedSummary || '',
      investigations: r.investigationsSummary || summary.investigationFindingsSummary || '',
      medicines: (summary.dischargeMedications || []).map((m) => ({ name: m.medicineName, dose: m.dosage, frequency: m.frequency, duration: m.duration, instructions: m.instructions })),
      diet: summary.dietaryAdvice || '', activity: summary.activityRestrictions || '', redFlags: summary.emergencyRedFlags || '',
      followUpDate: day(summary.followUpDate), followUp: summary.followUpInstructions || '',
      signedBy: r.signedByName || summary.signedBy || '', signedAt: summary.signedAt ? when(summary.signedAt) : '',
    }));
    w.document.close();
  };
  const [done, setDone] = useState('');
  // nursing checklist (ticked by the nurse, never pre-ticked)
  const [cannula, setCannula] = useState(false);
  const [linen, setLinen] = useState(false);
  const [handed, setHanded] = useState(false);
  const [stable, setStable] = useState(false);
  const [guard, setGuard] = useState('');
  const [guardId, setGuardId] = useState('');   // the guard's staff ID from the HR staff register
  const [gate, setGate] = useState('');
  // what is still pending on the stay (lab / imaging results, medicine returns); shown, never blocks (24 Nov 2026)
  const [warnings, setWarnings] = useState<{ kind: string; text: string; amount: number }[]>([]);
  // summary
  const [dx, setDx] = useState(admission.admittingDiagnosis || '');
  const [course, setCourse] = useState('');
  const [procs, setProcs] = useState('');
  const [invs, setInvs] = useState('');
  const [condition, setCondition] = useState('STABLE');
  const [meds, setMeds] = useState<Med[]>([]);
  const [diet, setDiet] = useState('');
  const [activity, setActivity] = useState('');
  const [redFlags, setRedFlags] = useState('');
  const [fuDate, setFuDate] = useState('');
  const [fuText, setFuText] = useState('');
  const [mName, setMName] = useState('');
  // F12 (14 Dec 2026): the take-home medicine box suggests the pharmacy formulary as the doctor types; any name can
  // still be added (a medicine the hospital does not stock is bought outside)
  const [homeFormulary, setHomeFormulary] = useState<{ id: string; name: string; item_code: string; unit_price: string; available_stock?: number }[]>([]);
  const typeHomeMed = (value: string) => {
    setMName(value);
    if (homeFormulary.some((m) => m.name === value)) return;
    if (value.trim().length >= 2) ipdService.searchFormulary(value.trim()).then(setHomeFormulary).catch(() => setHomeFormulary([]));
    else setHomeFormulary([]);
  };
  const [mDose, setMDose] = useState('');
  const [mFreq, setMFreq] = useState('');
  const [mDur, setMDur] = useState('');
  const [mNote, setMNote] = useState('');
  // non-standard
  const [nsType, setNsType] = useState('LAMA');
  const [lamaReason, setLamaReason] = useState('');
  const [lamaName, setLamaName] = useState('');
  const [lamaPhone, setLamaPhone] = useState('');
  const [lamaRel, setLamaRel] = useState('');
  const [lamaRisks, setLamaRisks] = useState(false);
  const [absLoc, setAbsLoc] = useState('');
  const [absSec, setAbsSec] = useState(false);
  const [absDd, setAbsDd] = useState('');
  const [absBelong, setAbsBelong] = useState('');
  const [dImm, setDImm] = useState('');
  const [dAnt, setDAnt] = useState('');
  const [dUnd, setDUnd] = useState('');
  const [dBy, setDBy] = useState('');
  const [dMccd, setDMccd] = useState(false);
  const [dMccdNo, setDMccdNo] = useState('');
  const [dBody, setDBody] = useState('');
  const [dCold, setDCold] = useState('');
  const [tHosp, setTHosp] = useState('');
  const [tDoc, setTDoc] = useState('');
  const [tAmb, setTAmb] = useState('MOBILE_ICU_VENTILATOR');
  const [tPara, setTPara] = useState('');
  // MRD (gap §30.6 I1: every field starts blank; the grey hint is an example, never saved)
  const [icd, setIcd] = useState('');
  const [icdDesc, setIcdDesc] = useState('');
  const [drg, setDrg] = useState('');
  const [shelf, setShelf] = useState('');

  const load = useCallback(async () => {
    // before discharge starts the server can answer with an empty record: only a record with an id counts
    const real = <T extends { id?: string }>(x: T | null | undefined): T | null => (x && x.id ? x : null);
    const raw = await ipdService.getDischargeClearance(admission.id).catch(() => null);
    setOpenSurgeries(((raw as { open_surgeries?: OpenSurgery[] } | null)?.open_surgeries) || []);
    setWarnings(((raw as { warnings?: { kind: string; text: string; amount: number }[] } | null)?.warnings) || []);
    const c = real(toClearance(raw));
    setCl(c);
    if (c) { setCannula(c.cannulaRemoved); setLinen(c.linenAndBadgesCollected); setHanded(c.dischargeSummaryHandedOver); setStable(c.dischargeVitalsStable); }
    const s = real(await ipdService.getDischargeSummary(admission.id).catch(() => null));
    setSummary(s);
    if (s) {
      setDx(s.finalDiagnosis || admission.admittingDiagnosis || ''); setCourse(s.hospitalCourse || ''); setProcs(sAny(s).proceduresSummary || s.proceduresPerformedSummary || '');
      setInvs(sAny(s).investigationsSummary || s.investigationFindingsSummary || ''); setCondition(s.dischargeCondition || 'STABLE'); setMeds(s.dischargeMedications || []);
      if (s.dietaryAdvice) setDiet(s.dietaryAdvice);
      if (s.activityRestrictions) setActivity(s.activityRestrictions);
      if (s.emergencyRedFlags) setRedFlags(s.emergencyRedFlags);
      if (s.followUpDate) setFuDate(s.followUpDate);
      if (s.followUpInstructions) setFuText(s.followUpInstructions);
    }
    setNonStd(real(await ipdService.getNonStandardDischarge(admission.id).catch(() => null)));
    const t = await ipdService.getCleaningTickets({ wardId: admission.currentWardId || undefined }).catch(() => []);
    setTickets(Array.isArray(t) ? t : []);
    // the server answers {has_dossier, dossier}; the dossier itself is inside
    const mRaw = await ipdService.getAdmissionMrdDossier(admission.id).catch(() => null) as unknown as { dossier?: MedicalRecordsDossierRecord } | MedicalRecordsDossierRecord | null;
    const m = real(mRaw && 'dossier' in mRaw ? mRaw.dossier : (mRaw as MedicalRecordsDossierRecord | null));
    setMrd(m);
    if (m) {
      if (m.primaryIcd10Code) setIcd(m.primaryIcd10Code);
      if (m.primaryIcd10Description) setIcdDesc(m.primaryIcd10Description);
      if (m.drgClassification) setDrg(m.drgClassification);
      if (m.physicalArchiveLocation) setShelf(m.physicalArchiveLocation);
    }
  }, [admission.id, admission.admittingDiagnosis, admission.currentWardId]);
  useEffect(() => { void load(); }, [load]);
  // while the stay waits for Billing or the exit pass, re-read only the gates (Billing's clearance shows up here by itself)
  const waitingOnGates = !!cl && !cl.gatePassIssued;
  useEffect(() => {
    if (!waitingOnGates) return;
    const t = window.setInterval(async () => {
      const raw = await ipdService.getDischargeClearance(admission.id).catch(() => null);
      const c = toClearance(raw);
      if (c && c.id) setCl(c);
      if (raw) setWarnings(((raw as { warnings?: { kind: string; text: string; amount: number }[] }).warnings) || []);
    }, GATE_POLL_MS);
    return () => window.clearInterval(t);
  }, [waitingOnGates, admission.id]);

  const run = async (fn: () => Promise<unknown>, ok: string | ((x: any) => string), fail: string) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    setBusy(true); setError(''); setDone('');
    try { const x = await fn(); setDone(typeof ok === 'string' ? ok : ok(x)); await load(); onChanged(); return true; }
    catch (e) { setError(apiError(e, fail)); return false; }
    finally { setBusy(false); }
  };

  const start = () => run(() => ipdService.initiateDischarge(admission.id, {
    dischargeType: 'STANDARD', initialNotes: `Discharge initiated for ${admission.patientName} (${admission.admissionNumber}).`,
  }), 'Discharge started.', 'Could not start the discharge.');
  // F13 (14 Dec 2026): the medicine in the boxes as a line (null when no name); Save and Sign keep one that was typed
  // but not added with "+ Add", instead of dropping it
  const homeLine = (): Med | null => (mName.trim() ? { medicineName: mName.trim(), dosage: mDose.trim(), frequency: mFreq, duration: mDur, instructions: mNote } : null);
  const saveSummary = async (signNow: boolean) => {
    const pending = homeLine();
    const ok = await run(() => ipdService.updateClinicalGate(admission.id, {
    signNow, dischargeCondition: condition, finalDiagnosis: dx, hospitalCourse: course, proceduresSummary: procs, investigationsSummary: invs,
    dischargeMedications: pending ? [...meds, pending] : meds, dietaryAdvice: diet, activityRestrictions: activity, emergencyRedFlags: redFlags, followUpDate: fuDate || null,
    followUpInstructions: fuText,
    // signing: the server names the doctor who actually signed (not the admitting doctor)
    ...(signNow ? {} : { clinicalNotes: 'Draft clinical discharge summary updated.' }),
  }), `${signNow ? 'Summary signed: clinical gate cleared.' : 'Summary draft saved.'}${pending ? ` ${pending.medicineName} was added to the medicines to take home.` : ''}`, 'Could not save the summary.');
    if (ok && pending) { setMName(''); setMDose(''); setMFreq(''); setMDur(''); setMNote(''); }
  };
  const exit = () => {
    if (guard.trim().length < 3 || !guardId.trim()) { setError("Enter the security guard's full name and staff ID."); return; }
    if (!cl?.nursingCleared && (!cannula || !linen)) { setError('Tick "Cannula removed" and "Linen and badges collected" first.'); return; }
    void run(() => ipdService.confirmPhysicalExit(admission.id, {
      guardName: guard.trim(), guardStaffId: guardId.trim(), exitGate: gate,
      checklist: { cannulaRemoved: cannula, linenAndBadgesCollected: linen, dischargeSummaryHandedOver: handed, dischargeVitalsStable: stable },
    }), (x) => `Patient left by ${gate}. Bed ${admission.bedNumber} sent for cleaning (ticket ${x?.cleaning_ticket_number || ''}).`, 'Could not confirm the exit.');
  };
  const recordNonStandard = () => {
    const p: Record<string, unknown> = { dischargeType: nsType, notes: `Non-standard discharge (${nsType}) executed.` };
    if (nsType === 'LAMA' || nsType === 'DAMA') Object.assign(p, { lamaReason, lamaAttendantName: lamaName.trim(), lamaAttendantPhone: lamaPhone, lamaAttendantRelationship: lamaRel, lamaClinicalRisksExplained: lamaRisks });
    else if (nsType === 'ABSCONDED') Object.assign(p, { abscondedLastSeenLocation: absLoc, abscondedSecurityInformed: absSec, abscondedPoliceDdNumber: absDd, abscondedBelongingsInventory: absBelong });
    else if (nsType === 'EXPIRED') Object.assign(p, { expiredImmediateCause: dImm, expiredAntecedentCause: dAnt, expiredUnderlyingCause: dUnd, expiredPronouncedBy: dBy.trim(),
      expiredMccdIssued: dMccd, expiredMccdNumber: dMccdNo, expiredBodyHandedOverTo: dBody, expiredMortuaryColdRoomNumber: dCold });
    else if (nsType === 'TRANSFERRED_OUT') Object.assign(p, { transferReceivingHospital: tHosp, transferAcceptingDoctor: tDoc, transferAmbulanceTier: tAmb, transferParamedicHandover: tPara });
    void run(() => ipdService.createNonStandardDischarge(admission.id, p), `${nsType.replace('_', ' ')} discharge recorded.`, 'Could not record the discharge.');
  };
  const saveMrd = (sealNow: boolean) => run(() => ipdService.codeAndSealMrdDossier(admission.id, {
    primaryIcd10Code: icd, primaryIcd10Description: icdDesc, drgClassification: drg, physicalArchiveLocation: shelf, sealNow,
    notes: sealNow ? 'Statutory digital integrity seal generated with SHA-256.' : 'MRD coding in progress.',
  }), (x) => (sealNow ? `Dossier ${x?.dossierNumber} sealed and archived.` : 'Coding saved.'), 'Could not update the records dossier.');

  const by = (who?: string | null, at?: string | null) => [who, when(at)].filter(Boolean).join(' · ');

  return (
    <Body>
      {!summaryOnly && <Choice value={view} onChange={(v) => { setView(v); setError(''); setDone(''); }} options={[
        ['GATES', 'Gates & exit'], ['SUMMARY', summary?.isDigitallySigned ? 'Summary (signed)' : 'Summary'], ['OTHER', 'Other discharge'],
        ['CLEANING', `Bed cleaning (${tickets.filter((t) => t.status !== 'SANITIZED_CLEAN').length})`], ['MRD', 'Medical records'],
      ]} />}

      {view === 'GATES' && (!cl ? (
        <>
          <Muted>Discharge hasn't started. Starting it adds any missing bed-days to the bill and opens the clearance gates.</Muted>
          <Actions><HmsButton variant="primary" icon={DoorOpen} onClick={() => void start()} disabled={busy}>Start discharge</HmsButton></Actions>
        </>
      ) : (
        <div>
          <Muted>Started {by(cl.initiatedBy, cl.initiatedAt)} · {String(cl.dischargeType || '').toLowerCase()}</Muted>
          {openSurgeries.length > 0 && (
            <HmsNotice tone="red">
              Surgery not closed: {openSurgeries.map((o) => `${o.bookingNumber} ${o.procedure}: ${o.waiting}`).join(' · ')}. Its charges must reach the bill before Billing can settle.
            </HmsNotice>
          )}
          {warnings.length > 0 && !cl.physicalExitConfirmed && (
            <HmsNotice tone="amber">
              <strong>Still pending (does not stop the discharge):</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>{warnings.map((w, i) => <li key={i}>{w.text}</li>)}</ul>
            </HmsNotice>
          )}
          <Gate done={cl.clinicalCleared} label="1 · Doctor signed the discharge summary" note={cl.clinicalCleared ? by(cl.clinicalClearedBy, cl.clinicalClearedAt) : 'Write it on the Summary tab; the doctor signs it. Pending results are added to it.'}>
            {!cl.clinicalCleared && <HmsButton size="sm" icon={FileSignature} onClick={() => setView('SUMMARY')}>Open summary</HmsButton>}
          </Gate>
          <Gate done={cl.billingCleared} label="2 · Billing settled" note={cl.billingCleared
            ? `Cleared by Billing${cl.billingClearedBy || cl.billingClearedAt ? ` · ${by(cl.billingClearedBy, cl.billingClearedAt)}` : ''}${cl.billingReceipt ? ` · receipt ${cl.billingReceipt}` : ''}${cl.billingWithBalanceDue ? ' · balance due approved by the billing supervisor' : ''} · bill ${rs(cl.finalBillAmount)}, deposit ${rs(cl.depositApplied)}, paid ${rs(cl.patientPaid)}`
            : 'The cashier settles the bill at Billing → Discharges to settle; this ticks itself when they do'}>
            {!cl.billingCleared && <Waiting who="Billing" />}
          </Gate>
          <Gate done={cl.physicalExitConfirmed} label="3 · Patient left the hospital"
            note={cl.physicalExitConfirmed
              ? `${cl.gatePassNumber ? `Exit pass ${cl.gatePassNumber} · ` : ''}${cl.securityExitGate} · ${cl.securityGuardName} · ${when(cl.physicalExitAt)}`
              : (cl.clinicalCleared && cl.billingCleared) || cl.gatePassIssued
                ? 'Tick the bedside checks, then confirm with the security guard. The exit pass is issued here.'
                : 'Opens when the doctor has signed and Billing has settled'} />
          {((cl.clinicalCleared && cl.billingCleared) || cl.gatePassIssued) && !cl.physicalExitConfirmed && (
            <>
              {!cl.nursingCleared && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '8px', padding: '4px 0 10px 28px' }}>
                  <HmsToggle checked={cannula} onChange={setCannula} label="Cannula removed" showLabel />
                  <HmsToggle checked={linen} onChange={setLinen} label="Linen and badges collected" showLabel />
                  <HmsToggle checked={handed} onChange={setHanded} label="Summary handed to the patient" showLabel />
                  <HmsToggle checked={stable} onChange={setStable} label="Vitals stable for discharge" showLabel />
                </div>
              )}
              <Grid cols="minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr) auto">
                <HmsField label="Security guard (full name)" required>{txt(guard, setGuard)}</HmsField>
                <HmsField label="Guard staff ID" required hint="Checked against the HR staff register">{txt(guardId, setGuardId)}</HmsField>
                <HmsField label="Exit gate">{txt(gate, setGate, 'e.g. Main gate')}</HmsField>
                <GridButton><HmsButton variant="primary" icon={LogOut} onClick={exit} disabled={busy}>Confirm patient left</HmsButton></GridButton>
              </Grid>
            </>
          )}
        </div>
      ))}

      {view === 'SUMMARY' && (
        <>
          {summary?.isDigitallySigned && <HmsNotice tone="green">Signed {summary.signedAt ? when(summary.signedAt) : ''}{(sAny(summary).signedByName || summary.signedBy) ? ` by ${sAny(summary).signedByName || summary.signedBy}` : ''}. Changes need a new signature.</HmsNotice>}
          {v2 && summary?.isDigitallySigned && <div><HmsButton size="sm" icon={Printer} onClick={printSummary}>Print discharge summary</HmsButton></div>}
          {summary?.draftedBy && (
            <HmsNotice tone="blue">
              Written by {summary.draftedBy}{summary.draftedAt ? `, ${when(summary.draftedAt)}` : ''}
              {summary.editedBy && (summary.editedBy !== summary.draftedBy || summary.editedAt !== summary.draftedAt)
                ? ` · last edited by ${summary.editedBy}${summary.editedAt ? `, ${when(summary.editedAt)}` : ''}` : ''}
              {!summary.isDigitallySigned && canSign ? '. Review it and sign.' : '.'}
            </HmsNotice>
          )}
          <Grid min={240}>
            <HmsField label="Final diagnosis">{txt(dx, setDx)}</HmsField>
            <HmsField label="Condition at discharge">
              <select style={INPUT} value={condition} onChange={(e) => setCondition(e.target.value)}>
                {[['STABLE', 'Stable / improved'], ['CURED', 'Cured'], ['CRITICAL', 'Critical / guarded'], ['DECEASED', 'Deceased']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </HmsField>
          </Grid>
          <Grid min={260}>
            <HmsField label="Course in hospital">{area(course, setCourse, 'Admitted with…, treated with…, recovered…')}</HmsField>
            <HmsField label="Procedures">{area(procs, setProcs)}</HmsField>
            <HmsField label="Key investigation findings">{area(invs, setInvs)}</HmsField>
            <HmsField label="Warning signs: come back at once if">{area(redFlags, setRedFlags, 'e.g. Come back at once for fever over 101°F, chest pain or breathlessness')}</HmsField>
          </Grid>
          <SubHead>Medicines to take home ({meds.length})</SubHead>
          {meds.length > 0 && <Table head={['Medicine', 'Dose', 'How often', 'For', '']} rows={meds.map((m, i) => [m.medicineName, m.dosage, m.frequency, m.duration,
            <HmsButton key="x" size="sm" variant="secondary" icon={Trash2} onClick={() => setMeds(meds.filter((_, j) => j !== i))}>Remove</HmsButton>])} />}
          <Grid cols="minmax(0, 2fr) repeat(4, minmax(0, 1fr)) auto">
            <HmsField label="Medicine">
              <input style={INPUT} list="discharge-home-formulary" value={mName} onChange={(e) => typeHomeMed(e.target.value)} placeholder="Search the formulary or type" aria-label="Medicine to take home" />
              <datalist id="discharge-home-formulary">
                {homeFormulary.map((m) => (
                  <option key={m.id} value={m.name}>{[m.item_code, typeof m.available_stock === 'number' ? (m.available_stock > 0 ? 'in stock' : 'out of stock') : ''].filter(Boolean).join(' · ')}</option>
                ))}
              </datalist>
            </HmsField>
            <HmsField label="Dose">{txt(mDose, setMDose, '1 tab')}</HmsField>
            <HmsField label="How often">{txt(mFreq, setMFreq, 'e.g. 1-0-1')}</HmsField>
            <HmsField label="For">{txt(mDur, setMDur, 'e.g. 5 days')}</HmsField>
            <HmsField label="Note">{txt(mNote, setMNote, 'e.g. After food')}</HmsField>
            <GridButton><HmsButton icon={Plus} onClick={() => {
              const line = homeLine();
              if (!line) return;
              setMeds([...meds, line]);
              setMName(''); setMDose('');
            }}>Add</HmsButton></GridButton>
          </Grid>
          <Grid min={260}>
            <HmsField label="Diet">{txt(diet, setDiet, 'e.g. Balanced diet, plenty of fluids')}</HmsField>
            <HmsField label="Activity">{txt(activity, setActivity, 'e.g. Walk as able; no heavy lifting for 2 weeks')}</HmsField>
          </Grid>
          <Grid cols="minmax(0, 1fr) minmax(0, 3fr)">
            <HmsField label="Follow-up date"><input type="date" style={INPUT} value={fuDate} onChange={(e) => setFuDate(e.target.value)} /></HmsField>
            <HmsField label="Follow-up instructions">{txt(fuText, setFuText, 'e.g. Review in OPD after 5 to 7 days')}</HmsField>
          </Grid>
          <Actions>
            <HmsButton variant="secondary" icon={Save} onClick={() => void saveSummary(false)} disabled={busy || !cl}>Save draft</HmsButton>
            {canSign && <HmsButton variant="primary" icon={FileSignature} onClick={() => void saveSummary(true)} disabled={busy || !cl}>Sign summary</HmsButton>}
          </Actions>
          {!canSign && cl && !summary?.isDigitallySigned && <Muted>Save the draft; {admission.doctor ? `Dr. ${admission.doctor.replace(/^Dr\.?\s*/i, '')}` : 'the treating doctor'} reviews and signs it from My patients (or an IPD doctor from here).</Muted>}
          {!cl && <Muted>{summaryOnly ? 'The ward starts the discharge first; then you can save and sign the summary here.' : 'Start the discharge (Gates & exit) before saving the summary.'}</Muted>}
        </>
      )}

      {view === 'OTHER' && (nonStd ? (
        <HmsNotice tone="amber">{String(nonStd.dischargeType || '').replace(/_/g, ' ')} discharge recorded {when(nonStd.departureTimestamp)}.</HmsNotice>
      ) : (
        <>
          <Muted>For a patient who leaves against advice, absconds, dies or is transferred out. This replaces the standard discharge.</Muted>
          <HmsField label="Type"><Choice value={nsType} onChange={setNsType} options={[['LAMA', 'LAMA'], ['DAMA', 'DAMA'], ['ABSCONDED', 'Absconded'], ['EXPIRED', 'Death'], ['TRANSFERRED_OUT', 'Transfer out']]} /></HmsField>
          {(nsType === 'LAMA' || nsType === 'DAMA') && (
            <>
              <HmsField label="Reason">{txt(lamaReason, setLamaReason, 'Why the patient is leaving')}</HmsField>
              <Grid min={200}>
                <HmsField label="Attendant name">{txt(lamaName, setLamaName)}</HmsField>
                <HmsField label="Phone">{txt(lamaPhone, setLamaPhone)}</HmsField>
                <HmsField label="Relationship">{txt(lamaRel, setLamaRel, 'e.g. Spouse')}</HmsField>
              </Grid>
              <HmsToggle checked={lamaRisks} onChange={setLamaRisks} label="The risks of leaving were explained" showLabel />
            </>
          )}
          {nsType === 'ABSCONDED' && (
            <Grid min={240}>
              <HmsField label="Last seen at">{txt(absLoc, setAbsLoc, 'Where the patient was last seen')}</HmsField>
              <HmsField label="Police DD number">{txt(absDd, setAbsDd, 'Optional')}</HmsField>
              <HmsField label="Belongings kept">{txt(absBelong, setAbsBelong, 'What was left and where it is kept')}</HmsField>
              <HmsField label="Security"><div style={{ minHeight: '40px', display: 'flex', alignItems: 'center' }}><HmsToggle checked={absSec} onChange={setAbsSec} label="Security informed" showLabel /></div></HmsField>
            </Grid>
          )}
          {nsType === 'EXPIRED' && (
            <Grid min={240}>
              <HmsField label="Immediate cause">{txt(dImm, setDImm, 'Part I (a)')}</HmsField>
              <HmsField label="Antecedent cause">{txt(dAnt, setDAnt, 'Part I (b), if any')}</HmsField>
              <HmsField label="Underlying cause">{txt(dUnd, setDUnd, 'Part I (c), if any')}</HmsField>
              <HmsField label="Pronounced by">{txt(dBy, setDBy, admission.doctor || '')}</HmsField>
              <HmsField label="MCCD number">{txt(dMccdNo, setDMccdNo)}</HmsField>
              <HmsField label="Body handed to">{txt(dBody, setDBody, 'Name and relationship')}</HmsField>
              <HmsField label="Mortuary">{txt(dCold, setDCold, 'Chamber number, if any')}</HmsField>
              <HmsField label="Certificate"><div style={{ minHeight: '40px', display: 'flex', alignItems: 'center' }}><HmsToggle checked={dMccd} onChange={setDMccd} label="Death certificate (MCCD) issued" showLabel /></div></HmsField>
            </Grid>
          )}
          {nsType === 'TRANSFERRED_OUT' && (
            <Grid min={240}>
              <HmsField label="Receiving hospital">{txt(tHosp, setTHosp, 'Hospital name')}</HmsField>
              <HmsField label="Accepting doctor">{txt(tDoc, setTDoc)}</HmsField>
              <HmsField label="Ambulance">
                <select style={INPUT} value={tAmb} onChange={(e) => setTAmb(e.target.value)}>
                  {[['BASIC_LIFE_SUPPORT', 'Basic life support'], ['ADVANCED_LIFE_SUPPORT', 'Advanced life support'], ['MOBILE_ICU_VENTILATOR', 'Mobile ICU with ventilator']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </HmsField>
              <HmsField label="Paramedic handover">{txt(tPara, setTPara, 'Name and ID, if any')}</HmsField>
            </Grid>
          )}
          <Actions><HmsButton variant="danger" icon={Check} onClick={recordNonStandard} disabled={busy}>Record {nsType === 'EXPIRED' ? 'death' : nsType.replace('_', ' ').toLowerCase()}</HmsButton></Actions>
        </>
      ))}

      {view === 'CLEANING' && (
        <>
          {/* bed-management Phase 5: Housekeeping cleans (Housekeeping → Bed cleaning); the Ward Manager checks the bed and
              frees it (IPD → Bed status). Nobody frees a bed from here. */}
          <Muted>Housekeeping cleans these beds in their own workspace; the Ward Manager then checks each one under IPD → Bed status before it is free again.</Muted>
          {tickets.length === 0 ? <Muted>No beds waiting for cleaning on this ward.</Muted> : (
            <Table head={['Ticket', 'Bed', 'From', 'Stage']} rows={tickets.map((t) => [
              t.ticketNumber, `${t.bedNumber} · ${t.wardName}`, t.vacatingPatientName || '—',
              <HmsBadge key="s" tone={t.status === 'AWAITING_CHECK' ? 'blue' : t.status === 'IN_PROGRESS' ? 'amber' : t.status === 'SANITIZED_CLEAN' ? 'green' : 'gray'}>
                {({ DIRTY_CLEANING: 'waiting for housekeeping', IN_PROGRESS: 'being cleaned', AWAITING_CHECK: 'cleaned, Ward Manager to check',
                  SANITIZED_CLEAN: 'checked, free', INSPECTION_FAILED: 'to clean again' } as Record<string, string>)[String(t.status)] || String(t.status || '').replace(/_/g, ' ').toLowerCase()}
              </HmsBadge>,
            ])} />
          )}
        </>
      )}

      {view === 'MRD' && (
        <>
          {mrd ? <Muted>Dossier {mrd.dossierNumber} · {String(mrd.status || '').replace(/_/g, ' ').toLowerCase()}{mrd.sealedAt ? ` · sealed ${when(mrd.sealedAt)}` : ''}</Muted>
            : <Muted>The records dossier is created when the patient leaves the hospital (Gates &amp; exit, Patient left); coding and sealing open then.</Muted>}
          <Grid cols="minmax(0, 1fr) minmax(0, 2fr)">
            <HmsField label="Primary ICD-10 code">{txt(icd, setIcd, 'e.g. N10')}</HmsField>
            <HmsField label="Description">{txt(icdDesc, setIcdDesc, 'Diagnosis as coded')}</HmsField>
          </Grid>
          <Grid min={260}>
            <HmsField label="DRG">{txt(drg, setDrg, 'If used')}</HmsField>
            <HmsField label="Archive location">{txt(shelf, setShelf, 'Rack, shelf and box')}</HmsField>
          </Grid>
          <Actions>
            <HmsButton variant="secondary" icon={Save} onClick={() => void saveMrd(false)} disabled={busy || !mrd || mrd?.status === 'SEALED_ARCHIVED'}>Save coding</HmsButton>
            <HmsButton variant="primary" icon={ShieldCheck} onClick={() => void saveMrd(true)} disabled={busy || !mrd || mrd?.status === 'SEALED_ARCHIVED'}>Seal and archive</HmsButton>
          </Actions>
        </>
      )}
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      {done && <HmsNotice tone="green">{done}</HmsNotice>}
      <span hidden><X /></span>
    </Body>
  );
};
