// UI redesign Phase 2c: shared format helpers, the confirm pop-up, and the theme hook the Reception pilot uses.
import * as fs from 'fs';
import * as path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { money, esc, formatDateTime, formatTime, formatDate } from '../src/lib/format';
import { HmsConfirm } from '../src/components/hms/HmsConfirm';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ PASSED: ${message}`);
  }
}
const h = React.createElement;
console.log('🧪 PHASE 2C\n');

// money: Indian grouping through the existing currency formatter
assert(money(192400).replace(/\s/g, ' ').includes('1,92,400'), `money(192400) groups the Indian way (${money(192400)})`);
assert(money(null) === '—' && money(undefined) === '—' && money(Number.NaN) === '—', 'missing amounts show a dash');

// esc: safe text inside printed HTML
assert(esc('<b>"Ravi" & Co\'s</b>') === '&lt;b&gt;&quot;Ravi&quot; &amp; Co&#39;s&lt;/b&gt;', 'esc escapes < > " & \'');
assert(esc(null) === '' && esc(42) === '42', 'esc handles null and numbers');

// dates: India time, fixed shapes, dash for bad input
const iso = '2026-11-28T09:12:00Z'; // 14:42 IST
assert(formatTime(iso) === '14:42', `formatTime is 24-hour IST (${formatTime(iso)})`);
assert(formatDate(iso) === '28 Nov 2026', `formatDate is "28 Nov 2026" (${formatDate(iso)})`);
assert(formatDateTime(iso) === '28 Nov 2026, 14:42', `formatDateTime joins both (${formatDateTime(iso)})`);
assert(formatDate('not a date') === '—' && formatTime(undefined) === '—', 'bad or missing dates show a dash');

// confirm pop-up: a real dialog with the question, the consequence and two named buttons
const dlg = renderToStaticMarkup(h(HmsConfirm, { title: 'Cancel token T-007?', body: 'The token leaves the queue.', confirmLabel: 'Cancel token', danger: true, onConfirm: () => {}, onCancel: () => {} }));
assert(dlg.includes('role="alertdialog"') && dlg.includes('aria-modal="true"'), 'confirm is a modal alertdialog');
assert(dlg.includes('Cancel token T-007?') && dlg.includes('The token leaves the queue.'), 'confirm shows the question and the consequence');
assert(dlg.includes('>Cancel token<') && dlg.includes('>Keep it<'), 'confirm names both choices (no bare OK/Cancel)');
assert(dlg.includes('data-autofocus'), 'the safe choice gets focus first');
assert(dlg.includes('var(--st-danger-text)'), 'a dangerous confirm uses the danger style');

// the hook the pilot uses to read the current look
const hookSrc = fs.readFileSync(path.join(process.cwd(), 'src/styles/useUiPrefs.ts'), 'utf-8');
assert(/addEventListener\('hms-ui-prefs'/.test(hookSrc) && /removeEventListener\('hms-ui-prefs'/.test(hookSrc), 'useUiPrefs follows the switch and cleans up');

for (const f of ['src/lib/format.ts', 'src/components/hms/HmsConfirm.tsx']) {
  const raw = (fs.readFileSync(path.join(process.cwd(), f), 'utf-8').match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) || []).length;
  assert(raw === 0, `${f} has no colour literals`);
}

console.log('\n✅ phase 2c OK');
