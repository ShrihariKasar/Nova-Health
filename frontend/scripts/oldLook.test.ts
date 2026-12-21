// Old look removal (Step 23, docs/superpowers/plans/2026-12-17-remove-old-look.md), Task 1: the guard.
// Counts the old-look markers in each folder under src and fails when a folder has more than its budget. The budget
// only goes down: each department task sets its folders to 0, and the last task sets everything to 0. A folder that is
// not listed has a budget of 0, so new code can never bring the old look back.
// Markers: useUiPrefs(  theme === 'v2'  theme !== 'v2'  'v1'  AppLayout
// (CSS written for the new look, [data-theme="v2"] …, is not counted: the page keeps data-theme="v2", so it keeps working.)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const MARKERS = [/useUiPrefs\(/g, /theme === 'v2'/g, /theme !== 'v2'/g, /'v1'/g, /AppLayout/g];

/** Markers allowed per folder (18 Dec 2026 counts). Lower a number when old-look code goes; never raise one. */
export const BUDGET: Record<string, number> = {
  'App.tsx': 0,
  'components/discharge': 4,
  'components/governance': 2,
  'components/hms': 17,
  'components/layout': 1,
  'components/opd': 2,
  'pages/accounts': 38,
  'pages/admin': 18,
  'pages/assistant': 4,
  'pages/billing': 14,
  'pages/clinic': 2,
  'pages/doctor': 8,
  'pages/emergency': 2,
  'pages/gallery': 0,
  'pages/hr': 30,
  'pages/inventory': 92,
  'pages/ipd': 20,
  'pages/lab': 6,
  'pages/nurse': 8,
  'pages/opd-admin': 8,
  'pages/ot': 2,
  'pages/pharmacy': 12,
  'pages/radiology': 8,
  'pages/reception': 22,
  'styles': 1,
};

/** The folder a source file is counted under: pages/<dept>, components/<group>, a top-level file, or its first folder. */
export const folderOf = (rel: string): string => {
  const p = rel.split('/');
  if (p.length === 1) return p[0];
  if ((p[0] === 'pages' || p[0] === 'components') && p.length > 2) return `${p[0]}/${p[1]}`;
  return p[0];
};

export const countMarkers = (text: string): number => MARKERS.reduce((n, re) => n + (text.match(re) ?? []).length, 0);

const counts: Record<string, number> = {};
const where: Record<string, string[]> = {};
const walk = (dir: string) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { walk(f); continue; }
    if (!/\.(tsx?|css)$/.test(e.name)) continue;
    const n = countMarkers(fs.readFileSync(f, 'utf8'));
    if (!n) continue;
    const rel = path.relative(SRC, f).split(path.sep).join('/');
    const k = folderOf(rel);
    counts[k] = (counts[k] ?? 0) + n;
    (where[k] ??= []).push(`${rel} (${n})`);
  }
};
walk(SRC);

// the counting itself
if (countMarkers("const v2 = useUiPrefs().theme === 'v2'; x !== 'v1'") !== 3) { console.error('FAILED: marker counting'); process.exit(1); }
if (folderOf('pages/ot/OtShell.tsx') !== 'pages/ot' || folderOf('App.tsx') !== 'App.tsx' || folderOf('styles/theme.ts') !== 'styles') {
  console.error('FAILED: folder of a file'); process.exit(1);
}

const over = Object.keys(counts).filter((k) => counts[k] > (BUDGET[k] ?? 0));
for (const k of over) {
  console.error(`FAILED: ${k} has ${counts[k]} old-look markers, budget ${BUDGET[k] ?? 0}:\n  ${where[k].join('\n  ')}`);
}
if (over.length) process.exit(1);

const lower = Object.keys(BUDGET).filter((k) => BUDGET[k] > (counts[k] ?? 0));
if (lower.length) console.log(`Budget can come down (lower it to keep the gain): ${lower.map((k) => `${k} ${BUDGET[k]} -> ${counts[k] ?? 0}`).join(', ')}`);
const done = Object.keys(BUDGET).filter((k) => BUDGET[k] === 0);
console.log(`Old look gone from: ${done.length ? done.join(', ') : '(none yet)'}`);
console.log(`\n✅ old look guard OK (${Object.values(counts).reduce((a, b) => a + b, 0)} markers left in ${Object.keys(counts).length} folders)`);
