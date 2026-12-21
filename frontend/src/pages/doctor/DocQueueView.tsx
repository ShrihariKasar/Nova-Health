// Doctor — today's queue. Emergencies, triaged and "back with reports" patients first, each with the nurse's vitals,
// triage category and early warning score at a glance. Call the patient in, or open the consultation.
import React, { useState } from 'react';
import { Megaphone, Stethoscope, Play, Search, Printer } from 'lucide-react';
import { HmsMasterDetail, HmsListRow, HmsBadge, HmsButton, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsDetailFooter, HmsSection, HmsRow, HmsNotice, HmsEmpty, initialsOf, HmsCountChips, HmsStatusPill, PANEL, INPUT } from '../../components/hms';
import { T } from '../../styles/tokens';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { vitalsSummary } from '../nurse/triageRules';
import { printRx, rxFor } from '../assistant/assistantData';
import { CONSULT_STAGES, ConsultStage, byConsultOrder, cardActionOf, consultStageOf, reportsBack } from './consultRules';
import { patientJourneyService, SharedQueueToken } from '../../services/patientJourneyService';
import { MONO, fmtWait, LONG_WAIT_MIN, tokenLabel, waitMinutes } from '../reception/receptionData';
import { NEWS_BAND, bandOfScore, categoryOf, clock } from '../nurse/nurseData';
import { byChamberOrder, chamberStatus, isCalledIn, isEmergencyTok, isInChamber, isSeen, isWaitingForDoctor } from '../assistant/assistantData';
import { DoctorActions, DoctorData } from './doctorData';

export interface DocQueueViewProps {
  data: DoctorData;
  act: DoctorActions;
  initialFilter?: string;
}

const PILLS = ['all', 'room', 'waiting', 'reports', 'seen'];

export const DocQueueView: React.FC<DocQueueViewProps> = ({ data, act, initialFilter }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter && PILLS.includes(initialFilter) ? initialFilter : 'waiting');
  const [selected, setSelected] = useState<string | null>(null);
  const now = data.lastSync.getTime();
  const v2 = useUiPrefs().theme === 'v2';
  const [stage, setStage] = useState<ConsultStage | 'all'>(initialFilter === 'seen' ? 'done' : 'waiting');

  const pendingFor = (t: SharedQueueToken) => data.labOrders.filter((o) => o.uhid === t.uhid && !o.cancelled && o.stage !== 'REPORT_GENERATED').length;
  const sentForTests = (t: SharedQueueToken) => !!t.chamberHold?.startsWith('Sent for');
  const backWithReports = (t: SharedQueueToken) => sentForTests(t) && pendingFor(t) === 0;
  const all = data.mine.filter((t) => t.status !== 'CANCELLED');
  const waitingish = (t: SharedQueueToken) => isWaitingForDoctor(t) || sentForTests(t);
  const match: Record<string, (t: SharedQueueToken) => boolean> = {
    waiting: waitingish,
    reports: sentForTests,
    room: (t) => isInChamber(t) || isCalledIn(t),
    seen: isSeen,
    all: () => true,
  };
  const rankBack = (t: SharedQueueToken) => (backWithReports(t) ? 0 : sentForTests(t) ? 2 : 1);
  const q = search.trim().toLowerCase();
  const list = all.filter((t) => match[pill](t) && (!q || [t.patient, t.uhid, String(t.token)].some((v) => (v || '').toLowerCase().includes(q)))).sort((a, b) => (isEmergencyTok(a) === isEmergencyTok(b) ? rankBack(a) - rankBack(b) || byChamberOrder(a, b) : isEmergencyTok(a) ? -1 : 1));
  const status = (t: SharedQueueToken) => (backWithReports(t) ? { label: 'Reports back', tone: 'green' as const } : sentForTests(t) ? { label: 'At tests', tone: 'gray' as const } : chamberStatus(t));
  const rows: HmsListRow[] = list.map((t) => {
    const s = status(t);
    const band = bandOfScore(t.vitals?.news2);
    return {
      key: `t:${t.token}`,
      title: `${tokenLabel(t.token)} · ${t.patient}`,
      badge: <HmsBadge tone={s.tone}>{s.label}</HmsBadge>,
      sub: <><span style={MONO}>{t.uhid}</span> · {t.age ? `${t.age} y` : '—'} {t.gender ? t.gender[0] : ''} · {t.assessment?.chiefComplaint || t.type || 'Visit'}</>,
      metaLeft: isSeen(t) ? `Seen ${t.checkoutTime || ''}` : <span style={{ color: (waitMinutes(t, now) ?? 0) > LONG_WAIT_MIN ? '#b45309' : undefined }}>Waiting {fmtWait(waitMinutes(t, now))}</span>,
      metaRight: band ? `NEWS2 ${t.vitals!.news2} · ${categoryOf(t.assessment?.triageCategory)?.label || NEWS_BAND[band].label}` : categoryOf(t.assessment?.triageCategory)?.label || (t.vitals?.bp ? `BP ${t.vitals.bp}` : 'No vitals'),
    };
  });

  const renderDetail = (key: string | null) => {
    const t = data.mine.find((x) => `t:${x.token}` === key);
    if (!t) return <HmsEmpty>{all.length ? 'Select a patient from the list.' : 'No patients for you yet today. Tokens issued at the front desk appear here.'}</HmsEmpty>;
    const s = status(t);
    const band = bandOfScore(t.vitals?.news2);
    const allergies = (t.assessment?.allergies?.length ? t.assessment.allergies : t.allergies) || [];
    const busy = data.mine.find((x) => x.id !== t.id && (isInChamber(x) || isCalledIn(x)));
    const draft = patientJourneyService.getConsultDraft(t.id);
    const results = data.labOrders.filter((o) => o.uhid === t.uhid && o.stage === 'REPORT_GENERATED');
    return (
      <>
        <HmsDetailHeader avatar={initialsOf(t.patient)} title={`${tokenLabel(t.token)} · ${t.patient}`} badge={<HmsBadge tone={s.tone}>{s.label}</HmsBadge>} subtitle={<><span style={MONO}>{t.uhid}</span> · {t.age ? `${t.age} y` : 'age —'} · {t.gender || '—'} · {t.type || 'Visit'}</>} />
        <HmsStatStrip
          items={[
            { label: 'Waited', value: fmtWait(waitMinutes(t, now)), tone: (waitMinutes(t, now) ?? 0) > LONG_WAIT_MIN && !isSeen(t) ? 'amber' : 'default' },
            { label: 'Triage', value: categoryOf(t.assessment?.triageCategory)?.label || '—', tone: isEmergencyTok(t) ? 'red' : 'default', note: t.assessment?.triagedBy },
            { label: 'NEWS2', value: t.vitals?.news2 ?? '—', tone: band === 'HIGH' ? 'red' : band === 'MEDIUM' || band === 'LOW_MEDIUM' ? 'amber' : 'default', note: t.vitals?.recordedAt ? clock(t.vitals.recordedAt) : 'No vitals' },
            { label: 'Lab', value: `${results.length} ready`, note: pendingFor(t) ? `${pendingFor(t)} pending` : undefined },
          ]}
        />
        <HmsDetailBody>
          {isEmergencyTok(t) && <HmsNotice tone="red">Emergency{t.triageNotes?.startsWith('EMERGENCY') ? ` — ${t.triageNotes.replace(/^EMERGENCY:\s*/, '')}` : ''}.</HmsNotice>}
          {t.chamberHold && <HmsNotice tone={backWithReports(t) ? 'green' : 'blue'}>{backWithReports(t) ? 'All reports are back — ready for review.' : t.chamberHold}</HmsNotice>}
          {allergies.length > 0 && !allergies.includes('NKDA') && <HmsNotice tone="red">Allergies: {allergies.join(', ')}</HmsNotice>}
          {draft && <HmsNotice tone="blue">A consultation draft is saved for this patient.</HmsNotice>}
          <HmsSection title="Nurse's assessment">
            <HmsRow label="Complaint" value={t.assessment?.chiefComplaint || '—'} />
            <HmsRow label="BP · pulse" value={t.vitals?.bp ? `${t.vitals.bp} · ${t.vitals.pulse ?? '—'} bpm` : '—'} />
            <HmsRow label="SpO₂ · temp" value={t.vitals?.bp ? `${t.vitals.spo2 ?? '—'}% · ${t.vitals.temp ?? '—'} °F` : '—'} />
            <HmsRow label="Pain" value={t.assessment?.painScale !== undefined ? `${t.assessment.painScale}/10` : '—'} />
            <HmsRow label="Note" value={t.assessment?.nurseNotes || (t.triageNotes && !t.triageNotes.startsWith('EMERGENCY') ? t.triageNotes : '—')} last />
          </HmsSection>
        </HmsDetailBody>
        {!isSeen(t) && (
          <HmsDetailFooter>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px', width: '100%' }}>
              <div style={{ gridColumn: '1 / -1' }}>
                <HmsButton variant="primary" icon={Stethoscope} block onClick={() => (isInChamber(t) ? act.goTo('consult', undefined, String(t.token)) : act.startConsult(t))} disabled={!!busy && !isInChamber(t) && !isCalledIn(t)} title={busy && !isInChamber(t) && !isCalledIn(t) ? `Finish with ${busy.patient} first` : undefined}>
                  {isInChamber(t) ? 'Open consultation' : draft ? 'Resume consultation' : 'Consult'}
                </HmsButton>
              </div>
              {(isWaitingForDoctor(t) || sentForTests(t)) && (
                <div style={{ gridColumn: '1 / -1' }}><HmsButton icon={Megaphone} block disabled={!!busy} title={busy ? `${busy.patient} is in the room` : undefined} onClick={() => act.callIn(t)}>
                  Call in
                </HmsButton></div>
              )}
              {isCalledIn(t) && (
                <div style={{ gridColumn: '1 / -1' }}><HmsButton icon={Play} block onClick={() => act.startConsult(t)}>
                  Patient is here — start
                </HmsButton></div>
              )}
            </div>
          </HmsDetailFooter>
        )}
      </>
    );
  };

  if (v2) {
    const today = all.filter((t) => consultStageOf(t));
    const shown = today.filter((t) => (stage === 'all' || consultStageOf(t) === stage) && (!q || [t.patient, t.uhid, String(t.token), tokenLabel(t.token)].some((v) => (v || '').toLowerCase().includes(q)))).sort(byConsultOrder(data.labOrders));
    const busyNow = data.mine.find((x) => isInChamber(x) || isCalledIn(x));
    const run = (t: SharedQueueToken) => {
      const a = cardActionOf(t, data.labOrders);
      if (a.label === 'Print prescription') {
        const rx = rxFor(t, data.prescriptions);
        if (!rx) return act.notify('No prescription was issued for this visit', 'error');
        if (!printRx(rx)) act.notify('Allow pop-ups to print', 'error');
      } else if (a.label === 'Open notes' || (a.label === 'Open' && isInChamber(t))) act.goTo('consult', undefined, String(t.token));
      else act.startConsult(t);
    };
    const card = (t: SharedQueueToken) => {
      const sg = consultStageOf(t);
      const st = CONSULT_STAGES.find((x) => x.key === sg)!;
      const a = cardActionOf(t, data.labOrders);
      const w = waitMinutes(t, now);
      const long = sg === 'waiting' && w !== null && w > LONG_WAIT_MIN;
      const line = vitalsSummary(t);
      const band = bandOfScore(t.vitals?.news2);
      const blocked = (a.label === 'Start' || a.label === 'Review') && !!busyNow && busyNow.id !== t.id;
      const draft = sg !== 'done' && !!patientJourneyService.getConsultDraft(t.id);
      // F18 (15 Dec 2026): the assistant sent the draft to the doctor to sign
      const ready = sg !== 'done' && !!t.readyForSign;
      const flag = isEmergencyTok(t) && sg !== 'done' ? { state: 'danger' as const, label: 'Emergency' }
        : reportsBack(t, data.labOrders) ? { state: 'done' as const, label: 'Reports back' }
        : isCalledIn(t) ? { state: 'new' as const, label: 'Called in' }
        : sg === 'waiting' && t.chamberHold ? { state: 'neutral' as const, label: 'On hold' } : null;
      return (
        <li key={t.id} style={{ ...PANEL, padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0, borderColor: isEmergencyTok(t) && sg !== 'done' ? T['st-danger-text'] : undefined }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <span style={{ ...MONO, fontWeight: 700, color: isEmergencyTok(t) ? T['st-danger-text'] : T['primary-strong'] }}>{tokenLabel(t.token)}</span>
            <HmsStatusPill state={long ? 'danger' : st.state} label={sg === 'waiting' && w !== null ? `${st.label} · ${fmtWait(w)}` : sg === 'done' && t.checkoutTime ? `Done · ${t.checkoutTime}` : st.label} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: T['fs-md'], color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.patient}</div>
            <div style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>{t.age ? `${t.age} y` : 'age —'} {t.gender ? String(t.gender).charAt(0).toUpperCase() : ''} · <span style={MONO}>{t.uhid}</span></div>
          </div>
          <div style={{ fontSize: T['fs-sm'], color: T.text, minHeight: '20px' }}>{t.assessment?.chiefComplaint || t.type || 'Visit'}</div>
          <div style={{ ...MONO, fontSize: T['fs-xs'], color: band === 'HIGH' ? T['st-danger-text'] : band === 'MEDIUM' ? T['st-waiting-text'] : T['text-secondary'] }}>{line || 'No vitals'}{categoryOf(t.assessment?.triageCategory) ? ` · ${categoryOf(t.assessment?.triageCategory)!.label}` : ''}</div>
          {(flag || draft || ready) && (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {flag && <HmsStatusPill state={flag.state} label={flag.label} />}
              {ready ? <HmsStatusPill state="waiting" label={`Ready to sign · ${t.readyForSign!.by}`} /> : draft && <HmsStatusPill state="neutral" label="Draft saved" />}
            </div>
          )}
          <HmsButton size="sm" variant={a.primary ? 'primary' : 'secondary'} icon={a.label === 'Print prescription' ? Printer : Stethoscope} block disabled={blocked} title={blocked && busyNow ? `Finish with ${busyNow.patient} first` : undefined} onClick={() => run(t)}>
            {a.label === 'Start' && draft ? 'Resume' : a.label}
          </HmsButton>
        </li>
      );
    };
    return (
      <section aria-label="Today's patients" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <HmsCountChips
            label="Filter by stage"
            value={stage}
            onChange={(k) => setStage(k as ConsultStage | 'all')}
            items={[...CONSULT_STAGES.map((x) => ({ key: x.key, label: x.label, count: today.filter((t) => consultStageOf(t) === x.key).length, state: x.state })), { key: 'all', label: 'All', count: today.length }]}
          />
          <label style={{ position: 'relative', flex: '0 1 300px', minWidth: '200px' }}>
            <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: T['text-muted'] }} />
            <input data-hms-search value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, UHID or token" aria-label="Search today's patients" style={{ ...INPUT, paddingLeft: '36px' }} />
          </label>
        </div>
        {shown.length ? (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>{shown.map(card)}</ul>
        ) : (
          <div style={{ ...PANEL, padding: '32px' }}><HmsEmpty>{today.length ? 'Nobody at this stage.' : 'No patients for you yet today. Tokens issued at the front desk appear here.'}</HmsEmpty></div>
        )}
      </section>
    );
  }

  return (
    <HmsMasterDetail
      listId="doc-queue"
      title="Today's queue"
      description="Your patients today. Emergencies, triaged and back-with-reports patients first."
      total={all.length}
      rows={rows}
      search={search}
      onSearch={setSearch}
      searchPlaceholder="Search name, UHID or token"
      pills={[
        { key: 'all', label: 'All', count: all.length },
        { key: 'room', label: 'In room', count: all.filter(match.room).length },
        { key: 'waiting', label: 'Waiting', count: all.filter(waitingish).length, tone: all.some((t) => waitingish(t) && isEmergencyTok(t)) ? 'red' : undefined },
        { key: 'reports', label: 'Sent for tests', count: all.filter(sentForTests).length },
        { key: 'seen', label: 'Seen', count: all.filter(isSeen).length },
      ]}
      activePill={pill}
      onPill={(k) => {
        setPill(k);
        setSelected(null);
      }}
      selectedKey={selected}
      onSelect={setSelected}
      onPrimary={(k) => {
        const t = data.mine.find((x) => `t:${x.token}` === k);
        if (!t || isSeen(t)) return;
        if (isInChamber(t)) act.goTo('consult', undefined, String(t.token));
        else if (!data.mine.some((x) => x.id !== t.id && (isInChamber(x) || isCalledIn(x)))) act.startConsult(t);
      }}
      primaryLabel="consult"
      detailLabel="Patient"
      emptyText="Nobody matches this search or filter."
      renderDetail={renderDetail}
    />
  );
};

