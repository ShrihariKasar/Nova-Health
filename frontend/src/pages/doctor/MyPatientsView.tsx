// My patients (doctor-access plan, Phase 2): one view for a doctor wherever they work (OT, OPD, IPD menus).
// Today's OPD clinic, my surgeries, my inpatients (care team). An inpatient opens right here, inside the workspace the
// doctor is in (the OT / OPD menu stays); the server opens the IPD record for that one admission only.
import React, { useCallback, useEffect, useState } from 'react';
import { BedDouble, ChevronRight, Clock, RefreshCw, Scissors } from 'lucide-react';
import { HMS, HmsBadge, HmsButton, HmsEmpty, HmsNotice, HmsPageHeader, HmsRow, HmsSection, HmsStatStrip, HmsCountChips, HmsTable, HmsStatusPill, PANEL } from '../../components/hms';
import type { HmsState } from '../../components/hms/HmsParts';
import { T } from '../../styles/tokens';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { careTeamError, cosignService, myPatientsService } from '../../services/careTeamService';
import type { CosignItem, MyInpatient, MyPatients, MySurgery } from '../../services/careTeamService';
import { MyHandoversNotice } from '../ipd/CareTeamSection';
import { IpdPatientPanel } from '../ipd/IpdPatientPage';
import { useAuth } from '../../context/AuthContext';
import { DischargedPatientsView } from '../../components/discharge/DischargedPatientsView';
import { DischargedStayView } from '../../components/discharge/DischargedStayView';

const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—');
const dayMonth = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '—');
const since = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const mewsTone = (m: number | null) => (m === null ? 'gray' : m >= 5 ? 'red' : m >= 4 ? 'amber' : 'green');
const POLL_MS = 30000;


const GRID: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))', gap: '12px', padding: '12px' };
const ACCENT = { red: '#dc2626', amber: '#d97706', blue: '#2563eb', green: '#16a34a', gray: '#94a3b8' } as const;
const chip = (text: string, key?: string) => (
  <span key={key || text} style={{ fontSize: '12px', padding: '2px 8px', borderRadius: '999px', background: HMS.subtle, color: HMS.label, border: `1px solid ${HMS.border}`, whiteSpace: 'nowrap' }}>{text}</span>
);

/** One patient as a card: the whole card opens it; the accent on the left shows how urgent it is. */
const Card: React.FC<{ accent: string; onClick?: () => void; title: React.ReactNode; badges: React.ReactNode; place: React.ReactNode; chips: React.ReactNode; foot: React.ReactNode; action?: string }> = ({ accent, onClick, title, badges, place, chips, foot, action }) => (
  <button type="button" onClick={onClick} disabled={!onClick}
    style={{ display: 'flex', flexDirection: 'column', gap: '8px', textAlign: 'left', padding: '14px 14px 12px 16px', background: '#ffffff', border: `1px solid ${HMS.border}`, borderLeft: `4px solid ${accent}`, borderRadius: '10px', cursor: onClick ? 'pointer' : 'default', font: 'inherit', color: 'inherit', minWidth: 0 }}>
    <span style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'flex-start' }}>
      <span style={{ fontSize: '15px', fontWeight: 600, color: HMS.text, minWidth: 0 }}>{title}</span>
      <span style={{ display: 'inline-flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>{badges}</span>
    </span>
    <span style={{ fontSize: '13px', color: HMS.label, display: 'flex', alignItems: 'center', gap: '6px' }}>{place}</span>
    <span style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>{chips}</span>
    <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', borderTop: `1px solid ${HMS.divider}`, paddingTop: '8px', fontSize: '12px', color: HMS.textSecondary }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>{foot}</span>
      {action && onClick && <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', color: HMS.primary, fontWeight: 600 }}>{action}<ChevronRight size={14} aria-hidden /></span>}
    </span>
  </button>
);

export const MyPatientsView: React.FC<{
  /** open a surgery in this panel (the OT case panel); elsewhere surgeries are listed only */
  onOpenSurgery?: (id: string) => void;
  /** open the OPD clinic queue (OPD panel) */
  onOpenOpd?: () => void;
}> = ({ onOpenSurgery, onOpenOpd }) => {
  const [data, setData] = useState<MyPatients | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => myPatientsService.get().then((d) => { setData(d); setError(''); }).catch((e) => setError(careTeamError(e))), []);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => { void load(); }, POLL_MS);
    return () => window.clearInterval(t);
  }, [load]);

  const c = data?.counts;
  // doctor-access Phase 6: sign or reject what was entered for me (a reject needs the reason)
  const [rejecting, setRejecting] = useState<{ id: string; note: string } | null>(null);
  const [signing, setSigning] = useState(false);
  const decide = async (x: CosignItem, sign: boolean, note = '') => {
    setSigning(true);
    try { await cosignService.decide(x.kind, x.id, sign ? 'sign' : 'reject', note); setRejecting(null); await load(); }
    catch (e) { setError(careTeamError(e)); }
    finally { setSigning(false); }
  };
  // the patient opens in place, so the workspace menu on the left stays
  const [openAdmission, setOpenAdmission] = useState<string | null>(null);
  const { user } = useAuth();
  const v2 = useUiPrefs().theme === 'v2';
  const [group, setGroup] = useState(onOpenSurgery ? 'surgery' : 'admitted');
  const canSeePast = user?.role === 'DOCTOR' || user?.role === 'SURGEON';   // assistants work on current patients only
  const [pastStay, setPastStay] = useState<string | null>(null);   // a discharged patient of mine, opened read-only
  const openPatient = (admissionId: string) => { setOpenAdmission(admissionId); window.scrollTo({ top: 0 }); };
  const openInpatient = (r: MyInpatient) => openPatient(r.admissionId);
  const surgeryCard = (s: MySurgery) => {
    const tone = s.group === 'TODAY' ? 'blue' : s.group === 'TO_CLOSE' ? 'amber' : s.urgency === 'EMERGENCY' ? 'red' : 'gray';
    return (
      <Card key={s.id} accent={ACCENT[tone]} onClick={onOpenSurgery ? () => onOpenSurgery(s.id) : undefined} action="Open case"
        title={s.patient.name}
        badges={<HmsBadge tone={tone}>{s.group === 'TO_CLOSE' ? 'TO CLOSE' : s.urgency === 'EMERGENCY' && s.group === 'UPCOMING' ? 'EMERGENCY' : s.statusLabel.toUpperCase()}</HmsBadge>}
        place={<><Scissors size={14} aria-hidden />{s.procedureName}</>}
        chips={<>
          {s.theatreCode && chip(s.theatreCode)}
          {s.bed && chip(`${s.group === 'TODAY' ? 'Going to' : 'On'} ${s.ward} ${s.bed}`)}
          {s.group === 'UPCOMING' && s.scheduledStart && chip(`${dayMonth(s.scheduledStart)} ${hm(s.scheduledStart)}`)}
        </>}
        foot={<><Clock size={12} aria-hidden />{s.group === 'TODAY' ? `${s.statusLabel} for ${since(s.statusSince)}` : s.group === 'TO_CLOSE' ? 'Sign the notes and close the case' : s.statusLabel}</>}
      />
    );
  };
  const groups: [string, MySurgery[]][] = data
    ? [['In theatre or recovery now', data.surgeries.filter((s) => s.group === 'TODAY')],
      ['Back on the ward · case to close', data.surgeries.filter((s) => s.group === 'TO_CLOSE')],
      ['Upcoming', data.surgeries.filter((s) => s.group === 'UPCOMING')]]
    : [];

  if (pastStay) return <DischargedStayView admissionId={pastStay} onBack={() => setPastStay(null)} />;
  if (openAdmission) return <IpdPatientPanel admissionId={openAdmission} onBack={() => { setOpenAdmission(null); void load(); }} />;

  const toSignBlock = (
    <>
      {!!data?.toSign.length && (
        <HmsSection title={`To sign (${data.toSign.length})`}
          right={<span style={{ fontSize: '12px', color: c?.toSignOverdue ? '#b91c1c' : HMS.textSecondary }}>{c?.toSignOverdue ? `${c.toSignOverdue} over 24 hours` : 'Entered for you by your team'}</span>}>
          {data.toSign.map((x, i) => (
            <HmsRow key={x.id} last={i === data.toSign.length - 1}
              label={<><b>{x.patient}</b> · {x.kind === 'round' ? 'Round note' : x.kind === 'vitals' ? `Vitals by ${x.enteredBy}` : x.mode === 'VERBAL' ? 'Verbal order' : 'Order'} · {x.what}</>}
              hint={<>
                {x.mode === 'VERBAL' ? 'Taken by' : 'Entered by'} {x.enteredBy} · {x.ward}{x.bed ? ` ${x.bed}` : ''} · {new Date(x.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                {rejecting?.id === x.id && (
                  <span style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
                    <input autoFocus aria-label="Reason to reject" placeholder="Reason to reject" value={rejecting.note} onChange={(e) => setRejecting({ id: x.id, note: e.target.value })}
                      style={{ height: '32px', padding: '0 10px', border: `1px solid ${HMS.border}`, borderRadius: '6px', minWidth: '240px' }} />
                    <HmsButton size="sm" variant="danger" disabled={signing || rejecting.note.trim().length < 5} onClick={() => void decide(x, false, rejecting.note)}>Reject</HmsButton>
                    <HmsButton size="sm" variant="ghost" onClick={() => setRejecting(null)}>Keep</HmsButton>
                  </span>
                )}
              </>}
              value={
                <span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
                  {x.overdue && <HmsBadge tone="red">OVER 24 H</HmsBadge>}
                  <HmsButton size="sm" variant="secondary" onClick={() => openPatient(x.admissionId)}>Open</HmsButton>
                  {rejecting?.id !== x.id && <HmsButton size="sm" variant="ghost" disabled={signing} onClick={() => setRejecting({ id: x.id, note: '' })}>Reject</HmsButton>}
                  <HmsButton size="sm" variant="primary" disabled={signing} onClick={() => void decide(x, true)}>Sign</HmsButton>
                </span>
              }
            />
          ))}
        </HmsSection>
      )}

    </>
  );

  if (v2) {
    // New look (docs/HEALTHRAY_GAP.md section 13): one group at a time as a table; counts live on the chips
    const MEWS: Record<string, HmsState> = { red: 'danger', amber: 'waiting', green: 'done', gray: 'neutral' };
    const items = [
      { key: 'admitted', label: 'Admitted', count: data?.inpatients.length ?? 0, state: (c?.alerts ? 'danger' : undefined) as HmsState | undefined },
      { key: 'surgery', label: 'Surgery', count: data?.surgeries.length ?? 0, state: (c?.toClose ? 'waiting' : undefined) as HmsState | undefined },
      !onOpenOpd && { key: 'opd', label: 'OPD today', count: data?.opd.length ?? 0, state: undefined },
      canSeePast && { key: 'past', label: 'Discharged', count: undefined, state: undefined },
    ].filter(Boolean) as { key: string; label: string; count?: number; state?: HmsState }[];
    const flags = (r: MyInpatient) => [
      !r.roundToday && { state: 'waiting' as const, label: 'No round today' },
      r.caseToClose && { state: 'waiting' as const, label: 'Case to close' },
      r.surgeryOpen && { state: 'danger' as const, label: 'Surgery not closed' },
    ].filter(Boolean) as { state: HmsState; label: string }[];
    return (
      <>
        <MyHandoversNotice onOpen={() => undefined} />
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        {toSignBlock}
        <section aria-label="My patients" style={{ ...PANEL, padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
            <HmsCountChips label="Patient groups" value={group} onChange={setGroup} items={items} />
            <HmsButton size="sm" variant="ghost" icon={RefreshCw} onClick={() => { void load(); }}>Refresh</HmsButton>
          </div>
          {group === 'admitted' && (
            <HmsTable<MyInpatient>
              caption="My inpatients"
              rows={data?.inpatients || []}
              loading={!data}
              rowKey={(r) => r.admissionId}
              onRowClick={openInpatient}
              empty="No inpatients on your care team."
              columns={[
                { key: 'patient', header: 'Patient', render: (r) => (
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700 }}>{r.patient.name}</div>
                    <div style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>{[...r.myJobs, r.primary && !r.myJobs.includes('Primary consultant') ? `Primary: Dr. ${r.primary}` : ''].filter(Boolean).join(' · ')}</div>
                  </div>
                ) },
                { key: 'bed', header: 'Ward · Bed', render: (r) => `${r.ward}${r.bed ? ` · ${r.bed}` : ''}` },
                { key: 'mews', header: 'MEWS', width: '110px', render: (r) => <HmsStatusPill state={MEWS[mewsTone(r.mews)]} label={`MEWS ${r.mews ?? '—'}`} /> },
                { key: 'stay', header: 'Stay', width: '90px', render: (r) => (r.postOpDay !== null ? `POD ${r.postOpDay}` : r.dayOfStay ? `Day ${r.dayOfStay}` : '—') },
                { key: 'status', header: 'Status', render: (r) => (
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <span>{r.statusLabel}</span>
                    {flags(r).map((f) => <HmsStatusPill key={f.label} state={f.state} label={f.label} />)}
                  </div>
                ) },
                { key: 'vitals', header: 'Vitals', width: '110px', render: (r) => <span style={{ color: r.vitalsAt ? T.text : T['text-muted'] }}>{r.vitalsAt ? hm(r.vitalsAt) : 'None yet'}</span> },
              ]}
            />
          )}
          {group === 'surgery' && (
            <HmsTable<MySurgery>
              caption="My surgeries"
              rows={data?.surgeries || []}
              loading={!data}
              rowKey={(x) => x.id}
              onRowClick={onOpenSurgery ? (x) => onOpenSurgery(x.id) : undefined}
              empty={onOpenSurgery ? 'No open surgeries.' : 'No open surgeries. Cases open from the OT.'}
              columns={[
                { key: 'patient', header: 'Patient', render: (x) => <strong>{x.patient.name}</strong> },
                { key: 'proc', header: 'Procedure', render: (x) => x.procedureName },
                { key: 'where', header: 'Where', render: (x) => [x.theatreCode, x.bed ? `${x.group === 'TODAY' ? 'Going to' : 'On'} ${x.ward} ${x.bed}` : ''].filter(Boolean).join(' · ') || '—' },
                { key: 'status', header: 'Status', render: (x) => <HmsStatusPill state={x.group === 'TODAY' ? 'engaged' : x.group === 'TO_CLOSE' ? 'waiting' : x.urgency === 'EMERGENCY' ? 'danger' : 'neutral'} label={x.group === 'TO_CLOSE' ? 'To close' : x.urgency === 'EMERGENCY' && x.group === 'UPCOMING' ? 'Emergency' : x.statusLabel} /> },
                { key: 'when', header: 'When', width: '150px', render: (x) => (x.group === 'TODAY' ? `For ${since(x.statusSince)}` : x.group === 'UPCOMING' && x.scheduledStart ? `${dayMonth(x.scheduledStart)} ${hm(x.scheduledStart)}` : '—') },
              ]}
            />
          )}
          {group === 'opd' && (
            <HmsTable<MyPatients['opd'][number]>
              caption="OPD today"
              rows={data?.opd || []}
              loading={!data}
              rowKey={(v) => v.id}
              empty="No OPD patients for you today."
              columns={[
                { key: 'token', header: 'Token', width: '80px', mono: true, render: (v) => v.token },
                { key: 'patient', header: 'Patient', render: (v) => <strong>{v.patient.name}</strong> },
                { key: 'uhid', header: 'UHID', mono: true, render: (v) => v.patient.uhid },
                { key: 'state', header: 'Status', render: (v) => <HmsStatusPill state={v.state === 'DONE' ? 'done' : v.state === 'WITH_ME' ? 'engaged' : 'waiting'} label={v.state === 'DONE' ? 'Seen' : v.state === 'WITH_ME' ? 'With you' : 'Waiting'} /> },
              ]}
            />
          )}
          {group === 'past' && canSeePast && <DischargedPatientsView title="My discharged patients" compact onOpen={(id) => { setPastStay(id); window.scrollTo({ top: 0 }); }} />}
        </section>
      </>
    );
  }

  return (
    <>
      <HmsPageHeader
        sub
        title="My patients"
        description="Everyone you are responsible for today: your OPD clinic, your surgeries, and the inpatients whose care team you are on."
        actions={[{ label: 'Refresh', icon: RefreshCw, onClick: () => { void load(); } }]}
      />
      <MyHandoversNotice onOpen={() => undefined} />
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      <HmsStatStrip items={[
        { label: 'Inpatients', value: c ? String(c.inpatients) : '—', note: c ? `${c.noRoundToday} without a round today` : '', tone: c?.noRoundToday ? 'amber' : 'default' },
        { label: 'Alerts', value: c ? String(c.alerts) : '—', note: 'MEWS 4 or more', tone: c?.alerts ? 'red' : 'default' },
        { label: 'Surgery', value: c ? String(c.inTheatre + c.toClose + c.upcoming) : '—', note: c ? `${c.inTheatre} now · ${c.toClose} to close · ${c.upcoming} upcoming` : '', tone: c?.toClose ? 'amber' : 'default' },
        { label: 'OPD today', value: c ? String(c.opdToday) : '—', note: c ? `${c.opdWaiting} still to see` : '' },
      ]} />

      {toSignBlock}

      <HmsSection title={`Admitted (${data?.inpatients.length ?? '—'})`} right={<span style={{ fontSize: '12px', color: HMS.textSecondary }}>Wards and ICU · sickest first · tap to open</span>}>
        {!data ? <HmsEmpty>Loading…</HmsEmpty> : data.inpatients.length === 0 ? <HmsEmpty>No inpatients on your care team.</HmsEmpty> : (
          <div style={GRID}>
            {data.inpatients.map((r) => {
              const tone = mewsTone(r.mews);
              const accent = tone === 'red' || r.surgeryOpen ? ACCENT.red : tone === 'amber' || !r.roundToday || r.caseToClose ? ACCENT.amber : ACCENT.green;
              return (
                <Card key={r.admissionId} accent={accent} onClick={() => openInpatient(r)} action="Open patient"
                  title={r.patient.name}
                  badges={<>
                    <HmsBadge tone={tone}>MEWS {r.mews ?? '—'}</HmsBadge>
                    {!r.roundToday && <HmsBadge tone="amber">NO ROUND TODAY</HmsBadge>}
                    {r.caseToClose && <HmsBadge tone="amber">CASE TO CLOSE</HmsBadge>}
                    {r.surgeryOpen && <HmsBadge tone="red">SURGERY NOT CLOSED</HmsBadge>}
                  </>}
                  place={<><BedDouble size={14} aria-hidden />{r.ward}{r.bed ? ` · ${r.bed}` : ''}</>}
                  chips={<>
                    {r.myJobs.map((j) => chip(j))}
                    {r.postOpDay !== null ? chip(`POD ${r.postOpDay}`) : r.dayOfStay ? chip(`Day ${r.dayOfStay}`) : null}
                    {chip(r.statusLabel, 'status')}
                    {r.primary && !r.myJobs.includes('Primary consultant') && chip(`Primary: Dr. ${r.primary}`, 'primary')}
                  </>}
                  foot={<><Clock size={12} aria-hidden />{r.vitalsAt ? `Vitals at ${hm(r.vitalsAt)}` : 'No vitals yet'}</>}
                />
              );
            })}
          </div>
        )}
      </HmsSection>

      <HmsSection title={`Surgery (${data?.surgeries.length ?? '—'})`} right={!onOpenSurgery ? <span style={{ fontSize: '12px', color: HMS.textSecondary }}>Open a case from the OT</span> : undefined}>
        {!data ? <HmsEmpty>Loading…</HmsEmpty> : data.surgeries.length === 0 ? <HmsEmpty>No open surgeries.</HmsEmpty> : groups.filter(([, rows]) => rows.length).map(([title, rows]) => (
          <div key={title} style={{ marginBottom: '8px' }}>
            <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: HMS.textSecondary, padding: '8px 14px 4px' }}>{title}</div>
            <div style={{ ...GRID, paddingTop: '4px' }}>{rows.map((s) => surgeryCard(s))}</div>
          </div>
        ))}
      </HmsSection>

      <HmsSection title={`OPD today (${data?.opd.length ?? '—'})`} defaultOpen={!!data?.opd.length}
        right={onOpenOpd ? <HmsButton size="sm" onClick={onOpenOpd}>Open my queue</HmsButton> : undefined}>
        {!data ? <HmsEmpty>Loading…</HmsEmpty> : data.opd.length === 0 ? <HmsEmpty>No OPD patients for you today.</HmsEmpty> : data.opd.map((v, i) => (
          <HmsRow key={v.id} last={i === data.opd.length - 1}
            label={<>Token {v.token} · <b>{v.patient.name}</b></>}
            hint={`${v.patient.uhid} · ${v.statusLabel}`}
            value={<HmsBadge tone={v.state === 'DONE' ? 'green' : v.state === 'WITH_ME' ? 'blue' : 'gray'}>{v.state === 'DONE' ? 'SEEN' : v.state === 'WITH_ME' ? 'WITH YOU' : 'WAITING'}</HmsBadge>}
          />
        ))}
      </HmsSection>

      {canSeePast && <DischargedPatientsView title="My discharged patients" compact onOpen={(id) => { setPastStay(id); window.scrollTo({ top: 0 }); }} />}
    </>
  );
};
