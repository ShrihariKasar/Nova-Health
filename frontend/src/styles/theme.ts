// UI redesign Phase 2: which look (v1 today, v2 new) and which density each user sees.
// Stored per browser; applied as data-theme / data-density on <html>, so pop-ups and every screen follow.

export type UiTheme = 'v1' | 'v2';
export type UiDensity = 'comfortable' | 'compact';
export interface UiPrefs {
  theme: UiTheme;
  density: UiDensity;
}

export const UI_PREFS_KEY = 'hms.ui.prefs';
const DEFAULTS: UiPrefs = { theme: 'v2', density: 'comfortable' };

type Storage = { getItem(key: string): string | null; setItem(key: string, value: string): void };

/** Saved prefs, or the defaults when storage is empty, blocked or holds anything unknown. Since 18 Dec 2026 (old look
 *  task 2) every user has the new look: a theme saved long ago is ignored; only density is a choice. */
export function readUiPrefs(storage: Storage): UiPrefs {
  try {
    const raw = JSON.parse(storage.getItem(UI_PREFS_KEY) || '{}');
    return {
      theme: 'v2',
      density: raw.density === 'compact' ? 'compact' : 'comfortable',
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveUiPrefs(storage: Storage, prefs: UiPrefs): void {
  try {
    storage.setItem(UI_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* private mode / blocked storage: the choice lasts for this page only */
  }
}

export function applyUiPrefs(el: { dataset: Record<string, string | undefined> }, prefs: UiPrefs): void {
  el.dataset.theme = prefs.theme;
  el.dataset.density = prefs.density;
}

/** Browser helper: change one pref, save it, apply it. */
export function setUiPref(change: Partial<UiPrefs>): UiPrefs {
  const next = { ...readUiPrefs(window.localStorage), ...change };
  saveUiPrefs(window.localStorage, next);
  applyUiPrefs(document.documentElement, next);
  window.dispatchEvent(new CustomEvent('hms-ui-prefs', { detail: next }));
  return next;
}
