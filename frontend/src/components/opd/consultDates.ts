// Dates for the Past consultations list (dates plan, 17 Dec 2026). Pure functions, no imports at run time, so the
// checks can run them. Days are the hospital's (this computer's) calendar days, both ends included.

export type DateChoice = 'today' | 'week' | 'month' | 'custom';

/** YYYY-MM-DD of this calendar day */
export const isoDay = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Today · the last 7 days (today and the 6 before) · the last 30 days */
export const rangeFor = (choice: 'today' | 'week' | 'month', today: Date): { from: string; to: string } => {
  const back = choice === 'today' ? 0 : choice === 'week' ? 6 : 29;
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
  return { from: isoDay(from), to: isoDay(today) };
};

/** '' when the Custom dates can be asked for, else what to tell the doctor. How long a range may be is the server's
 *  rule alone (opd/corrections.py); its message is shown when a range is too long. */
export const rangeError = (from: string, to: string): string => {
  if (!from || !to) return 'Choose both dates.';
  return from > to ? 'From is after To.' : '';
};
