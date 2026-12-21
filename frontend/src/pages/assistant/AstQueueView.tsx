// Chamber desk — the doctor's queue. Emergency and triaged patients first, each with a readiness bar worked out from
// the record (vitals, allergies, fee, pending reports). Call the patient in, seat them with the doctor, hold or mark
// a no-show, record basic vitals the nurse missed, and attach the reports they brought.
import React, { useState } from 'react';
import { ResultsWaiting } from '../../components/opd/ResultsWaiting';
import { Megaphone, UserCheck, PauseCircle, PlayCircle, UserX, Activity, FileUp, Check, X, Search, PenLine } from 'lucide-react';
import { HmsMasterDetail, HmsListRow, HmsBadge, HmsButton, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsDetailFooter, HmsSection, HmsRow, HmsNotice, HmsEmpty, initialsOf, HmsPatientStrip, HmsStatusPill, HmsSubTabs, stateOfTone, PANEL, INPUT } from '../../components/hms';
import { T } from '../../styles/tokens';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { sameDoctor } from '../reception/receptionData';
import { patientJourneyService, SharedQueueToken } from '../../services/patientJourneyService';
import { opdActions } from '../../services/opdActions';
import { usePatientPrescriptions } from '../../services/usePatientPrescriptions';
import { ReasonModal } from '../reception/ReceptionModals';
import { MONO, fmtWait, LONG_WAIT_MIN, tokenLabel, waitMinutes } from '../reception/receptionData';
import { categoryOf } from '../nurse/nurseData';
import { bandOfScore, NEWS_BAND } from '../nurse/triageRules';
import { formatTime } from '../../lib/format';
import { BasicVitalsModal } from './AssistantModals';
import { AssistantActions, AssistantData, byChamberOrder, chamberStatus, isCalledIn, isEmergencyTok, isInChamber, isOnHold, isReady, isSeen, isWaitingForDoctor, readiness, readyPct, CHAMBER_STAGES, chamberStageOf, vitalTiles } from './assistantData';
import type { VitalTone } from './assistantData';

export interface AstQueueViewProps {
  data: AssistantData;
  act: AssistantActions;
  initialFilter?: string;
  initialSelect?: string;
}

const PILLS = ['all', 'chamber', 'waiting', 'hold', 'seen'];
// F17: a vital outside the NEWS2 range is amber (1–2 points) or red (3 points); a normal one stays plain
const VITAL_TONE: Record<VitalTone, { bg: string; border: string; text: string; note?: string }> = {
  normal: { bg: T['surface-subtle'], border: T['border-card'], text: T['text-strong'] },
  amber: { bg: T['st-waiting-bg'], border: T['st-waiting-border'], text: T['st-waiting-text'], note: 'Outside the normal range' },
  red: { bg: T['st-danger-bg'], border: T['st-danger-border'], text: T['st-danger-text'], note: 'Far outside the normal range' },
};

export const AstQueueView: React.FC<AstQueueViewProps> = ({ data, act, initialFilter, initialSelect }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter && PILLS.includes(initialFilter) ? initialFilter : 'waiting');
  const [selected, setSelected] = useState<string | null>(initialSelect ? `t:${initialSelect}` : null);
  // the selected patient's prescriptions from every day, from the server (Job A Task 6)
  const selectedUhid = data.mine.find((x) => `t:${x.token}` === selected)?.uhid;
  const rxHistory = usePatientPrescriptions(selectedUhid, data.prescriptions);
  const [hold, setHold] = useState<SharedQueueToken | null>(null);
  const [noShow, setNoShow] = useState<SharedQueueToken | null>(null);
  const [vitals, setVitals] = useState<SharedQueueToken | null>(null);
  const now = data.lastSync.getTime();
  const v2 = useUiPrefs().theme === 'v2';

  const all = data.mine.filter((t) => t.status !== 'CANCELLED');
  const match: Record<string, (t: SharedQueueToken) => boolean> = {
    waiting: isWaitingForDoctor,
    chamber: (t) => isInChamber(t) || isCalledIn(t),
    hold: isOnHold,
    seen: isSeen,
    all: () => true,
  };
  const q = search.trim().toLowerCase();
  const list = all.filter((t) => match[pill](t) && (!q || [t.patient, t.uhid, String(t.token), t.phone].some((v) => (v || '').toLowerCase().includes(q)))).sort(byChamberOrder);
  const rows: HmsListRow[] = list.map((t) => {
    const s = chamberStatus(t);
    const r = readiness(t, data.labOrders);
    const pct = readyPct(r);
    return {
      key: `t:${t.token}`,
      title: `${tokenLabel(t.token)} · ${t.patient}`,
      badge: <HmsBadge tone={s.tone}>{s.label}</HmsBadge>,
      sub: <><span style={MONO}>{t.uhid}</span> · {t.age ? `${t.age} y` : '—'} {t.gender ? t.gender[0] : ''} · {t.type || 'Visit'}</>,
      metaLeft: isWaitingForDoctor(t) ? <span style={{ color: (waitMinutes(t, now) ?? 0) > LONG_WAIT_MIN ? '#b45309' : undefined }}>Waiting {fmtWait(waitMinutes(t, now))}</span> : t.checkoutTime ? `Seen ${t.checkoutTime}` : s.label,
      metaRight: categoryOf(t.assessment?.triageCategory)?.label || (t.vitals?.bp ? `BP ${t.vitals.bp}` : undefined),
      progress: isWaitingForDoctor(t) || isOnHold(t) ? { pct, doneLabel: 'Ready for the doctor', tone: pct < 50 ? 'amber' : 'blue' } : undefined,
    };
  });

  const renderDetail = (key: string | null) => {
    if (!data.doctor) return <HmsEmpty>Choose the doctor you are assisting (top bar) to see their queue.</HmsEmpty>;
    const t = data.mine.find((x) => `t:${x.token}` === key);
    if (!t) return <HmsEmpty>{all.length ? 'Select a patient from the list.' : `No tokens for ${data.doctor.name} yet. Patients appear here as the front desk issues tokens.`}</HmsEmpty>;
    const s = chamberStatus(t);
    const r = readiness(t, data.labOrders);
    const docs = data.documents.filter((d) => d.uhid === t.uhid);
    const lastRx = t.uhid === selectedUhid ? rxHistory.list[0] : undefined;
    const busy = data.mine.find((x) => x.id !== t.id && (isInChamber(x) || isCalledIn(x)));
    return (
      <>
        {v2 ? (
          <HmsPatientStrip name={t.patient} chips={[tokenLabel(t.token), t.uhid, `${t.age ? `${t.age} y` : 'age —'} · ${t.gender || '—'}`]} status={{ state: stateOfTone(s.tone), label: s.label }} />
        ) : (
          <HmsDetailHeader avatar={initialsOf(t.patient)} title={`${tokenLabel(t.token)} · ${t.patient}`} badge={<HmsBadge tone={s.tone}>{s.label}</HmsBadge>} subtitle={<><span style={MONO}>{t.uhid}</span> · {t.age ? `${t.age} y` : 'age —'} · {t.gender || '—'} · {t.phone || 'no phone'}</>} />
        )}
        {v2 ? (
          <p aria-label="Visit summary" style={{ margin: 0, padding: `${T['sp-2']} ${T['sp-5']}`, fontSize: T['fs-sm'], color: T['text-secondary'], borderBottom: `1px solid ${T.divider}` }}>
            Waited <strong style={{ color: (waitMinutes(t, now) ?? 0) > LONG_WAIT_MIN && isWaitingForDoctor(t) ? T['st-waiting-text'] : T['text-strong'] }}>{fmtWait(waitMinutes(t, now))}</strong>
            {' · '}<span style={{ color: isEmergencyTok(t) ? T['st-danger-text'] : T['text-strong'], fontWeight: 600, textTransform: 'capitalize' }}>{(t.priority || 'NORMAL').toLowerCase()}</span> priority
            {categoryOf(t.assessment?.triageCategory) ? ` · ${categoryOf(t.assessment?.triageCategory)?.label}` : ''}
            {t.time ? ` · Token ${t.time}` : ''}
          </p>
        ) : (
        <HmsStatStrip
          items={[
            { label: 'Waited', value: fmtWait(waitMinutes(t, now)), note: t.time ? `Token at ${t.time}` : undefined, tone: (waitMinutes(t, now) ?? 0) > LONG_WAIT_MIN && isWaitingForDoctor(t) ? 'amber' : 'default' },
            { label: 'Priority', value: (t.priority || 'NORMAL').toLowerCase(), note: categoryOf(t.assessment?.triageCategory)?.label || 'Not triaged', tone: isEmergencyTok(t) ? 'red' : t.priority === 'URGENT' ? 'amber' : 'default' },
            { label: 'Ready', value: `${r.filter((i) => i.ok).length}/${r.length}`, tone: r.every((i) => i.ok) ? 'green' : 'amber', note: r.every((i) => i.ok) ? 'All set' : r.find((i) => !i.ok)?.label },
            { label: 'Outside reports', value: docs.length, note: docs.some((d) => !d.shownToDoctorAt) ? 'Not shown yet' : undefined },
          ]}
        />
        )}
        <HmsDetailBody>
          <ResultsWaiting uhid={t.uhid} />
          {isEmergencyTok(t) && <HmsNotice tone="red">Emergency — send in next{t.triageNotes ? `: ${t.triageNotes.replace(/^EMERGENCY:\s*/, '')}` : ''}.</HmsNotice>}
          {t.chamberHold && <HmsNotice tone="amber">On hold: {t.chamberHold}</HmsNotice>}
          {busy && isWaitingForDoctor(t) && <HmsNotice tone="blue">{tokenLabel(busy.token)} {busy.patient} is {isInChamber(busy) ? 'with the doctor' : 'being called in'}.</HmsNotice>}
          {v2 ? (() => {
            // F17 (15 Dec 2026): every recorded vital in its own tile, coloured by the NEWS2 limits, before the checklist
            const vs = vitalTiles(t.vitals);
            const band = bandOfScore(t.vitals?.news2);
            const who = [t.vitals?.recordedBy, t.vitals?.recordedAt ? formatTime(t.vitals.recordedAt) : ''].filter(Boolean).join(' · ');
            const done = r.filter((i) => i.ok);
            const missing = r.filter((i) => !i.ok);
            return (
              <>
                <HmsSection
                  title="Vitals"
                  padded
                  right={vs.length ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: T['fs-xs'], color: T['text-secondary'] }}>
                      {who}
                      {band && <HmsBadge tone={NEWS_BAND[band].tone} title={NEWS_BAND[band].action}>NEWS2 {t.vitals?.news2}</HmsBadge>}
                    </span>
                  ) : undefined}
                >
                  {vs.length ? (
                    <div aria-label="Vitals" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: '8px' }}>
                      {vs.map((v) => {
                        const c = VITAL_TONE[v.tone];
                        return (
                          <div key={v.key} title={c.note} style={{ position: 'relative', background: c.bg, border: `1px solid ${c.border}`, borderRadius: T['r-md'], padding: '8px 10px', minWidth: 0 }}>
                            <div style={{ fontSize: T['fs-xs'], color: T['text-secondary'], fontWeight: 600 }}>{v.label}</div>
                            <div style={{ marginTop: '2px', color: c.text, fontWeight: 700, fontSize: '18px', lineHeight: 1.2, overflowWrap: 'anywhere' }}>
                              {v.value}
                              {v.unit && <span style={{ marginLeft: '3px', fontSize: T['fs-xs'], fontWeight: 600, color: v.tone === 'normal' ? T['text-secondary'] : c.text }}>{v.unit}</span>}
                            </div>
                            {c.note && <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{c.note}</span>}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p aria-label="Vitals" style={{ margin: 0, fontSize: T['fs-sm'], color: T['text-secondary'] }}>Not recorded yet. The nurse records them at triage, or use Record basic vitals below.</p>
                  )}
                </HmsSection>
                <HmsSection title="Ready for the doctor" right={<HmsBadge tone={missing.length ? 'amber' : 'green'}>{done.length} of {r.length}</HmsBadge>}>
                  {done.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', padding: '10px 14px', borderBottom: missing.length ? `1px solid ${T.divider}` : undefined }}>
                      {done.map((i) => (
                        <span key={i.key} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: T['fs-sm'], color: T['text-strong'] }}>
                          <Check size={15} color={T['st-done-solid']} aria-label="Done" />
                          {i.key === 'vitals' || i.key === 'labs' ? i.label : `${i.label}: ${i.hint}`}
                        </span>
                      ))}
                    </div>
                  )}
                  {missing.map((i, n) => (
                    <HmsRow
                      key={i.key}
                      label={<span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}><X size={16} color={T['st-danger-solid']} aria-label="Missing" />{i.label}</span>}
                      value={i.hint}
                      last={n === missing.length - 1}
                    />
                  ))}
                </HmsSection>
              </>
            );
          })() : (
            <HmsSection title="Ready for the doctor">
              {r.map((i, n) => (
                <HmsRow
                  key={i.key}
                  label={<span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>{i.ok ? <Check size={16} color="#16a34a" aria-label="Done" /> : <X size={16} color="#dc2626" aria-label="Missing" />}{i.label}</span>}
                  value={i.hint}
                  last={n === r.length - 1}
                />
              ))}
            </HmsSection>
          )}
          {docs.length > 0 && (
            <HmsSection title="Outside reports on file">
              {docs.map((d, n) => (
                <HmsRow key={d.id} label={d.title} hint={`${d.source} · ${d.reportDate}`} value={d.shownToDoctorAt ? <HmsBadge tone="green">Shown</HmsBadge> : <HmsBadge tone="amber">To show</HmsBadge>} last={n === docs.length - 1} />
              ))}
            </HmsSection>
          )}
          <HmsSection title="Visit">
            <HmsRow label="Visit type" value={t.type || '—'} />
            <HmsRow label="Complaint (nurse)" value={t.assessment?.chiefComplaint || '—'} />
            <HmsRow label="Last prescription" value={lastRx ? `${lastRx.prescriptionNo} · ${lastRx.date}` : rxHistory.failed ? 'Could not load from the hospital server' : rxHistory.loading ? 'Loading…' : 'First visit on record'} hint={lastRx?.doctorName} last />
          </HmsSection>
        </HmsDetailBody>
        <HmsDetailFooter>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px', width: '100%' }}>
            {/* F18 (15 Dec 2026): the assistant writes the consultation; the doctor signs and closes it */}
            {v2 && !isSeen(t) && (isInChamber(t) || !!t.draftAt) && (
              <div style={{ gridColumn: '1 / -1' }}>
                <HmsButton variant={isInChamber(t) ? 'primary' : 'secondary'} icon={PenLine} block onClick={() => act.goTo('consult', undefined, String(t.token))}>
                  Write consultation
                </HmsButton>
              </div>
            )}
            {isWaitingForDoctor(t) && (
              <div style={{ gridColumn: '1 / -1' }}>
                <HmsButton variant="primary" icon={Megaphone} block disabled={!!busy} title={busy ? 'The doctor already has a patient' : undefined} onClick={() => act.callIn(t)}>
                  Call into chamber
                </HmsButton>
              </div>
            )}
            {isCalledIn(t) && (
              <div style={{ gridColumn: '1 / -1' }}>
                <HmsButton variant="primary" icon={UserCheck} block onClick={() => { void opdActions.seat(t, t.room).then((done) => { data.reload(); if (done) act.notify(`${t.patient} seated with ${data.doctor?.name}`); }); }}>
                  Patient seated with doctor
                </HmsButton>
              </div>
            )}
            {isCalledIn(t) && (
              <HmsButton icon={Megaphone} block onClick={() => act.callIn(t)}>
                Call again
              </HmsButton>
            )}
            {(isWaitingForDoctor(t) || isCalledIn(t)) && (
              <HmsButton icon={PauseCircle} block onClick={() => setHold(t)}>
                {v2 ? 'Send for test / hold' : 'Hold'}
              </HmsButton>
            )}
            {isOnHold(t) && (
              <HmsButton icon={PlayCircle} block onClick={() => { void opdActions.resume(t).then((done) => { data.reload(); if (done) act.notify(`${tokenLabel(t.token)} back in the queue`); }); }}>
                Back to queue
              </HmsButton>
            )}
            {!isSeen(t) && !isInChamber(t) && !t.vitals?.bp && (
              <HmsButton icon={Activity} block onClick={() => setVitals(t)}>
                Record basic vitals
              </HmsButton>
            )}
            {!isSeen(t) && (
              <HmsButton icon={FileUp} block onClick={() => act.attach(t.uhid)}>
                Attach report
              </HmsButton>
            )}
            {(isWaitingForDoctor(t) || isCalledIn(t) || isOnHold(t)) && (v2 ? (
              <HmsButton variant="ghost" icon={UserX} block style={{ color: T['st-danger-text'] }} onClick={() => setNoShow(t)}>
                No-show
              </HmsButton>
            ) : (
              <HmsButton variant="danger" icon={UserX} block onClick={() => setNoShow(t)}>
                No-show
              </HmsButton>
            ))}
            {isSeen(t) && (
              <div style={{ gridColumn: '1 / -1' }}>
                <HmsButton variant="primary" block onClick={() => act.goTo('checkout', undefined, String(t.token))}>
                  Open checkout
                </HmsButton>
              </div>
            )}
          </div>
        </HmsDetailFooter>
      </>
    );
  };

  const modals = (
    <>
      {hold && (
        <ReasonModal
          title={`Hold ${hold.patient}?`}
          description="The patient keeps their place; call them when they are back."
          label="Why"
          confirm="Put on hold"
          options={['Gone for a test / X-ray', 'Gone to the cash counter', 'Stepped out — not answering', 'Waiting for reports', 'Patient asked to wait']}
          onClose={() => setHold(null)}
          onConfirm={(reason) => {
            const t = hold;
            setHold(null);
            void opdActions.chamberHold(t, reason, isCalledIn(t) ? (t.vitals?.bp ? 'READY_FOR_DOCTOR' : 'WAITING') : t.status).then((done) => {
              data.reload();
              if (done) act.notify(`${tokenLabel(t.token)} on hold · ${reason.toLowerCase()}`);
            });
          }}
        />
      )}
      {noShow && (
        <ReasonModal
          title={`Mark ${noShow.patient} as a no-show?`}
          description="The token closes. The front desk can issue a new one if the patient returns."
          label="Reason"
          confirm="Mark no-show"
          danger
          options={['Called three times — no answer', 'Patient left without being seen', 'Patient asked to cancel']}
          onClose={() => setNoShow(null)}
          onConfirm={(reason) => {
            const t = noShow;
            setNoShow(null);
            void opdActions.noShow(t, reason).then((done) => {
              data.reload();
              if (done) act.notify(`${tokenLabel(t.token)} marked as a no-show`);
            });
          }}
        />
      )}
      {vitals && (
        <BasicVitalsModal
          token={vitals}
          userName={act.userName}
          onClose={() => setVitals(null)}
          onDone={() => {
            const t = vitals;
            setVitals(null);
            data.reload();
            act.notify(`Vitals recorded for ${t.patient}`);
          }}
        />
      )}
    </>
  );

  if (v2) {
    const board = all.filter((t) => chamberStageOf(t) && (!q || [t.patient, t.uhid, String(t.token), tokenLabel(t.token), t.phone].some((v) => (v || '').toLowerCase().includes(q)))).sort(byChamberOrder);
    const seen = all.filter(isSeen).length;
    const card = (t: SharedQueueToken) => {
      const key = `t:${t.token}`;
      const on = selected === key;
      const sg = chamberStageOf(t);
      const pct = readyPct(readiness(t, data.labOrders));
      const w = waitMinutes(t, now);
      const long = sg === 'ready' && w !== null && w > LONG_WAIT_MIN;
      const line = categoryOf(t.assessment?.triageCategory)?.label || (t.vitals?.bp ? `BP ${t.vitals.bp}` : 'Not triaged');
      return (
        <li key={t.id}>
          <button
            type="button"
            aria-pressed={on}
            onClick={() => setSelected(on ? null : key)}
            style={{ width: '100%', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: '4px', padding: '10px 12px', borderRadius: T['r-control'], cursor: 'pointer', background: T.surface, color: T.text,
              border: `1px solid ${on ? T.primary : isEmergencyTok(t) ? T['st-danger-text'] : T['border-card']}`, boxShadow: on ? `0 0 0 1px ${T.primary}` : undefined }}
          >
            <span style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <span style={{ ...MONO, fontWeight: 700, color: isEmergencyTok(t) ? T['st-danger-text'] : T['primary-strong'] }}>{tokenLabel(t.token)}</span>
              {sg === 'ready' && w !== null && <span style={{ ...MONO, fontSize: T['fs-xs'], color: long ? T['st-danger-text'] : T['text-muted'] }}>{fmtWait(w)}</span>}
            </span>
            <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.patient}</span>
            <span style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>{t.age ? `${t.age} y` : 'age —'} {t.gender ? String(t.gender).charAt(0).toUpperCase() : ''} · {line}</span>
            {isEmergencyTok(t) && <HmsStatusPill state="danger" label="Emergency" />}
            {t.readyForSign && <HmsStatusPill state="waiting" label="Waiting for doctor's signature" />}
            {sg === 'ready' && !isReady(t) && !isEmergencyTok(t) && <span style={{ fontSize: T['fs-xs'], color: 'var(--st-waiting-text)' }}>{t.status === 'IN_TRIAGE' ? 'With the nurse' : 'Waiting for the nurse'}</span>}
            {sg === 'tests' && t.chamberHold && <span style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>{t.chamberHold}</span>}
            {(sg === 'ready' || sg === 'tests') && (
              <span title={`Ready for the doctor: ${pct}%`} style={{ display: 'block', height: '4px', borderRadius: T['r-pill'], background: T['border-card'], overflow: 'hidden' }}>
                <span style={{ display: 'block', height: '100%', width: `${pct}%`, background: pct < 50 ? 'var(--st-waiting-text)' : T.primary }} />
              </span>
            )}
          </button>
        </li>
      );
    };
    return (
      <>
        <div style={{ display: 'grid', gridTemplateColumns: selected ? 'minmax(0, 1fr) minmax(360px, 420px)' : 'minmax(0, 1fr)', gap: '16px', alignItems: 'start' }}>
          <section aria-label="Chamber queue" style={{ ...PANEL, padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
            {data.doctors.length > 1 && (
              <HmsSubTabs
                label="Doctors"
                value={data.doctor?.id || ''}
                onChange={(id) => data.setDoctorId(id)}
                items={data.doctors.map((d) => ({ key: d.id, label: d.name.replace(/\s*\(.*\)$/, ''), count: data.queue.filter((t) => sameDoctor(t.doctor, d.name) && isWaitingForDoctor(t)).length }))}
              />
            )}
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <label style={{ position: 'relative', flex: '0 1 300px', minWidth: '200px' }}>
                <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: T['text-muted'] }} />
                <input data-hms-search value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, UHID, phone, token" aria-label="Search the chamber queue" style={{ ...INPUT, paddingLeft: '36px' }} />
              </label>
              <HmsButton size="sm" variant="ghost" onClick={() => act.goTo('checkout')}>{`Seen today ${seen} · Checkout`}</HmsButton>
            </div>
            <div aria-label="Chamber board" role="group" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '10px' }}>
              {CHAMBER_STAGES.map((st) => {
                const col = board.filter((t) => chamberStageOf(t) === st.key);
                return (
                  <section key={st.key} aria-label={`${st.label}: ${col.length}`} style={{ background: T['surface-subtle'], borderRadius: T['r-sm'], padding: '8px', display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0, minHeight: '160px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                      <HmsStatusPill state={st.state} label={st.label} />
                      <span style={{ ...MONO, fontSize: T['fs-xs'], color: T['text-muted'] }}>{col.length}</span>
                    </div>
                    {col.length ? (
                      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>{col.map(card)}</ul>
                    ) : (
                      <span style={{ fontSize: T['fs-xs'], color: T['text-muted'], padding: '4px' }}>{all.length ? 'Nobody here' : 'No tokens yet'}</span>
                    )}
                  </section>
                );
              })}
            </div>
          </section>
          {selected && (
            <aside aria-label="Patient panel" style={{ ...PANEL, position: 'sticky', top: '16px', maxHeight: 'calc(100vh - 120px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '6px 6px 0' }}>
                <HmsButton size="sm" variant="ghost" icon={X} aria-label="Close patient panel" onClick={() => setSelected(null)}>Close</HmsButton>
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
        listId="ast-queue"
        title="Chamber queue"
        description={data.doctor ? `${data.doctor.name}'s patients today. Emergency and triaged patients first.` : 'Choose the doctor you assist.'}
        total={all.length}
        rows={rows}
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search name, UHID, token or phone"
        pills={[
          { key: 'all', label: 'All', count: all.length },
          { key: 'chamber', label: 'In chamber', count: all.filter(match.chamber).length },
          { key: 'waiting', label: 'Waiting', count: all.filter(isWaitingForDoctor).length, tone: all.some((t) => isWaitingForDoctor(t) && isEmergencyTok(t)) ? 'red' : undefined },
          { key: 'hold', label: 'On hold', count: all.filter(isOnHold).length },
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
          if (t && isWaitingForDoctor(t) && !data.mine.some((x) => isInChamber(x) || isCalledIn(x))) act.callIn(t);
        }}
        primaryLabel="call in"
        detailLabel="Patient"
        emptyText="Nobody matches this search or filter."
        renderDetail={renderDetail}
      />
      {modals}
    </>
  );
};
