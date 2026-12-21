// UI redesign Phase 2a: the new look (v2) behind a switch, and compact density.
import * as fs from 'fs';
import * as path from 'path';
import { contrastRatio, readTokens } from '../src/styles/contrast';
import { readUiPrefs, applyUiPrefs, saveUiPrefs, UI_PREFS_KEY } from '../src/styles/theme';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ PASSED: ${message}`);
  }
}

const root = process.cwd();
const css = fs.readFileSync(path.join(root, 'src/styles/tokens.css'), 'utf-8');
const v1 = readTokens(css);
const v2 = readTokens(css, '[data-theme="v2"]');
const compact = readTokens(css, '[data-density="compact"]');

console.log('🧪 THEME V2\n');

// v2 only overrides names that exist, and changes the look
const v2Block = css.match(/\[data-theme="v2"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
const v2Names = [...v2Block.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]);
assert(v2Names.length > 0, `v2 block overrides ${v2Names.length} tokens`);
assert(v2Names.every((n) => n in v1), 'v2 overrides only existing tokens');
assert(v2['--font-ui'].startsWith("'Plus Jakarta Sans'"), 'v2 font is Plus Jakarta Sans');
assert(v2['--r-lg'] === '16px' && v1['--r-lg'] === '12px', 'v2 cards are rounder (16px), v1 unchanged (12px)');
assert(v2['--r-pill'] === '9999px' && v1['--r-pill'] === '6px', 'v2 pills are fully round');

// every readable pair still passes in v2
const pair = (t: Record<string, string>, fg: string, bg: string) => contrastRatio(t[fg], t[bg]);
for (const fg of ['--text', '--text-secondary', '--text-muted', '--label']) {
  for (const bg of ['--surface', '--surface-subtle', '--page']) {
    const r = pair(v2, fg, bg);
    assert(r >= 4.5, `v2 ${fg} on ${bg} is ${r}`);
  }
}
assert(pair(v2, '--on-primary', '--primary') >= 4.5, 'v2 white on primary passes');
assert(pair(v2, '--on-primary', '--selected-strong') >= 4.5, `v2 white on selected fill is ${pair(v2, '--on-primary', '--selected-strong')}`);
assert(pair(v2, '--border-field', '--surface') >= 3, 'v2 field border passes 3:1');

// compact density: shorter rows and controls, same text size
assert(compact['--row-pad-y'] === '6px' && compact['--control-h'] === '36px', 'compact rows 6px, controls 36px');
assert(compact['--fs-md'] === v1['--fs-md'], 'compact keeps the text size');

// the switch: defaults, persistence, bad values
const store = new Map<string, string>();
const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
// old look task 2 (18 Dec 2026): the new look for every user — whatever a browser saved, the theme is v2
assert(readUiPrefs(storage).theme === 'v2' && readUiPrefs(storage).density === 'comfortable', 'defaults: v2, comfortable');
saveUiPrefs(storage, { theme: 'v2', density: 'compact' });
assert(readUiPrefs(storage).theme === 'v2' && readUiPrefs(storage).density === 'compact', 'saved prefs are read back');
store.set(UI_PREFS_KEY, '{"theme":"v1","density":"compact"}');
assert(readUiPrefs(storage).theme === 'v2' && readUiPrefs(storage).density === 'compact', 'a browser that saved the old look gets the new look; density kept');
assert(readUiPrefs({ getItem: () => '{"theme":"v1"}', setItem: () => undefined }).theme === 'v2', 'saved v1 reads as v2');
store.set(UI_PREFS_KEY, '{"theme":"v9","density":"tiny"}');
assert(readUiPrefs(storage).theme === 'v2' && readUiPrefs(storage).density === 'comfortable', 'unknown values fall back to defaults');
store.set(UI_PREFS_KEY, 'not json');
assert(readUiPrefs(storage).theme === 'v2', 'broken storage falls back to v2');
const throwing = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
assert(readUiPrefs(throwing).theme === 'v2', 'blocked storage falls back to v2');
const el = { dataset: {} as Record<string, string> };
applyUiPrefs(el, { theme: 'v2', density: 'compact' });
assert(el.dataset.theme === 'v2' && el.dataset.density === 'compact', 'applyUiPrefs sets data-theme and data-density');

// the kit reads the scales that v2 and compact change
const kit = ['HmsPrimitives.tsx', 'HmsShell.tsx', 'HmsMasterDetail.tsx'].map((f) => fs.readFileSync(path.join(root, 'src/components/hms', f), 'utf-8')).join('\n');
const radii = (kit.match(/borderRadius: '\d+px'/g) || []).length;
assert(radii === 0, `kit has ${radii} fixed corner sizes (needs 0)`);
assert(!/'Inter', sans-serif/.test(kit) && !/'Inter', sans-serif/.test(fs.readFileSync(path.join(root, 'src/components/hms/hms.css'), 'utf-8')), 'kit font comes from --font-ui');
assert(/export const INPUT[\s\S]{0,60}height: T\['control-h'\]/.test(kit), 'inputs take their height from --control-h');
assert(/height: sm \? T\['control-h-sm'\] : T\['control-h'\]/.test(kit), 'buttons take their height from --control-h');
assert(/width: '100%',\s*height: T\['control-h'\]/.test(kit), 'menu items take their height from --control-h');
assert(!/[?:] '\d+px' : '50%'|Icon \? '\d+px'/.test(kit), 'no fixed corner sizes hidden in ternaries');

// rows follow density; the switch is in the profile menu; prefs apply before the first paint
assert(/padding: 'var\(--row-pad-y\) var\(--cell-pad-x\)'/.test(kit), 'HmsRow padding follows density');
const shell = fs.readFileSync(path.join(root, 'src/components/hms/HmsShell.tsx'), 'utf-8');
assert(!/setUiPref\(\{ theme:/.test(shell) && !/aria-checked=\{prefs\.theme/.test(shell), 'profile menu has no "New look" switch (one look for everyone)');
const gallery = fs.readFileSync(path.join(root, 'src/pages/gallery/KitGallery.tsx'), 'utf-8');
assert(!gallery.includes('New look (v2)') && !/setUiPref\(\{ theme/.test(gallery), 'UI gallery has no look toggle (kept for development)');
assert(/role="menuitemcheckbox"[\s\S]{0,200}aria-checked=\{prefs\.density === 'compact'\}[\s\S]{0,300}setUiPref\(\{ density:/.test(shell), 'profile menu has a "Compact rows" switch');
const main = fs.readFileSync(path.join(root, 'src/main.tsx'), 'utf-8');
assert(/applyUiPrefs\(document\.documentElement, readUiPrefs\(window\.localStorage\)\)[\s\S]*createRoot/.test(main), 'main.tsx applies saved prefs before rendering');

console.log('\n✅ theme v2 OK');
