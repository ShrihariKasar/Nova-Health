// Sign-in page and new accounts (docs/HEALTHRAY_GAP.md section 27; plan Task 1). Rules only, no screens:
// - the checks for "Register your hospital" (a hospital asks; the owner approves it on /owner, or a self sign-up server
//   creates it at once). "Request access" was removed 13 Dec 2026: the Hospital Admin creates every staff login;
// - the request status pill on the owner page, the server refusals in plain words, and the brand panel's words.
// Each error says how to put it right, in the words of the field. Calls: services/accountRequestService.ts.
import type { HmsState } from '../../components/hms';

export type FieldErrors = Record<string, string>;

export interface RegisterForm {
  hospitalName: string;
  city: string;
  contactName: string;
  email: string;
  phone: string;
  /** optional; digits only */
  beds: string;
  note: string;
  /** hidden trap field: people never see it, so it stays empty; a filled one is dropped by the server */
  website: string;
}

/** What the left panel of the sign-in pages says: our own words (no third-party wording, art or badges). */
export const BRAND = {
  title: 'Hospital Management System',
  promise: 'One place for every desk in your hospital, from the front desk to discharge.',
  points: [
    'OPD, appointments and the front desk',
    'Wards, beds, OT and emergency',
    'Pharmacy, laboratory and radiology',
    'Billing, accounts and HR',
  ],
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NOTE_MAX = 500;

/** An Indian mobile number: spaces and dashes, a leading +91 or 0 are allowed. */
const mobileOk = (s: string): boolean => {
  const digits = s.replace(/[\s-]/g, '').replace(/^\+91/, '').replace(/^0/, '');
  return /^[6-9]\d{9}$/.test(digits);
};

export const checkRegister = (f: RegisterForm): FieldErrors => {
  const e: FieldErrors = {};
  if (f.hospitalName.trim().length < 3) e.hospitalName = 'Enter the hospital name.';
  if (!f.city.trim()) e.city = 'Enter the city.';
  if (f.contactName.trim().length < 2) e.contactName = 'Enter your name.';
  if (!EMAIL.test(f.email.trim())) e.email = 'Enter a valid email.';
  if (!mobileOk(f.phone)) e.phone = 'Enter a 10-digit mobile number.';
  if (f.beds.trim() && !/^\d{1,5}$/.test(f.beds.trim())) e.beds = 'Enter the number of beds, or leave it empty.';
  if (f.note.length > NOTE_MAX) e.note = `Keep the note under ${NOTE_MAX} characters.`;
  return e;
};

/** Moves focus to the first field with an error, in the order the fields are shown. */
export const focusFirstError = (errors: FieldErrors, order: string[], prefix: string) => {
  const first = order.find((k) => errors[k]);
  if (first) window.setTimeout(() => document.getElementById(`${prefix}-${first}`)?.focus(), 0);
};

/** Server errors for fields this form does not show go to the notice at the top. */
export const topError = (errors: FieldErrors, shown: string[]): string =>
  Object.entries(errors).filter(([k]) => !shown.includes(k)).map(([, v]) => v).join(' ');

export type RequestStatus = 'PENDING' | 'APPROVED' | 'DECLINED';
export type RequestFilter = RequestStatus | 'ALL';

/** The owner's request list, filtered by status ('ALL' keeps every request). */
export const requestFilter = <R extends { status: RequestStatus }>(rows: R[], filter: RequestFilter): R[] =>
  filter === 'ALL' ? rows : rows.filter((r) => r.status === filter);

/** How many requests there are of each status, for the filter chips. */
export const requestCounts = (rows: { status: RequestStatus }[]): Record<RequestFilter, number> => ({
  PENDING: rows.filter((r) => r.status === 'PENDING').length,
  APPROVED: rows.filter((r) => r.status === 'APPROVED').length,
  DECLINED: rows.filter((r) => r.status === 'DECLINED').length,
  ALL: rows.length,
});

/** A hospital request's status on the owner page, as a sentence-case pill. */
export const requestPill = (status: string): { state: HmsState; label: string } => {
  if (status === 'APPROVED') return { state: 'done', label: 'Approved' };
  if (status === 'DECLINED') return { state: 'neutral', label: 'Declined' };
  return { state: 'new', label: 'Waiting' };
};

/** A refused call in plain words. The server's own field errors are kept; otherwise the HTTP status decides. A 404 means
 *  this server has no request endpoints yet (the backend comes after the frontend: gap doc section 27.1). */
export const requestError = (status: number | undefined, data: unknown): FieldErrors => {
  const errors = (data as { errors?: unknown } | null)?.errors;
  if (errors && typeof errors === 'object' && Object.keys(errors).length) return errors as FieldErrors;
  if (status === undefined) return { '': 'Could not reach the hospital server. Check your connection and try again.' };
  if (status === 404) return { '': 'This server does not take requests yet.' };
  if (status === 403) return { '': 'Wrong owner key.' };
  return { '': 'The server could not take the request. Try again.' };
};
