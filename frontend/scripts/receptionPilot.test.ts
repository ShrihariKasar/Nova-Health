// UI redesign Phase 3 pilot: Reception queue in the new look. Same actions, same server calls; v1 unchanged.
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { readTokens } from '../src/styles/contrast';
import { stateOfTone } from '../src/components/hms/HmsParts';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ PASSED: ${message}`);
  }
}
const root = process.cwd();
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf-8');
console.log('🧪 RECEPTION PILOT\n');

// selected filter chip: blue in v1 (as today), navy in v2 (reference look)
const css = read('src/styles/tokens.css');
const v1 = readTokens(css);
const v2 = readTokens(css, '[data-theme="v2"]');
assert(v1['--chip-on-bg'] === v1['--primary'] && v2['--chip-on-bg'] === v2['--selected-strong'], 'selected chip: blue in v1, navy in v2');
const md = read('src/components/hms/HmsMasterDetail.tsx');
assert(/background: on \? T\['chip-on-bg'\]/.test(md), 'master-detail chips read --chip-on-bg');

// tone -> status state, one table
assert(stateOfTone('red') === 'danger' && stateOfTone('amber') === 'waiting' && stateOfTone('green') === 'done' && stateOfTone('blue') === 'new' && stateOfTone('gray') === 'neutral' && stateOfTone('dark') === 'occupied', 'tones map onto the status table');

// queue detail: patient strip in v2, the old header kept for v1
const q = read('src/pages/reception/RecQueueView.tsx');
assert(/useUiPrefs\(\)/.test(q) && /<HmsPatientStrip/.test(q) && /<HmsDetailHeader/.test(q), 'queue uses the patient strip in v2 and keeps the v1 header');

// safety: the same actions and server calls as before the pilot
const calls = (src: string) => [...new Set([...src.matchAll(/\b(opdActions|act|patientJourneyService|data)\.(\w+)\(/g)].map((m) => `${m[1]}.${m[2]}`))].sort();
const before = execSync('git show 2390ba7:frontend/src/pages/reception/RecQueueView.tsx', { encoding: 'utf-8' });
const a = calls(before).join(' ');
const b = calls(q).join(' ');
assert(a === b, `queue makes the same calls as before\n   before: ${a}\n   after:  ${b}`);

console.log('\n✅ reception pilot OK');
