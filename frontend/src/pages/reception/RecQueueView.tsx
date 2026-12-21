// Front Desk — today's OPD token queue. Call a patient to the chamber, recall, mark priority, move to another doctor,
// collect the fee, print the token slip, mark a no-show (and restore it), check the patient out. Long waits are flagged.
import React, { useState } from 'react';
import { ResultsWaiting } from '../../components/opd/ResultsWaiting';
import { Ticket, Megaphone, Banknote, Shuffle, Printer, UserX, LogOut, RotateCcw, Siren, Trash2, ClipboardCheck, Search, X, FileText } from 'lucide-react';
import { HmsMasterDetail, HmsListRow, HmsBadge, HmsButton, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsDetailFooter, HmsSection, HmsRow, HmsNotice, HmsEmpty, HmsPatientStrip, HmsBand, stateOfTone, HmsTable, HmsCountChips, HmsStatusPill, INPUT, PANEL } from '../../components/hms';
import { STAGES, stageOf, maskPhone } from './stages';
import type { Stage } from './stages';
import { T } from '../../styles/tokens';
import { printCasePaper } from './casePaper';
import { useHospitalBrand, brandName } from '../../components/onboarding/useHospitalBrand';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { patientJourneyService, SharedQueueToken } from '../../services/patientJourneyService';
import { opdActions } from '../../services/opdActions';
import { useCurrency } from '../../config/currency';
import { ReasonModal } from './ReceptionModals';
import { panelActions } from './recPanelActions';
import type { PanelActionKey } from './recPanelActions';
import { RecMoreMenu } from './RecMoreMenu';
import { DeskActions, ReceptionData, LONG_WAIT_MIN, MONO, feeDue, fmtWait, isCancelled, isDone, isWaiting, isWithDoctor, nowTime, printSlip, statusOf, tokenLabel, waitMinutes } from './receptionData';

export interface RecQueueViewProps {
  data: ReceptionData;
  act: DeskActions;
  initialFilter?: string;
  initialSelect?: string;
}

const PILLS = ['all', 'priority', 'waiting', 'doctor', 'unpaid', 'done'];
/** The icon of the patient panel's main action (new look) */
const ACTION_ICON: Record<PanelActionKey, typeof Megaphone> = {
  call: Megaphone, callAgain: Megaphone, collect: Banknote, printSlip: Printer, printVisitSlip: Printer, casePaper: FileText, reassign: Shuffle,
  priority: Siren, triaged: ClipboardCheck, noShow: UserX, cancelToken: Trash2, checkout: LogOut, reopen: RotateCcw,
};

const rank = (t: SharedQueueToken) => (t.priority === 'EMERGENCY' || t.status === 'EMERGENCY' ? 0 : t.priority === 'URGENT' || t.priority === 'VIP' ? 1 : 2);

export const RecQueueView: React.FC<RecQueueViewProps> = ({ data, act, initialFilter, initialSelect }) => {
  const { format } = useCurrency();
  const v2 = useUiPrefs().theme === 'v2';
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter && PILLS.includes(initialFilter) ? initialFilter : 'waiting');
  const [selected, setSelected] = useState<string | null>(initialSelect ? `t:${initialSelect}` : null);
  const [cancelling, setCancelling] = useState<SharedQueueToken | null>(null);
  const STAGE_OF_FILTER: Record<string, Stage | 'all'> = { waiting: 'waiting', doctor: 'engaged', unpaid: 'checkout', done: 'done' };
  const [stage, setStage] = useState<Stage | 'all'>(() => (initialFilter && STAGE_OF_FILTER[initialFilter]) || (initialSelect ? 'all' : 'waiting'));
  const now = data.lastSync.getTime();

  const match = (t: SharedQueueToken, p: string) =>
    p === 'waiting' ? isWaiting(t) || (t.callingStatus === 'CALLING' && !isDone(t) && !isWithDoctor(t)) : p === 'doctor' ? isWithDoctor(t) : p === 'unpaid' ? feeDue(t) : p === 'priority' ? rank(t) < 2 && !isDone(t) && !isCancelled(t) : p === 'done' ? isDone(t) || isCancelled(t) : true;
  const q = search.trim().toLowerCase();
  const list = data.queue
    .filter((t) => match(t, pill) && (!q || [t.patient, t.uhid, t.doctor, t.room, t.phone, String(t.token), tokenLabel(t.token)].some((v) => (v || '').toLowerCase().includes(q))))
    .sort((a, b) => (pill === 'waiting' ? rank(a) - rank(b) || a.token - b.token : b.token - a.token));
  const rows: HmsListRow[] = list.map((t) => {
    const st = statusOf(t);
    const w = waitMinutes(t, now);
    const long = isWaiting(t) && w !== null && w > LONG_WAIT_MIN;
    return {
      key: `t:${t.token}`,
      lead: v2 ? tokenLabel(t.token) : undefined,
      title: v2 ? t.patient : `${tokenLabel(t.token)} · ${t.patient}`,
      badge: rank(t) === 0 && !isDone(t) ? <HmsBadge tone="red">Emergency</HmsBadge> : long ? <HmsBadge tone="red">{`Waiting ${fmtWait(w)}`}</HmsBadge> : <HmsBadge tone={st.tone}>{st.label}</HmsBadge>,
      sub: (
        <>
          <span style={MONO}>{t.uhid}</span> · {t.doctor.replace(/\s*\(.*\)$/, '')}
        </>
      ),
      metaLeft: `${t.room} · ${t.time}${rank(t) === 1 && !isDone(t) ? ' · priority' : ''}`,
      metaRight: feeDue(t) ? `${format(t.totalFee || 0)} due` : t.feePaid ? `Paid · ${t.paymentMode || ''}` : '—',
    };
  });

  const run = (p: Promise<boolean>, msg: string) =>
    void p.then((done) => {
      data.reload();
      if (done) act.notify(msg);
    });

  const brand = useHospitalBrand();
  const printCase = (t: SharedQueueToken) => {
    const ok = printCasePaper({
      hospital: brandName('North Hospital'), logoUrl: brand?.logoUrl || undefined, token: tokenLabel(t.token), patient: t.patient, age: t.age, gender: t.gender,
      weightKg: (t.vitals as { weight?: number } | undefined)?.weight, uhid: t.uhid, phone: t.phone, aptNo: t.aptNo,
      when: `${new Date().toLocaleDateString('en-GB')} · ${t.time}`, doctor: t.doctor.replace(/\s*\(.*\)$/, ''),
    });
    if (!ok) act.notify('Allow pop-ups to print the case paper', 'error');
  };

  const printToken = (t: SharedQueueToken) => {
    const ok = printSlip('OPD token', [
      ['Patient', t.patient],
      ['UHID', t.uhid],
      ['Doctor', t.doctor],
      ['Room', t.room],
      ['Time', t.time],
      ['Fee', t.feePaid ? `Paid (${t.paymentMode})` : `${format(t.totalFee || 0)} due at the desk`],
    ], tokenLabel(t.token));
    if (!ok) act.notify('Allow pop-ups to print the slip', 'error');
  };

  const renderDetail = (key: string | null) => {
    const t = data.queue.find((x) => `t:${x.token}` === key);
    if (!t) return <HmsEmpty>{data.queue.length ? 'Select a token from the list.' : 'No tokens yet today. Issue a walk-in token (Alt+W) or check in a booked patient.'}</HmsEmpty>;
    const st = statusOf(t);
    const w = waitMinutes(t, now);
    const waiting = isWaiting(t);
    // the server calls a patient to the room only once the nurse has triaged them (Ready for doctor)
    const ready = !opdActions.server() || t.status === 'READY_FOR_DOCTOR';
    const calling = t.callingStatus === 'CALLING' && !isDone(t);
    const ahead = waiting ? data.queue.filter((x) => isWaiting(x) && x.doctor === t.doctor && (rank(x) < rank(t) || (rank(x) === rank(t) && x.token < t.token))).length : null;
    const allergies = t.allergies?.length ? t.allergies : t.assessment?.allergies || [];
    // the notices and the visit details: the same in both looks
    const details = (
      <>
        <ResultsWaiting uhid={t.uhid} />
        {waiting && !ready && <HmsNotice tone="blue">Next step: the nurse records vitals (triage). Call to room opens when the patient is ready for the doctor.</HmsNotice>}
        {calling && <HmsNotice tone="green">Called to {t.room}. The lobby screen is showing this token.</HmsNotice>}
        {waiting && w !== null && w > LONG_WAIT_MIN && <HmsNotice tone="red">Waiting {fmtWait(w)} — longer than the {LONG_WAIT_MIN}-minute standard. Update the patient, or move them to a doctor with a shorter queue.</HmsNotice>}
        {feeDue(t) && !isDone(t) && <HmsNotice tone="amber">Fee of {format(t.totalFee || 0)} not paid yet. Collect it before the consultation, or the cashier will collect it.</HmsNotice>}
        {allergies.length > 0 && <HmsNotice tone="red">Allergies: {allergies.join(', ')}</HmsNotice>}
        {v2 && t.vitals && (
          <HmsBand label="Vitals (from triage)" state="done">
            <span style={MONO}>{[t.vitals.bp && `BP ${t.vitals.bp}`, t.vitals.pulse && `Pulse ${t.vitals.pulse}`, t.vitals.spo2 && `SpO₂ ${t.vitals.spo2}%`].filter(Boolean).join(' · ') || '—'}</span>
          </HmsBand>
        )}
        <HmsSection title="Visit">
          <HmsRow label="Appointment / visit no." value={<span style={MONO}>{t.aptNo}</span>} />
          <HmsRow label="Reason" value={t.triageNotes || t.assessment?.chiefComplaint || '—'} />
          {t.assessment?.triageCategory && <HmsRow label="Triage category" value={t.assessment.triageCategory.replace(/_/g, ' ').toLowerCase()} hint={t.assessment.triagedBy ? `by ${t.assessment.triagedBy}` : undefined} />}
          {t.vitals && !v2 && <HmsRow label="Vitals (from triage)" value={[t.vitals.bp && `BP ${t.vitals.bp}`, t.vitals.pulse && `pulse ${t.vitals.pulse}`, t.vitals.spo2 && `SpO₂ ${t.vitals.spo2}%`].filter(Boolean).join(' · ') || '—'} />}
          <HmsRow label="Invoice" value={<span style={MONO}>{t.invoiceNo || '—'}</span>} last />
        </HmsSection>
      </>
    );

    if (v2) {
      // panel plan (18 Dec 2026): the strip, the visit summary and the details scroll together; one row of actions stays below
      const stage = isCancelled(t) ? 'cancelled' : isDone(t) ? 'done' : t.awaitingReports ? 'reports' : calling || isWithDoctor(t) ? 'withDoctor' : waiting ? 'waiting' : null;
      const actions = stage
        ? panelActions({ stage, ready, feeDue: feeDue(t), feeLabel: format(t.totalFee || 0), isPriority: rank(t) < 2,
          triaged: t.status === 'TRIAGED' || t.status === 'READY_FOR_DOCTOR', demo: !opdActions.server(), supervisor: !!act.supervisor })
        : { primary: null, quick: [], more: [] };
      // every action: the same handler, message and rule as the old look's buttons
      const runAction = (k: PanelActionKey) => {
        switch (k) {
          case 'call': case 'callAgain': return act.callToken(t);
          case 'collect': return act.collectFee(t);
          case 'printSlip': case 'printVisitSlip': return printToken(t);
          case 'casePaper': return printCase(t);
          case 'reassign': return act.reassign(t);
          case 'priority': return run(opdActions.prioritize(t), `${tokenLabel(t.token)} moved up as priority`);
          case 'triaged': return run(opdActions.saveTriage(t, { status: 'TRIAGED' }, false), `${tokenLabel(t.token)} marked triaged`);
          case 'noShow': return run(opdActions.noShow(t, 'Not present at the desk when called'), `${tokenLabel(t.token)} marked no-show`);
          case 'cancelToken': return setCancelling(t);
          case 'checkout': return run(opdActions.receptionCheckout(t, nowTime()), `${t.patient} checked out`);
          case 'reopen': return run(opdActions.reopen(t), `${tokenLabel(t.token)} back in the queue`);
        }
      };
      const summary = [
        waiting || calling ? `Waiting ${fmtWait(w)}${waiting && ahead !== null ? ` · ${ahead} ahead` : ''}` : t.checkoutTime ? `Out ${t.checkoutTime}` : null,
        t.doctor.replace(/\s*\(.*\)$/, ''),
        `${format(t.totalFee || 0)} ${t.feePaid ? `Paid · ${t.paymentMode}` : feeDue(t) ? 'due' : 'not paid'}`,
        `${(t.type || 'WALK_IN').replace(/_/g, ' ').toLowerCase()} ${t.time}`,
      ].filter(Boolean).join(' · ');
      const p = actions.primary;
      return (
        <>
          <div data-panel-scroll style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            <HmsPatientStrip
              name={t.patient}
              chips={[tokenLabel(t.token), t.uhid, `${t.age ? `${t.age} y` : 'age —'} · ${t.gender ? String(t.gender).toLowerCase() : '—'}`, t.phone || 'no phone']}
              status={{ state: stateOfTone(st.tone), label: st.label }}
              meta={`${t.doctor.replace(/\s*\(.*\)$/, '')} · ${t.room}`}
            />
            <p aria-label="Visit summary" style={{ margin: 0, padding: `${T['sp-2']} ${T['sp-5']}`, fontSize: T['fs-sm'], color: T['text-secondary'], borderBottom: `1px solid ${T.divider}` }}>
              {summary}
            </p>
            <div style={{ padding: `${T['sp-4']} ${T['sp-5']}`, display: 'flex', flexDirection: 'column', gap: T['sp-4'] }}>{details}</div>
          </div>
          {(p || actions.quick.length > 0 || actions.more.length > 0) && (
            <HmsDetailFooter>
              {/* the main action on its own full-width line (its label is never clipped); quick actions and More share the line below */}
              <div data-panel-actions style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
                {p && (
                  <HmsButton variant="primary" icon={ACTION_ICON[p.key]} block disabled={p.disabled} title={p.title} onClick={() => runAction(p.key)}>{p.label}</HmsButton>
                )}
                {(actions.quick.length > 0 || actions.more.length > 0) && (
                  <div data-panel-secondary style={{ display: 'grid', gridTemplateColumns: `repeat(${actions.quick.length + (actions.more.length ? 1 : 0)}, minmax(0, 1fr))`, gap: '8px' }}>
                    {actions.quick.map((a) => (
                      <HmsButton key={a.key} block disabled={a.disabled} title={a.title} onClick={() => runAction(a.key)}>{a.label}</HmsButton>
                    ))}
                    <RecMoreMenu items={actions.more} onPick={runAction} block />
                  </div>
                )}
              </div>
            </HmsDetailFooter>
          )}
        </>
      );
    }

    return (
      <>
        {v2 ? (
          <HmsPatientStrip
            name={t.patient}
            chips={[tokenLabel(t.token), t.uhid, `${t.age ? `${t.age} y` : 'age —'} · ${t.gender ? String(t.gender).toLowerCase() : '—'}`, t.phone || 'no phone']}
            status={{ state: stateOfTone(st.tone), label: st.label }}
            meta={`${t.doctor.replace(/\s*\(.*\)$/, '')} · ${t.room}`}
          />
        ) : (
          <HmsDetailHeader icon={Ticket} title={`Token ${tokenLabel(t.token)} · ${t.patient}`} badge={<HmsBadge tone={st.tone}>{st.label}</HmsBadge>} subtitle={<><span style={MONO}>{t.uhid}</span> · {t.age ? `${t.age} y` : 'age —'} · {t.gender ? String(t.gender).toLowerCase() : '—'} · {t.phone || 'no phone'}</>} />
        )}
        <HmsStatStrip
          items={[
            { label: 'Waiting', value: waiting || calling ? fmtWait(w) : '—', note: waiting && ahead !== null ? `${ahead} ahead with this doctor` : t.checkoutTime ? `Out ${t.checkoutTime}` : undefined, tone: waiting && w !== null && w > LONG_WAIT_MIN ? 'red' : 'default' },
            { label: 'Doctor', value: t.doctor.replace(/\s*\(.*\)$/, ''), note: t.room },
            { label: 'Fee', value: format(t.totalFee || 0), note: t.feePaid ? `Paid · ${t.paymentMode}` : 'Not paid', tone: feeDue(t) ? 'amber' : t.feePaid ? 'green' : 'default' },
            { label: 'Visit', value: (t.type || 'WALK_IN').replace(/_/g, ' ').toLowerCase(), note: t.time },
          ]}
        />
        <HmsDetailBody>{details}</HmsDetailBody>
        <HmsDetailFooter>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', width: '100%' }}>
            {v2 && !isCancelled(t) && (
              <HmsButton icon={FileText} block onClick={() => printCase(t)}>
                Print OPD case paper
              </HmsButton>
            )}
            {waiting && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px', width: '100%' }}>
                <div style={{ gridColumn: '1 / -1' }}>
                  <HmsButton variant="primary" icon={Megaphone} block onClick={() => act.callToken(t)} disabled={!ready}
                    title={ready ? undefined : 'The nurse triages the patient first'}>
                    {ready ? 'Call to room' : 'Waiting for nurse triage'}
                  </HmsButton>
                </div>
                {feeDue(t) && (
                  <div style={{ gridColumn: '1 / -1' }}>
                    <HmsButton icon={Banknote} block onClick={() => act.collectFee(t)}>
                      Collect {format(t.totalFee || 0)}
                    </HmsButton>
                  </div>
                )}
                <HmsButton icon={Shuffle} block onClick={() => act.reassign(t)}>
                  Change doctor
                </HmsButton>
                <HmsButton icon={Printer} block onClick={() => printToken(t)}>
                  Print slip
                </HmsButton>
                <HmsButton icon={Siren} block disabled={rank(t) < 2} title={rank(t) < 2 ? 'Already a priority patient' : undefined} onClick={() => run(opdActions.prioritize(t), `${tokenLabel(t.token)} moved up as priority`)}>
                  Priority
                </HmsButton>
                {!opdActions.server() && (
                  <HmsButton icon={ClipboardCheck} block disabled={t.status === 'TRIAGED' || t.status === 'READY_FOR_DOCTOR'} title="When the nurse confirms vitals are done" onClick={() => run(opdActions.saveTriage(t, { status: 'TRIAGED' }, false), `${tokenLabel(t.token)} marked triaged`)}>
                    Triaged
                  </HmsButton>
                )}
                <HmsButton variant="danger" icon={UserX} block onClick={() => run(opdActions.noShow(t, 'Not present at the desk when called'), `${tokenLabel(t.token)} marked no-show`)}>
                  No-show
                </HmsButton>
                {act.supervisor && (
                  <HmsButton variant="danger" icon={Trash2} block title="Cancel a token issued in error (supervisor)" onClick={() => setCancelling(t)}>
                    Cancel token
                  </HmsButton>
                )}
              </div>
            )}
            {t.awaitingReports && (
              <HmsButton icon={Printer} block onClick={() => printToken(t)}>
                Print slip
              </HmsButton>
            )}
            {(calling || isWithDoctor(t)) && !t.awaitingReports && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px' }}>
                <HmsButton icon={Megaphone} block onClick={() => act.callToken(t)}>
                  Call again
                </HmsButton>
                {feeDue(t) ? (
                  <HmsButton icon={Banknote} block onClick={() => act.collectFee(t)}>
                    Collect {format(t.totalFee || 0)}
                  </HmsButton>
                ) : (
                  <HmsButton icon={Printer} block onClick={() => printToken(t)}>
                    Print slip
                  </HmsButton>
                )}
                <HmsButton variant="primary" icon={LogOut} block onClick={() => run(opdActions.receptionCheckout(t, nowTime()), `${t.patient} checked out`)}>
                  Check out
                </HmsButton>
              </div>
            )}
            {isDone(t) && (
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${feeDue(t) ? 2 : 1}, minmax(0, 1fr))`, gap: '10px' }}>
                {feeDue(t) && (
                  <HmsButton variant="primary" icon={Banknote} block onClick={() => act.collectFee(t)}>
                    Collect {format(t.totalFee || 0)}
                  </HmsButton>
                )}
                <HmsButton icon={Printer} block onClick={() => printToken(t)}>
                  Print visit slip
                </HmsButton>
              </div>
            )}
            {isCancelled(t) && (
              <HmsButton icon={RotateCcw} block onClick={() => run(opdActions.reopen(t), `${tokenLabel(t.token)} back in the queue`)}>
                Patient arrived — back to the queue
              </HmsButton>
            )}
          </div>
        </HmsDetailFooter>
      </>
    );
  };

  if (v2) {
    const inStage = (t: SharedQueueToken) => stage === 'all' || stageOf(t) === stage;
    const v2rows = data.queue
      .filter((t) => inStage(t) && (!q || [t.patient, t.uhid, t.doctor, t.room, t.phone, String(t.token), tokenLabel(t.token)].some((v) => (v || '').toLowerCase().includes(q))))
      .sort((a, b) => (stage === 'waiting' || stage === 'all' ? rank(a) - rank(b) || a.token - b.token : b.token - a.token));
    const rowAction = (t: SharedQueueToken) => {
      const s = stageOf(t);
      const ready = !opdActions.server() || t.status === 'READY_FOR_DOCTOR';
      if (s === 'waiting' && ready) return { label: 'Call', primary: true, run: () => act.callToken(t) };
      if (s === 'waiting' && feeDue(t)) return { label: 'Collect', primary: false, run: () => act.collectFee(t) };
      if (s === 'engaged' && !t.awaitingReports) return { label: 'Check out', primary: true, run: () => run(opdActions.receptionCheckout(t, nowTime()), `${t.patient} checked out`) };
      if (s === 'checkout') return { label: 'Collect', primary: true, run: () => act.collectFee(t) };
      if (s === 'done' && !isCancelled(t)) return { label: 'Slip', primary: false, run: () => printToken(t) };
      return null;
    };
    return (
      <>
        <div style={{ display: 'grid', gridTemplateColumns: selected ? 'minmax(0, 1fr) minmax(360px, 440px)' : 'minmax(0, 1fr)', gap: '16px', alignItems: 'start' }}>
          <section aria-label="Live queue" style={{ ...PANEL, padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <HmsCountChips
                label="Filter by stage"
                value={stage}
                onChange={(k) => { setStage(k as Stage | 'all'); setSelected(null); }}
                items={[{ key: 'all', label: 'All', count: data.queue.length }, ...STAGES.map((st) => ({ key: st.key, label: st.label, count: data.queue.filter((t) => stageOf(t) === st.key).length, state: st.state }))]}
              />
              <label style={{ position: 'relative', flex: '0 1 300px', minWidth: '200px' }}>
                <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: T['text-muted'] }} />
                <input data-hms-search value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, UHID, phone, token" aria-label="Search the queue" style={{ ...INPUT, paddingLeft: '36px' }} />
              </label>
            </div>
            <HmsTable<SharedQueueToken>
              caption="Today's OPD queue"
              rows={v2rows}
              rowKey={(t) => `t:${t.token}`}
              selectedKey={selected}
              onRowClick={(t) => setSelected(`t:${t.token}`)}
              empty={data.queue.length ? 'Nobody at this stage.' : 'No tokens yet today. Issue a walk-in token (Alt+W) or check in a booked patient.'}
              columns={[
                { key: 'no', header: 'No.', width: '72px', render: (t) => <span style={{ ...MONO, fontWeight: 700, color: rank(t) === 0 && !isDone(t) ? T['st-danger-text'] : T['primary-strong'] }}>{tokenLabel(t.token)}</span> },
                { key: 'patient', header: 'Patient', render: (t) => (
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, color: T.text }}>{t.patient} <span style={{ fontWeight: 500, fontSize: T['fs-xs'], color: T['text-secondary'] }}>({t.gender ? String(t.gender).charAt(0).toUpperCase() : '—'} · {t.age ? `${t.age} y` : 'age —'})</span></div>
                    <div style={{ ...MONO, fontSize: T['fs-xs'], color: T['text-muted'] }}>{maskPhone(t.phone)}</div>
                  </div>
                ) },
                { key: 'uhid', header: 'UHID', mono: true, width: '130px', render: (t) => t.uhid },
                { key: 'doctor', header: 'Doctor', render: (t) => <div><div>{t.doctor.replace(/\s*\(.*\)$/, '')}</div><div style={{ fontSize: T['fs-xs'], color: T['text-muted'] }}>{t.room} · {t.time}</div></div> },
                { key: 'stage', header: 'Stage', width: '150px', render: (t) => {
                  const s = stageOf(t);
                  const w = waitMinutes(t, now);
                  const st = STAGES.find((x) => x.key === s)!;
                  const long = s === 'waiting' && w !== null && w > LONG_WAIT_MIN;
                  return <HmsStatusPill state={long ? 'danger' : st.state} label={s === 'waiting' && w !== null ? `${st.label} · ${fmtWait(w)}` : st.label} />;
                } },
                { key: 'fee', header: 'Fee', width: '120px', align: 'right', render: (t) => feeDue(t) ? <span style={{ fontWeight: 600, color: T['st-waiting-text'] }}>{format(t.totalFee || 0)} due</span> : t.feePaid ? <span style={{ color: T['st-done-text'] }}>Paid{t.paymentMode ? ` · ${t.paymentMode}` : ''}</span> : <span style={{ color: T['text-muted'] }}>—</span> },
                { key: 'act', header: '', width: '112px', align: 'right', render: (t) => {
                  const a = rowAction(t);
                  return a ? <HmsButton size="sm" variant={a.primary ? 'primary' : 'secondary'} onClick={(e) => { e.stopPropagation(); a.run(); }}>{a.label}</HmsButton> : null;
                } },
              ]}
            />
          </section>
          {selected && (
            <aside aria-label="Patient panel" style={{ ...PANEL, position: 'sticky', top: '16px', maxHeight: 'calc(100vh - 120px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '6px 6px 0' }}>
                <HmsButton size="sm" variant="ghost" icon={X} aria-label="Close patient panel" onClick={() => setSelected(null)}>Close</HmsButton>
              </div>
              {renderDetail(selected)}
            </aside>
          )}
        </div>
        {cancelling && (
          <ReasonModal
            title={`Cancel token ${tokenLabel(cancelling.token)}?`}
            description={`${cancelling.patient}. The token leaves the queue and its consultation charge is released at the cashier.`}
            label="Reason"
            confirm="Cancel token"
            danger
            options={['Issued in error', 'Duplicate token', 'Patient left before registration', 'Wrong patient selected']}
            onClose={() => setCancelling(null)}
            onConfirm={(reason) => {
              const t = cancelling;
              setCancelling(null);
              void opdActions.cancel(t, reason).then((done) => {
                data.reload();
                if (!done) return;
                act.notify(`${tokenLabel(t.token)} cancelled · ${reason}`);
                setSelected(null);
              });
            }}
          />
        )}
      </>
    );
  }

  return (
    <>
      <HmsMasterDetail
        listId="rec-queue"
        title="Live queue"
        description="Today’s OPD tokens. Emergency and priority patients sort to the top of the waiting list."
        total={data.queue.length}
        rows={rows}
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search token, patient, UHID, phone or doctor"
        headerAction={
          <HmsButton size="sm" icon={Ticket} onClick={() => act.walkIn()} title="Issue a walk-in token (Alt+W)">
            Token
          </HmsButton>
        }
        pills={[
          { key: 'all', label: 'All', count: data.queue.length },
          { key: 'priority', label: 'Priority', count: data.queue.filter((t) => match(t, 'priority')).length, tone: 'red' },
          { key: 'waiting', label: 'Waiting', count: data.queue.filter((t) => match(t, 'waiting')).length },
          { key: 'doctor', label: 'With doctor', count: data.queue.filter(isWithDoctor).length },
          { key: 'unpaid', label: 'Fees due', count: data.queue.filter(feeDue).length, tone: 'amber' },
          { key: 'done', label: 'Done', count: data.queue.filter((t) => isDone(t) || isCancelled(t)).length },
        ]}
        activePill={pill}
        onPill={(k) => {
          setPill(k);
          setSelected(null);
        }}
        selectedKey={selected}
        onSelect={setSelected}
        primaryLabel="call to room"
        onPrimary={(k) => {
          const t = data.queue.find((x) => `t:${x.token}` === k);
          if (t && (isWaiting(t) || t.callingStatus === 'CALLING')) act.callToken(t);
        }}
        detailLabel="Token"
        emptyText="No tokens match this search or filter."
        renderDetail={renderDetail}
      />
      {cancelling && (
        <ReasonModal
          title={`Cancel token ${tokenLabel(cancelling.token)}?`}
          description={`${cancelling.patient}. The token leaves the queue and its consultation charge is released at the cashier.`}
          label="Reason"
          confirm="Cancel token"
          danger
          options={['Issued in error', 'Duplicate token', 'Patient left before registration', 'Wrong patient selected']}
          onClose={() => setCancelling(null)}
          onConfirm={(reason) => {
            const t = cancelling;
            setCancelling(null);
            void opdActions.cancel(t, reason).then((done) => {
              data.reload();
              if (!done) return;
              act.notify(`${tokenLabel(t.token)} cancelled · ${reason}`);
              setSelected(null);
            });
          }}
        />
      )}
    </>
  );
};
