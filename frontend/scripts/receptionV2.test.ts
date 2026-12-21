// UI redesign: Reception workspace in the new look — page header, KPI cards, queue token cards, side menu, top bar.
// v1 must render exactly as before; v2 is the reference layout. Same actions and server calls.
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ PASSED: ${message}`);
  }
}
const h = React.createElement;
const root = process.cwd();
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf-8');

// a browser-like window holding the chosen look, so the kit renders it on the server
const store = new Map<string, string>();
(globalThis as unknown as { window: unknown }).window = {
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
  addEventListener: () => {}, removeEventListener: () => {},
};
const look = (theme: 'v1' | 'v2') => store.set('hms.ui.prefs', JSON.stringify({ theme, density: 'comfortable' }));

const { HmsPageHeader, HmsKpiRow } = await import('../src/components/hms/HmsPrimitives');
const { HmsMasterDetail } = await import('../src/components/hms/HmsMasterDetail');
console.log('🧪 RECEPTION V2\n');

// ---- page header
const header = () => renderToStaticMarkup(h(HmsPageHeader, { title: 'Front desk', description: 'Register patients and issue tokens.', actions: [{ label: 'Walk-in token', onClick: () => {}, primary: true, shortcutKey: 'W' }] }));
look('v1');
const h1 = header();
assert(!h1.includes('data-look="v2"') && h1.includes('border-radius:var(--r-lg)'), 'v1 header is the card it always was');
look('v2');
const h2 = header();
assert(h2.includes('data-look="v2"') && !h2.includes('border-radius:var(--r-lg)'), 'v2 header sits on the page, no card');
assert(h2.includes('Walk-in token') && h2.includes('Alt+W'), 'v2 header keeps the actions and their shortcuts');

// ---- KPI cards
const kpis = () => renderToStaticMarkup(h(HmsKpiRow, { items: [
  { key: 'a', label: 'Waiting now', value: 4, badge: { text: 'IN LOBBY', tone: 'blue' }, onOpen: () => {}, title: 'Open the queue' },
  { key: 'b', label: 'Fees to collect', value: 'Rs. 1,200', badge: { text: 'COLLECT', tone: 'amber' }, onOpen: () => {}, title: 'Open fees' },
  { key: 'c', label: 'Over wait', value: 2, alert: true, onOpen: () => {}, title: 'x' },
  { key: 'd', label: 'Beds free', value: null, onOpen: () => {}, title: 'y' },
] }));
look('v1');
assert(!kpis().includes('border-left:4px'), 'v1 KPI cards unchanged');
look('v2');
const k2 = kpis();
assert((k2.match(/border-left:4px solid/g) || []).length === 4, 'v2 KPI cards carry a coloured left edge');
assert(k2.includes('var(--st-new-text)') && k2.includes('var(--st-waiting-text)') && k2.includes('var(--st-danger-text)'), 'the edge follows the card state');
assert(k2.includes('role="button"') && k2.includes('Open the queue'), 'v2 cards stay clickable with their titles');

// ---- queue rows become token cards
const md = () => renderToStaticMarkup(h(HmsMasterDetail, {
  listId: 'q', title: 'Live queue', description: 'd', total: 1, search: '', onSearch: () => {}, searchPlaceholder: 's',
  rows: [{ key: 't:7', lead: 'T-007', title: 'Sunita Verma', sub: 'UHID-000123 · Dr Rao', metaLeft: 'Room 2 · 10:40', metaRight: 'Paid' }],
  selectedKey: 't:7', onSelect: () => {}, detailLabel: 'Token', emptyText: 'none', renderDetail: () => null,
}));
look('v1');
const m1 = md();
assert(!m1.includes('data-look="v2"') && !m1.includes('>T-007<'), 'v1 list rows unchanged (lead not shown)');
look('v2');
const m2 = md();
assert(m2.includes('data-look="v2"') && m2.includes('>T-007<') && m2.includes('var(--font-mono)'), 'v2 rows are cards with the token in mono');
assert(m2.includes('role="option"') && m2.includes('aria-selected="true"'), 'v2 cards keep listbox keyboard semantics');

// ---- shell: compact department card, slim top bar (source checks: the shell needs auth + router to render)
const shell = read('src/components/hms/HmsShell.tsx');
assert(/v2 \?[\s\S]{0,40}<CompactDepartment/.test(shell) || /\{v2 \? \(\s*<CompactDepartment/.test(shell), 'v2 side menu uses the compact department card');
assert(/aria-label="Keyboard shortcuts \(\?\)"/.test(shell), 'v2 shortcuts button is icon-only with a label');
assert(/className="hms-topchips"/.test(shell) && /\[data-theme="v2"\] \.hms-topchips/.test(read('src/components/hms/hms.css')), 'top-bar chips get the slim v2 style from CSS');

// ---- reception: same calls as before, no hard-coded colours left in the workspace chips
const calls = (src: string) => [...new Set([...src.matchAll(/\b(opdActions|act|patientJourneyService|data)\.(\w+)\(/g)].map((m) => `${m[1]}.${m[2]}`))].sort().join(' ');
for (const f of ['ReceptionDeskWorkspace.tsx', 'RecQueueView.tsx']) {
  const before = execSync(`git show 2390ba7:frontend/src/pages/reception/${f}`, { encoding: 'utf-8' });
  assert(calls(before) === calls(read(`src/pages/reception/${f}`)), `${f} makes the same calls as before`);
}
const ws = read('src/pages/reception/ReceptionDeskWorkspace.tsx');
const raw = (ws.match(/#[0-9a-fA-F]{6}\b/g) || []).length;
assert(raw === 0, `ReceptionDeskWorkspace has ${raw} hard-coded colours (needs 0)`);

console.log('\n✅ reception v2 OK');
