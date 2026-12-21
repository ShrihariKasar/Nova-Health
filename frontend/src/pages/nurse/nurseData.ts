// OPD Nurse station data: today's token queue (triage), day-care beds the front desk allocated, the nursing chart
// for those beds, doctor prescriptions to give in the treatment room, lab orders to collect and results to act on,
// emergency calls and shift handovers. Everything is the shared patient-journey store the Reception, Doctor and
// Assistant desks also use (lab orders come from the server when signed in); every count on the workspace — KPIs,
// sidebar pills, filter chips — is derived from this one hook.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  patientJourneyService,
  FlatCampusBed,
  NurseChartEntry,
  NurseHandover,
  NurseProcedure,
  SharedEmergencyAlert,
  SharedLabOrder,
  SharedPatient,
  SharedPrescription,
  SharedQueueToken,
} from '../../services/patientJourneyService';
import { LabApi, labApiMode } from '../../services/labService';
import { OpdRecords } from '../../services/opdRecords';
import { getDepartmentTariffMaster } from '../department/departmentWorkspaceStore';
import { OPD_DEPT, isDaycareBed, bedState, todayIso, issuedAt } from '../reception/receptionData';

const POLL_MS = 15000;
/** How far back the station's handover list goes (the server keeps them all). */
export const HANDOVER_DAYS = 30;

export interface NurseLabOrder extends SharedLabOrder {
  /** Cancelled on the server (the shared mapping shows these as ORDERED) */
  cancelled: boolean;
  /** Billing has cleared sample collection: true / false, or null when it cannot be known (offline demo) */
  billingOk: boolean | null;
  billingReason: string | null;
  rejectedReason: string | null;
  location: string;
}

export interface NurseData {
  queue: SharedQueueToken[];
  patients: SharedPatient[];
  labOrders: NurseLabOrder[];
  /** Day-care / observation beds (all states) */
  daycareBeds: FlatCampusBed[];
  /** Occupied day-care beds — the nurse's observation list */
  occupiedBeds: FlatCampusBed[];
  chart: NurseChartEntry[];
  procedures: NurseProcedure[];
  prescriptions: SharedPrescription[];
  /** The last 30 days of handovers, from the hospital's server */
  handovers: NurseHandover[];
  /** Set when the handover list could not be loaded from the server (the last list stays on screen) */
  handoversError: string | null;
  alerts: SharedEmergencyAlert[];
  doctors: string[];
  labOnline: boolean;
  labError: string | null;
  lastSync: Date;
  reload: () => void;
}

const toNurseOrder = (o: SharedLabOrder): NurseLabOrder => {
  const raw = labApiMode() ? LabApi.raw(o.id) : undefined;
  return {
    ...o,
    cancelled: raw?.status === 'CANCELLED',
    billingOk: raw?.billing ? raw.billing.collectionAllowed : null,
    billingReason: raw?.billing?.reason || null,
    rejectedReason: raw?.rejectedReason || null,
    location: raw?.location || '',
  };
};

const read = () => {
  const daycareBeds = patientJourneyService.getFlatBedsList().filter(isDaycareBed);
  return {
    queue: patientJourneyService.getQueue(),
    patients: patientJourneyService.getPatients(),
    labOrders: patientJourneyService.getLabOrders().filter((o) => o.category !== 'Radiology').map(toNurseOrder),
    daycareBeds,
    occupiedBeds: daycareBeds.filter((b) => bedState(b) === 'occupied' && !!b.bed.inpatientDetails),
    chart: patientJourneyService.getNurseChart(),
    procedures: patientJourneyService.getNurseProcedures(),
    prescriptions: patientJourneyService.getPrescriptions(),
    alerts: patientJourneyService.getEmergencyAlerts(),
    doctors: (getDepartmentTariffMaster(OPD_DEPT).doctorTariffs || []).map((d) => d.doctorName),
    labOnline: labApiMode(),
    labError: labApiMode() ? LabApi.lastError : null,
  };
};

export const useNurseData = (): NurseData => {
  const [state, setState] = useState(() => ({ ...read(), lastSync: new Date() }));
  const [handovers, setHandovers] = useState<{ list: NurseHandover[]; error: string | null }>({ list: [], error: null });
  // start-up sync fires several reload events at once; keep one request in flight and run at most one more after it
  const loading = useRef({ busy: false, again: false });
  const loadHandovers = useCallback(() => {
    const flags = loading.current;
    const run = () => {
      flags.busy = true;
      flags.again = false;
      OpdRecords.handoversSince(HANDOVER_DAYS)
        .then(
          (list) => setHandovers({ list, error: null }),
          () => setHandovers((prev) => ({ ...prev, error: 'Handovers could not be loaded from the hospital server. Showing the last list.' })),
        )
        .finally(() => {
          flags.busy = false;
          if (flags.again) run();
        });
    };
    if (flags.busy) flags.again = true;
    else run();
  }, []);
  const reload = useCallback(() => {
    setState({ ...read(), lastSync: new Date() });
    loadHandovers();
  }, [loadHandovers]);
  useEffect(loadHandovers, [loadHandovers]);

  useEffect(() => {
    const events = ['nh_data_sync', 'nh_lab_sync', 'nh_campus_updated', 'storage', 'focus'];
    events.forEach((e) => window.addEventListener(e, reload));
    const tick = window.setInterval(reload, POLL_MS);
    return () => {
      events.forEach((e) => window.removeEventListener(e, reload));
      window.clearInterval(tick);
    };
  }, [reload]);

  return { ...state, handovers: handovers.list, handoversError: handovers.error, reload };
};

/* ---------------- queue rules, stages and NEWS2: see triageRules.ts ---------------- */

export * from './triageRules';
import { bandOfScore, NEWS_BAND } from './triageRules';
import type { NewsResult } from './triageRules';

/** Triage done today, by anyone at the station (assessment time stamped when the patient was sent to the doctor). */
export const triagedToday = (t: SharedQueueToken) => {
  const at = t.assessment?.triagedAt;
  if (!at) return false;
  const d = new Date(at);
  return !Number.isNaN(d.getTime()) && isTodayDate(d);
};

/** Token issued → triage started, and triage started → sent to the doctor (minutes). */
const mins = (a?: Date | null, b?: string) => {
  if (!a || !b) return null;
  const d = new Date(b);
  return Number.isNaN(d.getTime()) ? null : Math.max(0, Math.round((d.getTime() - a.getTime()) / 60000));
};
export const timeToTriage = (t: SharedQueueToken) => mins(issuedAt(t), t.triageStartTime);
export const triageDuration = (t: SharedQueueToken) => (t.triageStartTime ? mins(new Date(t.triageStartTime), t.assessment?.triagedAt) : null);
export const avgMin = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null;
};


/* ---------------- dates & shift ---------------- */

export const isTodayDate = (d: Date) => {
  const n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
};
/** Prescription dates are written as the UTC date by the doctor desk; accept either calendar. */
export const isTodayIso = (iso?: string) => !!iso && (iso.slice(0, 10) === todayIso() || iso.slice(0, 10) === new Date().toISOString().slice(0, 10));
export const clock = (iso?: string) => {
  if (!iso) return '—';
  const d = new Date(iso.includes('T') || iso.length > 16 ? iso : iso.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};
export const minutesSince = (iso: string | undefined, now: number) => {
  if (!iso) return null;
  const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : Math.round((now - d.getTime()) / 60000);
};

/** Nursing roster: Morning 07–15, Evening 15–23, Night 23–07. */
export const SHIFTS = {
  MORNING: { label: 'Morning shift', hours: '07:00–15:00' },
  EVENING: { label: 'Evening shift', hours: '15:00–23:00' },
  NIGHT: { label: 'Night shift', hours: '23:00–07:00' },
} as const;
export type ShiftKey = keyof typeof SHIFTS;
export const currentShift = (d = new Date()): ShiftKey => {
  const h = d.getHours();
  return h >= 7 && h < 15 ? 'MORNING' : h >= 15 && h < 23 ? 'EVENING' : 'NIGHT';
};

/* ---------------- triage categories (5-level, Manchester style) ---------------- */

export type TriageCategory = 'IMMEDIATE' | 'VERY_URGENT' | 'URGENT' | 'STANDARD' | 'NON_URGENT';
export const CATEGORIES: { key: TriageCategory; label: string; tone: 'red' | 'amber' | 'blue' | 'green' | 'gray'; target: string; priority: 'EMERGENCY' | 'URGENT' | 'NORMAL' }[] = [
  { key: 'IMMEDIATE', label: 'Immediate', tone: 'red', target: 'Doctor now', priority: 'EMERGENCY' },
  { key: 'VERY_URGENT', label: 'Very urgent', tone: 'amber', target: 'Doctor within 10 min', priority: 'URGENT' },
  { key: 'URGENT', label: 'Urgent', tone: 'amber', target: 'Doctor within 60 min', priority: 'URGENT' },
  { key: 'STANDARD', label: 'Standard', tone: 'blue', target: 'Normal queue', priority: 'NORMAL' },
  { key: 'NON_URGENT', label: 'Non-urgent', tone: 'gray', target: 'Normal queue', priority: 'NORMAL' },
];
export const categoryOf = (k?: string) => CATEGORIES.find((c) => c.key === k);
/** What the early warning score suggests; the nurse makes the call. */
export const suggestedCategory = (r: NewsResult | null): TriageCategory | null => (!r ? null : r.band === 'HIGH' ? 'IMMEDIATE' : r.band === 'MEDIUM' ? 'VERY_URGENT' : r.band === 'LOW_MEDIUM' ? 'URGENT' : null);

/* ---------------- day-care beds & chart ---------------- */

export const chartKeyOf = (b: FlatCampusBed) => `${b.bed.id}|${b.bed.inpatientDetails?.ipdAdmissionNo || ''}`;
export const chartFor = (chart: NurseChartEntry[], b: FlatCampusBed) => {
  const k = chartKeyOf(b);
  return chart.filter((e) => e.chartKey === k).sort((a, z) => z.at.localeCompare(a.at));
};
/** Next observation is due one interval after the last reading (interval set by its NEWS2 band); no reading yet = due now. */
export const obsDue = (entries: NurseChartEntry[], now: number) => {
  const last = entries.find((e) => e.kind === 'READING');
  if (!last) return { last: null, dueIn: 0, intervalMin: null as number | null };
  const band = bandOfScore(last.news2);
  const intervalMin = band ? NEWS_BAND[band].intervalMin : 30;
  const since = minutesSince(last.at, now) ?? 0;
  return { last, dueIn: intervalMin - since, intervalMin };
};

/* ---------------- treatment room ---------------- */

/** Prescription lines that are given in the clinic (injections, drips, nebulisation), not taken home. */
export const isClinicItem = (name: string, extra = '') => /^(inj\b|inj\.|injection|iv\b|i\.v\.|infusion|neb\b|neb\.|nebul)/i.test(name.trim()) || /\b(stat|in clinic|in opd|before leaving)\b/i.test(extra);
export const kindOfItem = (name: string): NurseProcedure['kind'] => (/^neb/i.test(name.trim()) ? 'NEBULISATION' : /^(iv\b|i\.v\.|infusion)/i.test(name.trim()) || /\b(ns|rl|dns|saline)\b/i.test(name) ? 'IV_FLUID' : 'INJECTION');
export const PROC_KIND: Record<NurseProcedure['kind'], string> = {
  INJECTION: 'Injection',
  IV_FLUID: 'IV fluid',
  NEBULISATION: 'Nebulisation',
  DRESSING: 'Dressing',
  ECG: 'ECG',
  OTHER: 'Procedure',
};
export interface ClinicDose {
  key: string;
  rx: SharedPrescription;
  index: number;
  name: string;
  dose: string;
  done?: NurseProcedure;
}
export const clinicDoses = (prescriptions: SharedPrescription[], procedures: NurseProcedure[]): ClinicDose[] =>
  prescriptions
    .filter((rx) => isTodayIso(rx.date))
    .flatMap((rx) =>
      rx.items
        .map((it, index) => ({ it, index }))
        .filter(({ it }) => isClinicItem(it.medicineName, `${it.instructions || ''} ${it.timing || ''} ${it.frequency || ''}`))
        .map(({ it, index }) => ({
          key: `${rx.prescriptionNo}#${index}`,
          rx,
          index,
          name: it.medicineName,
          dose: [it.dosage, it.frequency, it.instructions].filter(Boolean).join(' · '),
          done: procedures.find((p) => p.rxNo === rx.prescriptionNo && p.rxItem === index),
        })),
    );

/* ---------------- lab ---------------- */

export const toCollect = (o: NurseLabOrder) => o.stage === 'ORDERED' && !o.cancelled;
export const inLab = (o: NurseLabOrder) => !o.cancelled && o.stage !== 'ORDERED' && o.stage !== 'REPORT_GENERATED';
export const isResult = (o: NurseLabOrder) => o.stage === 'REPORT_GENERATED';
export const criticalOpen = (o: NurseLabOrder) => isResult(o) && !!o.isFlaggedCritical && !o.criticalAcknowledged;
export const isOpdOrder = (o: NurseLabOrder) => !/^ipd|ward/i.test(o.location || '');

/** Station safety checks at every handover. */
export const HANDOVER_CHECKS = ['Crash cart checked and sealed', 'Emergency drugs in date', 'Oxygen cylinder full and suction working', 'Defibrillator self-test passed', 'Glucometer control test done', 'Sharps and biomedical waste cleared'];

/* ---------------- actions the views share ---------------- */

export interface NurseActions {
  notify: (msg: string, tone?: 'success' | 'error') => void;
  goTo: (tab: string, filter?: string, select?: string) => void;
  userName: string;
  callToTriage: (t: SharedQueueToken) => void;
  startTriage: (t: SharedQueueToken) => void;
  codeBlue: (preset?: { patientName?: string; uhid?: string; age?: number; gender?: string; location?: string; condition?: string; token?: number }) => void;
}
