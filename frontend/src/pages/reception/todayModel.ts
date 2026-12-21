// Reception "Today" dashboard: everything is worked out from data the desk already holds (no server calls).
// Kept free of service imports so it can be tested and reused.
import { stageOf, sameDoctor } from './stages';
import type { HmsState } from '../../components/hms/HmsParts';

/* The fields used here (structural subsets of the shared journey types). */
export interface QueueLike {
  token: number;
  id?: string;
  patient: string;
  uhid: string;
  doctor: string;
  room?: string;
  status: string;
  callingStatus?: string;
  awaitingReports?: boolean;
  feePaid?: boolean;
  totalFee?: number;
  priority?: string;
  waitingStartTime?: string;
}
export interface ApptLike { id: string; patient: string; uhid: string; date: string; slot: string; status: string; visitType: string; doctor: string }
export interface FollowLike { id: string; uhid: string; patientName: string; doctorName: string; followUpDate: string; status: string }
export interface DoctorLike { id: string; name: string; room?: { name?: string; roomNumber?: string } | null }
export interface BlockLike { doctor: string; date: string; allDay: boolean; from?: string; to?: string; reason: string }

export const slotToMinutes = (slot: string): number | null => {
  const m = /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(slot || '');
  if (!m) return null;
  return ((Number(m[1]) % 12) + (m[3].toUpperCase() === 'PM' ? 12 : 0)) * 60 + Number(m[2]);
};

/** When the token was issued: waiting start, else the timestamp inside a desk id (tok-/apt-<ms>). */
export const issuedAt = (t: QueueLike): Date | null => {
  if (t.waitingStartTime) {
    const d = new Date(t.waitingStartTime);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const m = /(\d{13})/.exec(t.id || '');
  return m ? new Date(Number(m[1])) : null;
};

/** 2026-11-12 → 12 Nov */
export const shortDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

const cancelled = (t: QueueLike) => t.status === 'NO_SHOW' || t.status === 'CANCELLED';
const rank = (t: QueueLike) => (t.priority === 'EMERGENCY' || t.status === 'EMERGENCY' ? 0 : t.priority === 'URGENT' || t.priority === 'VIP' ? 1 : 2);
const isWaitingNow = (t: QueueLike) => stageOf(t) === 'waiting' && !cancelled(t);

/* ------------------------------------------------------------------ */

export type AttentionKind = 'fee-due' | 'long-wait' | 'late' | 'follow-up';
export interface AttentionItem {
  key: string;
  kind: AttentionKind;
  title: string;
  detail: string;
  state: HmsState;
  /** what the row button acts on */
  token?: QueueLike;
  appointment?: ApptLike;
  followUp?: FollowLike;
}

/** Problems the desk should act on now, most urgent first: money after the visit, long waits, late arrivals, overdue follow-ups. */
export function needsAttention(i: { queue: QueueLike[]; appointments: ApptLike[]; followUps: FollowLike[]; now: number; today: string; longWaitMin: number }): AttentionItem[] {
  const nowMin = new Date(i.now).getHours() * 60 + new Date(i.now).getMinutes();
  const fee = i.queue
    .filter((t) => stageOf(t) === 'checkout')
    .map<AttentionItem>((t) => ({ key: `fee:${t.token}`, kind: 'fee-due', title: t.patient, detail: `Seen by ${t.doctor.replace(/\s*\(.*\)$/, '')} · fee Rs. ${t.totalFee || 0} not paid`, state: 'danger', token: t }));
  const waits = i.queue
    .filter(isWaitingNow)
    .map((t) => ({ t, w: issuedAt(t) ? Math.round((i.now - issuedAt(t)!.getTime()) / 60000) : null }))
    .filter((x) => x.w !== null && x.w > i.longWaitMin)
    .sort((a, b) => (b.w || 0) - (a.w || 0))
    .map<AttentionItem>(({ t, w }) => ({ key: `wait:${t.token}`, kind: 'long-wait', title: t.patient, detail: `Waiting ${w} min for ${t.doctor.replace(/\s*\(.*\)$/, '')}`, state: 'danger', token: t }));
  const late = i.appointments
    .filter((a) => a.date === i.today && a.status === 'BOOKED' && (slotToMinutes(a.slot) ?? Infinity) + 15 < nowMin)
    .sort((a, b) => (slotToMinutes(a.slot) ?? 0) - (slotToMinutes(b.slot) ?? 0))
    .map<AttentionItem>((a) => ({ key: `late:${a.id}`, kind: 'late', title: a.patient, detail: `Booked ${a.slot} with ${a.doctor} · ${nowMin - (slotToMinutes(a.slot) ?? nowMin)} min late`, state: 'waiting', appointment: a }));
  const follow = i.followUps
    .filter((f) => f.status === 'PENDING_BOOKING' && f.followUpDate < i.today)
    .map<AttentionItem>((f) => ({ key: `fu:${f.id}`, kind: 'follow-up', title: f.patientName, detail: `Follow-up with ${f.doctorName} was due ${shortDate(f.followUpDate)} · not booked`, state: 'waiting', followUp: f }));
  return [...fee, ...waits, ...late, ...follow];
}

/** The next patients the desk can call to the chamber: ready (or any waiting without the server), priority first. */
export function nextToCall<T extends QueueLike>(queue: T[], o: { server: boolean; limit?: number }): T[] {
  return queue
    .filter((t) => isWaitingNow(t) && (!o.server || t.status === 'READY_FOR_DOCTOR'))
    .sort((a, b) => rank(a) - rank(b) || a.token - b.token)
    .slice(0, o.limit ?? 3);
}

export interface DoctorRow { id: string; name: string; room: string; state: 'in' | 'leave' | 'away'; note: string; seeing: number | null; waiting: number; seen: number; capacity: number }

/** One row per OPD doctor: in / on leave / away now, chamber, who they are seeing, waiting and seen today. */
export function doctorsToday(i: { doctors: DoctorLike[]; queue: QueueLike[]; blocks: BlockLike[]; today: string; nowMin: number; capacity: (name: string) => number }): DoctorRow[] {
  return i.doctors.map((d) => {
    const mine = i.queue.filter((t) => sameDoctor(t.doctor, d.name) && !cancelled(t));
    const block = i.blocks.find((b) => b.date === i.today && sameDoctor(b.doctor, d.name) && (b.allDay || ((slotToMinutes(b.from || '') ?? -1) <= i.nowMin && i.nowMin <= (slotToMinutes(b.to || '') ?? -1))));
    const seeing = mine.find((t) => t.status === 'IN_CONSULTATION' || (t.callingStatus === 'CALLING' && t.status !== 'COMPLETED'));
    return {
      id: d.id,
      name: d.name,
      room: d.room ? d.room.name || d.room.roomNumber || '—' : '—',
      state: block ? (block.allDay ? 'leave' : 'away') : 'in',
      note: block ? `${block.reason}${block.allDay ? '' : ` until ${block.to}`}` : '',
      seeing: seeing ? seeing.token : null,
      waiting: mine.filter(isWaitingNow).length,
      seen: mine.filter((t) => t.status === 'COMPLETED').length,
      capacity: i.capacity(d.name),
    };
  });
}

/** Booked patients due within the next hour (late ones are under "Needs attention"). */
export function arrivingNextHour<T extends ApptLike>(appts: T[], o: { today: string; nowMin: number }): T[] {
  return appts
    .filter((a) => a.date === o.today && a.status === 'BOOKED')
    .filter((a) => { const m = slotToMinutes(a.slot); return m !== null && m >= o.nowMin && m <= o.nowMin + 60; })
    .sort((a, b) => (slotToMinutes(a.slot) ?? 0) - (slotToMinutes(b.slot) ?? 0));
}

/** Tokens issued per hour today, for the small flow chart. */
export function tokensByHour(queue: QueueLike[], o: { today: string; from: number; to: number }): { label: string; value: number }[] {
  const out: { label: string; value: number }[] = [];
  for (let hr = o.from; hr < o.to; hr++) out.push({ label: String(hr), value: 0 });
  for (const t of queue) {
    const d = issuedAt(t);
    if (!d) continue;
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (iso !== o.today) continue;
    const slot = out.find((b) => Number(b.label) === d.getHours());
    if (slot) slot.value += 1;
  }
  return out;
}
