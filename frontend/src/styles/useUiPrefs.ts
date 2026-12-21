// The current look and density for components that change structure between v1 and v2 (UI redesign Phase 2c).
// Colour, size and corner changes need no hook: they come from tokens.css.
import { useEffect, useState } from 'react';
import { readUiPrefs } from './theme';
import type { UiPrefs } from './theme';

export const useUiPrefs = (): UiPrefs => {
  const [prefs, setPrefs] = useState<UiPrefs>(() => readUiPrefs(typeof window === 'undefined' ? { getItem: () => null, setItem: () => {} } : window.localStorage));
  useEffect(() => {
    const sync = (e: Event) => setPrefs((e as CustomEvent<UiPrefs>).detail);
    window.addEventListener('hms-ui-prefs', sync);
    return () => window.removeEventListener('hms-ui-prefs', sync);
  }, []);
  return prefs;
};
