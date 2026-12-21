// The hospital this browser signs in to (Job 3: one login page for every hospital). The code is sent with every request
// (X-Hospital) so the server works on that hospital's own database; after sign-in the server also checks it against the
// signed login. Choosing a DIFFERENT hospital than the last one first clears everything this app saved in the browser,
// so two hospitals' data (sessions, drafts, filters, remembered screens) can never mix in one browser.
const KEY = 'hms_hospital_code';        // the hospital chosen now ('' after "Change hospital")
const LAST = 'hms_hospital_last';       // the last hospital chosen: kept by "Change hospital", so a switch is noticed

const get = (key: string): string => {
  try {
    return (localStorage.getItem(key) || '').trim().toUpperCase();
  } catch {
    return '';
  }
};

/** The remembered hospital code, or '' when none has been chosen. */
export const hospitalCode = (): string => get(KEY);

/** Make `code` this browser's hospital. A different hospital than the last one clears all saved app data first. */
export const chooseHospital = (code: string): void => {
  const next = code.trim().toUpperCase();
  if (!next) return;
  try {
    const last = get(LAST);
    if (last && last !== next) {
      localStorage.clear();
      sessionStorage.clear();
    }
    localStorage.setItem(KEY, next);
    localStorage.setItem(LAST, next);
  } catch {
    // storage blocked (private mode): the code is simply not remembered
  }
};

/** "Change hospital" on the sign-in page: forget the chosen code (the last one stays, so a switch still clears). */
export const forgetHospital = (): void => {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to forget */
  }
};
