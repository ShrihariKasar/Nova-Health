// Reception "Today" (new look): who needs the desk now, who is next, which doctor is free, who arrives soon,
// how the day is flowing and what is in the drawer. Every button reuses an existing desk action;
// nothing here talks to the server on its own.
import React from 'react';
import { Megaphone, Banknote, Shuffle, LogIn, CalendarPlus, Ticket, Store, BedDouble, CheckCircle2 } from 'lucide-react';
import { HmsButton, HmsPanel, HmsMiniBars, HmsCountTiles, HmsTable, HmsStatusPill, HmsEmpty } from '../../components/hms';
import { patientJourneyService, SharedQueueToken, SharedAppointment, SharedDoctorFollowUp } from '../../services/patientJourneyService';
import { getDepartmentDoctors } from '../department/departmentWorkspaceStore';
import { useCurrency } from '../../config/currency';
import { T } from '../../styles/tokens';
import { DeskActions, ReceptionData, LONG_WAIT_MIN, OPD_DEPT, bedState, isDaycareBed, todayIso, tokenLabel, fmtWait, waitMinutes, MONO } from './receptionData';
import { deskCollections } from './deskFees';
import { STAGES, stageOf, sameDoctor } from './stages';
import { needsAttention, nextToCall, doctorsToday, arrivingNextHour, tokensByHour } from './todayModel';
import type { DoctorRow } from './todayModel';

const MAX_ATTENTION = 6;
const docName = (d: string) => d.replace(/\s*\(.*\)$/, '');

export const RecTodayView: React.FC<{ data: ReceptionData; act: DeskActions; server: boolean }> = ({ data, act, server }) => {
  const { format } = useCurrency();
  const now = data.lastSync.getTime();
  const nowMin = data.lastSync.getHours() * 60 + data.lastSync.getMinutes();
  const today = todayIso();

  const attention = needsAttention({ queue: data.queue, appointments: data.appointments, followUps: data.followUps, now, today, longWaitMin: LONG_WAIT_MIN });
  const next = nextToCall(data.queue, { server });
  const capacityRows = getDepartmentDoctors(OPD_DEPT);
  const doctors = doctorsToday({
    doctors: data.doctors, queue: data.queue, blocks: patientJourneyService.getDoctorBlocks(), today, nowMin,
    capacity: (name) => capacityRows.find((r) => sameDoctor(r.fullName, name))?.patientCapacityPerDay || 0,
  });
  const arriving = arrivingNextHour(data.appointments, { today, nowMin });
  const hours = tokensByHour(data.queue, { today, from: 8, to: 20 });
  const col = deskCollections(data.queue);
  const shiftOpen = data.session.status === 'OPEN';
  const beds = data.beds.filter(isDaycareBed);
  const apptsToday = data.appointments.filter((a) => a.date === today && a.status !== 'CANCELLED');
  const quiet = data.queue.length === 0 && apptsToday.length === 0;

  const attentionButton = (kind: string, t?: SharedQueueToken, a?: SharedAppointment, f?: SharedDoctorFollowUp) => {
    if (kind === 'fee-due' && t) return <HmsButton size="sm" variant="primary" icon={Banknote} onClick={() => act.collectFee(t)}>Collect</HmsButton>;
    if (kind === 'long-wait' && t) return <HmsButton size="sm" icon={Shuffle} onClick={() => act.reassign(t)}>Change doctor</HmsButton>;
    if (kind === 'late' && a) return <HmsButton size="sm" icon={LogIn} onClick={() => act.goTo('appointments', 'late', a.id)}>Check in</HmsButton>;
    if (kind === 'follow-up' && f) return <HmsButton size="sm" icon={CalendarPlus} onClick={() => act.book({ uhid: f.uhid, doctor: f.doctorName, date: today, followUpId: f.id, visitType: 'FOLLOW_UP' })}>Book</HmsButton>;
    return null;
  };

  const rowStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 0', borderBottom: `1px solid ${T.divider}` };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {quiet && (
        <HmsPanel title="No patients yet today">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <span style={{ color: T['text-secondary'], flex: '1 1 260px' }}>
              {doctors.filter((d) => d.state === 'in').length} of {doctors.length} doctors are in today. Start with <strong>New visit</strong> above: it finds the patient (or registers a new one), then gives a token now or books a slot.
            </span>
          </div>
        </HmsPanel>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: '16px', alignItems: 'start' }}>
        <HmsPanel title="Needs attention" count={attention.length} countState={attention.length ? 'danger' : 'done'}>
          {attention.length === 0 ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: T['st-done-text'], fontWeight: 600, padding: '6px 0' }}>
              <CheckCircle2 size={18} /> All clear: no long waits, unpaid fees, late arrivals or overdue follow-ups.
            </div>
          ) : (
            <>
              {attention.slice(0, MAX_ATTENTION).map((it, i) => (
                <div key={it.key} style={{ ...rowStyle, borderBottom: i === Math.min(attention.length, MAX_ATTENTION) - 1 ? 'none' : rowStyle.borderBottom }}>
                  <span aria-hidden="true" style={{ width: '8px', height: '8px', borderRadius: T['r-full'], background: `var(--st-${it.state}-text)`, flexShrink: 0 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, color: T.text }}>
                      {it.token && <span style={{ ...MONO, color: T['primary-strong'], marginRight: '6px' }}>{tokenLabel(it.token.token)}</span>}
                      {it.title}
                    </div>
                    <div style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>{it.detail}</div>
                  </div>
                  {attentionButton(it.kind, it.token as SharedQueueToken | undefined, it.appointment as SharedAppointment | undefined, it.followUp as SharedDoctorFollowUp | undefined)}
                </div>
              ))}
              {attention.length > MAX_ATTENTION && <div style={{ fontSize: T['fs-xs'], color: T['text-muted'], paddingTop: '8px' }}>and {attention.length - MAX_ATTENTION} more</div>}
            </>
          )}
        </HmsPanel>

        <HmsPanel title="Next to call" count={next.length} countState="waiting" action={next.length > 0 ? <HmsButton size="sm" variant="ghost" onClick={() => act.goTo('queue', 'waiting')}>Open queue</HmsButton> : undefined}>
          {next.length === 0 ? (
            <HmsEmpty>{server ? 'Nobody is ready for the doctor yet. The nurse triages patients first.' : 'Nobody is waiting.'}</HmsEmpty>
          ) : (
            next.map((t, i) => {
              const w = waitMinutes(t, now);
              return (
                <div key={t.token} style={{ ...rowStyle, borderBottom: i === next.length - 1 ? 'none' : rowStyle.borderBottom }}>
                  <span style={{ ...MONO, fontWeight: 700, fontSize: T['fs-lg'], color: t.priority === 'EMERGENCY' || t.status === 'EMERGENCY' ? T['st-danger-text'] : T['primary-strong'], minWidth: '44px' }}>{tokenLabel(t.token)}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.patient}</div>
                    <div style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>{docName(t.doctor)} · {t.room} · waiting {fmtWait(w)}</div>
                  </div>
                  <HmsButton size="sm" variant="primary" icon={Megaphone} onClick={() => act.callToken(t)}>Call</HmsButton>
                </div>
              );
            })
          )}
        </HmsPanel>
      </div>

      <HmsPanel title="Doctors today" count={doctors.filter((d) => d.state === 'in').length} countState="done" pad={false}>
        <HmsTable<DoctorRow>
          caption="Doctors today"
          rows={doctors}
          rowKey={(d) => d.id}
          empty="No OPD doctors are set up. The OPD admin adds doctors under Doctors & chambers."
          columns={[
            { key: 'name', header: 'Doctor', render: (d) => <strong style={{ fontWeight: 600 }}>{d.name}</strong> },
            { key: 'room', header: 'Room', width: '150px', render: (d) => <span title={d.room} style={{ whiteSpace: 'nowrap' }}>{d.room.split(' - ')[0]}</span> },
            { key: 'state', header: 'Status', width: '170px', render: (d) => <HmsStatusPill state={d.state === 'in' ? (d.seeing ? 'engaged' : 'done') : d.state === 'leave' ? 'neutral' : 'waiting'} label={d.state === 'in' ? (d.seeing ? `Seeing ${tokenLabel(d.seeing)}` : 'Free') : d.state === 'leave' ? 'On leave' : 'Away'} /> },
            { key: 'waiting', header: 'Waiting', width: '90px', align: 'right', mono: true, render: (d) => d.waiting },
            { key: 'seen', header: 'Seen', width: '80px', align: 'right', mono: true, render: (d) => d.seen },
            { key: 'cap', header: 'Of capacity', width: '120px', align: 'right', mono: true, render: (d) => (d.capacity ? `${d.seen + d.waiting}/${d.capacity}` : '—') },
            { key: 'go', header: '', width: '120px', align: 'right', render: (d) => (d.state === 'in' ? <HmsButton size="sm" variant="ghost" icon={Ticket} onClick={() => act.walkIn(undefined, d.name)}>Walk-in</HmsButton> : <span style={{ fontSize: T['fs-xs'], color: T['text-muted'] }}>{d.note}</span>) },
          ]}
        />
      </HmsPanel>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px', alignItems: 'start' }}>
        <HmsPanel title="Arriving next hour" count={arriving.length} countState="new" action={<HmsButton size="sm" variant="ghost" onClick={() => act.goTo('appointments')}>Calendar</HmsButton>}>
          {arriving.length === 0 ? (
            <HmsEmpty>No booked arrivals in the next hour.</HmsEmpty>
          ) : (
            arriving.map((a, i) => (
              <div key={a.id} style={{ ...rowStyle, borderBottom: i === arriving.length - 1 ? 'none' : rowStyle.borderBottom }}>
                <span style={{ ...MONO, fontSize: T['fs-sm'], color: T['text-secondary'], minWidth: '64px' }}>{a.slot}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.patient}</div>
                  <div style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>{a.visitType === 'FOLLOW_UP' ? 'Follow-up' : a.visitType === 'SECOND_OPINION' ? 'Second opinion' : 'New consultation'} · {a.doctor}</div>
                </div>
                <HmsButton size="sm" icon={LogIn} onClick={() => act.goTo('appointments', 'BOOKED', a.id)}>Check in</HmsButton>
              </div>
            ))
          )}
        </HmsPanel>

        <HmsPanel title="Today's flow" count={data.queue.length} action={<HmsButton size="sm" variant="ghost" onClick={() => act.goTo('queue', 'all')}>Open queue</HmsButton>}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <HmsCountTiles
              label="Patients by stage"
              value=""
              onChange={(k) => act.goTo('queue', ({ waiting: 'waiting', engaged: 'doctor', checkout: 'unpaid', done: 'done' } as Record<string, string>)[k])}
              items={STAGES.map((s) => ({ key: s.key, label: s.label, count: data.queue.filter((t) => stageOf(t) === s.key).length, state: s.state }))}
            />
            <HmsMiniBars label="Tokens per hour" items={hours} height={52} />
          </div>
        </HmsPanel>

        <HmsPanel title="My counter" action={<HmsButton size="sm" variant="ghost" icon={Store} onClick={() => act.goTo('shift')}>Shift & cash</HmsButton>}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <HmsStatusPill state={shiftOpen ? 'done' : 'waiting'} label={shiftOpen ? `${data.session.counterNumber} open` : 'Counter closed: open a shift before taking money'} />
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
              <span style={{ ...MONO, fontSize: T['fs-2xl'], fontWeight: 700, color: T.text }}>{format((data.session.openingFloat || 0) + col.cash)}</span>
              <span style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>in the drawer</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px', fontSize: T['fs-xs'], color: T['text-secondary'] }}>
              {([['Cash', col.cash], ['UPI', col.upi], ['Card', col.card]] as const).map(([k, v]) => (
                <div key={k} style={{ background: T['surface-subtle'], borderRadius: T['r-sm'], padding: '6px 8px' }}>
                  {k}
                  <div style={{ ...MONO, fontWeight: 700, color: T.text, fontSize: T['fs-sm'] }}>{format(v)}</div>
                </div>
              ))}
            </div>
            <span style={{ fontSize: T['fs-xs'], color: T['text-muted'] }}>{col.paid.length} desk receipt{col.paid.length === 1 ? '' : 's'} today · {format(col.total)} in all</span>
          </div>
        </HmsPanel>

        {beds.length > 0 && (
          <HmsPanel title="Day-care beds" count={beds.length} action={<HmsButton size="sm" variant="ghost" icon={BedDouble} onClick={() => act.goTo('beds')}>Beds</HmsButton>}>
            <HmsCountTiles
              label="Beds by state"
              value=""
              onChange={(k) => act.goTo('beds', k)}
              items={[
                { key: 'available', label: 'Free', count: beds.filter((b) => bedState(b) === 'available').length, state: 'done' },
                { key: 'occupied', label: 'Occupied', count: beds.filter((b) => bedState(b) === 'occupied').length, state: 'occupied' },
                { key: 'cleaning', label: 'Cleaning', count: beds.filter((b) => bedState(b) === 'cleaning').length, state: 'blocked' },
              ]}
            />
          </HmsPanel>
        )}
      </div>
    </div>
  );
};
