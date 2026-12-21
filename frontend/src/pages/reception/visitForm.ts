// "New visit" pop-up: the rules of the short registration form (no service imports, so they can be tested).

export interface QuickForm {
  name: string;
  gender: string;
  age: string;
  phone: string;
}

export interface PatientLike {
  uhid: string;
  firstName: string;
  lastName?: string;
  phone: string;
  age?: number;
}

/** "Priya Mehta Shah" → first "Priya", last "Mehta Shah". */
export const splitName = (full: string) => {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  return { first: parts[0] || '', last: parts.slice(1).join(' ') };
};

const digitsOf = (s: string) => s.replace(/\D/g, '');

/** The first missing piece, or '' when the patient can be registered (same rules as the full form). */
export const quickRegisterError = (f: QuickForm): string => {
  if (!f.name.trim()) return 'Enter the patient name';
  if (!f.gender) return 'Choose a gender';
  if (!(Number(f.age) > 0)) return 'Enter the age';
  if (digitsOf(f.phone).slice(-10).length < 10) return 'Enter a 10-digit mobile number';
  if (!splitName(f.name).last) return 'Enter the surname as well (first name and surname)';   // the server refuses a blank surname (integration R8)
  return '';
};

/** Existing patients who may be this same person: the same name and an age within a year. (18 Dec 2026: the same
 *  mobile alone is not a duplicate any more — a family may share one mobile; see sameMobile.) */
export const possibleDuplicates = <P extends PatientLike>(patients: P[], f: QuickForm): P[] => {
  const name = f.name.trim().toLowerCase().replace(/\s+/g, ' ');
  const age = Number(f.age) || 0;
  return patients
    .filter((p) => {
      const pName = `${p.firstName} ${p.lastName || ''}`.trim().toLowerCase().replace(/\s+/g, ' ');
      return name.length > 3 && pName === name && (!age || !p.age || Math.abs(p.age - age) <= 1);
    })
    .slice(0, 3);
};

/** A mobile as its last 10 digits ('' when fewer), the way the server compares mobiles (patients/family.py). */
export const lastTen = (phone: string): string => {
  const d = digitsOf(phone || '');
  return d.length >= 10 ? d.slice(-10) : '';
};

/** Everyone on this mobile among the given patients, however the number was typed (no cap). How many a mobile may
 *  hold is the server's rule; the desk reads it from GET /patients/mobile/ (useMobileFamily). */
export const sameMobile = <P extends { phone: string }>(patients: P[], phone: string): P[] => {
  const key = lastTen(phone);
  return key ? patients.filter((p) => lastTen(p.phone) === key) : [];
};

/** What the receptionist typed in the search box becomes the name or the mobile of the new patient. */
export const prefillFromQuery = (q: string): QuickForm => {
  const t = q.trim();
  return /\d{6,}/.test(t) ? { name: '', gender: '', age: '', phone: t } : { name: t, gender: '', age: '', phone: '' };
};
