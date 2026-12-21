// Emergency Department workspace (emergency plan phases 2–3; HMS design bible Section 19 with the ED rules E3–E6).
// One screen for every ED role: the live bed board IS the workflow. Reception registers arrivals, nurses triage (one tap
// on a triage colour records it and takes the best free bay), doctors take patients, anyone at the bedside can call a
// Code Blue. Phase 4 sends lab / drug orders STAT to the Lab and Pharmacy and shows their results. Phase 3 adds orders, order sets, verbal orders + co-sign, nurse tasks and notes (EdClinical.tsx).
// The board polls every 10 seconds; the server decides who may do what.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertOctagon, Ambulance, Gauge, LogOut, Siren, BedDouble, ClipboardList, Clock, Gavel, HeartPulse, IndianRupee, ListChecks, PenLine, Plus, Printer, RefreshCw, Search, Shield, Stethoscope, UserCheck, Users, X } from 'lucide-react';
import {
  HMS, INPUT, PANEL, SECTION_LABEL, HmsBadge, HmsButton, HmsEmpty, HmsField, HmsKpiRow, HmsModal, HmsNotice, HmsPageHeader,
  HmsShell, HmsToast, useHmsToast, HmsCountChips, HmsSubTabs,
} from '../../components/hms';
import type { HmsNavGroup, HmsState } from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { T } from '../../styles/tokens';
import { BillingAttention } from '../billing/BillingAttention';
import type { AttentionItem } from '../billing/BillingAttention';
import { useAuth } from '../../context/AuthContext';
import { RoleType } from '../../types';
import { edError, emergencyService } from '../../services/emergencyService';
import type { ArrivalInput, ArrivalMode, BayType, EdBoard, EdBoardBed, EdOrderSet, EdVisit, EdVisitDetail, PatientMatch, TriageCategory, TriageInput } from '../../services/emergencyService';
import { CosignDialog, NotesSection, OrderSetEditor, OrdersSection } from './EdClinical';
import { DispositionSection } from './EdDisposition';
import { BillSection, BillsDialog, LegalSection, MlcRegisterDialog } from './EdBilling';
import { CommandDialog } from './EdCommand';
import { MciDialog } from './EdMci';
import { TRIAGE, TRIAGE_ORDER } from './edTriage';
import { EdBoardV2 } from './EdBoardV2';
import { ED_CHIPS, ED_CHIP_LABEL, ED_PAGE_TITLE, ED_STAGES, RECORD_TAB_LABEL, defaultTab, edChipMatch, edPages, edWait, recordTabs } from './edRules';
import type { EdChip, EdPage, RecordTab } from './edRules';
import { brandName } from '../../components/onboarding/useHospitalBrand';

const POLL_MS = 10_000;

// The clinical triage colours are a hospital-wide standard, not theme colours (the only exception to 19.1's palette).
const BAYS: { type: BayType; label: string }[] = [
  { type: 'RESUS', label: 'Resuscitation' }, { type: 'MAJORS', label: 'Majors' }, { type: 'MINORS', label: 'Minors' },
  { type: 'OBSERVATION', label: 'Observation' }, { type: 'ISOLATION', label: 'Isolation' },
];

const MODES: { mode: ArrivalMode; label: string; icon: typeof Activity }[] = [
  { mode: 'WALK_IN', label: 'Walk-in', icon: Users },
  { mode: 'AMBULANCE', label: 'Ambulance', icon: Ambulance },
  { mode: 'POLICE', label: 'Police case', icon: Shield },
  { mode: 'REFERRED', label: 'Referred in', icon: Activity },
  { mode: 'BROUGHT_DEAD', label: 'Brought dead', icon: AlertOctagon },
];

const STATE_LABEL: Record<string, string> = {
  ARRIVED: 'Awaiting triage', TRIAGED: 'Awaiting doctor', UNDER_TREATMENT: 'Under treatment', OBSERVATION: 'Observation',
  DISPOSITION_DECIDED: 'Decision made', BROUGHT_DEAD: 'Brought dead', CLOSED: 'Closed',
};

type Filter = 'all' | 'triage' | 'doctor' | 'unknown' | 'mlc';

// role groups — the same sets as apps/emergency/permissions.py
const ADMINS = [RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN];
const canRegister = (r: RoleType) => [RoleType.RECEPTIONIST, RoleType.NURSE, RoleType.DOCTOR, RoleType.DEPARTMENT_ADMIN, ...ADMINS].includes(r);
const canTriage = (r: RoleType) => [RoleType.NURSE, RoleType.DOCTOR, RoleType.DEPARTMENT_ADMIN, ...ADMINS].includes(r);
const canIdentify = (r: RoleType) => [RoleType.RECEPTIONIST, RoleType.DEPARTMENT_ADMIN, ...ADMINS].includes(r);
const isDoctor = (r: RoleType) => r === RoleType.DOCTOR;
const isInCharge = (r: RoleType) => [RoleType.DEPARTMENT_ADMIN, ...ADMINS].includes(r);
const canCosign = (r: RoleType) => isDoctor(r) || isInCharge(r);

const ROLE_NAME: Partial<Record<RoleType, string>> = {
  [RoleType.RECEPTIONIST]: 'ED registration', [RoleType.NURSE]: 'ED nurse', [RoleType.DOCTOR]: 'ED doctor',
  [RoleType.CASHIER]: 'ED billing', [RoleType.DEPARTMENT_ADMIN]: 'ED in-charge',
};

const minutes = (m: number | null) => (m === null ? '—' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`);
const flagTone = (f: string) => (f === 'red' ? 'red' : f === 'amber' ? 'amber' : 'gray') as 'red' | 'amber' | 'gray';

const matches = (v: EdVisit, f: Filter) =>
  f === 'all' || (f === 'triage' && v.state === 'ARRIVED') || (f === 'doctor' && v.timers.waitingFor === 'doctor')
  || (f === 'unknown' && v.patient.isTemporary) || (f === 'mlc' && v.isMlc);

const printWristband = (v: EdVisit) => {
  const w = window.open('', '_blank', 'width=640,height=240');
  if (!w) return;
  const t = v.triageCategory ? TRIAGE[v.triageCategory] : null;
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  w.document.write(`<!doctype html><title>${esc(v.edNumber)}</title><body style="font-family:Inter,Arial,sans-serif;margin:16px">
    <div style="border:2px solid ${t ? t.color : '#111'};border-radius:10px;padding:12px 16px;width:560px">
      <div style="font-size:18px;font-weight:700">${esc(v.patient.name)}</div>
      <div style="font-size:14px;margin-top:4px">${esc(v.patient.uhid)} · ${esc(v.edNumber)} · ${esc(v.patient.gender)}</div>
      <div style="font-size:14px;margin-top:4px">Triage: <b>${t ? t.short : 'pending'}</b>${v.isMlc ? ' · <b>MLC</b>' : ''}
        ${v.patient.allergies?.length ? ` · Allergies: <b>${esc(v.patient.allergies.join(', '))}</b>` : ''}</div>
      <div style="font-size:12px;margin-top:4px;color:#555">Arrived ${new Date(v.arrivedAt).toLocaleString()} · ${brandName('North Hospital')} Emergency</div>
    </div><script>window.print()</script></body>`);
  w.document.close();
};

// ---------------------------------------------------------------- small pieces

const TriageChip: React.FC<{ c: TriageCategory | null }> = ({ c }) =>
  c ? (
    <span style={{ fontSize: '12px', fontWeight: 700, color: TRIAGE[c].color, background: TRIAGE[c].bg, border: `1px solid ${TRIAGE[c].color}33`, borderRadius: '6px', padding: '2px 8px' }}>
      {TRIAGE[c].short}
    </span>
  ) : <HmsBadge tone="gray">NOT TRIAGED</HmsBadge>;

const VisitCard: React.FC<{ v: EdVisit; dim: boolean; onOpen: () => void; bedLabel?: string }> = ({ v, dim, onOpen, bedLabel }) => {
  const accent = v.triageCategory ? TRIAGE[v.triageCategory].color : '#94a3b8';
  return (
    <button
      type="button" onClick={onOpen} title={`Open ${v.patient.name}`}
      style={{
        textAlign: 'left', width: '100%', background: '#fff', border: `1px solid ${v.timers.flag === 'red' ? '#fecaca' : HMS.border}`,
        borderLeft: `5px solid ${accent}`, borderRadius: '10px', padding: '10px 12px', cursor: 'pointer', opacity: dim ? 0.35 : 1,
        display: 'flex', flexDirection: 'column', gap: '6px', minHeight: '108px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
        <span style={{ fontSize: '13px', fontWeight: 700, color: HMS.label }}>{bedLabel || v.edNumber}</span>
        <TriageChip c={v.triageCategory} />
      </div>
      <div style={{ fontSize: '14px', fontWeight: 600, color: HMS.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={v.patient.name}>
        {v.patient.name}
      </div>
      <div style={{ fontSize: '12px', color: HMS.textSecondary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {v.chiefComplaint || STATE_LABEL[v.state]}{v.doctor ? ` · ${v.doctor}` : ''}
      </div>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
        <HmsBadge tone={flagTone(v.timers.flag)} dot={v.timers.flag !== 'ok'}>
          <Clock size={12} style={{ marginRight: 4, verticalAlign: '-2px' }} />{minutes(v.timers.sinceArrival)}
          {v.timers.waitingFor ? ` · needs ${v.timers.waitingFor}` : ''}
        </HmsBadge>
        {v.isMlc && <HmsBadge tone="red">MLC</HmsBadge>}
        {v.patient.isTemporary && <HmsBadge tone="amber">UNIDENTIFIED</HmsBadge>}
        {v.tasks > 0 && <HmsBadge tone="blue">{v.tasks} TASK{v.tasks > 1 ? 'S' : ''}</HmsBadge>}
        {v.cosignPending > 0 && <HmsBadge tone="amber">CO-SIGN</HmsBadge>}
        {v.critical > 0 && <HmsBadge tone="red" dot>CRITICAL RESULT</HmsBadge>}
        {v.mciTag && <HmsBadge tone="red">{v.mciTag.split('-').slice(-1)[0]} · MCI</HmsBadge>}
        {v.mlc && !v.mlc.intimated && <HmsBadge tone="red">POLICE NOT INFORMED</HmsBadge>}
        {v.disposition && <HmsBadge tone={v.disposition.kind === 'ADMITTED' ? 'amber' : 'green'}>
          {v.disposition.kind === 'ADMITTED' ? 'AWAITING IPD BED' : v.disposition.label.toUpperCase()}</HmsBadge>}
      </div>
    </button>
  );
};

const EmptyBed: React.FC<{ b: EdBoardBed }> = ({ b }) => (
  <div style={{ border: `1px dashed ${HMS.border}`, borderRadius: '10px', padding: '10px 12px', minHeight: '108px', background: HMS.subtle, display: 'flex', flexDirection: 'column', gap: '6px' }}>
    <span style={{ fontSize: '13px', fontWeight: 700, color: HMS.label }}>{b.code}</span>
    <HmsBadge tone={b.status === 'AVAILABLE' ? 'green' : b.status === 'CLEANING' ? 'amber' : 'gray'}>
      {b.status === 'AVAILABLE' ? 'FREE' : b.status.replace(/_/g, ' ')}
    </HmsBadge>
  </div>
);

// ---------------------------------------------------------------- arrival dialog

const ArrivalDialog: React.FC<{ onClose: () => void; onDone: (v: EdVisit) => void }> = ({ onClose, onDone }) => {
  const [form, setForm] = useState<ArrivalInput>({ arrivalMode: 'WALK_IN', gender: 'OTHER', approxAge: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof ArrivalInput, v: string | boolean | number) => setForm((f) => ({ ...f, [k]: v }));
  const submit = async () => {
    setBusy(true); setError('');
    try { onDone(await emergencyService.arrive(form)); } catch (e) { setError(edError(e)); setBusy(false); }
  };
  return (
    <HmsModal
      title="New arrival" description="Nothing is required. Register now, identify later." onClose={onClose} busy={busy} width={620}
      footer={<><HmsButton variant="secondary" onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton icon={Plus} onClick={() => void submit()} disabled={busy} data-autofocus>Register</HmsButton></>}
    >
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div role="group" aria-label="Arrival mode" style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0,1fr))', gap: '8px' }}>
          {MODES.map(({ mode, label, icon: Icon }) => {
            const on = form.arrivalMode === mode;
            return (
              <button key={mode} type="button" aria-pressed={on} onClick={() => set('arrivalMode', mode)}
                style={{ height: '64px', borderRadius: '10px', border: `1px solid ${on ? HMS.primaryBorder : HMS.border}`, background: on ? HMS.primaryTint : '#fff', color: on ? HMS.primaryStrong : HMS.text, fontSize: '13px', fontWeight: 600, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                <Icon size={18} />{label}
              </button>
            );
          })}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
          <HmsField label="Gender">
            <select style={INPUT} value={form.gender} onChange={(e) => set('gender', e.target.value)}>
              <option value="OTHER">Unknown</option><option value="MALE">Male</option><option value="FEMALE">Female</option>
            </select>
          </HmsField>
          <HmsField label="Approx. age"><input style={INPUT} inputMode="numeric" value={form.approxAge} onChange={(e) => set('approxAge', e.target.value)} /></HmsField>
          <HmsField label="Known UHID" hint="Leave empty if unknown"><input style={INPUT} value={form.uhid || ''} onChange={(e) => set('uhid', e.target.value)} /></HmsField>
        </div>
        <HmsField label="Chief complaint"><input style={INPUT} value={form.chiefComplaint || ''} onChange={(e) => set('chiefComplaint', e.target.value)} placeholder="e.g. chest pain, RTA" /></HmsField>
        {form.arrivalMode === 'AMBULANCE' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <HmsField label="Ambulance provider"><input style={INPUT} value={form.ambulanceProvider || ''} onChange={(e) => set('ambulanceProvider', e.target.value)} /></HmsField>
            <HmsField label="Vehicle number"><input style={INPUT} value={form.ambulanceVehicle || ''} onChange={(e) => set('ambulanceVehicle', e.target.value)} /></HmsField>
            <div style={{ gridColumn: '1 / -1' }}><HmsField label="Handover note"><input style={INPUT} value={form.handoverNote || ''} onChange={(e) => set('handoverNote', e.target.value)} /></HmsField></div>
          </div>
        )}
        {form.arrivalMode === 'REFERRED' && (
          <HmsField label="Referred from"><input style={INPUT} value={form.referredFrom || ''} onChange={(e) => set('referredFrom', e.target.value)} /></HmsField>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <HmsField label="Attendant name"><input style={INPUT} value={form.attendantName || ''} onChange={(e) => set('attendantName', e.target.value)} /></HmsField>
          <HmsField label="Attendant phone"><input style={INPUT} inputMode="tel" value={form.attendantPhone || ''} onChange={(e) => set('attendantPhone', e.target.value)} /></HmsField>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px' }}>
          <input type="checkbox" checked={!!form.isMlc || form.arrivalMode === 'POLICE' || form.arrivalMode === 'BROUGHT_DEAD'}
            disabled={form.arrivalMode === 'POLICE' || form.arrivalMode === 'BROUGHT_DEAD'} onChange={(e) => set('isMlc', e.target.checked)} />
          Medico-legal case (MLC)
        </label>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        <button type="submit" hidden />
      </form>
    </HmsModal>
  );
};

// ---------------------------------------------------------------- the visit panel (triage, take, bed, Code Blue, identify)

const VITALS: [keyof TriageInput, string][] = [
  ['pulse', 'Pulse'], ['bpSystolic', 'BP sys'], ['bpDiastolic', 'BP dia'], ['respRate', 'Resp.'], ['spo2', 'SpO₂ %'],
  ['temperature', 'Temp °C'], ['gcs', 'GCS'], ['painScore', 'Pain 0–10'], ['bloodSugar', 'RBS'],
];

type Readings = { pulse: number | null; bpSystolic: number | null; bpDiastolic: number | null; respRate: number | null; spo2: number | null; temperature: number | null; gcs: number | null; painScore: number | null };
const vitalsLine = (r: Readings) =>
  [r.pulse && `P ${r.pulse}`, r.bpSystolic && `BP ${r.bpSystolic}/${r.bpDiastolic ?? '–'}`, r.respRate && `RR ${r.respRate}`,
    r.spo2 && `SpO₂ ${r.spo2}%`, r.temperature && `T ${r.temperature}`, r.gcs && `GCS ${r.gcs}`, r.painScore !== null && `Pain ${r.painScore}`]
    .filter(Boolean).join(' · ') || 'no vitals';

const VisitPanel: React.FC<{
  visitId: string; role: RoleType; userId: string; freeBeds: EdBoardBed[]; onClose: () => void; onChanged: (msg: string) => void;
  sets: EdOrderSet[]; doctors: { id: string; name: string }[];
  /** new look: draw as the side panel beside the board, the sections split into tabs */
  asPanel?: boolean;
}> = ({ visitId, role, userId, freeBeds, onClose, onChanged, sets, doctors, asPanel }) => {
  const [v, setV] = useState<EdVisitDetail | null>(null);
  const [vitals, setVitals] = useState<Partial<TriageInput>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<PatientMatch[]>([]);
  const [newDetails, setNewDetails] = useState({ firstName: '', lastName: '', dateOfBirth: '', phone: '' });
  const [tab, setTab] = useState<RecordTab | null>(null);

  const load = useCallback(
    () => emergencyService.visit(visitId).then(setV).catch((e) => setError(edError(e, 'Could not load this visit.'))),
    [visitId],
  );
  useEffect(() => { void load(); }, [load]);

  const searching = query.trim().length >= 3;
  useEffect(() => {
    if (!searching) return undefined;
    const t = window.setTimeout(() => { emergencyService.searchPatients(query.trim()).then(setFound).catch(() => setFound([])); }, 250);
    return () => window.clearTimeout(t);
  }, [query, searching]);
  const matchesShown = searching ? found : [];

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true); setError('');
    try { await fn(); onChanged(msg); await load(); setVitals({}); } catch (e) { setError(edError(e)); } finally { setBusy(false); }
  };

  const active = v && v.state !== 'BROUGHT_DEAD' && v.state !== 'CLOSED';
  const last = v?.triages[0];

  // the visit's sections; the old look stacks them in one pop-up, the new look puts them under tabs
  const parts = v ? {
    facts: (
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <TriageChip c={v.triageCategory} />
        <HmsBadge tone={flagTone(v.timers.flag)}>In ED {(asPanel ? edWait : minutes)(v.timers.sinceArrival)}</HmsBadge>
        {v.bed && <HmsBadge tone="blue">Bed {v.bed.code}</HmsBadge>}
        {v.doctor && <HmsBadge tone="gray">Dr: {v.doctor}</HmsBadge>}
        {v.isMlc && <HmsBadge tone="red">MLC</HmsBadge>}
        {v.patient.isTemporary && <HmsBadge tone="amber">UNIDENTIFIED</HmsBadge>}
      </div>
    ),
    ambulance: v.ambulance && <div style={{ fontSize: '13px', color: HMS.textSecondary }}>Ambulance {v.ambulance.provider} {v.ambulance.vehicle}{v.ambulance.handover ? ` — ${v.ambulance.handover}` : ''}</div>,
    error: error && <HmsNotice tone="red">{error}</HmsNotice>,
    actions: active && (
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {isDoctor(role) && v.doctorId !== userId && (
          <HmsButton icon={Stethoscope} disabled={busy} onClick={() => void run(() => emergencyService.take(v.id), `${v.edNumber}: you are the treating doctor`)}>
            {v.doctorId ? 'Take over patient' : 'Take patient'}
          </HmsButton>
        )}
        {canRegister(role) && (
          <HmsButton variant="danger" icon={AlertOctagon} disabled={busy} onClick={() => void run(() => emergencyService.codeBlue(v.id, ''), 'Code Blue raised')}>Code Blue</HmsButton>
        )}
        {canTriage(role) && freeBeds.length > 0 && (
          <select aria-label="Move to bed" style={{ ...INPUT, width: 'auto', minWidth: '170px' }} value="" disabled={busy}
            onChange={(e) => { const id = e.target.value; if (id) void run(() => emergencyService.moveBed(v.id, id), 'Bed changed'); }}>
            <option value="">{v.bed ? 'Move to bed…' : 'Put on bed…'}</option>
            {freeBeds.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
          </select>
        )}
      </div>
    ),
    triage: active && canTriage(role) && (
      <section style={{ border: `1px solid ${HMS.border}`, borderRadius: '10px', padding: '14px' }}>
        <div style={{ ...SECTION_LABEL, marginBottom: '10px' }}>{v.triageCategory ? 'Re-triage' : 'Triage'} — vitals optional, tap a colour to save</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0,1fr))', gap: '8px', marginBottom: '12px' }}>
          {VITALS.map(([k, label]) => (
            <input key={k} aria-label={label} placeholder={label} inputMode="decimal" style={{ ...INPUT, height: '36px', fontSize: '13px' }}
              value={(vitals[k] as string) || ''} onChange={(e) => setVitals((s) => ({ ...s, [k]: e.target.value }))} />
          ))}
          <input aria-label="Complaint" placeholder="Complaint" style={{ ...INPUT, height: '36px', fontSize: '13px' }}
            value={vitals.chiefComplaint || ''} onChange={(e) => setVitals((s) => ({ ...s, chiefComplaint: e.target.value }))} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0,1fr))', gap: '8px' }}>
          {TRIAGE_ORDER.map((c) => (
            <button key={c} type="button" disabled={busy}
              onClick={() => void run(() => emergencyService.triage(v.id, { ...vitals, category: c }), `Triaged ${TRIAGE[c].short}`)}
              style={{ height: '52px', borderRadius: '10px', border: `2px solid ${TRIAGE[c].color}`, background: v.triageCategory === c ? TRIAGE[c].color : TRIAGE[c].bg, color: v.triageCategory === c ? '#fff' : TRIAGE[c].color, fontWeight: 700, fontSize: '13px', cursor: 'pointer' }}>
              {TRIAGE[c].short}<div style={{ fontSize: '12px', fontWeight: 500 }}>{TRIAGE[c].label}</div>
            </button>
          ))}
        </div>
        {v.triageCategory && (
          <div style={{ marginTop: '10px' }}>
            <HmsButton size="sm" variant="secondary" icon={HeartPulse} disabled={busy || !VITALS.some(([k]) => vitals[k])}
              onClick={() => void run(() => emergencyService.vitals(v.id, vitals), 'Vitals recorded')}>Save vitals only</HmsButton>
          </div>
        )}
      </section>
    ),
    latest: v.vitals[0] && (
      <div style={{ fontSize: '13px', color: HMS.textSecondary }}>
        Latest vitals {new Date(v.vitals[0].at).toLocaleTimeString()} by {v.vitals[0].by}: {vitalsLine(v.vitals[0])}
      </div>
    ),
    lastTriage: last && (
      <div style={{ fontSize: '13px', color: HMS.textSecondary }}>
        Last triage {new Date(last.at).toLocaleTimeString()} by {last.by}:{' '}
        {vitalsLine(last)}
      </div>
    ),
    orders: active && canTriage(role) && <OrdersSection v={v} role={role} userId={userId} busy={busy} run={run} sets={sets} doctors={doctors} />,
    notes: canTriage(role) && (active || v.notes.length > 0) && <NotesSection v={v} role={role} busy={busy} run={run} />,
    decision: canTriage(role) && <DispositionSection key={`${v.state}-${v.disposition?.decidedAt || ''}`} v={v} role={role} busy={busy} run={run} />,
    legal: canRegister(role) && <LegalSection key={`${v.isMlc}-${v.legal?.intimatedAt || ''}`} v={v} busy={busy} run={run} />,
    bill: <BillSection v={v} role={role} busy={busy} run={run} />,
    identify: v.patient.isTemporary && canIdentify(role) && (
      <section style={{ border: `1px solid ${HMS.border}`, borderRadius: '10px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={SECTION_LABEL}>Identify patient — everything done so far moves to the real record</div>
        <div style={{ position: 'relative' }}>
          <Search size={16} style={{ position: 'absolute', left: 12, top: 12, color: HMS.primary }} />
          <input aria-label="Find existing patient" placeholder="Find existing patient: UHID, phone or name" style={{ ...INPUT, paddingLeft: '36px' }} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {matchesShown.map((p) => (
          <div key={p.uhid} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '14px' }}>
            <span><b>{p.name}</b> · {p.uhid} · {p.phone} · {p.dateOfBirth}</span>
            <HmsButton size="sm" icon={UserCheck} disabled={busy} onClick={() => void run(() => emergencyService.identify(v.id, { uhid: p.uhid }), `Linked to ${p.uhid}`)}>Link</HmsButton>
          </div>
        ))}
        <div style={{ fontSize: '13px', color: HMS.textSecondary }}>Not registered before? Enter the details:</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: '8px' }}>
          {(['firstName', 'lastName', 'dateOfBirth', 'phone'] as const).map((k) => (
            <input key={k} aria-label={k} placeholder={{ firstName: 'First name', lastName: 'Last name', dateOfBirth: 'YYYY-MM-DD', phone: 'Phone' }[k]}
              style={{ ...INPUT, height: '36px', fontSize: '13px' }} value={newDetails[k]} onChange={(e) => setNewDetails((s) => ({ ...s, [k]: e.target.value }))} />
          ))}
        </div>
        <div><HmsButton size="sm" variant="secondary" disabled={busy} onClick={() => void run(() => emergencyService.identify(v.id, newDetails), 'Patient registered')}>Register details</HmsButton></div>
      </section>
    ),
  } : null;

  // new look: the side panel beside the board, one tab per part of the work
  if (asPanel) {
    const tabs = v ? recordTabs(role, v.patient.isTemporary) : [];
    const current: RecordTab = tab && tabs.includes(tab) ? tab : v ? defaultTab(role, v.patient.isTemporary) : 'legal';
    const none = (text: string) => <div style={{ fontSize: '13px', color: T['text-secondary'] }}>{text}</div>;
    const body = !parts ? null
      : current === 'triage' ? <>{parts.triage || none('This case is closed; triage can no longer change.')}{parts.latest}{parts.lastTriage}</>
        : current === 'orders' ? (parts.orders || none('This case is closed; no new orders.'))
          : current === 'notes' ? (parts.notes || none('No notes on this case.'))
            : current === 'decision' ? parts.decision
              : current === 'identify' ? parts.identify
                : <>{parts.legal}{parts.bill}</>;
    return (
      <section aria-label={v ? `Patient ${v.patient.name}` : 'Patient'} aria-busy={busy || undefined}
        style={{ ...PANEL, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={{ fontSize: '18px', fontWeight: 700, color: T.text, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v ? v.patient.name : 'Loading…'}</h2>
            {v && <div style={{ fontSize: '13px', color: T['text-secondary'], marginTop: '2px' }}>{v.edNumber} · {v.patient.uhid} · {STATE_LABEL[v.state]}</div>}
          </div>
          {v && <HmsButton size="sm" variant="secondary" icon={Printer} onClick={() => printWristband(v)}>Wristband</HmsButton>}
          <HmsButton size="sm" variant="ghost" icon={X} onClick={onClose}>Close</HmsButton>
        </div>
        {!parts ? (error ? <HmsNotice tone="red">{error}</HmsNotice> : <HmsEmpty>Loading…</HmsEmpty>) : (
          <>
            {parts.facts}{parts.ambulance}{parts.error}{parts.actions}
            <div className="ed-record-tabs">
              <style>{'.ed-record-tabs [role="tablist"] { overflow-y: hidden; }'}</style>
              <HmsSubTabs label="Patient sections" value={current} onChange={(k) => setTab(k as RecordTab)} items={tabs.map((k) => ({ key: k, label: RECORD_TAB_LABEL[k] }))} />
            </div>
            <div role="tabpanel" aria-label={RECORD_TAB_LABEL[current]} style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>{body}</div>
          </>
        )}
      </section>
    );
  }

  return (
    <HmsModal title={v ? `${v.patient.name}` : 'Loading…'} description={v ? `${v.edNumber} · ${v.patient.uhid} · ${STATE_LABEL[v.state]}` : ''} onClose={onClose} busy={busy} width={820}
      footer={v ? <><HmsButton variant="secondary" icon={Printer} onClick={() => printWristband(v)}>Wristband</HmsButton><HmsButton variant="secondary" onClick={onClose}>Close</HmsButton></> : undefined}>
      {!v || !parts ? (error ? <HmsNotice tone="red">{error}</HmsNotice> : <HmsEmpty>Loading…</HmsEmpty>) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {parts.facts}
          {parts.ambulance}
          {parts.error}
          {parts.actions}
          {parts.triage}
          {parts.latest}
          {parts.lastTriage}
          {parts.orders}
          {parts.notes}
          {parts.decision}
          {parts.legal}
          {parts.bill}
          {parts.identify}
        </div>
      )}
    </HmsModal>
  );
};

// ---------------------------------------------------------------- workspace

export const EmergencyWorkspace: React.FC = () => {
  const { user } = useAuth();
  const role = (user?.role || RoleType.NURSE) as RoleType;
  const v2 = useUiPrefs().theme === 'v2';
  const { toast, show, clear } = useHmsToast();
  const [board, setBoard] = useState<EdBoard | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [chip, setChip] = useState<EdChip>('all');          // new look: one chip group over the board
  const [page, setPage] = useState<EdPage>('board');        // new look: the rail page
  const [arrival, setArrival] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'cosign' | 'sets' | 'bills' | 'mlc' | 'command' | 'mci' | null>(null);
  const [sets, setSets] = useState<EdOrderSet[]>([]);
  const [doctors, setDoctors] = useState<{ id: string; name: string }[]>([]);
  const loadSets = useCallback(() => emergencyService.orderSets().then(setSets).catch(() => setSets([])), []);
  useEffect(() => {
    if (!canTriage(role)) return;
    void loadSets();
    emergencyService.doctors().then(setDoctors).catch(() => setDoctors([]));
  }, [role, loadSets]);

  const refresh = useCallback(
    () => emergencyService.board().then((b) => { setBoard(b); setFailed(false); }).catch(() => setFailed(true)),
    [],
  );
  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => { void refresh(); }, POLL_MS);
    return () => window.clearInterval(t);
  }, [refresh]);

  const visits = useMemo(() => [...(board?.waiting || []), ...((board?.beds || []).flatMap((b) => (b.visit ? [b.visit] : [])))], [board]);
  const freeBeds = useMemo(() => (board?.beds || []).filter((b) => b.status === 'AVAILABLE'), [board]);
  const count = (f: Filter) => visits.filter((v) => matches(v, f)).length;
  const c = board?.counts;

  // a patient opened from a list or a pop-up: the new look shows it beside the board
  const openVisit = (id: string) => { setDialog(null); setPage('board'); setOpenId(id); };
  // the old look's header lists open as pop-ups; the new look's as rail pages
  const openList = (k: 'cosign' | 'mlc') => { if (v2) setPage(k); else setDialog(k); };

  const newArrival = () => { if (canRegister(role)) setArrival(true); };
  // phase 8: the in-charge diverts ambulances (information only — arrivals are never refused)
  const toggleDivert = async () => {
    const on = !board?.divert;
    const reason = on ? window.prompt('Why are ambulances diverted?', 'All resus and majors bays full') : '';
    if (on && !reason) return;
    try { await emergencyService.divert(on, reason || ''); show(on ? 'Ambulances diverted' : 'Divert lifted'); void refresh(); } catch (e) { show(edError(e), 'error'); }
  };
  // the shift-end lock: refused while any of the doctor's verbal orders is not co-signed
  const endShift = async () => {
    try {
      const s = await emergencyService.shiftStatus();
      if (s.unsigned) { show(`Co-sign your ${s.unsigned} verbal order${s.unsigned > 1 ? 's' : ''} first.`, 'error'); openList('cosign'); return; }
      if (!window.confirm(s.patients.length ? `Hand over ${s.patients.join(', ')} and end your shift?` : 'End your shift?')) return;
      await emergencyService.endShift();
      show('Shift ended');
    } catch (e) { show(edError(e), 'error'); }
  };
  const navGroups: HmsNavGroup[] = [{ label: 'Emergency', items: [{ key: 'board', label: 'Live board', icon: BedDouble, count: c?.open, alert: !!c?.breaches }] }];
  // new look: the header buttons' lists become rail pages, by role
  const PAGE_NAV: Record<EdPage, { icon: typeof Activity; count?: number; alert?: boolean }> = {
    board: { icon: BedDouble, count: c?.open, alert: !!c?.breaches },
    cosign: { icon: PenLine, count: isInCharge(role) ? c?.cosignOverdue || undefined : undefined, alert: isInCharge(role) && !!c?.cosignOverdue },
    command: { icon: Gauge },
    mlc: { icon: Gavel, count: c?.mlcPending || undefined, alert: !!c?.mlcPending },
    bills: { icon: IndianRupee },
    sets: { icon: ClipboardList },
  };
  const v2Nav: HmsNavGroup[] = [{ label: 'Emergency', items: edPages(role).map((k) => ({ key: k, label: ED_PAGE_TITLE[k], ...PAGE_NAV[k] })) }];
  const attend = async (id: string) => {
    try { await emergencyService.attendCodeBlue(id); show('Code Blue attended'); void refresh(); } catch (e) { show(edError(e), 'error'); }
  };

  const filters: [Filter, string][] = [['all', 'All'], ['triage', 'Needs triage'], ['doctor', 'Needs doctor'], ['unknown', 'Unidentified'], ['mlc', 'MLC']];

  // new look: the warnings that are not life-or-death go to the header's attention tray (Code Blue and a mass casualty stay as banners)
  const firstCritical = visits.find((x) => x.critical > 0);
  const attention: AttentionItem[] = !v2 ? [] : [
    ...(!!c?.critical && canTriage(role) ? [{ key: 'critical', tone: 'red' as const, text: `${c.critical} critical lab result${c.critical > 1 ? 's' : ''} not yet acknowledged.`,
      action: firstCritical ? { label: 'Open patient', onClick: () => openVisit(firstCritical.id) } : undefined }] : []),
    ...(canRegister(role) && !!c?.mlcPending ? [{ key: 'mlc', tone: 'red' as const, text: `${c.mlcPending} MLC patient${c.mlcPending > 1 ? 's' : ''} without a police intimation.`,
      action: { label: 'Open register', onClick: () => setPage('mlc') } }] : []),
    ...(isInCharge(role) && !!c?.cosignOverdue ? [{ key: 'cosign', tone: 'amber' as const, text: `${c.cosignOverdue} verbal order${c.cosignOverdue > 1 ? 's are' : ' is'} past the co-sign deadline.`,
      action: { label: 'Review', onClick: () => setPage('cosign') } }] : []),
    ...(board?.divert ? [{ key: 'divert', tone: 'amber' as const,
      text: `Ambulances diverted since ${new Date(board.divert.since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}: ${board.divert.reason}. Arrivals are still registered.`,
      action: isInCharge(role) ? { label: 'Lift divert', onClick: () => { void toggleDivert(); } } : undefined }] : []),
  ];

  const panel = openId && (
    <VisitPanel key={openId} asPanel={v2} visitId={openId} role={role} userId={String(user?.id ?? '')} freeBeds={freeBeds}
      sets={sets} doctors={doctors} onClose={() => setOpenId(null)} onChanged={(msg) => { show(msg); void refresh(); }} />
  );

  let v2View: React.ReactNode = null;
  if (v2) {
    if (page === 'cosign') v2View = <CosignDialog page role={role} onClose={() => setPage('board')} onChanged={(msg) => { show(msg); void refresh(); }} />;
    else if (page === 'command') v2View = <CommandDialog page onClose={() => setPage('board')} onOpen={openVisit} onChanged={(msg) => show(msg)} />;
    else if (page === 'bills') v2View = <BillsDialog page onClose={() => setPage('board')} onOpen={openVisit} />;
    else if (page === 'mlc') v2View = <MlcRegisterDialog page onClose={() => setPage('board')} onOpen={openVisit} />;
    else if (page === 'sets') v2View = <OrderSetEditor page onClose={() => { setPage('board'); void loadSets(); }} onChanged={(msg) => { show(msg); void loadSets(); }} />;
    else {
      const stageState = Object.fromEntries(ED_STAGES.map((s) => [s.key, s.state])) as Record<string, HmsState>;
      v2View = (
        <>
          <HmsCountChips label="Case stage" value={chip} onChange={(k) => setChip(k as EdChip)}
            items={ED_CHIPS.map((k) => ({ key: k, label: ED_CHIP_LABEL[k], count: board ? visits.filter((x) => edChipMatch(k, x)).length : null, state: stageState[k] }))} />
          {failed && !board && <HmsNotice tone="red">The board could not be loaded. It retries every 10 seconds.</HmsNotice>}
          <div style={{ display: 'grid', gridTemplateColumns: panel ? 'minmax(0, 1fr) minmax(460px, 1fr)' : 'minmax(0, 1fr)', gap: '14px', alignItems: 'start' }}>
            <EdBoardV2 board={board} chip={chip} selectedId={openId} onOpen={setOpenId} />
            {panel && <aside style={{ position: 'sticky', top: 0, maxHeight: 'calc(100vh - 120px)', overflowY: 'auto', minWidth: 0 }}>{panel}</aside>}
          </div>
        </>
      );
    }
  }

  return (
    <HmsShell
      navLabel="Emergency navigation" navGroups={v2 ? v2Nav : navGroups} activeKey={v2 ? page : 'board'} onNavigate={(k) => { if (v2) setPage(k as EdPage); }}
      department={{ name: 'Emergency Department', scope: 'Resus · Majors · Minors · Observation', roleBadge: 'ED', roleName: ROLE_NAME[role] || 'Emergency', responsibility: 'Arrival · triage · treatment' }}
      roleLabel={ROLE_NAME[role] || 'Emergency'}
      crumb={v2 ? `Emergency · ${ED_PAGE_TITLE[page]}` : 'Emergency · Live board'}
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone={failed ? 'red' : board ? 'green' : 'gray'} dot>{failed ? 'Not loaded' : board ? 'Live' : 'Loading'}</HmsBadge></span>}
      statusChips={v2 ? <BillingAttention items={attention} /> : undefined}
      altShortcuts={{ KeyN: newArrival, KeyR: () => { void refresh(); }, KeyM: () => setDialog('mci') }}
      shortcutHelp={[['Alt+N', v2 ? 'Register arrival' : 'New arrival'], ['Alt+R', 'Refresh the board'], ['Alt+M', 'Mass-casualty incident']]}
    >
      <HmsToast toast={toast} onClose={clear} />
      {(board?.codeBlue || []).map((a) => (
        <HmsNotice key={a.id} tone="red" action={isDoctor(role) ? <HmsButton size="sm" variant="danger" icon={HeartPulse} onClick={() => void attend(a.id)}>Attending</HmsButton> : undefined}>
          CODE BLUE · {a.location} · {a.patientName} · {new Date(a.raisedAt).toLocaleTimeString()}
        </HmsNotice>
      ))}
      {!v2 && !!c?.critical && canTriage(role) && (
        <HmsNotice tone="red">{c.critical} critical lab result{c.critical > 1 ? 's' : ''} not yet acknowledged — open the patient marked CRITICAL RESULT.</HmsNotice>
      )}
      {board?.mci && (
        <HmsNotice tone="red" action={<HmsButton size="sm" variant="danger" icon={Siren} onClick={() => setDialog('mci')}>Open incident</HmsButton>}>
          MASS CASUALTY · {board.mci.code} · {board.mci.title} — {board.mci.registered} registered, {board.mci.untriaged} not triaged.
        </HmsNotice>
      )}
      {!v2 && board?.divert && (
        <HmsNotice tone="amber" action={isInCharge(role) ? <HmsButton size="sm" variant="secondary" onClick={() => void toggleDivert()}>Lift divert</HmsButton> : undefined}>
          AMBULANCES DIVERTED since {new Date(board.divert.since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} — {board.divert.reason}. Arrivals are still registered.
        </HmsNotice>
      )}
      {!v2 && canRegister(role) && !!c?.mlcPending && (
        <HmsNotice tone="red" action={<HmsButton size="sm" variant="secondary" icon={Gavel} onClick={() => setDialog('mlc')}>Open register</HmsButton>}>
          {c.mlcPending} MLC patient{c.mlcPending > 1 ? 's' : ''} without a police intimation.
        </HmsNotice>
      )}
      {!v2 && isInCharge(role) && !!c?.cosignOverdue && (
        <HmsNotice tone="amber" action={<HmsButton size="sm" variant="secondary" icon={ListChecks} onClick={() => setDialog('cosign')}>Review</HmsButton>}>
          {c.cosignOverdue} verbal order{c.cosignOverdue > 1 ? 's are' : ' is'} past the co-sign deadline.
        </HmsNotice>
      )}
      {v2 ? (
        <HmsPageHeader
          title={ED_PAGE_TITLE[page]}
          description="Every bay, who is waiting and for how long. Tap a patient to triage, treat or identify."
          actions={[
            ...(canRegister(role) ? [{ label: 'Register arrival', icon: Plus, onClick: newArrival, primary: true, shortcutKey: 'N' }] : []),
            ...(canRegister(role) ? [{ label: board?.mci ? 'Mass casualty (active)' : 'Mass casualty', icon: Siren, onClick: () => setDialog('mci') }] : []),
            ...(isInCharge(role) ? [{ label: board?.divert ? 'Lift ambulance divert' : 'Divert ambulances', icon: Ambulance, onClick: () => { void toggleDivert(); } }] : []),
            ...(isDoctor(role) ? [{ label: 'End my shift', icon: LogOut, onClick: () => { void endShift(); } }] : []),
            { label: 'Refresh', icon: RefreshCw, onClick: () => { void refresh(); }, shortcutKey: 'R' },
          ]}
        />
      ) : (
        <HmsPageHeader
          title="Emergency Workspace"
          description="The live board: every bay, who is waiting and for how long. Tap a patient to triage, treat or identify."
          actions={[
            ...(canRegister(role) ? [{ label: 'New arrival', icon: Plus, onClick: newArrival, primary: true, shortcutKey: 'N' }] : []),
            ...(canCosign(role) ? [{ label: isInCharge(role) ? `Overdue co-signs${c?.cosignOverdue ? ` (${c.cosignOverdue})` : ''}` : 'Co-sign', icon: PenLine, onClick: () => setDialog('cosign') }] : []),
            ...(isInCharge(role) ? [{ label: 'Command view', icon: Gauge, onClick: () => setDialog('command') }] : []),
            ...(canRegister(role) ? [{ label: board?.mci ? 'Mass casualty (active)' : 'Mass casualty', icon: Siren, onClick: () => setDialog('mci') }] : []),
            ...(isInCharge(role) ? [{ label: board?.divert ? 'Lift ambulance divert' : 'Divert ambulances', icon: Ambulance, onClick: () => { void toggleDivert(); } }] : []),
            ...(isDoctor(role) ? [{ label: 'End my shift', icon: LogOut, onClick: () => { void endShift(); } }] : []),
            ...(isInCharge(role) ? [{ label: 'Order sets', icon: ClipboardList, onClick: () => setDialog('sets') }] : []),
            ...([RoleType.CASHIER, RoleType.DEPARTMENT_ADMIN, ...ADMINS].includes(role) ? [{ label: 'ED bills', icon: IndianRupee, onClick: () => setDialog('bills') }] : []),
            ...(canRegister(role) ? [{ label: `MLC register${c?.mlcPending ? ` (${c.mlcPending})` : ''}`, icon: Gavel, onClick: () => setDialog('mlc') }] : []),
            { label: 'Refresh', icon: RefreshCw, onClick: () => { void refresh(); }, shortcutKey: 'R' },
          ]}
        />
      )}
      {!v2 && <HmsKpiRow items={[
        { key: 'open', label: 'Patients in ED', unit: 'patients', value: c ? c.open : null, loading: !board && !failed,
          badge: { text: 'LIVE', tone: 'blue' }, caption: board ? `${board.arrivals24h} arrivals in 24 h` : failed ? 'Board unavailable' : 'Loading…',
          onOpen: () => setFilter('all'), title: 'Show every patient' },
        { key: 'triage', label: 'Awaiting triage', unit: 'patients', value: c ? c.waitingTriage : null, loading: !board && !failed,
          alert: !!c?.waitingTriage, badge: c?.waitingTriage ? { text: 'TRIAGE', tone: 'amber' } : { text: 'CLEAR', tone: 'green' },
          caption: 'Target: within 15 min of arrival', onOpen: () => setFilter('triage'), title: 'Show patients awaiting triage' },
        { key: 'doctor', label: 'Awaiting doctor', unit: 'patients', value: c ? c.waitingDoctor : null, loading: !board && !failed,
          alert: !!c?.breaches, badge: c?.breaches ? { text: `${c.breaches} OVERDUE`, tone: 'red' } : { text: 'ON TIME', tone: 'green' },
          caption: 'Overdue against the triage target', captionTone: c?.breaches ? 'amber' : 'muted', onOpen: () => setFilter('doctor'), title: 'Show patients awaiting a doctor' },
        { key: 'beds', label: 'Free bays', unit: c ? `of ${c.bedsTotal}` : '', value: c ? c.bedsFree : null, loading: !board && !failed,
          alert: c ? c.bedsFree === 0 : false, badge: c && c.bedsFree === 0 ? { text: 'FULL', tone: 'red' } : { text: 'BAYS', tone: 'gray' },
          caption: 'Available now', onOpen: () => setFilter('all'), title: 'Show the board' },
      ]} />}

      {v2 ? v2View : (
        <>
          <div role="group" aria-label="Highlight" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {filters.map(([f, label]) => {
              const on = filter === f;
              return (
                <button key={f} type="button" aria-pressed={on} onClick={() => setFilter(f)}
                  style={{ height: '32px', padding: '0 12px', borderRadius: '9999px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', border: `1px solid ${on ? HMS.primary : '#d1d5db'}`, background: on ? HMS.primary : '#fff', color: on ? '#fff' : HMS.text }}>
                  {label} <span style={{ opacity: 0.75 }}>{board ? count(f) : '—'}</span>
                </button>
              );
            })}
          </div>

          {failed && !board && <HmsNotice tone="red">The board could not be loaded. It retries every 10 seconds.</HmsNotice>}

          <section style={{ ...PANEL, padding: '16px 20px' }}>
            <div style={{ ...SECTION_LABEL, marginBottom: '12px' }}>Waiting — no bay yet ({board?.waiting.length ?? '—'})</div>
            {board && board.waiting.length === 0 ? <HmsEmpty>Nobody is waiting for a bay.</HmsEmpty> : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '12px' }}>
                {(board?.waiting || []).map((v) => <VisitCard key={v.id} v={v} dim={!matches(v, filter)} onOpen={() => setOpenId(v.id)} />)}
              </div>
            )}
          </section>

          {BAYS.map(({ type, label }) => {
            const beds = (board?.beds || []).filter((b) => b.bayType === type);
            if (!beds.length) return null;
            return (
              <section key={type} style={{ ...PANEL, padding: '16px 20px' }}>
                <div style={{ ...SECTION_LABEL, marginBottom: '12px' }}>{label} · {beds.filter((b) => b.visit).length}/{beds.length} occupied</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '12px' }}>
                  {beds.map((b) => (b.visit
                    ? <VisitCard key={b.id} v={b.visit} bedLabel={b.code} dim={!matches(b.visit, filter)} onOpen={() => setOpenId(b.visit!.id)} />
                    : <EmptyBed key={b.id} b={b} />))}
                </div>
              </section>
            );
          })}
          {panel}
        </>
      )}

      {arrival && (
        <ArrivalDialog onClose={() => setArrival(false)} onDone={(v) => {
          setArrival(false); show(`${v.edNumber} registered`); void refresh();
          if (canTriage(role)) openVisit(v.id);       // the same nurse/doctor goes straight on to triage
        }} />
      )}
      {dialog === 'cosign' && <CosignDialog role={role} onClose={() => setDialog(null)} onChanged={(msg) => { show(msg); void refresh(); }} />}
      {dialog === 'mci' && <MciDialog role={role} onClose={() => { setDialog(null); void refresh(); }} onOpen={openVisit} onChanged={(msg) => show(msg)} />}
      {dialog === 'command' && <CommandDialog onClose={() => setDialog(null)} onOpen={openVisit} onChanged={(msg) => show(msg)} />}
      {dialog === 'bills' && <BillsDialog onClose={() => setDialog(null)} onOpen={openVisit} />}
      {dialog === 'mlc' && <MlcRegisterDialog onClose={() => setDialog(null)} onOpen={openVisit} />}
      {dialog === 'sets' && <OrderSetEditor onClose={() => { setDialog(null); void loadSets(); }} onChanged={(msg) => show(msg)} />}
    </HmsShell>
  );
};

export default EmergencyWorkspace;
