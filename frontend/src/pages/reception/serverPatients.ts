// Reception patient directory: the hospital's patients from the server (integration R1, docs/HEALTHRAY_GAP.md 28.1).
// The desk's own list (patientJourneyService, this browser) only holds patients registered or used at this desk, so a
// desk on a new computer saw nobody. The server list is GET /patients/ (?q= searches UHID, name and mobile); it returns
// at most 30 rows, newest first, and no total. This desk's row is kept when both have the patient: it holds the dues
// and visits the server list does not. Pure rules here; the server call is useServerPatients.ts.
import type { SharedPatient } from '../../services/patientJourneyService';
import { ageFromDob } from '../../lib/age';

/** One row of GET /patients/ (apps/patients/serializers.py PatientSerializer). */
export interface ServerPatient {
  id: string;
  uhid: string;
  firstName: string;
  lastName: string;
  dateOfBirth?: string | null;
  gender?: string | null;
  bloodGroup?: string | null;
  phoneNumber?: string | null;
  email?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  address?: string | null;
  allergies?: string[];
  chronicConditions?: string[];
  createdAt?: string;
}

/** The most rows the server returns for one request. */
export const SERVER_PAGE = 30;


/** A server patient in the desk's shape. Desk-only fields (dues, visits, payer, ID) start empty: nothing is made up. */
export const fromServerPatient = (p: ServerPatient, today: Date = new Date()): SharedPatient => ({
  uhid: p.uhid,
  firstName: p.firstName || '',
  lastName: p.lastName || '',
  phone: p.phoneNumber || '',
  dob: p.dateOfBirth || '',
  age: ageFromDob(p.dateOfBirth, today),   // D6: null when not real (an unidentified patient is not "126 y")
  gender: p.gender || '',
  bloodGroup: p.bloodGroup || '',
  idType: '',
  idNumber: '',
  emergencyContact: [p.emergencyContactName, p.emergencyContactPhone].filter(Boolean).join(' · '),
  insurance: '',
  visitsCount: 0,
  outstandingDue: 0,
  allergies: p.allergies || [],
  chronicConditions: p.chronicConditions || [],
});

/** The desk's patients first, then the server's patients the desk does not have (one row per UHID). */
export const mergePatients = (local: SharedPatient[], server: SharedPatient[]): SharedPatient[] => {
  const seen = new Set(local.map((p) => p.uhid));
  return [...local, ...server.filter((p) => !seen.has(p.uhid))];
};

/** The patient with exactly this UHID (any case) from a GET /patients/?uhid= answer, which matches UHIDs that only
 *  contain it too (NH-001 also finds NH-0012). */
export const exactUhid = <T extends { uhid: string }>(rows: T[], uhid: string): T | undefined =>
  rows.find((p) => p.uhid.toLowerCase() === uhid.trim().toLowerCase());

/** What to ask the server for: '' = its newest patients, null = do not ask (one letter), else the trimmed search. */
export const serverQuery = (search: string): string | null => {
  const q = search.trim();
  return q.length === 1 ? null : q;
};

/** The line under the directory's heading, or '' when there is nothing to say. */
export const directoryNote = ({ count, query, failed }: { count: number; query: string; failed: boolean }): string => {
  if (failed) return 'Could not load patients from the hospital server. Only patients opened at this desk since sign-in are shown.';
  if (!query && count >= SERVER_PAGE) return `Showing the newest ${SERVER_PAGE} patients from the hospital list. Search to find anyone else.`;
  return '';
};
