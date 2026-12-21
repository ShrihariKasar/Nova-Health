// The body sent to POST /patients/ when the desk saves a patient (integration R6, docs/HEALTHRAY_GAP.md 28.1).
// The server creates the patient, or, when the UHID exists, updates it with every field sent; so only what the desk
// actually filled in is sent. Before this, an empty blood group went as "O+", an empty gender as "MALE", a missing
// birth date as 1990-01-01 and the patient's own mobile as the emergency phone, overwriting real records on edit.
// The server requires a birth date: when only the age is known it is 1 January of that year (an approximate date).
// Pure (no server call), so the tests can load it.
import type { SharedPatient } from './patientJourneyService';

export interface PatientSyncBody {
  uhid: string;
  firstName: string;
  lastName: string;
  phoneNumber: string;
  dateOfBirth?: string;
  gender?: string;
  bloodGroup?: string;
  emergencyContactName?: string;
  allergies: string[];
  chronicConditions: string[];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const patientSyncBody = (p: SharedPatient, today: Date = new Date()): PatientSyncBody => {
  const body: PatientSyncBody = {
    uhid: p.uhid,
    firstName: (p.firstName || '').trim(),
    lastName: (p.lastName || '').trim(),
    phoneNumber: (p.phone || '').trim(),
    allergies: p.allergies || [],
    chronicConditions: p.chronicConditions || [],
  };
  const dob = (p.dob || '').trim();
  const age = Number(p.age) || 0;
  if (ISO_DATE.test(dob)) body.dateOfBirth = dob;
  else if (!dob && age > 0) body.dateOfBirth = `${today.getFullYear() - age}-01-01`;   // a date in another format is kept on the server
  const gender = String(p.gender || '').trim();
  if (gender) body.gender = gender.toUpperCase();
  const blood = (p.bloodGroup || '').trim();
  if (blood && blood.toLowerCase() !== 'unknown') body.bloodGroup = blood;
  const emergency = (p.emergencyContact || '').trim();
  if (emergency) body.emergencyContactName = emergency;
  return body;
};

/** A NEW patient (integration R10): the same body without a UHID, so the server gives the next one. The browser cannot
 *  number patients: it does not see other desks' patients, and POST /patients/ with a UHID that exists updates that
 *  patient, so a browser-made number could overwrite someone else's record. */
export const newPatientBody = (p: SharedPatient, today: Date = new Date()): Omit<PatientSyncBody, 'uhid'> => {
  const body: Partial<PatientSyncBody> = patientSyncBody(p, today);
  delete body.uhid;
  return body as Omit<PatientSyncBody, 'uhid'>;
};

/** Why a new patient could not be registered (nothing was saved), in plain words. */
export const createPatientError = (err: unknown): string => {
  const res = (err as { response?: { status?: number; data?: unknown } })?.response;
  if (!res) return 'Could not register: cannot reach the hospital server. Nothing was saved.';
  if (res.status === 400 && res.data && typeof res.data === 'object') {
    const [field, msgs] = Object.entries(res.data as Record<string, unknown>)[0] || [];
    const msg = Array.isArray(msgs) ? msgs[0] : msgs;
    if (field && typeof msg === 'string') return `Could not register: ${field}: ${msg}`;
  }
  return 'Could not register the patient. Nothing was saved.';
};

/** Why a record (a handover, an outside report, a contact) was not saved, in plain words (integration Job A, Task 5):
 *  the server's reason for a refused form or role, a plain line when the server cannot be reached, and no internals for
 *  a server fault. Nothing is ever kept in the browser instead. */
export const saveError = (err: unknown, what: string): string => {
  const res = (err as { response?: { status?: number; data?: unknown } })?.response;
  if (!res) return `Could not save the ${what}: cannot reach the hospital server. Nothing was saved.`;
  if (res.status && res.status < 500 && res.data && typeof res.data === 'object') {
    const data = res.data as Record<string, unknown>;
    if (typeof data.detail === 'string') return `Could not save the ${what}: ${data.detail}`;
    const [field, msgs] = Object.entries(data)[0] || [];
    const msg = Array.isArray(msgs) ? msgs[0] : msgs;
    if (field && typeof msg === 'string') return `Could not save the ${what}: ${field}: ${msg}`;
  }
  return `Could not save the ${what}. Nothing was saved.`;
};
