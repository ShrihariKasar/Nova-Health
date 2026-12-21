// Operation Theatre workspace (ot-plan.md Phases 2–5): the theatre list for a day — every theatre's cases in time order,
// the request queue (emergency first), the emergency theatre's releases (D1). One screen; scheduling, moving and
// cancelling, the pre-op checklist, receiving in OT, the in-theatre case card and the D4 consent review are dialogs on it. Replaces the old sample-data dashboard: everything here comes from /ot.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, CalendarClock, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Circle, ClipboardCheck, Clock, DoorOpen, Droplet, ListOrdered, RefreshCw, Scissors, ShieldCheck, ShieldOff, Undo2, Users, X, XCircle } from 'lucide-react';
import {
  HMS, INPUT, PANEL, SECTION_LABEL, HmsBadge, HmsButton, HmsEmpty, HmsField, HmsKpiRow, HmsModal, HmsNotice, HmsPageHeader,
  HmsShell, HmsToast, useHmsToast, HmsCountChips, HmsSubTabs, HmsTable,
} from '../../components/hms';
import type { HmsColumn, HmsNavGroup, HmsState, HmsTone } from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { T } from '../../styles/tokens';
import { BillingAttention } from '../billing/BillingAttention';
import type { AttentionItem } from '../billing/BillingAttention';
import { useAuth } from '../../context/AuthContext';
import { RoleType } from '../../types';
import { otError, otService } from '../../services/otService';
import { MyHandoversNotice } from '../ipd/CareTeamSection';
import { MyPatientsView } from '../doctor/MyPatientsView';
import type { ConsentReview, OtBoard, OtStaff, PreOpChecklist as Checklist, PreOpItem, RecoveryCase, Surgery, SurgeryDetail, SurgeryStatus, SurgeryUrgency } from '../../services/otService';
import { CaseCard as TheatreCaseCard } from './CaseCard';
import { OtCommand } from './OtCommand';
import { PreOpChecklist } from './PreOpChecklist';
import { OtCalendar } from './OtCalendar';
import { CASE_STEP_LABEL, CASE_TAB_LABEL, OT_CALENDAR_CHIPS, OT_CHIPS, OT_CHIP_LABEL, OT_PAGE_TITLE, OT_STAGES, caseSteps, caseTabs, defaultCaseTab, nextRequest, otPages, otStage } from './otRules';

/** New look: the line under each rail page's title. */
const PAGE_DESCRIPTION: Record<OtPage, string> = {
  list: "Each theatre's day by the hour; requests from the wards wait beside it. Tap a case to see its steps, checklist and theatre record.",
  mine: 'Surgeries for the patients in your care.',
  command: 'How the theatres are used, what started on time, why cases were cancelled, and whether the safety steps were followed. Tap a card to see its detail.',
  reviews: 'Emergency consent exceptions waiting for your review.',
};
import type { CaseTab, OtChip, OtPage } from './otRules';

const POLL_MS = 20000;
const ADMINS = [RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN];
const canSchedule = (r: RoleType) => [RoleType.OT_MANAGER, RoleType.DEPARTMENT_ADMIN, ...ADMINS].includes(r);
const canReceive = (r: RoleType) => [RoleType.NURSE, RoleType.OT_MANAGER, RoleType.ANESTHETIST, ...ADMINS].includes(r);
const canAbandon = (r: RoleType) => [RoleType.SURGEON, RoleType.ANESTHETIST, RoleType.OT_MANAGER].includes(r);
const NEVER_OVERRIDDEN: PreOpItem[] = ['SURGICAL_CONSENT', 'ANAESTHESIA_CONSENT', 'FITNESS'];   // D4

const ROLE_NAME: Partial<Record<RoleType, string>> = {
  [RoleType.OT_MANAGER]: 'OT Manager', [RoleType.SURGEON]: 'Surgeon', [RoleType.ANESTHETIST]: 'Anaesthetist',
  [RoleType.NURSE]: 'OT Nurse', [RoleType.DEPARTMENT_ADMIN]: 'OT In-charge', [RoleType.HOSPITAL_ADMIN]: 'Hospital Admin',
};
const STATUS_LABEL: Record<SurgeryStatus, string> = {
  REQUESTED: 'Requested', SCHEDULED: 'Scheduled', RECEIVED_IN_OT: 'In OT', IN_SURGERY: 'In surgery', IN_RECOVERY: 'Recovery',
  RETURNED_TO_WARD: 'Back on ward', CLOSED: 'Closed', CANCELLED: 'Cancelled', ABANDONED: 'Abandoned',
};
const STATUS_TONE: Partial<Record<SurgeryStatus, HmsTone>> = { SCHEDULED: 'blue', RECEIVED_IN_OT: 'amber', IN_SURGERY: 'red', IN_RECOVERY: 'amber', CLOSED: 'green' };
const URGENCY_TONE: Record<SurgeryUrgency, HmsTone> = { EMERGENCY: 'red', URGENT: 'amber', ELECTIVE: 'gray' };

const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—');
const since = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
// a theatre lane carries full cards only while the patient is in the theatre; after that, one line saying where they are now
const IN_THEATRE = new Set(['SCHEDULED', 'RECEIVED_IN_OT', 'IN_SURGERY']);
const whereNow = (s: Surgery) =>
  s.status === 'IN_RECOVERY' ? 'In the recovery bay'
    : s.status === 'RETURNED_TO_WARD' ? `On the ward${s.bed ? ` · ${s.ward || ''} ${s.bed}` : ''} · notes to close`
      : s.status === 'CLOSED' ? `Closed · on the ward${s.bed ? ` ${s.bed}` : ''}`
        : 'Returned un-operated';
const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localInput = (d: Date) => `${isoDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** A sensible first slot: the next half hour if the day is today, else 09:00. */
const firstSlot = (day: string) => {
  const now = new Date();
  if (day !== isoDay(now)) return `${day}T09:00`;
  const d = new Date(now.getTime() + 30 * 60000);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  return localInput(d);
};
const toIso = (local: string) => new Date(local).toISOString();

// ---------------------------------------------------------------- case card

const CaseCard: React.FC<{ s: Surgery; onOpen: () => void; showTime?: boolean }> = ({ s, onOpen, showTime }) => (
  <button type="button" onClick={onOpen} title={`Open ${s.bookingNumber}`}
    style={{ textAlign: 'left', width: '100%', background: '#fff', border: `1px solid ${HMS.border}`, borderLeft: `5px solid ${s.urgency === 'EMERGENCY' ? '#dc2626' : s.urgency === 'URGENT' ? '#d97706' : HMS.primary}`,
      borderRadius: '10px', padding: '10px 12px', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '4px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', alignItems: 'center' }}>
      <span style={{ fontSize: '13px', fontWeight: 700, color: HMS.label }}>
        {showTime ? `${hm(s.scheduledStart)}–${hm(s.scheduledEnd)}` : s.bookingNumber}
      </span>
      {showTime ? <HmsBadge tone={STATUS_TONE[s.status] || 'gray'}>{STATUS_LABEL[s.status]}</HmsBadge>
        : <HmsBadge tone={URGENCY_TONE[s.urgency]} dot={s.urgency === 'EMERGENCY'}>{s.urgency}</HmsBadge>}
    </div>
    <div style={{ fontSize: '14px', fontWeight: 600, color: HMS.text }}>{s.patient.name} <span style={{ fontWeight: 400, color: HMS.textSecondary, fontSize: '12px' }}>{s.patient.uhid}</span></div>
    <div style={{ fontSize: '13px', color: HMS.text }}>{s.procedureName}</div>
    <div style={{ fontSize: '12px', color: HMS.textSecondary }}>
      {s.surgeon || 'No surgeon'}{s.anaesthetist ? ` · ${s.anaesthetist}` : ''}{s.ward ? ` · ${s.ward}${s.bed ? ` ${s.bed}` : ''}` : ''}
    </div>
    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
      {showTime && s.urgency !== 'ELECTIVE' && <HmsBadge tone={URGENCY_TONE[s.urgency]}>{s.urgency}</HmsBadge>}
      {s.anaesthesiaType && <HmsBadge tone="gray">{s.anaesthesiaType}</HmsBadge>}
      {s.preop && <HmsBadge tone={s.preop.done === s.preop.required ? 'green' : 'amber'}><ClipboardCheck size={11} style={{ marginRight: 3, verticalAlign: '-1px' }} />PRE-OP {s.preop.done}/{s.preop.required}</HmsBadge>}
      {s.bloodRequired && <HmsBadge tone="red"><Droplet size={11} style={{ marginRight: 3, verticalAlign: '-1px' }} />BLOOD</HmsBadge>}
      {s.edNumber && <HmsBadge tone="red">ED {s.edCategory?.replace('CAT_', 'CAT ')}</HmsBadge>}
      {s.mlc && <HmsBadge tone="dark">MLC</HmsBadge>}
      {s.dueAt && s.status === 'REQUESTED' && <HmsBadge tone={s.overdue ? 'red' : 'amber'}>{s.overdue ? 'OVERDUE' : `BY ${hm(s.dueAt)}`}</HmsBadge>}
    </div>
  </button>
);

// ---------------------------------------------------------------- schedule / reschedule dialog

const SlotDialog: React.FC<{ s: Surgery; board: OtBoard; staff: OtStaff | null; move: boolean; onClose: () => void; onDone: (msg: string) => void;
  /** new look: a free hour clicked on the calendar (theatre id and a local yyyy-mm-ddThh:mm start) */
  initialTheatreId?: string; initialStart?: string }> = ({ s, board, staff, move, onClose, onDone, initialTheatreId, initialStart }) => {
  const defaultTheatre = initialTheatreId || s.theatreId
    || (s.urgency === 'EMERGENCY' ? board.theatres.find((t) => t.emergencyReserved) : board.theatres.find((t) => !t.emergencyReserved))?.id
    || board.theatres[0]?.id || '';
  const [theatreId, setTheatreId] = useState(defaultTheatre);
  const [start, setStart] = useState(initialStart || (s.scheduledStart ? localInput(new Date(s.scheduledStart)) : firstSlot(board.date)));
  const [minutes, setMinutes] = useState(String(s.scheduledStart && s.scheduledEnd
    ? Math.round((+new Date(s.scheduledEnd) - +new Date(s.scheduledStart)) / 60000) : s.expectedMinutes || 60));
  const [anaesthetistId, setAnaesthetistId] = useState(s.anaesthetistId || '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const theatre = board.theatres.find((t) => t.id === theatreId);
  const submit = async () => {
    setBusy(true); setError('');
    const startIso = toIso(start);
    const body = { theatreId, start: startIso, end: new Date(+new Date(startIso) + (Number(minutes) || 60) * 60000).toISOString(), anaesthetistId, reason };
    try {
      const r = move ? await otService.reschedule(s.id, body) : await otService.schedule(s.id, body);
      onDone(`${r.bookingNumber} ${move ? 'moved to' : 'booked in'} ${r.theatreCode} at ${hm(r.scheduledStart)}`);
    } catch (e) { setError(otError(e)); setBusy(false); }
  };
  return (
    <HmsModal title={move ? 'Move surgery' : 'Schedule surgery'} description={`${s.patient.name} · ${s.procedureName}`} onClose={onClose} busy={busy} width={560}
      footer={<><HmsButton variant="secondary" onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="primary" icon={CalendarClock} onClick={() => void submit()} disabled={busy || !theatreId} data-autofocus>{move ? 'Move' : 'Book slot'}</HmsButton></>}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div role="group" aria-label="Theatre" style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(board.theatres.length, 4) || 1}, minmax(0,1fr))`, gap: '8px' }}>
          {board.theatres.map((t) => {
            const on = t.id === theatreId;
            return (
              <button key={t.id} type="button" aria-pressed={on} onClick={() => setTheatreId(t.id)}
                style={{ height: '56px', borderRadius: '10px', border: `1px solid ${on ? HMS.primaryBorder : HMS.border}`, background: on ? HMS.primaryTint : '#fff', color: on ? HMS.primaryStrong : HMS.text, fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}>
                {t.code}{t.emergencyReserved && <div style={{ fontSize: '11px', color: '#dc2626', fontWeight: 600 }}>Emergency</div>}
              </button>
            );
          })}
        </div>
        {theatre?.emergencyReserved && s.urgency !== 'EMERGENCY' && (
          <HmsNotice tone="amber">{theatre.code} is kept for emergencies. A {s.urgency.toLowerCase()} case needs a release covering this slot (D1).</HmsNotice>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: '12px' }}>
          <HmsField label="Start" required><input type="datetime-local" style={INPUT} value={start} onChange={(e) => setStart(e.target.value)} /></HmsField>
          <HmsField label="Minutes" hint={s.expectedMinutes ? `Catalogue: ${s.expectedMinutes}` : undefined}>
            <input style={INPUT} inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value.replace(/\D/g, ''))} />
          </HmsField>
        </div>
        <HmsField label="Anaesthetist" hint="Can be added later">
          <select style={INPUT} value={anaesthetistId} onChange={(e) => setAnaesthetistId(e.target.value)}>
            <option value="">Not yet assigned</option>
            {(staff?.anaesthetists || []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </HmsField>
        {move && <HmsField label="Reason for the move" required><input style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. emergency took the theatre" /></HmsField>}
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        <button type="submit" hidden />
      </form>
    </HmsModal>
  );
};

// ---------------------------------------------------------------- small dialogs

const ReasonDialog: React.FC<{ title: string; description: string; action: string; onClose: () => void; run: (reason: string) => Promise<void> }> = ({ title, description, action, onClose, run }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => { setBusy(true); setError(''); try { await run(reason); } catch (e) { setError(otError(e)); setBusy(false); } };
  return (
    <HmsModal title={title} description={description} onClose={onClose} busy={busy} width={480}
      footer={<><HmsButton variant="secondary" onClick={onClose} disabled={busy}>Back</HmsButton><HmsButton variant="danger" onClick={() => void submit()} disabled={busy}>{action}</HmsButton></>}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <HmsField label="Reason" required><input style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} data-autofocus /></HmsField>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        <button type="submit" hidden />
      </form>
    </HmsModal>
  );
};

const ReleaseDialog: React.FC<{ board: OtBoard; onClose: () => void; onDone: (msg: string) => void }> = ({ board, onClose, onDone }) => {
  const reserved = board.theatres.filter((t) => t.emergencyReserved);
  const [theatreId, setTheatreId] = useState(reserved[0]?.id || '');
  const [start, setStart] = useState(firstSlot(board.date));
  const [end, setEnd] = useState(`${board.date}T17:00`);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const r = await otService.release(theatreId, { start: toIso(start), end: toIso(end), reason });
      onDone(`${r.theatreCode} released ${hm(r.startsAt)}–${hm(r.endsAt)}`);
    } catch (e) { setError(otError(e)); setBusy(false); }
  };
  return (
    <HmsModal title="Release the emergency theatre" description="Opens it for planned cases for this window only. It closes again by itself at the end (D1)." onClose={onClose} busy={busy} width={520}
      footer={<><HmsButton variant="secondary" onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={ShieldOff} onClick={() => void submit()} disabled={busy || !theatreId}>Record release</HmsButton></>}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {reserved.length > 1 && (
          <HmsField label="Theatre"><select style={INPUT} value={theatreId} onChange={(e) => setTheatreId(e.target.value)}>{reserved.map((t) => <option key={t.id} value={t.id}>{t.code} · {t.name}</option>)}</select></HmsField>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <HmsField label="From" required><input type="datetime-local" style={INPUT} value={start} onChange={(e) => setStart(e.target.value)} /></HmsField>
          <HmsField label="Until" required><input type="datetime-local" style={INPUT} value={end} onChange={(e) => setEnd(e.target.value)} /></HmsField>
        </div>
        <HmsField label="Reason" required><input style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. no emergencies listed, elective backlog" /></HmsField>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        <button type="submit" hidden />
      </form>
    </HmsModal>
  );
};

// ---------------------------------------------------------------- case panel

const CasePanel: React.FC<{ id: string; manage: boolean; role: RoleType; userId: string; onClose: () => void; onAct: (kind: CaseAction, s: Surgery) => void; onMoved: (msg: string) => void;
  /** new look: draw as the side panel beside the calendar, with the step bar and the sections as tabs */
  asPanel?: boolean }> = ({ id, manage, role, userId, onClose, onAct, onMoved, asPanel }) => {
  const [s, setS] = useState<SurgeryDetail | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<CaseTab | null>(null);
  useEffect(() => { otService.surgery(id).then(setS).catch((e) => setError(otError(e))); }, [id]);
  const open = s && (s.status === 'REQUESTED' || s.status === 'SCHEDULED');
  const ownRequest = !!s && s.ownerIds.includes(userId);
  const receivable = !!s && (s.status === 'SCHEDULED' || (s.status === 'REQUESTED' && s.urgency === 'EMERGENCY')) && canReceive(role);
  const actions = <>
    {s?.status === 'RECEIVED_IN_OT' && canAbandon(role) && <HmsButton variant="danger" icon={Undo2} onClick={() => onAct('abandon', s)}>Return un-operated</HmsButton>}
    {receivable && <HmsButton variant="primary" icon={DoorOpen} onClick={() => onAct('receive', s!)}>Receive in OT</HmsButton>}
    {open && (manage || ownRequest) && <HmsButton variant="danger" icon={XCircle} onClick={() => onAct('cancel', s!)}>Cancel surgery</HmsButton>}
    {s?.status === 'REQUESTED' && s.urgency === 'EMERGENCY' && manage && <HmsButton variant="danger" icon={Scissors} onClick={() => onAct('accept', s)}>Accept now</HmsButton>}
    {open && manage && <HmsButton variant="primary" icon={CalendarClock} onClick={() => onAct(s!.status === 'REQUESTED' ? 'schedule' : 'move', s!)}>{s!.status === 'REQUESTED' ? 'Schedule' : 'Move'}</HmsButton>}
  </>;
  // the surgery's sections; the old look stacks them in one pop-up, the new look puts them under tabs
  const parts = s ? {
    details: (
      <>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 16px', fontSize: '14px' }}>
          {([
            ['Procedure', s.procedureName], ['Urgency', s.urgency], ['Surgeon', s.surgeon || '—'], ['Anaesthetist', s.anaesthetist || 'Not assigned'],
            ['Anaesthesia', s.anaesthesiaType || '—'], ['Blood', s.bloodRequired ? 'Required' : 'Not required'],
            ['Ward / bed', s.ward ? `${s.ward}${s.bed ? ` · ${s.bed}` : ''}` : '—'], ['Admission', s.admissionNumber || '—'],
            ['Theatre', s.theatreCode || '—'], ['Slot', s.scheduledStart ? `${new Date(s.scheduledStart).toLocaleDateString()} ${hm(s.scheduledStart)}–${hm(s.scheduledEnd)}` : '—'],
          ] as [string, string][]).map(([k, v]) => (
            <div key={k}><div style={{ fontSize: '12px', color: HMS.textSecondary }}>{k}</div><div style={{ color: HMS.text, fontWeight: 500 }}>{v}</div></div>
          ))}
        </div>
        {s.preOpDiagnosis && <div style={{ fontSize: '14px' }}><div style={{ fontSize: '12px', color: HMS.textSecondary }}>Pre-op diagnosis</div>{s.preOpDiagnosis}</div>}
      </>
    ),
    theatre: (['RECEIVED_IN_OT', 'IN_SURGERY', 'IN_RECOVERY', 'RETURNED_TO_WARD', 'CLOSED'] as SurgeryStatus[]).includes(s.status) && (
      <div>
        <div style={{ ...SECTION_LABEL, marginBottom: '8px' }}>In theatre</div>
        <TheatreCaseCard surgeryId={s.id} onMoved={onMoved} canClose={manage || (role === RoleType.SURGEON && ownRequest)} />
      </div>
    ),
    preop: s.status !== 'CANCELLED' && (
      <div>
        <div style={{ ...SECTION_LABEL, marginBottom: '8px' }}>Pre-op checklist</div>
        <PreOpChecklist surgeryId={s.id} />
      </div>
    ),
    charges: <ChargesPanel s={s} manage={manage} onChanged={() => otService.surgery(id).then(setS).catch(() => undefined)} />,
    history: (
      <div>
        <div style={{ ...SECTION_LABEL, marginBottom: '8px' }}>History</div>
        {s.events.map((e, i) => (
          <div key={i} style={{ display: 'flex', gap: '10px', fontSize: '13px', padding: '6px 0', borderTop: i ? `1px solid ${HMS.border}` : undefined }}>
            <span style={{ color: HMS.textSecondary, minWidth: '120px' }}>{new Date(e.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
            <span style={{ flex: 1 }}><b>{STATUS_LABEL[e.to as SurgeryStatus] || e.to}</b>{e.from === e.to ? ' (moved)' : ''}{e.reason ? ` — ${e.reason}` : ''}</span>
            <span style={{ color: HMS.textSecondary }}>{e.by}</span>
          </div>
        ))}
      </div>
    ),
  } : null;

  // new look: the side panel — the step bar shows where the surgery is on its path, the sections sit under tabs
  if (asPanel) {
    const tabs = s ? caseTabs(s.status) : [];
    const current: CaseTab = tab && tabs.includes(tab) ? tab : s ? defaultCaseTab(s.status) : 'details';
    const steps = s ? caseSteps(s) : [];
    return (
      <section aria-label={s ? `Surgery ${s.patient.name}` : 'Surgery'} style={{ ...PANEL, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={{ fontSize: '18px', fontWeight: 700, color: T.text, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s ? s.patient.name : 'Loading…'}</h2>
            {s && <div style={{ fontSize: '13px', color: T['text-secondary'], marginTop: '2px' }}>{s.bookingNumber} · {s.patient.uhid} · {s.procedureName}</div>}
          </div>
          <HmsButton size="sm" variant="ghost" icon={X} onClick={onClose}>Close</HmsButton>
        </div>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        {!s ? (!error && <HmsEmpty>Loading…</HmsEmpty>) : (
          <>
            {steps.length > 0 ? (
              <ol aria-label="Surgery steps" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                {steps.map((x) => (
                  <li key={x.key} aria-current={x.state === 'current' ? 'step' : undefined}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '4px 10px', borderRadius: T['r-pill'], fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap',
                      background: x.state === 'done' ? 'var(--st-done-bg)' : x.state === 'current' ? 'var(--st-new-bg)' : T['surface-subtle'],
                      color: x.state === 'done' ? 'var(--st-done-text)' : x.state === 'current' ? 'var(--st-new-text)' : T['text-muted'],
                      border: `1px solid ${x.state === 'current' ? 'var(--st-new-border)' : 'transparent'}` }}>
                    {x.state === 'done' ? <CheckCircle2 size={13} aria-hidden="true" /> : <Circle size={13} aria-hidden="true" />}
                    {CASE_STEP_LABEL[x.key]}{x.key === 'preop' && s.preop ? ` ${s.preop.done}/${s.preop.required}` : ''}
                    <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{x.state === 'done' ? ' (done)' : x.state === 'current' ? ' (now)' : ''}</span>
                  </li>
                ))}
              </ol>
            ) : <HmsNotice tone="amber">{STATUS_LABEL[s.status]}: this surgery is off the list.</HmsNotice>}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>{actions}</div>
            <div className="ot-case-tabs">
              <style>{'.ot-case-tabs [role="tablist"] { overflow-y: hidden; }'}</style>
              <HmsSubTabs label="Surgery sections" value={current} onChange={(k) => setTab(k as CaseTab)} items={tabs.map((k) => ({ key: k, label: CASE_TAB_LABEL[k] }))} />
            </div>
            <div role="tabpanel" aria-label={CASE_TAB_LABEL[current]} style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>{parts![current]}</div>
          </>
        )}
      </section>
    );
  }

  return (
    <HmsModal title={s ? s.patient.name : 'Loading…'} description={s ? `${s.bookingNumber} · ${s.patient.uhid} · ${STATUS_LABEL[s.status]}` : ''} onClose={onClose} width={720}
      footer={<>
        {actions}
        <HmsButton variant="secondary" onClick={onClose}>Close</HmsButton>
      </>}>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      {s && parts && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {parts.details}
          {parts.theatre}
          {parts.preop}
          {parts.charges}
          {parts.history}
        </div>
      )}
    </HmsModal>
  );
};

// ---------------------------------------------------------------- charges (Phase 7, D2)

const ChargesPanel: React.FC<{ s: SurgeryDetail; manage: boolean; onChanged: () => void }> = ({ s, manage, onChanged }) => {
  const c = s.charges;
  const [code, setCode] = useState(c.package?.code || '');
  const [error, setError] = useState('');
  if (s.status === 'CANCELLED') return null;
  const set = (mode: 'ITEMISED' | 'PACKAGE') => {
    setError('');
    otService.setBilling(s.id, mode === 'PACKAGE' ? { mode, packageCode: code } : { mode }).then(onChanged).catch((e) => setError(otError(e)));
  };
  return (
    <div>
      <div style={{ ...SECTION_LABEL, marginBottom: '8px' }}>Charges</div>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', fontSize: '13px' }}>
        <HmsBadge tone="blue">{c.mode === 'PACKAGE' ? `PACKAGE · ${c.package?.name}` : 'ITEMISED'}</HmsBadge>
        {c.postedAt ? <span>Posted {new Date(c.postedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} · total ₹{c.total}{c.unpriced ? ` · ${c.unpriced} line(s) for Billing to price` : ''}</span>
          : <span style={{ color: HMS.textSecondary }}>Posted to the patient's bill when the case is closed (or abandoned).</span>}
      </div>
      {!c.postedAt && manage && (
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '8px', flexWrap: 'wrap' }}>
          <HmsButton size="sm" variant={c.mode === 'ITEMISED' ? 'primary' : 'secondary'} onClick={() => set('ITEMISED')}>Itemised</HmsButton>
          <input style={{ ...INPUT, width: '180px' }} placeholder="Package code" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Package code" />
          <HmsButton size="sm" variant={c.mode === 'PACKAGE' ? 'primary' : 'secondary'} disabled={!code} onClick={() => set('PACKAGE')}>Use package</HmsButton>
        </div>
      )}
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      {c.lines.length > 0 && (
        <table style={{ width: '100%', fontSize: '13px', marginTop: '8px', borderCollapse: 'collapse' }}>
          <tbody>
            {c.lines.map((l) => (
              <tr key={l.id} style={{ borderTop: `1px solid ${HMS.border}` }}>
                <td style={{ padding: '4px 0' }}>{l.description}{l.inPackage && <> <HmsBadge tone="green">IN PACKAGE</HmsBadge></>}{l.unpriced && <> <HmsBadge tone="amber">PRICE NEEDED</HmsBadge></>}</td>
                <td style={{ textAlign: 'right', color: HMS.textSecondary }}>{l.quantity} × ₹{l.unitPrice}</td>
                <td style={{ textAlign: 'right', fontWeight: 600, width: '90px' }}>₹{l.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- workspace

// ---------------------------------------------------------------- accept an emergency (Phase 6, D3)

const AcceptDialog: React.FC<{ s: Surgery; board: OtBoard; staff: OtStaff | null; onClose: () => void; onDone: (msg: string) => void }> = ({ s, board, staff, onClose, onDone }) => {
  const [theatreId, setTheatreId] = useState((board.theatres.find((t) => t.emergencyReserved) || board.theatres[0])?.id || '');
  const [surgeonId, setSurgeonId] = useState(s.surgeonId || '');
  const [anaesthetistId, setAnaesthetistId] = useState(s.anaesthetistId || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const r = await otService.accept(s.id, { theatreId, surgeonId: surgeonId || undefined, anaesthetistId: anaesthetistId || undefined });
      onDone(`${r.bookingNumber} accepted into ${r.theatreCode} now`);
    } catch (e) { setError(otError(e)); setBusy(false); }
  };
  return (
    <HmsModal title="Accept emergency" description={`${s.patient.name} · ${s.procedureName}${s.edNumber ? ` · from ED ${s.edNumber}` : ''}`} onClose={onClose} busy={busy} width={520}
      footer={<><HmsButton variant="secondary" onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="danger" icon={Scissors} onClick={() => void submit()} disabled={busy || !theatreId || !surgeonId} data-autofocus>Accept — start now</HmsButton></>}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {s.edCategory && <HmsNotice tone={s.overdue ? 'red' : 'amber'}>{s.edCategory.replace('CAT_', 'Category ')}{s.dueAt ? ` — due by ${hm(s.dueAt)}` : ''}{s.overdue ? ' (overdue)' : ''}{s.mlc ? ' · MLC' : ''}{s.temporaryPatient ? ' · identity not yet confirmed' : ''}</HmsNotice>}
        <HmsField label="Theatre" required>
          <select style={INPUT} value={theatreId} onChange={(e) => setTheatreId(e.target.value)}>
            {board.theatres.map((t) => <option key={t.id} value={t.id}>{t.code}{t.emergencyReserved ? ' (emergency)' : ''}</option>)}
          </select>
        </HmsField>
        <HmsField label="Surgeon" required>
          <select style={INPUT} value={surgeonId} onChange={(e) => setSurgeonId(e.target.value)}>
            <option value="">Choose…</option>{(staff?.surgeons || []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </HmsField>
        <HmsField label="Anaesthetist">
          <select style={INPUT} value={anaesthetistId} onChange={(e) => setAnaesthetistId(e.target.value)}>
            <option value="">Not yet</option>{(staff?.anaesthetists || []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </HmsField>
        <div style={{ fontSize: '13px', color: HMS.textSecondary }}>The slot starts now. The patient can then be received in OT; missing pre-op items go by the emergency override (never consent or fitness).</div>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        <button type="submit" hidden />
      </form>
    </HmsModal>
  );
};

// ---------------------------------------------------------------- receive in OT (Phase 3)

const ReceiveDialog: React.FC<{ s: Surgery; board: OtBoard; onClose: () => void; onDone: (msg: string) => void }> = ({ s, board, onClose, onDone }) => {
  const [c, setC] = useState<Checklist | null>(null);
  const [identity, setIdentity] = useState(false);
  const [site, setSite] = useState(false);
  const [theatreId, setTheatreId] = useState(s.theatreId || board.theatres.find((t) => t.emergencyReserved)?.id || board.theatres[0]?.id || '');
  const [override, setOverride] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { otService.preop(s.id).then(setC).catch((e) => setError(otError(e))); }, [s.id]);
  const direct = s.status === 'REQUESTED';
  const label = (i: PreOpItem) => c?.items.find((x) => x.item === i)?.label || i;
  const hard = (c?.missing || []).filter((i) => NEVER_OVERRIDDEN.includes(i));
  const soft = (c?.missing || []).filter((i) => !NEVER_OVERRIDDEN.includes(i));
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const r = await otService.receive(s.id, {
        identityConfirmed: identity, siteConfirmed: site, ...(direct ? { theatreId } : {}),
        ...(override ? { overrideItems: soft, overrideReason: reason } : {}),
      });
      onDone(`${r.patient.name} received in ${r.theatreCode}`);
    } catch (e) { setError(otError(e)); setBusy(false); }
  };
  const blocked = !c || hard.length > 0 || (soft.length > 0 && (s.urgency !== 'EMERGENCY' || !override));
  return (
    <HmsModal title="Receive in OT" description={`${s.patient.name} · ${s.patient.uhid} · ${s.procedureName}`} onClose={onClose} busy={busy} width={560}
      footer={<><HmsButton variant="secondary" onClick={onClose} disabled={busy}>Back</HmsButton>
        <HmsButton variant="primary" icon={DoorOpen} onClick={() => void submit()} disabled={busy || blocked || !identity || !site}>Receive</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {c && c.ready && <HmsNotice tone="green">Pre-op checklist complete.</HmsNotice>}
        {hard.length > 0 && <HmsNotice tone="red">Not recorded or not fit: {hard.map(label).join(', ')}. Consent and fitness are never overridden (D4).</HmsNotice>}
        {soft.length > 0 && s.urgency !== 'EMERGENCY' && <HmsNotice tone="red">Checklist incomplete: {soft.map(label).join(', ')}. Complete it before receiving.</HmsNotice>}
        {soft.length > 0 && s.urgency === 'EMERGENCY' && hard.length === 0 && (
          <>
            <label style={{ display: 'flex', gap: '8px', fontSize: '14px', alignItems: 'flex-start' }}>
              <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />
              <span>Emergency override for: <b>{soft.map(label).join(', ')}</b>. Recorded on the surgery and in the audit.</span>
            </label>
            {override && <HmsField label="Reason" required><input style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. peritonitis with shock, no time" /></HmsField>}
          </>
        )}
        {direct && (
          <HmsField label="Theatre (the slot starts now)">
            <select style={INPUT} value={theatreId} onChange={(e) => setTheatreId(e.target.value)}>
              {board.theatres.map((t) => <option key={t.id} value={t.id}>{t.code}{t.emergencyReserved ? ' · emergency' : ''}</option>)}
            </select>
          </HmsField>
        )}
        <label style={{ display: 'flex', gap: '8px', fontSize: '15px', fontWeight: 600 }}><input type="checkbox" checked={identity} onChange={(e) => setIdentity(e.target.checked)} /> Identity checked against the wristband</label>
        <label style={{ display: 'flex', gap: '8px', fontSize: '15px', fontWeight: 600 }}><input type="checkbox" checked={site} onChange={(e) => setSite(e.target.checked)} /> Operation site checked against the marking</label>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
      </div>
    </HmsModal>
  );
};

const ReviewDialog: React.FC<{ onClose: () => void; onDone: (msg: string) => void; page?: boolean }> = ({ onClose, onDone, page }) => {
  const [rows, setRows] = useState<ConsentReview[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const load = () => otService.consentReviews().then(setRows).catch((e) => setError(otError(e)));
  useEffect(() => { void load(); }, []);
  const review = async (id: string) => {
    setError('');
    try { await otService.reviewConsent(id, notes[id] || ''); onDone('Consent exception reviewed'); void load(); } catch (e) { setError(otError(e)); }
  };
  const description = 'Each one was recorded without patient or representative consent (D4). Review and note the outcome.';
  const list = <>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      {rows && rows.length === 0 && <HmsEmpty>Nothing waiting for review.</HmsEmpty>}
      {(rows || []).map((r) => {
        const v = r.value as Record<string, string>;
        return (
          <div key={r.id} style={{ borderTop: `1px solid ${HMS.border}`, padding: '10px 0', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px' }}>
            <div><b>{r.patient}</b> · {r.bookingNumber} · {r.procedure} · {r.item === 'SURGICAL_CONSENT' ? 'surgical' : 'anaesthesia'} consent</div>
            <div style={{ color: HMS.textSecondary }}>{v.policy} · by {r.by}, confirmed by {v.secondClinician} · {new Date(r.at).toLocaleString()}</div>
            <div>{v.justification}</div>
            {v.representativeAttempt && <div style={{ color: HMS.textSecondary }}>Representative: {v.representativeAttempt}</div>}
            <div style={{ display: 'flex', gap: '8px' }}>
              <input style={{ ...INPUT, flex: 1 }} placeholder="Review note" value={notes[r.id] || ''} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} />
              <HmsButton variant="primary" icon={ShieldCheck} onClick={() => void review(r.id)}>Reviewed</HmsButton>
            </div>
          </div>
        );
      })}
  </>;
  // new look: a rail page (the old look opens it from a banner)
  if (page) return (
    <section aria-label="Emergency consent exceptions" style={{ ...PANEL, padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 }}>
      <div style={{ fontSize: '13px', color: T['text-secondary'] }}>{description}</div>
      {list}
    </section>
  );
  return (
    <HmsModal title="Emergency consent exceptions" description={description} onClose={onClose} width={720}
      footer={<HmsButton variant="secondary" onClick={onClose}>Close</HmsButton>}>
      {list}
    </HmsModal>
  );
};

type CaseAction = 'schedule' | 'move' | 'cancel' | 'receive' | 'abandon' | 'accept';
type Dialog = { kind: CaseAction; s: Surgery; at?: { theatreId: string; start: string } } | { kind: 'release' } | { kind: 'reviews' } | { kind: 'pick'; theatreId: string; start: string } | null;

// new look: a free hour clicked with more than one request waiting — choose which one to book there
const PickRequestDialog: React.FC<{ queue: Surgery[]; where: string; onClose: () => void; onPick: (s: Surgery) => void }> = ({ queue, where, onClose, onPick }) => (
  <HmsModal title="Book a request" description={`Which request goes into ${where}?`} onClose={onClose} width={560}
    footer={<HmsButton variant="secondary" onClick={onClose}>Cancel</HmsButton>}>
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {queue.map((s) => <CaseCard key={s.id} s={s} onOpen={() => onPick(s)} />)}
    </div>
  </HmsModal>
);

export const OtDashboard: React.FC = () => {
  const { user } = useAuth();
  // the role the server says this person acts as in the OT (doctor-access Phase 3: a Doctor posted as Operating surgeon)
  const role = (user?.otRole || user?.role || RoleType.NURSE) as RoleType;
  const manage = canSchedule(role);
  const userId = String(user?.id ?? '');
  const v2 = useUiPrefs().theme === 'v2';
  const { toast, show, clear } = useHmsToast();
  const [day, setDay] = useState(isoDay(new Date()));
  const [board, setBoard] = useState<OtBoard | null>(null);
  const [failed, setFailed] = useState(false);
  const [staff, setStaff] = useState<OtStaff | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [reviewCount, setReviewCount] = useState(0);
  const [view, setView] = useState<OtPage>('list');   // Phase 8: the command view for the in-charge; new look: consent reviews too
  const [chip, setChip] = useState<OtChip>('all');      // new look: one chip group
  const [cmdTick, setCmdTick] = useState(0);            // new look: the page Refresh reloads the command view
  const [jumpTo, setJumpTo] = useState<string | null>(null); // old look: a command-view card scrolls the list to a panel
  const doctor = role === RoleType.SURGEON || role === RoleType.DOCTOR;   // doctor-access Phase 2: My patients

  const refresh = useCallback(
    () => {
      if (manage) otService.consentReviews().then((r) => setReviewCount(r.length)).catch(() => undefined);
      return otService.board(day).then((b) => { setBoard(b); setFailed(false); }).catch(() => setFailed(true));
    },
    [day, manage],
  );
  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => { void refresh(); }, POLL_MS);
    return () => window.clearInterval(t);
  }, [refresh]);
  useEffect(() => { otService.staff().then(setStaff).catch(() => setStaff(null)); }, []);

  const shift = (days: number) => { const d = new Date(`${day}T12:00`); d.setDate(d.getDate() + days); setDay(isoDay(d)); };
  const done = (msg: string) => { setDialog(null); setOpenId(null); show(msg); void refresh(); };
  const act = (kind: CaseAction, s: Surgery) => { setOpenId(null); setDialog({ kind, s }); };
  const c = board?.counts;
  const hasReserved = !!board?.theatres.some((t) => t.emergencyReserved);
  const today = day === isoDay(new Date());
  const freeTheatres = useMemo(() => (board?.theatres || []).filter((t) => t.cases.length === 0).length, [board]);

  const navGroups: HmsNavGroup[] = [{ label: 'Operation Theatre', items: [
    { key: 'list', label: 'Theatre list', icon: CalendarDays, count: c?.requested, alert: !!c?.emergencyWaiting },
    ...(doctor ? [{ key: 'mine', label: 'My patients', icon: Users }] : []),
    ...(manage ? [{ key: 'command', label: 'Command view', icon: BarChart3 }] : []),
  ] }];
  // new look: the same pages plus consent reviews (the old look reaches it from a banner)
  const PAGE_ICON: Record<OtPage, typeof Users> = { list: CalendarDays, mine: Users, command: BarChart3, reviews: ShieldCheck };
  // old look: once the list (and its panels) is drawn, scroll to the panel a command-view card asked for
  useEffect(() => {
    if (!jumpTo || view !== 'list' || !board) return;
    const el = document.getElementById(jumpTo);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
    setJumpTo(null);
  }, [jumpTo, view, board]);
  const v2Nav: HmsNavGroup[] = [{ label: 'Operation Theatre', items: otPages({ manage, doctor }).map((k) => ({
    key: k, label: OT_PAGE_TITLE[k], icon: PAGE_ICON[k],
    ...(k === 'list' ? { count: c?.requested, alert: !!c?.emergencyWaiting } : k === 'reviews' ? { count: reviewCount || undefined, alert: reviewCount > 0 } : {}),
  })) }];

  // "Schedule surgery": the next request (emergency, then urgent, then the oldest) in the booking dialog
  const scheduleNext = () => {
    const n = board ? nextRequest(board.queue) : null;
    if (!n) { show('No surgery requests are waiting.'); return; }
    act('schedule', n);
  };
  // a free hour on the calendar: book a waiting request there, theatre and time filled in
  const bookAt = (theatreId: string, minute: number) => {
    if (!board) return;
    const start = `${board.date}T${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
    if (board.queue.length === 1) setDialog({ kind: 'schedule', s: board.queue[0], at: { theatreId, start } });
    else setDialog({ kind: 'pick', theatreId, start });
  };

  // new look: warnings that are not life-or-death go to the header's attention tray (emergency requests stay a red banner)
  const late = (board?.recovery || []).filter((r) => r.recoveryOverdue);
  const lateReady = late.filter((r) => r.fitForWard);
  const attention: AttentionItem[] = !v2 ? [] : [
    ...(manage && reviewCount > 0 ? [{ key: 'reviews', tone: 'amber' as const, text: `${reviewCount} emergency consent exception${reviewCount > 1 ? 's' : ''} waiting for your review (D4).`,
      action: { label: 'Review', onClick: () => setView('reviews') } }] : []),
    ...(late.length ? [{ key: 'recovery', tone: 'amber' as const,
      text: `${late.length} patient${late.length > 1 ? 's' : ''} in recovery over 2 h without a handover${lateReady.length ? ` · ${lateReady.length} fit for ward` : ''}.`,
      action: { label: `Open ${(lateReady[0] || late[0]).patient.name}`, onClick: () => { setView('list'); setOpenId((lateReady[0] || late[0]).id); } } }] : []),
  ];

  // ------------------------------------------------ new look: the theatre list page
  let v2List: React.ReactNode = null;
  if (v2 && view === 'list') {
    const dayCases = (board?.theatres || []).flatMap((t) => t.cases).filter((s) => otStage(s.status));
    const doneRows: Surgery[] = [...dayCases.filter((s) => otStage(s.status) === 'done')];
    for (const n of board?.notesPending || []) if (!doneRows.some((x) => x.id === n.id)) doneRows.push(n);
    const pending = new Map((board?.notesPending || []).map((n) => [n.id, n]));
    const count: Record<OtChip, number | null> = !board ? { all: null, requests: null, scheduled: null, theatre: null, recovery: null, done: null } : {
      all: dayCases.length, requests: board.queue.length,
      scheduled: dayCases.filter((s) => otStage(s.status) === 'scheduled').length, theatre: dayCases.filter((s) => otStage(s.status) === 'theatre').length,
      recovery: board.recovery.length, done: doneRows.length,
    };
    const stageState: Record<string, HmsState> = Object.fromEntries(OT_STAGES.map((x) => [x.key, x.state]));
    const who = (s: Surgery) => <div style={{ minWidth: 0 }}><div style={{ fontWeight: 700, color: T.text }}>{s.patient.name}</div><div style={{ fontSize: '12px', color: T['text-secondary'] }}>{s.patient.uhid} · {s.bookingNumber}</div></div>;
    const proc = (s: Surgery) => <div style={{ minWidth: 0 }}><div>{s.procedureName}</div><div style={{ fontSize: '12px', color: T['text-secondary'] }}>{s.surgeon || 'No surgeon'}{s.ward ? ` · ${s.ward}${s.bed ? ` ${s.bed}` : ''}` : ''}</div></div>;
    const requestCols: HmsColumn<Surgery>[] = [
      { key: 'u', header: 'Urgency', width: '120px', render: (s) => <HmsBadge tone={URGENCY_TONE[s.urgency]} dot={s.urgency === 'EMERGENCY'}>{s.urgency}</HmsBadge> },
      { key: 'p', header: 'Patient', render: who },
      { key: 'x', header: 'Procedure · surgeon', render: proc },
      { key: 'pre', header: 'Pre-op', width: '110px', render: (s) => (s.preop ? <HmsBadge tone={s.preop.done === s.preop.required ? 'green' : 'amber'}>{s.preop.done}/{s.preop.required}</HmsBadge> : '—') },
      { key: 'w', header: 'Requested', width: '150px', render: (s) => <span style={{ whiteSpace: 'nowrap' }}>{s.dueAt ? <HmsBadge tone={s.overdue ? 'red' : 'amber'}>{s.overdue ? 'OVERDUE' : `BY ${hm(s.dueAt)}`}</HmsBadge> : `${since(s.requestedAt)} ago`}</span> },
    ];
    const recoveryCols: HmsColumn<RecoveryCase>[] = [
      { key: 'p', header: 'Patient', render: who },
      { key: 'x', header: 'Procedure', render: (s) => s.procedureName },
      { key: 't', header: 'From → to', render: (s) => <span style={{ color: T['text-secondary'] }}>{s.theatreCode} → {s.ward || '—'}{s.bed ? ` ${s.bed}` : ''}</span> },
      { key: 's', header: 'In recovery', width: '130px', render: (s) => <span style={{ whiteSpace: 'nowrap', color: s.recoveryOverdue ? 'var(--st-waiting-text)' : undefined }}>{since(s.inRecoverySince)}</span> },
      { key: 'a', header: 'Aldrete', width: '100px', render: (s) => <HmsBadge tone={s.latestAldrete === null ? 'gray' : s.latestAldrete >= 9 ? 'green' : 'amber'}>{s.latestAldrete ?? '—'}</HmsBadge> },
      { key: 'f', header: 'Status', width: '150px', render: (s) => (s.fitForWard ? <HmsBadge tone="green" dot>FIT · HAND OVER</HmsBadge> : s.recoveryOverdue ? <HmsBadge tone="amber">OVER 2 H</HmsBadge> : <HmsBadge tone="gray">RECOVERING</HmsBadge>) },
    ];
    const doneCols: HmsColumn<Surgery>[] = [
      { key: 'p', header: 'Patient', render: who },
      { key: 'x', header: 'Procedure · surgeon', render: proc },
      { key: 'w', header: 'Now', render: (s) => <span style={{ color: T['text-secondary'] }}>{whereNow(s)}</span> },
      { key: 'n', header: 'Notes', width: '200px', render: (s) => {
        const n = pending.get(s.id);
        return s.status === 'CLOSED' ? <HmsBadge tone="green">CLOSED</HmsBadge>
          : n ? <HmsBadge tone={n.overdue ? 'red' : 'amber'}>{n.notesMissing.length ? `NEEDS ${n.notesMissing.join(', ').toUpperCase()}` : 'READY TO CLOSE'}</HmsBadge> : <HmsBadge tone="amber">TO CLOSE</HmsBadge>;
      } },
    ];
    const panel = openId && <CasePanel key={openId} asPanel id={openId} manage={manage} role={role} userId={userId} onClose={() => setOpenId(null)} onAct={act} onMoved={done} />;
    const calendarChip = OT_CALENDAR_CHIPS.includes(chip);
    const main = !board ? <HmsEmpty>{failed ? 'The theatre list could not be loaded. It retries every 20 seconds.' : 'Loading the theatre list…'}</HmsEmpty>
      : chip === 'requests' ? <HmsTable<Surgery> caption="Surgery requests" columns={requestCols} rows={[...board.queue].sort((a, b) => (a === nextRequest([a, b]) ? -1 : 1))} rowKey={(s) => s.id} onRowClick={(s) => setOpenId(s.id)} selectedKey={openId || undefined} empty="No requests waiting." />
        : chip === 'recovery' ? <HmsTable<RecoveryCase> caption="Recovery bay" columns={recoveryCols} rows={board.recovery} rowKey={(s) => s.id} onRowClick={(s) => setOpenId(s.id)} selectedKey={openId || undefined} empty="No one in recovery." />
          : chip === 'done' ? <HmsTable<Surgery> caption="Done" columns={doneCols} rows={doneRows} rowKey={(s) => s.id} onRowClick={(s) => setOpenId(s.id)} selectedKey={openId || undefined} empty="No finished surgeries for this day." />
            : <OtCalendar board={board} chip={chip} selectedId={openId} onOpen={setOpenId} onSlot={manage && board.queue.length ? bookAt : undefined} userId={userId} />;
    const requestsAside = calendarChip && chip === 'all' && !panel && board && (
      <aside aria-label="Requests waiting" style={{ ...PANEL, padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0 }}>
        <h2 style={{ fontSize: '14px', fontWeight: 700, color: T.text, margin: 0 }}>Requests ({board.queue.length})</h2>
        {board.queue.length === 0 ? <div style={{ fontSize: '13px', color: T['text-secondary'] }}>No requests waiting.</div>
          : [...board.queue].sort((a, b) => (a === nextRequest([a, b]) ? -1 : 1)).map((s) => <CaseCard key={s.id} s={s} onOpen={() => setOpenId(s.id)} />)}
      </aside>
    );
    v2List = (
      <>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <HmsCountChips label="Surgery stage" value={chip} onChange={(k) => setChip(k as OtChip)}
              items={OT_CHIPS.map((k) => ({ key: k, label: OT_CHIP_LABEL[k], count: count[k], state: stageState[k] }))} />
          </div>
          {calendarChip && (
            <div role="group" aria-label="List day" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <HmsButton size="sm" variant="secondary" icon={ChevronLeft} onClick={() => shift(-1)} aria-label="Previous day">Previous</HmsButton>
              <input type="date" style={{ ...INPUT, width: '160px', height: '36px' }} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="List date" />
              <HmsButton size="sm" variant="secondary" onClick={() => shift(1)} aria-label="Next day">Next <ChevronRight size={14} style={{ verticalAlign: '-2px' }} /></HmsButton>
              {!today && <HmsButton size="sm" variant="ghost" onClick={() => setDay(isoDay(new Date()))}>Today</HmsButton>}
            </div>
          )}
        </div>
        {board && calendarChip && (board.releases.some((r) => !r.revoked)) && manage && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {board.releases.filter((r) => !r.revoked).map((r) => (
              <HmsNotice key={r.id} tone="amber" action={<HmsButton size="sm" variant="secondary" onClick={() => void otService.revokeRelease(r.id).then(() => done(`${r.theatreCode} release ended`)).catch((e) => show(otError(e), 'error'))}>End</HmsButton>}>
                {r.theatreCode} released {hm(r.startsAt)}–{hm(r.endsAt)} · {r.reason}
              </HmsNotice>
            ))}
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: panel ? 'minmax(0, 1fr) minmax(460px, 1fr)' : requestsAside ? 'minmax(0, 1fr) 280px' : 'minmax(0, 1fr)', gap: '14px', alignItems: 'start' }}>
          {main}
          {requestsAside}
          {panel && <aside style={{ position: 'sticky', top: 0, maxHeight: 'calc(100vh - 120px)', overflowY: 'auto', minWidth: 0 }}>{panel}</aside>}
        </div>
      </>
    );
  }

  return (
    <HmsShell
      navLabel="OT navigation" navGroups={v2 ? v2Nav : navGroups} activeKey={view} onNavigate={(k) => setView(k === 'command' ? 'command' : k === 'mine' ? 'mine' : k === 'reviews' && v2 ? 'reviews' : 'list')}
      department={{ name: 'Operation Theatre', scope: 'Surgery department · theatres & list', roleBadge: 'OT', roleName: ROLE_NAME[role] || 'OT', responsibility: 'Requests · scheduling · theatre list' }}
      roleLabel={ROLE_NAME[role] || 'OT'}
      crumb={`Operation Theatre · ${OT_PAGE_TITLE[view]}`}
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone={failed ? 'red' : board ? 'green' : 'gray'} dot>{failed ? 'Not loaded' : board ? 'Live' : 'Loading'}</HmsBadge></span>}
      statusChips={v2 ? <BillingAttention items={attention} /> : undefined}
      altShortcuts={{ KeyR: () => { void refresh(); if (v2 && view === 'command') setCmdTick((n) => n + 1); }, KeyT: () => setDay(isoDay(new Date())), ...(v2 && manage ? { KeyN: scheduleNext } : {}) }}
      shortcutHelp={[['Alt+R', 'Refresh the list'], ['Alt+T', 'Jump to today'], ...(v2 && manage ? [['Alt+N', 'Schedule the next surgery'] as [string, string]] : [])]}
    >
      <HmsToast toast={toast} onClose={clear} />
      {/* a surgeon asked to take over as primary consultant sees it here too (care team, Phase 1) */}
      {doctor && view !== 'mine' && <MyHandoversNotice />}
      {v2 && (
        <>
          {!!c?.emergencyWaiting && (
            <HmsNotice tone="red" action={manage && board ? <HmsButton size="sm" variant="danger" icon={Scissors} onClick={scheduleNext}>Schedule now</HmsButton> : undefined}>
              {c.emergencyWaiting} emergency surgery request{c.emergencyWaiting > 1 ? 's are' : ' is'} waiting for a theatre.
            </HmsNotice>
          )}
          <HmsPageHeader
            title={OT_PAGE_TITLE[view]}
            description={PAGE_DESCRIPTION[view]}
            actions={[
              ...(manage ? [{ label: 'Schedule surgery', icon: CalendarClock, onClick: scheduleNext, primary: true, shortcutKey: 'N' }] : []),
              ...(manage && hasReserved && view === 'list' ? [{ label: 'Release emergency theatre', icon: ShieldOff, onClick: () => setDialog({ kind: 'release' }) }] : []),
              { label: 'Refresh', icon: RefreshCw, onClick: () => { void refresh(); if (view === 'command') setCmdTick((n) => n + 1); }, shortcutKey: 'R' },
            ]}
          />
          {view === 'mine' ? <MyPatientsView onOpenSurgery={(id) => { setView('list'); setOpenId(id); }} />
            : view === 'command' ? <OtCommand embedded refreshTick={cmdTick} onOpenNotes={() => { setView('list'); setChip('done'); }} />
              : view === 'reviews' ? <ReviewDialog page onClose={() => setView('list')} onDone={(msg) => { show(msg); void refresh(); }} />
                : v2List}
        </>
      )}
      {!v2 && (view === 'mine' ? <MyPatientsView onOpenSurgery={(id) => { setView('list'); setOpenId(id); }} /> : view === 'command' ? <OtCommand onOpenNotes={() => { setView('list'); setJumpTo('ot-to-close'); }} /> : <>
      {!!c?.emergencyWaiting && (
        <HmsNotice tone="red" action={manage && board ? <HmsButton size="sm" variant="danger" icon={Scissors} onClick={() => act('schedule', board.queue[0])}>Schedule now</HmsButton> : undefined}>
          {c.emergencyWaiting} emergency surgery request{c.emergencyWaiting > 1 ? 's are' : ' is'} waiting for a theatre.
        </HmsNotice>
      )}
      {manage && reviewCount > 0 && (
        <HmsNotice tone="amber" action={<HmsButton size="sm" variant="secondary" icon={ShieldCheck} onClick={() => setDialog({ kind: 'reviews' })}>Review</HmsButton>}>
          {reviewCount} emergency consent exception{reviewCount > 1 ? 's' : ''} waiting for your review (D4).
        </HmsNotice>
      )}
      <HmsPageHeader
        title="Theatre list"
        description="Requests from the wards wait on the left; each theatre's cases for the day are in time order. Tap a case to schedule, move or cancel it."
        actions={[
          ...(manage && hasReserved ? [{ label: 'Release emergency theatre', icon: ShieldOff, onClick: () => setDialog({ kind: 'release' }) }] : []),
          { label: 'Refresh', icon: RefreshCw, onClick: () => { void refresh(); }, shortcutKey: 'R' },
        ]}
      />
      {!v2 && <HmsKpiRow items={[
        { key: 'queue', label: 'Waiting to schedule', unit: 'requests', value: c ? c.requested : null, loading: !board && !failed, alert: !!c?.requested,
          badge: c?.requested ? { text: 'QUEUE', tone: 'amber' } : { text: 'CLEAR', tone: 'green' }, caption: 'From the wards', onOpen: () => undefined, title: 'Requests waiting' },
        { key: 'emergency', label: 'Emergency waiting', unit: 'requests', value: c ? c.emergencyWaiting : null, loading: !board && !failed, alert: !!c?.emergencyWaiting,
          badge: c?.emergencyWaiting ? { text: 'NOW', tone: 'red' } : { text: 'NONE', tone: 'green' }, caption: 'Schedule first', onOpen: () => undefined, title: 'Emergency requests' },
        { key: 'cases', label: today ? 'Cases today' : 'Cases this day', unit: 'cases', value: c ? c.casesToday : null, loading: !board && !failed,
          badge: { text: 'LIST', tone: 'blue' }, caption: c ? `${c.scheduledToday} still to start` : 'Loading…', onOpen: () => undefined, title: 'Cases on the list' },
        { key: 'theatres', label: 'Theatres free all day', unit: board ? `of ${board.theatres.length}` : '', value: board ? freeTheatres : null, loading: !board && !failed,
          badge: { text: 'THEATRES', tone: 'gray' }, caption: 'No case booked', onOpen: () => undefined, title: 'Theatres' },
      ]} />}

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <HmsButton size="sm" icon={ChevronLeft} onClick={() => shift(-1)} aria-label="Previous day">Previous</HmsButton>
        <input type="date" style={{ ...INPUT, width: '170px' }} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="List date" />
        <HmsButton size="sm" onClick={() => shift(1)} aria-label="Next day">Next <ChevronRight size={14} style={{ verticalAlign: '-2px' }} /></HmsButton>
        {!today && <HmsButton size="sm" variant="ghost" onClick={() => setDay(isoDay(new Date()))}>Today</HmsButton>}
      </div>

      {failed && !board && <HmsNotice tone="red">The theatre list could not be loaded. It retries every 20 seconds.</HmsNotice>}

      {(() => {
        // one bar for the whole bay; the rows below carry each patient's detail (OVER 2 H, FIT · HAND OVER)
        const late = (board?.recovery || []).filter((r) => r.recoveryOverdue);
        if (!late.length) return null;
        const ready = late.filter((r) => r.fitForWard);
        const first = ready[0] || late[0];
        return (
          <HmsNotice tone="amber" action={<HmsButton size="sm" variant="secondary" onClick={() => setOpenId(first.id)}>{ready.length && role === RoleType.NURSE ? `Hand over ${first.patient.name}` : `Open ${first.patient.name}`}</HmsButton>}>
            {late.length} patient{late.length > 1 ? 's' : ''} in recovery over 2 h without a handover
            {ready.length ? ` · ${ready.length} fit for ward, ready to hand over` : ''}
            {late.length > ready.length ? ` · ${late.length - ready.length} waiting for fit for ward` : ''}.
            {role !== RoleType.NURSE && ' The OT recovery nurse does the handover.'}
          </HmsNotice>
        );
      })()}
      {/* Phase 5: the recovery bay and the cases back on the ward still waiting for their notes, above the theatres:
          a patient out of theatre is followed here until the surgeon closes the case */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px', alignItems: 'start' }}>
        <section style={{ ...PANEL, padding: '16px' }}>
          <div style={{ ...SECTION_LABEL, marginBottom: '12px' }}>Recovery bay ({board?.recovery.length ?? '—'})</div>
          {board && board.recovery.length === 0 ? <HmsEmpty>No one in recovery.</HmsEmpty> : (board?.recovery || []).map((s) => (
            <button key={s.id} type="button" onClick={() => setOpenId(s.id)}
              style={{ display: 'flex', width: '100%', justifyContent: 'space-between', gap: '8px', padding: '8px 0', background: 'none', border: 'none', borderTop: `1px solid ${HMS.border}`, cursor: 'pointer', textAlign: 'left', color: HMS.text }}>
              <span><b>{s.patient.name}</b> · {s.procedureName}<br /><span style={{ fontSize: '12px', color: s.recoveryOverdue ? '#b45309' : HMS.textSecondary }}>{s.theatreCode} · to {s.ward || '—'}{s.bed ? ` ${s.bed}` : ''} · {since(s.inRecoverySince)} in recovery</span></span>
              <span style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-end' }}>
                <HmsBadge tone={s.latestAldrete === null ? 'gray' : s.latestAldrete >= 9 ? 'green' : 'amber'}>ALDRETE {s.latestAldrete ?? '—'}</HmsBadge>
                {s.fitForWard ? <HmsBadge tone="green" dot>FIT · HAND OVER</HmsBadge> : s.recoveryOverdue && <HmsBadge tone="amber">OVER 2 H</HmsBadge>}
              </span>
            </button>
          ))}
        </section>
        <section id="ot-to-close" tabIndex={-1} aria-label="To close · back on the ward" style={{ ...PANEL, padding: '16px', scrollMarginTop: '16px' }}>
          <div style={{ ...SECTION_LABEL, marginBottom: '12px' }}>To close · back on the ward ({board?.notesPending.length ?? '—'})</div>
          {board && board.notesPending.length === 0 ? <HmsEmpty>Every case on the ward is closed.</HmsEmpty> : (board?.notesPending || []).map((s) => (
            <button key={s.id} type="button" onClick={() => setOpenId(s.id)}
              style={{ display: 'flex', width: '100%', justifyContent: 'space-between', gap: '8px', padding: '8px 0', background: 'none', border: 'none', borderTop: `1px solid ${HMS.border}`, cursor: 'pointer', textAlign: 'left', color: HMS.text }}>
              <span><b>{s.patient.name}</b> · {s.procedureName}<br /><span style={{ fontSize: '12px', color: HMS.textSecondary }}>{s.surgeon || '—'} · {s.notesMissing.length ? `needs ${s.notesMissing.join(', ')}` : 'notes signed — ready to close'}</span></span>
              <HmsBadge tone={s.overdue ? 'red' : 'amber'}>{s.overdue ? 'OVERDUE' : 'DUE 24 H'}</HmsBadge>
            </button>
          ))}
        </section>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 300px) 1fr', gap: '16px', alignItems: 'start' }}>
        <section style={{ ...PANEL, padding: '16px' }}>
          <div style={{ ...SECTION_LABEL, marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}><ListOrdered size={14} />Requests ({board?.queue.length ?? '—'})</div>
          {board && board.queue.length === 0 ? <HmsEmpty>No requests waiting.</HmsEmpty> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {(board?.queue || []).map((s) => <CaseCard key={s.id} s={s} onOpen={() => setOpenId(s.id)} />)}
            </div>
          )}
        </section>

        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(board?.theatres.length || 1, 1)}, minmax(220px, 1fr))`, gap: '16px', overflowX: 'auto' }}>
          {(board?.theatres || []).map((t) => {
            const rel = (board?.releases || []).filter((r) => r.theatreId === t.id);
            return (
              <section key={t.id} style={{ ...PANEL, padding: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <div>
                    <div style={{ fontSize: '15px', fontWeight: 700, color: HMS.text }}>{t.code}</div>
                    <div style={{ fontSize: '12px', color: HMS.textSecondary }}>{t.name}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    {t.emergencyReserved && <HmsBadge tone="red">EMERGENCY</HmsBadge>}
                    <div style={{ fontSize: '12px', color: HMS.textSecondary, marginTop: '4px' }}><Clock size={11} style={{ verticalAlign: '-1px' }} /> {Math.round(t.bookedMinutes / 6) / 10} h booked</div>
                  </div>
                </div>
                {rel.map((r) => (
                  <HmsNotice key={r.id} tone="amber" action={manage ? <HmsButton size="sm" variant="secondary" onClick={() => void otService.revokeRelease(r.id).then(() => done(`${t.code} release ended`)).catch((e) => show(otError(e), 'error'))}>End</HmsButton> : undefined}>
                    Released {hm(r.startsAt)}–{hm(r.endsAt)} · {r.reason}
                  </HmsNotice>
                ))}
                {t.cases.length === 0 ? <HmsEmpty>Nothing booked.</HmsEmpty> : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: rel.length ? '10px' : 0 }}>
                    {t.cases.filter((s) => IN_THEATRE.has(s.status)).map((s) => <CaseCard key={s.id} s={s} showTime onOpen={() => setOpenId(s.id)} />)}
                    {!t.cases.some((s) => IN_THEATRE.has(s.status)) && <HmsEmpty>Theatre free now.</HmsEmpty>}
                    {t.cases.some((s) => !IN_THEATRE.has(s.status)) && (
                      <div>
                        <div style={{ ...SECTION_LABEL, margin: '4px 0 4px' }}>Done in this theatre</div>
                        {t.cases.filter((s) => !IN_THEATRE.has(s.status)).map((s) => (
                          <button key={s.id} type="button" onClick={() => setOpenId(s.id)}
                            style={{ display: 'block', width: '100%', padding: '6px 0', background: 'none', border: 'none', borderTop: `1px solid ${HMS.border}`, cursor: 'pointer', textAlign: 'left', color: HMS.textSecondary, fontSize: '12px' }}>
                            <span style={{ color: HMS.text, fontWeight: 600 }}>{hm(s.scheduledStart)} {s.patient.name}</span> · {s.procedureName}
                            <br />Now: {whereNow(s)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>

      {openId &&<CasePanel id={openId} manage={manage} role={role} userId={userId} onClose={() => setOpenId(null)} onAct={act} onMoved={done} />}
      </>)}

      {/* the pop-ups both looks use */}
      {board && dialog && (dialog.kind === 'schedule' || dialog.kind === 'move') && (
        <SlotDialog s={dialog.s} board={board} staff={staff} move={dialog.kind === 'move'} onClose={() => setDialog(null)} onDone={done}
          initialTheatreId={dialog.at?.theatreId} initialStart={dialog.at?.start} />
      )}
      {board && dialog?.kind === 'pick' && (
        <PickRequestDialog queue={[...board.queue].sort((x, y) => (x === nextRequest([x, y]) ? -1 : 1))}
          where={`${board.theatres.find((t) => t.id === dialog.theatreId)?.code || 'the theatre'} at ${dialog.start.slice(11)}`}
          onClose={() => setDialog(null)} onPick={(s) => setDialog({ kind: 'schedule', s, at: { theatreId: dialog.theatreId, start: dialog.start } })} />
      )}
      {dialog?.kind === 'cancel' && (
        <ReasonDialog title="Cancel surgery" description={`${dialog.s.patient.name} · ${dialog.s.procedureName}. Nothing is charged.`} action="Cancel surgery"
          onClose={() => setDialog(null)} run={async (reason) => { const r = await otService.cancel(dialog.s.id, reason); done(`${r.bookingNumber} cancelled`); }} />
      )}
      {board && dialog?.kind === 'accept' && <AcceptDialog s={dialog.s} board={board} staff={staff} onClose={() => setDialog(null)} onDone={done} />}
      {board && dialog?.kind === 'receive' && <ReceiveDialog s={dialog.s} board={board} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'abandon' && (
        <ReasonDialog title="Return un-operated" description={`${dialog.s.patient.name} goes back to the ward without surgery.`} action="Return to ward"
          onClose={() => setDialog(null)} run={async (reason) => { const r = await otService.abandon(dialog.s.id, reason); done(`${r.bookingNumber} returned to the ward`); }} />
      )}
      {dialog?.kind === 'reviews' && <ReviewDialog onClose={() => setDialog(null)} onDone={(msg) => { show(msg); void refresh(); }} />}
      {board && dialog?.kind === 'release' && <ReleaseDialog board={board} onClose={() => setDialog(null)} onDone={done} />}
    </HmsShell>
  );
};

export default OtDashboard;
