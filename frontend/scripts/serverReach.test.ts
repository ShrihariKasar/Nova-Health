// Integration D3 (docs/HEALTHRAY_GAP.md 28.1, R3): when the hospital server cannot be reached, every department says so.
// Before, server calls failed silently and screens quietly showed this browser's own data.
// Run: npm run test:server-reach
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf-8');
let failed = 0;
const assert = (ok: boolean, msg: string) => {
  console.log(`${ok ? '✓ PASSED' : '❌ FAILED'}: ${msg}`);
  if (!ok) failed++;
};

const sr = await import('../src/services/serverReach');

/* ---------- what counts as "cannot reach" ---------- */
assert(sr.isUnreachable({ code: 'ERR_NETWORK', message: 'Network Error' }), 'no answer at all (server down, wrong address) is unreachable');
assert(sr.isUnreachable({ code: 'ECONNABORTED', message: 'timeout of 0ms exceeded' }), 'a timeout is unreachable');
for (const status of [502, 503, 504]) assert(sr.isUnreachable({ response: { status } }), `a gateway ${status} (server not running behind the host) is unreachable`);
for (const status of [400, 401, 403, 404, 409, 500]) assert(!sr.isUnreachable({ response: { status } }), `a ${status} is an answer: the server is reachable`);
assert(!sr.isUnreachable({ code: 'ERR_CANCELED', name: 'CanceledError' }), 'a cancelled request says nothing about the server');
assert(!sr.isUnreachable(null) && !sr.isUnreachable(undefined), 'no error object: nothing to report');

/* ---------- the shared state ---------- */
const seen: string[] = [];
const off = sr.serverReach.subscribe(() => seen.push(sr.serverReach.get().state));
assert(sr.serverReach.get().state === 'up' && sr.serverReach.get().since === null, 'starts as reachable');
sr.serverReach.reportError({ code: 'ERR_NETWORK' }, new Date('2026-12-07T10:42:00'));
assert(sr.serverReach.get().state === 'down' && sr.serverReach.get().since?.getHours() === 10, 'a failed call marks it down, with the time');
sr.serverReach.reportError({ code: 'ERR_NETWORK' }, new Date('2026-12-07T10:50:00'));
assert(sr.serverReach.get().since?.getMinutes() === 42, 'more failures keep the first time it went down');
sr.serverReach.reportError({ response: { status: 500 } });
assert(sr.serverReach.get().state === 'up' && sr.serverReach.get().since === null, 'any answer from the server (even an error) marks it reachable again');
sr.serverReach.reportError({ code: 'ERR_CANCELED', name: 'CanceledError' });
sr.serverReach.reportOk();
assert(seen.join(',') === 'down,up', 'listeners hear each change once (no repeats, nothing for a cancel or an unchanged state)');
off();
sr.serverReach.reportError({ code: 'ERR_NETWORK' });
assert(seen.length === 2, 'an unsubscribed listener hears nothing');
sr.serverReach.reportOk();
assert(sr.sinceLabel(new Date('2026-12-07T09:05:00')) === '09:05' && sr.sinceLabel(null) === '', 'the notice shows since when, as HH:MM');

/* ---------- wiring: every server call reports, and every department shell shows it ---------- */
const api = read('src/services/api.ts');
assert(/\(response\) => \{\s*serverReach\.reportOk\(\);\s*return response;/.test(api), 'api: every answer marks the server reachable');
assert(/serverReach\.reportError\(error\);/.test(api), 'api: every failed call is reported');
assert(!/from '\.\/api'/.test(read('src/services/serverReach.ts')), 'serverReach: no import of the api client (no loop; the tests can load it)');
const notice = read('src/components/hms/HmsServerNotice.tsx');
assert(/role="alert"/.test(notice) && /Cannot reach the hospital server/.test(notice), 'notice: announced to screen readers, in plain words');
assert(/api\.get\('\/health\/'\)/.test(notice) && /RECHECK_MS = 30000/.test(notice) && /'online'/.test(notice), 'notice: re-checks /health/ every 30 seconds while down and when the network returns');
assert(/>\s*\{checking \? 'Checking…' : 'Try again'\}\s*</.test(notice), 'notice: a Try again button that shows it is checking');
assert(!/#[0-9a-fA-F]{3,6}\b/.test(notice), 'notice: colours from the design tokens only');
const shell = read('src/components/hms/HmsShell.tsx');
assert((shell.match(/<HmsServerNotice \/>/g) || []).length === 1, 'shell: the notice is in the shared shell once, for every department and both looks');

console.log(failed ? `\n${failed} check(s) FAILED` : '\n✅ server reach OK');
if (failed) process.exit(1);
