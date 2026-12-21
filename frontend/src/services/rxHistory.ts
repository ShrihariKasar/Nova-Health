// OPD prescription history from the hospital server (Job A Task 6, 7 Dec 2026): GET /opd/prescriptions/?uhid= (one
// patient, every day) or ?since= (everyone's from a day on). Pure rules here, so they can be tested without a browser;
// the calls are OpdRecords.prescriptionHistory / prescriptionsSince in opdRecords.ts.
import type { SharedPrescription } from './patientJourneyService';
import { ageFromDob } from '../lib/age';

/** One row of GET /opd/prescriptions/ (backend apps/opd/views.py history_dict). */
export interface ApiRxHistory {
  number: string;
  date: string;
  doctor: string;
  department: string;
  diagnosis: string;
  advice: string;
  chamber: string;
  visitId: string;
  chiefComplaint: string;
  patient: { uhid: string; name: string; gender: string; dob: string | null };
  items: Array<{ line: number; name: string; dose: string; frequency: string; days: number; route: string; timing: string; instructions: string; clinicDose: boolean }>;
  dispenseOrders: Array<{ number: string; status: string; total: number; paymentStatus: string }>;
}


/** A server prescription in the shape the doctor, nurse and assistant screens read (same as today's, OpdApi). */
export const historyToPrescription = (r: ApiRxHistory, today: Date = new Date()): SharedPrescription => ({
  id: `rx-${r.number}`,
  prescriptionNo: r.number,
  uhid: r.patient.uhid,
  patientName: r.patient.name,
  age: ageFromDob(r.patient.dob, today),
  gender: r.patient.gender,
  doctorName: r.doctor,
  doctorSpecialization: r.department,
  chamber: r.chamber,
  date: r.date,
  diagnosis: r.diagnosis,
  chiefComplaints: r.chiefComplaint,
  advice: r.advice || undefined,
  tokenId: r.visitId,
  isDispensed: r.dispenseOrders.some((o) => o.status === 'DISPENSED'),
  items: r.items.map((i) => ({ medicineName: i.name, dosage: i.dose, frequency: i.frequency, durationDays: i.days, timing: i.timing || undefined, instructions: i.instructions || undefined })),
});

/** Today's prescriptions (live, refreshed every few seconds) plus the history, one row per prescription number. */
export const mergePrescriptions = (today: SharedPrescription[], history: SharedPrescription[]): SharedPrescription[] => {
  const seen = new Set(today.map((r) => r.prescriptionNo));
  return [...today, ...history.filter((r) => !seen.has(r.prescriptionNo))];
};
