// IPD in the new look (docs/HEALTHRAY_GAP.md section 18): the stages of a stay, the vitals grid and the medication chart
// at the top of the patient record, and the discharge summary print page. Types only, so it can be tested.
import type { InpatientVitalsRecord, MedicationAdministrationRecord } from '../../services/ipdService';
import type { HmsState } from '../../components/hms/HmsParts';

/** ipd/models.IN_HOSPITAL_STATUSES: a stay the ward is still caring for. */
export const IN_HOSPITAL = ['ADMITTED', 'OBSERVATION', 'PRE_OP', 'IN_OT', 'POST_OP', 'DISCHARGE_INITIATED'];

export type StayStage = 'admitted' | 'care' | 'pending' | 'discharged';
export const STAY_STAGES: { key: StayStage; label: string; state: HmsState }[] = [
  { key: 'admitted', label: 'Admitted', state: 'new' },
  { key: 'care', label: 'In care', state: 'engaged' },
  { key: 'pending', label: 'Discharge pending', state: 'checkout' },
  { key: 'discharged', label: 'Discharged', state: 'done' },
];

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Admitted: on the ward under 24 hours. In care: longer, or already in observation, theatre or recovery. Discharge pending: discharge started.
 *  Discharged: left today, any way out. A stay that ended before today has no stage. */
export const stayStage = (a: { status: string; admissionDate: string; dischargeDate: string | null }, now: Date): StayStage | null => {
  if (!IN_HOSPITAL.includes(a.status)) return a.dischargeDate && sameDay(new Date(a.dischargeDate), now) ? 'discharged' : null;
  if (a.status === 'DISCHARGE_INITIATED') return 'pending';
  return a.status === 'ADMITTED' && now.getTime() - new Date(a.admissionDate).getTime() < 24 * 3600000 ? 'admitted' : 'care';
};

const hhmm = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const when = (d: Date, now: Date) => (sameDay(d, now) ? hhmm(d) : `${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} ${hhmm(d)}`);

export type GridCell = { text: string; flag: boolean };
type Vitals = Pick<InpatientVitalsRecord, 'recordedAt' | 'systolicBp' | 'diastolicBp' | 'pulseBpm' | 'heartRateBpm' | 'respiratoryRate' | 'respiratoryRateBpm'
  | 'temperatureF' | 'spo2Percent' | 'painScore' | 'mewsScore'>;
const num = (x: unknown) => (x === null || x === undefined || x === '' || Number.isNaN(Number(x)) ? null : Number(x));
const one = (x: unknown, out: (n: number) => boolean): GridCell => { const n = num(x); return n === null ? { text: '—', flag: false } : { text: String(n), flag: out(n) }; };

/** The vitals grid: the last 6 readings, oldest first; a cell outside the usual adult range is flagged. */
export const vitalsGrid = (rows: Vitals[], now: Date) => {
  const last = [...rows].sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime()).slice(-6);
  const ROWS: [string, (r: Vitals) => GridCell][] = [
    ['BP', (r) => {
      const s = num(r.systolicBp); const d = num(r.diastolicBp);
      return s === null ? { text: '—', flag: false } : { text: `${s}/${d ?? '—'}`, flag: s < 100 || s >= 160 || (d !== null && (d < 50 || d >= 100)) };
    }],
    ['Pulse', (r) => one(r.pulseBpm || r.heartRateBpm, (n) => n < 50 || n > 110)],
    ['Resp', (r) => one(r.respiratoryRate || r.respiratoryRateBpm, (n) => n < 10 || n > 24)],
    ['Temp °F', (r) => one(r.temperatureF, (n) => n < 96.8 || n >= 100.4)],
    ['SpO₂ %', (r) => one(r.spo2Percent, (n) => n < 94)],
    ['Pain', (r) => one(r.painScore, (n) => n >= 7)],
    ['MEWS', (r) => one(r.mewsScore, (n) => n >= 4)],
  ];
  return {
    times: last.map((r) => when(new Date(r.recordedAt), now)),
    rows: ROWS.map(([label, f]) => ({ label, cells: last.map(f) })),
  };
};

export type DoseCell = { text: string; state: HmsState } | null;
type Dose = Pick<MedicationAdministrationRecord, 'medicationOrderId' | 'medicationName' | 'dosage' | 'route' | 'scheduledTime' | 'status'>;

/** Today's medication chart: one row per drug, one column per dose time. A dose not given once its time has passed is Overdue. */
export const medicationChart = (rows: Dose[], now: Date) => {
  const today = rows.filter((r) => sameDay(new Date(r.scheduledTime), now));
  const slots = [...new Set(today.map((r) => hhmm(new Date(r.scheduledTime))))].sort();
  const drugs = new Map<string, { label: string; route: string; doses: Dose[] }>();
  for (const r of today) {
    const k = r.medicationOrderId || `${r.medicationName}|${r.dosage}`;
    if (!drugs.has(k)) drugs.set(k, { label: `${r.medicationName} ${r.dosage}`.trim(), route: r.route, doses: [] });
    drugs.get(k)!.doses.push(r);
  }
  const cellOf = (d: Dose): DoseCell => {
    if (d.status === 'GIVEN') return { text: 'Given', state: 'done' };
    if (d.status === 'MISSED') return { text: 'Missed', state: 'danger' };
    if (d.status === 'PATIENT_REFUSED') return { text: 'Refused', state: 'blocked' };
    if (d.status === 'HELD_BY_DOCTOR') return { text: 'Held', state: 'blocked' };
    return new Date(d.scheduledTime).getTime() < now.getTime() ? { text: 'Overdue', state: 'danger' } : { text: 'Due', state: 'waiting' };
  };
  return {
    slots,
    rows: [...drugs.values()].map((g) => ({
      label: g.label, route: g.route,
      cells: slots.map((s) => { const d = g.doses.find((x) => hhmm(new Date(x.scheduledTime)) === s); return d ? cellOf(d) : null; }),
    })),
  };
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
const para = (s: string) => esc(s).replace(/\r?\n/g, '<br>');

export interface DischargeSummaryPrint {
  hospital: string; number: string; patient: string; uhid: string; admissionNumber: string; ward: string; consultant: string;
  admitted: string; discharged: string; condition: string; finalDiagnosis: string; course: string; procedures: string; investigations: string;
  medicines: { name: string; dose?: string; frequency?: string; duration?: string; instructions?: string }[];
  diet: string; activity: string; redFlags: string; followUpDate: string; followUp: string; signedBy: string; signedAt: string;
}
/** The signed discharge summary the patient takes home (printed from the browser). Empty parts are left out. */
export const dischargeSummaryHtml = (v: DischargeSummaryPrint) => {
  const part = (title: string, body: string) => (body.trim() ? `<h2>${title}</h2><p>${para(body)}</p>` : '');
  const meds = v.medicines.length
    ? `<h2>Medicines to take at home</h2><table><tr><th>Medicine</th><th>Dose</th><th>How often</th><th>For</th><th>Notes</th></tr>${v.medicines
      .map((m) => `<tr><td>${esc(m.name)}</td><td>${esc(m.dose || '')}</td><td>${esc(m.frequency || '')}</td><td>${esc(m.duration || '')}</td><td>${esc(m.instructions || '')}</td></tr>`).join('')}</table>`
    : '';
  const follow = [v.followUpDate, v.followUp].filter((x) => x && x.trim()).join(' · ');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Discharge summary · ${esc(v.patient)}</title><style>
  body{font:13px system-ui,sans-serif;margin:32px;color:black}h1{font-size:18px;margin:0 0 2px}h2{font-size:13px;margin:16px 0 4px;text-transform:uppercase;letter-spacing:.03em}
  p{margin:0;line-height:1.5}.meta{display:grid;grid-template-columns:1fr 1fr;gap:4px 24px;margin:12px 0;padding:10px 0;border-top:1px solid silver;border-bottom:1px solid silver}
  table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:5px 6px;border-bottom:1px solid gainsboro}th{font-size:12px}
  .sig{display:flex;gap:40px;margin-top:48px}.sig div{flex:1;border-top:1px solid black;padding-top:6px;font-size:12px}</style></head><body>
  <h1>${esc(v.hospital)} · Discharge summary</h1><div>${esc(v.number)}</div>
  <div class="meta"><div>Patient: <b>${esc(v.patient)}</b> · ${esc(v.uhid)}</div><div>Admission: ${esc(v.admissionNumber)} · ${esc(v.ward)}</div>
  <div>Admitted: ${esc(v.admitted)} · Discharged: ${esc(v.discharged)}</div><div>Consultant: ${esc(v.consultant)} · Condition: ${esc(v.condition)}</div></div>
  ${part('Final diagnosis', v.finalDiagnosis)}${part('Course in hospital', v.course)}${part('Procedures', v.procedures)}${part('Key findings', v.investigations)}
  ${meds}${part('Diet', v.diet)}${part('Activity', v.activity)}${part('Come back at once if', v.redFlags)}${part('Follow-up', follow)}
  <div class="sig"><div>Signed by ${esc(v.signedBy)} · ${esc(v.signedAt)}<br>Consultant signature</div><div>Patient / attendant signature &amp; name</div></div>
  <script>window.print()</script></body></html>`;
};

/** The patient record's tabs in the new look: one area at a time. */
export type RecordTab = 'summary' | 'nursing' | 'doctor' | 'medicines' | 'tests' | 'papers' | 'discharge';
export const RECORD_TABS: { key: RecordTab; label: string }[] = [
  { key: 'summary', label: 'Summary' }, { key: 'nursing', label: 'Nursing' }, { key: 'doctor', label: 'Doctor' }, { key: 'medicines', label: 'Medicines' },
  { key: 'tests', label: 'Tests' }, { key: 'papers', label: 'Bill & papers' }, { key: 'discharge', label: 'Discharge' },
];
/** A care-team doctor without an IPD posting (`true`) and a doctor's assistant see fewer areas; the server checks too. */
export const recordTabsFor = (limited: boolean | 'assistant' | undefined): RecordTab[] =>
  limited === 'assistant' ? ['summary', 'doctor', 'nursing'] : limited ? ['summary', 'doctor', 'medicines', 'tests', 'nursing', 'discharge'] : RECORD_TABS.map((t) => t.key);
/** The tab the record opens on: the page's own work first (Medication, Doctor rounds), then the role's (nurse, doctor). */
export const firstRecordTab = (role: string, focus: 'care' | 'medication' | 'rounds', limited: boolean | 'assistant' | undefined): RecordTab => {
  const want: RecordTab = focus === 'medication' ? 'medicines' : focus === 'rounds' ? 'doctor'
    : ['NURSE', 'WARD_MANAGER'].includes(role) ? 'nursing' : ['DOCTOR', 'SURGEON', 'DOCTOR_ASSISTANT'].includes(role) ? 'doctor' : 'summary';
  return recordTabsFor(limited).includes(want) ? want : 'summary';
};

/* ---------- second pass (4 Dec 2026): the ward's work boards ---------- */

/** One dose on today's medicine round. `now`: due within the next hour; `overdue`: its time has passed and it was not given. */
export type MedRoundState = 'overdue' | 'now' | 'later' | 'done';
export type MedRoundItem = {
  key: string; admissionId: string; patient: string; bed: string; ward: string; medicine: string; route: string; time: Date;
  state: MedRoundState; status: string; highAlert: boolean; by: string | null;
};
type RoundDose = Dose & Pick<MedicationAdministrationRecord, 'administeredTime' | 'administeredByName' | 'isHighAlert' | 'isNarcotic'> & { id?: string };
type RoundPatient = { a: { id: string; patientName: string; bedNumber: string; wardName: string }; doses: RoundDose[] };

const DONE_TEXT: Record<string, string> = { GIVEN: 'Given', MISSED: 'Missed', PATIENT_REFUSED: 'Refused', HELD_BY_DOCTOR: 'Held' };

/** Today's medicine round for the whole ward: every patient's doses today, in time order. */
export const medRound = (patients: RoundPatient[], now: Date): MedRoundItem[] => {
  const items: MedRoundItem[] = [];
  for (const { a, doses } of patients) {
    doses.filter((d) => sameDay(new Date(d.scheduledTime), now)).forEach((d, i) => {
      const t = new Date(d.scheduledTime);
      const mins = (t.getTime() - now.getTime()) / 60000;
      const done = d.status !== 'SCHEDULED';
      const state: MedRoundState = done ? 'done' : mins < 0 ? 'overdue' : mins <= 60 ? 'now' : 'later';
      items.push({
        key: `${a.id}-${d.id || i}`, admissionId: a.id, patient: a.patientName, bed: a.bedNumber || '—', ward: a.wardName || '—',
        medicine: `${d.medicationName} ${d.dosage}`.trim(), route: d.route, time: t, state,
        status: done ? DONE_TEXT[d.status] || d.status : state === 'overdue' ? 'Overdue' : state === 'now' ? `Due in ${Math.max(1, Math.round(mins))} min` : 'Later today',
        highAlert: !!(d.isHighAlert || d.isNarcotic), by: done ? d.administeredByName : null,
      });
    });
  }
  return items.sort((x, y) => x.time.getTime() - y.time.getTime());
};
export const MED_ROUND_STATE: Record<MedRoundState, HmsState> = { overdue: 'danger', now: 'waiting', later: 'neutral', done: 'done' };
export const MED_ROUND_FILTERS: { key: 'give' | 'later' | 'done' | 'all'; label: string; state?: HmsState }[] = [
  { key: 'give', label: 'To give now', state: 'danger' }, { key: 'later', label: 'Later today' }, { key: 'done', label: 'Done', state: 'done' }, { key: 'all', label: 'All' },
];
export const medRoundMatch = (filter: string, state: MedRoundState) =>
  filter === 'all' || (filter === 'give' ? state === 'overdue' || state === 'now' : filter === state);

/** Doctor rounds: the patient's latest round, and whether a doctor has seen them today. */
export const roundStatus = (rounds: { roundTimestamp: string; doctorName: string }[], now: Date) => {
  const last = [...rounds].sort((x, y) => new Date(y.roundTimestamp).getTime() - new Date(x.roundTimestamp).getTime())[0];
  const at = last ? new Date(last.roundTimestamp) : null;
  return { last: at, by: last?.doctorName || '', seenToday: !!at && sameDay(at, now), when: at ? when(at, now) : '' };
};
