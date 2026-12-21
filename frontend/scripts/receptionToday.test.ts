// Reception "Today" dashboard: what needs attention, who is next, doctors, arrivals, flow, counter.
import * as fs from 'fs';
import * as path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ PASSED: ${message}`);
  }
}
const h = React.createElement;
const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf-8');
(globalThis as unknown as { window: unknown }).window = { localStorage: { getItem: () => null, setItem: () => {} }, addEventListener: () => {}, removeEventListener: () => {} };

const M = await import('../src/pages/reception/todayModel');
console.log('🧪 RECEPTION TODAY\n');

const TODAY = '2026-12-03';
const at = (hh: number, mm: number) => new Date(2026, 11, 3, hh, mm).getTime();
const NOW = at(11, 0);
const NOW_MIN = 11 * 60;
const q = (p: Record<string, unknown>) => ({ token: 1, patient: 'P', uhid: 'U', doctor: 'Dr. Rao (Medicine)', room: 'Room 2', status: 'WAITING', feePaid: true, totalFee: 0, ...p });
const queue = [
  q({ token: 1, patient: 'Amit', status: 'WAITING', waitingStartTime: new Date(at(10, 10)).toISOString() }),           // 50 min: long wait
  q({ token: 2, patient: 'Neha', status: 'COMPLETED', feePaid: false, totalFee: 300 }),                                  // fee due after seeing
  q({ token: 3, patient: 'Kavita', status: 'READY_FOR_DOCTOR', waitingStartTime: new Date(at(10, 50)).toISOString() }),
  q({ token: 4, patient: 'Rakesh', status: 'READY_FOR_DOCTOR', priority: 'URGENT', waitingStartTime: new Date(at(10, 55)).toISOString() }),
  q({ token: 5, patient: 'Mohan', status: 'IN_CONSULTATION', doctor: 'Dr. Rao (Medicine)' }),
  q({ token: 6, patient: 'Sita', status: 'READY_FOR_DOCTOR', doctor: 'Dr. Shah', waitingStartTime: new Date(at(10, 58)).toISOString() }),
  q({ token: 7, patient: 'Ravi', status: 'CANCELLED' }),
];
const appts = [
  { id: 'a1', patient: 'Meena', uhid: 'U9', date: TODAY, slot: '10:30 AM', status: 'BOOKED', visitType: 'FOLLOW_UP', doctor: 'Dr. Rao' },   // late
  { id: 'a2', patient: 'Rohan', uhid: 'U8', date: TODAY, slot: '11:15 AM', status: 'BOOKED', visitType: 'NEW', doctor: 'Dr. Shah' },      // next hour
  { id: 'a3', patient: 'Pooja', uhid: 'U7', date: TODAY, slot: '01:00 PM', status: 'BOOKED', visitType: 'NEW', doctor: 'Dr. Shah' },      // later
  { id: 'a4', patient: 'Old', uhid: 'U6', date: '2026-12-02', slot: '11:30 AM', status: 'BOOKED', visitType: 'NEW', doctor: 'Dr. Shah' },  // other day
];
const follows = [
  { id: 'f1', uhid: 'U5', patientName: 'Lata', doctorName: 'Dr. Rao', followUpDate: '2026-12-01', status: 'PENDING_BOOKING' },          // overdue
  { id: 'f2', uhid: 'U4', patientName: 'Gita', doctorName: 'Dr. Rao', followUpDate: '2026-12-09', status: 'PENDING_BOOKING' },          // not yet
];

/* needs attention */
const att = M.needsAttention({ queue, appointments: appts, followUps: follows, now: NOW, today: TODAY, longWaitMin: 30 });
const kinds = att.map((a) => `${a.kind}:${a.title}`);
assert(kinds.join('|') === 'fee-due:Neha|long-wait:Amit|late:Meena|follow-up:Lata', `attention, most urgent first (${kinds.join(', ')})`);
assert(att.find((a) => a.kind === 'long-wait')!.detail.includes('50 min'), 'long wait shows the minutes');
assert(att.find((a) => a.kind === 'late')!.detail.includes('30 min'), 'late appointment shows how late');
assert(att.find((a) => a.kind === 'follow-up')!.detail.includes('due 1 Dec'), 'follow-up date reads "1 Dec"');
assert(M.needsAttention({ queue: [], appointments: [], followUps: [], now: NOW, today: TODAY, longWaitMin: 30 }).length === 0, 'nothing wrong → empty list (the page says "All clear")');

/* next to call */
const next = M.nextToCall(queue, { server: true });
assert(next.map((t) => t.token).join(',') === '4,3,6', 'next to call: ready only, priority first, then token order, at most 3');
assert(M.nextToCall(queue, { server: false }).map((t) => t.token)[0] === 4, 'without the server any waiting patient can be called');

/* doctors today */
const docs = M.doctorsToday({
  doctors: [{ id: 'd1', name: 'Dr. Rao', room: { name: 'Room 2' } }, { id: 'd2', name: 'Dr. Shah', room: null }, { id: 'd3', name: 'Dr. Mehta', room: null }],
  queue, blocks: [{ doctor: 'Dr. Mehta', date: TODAY, allDay: true, reason: 'Leave' }], today: TODAY, nowMin: NOW_MIN, capacity: (n: string) => (n === 'Dr. Rao' ? 30 : 0),
});
const rao = docs.find((d) => d.name === 'Dr. Rao')!;
assert(rao.state === 'in' && rao.seeing === 5 && rao.waiting === 3 && rao.seen === 1 && rao.capacity === 30 && rao.room === 'Room 2', `Dr. Rao: in, seeing #05, 3 waiting, 1 seen, 30 capacity (${JSON.stringify(rao)})`);
assert(docs.find((d) => d.name === 'Dr. Mehta')!.state === 'leave', 'doctor on leave today');
assert(docs.find((d) => d.name === 'Dr. Shah')!.seeing === null && docs.find((d) => d.name === 'Dr. Shah')!.capacity === 0, 'free doctor, capacity not set');

/* arriving next hour */
const arr = M.arrivingNextHour(appts, { today: TODAY, nowMin: NOW_MIN });
assert(arr.map((a) => a.patient).join(',') === 'Rohan', 'arriving next hour: booked today within 60 minutes, not late ones, not other days');

/* flow by hour */
const hours = M.tokensByHour(queue, { today: TODAY, from: 8, to: 20 });
assert(hours.length === 12 && hours.find((b) => b.label === '10')!.value === 4, 'tokens per hour, 8:00–20:00');

/* shared parts */
const parts = await import('../src/components/hms/HmsParts');
const panel = renderToStaticMarkup(h(parts.HmsPanel, { title: 'Needs attention', count: 3, action: h('button', null, 'See all') }, 'body'));
assert(panel.includes('<section') && panel.includes('Needs attention') && />3</.test(panel) && panel.includes('See all'), 'panel: titled section with count and action');
const bars = renderToStaticMarkup(h(parts.HmsMiniBars, { label: 'Tokens per hour', items: [{ label: '9', value: 2 }, { label: '10', value: 5 }, { label: '11', value: 0 }] }));
assert(bars.includes('role="img"') && bars.includes('aria-label="Tokens per hour: 9:00 2, 10:00 5, 11:00 0"'), 'bars: one sentence for screen readers');
assert(bars.includes('var(--primary)') && bars.includes('var(--st-new-bg)'), 'bars: busiest hour in the main colour');

/* wiring */
const view = read('src/pages/reception/RecTodayView.tsx');
assert(/act\.callToken\(/.test(view) && /act\.collectFee\(/.test(view) && /act\.reassign\(/.test(view) && /act\.book\(/.test(view) && /act\.goTo\('appointments'/.test(view), 'every row button reuses an existing desk action');
assert(!/opdActions\.|patientJourneyService\.(add|update|save|set|remove|record)/.test(view), 'the dashboard makes no server calls of its own');
assert(/beds\.length > 0 &&/.test(view), 'beds card only when a day-care ward exists');
assert(!/onClick=\{\(\) => act\.walkIn\(\)\}/.test(view) && !/onClick=\{\(\) => act\.book\(\)\}/.test(view), 'no button repeats one from the page header (Walk-in token, Book appointment)');
assert(/All clear/.test(view) && /No patients yet today/.test(view), 'helpful empty states');
const ws = read('src/pages/reception/ReceptionDeskWorkspace.tsx');
assert(/v2 && activeTab === 'today' && <RecTodayView/.test(ws) && /\{!v2 && \(\s*<HmsKpiRow/.test(ws), 'new look: Today shows the dashboard; KPI cards stay for the old look only');

const raw = (view.match(/#[0-9a-fA-F]{6}\b|rgba?\(/g) || []).length;
assert(raw === 0, 'dashboard uses tokens only');
console.log('\n✅ reception today OK');
