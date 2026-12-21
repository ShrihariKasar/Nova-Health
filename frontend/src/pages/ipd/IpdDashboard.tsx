// IPD workspace (ipd-plan; HMS design bible Section 19): ward station for the Ward Manager, ward nurses and doctors.
// Shared HMS shell, four KPI cards, and list/detail sections for inpatients, the bed board, admission referrals,
// medication and doctor rounds. Every clinical, pharmacy, billing and discharge step opens the same dialogs as before;
// the server decides who may do what.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity, AlertOctagon, ArrowRightLeft, BedDouble, ClipboardList, Clock, DollarSign, Droplet, Droplets, FileCheck2, FileText,
  FlaskConical, GitPullRequest, HeartPulse, LayoutDashboard, Pill, Plus, Printer, RefreshCw, Scale, ShieldAlert,
  Scissors, Stethoscope, Truck, UserCheck, UserCog, Users, LogOut, Wrench, Hourglass, ChevronDown, ChevronRight, X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  PANEL, HmsBadge, HmsButton, HmsCountChips, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsKpiRow, HmsMasterDetail, HmsNotice,
  HmsPageHeader, HmsRow, HmsSection, HmsShell, HmsStatStrip, HmsSubTabs, HmsToast, initialsOf, resolveActiveKey, useHmsToast,
} from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import type { HmsListRow, HmsNavGroup, HmsTone } from '../../components/hms';
import { useCurrency } from '../../config/currency';
import { ipdService } from '../../services/ipdService';
import type { AdmissionReferralRecord, CodeBlueIncidentRecord, InpatientAdmissionRecord, WristbandPayload } from '../../services/ipdService';
import { IpdAdmissionIntakeModal } from './IpdAdmissionIntakeModal';
import { WristbandPrintModal } from './WristbandPrintModal';
import { AttendantPassPrintModal } from './AttendantPassPrintModal';
import { MlcIntimationPrintModal } from './MlcIntimationPrintModal';
import { CodeBlueSirenModal } from './CodeBlueSirenModal';
import { InpatientVitalsModal } from './InpatientVitalsModal';
import { PatientRiskAssessmentModal } from './PatientRiskAssessmentModal';
import { FluidBalanceModal } from './FluidBalanceModal';
import { ShiftHandoverModal } from './ShiftHandoverModal';
import { BedTransferModal } from './BedTransferModal';
import { ClinicalRoundsModal } from './ClinicalRoundsModal';
import { CrossConsultationModal } from './CrossConsultationModal';
import { CpoeDirectivesModal } from './CpoeDirectivesModal';
import { InpatientPrescriptionModal } from './InpatientPrescriptionModal';
import { EMarAdministrationModal } from './EMarAdministrationModal';
import { WardDrugIndentModal } from './WardDrugIndentModal';
import { InpatientInvestigationModal } from './InpatientInvestigationModal';
import { BloodTransfusionModal } from './BloodTransfusionModal';
import { RunningLedgerModal } from './RunningLedgerModal';
import { DischargeDeskModal } from './DischargeDeskModal';
import { RequestSurgeryModal, SurgerySection } from './RequestSurgeryModal';
import './ipd-modals.css';
import { VitalsSection } from './VitalsSection';
import { FluidSection, HandoverSection, RiskSection, TransferSection } from './NursingSections';
import { ConsultSection, CpoeSection, RoundSection } from './DoctorSections';
import { EmarSection, IndentSection, PrescribeSection } from './MedicationSections';
import { InvestigationSection, TransfusionSection } from './InvestigationSections';
import { RunningBillSection } from './BillingSections';
// ipd/models.IN_HOSPITAL_STATUSES (a stay the ward is still caring for) and the new look's stages, bed board and chart grid
import { IN_HOSPITAL, RECORD_TABS, firstRecordTab, recordTabsFor, stayStage } from './ipdRules';
import type { RecordTab, StayStage } from './ipdRules';
import { T } from '../../styles/tokens';
import { IpdBedBoard } from './IpdBedBoard';
import { IpdChartGrid, RecordCard } from './IpdChartGrid';
import { ReceiveFromOtNotice } from './ReceiveFromOtNotice';
import { DischargedPatientsView } from '../../components/discharge/DischargedPatientsView';
import { WardManagersView } from './WardManagersView';
import { BedStatusBoard } from './BedStatusBoard';
import { BedRequestsView } from './BedRequestsView';
import { IpdMedRound, IpdRoundList } from './IpdWorkBoards';
import api from '../../services/api';
import { DischargedStayView } from '../../components/discharge/DischargedStayView';
import { useAuth } from '../../context/AuthContext';
import { DischargeSection } from './DischargeSection';
import { CareTeamSection, MyHandoversNotice } from './CareTeamSection';
import { cosignService } from '../../services/careTeamService';
import type { CosignItem } from '../../services/careTeamService';

type Adm = InpatientAdmissionRecord;
interface FreeBed { id: string; bedNumber: string; wardName: string; bedType?: string; dailyTariff?: string | number }
interface IpdState { admissions: Adm[]; leftToday: Adm[]; referrals: AdmissionReferralRecord[]; beds: FreeBed[]; codeBlue: CodeBlueIncidentRecord | null }

/** One dialog open at a time; `adm` is the patient it acts on. */
type DialogKind = 'vitals' | 'risk' | 'fluid' | 'handover' | 'transfer' | 'round' | 'cpoe' | 'consult' | 'rx' | 'emar' | 'indent'
  | 'investigation' | 'transfusion' | 'ledger' | 'discharge' | 'surgery' | 'passes' | 'mlc' | 'wristband' | 'admit' | 'codeblue';
type Dialog = { kind: DialogKind; adm?: Adm | null; referral?: AdmissionReferralRecord | null; wristband?: WristbandPayload } | null;
export type Open = (kind: DialogKind, adm?: Adm | null) => void;

const has = (q: string, ...parts: (string | null | undefined)[]) => !q || parts.join(' ').toLowerCase().includes(q.toLowerCase());
const MEWS_TONE: Record<string, HmsTone> = { RED_CRITICAL: 'red', ORANGE_URGENT: 'amber', YELLOW_WATCH: 'amber', NORMAL: 'green' };
const MEWS_TEXT: Record<string, string> = { RED_CRITICAL: 'CRITICAL', ORANGE_URGENT: 'URGENT', YELLOW_WATCH: 'WATCH', NORMAL: 'STABLE' };
const mewsBadge = (a: Adm) => {
  const level = a.latestAlertLevel || 'NORMAL';
  return <HmsBadge tone={MEWS_TONE[level] || 'gray'}>{`MEWS ${a.latestMewsScore ?? '—'} · ${MEWS_TEXT[level] || level}`}</HmsBadge>;
};
const isHighMews = (a: Adm) => (a.latestMewsScore || 0) >= 4;
const daysIn = (a: Adm) => Math.max(1, Math.ceil((Date.now() - new Date(a.admissionDate).getTime()) / 86400000));
// a bed's rate comes from Billing's Tariff master (by bed type); null/blank = Billing has not priced it yet
const NO_PRICE = 'No price yet';
const NO_PRICE_NOTE = 'Billing sets it in Tariff master';
const hasRate = (v?: string | number | null) => v !== null && v !== undefined && v !== '';
const prettify = (s?: string | null) => (s ? s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '—');

/* ------------------------------------------------------------------ patient detail (shared by three sections) */

export type Focus = 'care' | 'medication' | 'rounds';

const ActionGrid: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '8px', padding: '4px 0' }}>{children}</div>
);

/** One task of a patient-panel section: `form` opens inside the section under the buttons; `onClick` does something else. */
type Task = { key: string; icon: LucideIcon; label: string; hint?: string; form?: () => React.ReactNode; onClick?: () => void };

/** A section of task buttons (like Doctor): a button opens its form inside the section, under the buttons (no pop-up);
 *  tapping it again folds the form away, another button switches to its form. */
const TaskSection: React.FC<{ title: string; tasks: Task[] }> = ({ title, tasks }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [current, setCurrent] = useState<string | null>(null);
  const form = useRef<HTMLDivElement>(null);
  useEffect(() => { if (current) form.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [current]);
  const active = tasks.find((t) => t.key === current && t.form);
  // new look: one card per task (icon, name, what it does); the open task's form sits in a record card with a Close button
  if (v2) {
    return (
      <>
        <div role="group" aria-label={title} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '10px', flexShrink: 0 }}>
          {tasks.map((t) => {
            const on = current === t.key;
            const Icon = t.icon;
            return (
              <button key={t.key} type="button" aria-expanded={t.form ? current === t.key : undefined}
                onClick={() => (t.form ? setCurrent(on ? null : t.key) : t.onClick?.())}
                style={{
                  display: 'flex', alignItems: 'center', gap: '12px', minHeight: '64px', padding: '12px 14px', textAlign: 'left', font: 'inherit', cursor: 'pointer',
                  color: T.text, borderRadius: T['r-lg'], border: `1px solid ${on ? T.primary : T['border-card']}`, background: on ? T['primary-tint'] : T.surface,
                  boxShadow: on ? `inset 0 0 0 1px ${T.primary}` : undefined, boxSizing: 'border-box', minWidth: 0,
                }}>
                <span aria-hidden="true" style={{ width: '36px', height: '36px', flexShrink: 0, display: 'grid', placeItems: 'center', borderRadius: T['r-md'], background: on ? T.surface : T['primary-tint'], color: T['primary-strong'] }}>
                  <Icon size={18} />
                </span>
                <span style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: T['fs-sm'], fontWeight: 700 }}>{t.label}</span>
                  {t.hint && <span style={{ fontSize: T['fs-xs'], color: T['text-muted'], lineHeight: 1.4 }}>{t.hint}</span>}
                </span>
                {t.form ? <ChevronDown size={16} aria-hidden="true" style={{ flexShrink: 0, color: T['text-muted'], transform: on ? 'rotate(180deg)' : undefined }} />
                  : <ChevronRight size={16} aria-hidden="true" style={{ flexShrink: 0, color: T['text-muted'] }} />}
              </button>
            );
          })}
        </div>
        {active?.form && (
          <div ref={form} style={{ scrollMarginTop: '60px', flexShrink: 0 }}>
            <RecordCard flush title={active.label} note={<HmsButton size="sm" variant="ghost" icon={X} onClick={() => setCurrent(null)}>Close</HmsButton>}>{active.form()}</RecordCard>
          </div>
        )}
      </>
    );
  }
  const inner = (
    <>
      <ActionGrid>
        {tasks.map((t) => (
          <HmsButton key={t.key} size="sm" icon={t.icon} variant={current === t.key ? 'primary' : 'secondary'} aria-expanded={t.form ? current === t.key : undefined}
            onClick={() => (t.form ? setCurrent(current === t.key ? null : t.key) : t.onClick?.())}>{t.label}</HmsButton>
        ))}
      </ActionGrid>
      {active?.form && <div ref={form} style={{ borderTop: '1px solid #E5E7EB', scrollMarginTop: '60px' }}>{active.form()}</div>}
    </>
  );
  return <HmsSection title={title}>{inner}</HmsSection>;
};

/** New look: the record's key facts on one line, in place of four tiles. */
const RecordFacts: React.FC<{ a: Adm; money: (n: number) => string }> = ({ a, money }) => {
  const high = a.fallRiskLevel === 'HIGH' || a.bradenRiskLevel === 'HIGH';
  const facts = [
    `Bed ${a.bedNumber || '—'} · ${a.wardName || '—'}`,
    `Day ${daysIn(a)} (since ${new Date(a.admissionDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })})`,
    `${money(Number(a.dailyTariff || 0))}/day`,
  ];
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', padding: '10px 24px', fontSize: T['fs-sm'], color: T['text-secondary'], background: T['surface-subtle'], borderBottom: `1px solid ${T.divider}` }}>
      {facts.map((x) => <span key={x}>{x}</span>)}
      <span style={{ fontWeight: high ? 700 : 400, color: high ? 'var(--st-waiting-text)' : undefined }}>
        {high ? `High risk: ${[a.fallRiskLevel === 'HIGH' && 'falls', a.bradenRiskLevel === 'HIGH' && 'pressure ulcer'].filter(Boolean).join(', ')}` : 'Routine risk'}
      </span>
    </div>
  );
};

/** The patient panel. `limited`: a doctor on the care team without an IPD posting (doctor-access Phase 2) gets the
 *  doctor's sections only; nursing, documents and the discharge desk stay with the IPD staff (the server checks too). */
/** Doctor-access Phase 6: notes and orders entered for a doctor and not co-signed within 24 hours (the ward's watch). */
const UnsignedNotice: React.FC<{ onOpen: (admissionNumber: string) => void }> = ({ onOpen }) => {
  const [rows, setRows] = useState<CosignItem[]>([]);
  useEffect(() => { cosignService.overdue().then(setRows).catch(() => setRows([])); }, []);
  if (!rows.length) return null;
  const doctors = [...new Set(rows.map((r) => `Dr. ${r.doctor}`))];
  return (
    <HmsNotice tone="red" action={<HmsButton size="sm" variant="secondary" onClick={() => onOpen(rows[0].admissionNumber)}>Open {rows[0].patient}</HmsButton>}>
      {rows.length} note{rows.length > 1 ? 's or orders' : ' or order'} entered for a doctor not co-signed after 24 hours · waiting for {doctors.join(', ')}.
    </HmsNotice>
  );
};

export const PatientDetail: React.FC<{ a: Adm; focus: Focus; open: Open; onPrintWristband: (a: Adm) => void; money: (n: number) => string; onChanged: () => void; limited?: boolean | 'assistant' }> = ({ a, focus, open, onPrintWristband, money, onChanged, limited }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const { user } = useAuth();
  // new look: one area of the record at a time, opening on the tab where this role works (docs/HEALTHRAY_GAP.md section 18)
  const [tab, setTab] = useState<RecordTab>(() => firstRecordTab(String(user?.role || ''), focus, limited));
  const nursing = (
    <TaskSection key="nursing" title="Nursing care" tasks={[
      { key: 'vitals', icon: HeartPulse, label: 'Vitals & MEWS', hint: 'Record a reading; MEWS is worked out for you', form: () => <VitalsSection admission={a} onRecorded={onChanged} /> },
      { key: 'risk', icon: ShieldAlert, label: 'Fall & pressure risk', hint: 'Morse fall and Braden pressure-ulcer scores', form: () => <RiskSection admission={a} onRecorded={onChanged} /> },
      { key: 'fluid', icon: Droplets, label: 'Fluid balance', hint: 'Intake and output in ml', form: () => <FluidSection admission={a} /> },
      { key: 'handover', icon: FileText, label: 'SBAR handover', hint: 'Hand the patient over at shift change', form: () => <HandoverSection admission={a} /> },
      { key: 'transfer', icon: ArrowRightLeft, label: 'Bed transfer', hint: 'Move the patient to another bed or ward', form: () => <TransferSection admission={a} onTransferred={onChanged} /> },
    ]} />
  );
  const doctor = (
    <TaskSection key="doctor" title="Doctor" tasks={[
      { key: 'round', icon: Stethoscope, label: 'SOAP round', hint: 'Write today’s round note', form: () => <RoundSection admission={a} onSaved={onChanged} /> },
      { key: 'cpoe', icon: Activity, label: 'CPOE orders', hint: 'Diet, nursing and activity orders', form: () => <CpoeSection admission={a} onChanged={onChanged} /> },
      { key: 'consult', icon: GitPullRequest, label: 'Specialist consult', hint: 'Ask another specialist to see the patient', form: () => <ConsultSection admission={a} onChanged={onChanged} /> },
      { key: 'surgery', icon: Scissors, label: 'Surgery & pre-op', hint: 'Request surgery and pre-op checks', form: () => <SurgerySection admission={a} /> },
    ]} />
  );
  const medication = (
    <TaskSection key="medication" title="Medication" tasks={[
      { key: 'rx', icon: Pill, label: 'Prescribe (Rx pad)', hint: 'Start, change or stop a medicine', form: () => <PrescribeSection admission={a} onChanged={onChanged} /> },
      { key: 'emar', icon: Clock, label: 'Bedside e-MAR', hint: 'Give and record today’s doses', form: () => <EmarSection admission={a} onChanged={onChanged} /> },
      { key: 'indent', icon: Truck, label: 'Indents & returns', hint: 'Ask pharmacy for stock or send it back', form: () => <IndentSection admission={a} onChanged={onChanged} /> },
    ]} />
  );
  const diagnostics = (
    <TaskSection key="diagnostics" title="Investigations & blood" tasks={[
      { key: 'investigation', icon: FlaskConical, label: 'Lab & imaging', hint: 'Order tests and see results', form: () => <InvestigationSection admission={a} onChanged={onChanged} /> },
      { key: 'transfusion', icon: Droplet, label: 'Blood transfusion', hint: 'Request blood and record the transfusion', form: () => <TransfusionSection admission={a} onChanged={onChanged} /> },
    ]} />
  );
  const records = (
    <TaskSection key="records" title="Billing & documents" tasks={[
      { key: 'ledger', icon: DollarSign, label: 'Running bill', hint: 'Charges so far and deposits', form: () => <RunningBillSection admission={a} onChanged={onChanged} /> },
      // print documents keep their print view
      { key: 'wristband', icon: Printer, label: 'Wristband', hint: 'Print the patient wristband', onClick: () => onPrintWristband(a) },
      { key: 'passes', icon: UserCheck, label: 'Attendant passes', hint: 'Issue or return visitor passes', onClick: () => open('passes', a) },
      ...(a.isMlc ? [{ key: 'mlc', icon: Scale, label: 'MLC police slip', hint: 'Print the police intimation', onClick: () => open('mlc', a) }] : []),
    ]} />
  );
  const [showDischarge, setShowDischarge] = useState(false);
  const dischargeRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (showDischarge) dischargeRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [showDischarge]);
  // doctor-access Phase 6: a doctor's assistant writes the round note for their doctor and reads the observations
  const order = limited === 'assistant'
    ? [<TaskSection key="doctor" title="Round note" tasks={[
        { key: 'round', icon: Stethoscope, label: 'SOAP round for your doctor', hint: 'Write the round note for your doctor to sign', form: () => <RoundSection admission={a} onSaved={onChanged} /> },
      ]} />,
      <TaskSection key="vitals" title="Observations" tasks={[
        { key: 'vitals', icon: HeartPulse, label: 'Vitals & MEWS', hint: 'Record a reading; MEWS is worked out for you', form: () => <VitalsSection admission={a} onRecorded={onChanged} /> },
      ]} />]
    : limited
    ? [doctor,
      <TaskSection key="medication" title="Medication" tasks={[
        { key: 'rx', icon: Pill, label: 'Prescribe (Rx pad)', hint: 'Start, change or stop a medicine', form: () => <PrescribeSection admission={a} onChanged={onChanged} /> },
      ]} />,
      diagnostics,
      <TaskSection key="vitals" title="Observations" tasks={[
        { key: 'vitals', icon: HeartPulse, label: 'Vitals & MEWS', hint: 'Record a reading; MEWS is worked out for you', form: () => <VitalsSection admission={a} onRecorded={onChanged} /> },
      ]} />]
    : focus === 'medication' ? [medication, nursing, doctor, diagnostics, records]
      : focus === 'rounds' ? [doctor, diagnostics, medication, nursing, records] : [nursing, doctor, medication, diagnostics, records];
  const days = daysIn(a);
  const admissionSection = (
    <HmsSection title="Admission">
      <HmsRow label="Attending doctor" value={a.doctor || '—'} hint={a.primarySpecialty || undefined} />
      <HmsRow label="Diagnosis" hint={a.admittingDiagnosis || 'Under evaluation'} />
      <HmsRow label="Diet" value={prettify(a.dietCategory)} />
      <HmsRow label="Bedside devices" value={a.activeDevices?.length ? a.activeDevices.map((d) => d.deviceName || d.deviceType).join(', ') : 'None'} last />
    </HmsSection>
  );
  const careTeam = limited !== 'assistant' && <HmsSection title="Care team" defaultOpen={false} lazy><CareTeamSection key={a.id} admissionId={a.id} onChanged={onChanged} /></HmsSection>;
  // new look (Summary tab): the same facts as plain cards, always open
  const facts: [string, string, string?][] = [
    ['Attending doctor', a.doctor || '—', a.primarySpecialty || undefined],
    ['Diagnosis', a.admittingDiagnosis || 'Under evaluation'],
    ['Diet', prettify(a.dietCategory)],
    ['Bedside devices', a.activeDevices?.length ? a.activeDevices.map((d) => d.deviceName || d.deviceType).join(', ') : 'None'],
  ];
  const admissionCard = (
    <RecordCard title="Admission">
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px 24px', margin: 0 }}>
        {facts.map(([k, v, hint]) => (
          <div key={k} style={{ minWidth: 0 }}>
            <dt style={{ fontSize: T['fs-xs'], fontWeight: 600, color: T['text-muted'], marginBottom: '2px' }}>{k}</dt>
            <dd style={{ margin: 0, fontSize: T['fs-sm'], color: T.text, overflowWrap: 'anywhere' }}>{v}{hint && <span style={{ color: T['text-muted'] }}> · {hint}</span>}</dd>
          </div>
        ))}
      </dl>
    </RecordCard>
  );
  const careTeamCard = limited !== 'assistant' && <RecordCard title="Care team"><CareTeamSection key={a.id} admissionId={a.id} onChanged={onChanged} /></RecordCard>;
  const tabs = recordTabsFor(limited);
  const content: Partial<Record<RecordTab, React.ReactNode>> = limited === 'assistant'
    ? { summary: <><IpdChartGrid a={a} />{admissionCard}</>, doctor: order[0], nursing: order[1] }
    : limited
      ? { summary: <><IpdChartGrid a={a} />{admissionCard}{careTeamCard}</>, doctor, medicines: order[1], tests: diagnostics, nursing: order[3],
        discharge: <DischargeSection admission={a} onChanged={onChanged} summaryOnly /> }
      : { summary: <><IpdChartGrid a={a} />{admissionCard}{careTeamCard}</>, nursing, doctor, medicines: medication, tests: diagnostics, papers: records,
        discharge: <DischargeSection admission={a} onChanged={onChanged} /> };
  return (
    <>
      <HmsDetailHeader avatar={initialsOf(a.patientName)} title={a.patientName} badge={mewsBadge(a)}
        subtitle={`${a.uhid} · ${a.patientAge ?? '—'}y ${a.patientGender || ''} · ${a.admissionNumber}`} />
      {v2 ? <RecordFacts a={a} money={money} /> : <HmsStatStrip items={[
        { label: 'Bed', value: a.bedNumber || '—', note: a.wardName || '—' },
        { label: 'Days admitted', value: String(days), note: `Since ${new Date(a.admissionDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}` },
        { label: 'Bed tariff', value: hasRate(a.dailyTariff) ? money(Number(a.dailyTariff)) : NO_PRICE, note: hasRate(a.dailyTariff) ? 'per day' : NO_PRICE_NOTE },
        { label: 'Risk', value: a.fallRiskLevel === 'HIGH' || a.bradenRiskLevel === 'HIGH' ? 'High' : 'Routine',
          tone: a.fallRiskLevel === 'HIGH' || a.bradenRiskLevel === 'HIGH' ? 'amber' : 'default',
          note: [a.fallRiskLevel === 'HIGH' && 'Falls', a.bradenRiskLevel === 'HIGH' && 'Pressure ulcer'].filter(Boolean).join(' · ') || 'No high-risk score' },
      ]} />}
      <HmsDetailBody>
        {a.patientAllergies?.length > 0 && <HmsNotice tone="red">Allergies: {a.patientAllergies.join(', ')}</HmsNotice>}
        {a.isMlc && <HmsNotice tone="amber">Medico-legal case {a.mlcNumber}: police intimation and records follow MLC rules.</HmsNotice>}
        {a.isolationRequired && <HmsNotice tone="amber">Isolation: {prettify(a.isolationType)}</HmsNotice>}
        {!limited && <ReceiveFromOtNotice key={a.id} admissionId={a.id} onReceived={onChanged} />}
        {v2 ? (
          <>
            <div className="ipd-record-tabs" style={{ flexShrink: 0, position: 'sticky', top: '-20px', paddingTop: '20px', margin: '-18px -16px 0', zIndex: 2, background: T.surface }}>
              {/* the tabs overlap their bottom line by 1px, which made this row scroll by 1px and show a scrollbar */}
              <style>{'.ipd-record-tabs [role="tablist"] { overflow-y: hidden; }'}</style>
              <HmsSubTabs label="Record sections" value={tab} onChange={(k) => setTab(k as RecordTab)}
                items={tabs.map((k) => ({ key: k, label: RECORD_TABS.find((t) => t.key === k)!.label }))} />
            </div>
            <div role="tabpanel" aria-label={RECORD_TABS.find((t) => t.key === tab)!.label} key={tab} style={{ display: 'flex', flexDirection: 'column', gap: '12px', flexShrink: 0 }}>
              {content[tab]}
            </div>
          </>
        ) : (
          <>
            {admissionSection}
            {careTeam}
            {order}
            {/* the discharge desk opens here, as the last section of the panel (no pop-up) */}
            {showDischarge && (
              <div ref={dischargeRef} style={{ scrollMarginTop: '12px' }}>
                <HmsSection title={limited ? 'Discharge summary' : 'Discharge desk'}><DischargeSection admission={a} onChanged={onChanged} summaryOnly={!!limited} /></HmsSection>
              </div>
            )}
          </>
        )}
      </HmsDetailBody>
      {!v2 && limited !== 'assistant' && (
        <HmsDetailFooter>
          <HmsButton block variant={showDischarge ? 'secondary' : 'primary'} icon={FileCheck2} onClick={() => setShowDischarge(!showDischarge)}
            aria-expanded={showDischarge}>{showDischarge ? (limited ? 'Close the discharge summary' : 'Close the discharge desk') : limited ? 'Discharge summary' : 'Discharge desk'}</HmsButton>
        </HmsDetailFooter>
      )}
    </>
  );
};

const PatientsView: React.FC<{
  state: IpdState; focus: Focus; initialFilter?: string; initialSelect?: string; open: Open; onPrintWristband: (a: Adm) => void; money: (n: number) => string; newSignal: number;
  onChanged: () => void;
}> = ({ state, focus, initialFilter, initialSelect, open, onPrintWristband, money, newSignal, onChanged }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'all');
  const [ward, setWard] = useState(''); // new look: wards in one dropdown
  const [selected, setSelected] = useState<string | null>(initialSelect || null);
  useEffect(() => { if (newSignal) open('admit'); }, [newSignal]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = state.admissions;
  const wards = Array.from(new Set(all.map((a) => a.wardName).filter(Boolean))).sort();
  const FILTERS: Record<string, (a: Adm) => boolean> = {
    all: () => true, mews: isHighMews, risk: (a) => a.fallRiskLevel === 'HIGH' || a.bradenRiskLevel === 'HIGH', mlc: (a) => a.isMlc,
    allergy: (a) => a.patientAllergies?.length > 0,
  };
  const matches = (a: Adm) => (FILTERS[pill] ? FILTERS[pill](a) : a.wardName === pill) && (!v2 || !ward || a.wardName === ward);
  const shown = all.filter((a) => matches(a) && has(search, a.patientName, a.uhid, a.admissionNumber, a.bedNumber, a.doctor, a.wardName));
  const rows: HmsListRow[] = shown.map((a) => ({
    key: a.id, title: a.patientName, badge: mewsBadge(a),
    sub: <><span style={{ fontFamily: 'monospace' }}>{a.uhid}</span> · Bed {a.bedNumber || '—'} · {a.wardName}</>,
    metaLeft: focus === 'medication' ? (a.patientAllergies?.length ? `Allergy: ${a.patientAllergies.join(', ')}` : 'No known drug allergy')
      : focus === 'rounds' ? `${a.doctor || '—'} · ${prettify(a.dietCategory)}` : a.admittingDiagnosis || 'Under evaluation',
    metaRight: `Day ${daysIn(a)}${a.isMlc ? ' · MLC' : ''}`,
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const a = shown.find((x) => x.id === activeKey);
  const TITLES: Record<Focus, [string, string]> = {
    care: ['Inpatients', 'Everyone admitted now. Select a patient for nursing, doctor, medication, billing and discharge steps.'],
    medication: ['Medication', 'Prescribing with allergy stops, bedside e-MAR with witness rules for high-alert drugs, ward indents and returns.'],
    rounds: ['Doctor rounds', 'SOAP progress notes, CPOE orders (diet, oxygen, activity) and specialist cross-consultations.'],
  };
  const wardPick = (
    <select aria-label="Ward" value={ward} onChange={(e) => { setWard(e.target.value); setSelected(null); }}
      style={{ height: T['control-h'], padding: '0 10px', border: `1px solid ${T['border-field']}`, borderRadius: T['r-control'], fontSize: '14px', background: T.surface, color: T.text, maxWidth: '240px' }}>
      <option value="">All wards ({all.length})</option>
      {wards.map((w) => <option key={w} value={w}>{w} ({all.filter((x) => x.wardName === w).length})</option>)}
    </select>
  );
  return (
    <HmsMasterDetail listId={`ipd-${focus}`} title={TITLES[focus][0]} description={TITLES[focus][1]} total={all.length} rows={rows}
      layout={v2 ? 'table' : undefined} tableHeaders={{ title: 'Patient · bed', metaLeft: focus === 'medication' ? 'Allergies' : focus === 'rounds' ? 'Doctor · diet' : 'Diagnosis', metaRight: 'Stay', badge: 'MEWS' }}
      search={search} onSearch={setSearch} searchPlaceholder="Search patient, UHID, bed or doctor"
      pills={[
        { key: 'all', label: 'All', count: all.length },
        { key: 'mews', label: 'MEWS ≥ 4', count: all.filter(isHighMews).length, tone: 'red' },
        ...(focus === 'medication' ? [{ key: 'allergy', label: 'Allergies', count: all.filter(FILTERS.allergy).length, tone: 'amber' as const }]
          : [{ key: 'risk', label: 'High risk', count: all.filter(FILTERS.risk).length, tone: 'amber' as const }]),
        { key: 'mlc', label: 'MLC', count: all.filter((x) => x.isMlc).length },
        ...(v2 ? [] : wards.map((w) => ({ key: w, label: w, count: all.filter((x) => x.wardName === w).length }))),
      ]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      headerAction={v2 ? wardPick : focus === 'care' ? <HmsButton variant="primary" icon={Plus} shortcut="Alt+N" onClick={() => open('admit')}>Admit</HmsButton>
        : focus === 'rounds' ? <HmsButton icon={GitPullRequest} onClick={() => open('consult', null)}>Consult queue</HmsButton> : undefined}
      primaryLabel={focus === 'medication' ? 'open e-MAR' : focus === 'rounds' ? 'log round' : 'record vitals'}
      onPrimary={(k) => { const x = shown.find((y) => y.id === k); if (x) open(focus === 'medication' ? 'emar' : focus === 'rounds' ? 'round' : 'vitals', x); }}
      detailLabel="Patient" emptyText={all.length ? 'Nothing matches this search or filter.' : 'No one is admitted. Admit a patient or take one from the referral queue.'}
      renderDetail={() => (a ? <PatientDetail key={a.id} a={a} focus={focus} open={open} onPrintWristband={onPrintWristband} money={money} onChanged={onChanged} />
        : <HmsEmpty>Select a patient from the list to see their details.</HmsEmpty>)}
    />
  );
};

/* ------------------------------------------------------------------ bed board */

const BedsView: React.FC<{ state: IpdState; initialFilter?: string; open: Open; onNavigate: (tab: string, filter?: string) => void; onAdmitBed: () => void; money: (n: number) => string }> = ({ state, initialFilter, open, onNavigate, onAdmitBed, money }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'all');
  const [selected, setSelected] = useState<string | null>(null);
  type Bed = { key: string; bed: string; ward: string; adm?: Adm; free?: FreeBed };
  const all: Bed[] = [
    ...state.admissions.map((a) => ({ key: `adm-${a.id}`, bed: a.bedNumber || '—', ward: a.wardName || 'No ward', adm: a })),
    ...state.beds.map((b) => ({ key: `bed-${b.id}`, bed: b.bedNumber || '—', ward: b.wardName || 'No ward', free: b })),
  ].sort((x, y) => (x.ward || '').localeCompare(y.ward || '') || (x.bed || '').localeCompare(y.bed || '', undefined, { numeric: true }));
  const shown = all.filter((b) => (pill === 'all' || (pill === 'free' ? !!b.free : pill === 'occupied' ? !!b.adm : pill === 'critical' && !!b.adm && isHighMews(b.adm)))
    && has(search, b.bed, b.ward, b.adm?.patientName, b.adm?.uhid));
  const rows: HmsListRow[] = shown.map((b) => ({
    key: b.key, title: `Bed ${b.bed}`, sub: b.ward,
    badge: b.free ? <HmsBadge tone="green">AVAILABLE</HmsBadge> : mewsBadge(b.adm!),
    metaLeft: b.adm ? b.adm.patientName : prettify(b.free?.bedType), metaRight: b.adm ? `Day ${daysIn(b.adm)}` : hasRate(b.free?.dailyTariff) ? `${money(Number(b.free?.dailyTariff))}/day` : NO_PRICE,
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const b = shown.find((x) => x.key === activeKey);
  return (
    <HmsMasterDetail listId="ipd-beds" title="Bed board" total={all.length} rows={rows} search={search} onSearch={setSearch}
      layout={v2 ? 'table' : undefined} tableHeaders={{ title: 'Bed · ward', metaLeft: 'Patient or bed type', metaRight: 'Stay or price', badge: 'Status' }}
      description="Occupied beds with the patient's MEWS, and clean beds ready for admission." searchPlaceholder="Search bed, ward or patient"
      pills={[
        { key: 'all', label: 'All', count: all.length },
        { key: 'free', label: 'Available', count: state.beds.length },
        { key: 'occupied', label: 'Occupied', count: state.admissions.length },
        { key: 'critical', label: 'MEWS ≥ 4', count: state.admissions.filter(isHighMews).length, tone: 'red' },
      ]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="open" onPrimary={(k) => { const x = shown.find((y) => y.key === k); if (x?.free) onAdmitBed(); else if (x?.adm) open('vitals', x.adm); }}
      detailLabel="Bed" emptyText={all.length ? 'Nothing matches this search or filter.' : 'No beds are set up yet.'}
      renderDetail={() => {
        if (!b) return <HmsEmpty>Select a bed to see its details.</HmsEmpty>;
        if (b.free) return (
          <>
            <HmsDetailHeader icon={BedDouble} title={`Bed ${b.bed}`} badge={<HmsBadge tone="green">AVAILABLE</HmsBadge>} subtitle={b.ward} />
            <HmsStatStrip items={[
              { label: 'Type', value: prettify(b.free.bedType) }, { label: 'Tariff', value: hasRate(b.free.dailyTariff) ? money(Number(b.free.dailyTariff)) : NO_PRICE, note: hasRate(b.free.dailyTariff) ? 'per day' : NO_PRICE_NOTE },
              { label: 'Status', value: 'Clean', tone: 'green' }, { label: 'Ward', value: b.ward || '—' },
            ]} />
            <HmsDetailBody><HmsNotice tone="green">Cleaned and ready. Admit a patient and choose this bed in the admission form.</HmsNotice></HmsDetailBody>
            <HmsDetailFooter><HmsButton block variant="primary" icon={Plus} onClick={onAdmitBed}>Admit a patient</HmsButton></HmsDetailFooter>
          </>
        );
        const a = b.adm!;
        return (
          <>
            <HmsDetailHeader avatar={initialsOf(a.patientName)} title={`Bed ${b.bed} · ${a.patientName}`} badge={mewsBadge(a)} subtitle={`${b.ward} · ${a.uhid}`} />
            <HmsStatStrip items={[
              { label: 'Days admitted', value: String(daysIn(a)) }, { label: 'Doctor', value: a.doctor || '—' },
              { label: 'Devices', value: String(a.activeDevices?.length || 0), note: a.activeDevices?.map((d) => d.deviceType).join(', ') || 'None' },
              { label: 'Tariff', value: hasRate(a.dailyTariff) ? money(Number(a.dailyTariff)) : NO_PRICE, note: hasRate(a.dailyTariff) ? 'per day' : NO_PRICE_NOTE },
            ]} />
            <HmsDetailBody>
              {a.patientAllergies?.length > 0 && <HmsNotice tone="red">Allergies: {a.patientAllergies.join(', ')}</HmsNotice>}
              <HmsSection title="Patient">
                <HmsRow label="Diagnosis" hint={a.admittingDiagnosis || 'Under evaluation'} />
                <HmsRow label="Fall risk" value={a.fallRiskLevel || '—'} />
                <HmsRow label="Pressure ulcer risk" value={a.bradenRiskLevel || '—'} last />
              </HmsSection>
            </HmsDetailBody>
            <HmsDetailFooter>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <HmsButton block icon={HeartPulse} onClick={() => open('vitals', a)}>Record vitals</HmsButton>
                <HmsButton block variant="primary" icon={Users} onClick={() => onNavigate('patients')}>Open in Inpatients</HmsButton>
              </div>
            </HmsDetailFooter>
          </>
        );
      }}
    />
  );
};

/* ------------------------------------------------------------------ referrals */

const PRIORITY_TONE: Record<string, HmsTone> = { STAT_EMERGENCY: 'red', URGENT: 'amber' };

const ReferralsView: React.FC<{ state: IpdState; onAdmit: (r: AdmissionReferralRecord) => void }> = ({ state, onAdmit }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const all = state.referrals;
  const shown = all.filter((r) => (pill === 'all' || r.referralSource === pill || r.priority === pill) && has(search, r.patientName, r.patientUhid, r.referringDoctorName, r.provisionalDiagnosis));
  const rows: HmsListRow[] = shown.map((r) => ({
    key: r.id, title: r.patientName, badge: <HmsBadge tone={PRIORITY_TONE[r.priority] || 'gray'}>{prettify(r.priority).toUpperCase()}</HmsBadge>,
    sub: <><span style={{ fontFamily: 'monospace' }}>{r.patientUhid}</span> · {prettify(r.referralSource)} · {r.recommendedWardType}</>,
    metaLeft: r.referringDoctorName, metaRight: new Date(r.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const r = shown.find((x) => x.id === activeKey);
  return (
    <HmsMasterDetail listId="ipd-referrals" title="Admission referrals" total={all.length} rows={rows} search={search} onSearch={setSearch}
      layout={v2 ? 'table' : undefined} tableHeaders={{ title: 'Patient · source', metaLeft: 'Advised by', metaRight: 'Advised at', badge: 'Priority' }}
      description="Admission advice from OPD and Emergency, waiting for a bed." searchPlaceholder="Search patient, UHID or doctor"
      pills={[
        { key: 'all', label: 'All', count: all.length },
        { key: 'STAT_EMERGENCY', label: 'Emergency', count: all.filter((x) => x.priority === 'STAT_EMERGENCY').length, tone: 'red' },
        { key: 'EMERGENCY', label: 'From ER', count: all.filter((x) => x.referralSource === 'EMERGENCY').length },
        { key: 'OPD', label: 'From OPD', count: all.filter((x) => x.referralSource === 'OPD').length },
      ]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="admit" onPrimary={(k) => { const x = shown.find((y) => y.id === k); if (x) onAdmit(x); }}
      detailLabel="Referral" emptyText={all.length ? 'Nothing matches this search or filter.' : 'No admission advice is waiting.'}
      renderDetail={() => {
        if (!r) return <HmsEmpty>Select a referral to see its details.</HmsEmpty>;
        return (
          <>
            <HmsDetailHeader avatar={initialsOf(r.patientName)} title={r.patientName} badge={<HmsBadge tone={PRIORITY_TONE[r.priority] || 'gray'}>{prettify(r.priority).toUpperCase()}</HmsBadge>}
              subtitle={`${r.patientUhid} · ${r.patientAge ?? '—'}y ${r.patientGender || ''}`} />
            <HmsStatStrip items={[
              { label: 'Source', value: prettify(r.referralSource) }, { label: 'Ward', value: r.recommendedWardType || '—' },
              { label: 'Advised', value: new Date(r.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) },
              { label: 'Doctor', value: r.referringDoctorName || '—' },
            ]} />
            <HmsDetailBody>
              <HmsSection title="Clinical">
                <HmsRow label="Provisional diagnosis" hint={r.provisionalDiagnosis || '—'} />
                <HmsRow label="Notes" hint={r.clinicalNotes || '—'} last />
              </HmsSection>
            </HmsDetailBody>
            <HmsDetailFooter><HmsButton block variant="primary" icon={BedDouble} onClick={() => onAdmit(r)}>Allocate bed &amp; admit</HmsButton></HmsDetailFooter>
          </>
        );
      }}
    />
  );
};

/* ------------------------------------------------------------------ overview */

const OverviewView: React.FC<{ state: IpdState; onNavigate: (tab: string, filter?: string) => void; open: Open }> = ({ state, onNavigate, open }) => {
  const critical = state.admissions.filter(isHighMews).sort((x, y) => (y.latestMewsScore || 0) - (x.latestMewsScore || 0));
  const wards = Array.from(new Set([...state.admissions.map((a) => a.wardName), ...state.beds.map((b) => b.wardName)].filter(Boolean))).sort();
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
      <div style={{ ...PANEL, padding: '18px 20px' }}>
        <HmsSection title="Deteriorating patients (MEWS ≥ 4)" right={<HmsButton size="sm" onClick={() => onNavigate('patients', 'mews')}>Open</HmsButton>}>
          {critical.length === 0 ? <HmsEmpty>No patient has a MEWS of 4 or more.</HmsEmpty> : critical.slice(0, 8).map((a, i, list) => (
            <HmsRow key={a.id} label={a.patientName} hint={`Bed ${a.bedNumber} · ${a.wardName}`}
              value={<span style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>{mewsBadge(a)}<HmsButton size="sm" icon={HeartPulse} onClick={() => open('vitals', a)}>Vitals</HmsButton></span>}
              last={i === list.length - 1} />
          ))}
        </HmsSection>
      </div>
      <div style={{ ...PANEL, padding: '18px 20px' }}>
        <HmsSection title="Waiting for a bed" right={<HmsButton size="sm" onClick={() => onNavigate('referrals')}>Open</HmsButton>}>
          {state.referrals.length === 0 ? <HmsEmpty>No admission advice is waiting.</HmsEmpty> : state.referrals.slice(0, 8).map((r, i, list) => (
            <HmsRow key={r.id} label={r.patientName} hint={`${prettify(r.referralSource)} · ${r.recommendedWardType}`}
              value={<HmsBadge tone={PRIORITY_TONE[r.priority] || 'gray'}>{prettify(r.priority).toUpperCase()}</HmsBadge>} last={i === list.length - 1} />
          ))}
        </HmsSection>
      </div>
      <div style={{ ...PANEL, padding: '18px 20px', gridColumn: '1 / -1' }}>
        <HmsSection title="Wards" right={<HmsButton size="sm" onClick={() => onNavigate('beds')}>Bed board</HmsButton>}>
          {wards.length === 0 ? <HmsEmpty>No ward has beds or patients yet.</HmsEmpty> : wards.map((w, i) => {
            const inWard = state.admissions.filter((a) => a.wardName === w);
            const free = state.beds.filter((b) => b.wardName === w).length;
            const crit = inWard.filter(isHighMews).length;
            return (
              <HmsRow key={w} label={w} hint={`${inWard.length} admitted · ${free} clean bed${free === 1 ? '' : 's'} free`}
                value={<HmsBadge tone={crit ? 'red' : free ? 'green' : 'amber'}>{crit ? `${crit} MEWS ≥ 4` : free ? 'BEDS FREE' : 'FULL'}</HmsBadge>}
                last={i === wards.length - 1} />
            );
          })}
        </HmsSection>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ workspace */

const TABS = ['overview', 'patients', 'beds', 'referrals', 'medication', 'rounds', 'discharged', 'ward-managers', 'bed-status', 'bed-requests'];
// the new look (docs/HEALTHRAY_GAP.md section 18): a short rail, with sub-tabs inside Ward and Bed management
const V2_SECTIONS = ['beds', 'medication', 'rounds', 'discharged', 'bed-requests'] as const;
type Section = (typeof V2_SECTIONS)[number];
const V2_PARENT: Record<string, Section> = { overview: 'beds', patients: 'beds', referrals: 'beds', 'bed-status': 'bed-requests', 'ward-managers': 'bed-requests' };
const V2_TITLE: Record<Section, string> = { beds: 'Ward', medication: 'Medication', rounds: 'Doctor rounds', discharged: 'Discharged patients', 'bed-requests': 'Bed management' };
const V2_TABS: Partial<Record<Section, [string, { key: string; label: string }[]]>> = {
  beds: ['Ward sections', [{ key: 'beds', label: 'Bed board' }, { key: 'patients', label: 'Inpatients' }, { key: 'referrals', label: 'Admission referrals' }]],
  'bed-requests': ['Bed management sections', [{ key: 'bed-requests', label: 'Bed requests' }, { key: 'bed-status', label: 'Bed status' }, { key: 'ward-managers', label: 'Ward managers' }]],
};
// who opens past stays from the ward station (ipd/discharged.SEE_ALL); a doctor sees their own in My patients
// the IPD department admin (MRD included) reads past stays too; the server checks the posting (gap §30.6 I6)
const SEES_DISCHARGED: string[] = ['WARD_MANAGER', 'HOSPITAL_ADMIN', 'SUPER_ADMIN', 'DEPARTMENT_ADMIN'];

export const IpdDashboard: React.FC = () => {
  const { format: formatMoney } = useCurrency();
  const money = (n: number) => formatMoney(n);
  const [searchParams, setSearchParams] = useSearchParams();
  const [state, setState] = useState<IpdState | null>(null);
  const [failed, setFailed] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [newSignal, setNewSignal] = useState(0);
  const { toast, show, clear } = useHmsToast();
  const v2 = useUiPrefs().theme === 'v2';
  const { user } = useAuth();
  const seesDischarged = SEES_DISCHARGED.includes(String(user?.role));
  const requested = searchParams.get('tab') || 'overview';
  const known = TABS.includes(requested) && (requested !== 'discharged' || seesDischarged) ? requested : 'overview';
  // the new look has no overview: the bed board is the ward's home
  const activeTab = v2 && known === 'overview' ? 'beds' : known;
  const parent: Section = V2_PARENT[activeTab] || (activeTab as Section);
  const initialFilter = searchParams.get('filter') || undefined;
  const initialSelect = searchParams.get('select') || undefined;
  const stage = (v2 && initialFilter?.startsWith('stage:') ? initialFilter.slice(6) : '') as StayStage | '';

  const load = useCallback(async () => {
    try {
      const [admissions, referrals, beds, codeBlues] = await Promise.all([
        ipdService.getAdmissions(), ipdService.getReferrals({ status: 'PENDING_ADMISSION' }), ipdService.getAvailableBeds(), ipdService.getCodeBlueIncidents('ACTIVE'),
      ]);
      // the ward station shows patients still in hospital; a discharged (or LAMA, deceased, transferred) stay leaves the list
      const inHospital = admissions.filter((x) => IN_HOSPITAL.includes(String(x.status)));
      const today = new Date();
      setState({ admissions: inHospital, leftToday: admissions.filter((x) => stayStage(x, today) === 'discharged'), referrals, beds, codeBlue: codeBlues?.[0] || null });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
    // an active Code Blue anywhere must reach every ward station quickly
    const t = setInterval(() => {
      ipdService.getCodeBlueIncidents('ACTIVE')
        .then((list) => setState((s) => (s ? { ...s, codeBlue: list?.[0] || null } : s)))
        .catch(() => undefined);
    }, 15000);
    return () => clearInterval(t);
  }, [load]);

  const goTo = (tab: string, filter?: string, select?: string) => {
    const next: Record<string, string> = {};
    if (tab !== 'overview') next.tab = tab;
    if (filter) next.filter = filter;
    if (select) next.select = select;
    setSearchParams(next);
  };
  const open: Open = (kind, adm) => setDialog({ kind, adm });
  const close = () => setDialog(null);
  const refresh = () => { void load().then(() => show('Refreshed')); };
  const reload = () => { void load(); };

  const printWristband = async (a: Adm) => {
    try {
      setDialog({ kind: 'wristband', adm: a, wristband: await ipdService.getWristband(a.id) });
    } catch {
      show('The wristband could not be loaded.', 'error');
    }
  };
  const triggerCodeBlue = async () => {
    if (!window.confirm('Broadcast a Code Blue to every ward station now?')) return;
    try {
      const incident = await ipdService.triggerCodeBlue({ resuscitationNotes: 'Code Blue broadcast initiated from the ward station.' });
      setState((s) => (s ? { ...s, codeBlue: incident } : s));
      setDialog({ kind: 'codeblue' });
      reload();
    } catch {
      show('Code Blue could not be broadcast. Use the overhead call system.', 'error');
    }
  };
  const admitNew = () => setDialog({ kind: 'admit', referral: null });

  const admissions = state?.admissions || [];
  const high = admissions.filter(isHighMews).length;
  // bed-management Phase 4: the Ward Manager's alerts (waiting, reservations about to run out, ED handovers to confirm)
  const [bedAlerts, setBedAlerts] = useState<{ waiting: number; expiringSoon: number; handovers: number } | null>(null);
  const loadBedAlerts = useCallback(() => { api.get('/ipd/bed-requests').then((r) => setBedAlerts(r.data.alerts)).catch(() => setBedAlerts(null)); }, []);
  // Phase 5: beds Housekeeping has finished, waiting for this Ward Manager (or the IPD admin) to check
  const [toVerify, setToVerify] = useState(0);
  const loadCleaning = useCallback(() => { api.get('/ipd/cleaning').then((r) => setToVerify(r.data.alerts?.toVerify || 0)).catch(() => setToVerify(0)); }, []);
  useEffect(() => { loadBedAlerts(); loadCleaning(); }, [loadBedAlerts, loadCleaning, state]);
  const bedAlertCount = bedAlerts ? bedAlerts.waiting + bedAlerts.expiringSoon + bedAlerts.handovers : undefined;
  const [stayId, setStayId] = useState<string | null>(null);
  const navGroups: HmsNavGroup[] = [
    { label: 'Overview', items: [{ key: 'overview', label: 'Ward overview', icon: LayoutDashboard, alert: high > 0 }] },
    {
      label: 'Patients',
      items: [
        { key: 'patients', label: 'Inpatients', icon: Users, count: state ? admissions.length : undefined },
        { key: 'beds', label: 'Bed board', icon: BedDouble, count: state ? state.beds.length : undefined },
        { key: 'referrals', label: 'Admission referrals', icon: ClipboardList, count: state ? state.referrals.length : undefined, alert: (state?.referrals.length || 0) > 0 },
        ...(seesDischarged ? [{ key: 'discharged', label: 'Discharged patients', icon: LogOut }] : []),
      ],
    },
    {
      label: 'Clinical',
      items: [
        { key: 'medication', label: 'Medication (e-MAR)', icon: Pill },
        { key: 'rounds', label: 'Doctor rounds', icon: Stethoscope },
      ],
    },
    // bed-management Phase 2: which wards each Ward Manager runs (the IPD admin assigns; everyone in IPD can see it)
    { label: 'Wards', items: [
      { key: 'bed-requests', label: 'Bed requests', icon: Hourglass, count: bedAlertCount || undefined,
        alert: !!bedAlerts && (bedAlerts.expiringSoon + bedAlerts.handovers) > 0 },
      { key: 'bed-status', label: 'Bed status', icon: Wrench, count: toVerify || undefined, alert: toVerify > 0 }, { key: 'ward-managers', label: 'Ward managers', icon: UserCog }] },
  ];

  const subTabs = v2 ? V2_TABS[parent] : undefined;
  const v2Nav: HmsNavGroup[] = [{
    label: 'Ward',
    items: [
      { key: 'beds', label: 'Ward: bed board, inpatients, referrals', icon: BedDouble, count: state ? admissions.length : undefined, alert: high > 0 || (state?.referrals.length || 0) > 0 },
      { key: 'medication', label: 'Medication (e-MAR)', icon: Pill },
      { key: 'rounds', label: 'Doctor rounds', icon: Stethoscope },
      ...(seesDischarged ? [{ key: 'discharged', label: 'Discharged patients', icon: LogOut }] : []),
      { key: 'bed-requests', label: 'Bed management: requests, bed status, ward managers', icon: Hourglass, count: (bedAlertCount || 0) + toVerify || undefined,
        alert: (!!bedAlerts && (bedAlerts.expiringSoon + bedAlerts.handovers) > 0) || toVerify > 0 },
    ],
  }];

  const cb = state?.codeBlue;
  let view: React.ReactNode = null;
  if (state) {
    if (activeTab === 'overview') view = <OverviewView state={state} onNavigate={goTo} open={open} />;
    else if (v2 && activeTab === 'beds') view = <IpdBedBoard key={`board-${stage}`} admissions={admissions} leftToday={state.leftToday} beds={state.beds} stage={stage} money={money}
      onOpen={(x) => goTo('patients', undefined, x.id)} onAdmit={admitNew} onAllDischarged={seesDischarged ? () => goTo('discharged') : undefined} />;
    else if (activeTab === 'beds') view = <BedsView state={state} initialFilter={initialFilter} open={open} onNavigate={goTo} onAdmitBed={admitNew} money={money} />;
    else if (activeTab === 'discharged') view = stayId
      ? <DischargedStayView admissionId={stayId} onBack={() => setStayId(null)} />
      : <DischargedPatientsView onOpen={setStayId} />;
    else if (activeTab === 'ward-managers') view = <WardManagersView notify={show} />;
    else if (activeTab === 'bed-status') view = <BedStatusBoard notify={show} />;
    else if (activeTab === 'bed-requests') view = <BedRequestsView notify={show} onChanged={() => { loadBedAlerts(); void load(); }} />;
    // new look: Medication and Doctor rounds are the ward's own work boards; a row opens the record on Medicines / Doctor
    else if (v2 && activeTab === 'medication') view = <IpdMedRound admissions={admissions}
      renderRecord={(x) => <PatientDetail key={x.id} a={x} focus="medication" open={open} onPrintWristband={printWristband} money={money} onChanged={reload} />} />;
    else if (v2 && activeTab === 'rounds') view = <IpdRoundList admissions={admissions} badge={mewsBadge} onConsultQueue={() => open('consult', null)}
      renderRecord={(x) => <PatientDetail key={x.id} a={x} focus="rounds" open={open} onPrintWristband={printWristband} money={money} onChanged={reload} />} />;
    else if (activeTab === 'referrals') view = <ReferralsView state={state} onAdmit={(r) => setDialog({ kind: 'admit', referral: r })} />;
    else view = <PatientsView key={`${activeTab}-${initialFilter || ''}-${initialSelect || ''}`} state={state} focus={activeTab === 'medication' ? 'medication' : activeTab === 'rounds' ? 'rounds' : 'care'}
      initialFilter={initialFilter} initialSelect={initialSelect} open={open} onPrintWristband={printWristband} money={money} newSignal={activeTab === 'patients' ? newSignal : 0} onChanged={reload} />;
  }

  const a = dialog?.adm || null;
  return (
    <HmsShell
      navLabel="IPD navigation" navGroups={v2 ? v2Nav : navGroups} activeKey={v2 ? parent : activeTab} onNavigate={(k) => goTo(k)}
      department={{ name: 'Inpatient Department', scope: 'Wards · Beds · ICU', roleBadge: 'WARD', roleName: 'Ward station', responsibility: 'Admissions · care · discharge' }}
      roleLabel="IPD"
      crumb="IPD · Ward station"
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone={failed ? 'red' : state ? 'green' : 'gray'} dot>{failed ? 'Not loaded' : state ? 'Live' : 'Loading'}</HmsBadge></span>}
      altShortcuts={{ KeyR: refresh, KeyN: () => { if (activeTab !== 'patients') goTo('patients'); setNewSignal((n) => n + 1); }, KeyB: () => { void triggerCodeBlue(); } }}
      shortcutHelp={[['Alt+N', 'Admit a patient'], ['Alt+B', 'Code Blue'], ['Alt+R', 'Refresh']]}
    >
      <HmsToast toast={toast} onClose={clear} />
      <MyHandoversNotice onOpen={(no) => goTo('patients', no)} />
      <UnsignedNotice onOpen={(no) => goTo('patients', no)} />
      {cb && (
        <HmsNotice tone="red" action={<HmsButton size="sm" variant="danger" icon={AlertOctagon} onClick={() => setDialog({ kind: 'codeblue' })}>Open crash console</HmsButton>}>
          Code Blue in progress: {cb.wardName} · Bed {cb.bedNumber} · {cb.patientName} ({cb.patientUhid})
        </HmsNotice>
      )}
      <HmsPageHeader
        title={v2 ? V2_TITLE[parent] : 'IPD Ward Workspace'}
        description="Inpatients and beds, MEWS monitoring, medication, doctor rounds, running bills and discharge."
        actions={[
          { label: v2 ? 'Admit' : 'Admit patient', icon: Plus, onClick: admitNew, primary: true, shortcutKey: 'N' },
          { label: 'Code Blue', icon: AlertOctagon, onClick: () => { void triggerCodeBlue(); }, shortcutKey: 'B' },
          { label: 'Refresh', icon: RefreshCw, onClick: refresh, shortcutKey: 'R' },
        ]}
      />
      {failed && !state && <HmsNotice tone="red">The ward station could not be loaded. Check the connection and refresh (Alt+R).</HmsNotice>}
      {!v2 && <HmsKpiRow items={[
        { key: 'admitted', label: 'Admitted now', unit: 'patients', value: state ? admissions.length : null, loading: !state && !failed,
          badge: { text: 'LIVE', tone: 'blue' }, caption: state ? `${new Set(admissions.map((x) => x.wardName)).size} wards` : 'Loading…',
          onOpen: () => goTo('patients'), title: 'Open inpatients' },
        { key: 'mews', label: 'MEWS 4 or more', unit: 'patients', value: state ? high : null, loading: !state && !failed, alert: high > 0,
          badge: high ? { text: 'REVIEW NOW', tone: 'red' } : { text: 'CLEAR', tone: 'green' }, caption: 'Deteriorating patients',
          captionTone: high ? 'amber' : 'muted', onOpen: () => goTo('patients', 'mews'), title: 'Open patients with MEWS of 4 or more' },
        { key: 'beds', label: 'Clean beds free', unit: 'beds', value: state ? state.beds.length : null, loading: !state && !failed,
          badge: state && state.beds.length === 0 ? { text: 'FULL', tone: 'amber' } : { text: 'READY', tone: 'green' }, caption: 'Ready for admission',
          onOpen: () => goTo('beds', 'free'), title: 'Open free beds on the bed board' },
        { key: 'referrals', label: 'Waiting for a bed', unit: 'referrals', value: state ? state.referrals.length : null, loading: !state && !failed,
          badge: state?.referrals.length ? { text: 'PENDING', tone: 'amber' } : { text: 'CLEAR', tone: 'green' }, caption: 'Admission advice from OPD and ER',
          onOpen: () => goTo('referrals'), title: 'Open admission referrals' },
      ]} />}
      {subTabs && <HmsSubTabs label={subTabs[0]} value={activeTab} onChange={(k) => goTo(k)} items={subTabs[1]} />}
      {view}

      {/* the IPD pop-ups are styled by ipd-modals.css, which only applies inside .ipd-tw */}
      <div className="ipd-tw">
      {dialog?.kind === 'codeblue' && cb && <CodeBlueSirenModal isOpen onClose={close} incident={cb} onIncidentUpdated={reload} />}
      {dialog?.kind === 'admit' && <IpdAdmissionIntakeModal onClose={close} onSuccess={() => { close(); show('Patient admitted'); reload(); }} initialReferral={dialog.referral || null} />}
      {dialog?.kind === 'wristband' && dialog.wristband && <WristbandPrintModal wristband={dialog.wristband} onClose={close} />}
      {dialog?.kind === 'passes' && a && <AttendantPassPrintModal admission={a} passes={a.attendantPasses || []} onClose={close} />}
      {dialog?.kind === 'mlc' && a?.mlcRecord && <MlcIntimationPrintModal admission={a} mlc={a.mlcRecord} onClose={close} />}
      {dialog?.kind === 'vitals' && a && <InpatientVitalsModal isOpen onClose={close} admission={a} onVitalsRecorded={reload} />}
      {dialog?.kind === 'risk' && a && <PatientRiskAssessmentModal isOpen onClose={close} admission={a} onAssessmentCompleted={reload} />}
      {dialog?.kind === 'fluid' && a && <FluidBalanceModal isOpen onClose={close} admission={a} />}
      {dialog?.kind === 'handover' && a && <ShiftHandoverModal isOpen onClose={close} admission={a} />}
      {dialog?.kind === 'transfer' && a && <BedTransferModal isOpen onClose={close} admission={a} onTransferCompleted={reload} />}
      {dialog?.kind === 'round' && a && <ClinicalRoundsModal isOpen onClose={close} admission={a} onRoundSaved={reload} />}
      {dialog?.kind === 'cpoe' && a && <CpoeDirectivesModal isOpen onClose={close} admission={a} onDirectiveChanged={reload} />}
      {dialog?.kind === 'consult' && <CrossConsultationModal isOpen onClose={close} admission={a} onConsultationUpdated={reload} />}
      {dialog?.kind === 'rx' && a && <InpatientPrescriptionModal isOpen onClose={close} admission={a} onOrderCreated={reload} />}
      {dialog?.kind === 'emar' && a && <EMarAdministrationModal isOpen onClose={close} admission={a} onActionComplete={reload} />}
      {dialog?.kind === 'indent' && a && <WardDrugIndentModal isOpen onClose={close} admission={a} onUpdated={reload} />}
      {dialog?.kind === 'investigation' && a && <InpatientInvestigationModal isOpen onClose={close} admission={a} onUpdated={reload} />}
      {dialog?.kind === 'transfusion' && a && <BloodTransfusionModal isOpen onClose={close} admission={a} onUpdated={reload} />}
      {dialog?.kind === 'ledger' && a && <RunningLedgerModal isOpen onClose={close} admission={a} onUpdated={reload} />}
      {dialog?.kind === 'surgery' && a && <RequestSurgeryModal admission={a} onClose={close} onDone={(msg) => { close(); show(msg); }} />}
      {dialog?.kind === 'discharge' && a && <DischargeDeskModal isOpen onClose={close} admission={a} onUpdated={reload} />}
      </div>
    </HmsShell>
  );
};

export default IpdDashboard;
