// New look ↔ backend integration, Task 1 (docs/superpowers/plans/2026-12-06-frontend-backend-integration.md; gap doc
// section 28). Every path the frontend calls through `api` must exist on the server. The server's routes are a snapshot
// (scripts/api-routes.json) taken from the multi-tenant backend's URL resolver; refresh it when the server's URLs change.
// A path the server does not have yet is listed in KNOWN_MISSING with the backend issue that adds it.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`PASSED: ${message}`);
  }
}

console.log('FRONTEND API PATHS AGAINST THE SERVER\n');

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const SRC = join(ROOT, 'src');

/** Paths the server does not have yet, each with the backend issue (plan section B) that adds it. */
const KNOWN_MISSING: Record<string, string> = {
  // B1 (sign-in requests, gap doc 27.1 S1-S8): built on the server 12 Dec 2026 (D4), nothing missing any more.
  // B11 (found by this check, 6 Dec 2026; both looks): the frontend calls a path the server does not have.
  // Fixed 9 Dec 2026 (step 3 Billing BL1/BL2): the cashier receipt and the advance balance now use the server's
  // invoices/<id>/receipt/ and patients/<uhid>/ledger/. 12 Dec 2026 (D5): the unused medicine update_pricing call was removed.
};

// --- the server's routes, two ways:
//  regex: a named group is one segment, except a list of words (`(?P<action>assign|set-job|link-doctor)`), kept as is;
//  shape: a named group is '*', an optional '/' dropped, escapes removed (for a `${…}` that holds several segments)
const { routes } = JSON.parse(readFileSync(join(ROOT, 'scripts', 'api-routes.json'), 'utf-8')) as { routes: string[] };
const GROUP = /\(\?P<\w+>((?:[^()]|\([^()]*\))*)\)/g;
const serverRegexes = routes.map((r) => new RegExp('^' + r.replace(GROUP, (_, body: string) =>
  (/^[\w-]+(\|[\w-]+)*$/.test(body) ? `(?:${body})` : '[^/]+')) + '$'));
const serverShapes = routes.map((r) => r.replace(GROUP, '*').replace(/\/\?/g, '/').replace(/\\(.)/g, '$1')
  .replace(/\/+/g, '/').replace(/\/$/, ''));

/** A template literal's `${…}` parts (braces may nest) replaced by `put`. */
const fillParts = (path: string, put: string) => {
  let out = '';
  for (let i = 0; i < path.length; i += 1) {
    if (path[i] === '$' && path[i + 1] === '{') {
      let depth = 1;
      i += 2;
      while (i < path.length && depth > 0) { if (path[i] === '{') depth += 1; else if (path[i] === '}') depth -= 1; i += 1; }
      i -= 1;
      out += put;
    } else out += path[i];
  }
  return out;
};

// --- the frontend's calls: api.get|post|put|patch|delete('<path>' | `<path>`); a `${…}` part may hold one or more
// segments (`/ipd/cosign/${kind}/${id}/${decision}`), so it matches anything in the server's shape
const files: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.tsx?$/.test(name)) files.push(p);
  }
};
walk(SRC);

const CALL = /\bapi\.(get|post|put|patch|delete)(?:<[^(]*?>)?\(\s*(['"`])((?:(?!\2)[\s\S])*?)\2(\s*\+)?/g;
interface Call { file: string; verb: string; path: string }
const calls: Call[] = [];
let notChecked = 0;
for (const f of files) {
  const text = readFileSync(f, 'utf-8');
  for (const m of text.matchAll(CALL)) {
    let path = m[3].split('?')[0];
    if (!path.startsWith('/')) { notChecked += 1; continue; }        // a whole base held in a variable
    if (m[4]) path += '${rest}';                                      // '/lab/tests/' + id
    calls.push({ file: relative(SRC, f).replace(/\\/g, '/'), verb: m[1].toUpperCase(), path });
  }
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const found = (path: string) => {
  const sample = 'api/v1' + fillParts(path, 'X1');                    // each ${…} one segment
  if (serverRegexes.some((r) => r.test(sample) || r.test(sample.replace(/\/$/, '')) || r.test(sample + '/'))) return true;
  const glob = new RegExp('^' + fillParts(('api/v1' + path).replace(/\/+$/, ''), '\u0000').split('\u0000').map(escape).join('.+') + '$');
  return serverShapes.some((s) => glob.test(s));                      // a ${…} holding several segments
};
const missing = new Map<string, Call[]>();
for (const c of calls) {
  if (found(c.path)) continue;
  const key = fillParts(c.path, '*');
  missing.set(key, [...(missing.get(key) || []), c]);
}

console.log(`${calls.length} calls with a written path checked against ${routes.length} server routes; ${notChecked} calls build the whole path in a variable (not checked).\n`);
const unexpected = [...missing.keys()].filter((k) => !(k in KNOWN_MISSING)).sort();
for (const k of unexpected) {
  const cs = missing.get(k)!;
  console.log(`  missing on the server: ${[...new Set(cs.map((c) => c.verb))].join('/')} ${k}   (${[...new Set(cs.map((c) => c.file))].join(', ')})`);
}
const stale = Object.keys(KNOWN_MISSING).filter((k) => !missing.has(k));
for (const k of stale) console.log(`  now on the server (remove from KNOWN_MISSING): ${k}`);

assert(calls.length > 500, 'the frontend calls were found (a broken pattern would find almost none)');
assert(routes.length > 1000, 'the server route snapshot is loaded');
assert(found('/onboarding/instance/') && found('/auth/login/') && found('/patients/'), 'known server paths are found (with and without a trailing slash)');
assert(found('/organization/staff/${id}/link-doctor'), 'a path with a ${…} part matches a server route with a parameter');
assert(found('/ipd/primary-handovers/${changeId}/${decision}') && found('/lab/admin/${path}'), 'a ${…} part may stand for a word or several segments');
assert(!found('/billing/invoices/${id}/thermal-receipt') && !found('/no-such-department/list/'), 'a path the server does not have is not found');
assert(unexpected.length === 0, 'every path the frontend calls exists on the server, or is listed as known missing with its backend issue');
assert(stale.length === 0, 'no known-missing path has since been added to the server');

console.log('\nALL API CONTRACT CHECKS PASSED');
