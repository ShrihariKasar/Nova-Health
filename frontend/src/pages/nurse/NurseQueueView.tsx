// Nurse — triage queue: today's tokens from the front desk, emergencies first. Call a patient to the triage
// station, start the assessment, escalate an emergency, or (with a reason) send them straight to the doctor.
import React, { useRef, useState } from 'react';
import { ResultsWaiting } from '../../components/opd/ResultsWaiting';
import { Megaphone, Activity, ShieldAlert, ArrowRight, PauseCircle, PlayCircle, UserRound, Search, X } from 'lucide-react';
import { HmsMasterDetail, HmsListRow, HmsBadge, HmsButton, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsDetailFooter, HmsSection, HmsRow, HmsNotice, HmsEmpty, initialsOf, HmsTable, HmsCountChips, HmsStatusPill, HmsPatientStrip, stateOfTone, INPUT, PANEL } from '../../components/hms';
import { T } from '../../styles/tokens';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { maskPhone } from '../reception/stages';
import { TriageForm } from './NurseVitalsView';
import type { Draft } from './NurseVitalsView';
import { TRIAGE_STAGES, triageStageOf, rowActionOf, vitalsSummary } from './triageRules';
import type { TriageStage } from './triageRules';
import { patientJourneyService, SharedQueueToken } from '../../services/patientJourneyService';
import { opdActions } from '../../services/opdActions';
import { ReasonModal } from '../reception/ReceptionModals';
import { MONO, fmtWait, LONG_WAIT_MIN, tokenLabel, waitMinutes } from '../reception/receptionData';
import { NurseActions, NurseData, NURSE_ACTIVE, NEWS_BAND, bandOfScore, byTriageOrder, categoryOf, clock, isCalledToTriage, isEmergency, isInTriage, isReadyForDoctor, isToTriage, nurseStatusOf, toCollect, isResult, criticalOpen } from './nurseData';

export interface NurseQueueViewProps {
  data: NurseData;
  act: NurseActions;
  initialFilter?: string;
  initialSelect?: string;
}

const PILLS = ['totriage', 'intriage', 'ready', 'emergency', 'all'];
// new look: stage chips (old ?filter= values still land on the right stage)
const STAGE_OF: Record<string, TriageStage | 'all'> = { waiting: 'waiting', totriage: 'waiting', triage: 'triage', intriage: 'triage', ready: 'ready', all: 'all', emergency: 'all' };

export const NurseQueueView: React.FC<NurseQueueViewProps> = ({ data, act, initialFilter, initialSelect }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter && PILLS.includes(initialFilter) ? initialFilter : 'totriage');
  const [selected, setSelected] = useState<string | null>(initialSelect ? `t:${initialSelect}` : null);
  const [fastTrack, setFastTrack] = useState<SharedQueueToken | null>(null);
  const [emergency, setEmergency] = useState<SharedQueueToken | null>(null);
  const v2 = useUiPrefs().theme === 'v2';
  const [stage, setStage] = useState<TriageStage | 'all'>(() => (initialFilter && STAGE_OF[initialFilter]) || 'waiting');
  const [amend, setAmend] = useState<string | null>(null);
  const drafts = useRef(new Map<string, Draft>());
  const [unsaved, setUnsaved] = useState<string[]>([]);
  const onDirty = (id: string, dirty: boolean) => setUnsaved((prev) => (dirty ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((x) => x !== id)));
  const now = data.lastSync.getTime();

  const today = data.queue.filter(NURSE_ACTIVE);
  const match: Record<string, (t: SharedQueueToken) => boolean> = {
    totriage: isToTriage,
    intriage: isInTriage,
    ready: isReadyForDoctor,
    emergency: isEmergency,
    all: () => true,
  };
  const q = search.trim().toLowerCase();
  const list = today.filter((t) => match[pill](t) && (!q || [t.patient, t.uhid, t.doctor, String(t.token), t.phone].some((v) => (v || '').toLowerCase().includes(q)))).sort(byTriageOrder);

  const rows: HmsListRow[] = list.map((t) => {
    const s = nurseStatusOf(t);
    const w = waitMinutes(t, now);
    const band = bandOfScore(t.vitals?.news2);
    return {
      key: `t:${t.token}`,
      title: `${tokenLabel(t.token)} · ${t.patient}`,
      badge: isEmergency(t) && s.tone !== 'red' ? <HmsBadge tone="red">Emergency</HmsBadge> : <HmsBadge tone={s.tone}>{s.label}</HmsBadge>,
      sub: (
        <>
          <span style={MONO}>{t.uhid}</span> · {t.age ? `${t.age} y` : '—'} {t.gender ? t.gender[0] : ''} · {t.doctor.replace(/\s*\(.*\)$/, '')}
        </>
      ),
      metaLeft: isToTriage(t) ? <span style={{ color: (w ?? 0) > LONG_WAIT_MIN ? '#b45309' : undefined }}>Waiting {fmtWait(w)}</span> : t.priority && t.priority !== 'NORMAL' ? t.priority.toLowerCase() : t.type,
      metaRight: band ? `NEWS2 ${t.vitals!.news2} · ${NEWS_BAND[band].label}` : t.vitals?.bp ? `BP ${t.vitals.bp}` : 'No vitals yet',
    };
  });

  const renderDetail = (key: string | null) => {
    const t = data.queue.find((x) => `t:${x.token}` === key);
    if (!t) return <HmsEmpty>{today.length ? 'Select a patient from the list.' : 'No patients in the OPD queue yet. Tokens issued at the front desk appear here.'}</HmsEmpty>;
    const s = nurseStatusOf(t);
    const w = waitMinutes(t, now);
    const cat = categoryOf(t.assessment?.triageCategory);
    const labs = data.labOrders.filter((o) => o.uhid === t.uhid && !o.cancelled);
    const prev = data.queue.filter((x) => x.uhid === t.uhid && x.id !== t.id && x.vitals?.bp).sort((a, b) => (b.vitals?.recordedAt || '').localeCompare(a.vitals?.recordedAt || ''))[0];
    const allergies = t.assessment?.allergies?.length ? t.assessment.allergies : t.allergies || [];
    const strip = (
      <HmsPatientStrip
        name={t.patient}
        chips={[tokenLabel(t.token), t.uhid, `${t.age ? `${t.age} y` : 'age —'} · ${t.gender ? String(t.gender).toLowerCase() : '—'}`]}
        status={unsaved.includes(t.id) ? { state: 'waiting', label: 'Unsaved' } : { state: isEmergency(t) ? 'danger' : stateOfTone(s.tone), label: isEmergency(t) && s.tone !== 'red' ? `${s.label} · emergency` : s.label }}
        meta={`${t.doctor.replace(/\s*\(.*\)$/, '')} · ${t.room}`}
      />
    );
    // new look: the triage form (vitals as a band) opens right here once triage has started
    const formOpen = v2 && (isInTriage(t) || amend === t.id || (initialFilter === 'triage' && String(t.token) === initialSelect && !isReadyForDoctor(t)));
    if (formOpen) {
      return (
        <>
          {strip}
          <TriageForm key={t.id} t={t} data={data} act={act} drafts={drafts} onDirty={onDirty} band onSent={() => { setAmend(null); setSelected(null); }} />
        </>
      );
    }
    return (
      <>
        {v2 ? strip : <HmsDetailHeader avatar={initialsOf(t.patient)} title={`${tokenLabel(t.token)} · ${t.patient}`} badge={<HmsBadge tone={s.tone}>{s.label}</HmsBadge>} subtitle={<><span style={MONO}>{t.uhid}</span> · {t.age ? `${t.age} y` : 'age —'} · {t.gender || '—'} · {t.doctor} · {t.room}</>} />}
        <HmsStatStrip
          items={[
            { label: 'Waited', value: fmtWait(w), note: t.time ? `Token at ${t.time}` : undefined, tone: (w ?? 0) > LONG_WAIT_MIN && isToTriage(t) ? 'amber' : 'default' },
            { label: 'Priority', value: (t.priority || 'NORMAL').toLowerCase(), tone: isEmergency(t) ? 'red' : t.priority === 'URGENT' ? 'amber' : 'default', note: cat ? cat.label : 'Not triaged' },
            { label: 'NEWS2', value: t.vitals?.news2 ?? '—', tone: t.vitals?.news2 !== undefined && t.vitals.news2 >= 5 ? 'red' : 'default', note: t.vitals?.recordedAt ? `at ${clock(t.vitals.recordedAt)}` : 'No vitals' },
            { label: 'Lab orders', value: labs.length, note: labs.some(toCollect) ? `${labs.filter(toCollect).length} to collect` : labs.some(criticalOpen) ? 'Critical result' : undefined, tone: labs.some(criticalOpen) ? 'red' : labs.some(toCollect) ? 'amber' : 'default' },
          ]}
        />
        <HmsDetailBody>
          <ResultsWaiting uhid={t.uhid} />
          {isEmergency(t) && <HmsNotice tone="red">Emergency — see before everyone else{t.triageNotes ? `: ${t.triageNotes.replace(/^EMERGENCY:\s*/, '')}` : '.'}</HmsNotice>}
          {isCalledToTriage(t) && <HmsNotice tone="blue">Called to the triage station. Start the assessment when the patient arrives.</HmsNotice>}
          {allergies.length > 0 && !allergies.includes('NKDA') && <HmsNotice tone="red">Allergies: {allergies.join(', ')}</HmsNotice>}
          <HmsSection title="Visit">
            <HmsRow label="Doctor" value={t.doctor} hint={t.room} />
            <HmsRow label="Visit type" value={t.type || '—'} />
            <HmsRow label="Phone" value={t.phone || '—'} />
            <HmsRow label="Desk fee" value={t.feePaid ? `Paid${t.paymentMode ? ` · ${t.paymentMode}` : ''}` : (t.totalFee || 0) > 0 ? 'Not paid yet' : '—'} last />
          </HmsSection>
          {t.vitals?.bp && (
            <HmsSection title="Vitals this visit">
              <HmsRow label="BP · pulse" value={`${t.vitals.bp} · ${t.vitals.pulse ?? '—'} bpm`} />
              <HmsRow label="SpO₂ · temp" value={`${t.vitals.spo2 ?? '—'}% · ${t.vitals.temp ?? '—'} °F`} />
              <HmsRow label="Chief complaint" value={t.assessment?.chiefComplaint || '—'} />
              <HmsRow label="Recorded by" value={t.vitals.recordedBy || t.assessment?.triagedBy || '—'} hint={clock(t.vitals.recordedAt || t.assessment?.triagedAt)} last />
            </HmsSection>
          )}
          {prev && (
            <HmsSection title="Last recorded vitals (earlier visit)">
              <HmsRow label="BP · pulse" value={`${prev.vitals!.bp} · ${prev.vitals!.pulse ?? '—'} bpm`} hint={prev.vitals!.recordedAt ? new Date(prev.vitals!.recordedAt).toLocaleDateString() : undefined} />
              <HmsRow label="Weight" value={prev.vitals!.weight ? `${prev.vitals!.weight} kg` : '—'} last />
            </HmsSection>
          )}
          {labs.length > 0 && (
            <HmsSection title="Lab">
              {labs.map((o, i) => (
                <HmsRow key={o.id} label={o.testName} value={toCollect(o) ? <HmsBadge tone="amber">To collect</HmsBadge> : isResult(o) ? <HmsBadge tone={o.isFlaggedCritical ? 'red' : o.isFlaggedAbnormal ? 'amber' : 'green'}>{o.isFlaggedCritical ? 'Critical' : o.isFlaggedAbnormal ? 'Abnormal' : 'Normal'}</HmsBadge> : <HmsBadge tone="blue">In lab</HmsBadge>} hint={o.orderNo} last={i === labs.length - 1} />
              ))}
            </HmsSection>
          )}
        </HmsDetailBody>
        <HmsDetailFooter>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px', width: '100%' }}>
            {(isToTriage(t) || isInTriage(t)) && (
              <div style={{ gridColumn: '1 / -1' }}>
              <HmsButton variant="primary" icon={Activity} block onClick={() => act.startTriage(t)}>
                {isInTriage(t) ? 'Continue assessment' : 'Start triage'}
              </HmsButton>
              </div>
            )}
            {isToTriage(t) && (
              <HmsButton icon={Megaphone} block onClick={() => act.callToTriage(t)}>
                Call to triage
              </HmsButton>
            )}
            {isReadyForDoctor(t) && (
              <HmsButton icon={Activity} block onClick={() => (v2 ? setAmend(t.id) : act.goTo('vitals', undefined, String(t.token)))}>
                Amend vitals
              </HmsButton>
            )}
            {!isReadyForDoctor(t) && (
              <HmsButton icon={ArrowRight} block onClick={() => setFastTrack(t)}>
                Send to doctor without triage
              </HmsButton>
            )}
            {t.status === 'HOLD' ? (
              <HmsButton icon={PlayCircle} block onClick={() => { void opdActions.resume(t).then((done) => { data.reload(); if (done) { act.notify(`${tokenLabel(t.token)} back in the triage queue`); } }); }}>
                Back to queue
              </HmsButton>
            ) : (
              isToTriage(t) && !isEmergency(t) && (
                <HmsButton icon={PauseCircle} block title="Patient stepped away (e.g. gone for X-ray or to the cashier)" onClick={() => { void opdActions.hold(t).then((done) => { data.reload(); if (done) { act.notify(`${tokenLabel(t.token)} on hold`); } }); }}>
                  Put on hold
                </HmsButton>
              )
            )}
            {!isEmergency(t) ? (
              <HmsButton variant="danger" icon={ShieldAlert} block onClick={() => setEmergency(t)}>
                Mark emergency
              </HmsButton>
            ) : (
              <HmsButton variant="danger" icon={UserRound} block onClick={() => act.codeBlue({ patientName: t.patient, uhid: t.uhid, age: t.age, gender: t.gender, token: t.token })}>
                Code Blue
              </HmsButton>
            )}
          </div>
        </HmsDetailFooter>
      </>
    );
  };

  const modals = (
    <>
      {fastTrack && (
        <ReasonModal
          title={`Send ${fastTrack.patient} to the doctor without triage?`}
          description="Vitals stay blank for the doctor. Record why triage was skipped."
          label="Reason"
          confirm="Send to doctor"
          options={['Doctor asked to see the patient directly', 'Follow-up visit — vitals not required', 'Patient too unwell to wait — doctor informed', 'Report review only']}
          onClose={() => setFastTrack(null)}
          onConfirm={(reason) => {
            const t = fastTrack;
            setFastTrack(null);
            void opdActions.skipTriage(t, reason).then((done) => { data.reload(); if (done) { act.notify(`${tokenLabel(t.token)} sent to ${t.doctor.replace(/\s*\(.*\)$/, '')}`); } });
          }}
        />
      )}
      {emergency && (
        <ReasonModal
          title={`Mark ${emergency.patient} as an emergency?`}
          description="The patient moves to the top of every queue and the doctor sees the reason."
          label="Why"
          confirm="Mark emergency"
          danger
          onClose={() => setEmergency(null)}
          onConfirm={(reason) => {
            const t = emergency;
            setEmergency(null);
            void opdActions.markEmergency(t, reason).then((done) => { data.reload(); if (done) { act.notify(`${tokenLabel(t.token)} marked as an emergency`); } });
          }}
        />
      )}
    </>
  );

  if (v2) {
    const v2rows = today
      .filter((t) => (stage === 'all' || triageStageOf(t) === stage) && (!q || [t.patient, t.uhid, t.doctor, String(t.token), tokenLabel(t.token), t.phone].some((v) => (v || '').toLowerCase().includes(q))))
      .sort(byTriageOrder);
    const chosen = data.queue.find((x) => `t:${x.token}` === selected);
    const wide = !!chosen && (isInTriage(chosen) || amend === chosen.id || (initialFilter === 'triage' && String(chosen.token) === initialSelect));
    const runRow = (t: SharedQueueToken) => {
      setSelected(`t:${t.token}`);
      if (isReadyForDoctor(t)) setAmend(t.id);
      else act.startTriage(t);
    };
    return (
      <>
        <div style={{ display: 'grid', gridTemplateColumns: selected ? `minmax(0, 1fr) ${wide ? 'minmax(480px, 600px)' : 'minmax(360px, 440px)'}` : 'minmax(0, 1fr)', gap: '16px', alignItems: 'start' }}>
          <section aria-label="Triage queue" style={{ ...PANEL, padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <HmsCountChips
                label="Filter by stage"
                value={stage}
                onChange={(k) => { setStage(k as TriageStage | 'all'); setSelected(null); setAmend(null); }}
                items={[...TRIAGE_STAGES.map((st) => ({ key: st.key, label: st.label, count: today.filter((t) => triageStageOf(t) === st.key).length, state: st.state })), { key: 'all', label: 'All', count: today.length }]}
              />
              <label style={{ position: 'relative', flex: '0 1 300px', minWidth: '200px' }}>
                <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: T['text-muted'] }} />
                <input data-hms-search value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, UHID, phone, token" aria-label="Search the triage queue" style={{ ...INPUT, paddingLeft: '36px' }} />
              </label>
            </div>
            <HmsTable<SharedQueueToken>
              caption="Today's triage queue"
              rows={v2rows}
              rowKey={(t) => `t:${t.token}`}
              selectedKey={selected}
              onRowClick={(t) => { setSelected(`t:${t.token}`); setAmend(null); }}
              empty={today.length ? 'Nobody at this stage.' : 'No patients in the OPD queue yet. Tokens issued at the front desk appear here.'}
              columns={[
                { key: 'no', header: 'No.', width: '72px', render: (t) => <span style={{ ...MONO, fontWeight: 700, color: isEmergency(t) ? T['st-danger-text'] : T['primary-strong'] }}>{tokenLabel(t.token)}</span> },
                { key: 'patient', header: 'Patient', render: (t) => (
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, color: T.text }}>{t.patient} <span style={{ fontWeight: 500, fontSize: T['fs-xs'], color: T['text-secondary'] }}>({t.gender ? String(t.gender).charAt(0).toUpperCase() : '—'} · {t.age ? `${t.age} y` : 'age —'})</span></div>
                    <div style={{ ...MONO, fontSize: T['fs-xs'], color: T['text-muted'] }}>{maskPhone(t.phone)}</div>
                  </div>
                ) },
                { key: 'uhid', header: 'UHID', mono: true, width: '130px', render: (t) => t.uhid },
                { key: 'doctor', header: 'Doctor', render: (t) => <div><div>{t.doctor.replace(/\s*\(.*\)$/, '')}</div><div style={{ fontSize: T['fs-xs'], color: T['text-muted'] }}>{t.room}</div></div> },
                { key: 'stage', header: 'Stage', width: '170px', render: (t) => {
                  const sg = triageStageOf(t);
                  const st = TRIAGE_STAGES.find((x) => x.key === sg);
                  const w = waitMinutes(t, now);
                  const long = sg === 'waiting' && w !== null && w > LONG_WAIT_MIN;
                  if (isEmergency(t) && sg !== 'ready') return <HmsStatusPill state="danger" label={sg === 'waiting' && w !== null ? `Emergency · ${fmtWait(w)}` : 'Emergency'} />;
                  if (isCalledToTriage(t)) return <HmsStatusPill state="new" label="Called" />;
                  return st ? <HmsStatusPill state={long ? 'danger' : st.state} label={sg === 'waiting' && w !== null ? `${st.label} · ${fmtWait(w)}` : st.label} /> : null;
                } },
                { key: 'vitals', header: 'Vitals', render: (t) => {
                  const line = vitalsSummary(t);
                  const b = bandOfScore(t.vitals?.news2);
                  return line ? <span style={{ ...MONO, fontSize: T['fs-sm'], color: b === 'HIGH' ? T['st-danger-text'] : b === 'MEDIUM' ? T['st-waiting-text'] : T.text }}>{line}</span> : <span style={{ color: T['text-muted'] }}>—</span>;
                } },
                { key: 'act', header: '', width: '112px', align: 'right', render: (t) => {
                  const a = rowActionOf(t);
                  return a ? <HmsButton size="sm" variant={a.primary ? 'primary' : 'secondary'} onClick={(e) => { e.stopPropagation(); runRow(t); }}>{a.label}</HmsButton> : null;
                } },
              ]}
            />
          </section>
          {selected && (
            <aside aria-label="Patient panel" style={{ ...PANEL, position: 'sticky', top: '16px', maxHeight: 'calc(100vh - 120px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '6px 6px 0' }}>
                <HmsButton size="sm" variant="ghost" icon={X} aria-label="Close patient panel" onClick={() => { setSelected(null); setAmend(null); }}>Close</HmsButton>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflowY: 'auto' }}>{renderDetail(selected)}</div>
            </aside>
          )}
        </div>
        {modals}
      </>
    );
  }

  return (
    <>
      <HmsMasterDetail
        listId="nurse-queue"
        title="Triage queue"
        description="Today's OPD tokens from the front desk. Emergencies and priority patients come first."
        total={today.length}
        rows={rows}
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search name, UHID, token, doctor or phone"
        pills={[
          { key: 'totriage', label: 'To triage', count: today.filter(isToTriage).length, tone: today.some((t) => isToTriage(t) && (waitMinutes(t, now) ?? 0) > LONG_WAIT_MIN) ? 'amber' : undefined },
          { key: 'intriage', label: 'In triage', count: today.filter(isInTriage).length },
          { key: 'ready', label: 'Ready for doctor', count: today.filter(isReadyForDoctor).length },
          { key: 'emergency', label: 'Emergency', count: today.filter(isEmergency).length, tone: 'red' },
          { key: 'all', label: 'All', count: today.length },
        ]}
        activePill={pill}
        onPill={(k) => {
          setPill(k);
          setSelected(null);
        }}
        selectedKey={selected}
        onSelect={setSelected}
        onPrimary={(k) => {
          const t = data.queue.find((x) => `t:${x.token}` === k);
          if (t && (isToTriage(t) || isInTriage(t))) act.startTriage(t);
        }}
        primaryLabel="start triage"
        detailLabel="Patient"
        emptyText="Nobody matches this search or filter."
        renderDetail={renderDetail}
      />
      {modals}
    </>
  );
};
