// An age is shown only when it is real (D6 / D8, 12 Dec 2026; same rule as the server's apps/patients/age.py).
// A blank or unreadable birth date, one in the future, or one over 120 years ago (an unidentified patient's placeholder
// 1900-01-01) gives null, and the screen says "Age not known" instead of "0 y" or "126 y".

export const MAX_AGE = 120;
export const AGE_NOT_KNOWN = 'Age not known';

export function ageFromDob(dob: string | null | undefined, today: Date = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dob ?? '').trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const born = new Date(y, mo - 1, d);
  if (born.getFullYear() !== y || born.getMonth() !== mo - 1 || born.getDate() !== d) return null; // e.g. 30 Feb
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (born > t) return null;
  const years = t.getFullYear() - y - (t.getMonth() < mo - 1 || (t.getMonth() === mo - 1 && t.getDate() < d) ? 1 : 0);
  return years <= MAX_AGE ? years : null;
}

/** "36 y", or "Age not known". */
export const ageLabel = (age: number | null | undefined): string => (age === null || age === undefined ? AGE_NOT_KNOWN : `${age} y`);

/** "36y" (the compact form beside the gender), or "Age not known". */
export const ageShort = (age: number | null | undefined): string => (age === null || age === undefined ? AGE_NOT_KNOWN : `${age}y`);
