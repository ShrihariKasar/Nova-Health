// Design tokens (UI redesign Phase 1): every readable colour pair in tokens.css passes WCAG contrast.
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { countRawColours, checkCeiling } from './rawColourCount.mjs';
import { contrastRatio, readTokens } from '../src/styles/contrast';
import { T } from '../src/styles/tokens';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ PASSED: ${message}`);
  }
}

const root = process.cwd(); // run from frontend/ (npm run test:tokens)
const css = fs.readFileSync(path.join(root, 'src/styles/tokens.css'), 'utf-8');
const t = readTokens(css);
const pair = (fg: string, bg: string) => contrastRatio(t[fg], t[bg]);

console.log('🧪 DESIGN TOKENS\n');

// The formula itself
assert(contrastRatio('#94a3b8', '#ffffff') === 2.56, 'slate-400 on white is 2.56');
assert(contrastRatio('#64748b', '#ffffff') === 4.76, 'slate-500 on white is 4.76');

// Defined on :root so pages outside .hms-root get them too
assert(/(^|\n)\s*:root\s*\{/.test(css), 'tokens are declared on :root');

// The three contrast fixes
assert(t['--text-muted'] === '#64748b', '--text-muted is #64748b');
assert(t['--border-field'] === '#8391a7', '--border-field is #8391a7');
assert(t['--st-danger-text'] === '#b91c1c', '--st-danger-text is #b91c1c');

// Text on surfaces
for (const fg of ['--text', '--text-secondary', '--text-muted', '--label']) {
  for (const bg of ['--surface', '--surface-subtle']) {
    const r = pair(fg, bg);
    assert(r >= 4.5, `${fg} on ${bg} is ${r} (needs 4.5)`);
  }
}

// Status table
const STATES = ['new', 'waiting', 'engaged', 'checkout', 'done', 'danger', 'blocked', 'occupied', 'neutral'];
for (const s of STATES) {
  for (const part of ['bg', 'text', 'border']) assert(!!t[`--st-${s}-${part}`], `--st-${s}-${part} exists`);
  const r = pair(`--st-${s}-text`, `--st-${s}-bg`);
  assert(r >= 4.5, `--st-${s}-text on its bg is ${r} (needs 4.5)`);
  if (t[`--st-${s}-solid`]) {
    const w = pair('--on-primary', `--st-${s}-solid`);
    assert(w >= 4.5, `white on --st-${s}-solid is ${w} (needs 4.5)`);
  }
}
assert(pair('--on-primary', '--primary') >= 4.5, `white on --primary is ${pair('--on-primary', '--primary')}`);

// Non-text UI parts need 3:1
for (const ui of ['--border-field', '--focus-ring']) {
  const r = pair(ui, '--surface');
  assert(r >= 3, `${ui} on --surface is ${r} (needs 3)`);
}

// tokens.ts mirrors layers 2 and 3 as var() strings (layer 1 stays private to tokens.css)
const LAYER1 = /^--(white|slate|blue|green|amber|red|orange|teal|violet)(-\d+)?$/;
const cssNames = Object.keys(t).filter((n) => !LAYER1.test(n)).map((n) => n.slice(2));
const tsNames = Object.keys(T);
assert(tsNames.every((n) => `--${n}` in t), 'every T name exists in tokens.css');
const missing = cssNames.filter((n) => !(n in T));
assert(missing.length === 0, `every layer-2/3 token is in T (missing: ${missing.join(', ') || 'none'})`);
assert(tsNames.every((n) => !LAYER1.test(`--${n}`)), 'T exposes no base-palette names');
assert(Object.values(T).every((v) => !v.includes('#')), 'T holds no colour codes');
assert(T['text-muted'] === 'var(--text-muted)', "T['text-muted'] is var(--text-muted)");

// The shared kit reads tokens only: no colour literals left in it
const RAW = /#[0-9a-fA-F]{3,8}\b|rgba?\(/g;
for (const f of ['HmsPrimitives.tsx', 'HmsShell.tsx', 'HmsMasterDetail.tsx']) {
  const src = fs.readFileSync(path.join(root, 'src/components/hms', f), 'utf-8');
  const n = (src.match(RAW) || []).length;
  assert(n === 0, `${f} has ${n} colour literals (needs 0)`);
}
// Every var(--x) the kit writes by hand must exist (keeps the typo safety of T)
for (const f of ['HmsPrimitives.tsx', 'HmsShell.tsx', 'HmsMasterDetail.tsx', 'hms.css']) {
  const src = fs.readFileSync(path.join(root, 'src/components/hms', f), 'utf-8');
  const unknown = [...src.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]).filter((n) => !(n in t));
  assert(unknown.length === 0, `${f} uses only known tokens (unknown: ${[...new Set(unknown)].join(', ') || 'none'})`);
}
// Kit CSS: colours and timings come from tokens; reduced motion switches them off
const kitCss = fs.readFileSync(path.join(root, 'src/components/hms/hms.css'), 'utf-8');
const cssColours = (kitCss.match(RAW) || []).length;
assert(cssColours === 0, `hms.css has ${cssColours} colour literals (needs 0)`);
const msLiterals = (kitCss.replace(/var\([^)]*\)/g, '').match(/\b\d+ms\b/g) || []).length;
assert(msLiterals === 0, `hms.css has ${msLiterals} fixed ms timings (needs 0)`);
const reduce = css.match(/prefers-reduced-motion: reduce\)\s*\{\s*:root\s*\{([^}]*)\}/)?.[1] ?? '';
for (const d of ['--dur-fast', '--dur-normal', '--dur-slow']) assert(new RegExp(`${d}:\\s*0ms`).test(reduce), `${d} is 0ms under reduced motion`);
// index.css loads after tokens.css: it must not redefine a token (it would silently win)
const indexRoot = readTokens(fs.readFileSync(path.join(root, 'src/index.css'), 'utf-8'));
const clash = Object.keys(indexRoot).filter((n) => n in t);
assert(clash.length === 0, `index.css redefines no token (clashes: ${clash.join(', ') || 'none'})`);
// Error toasts stay until closed (spec 5.6)
const prim = fs.readFileSync(path.join(root, 'src/components/hms/HmsPrimitives.tsx'), 'utf-8');
assert(/tone === 'success'[\s\S]{0,120}setTimeout/.test(prim), 'only success toasts auto-clear');
assert(/role=\{error \? 'alert' : 'status'\}/.test(prim), "error toast has role='alert'");

// Raw-colour counter used by the build ceiling
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hms-colours-'));
fs.writeFileSync(path.join(tmp, 'a.tsx'), "const a = '#fff'; const b = '#abcdef'; const c = 'rgba(0,0,0,1)'; const d = '#notacolour';");
fs.mkdirSync(path.join(tmp, 'styles'));
fs.writeFileSync(path.join(tmp, 'styles', 'tokens.css'), ':root { --x: #123456; }');
const counted = countRawColours(tmp);
assert(counted.total === 3, `countRawColours finds 3 colours and skips tokens.css (got ${counted.total})`);
// Ceiling: strict mode fails above it, warn mode never blocks a deploy, and it is lowered only on --update
const ceilingFile = path.join(tmp, 'ceiling.json');
fs.writeFileSync(ceilingFile, JSON.stringify({ total: 2 }));
assert(checkCeiling({ srcDir: tmp, ceilingFile }).code === 1, 'strict check fails above the ceiling');
assert(checkCeiling({ srcDir: tmp, ceilingFile, warn: true }).code === 0, 'warn mode does not fail the build');
fs.writeFileSync(ceilingFile, JSON.stringify({ total: 9 }));
checkCeiling({ srcDir: tmp, ceilingFile });
assert(JSON.parse(fs.readFileSync(ceilingFile, 'utf-8')).total === 9, 'a normal run does not rewrite the ceiling file');
checkCeiling({ srcDir: tmp, ceilingFile, update: true });
assert(JSON.parse(fs.readFileSync(ceilingFile, 'utf-8')).total === 3, '--update lowers the ceiling');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8'));
assert(!/check:colours(?! *-- *--warn)/.test(pkg.scripts.build) && /rawColourCount\.mjs --warn/.test(pkg.scripts.build), 'build runs the colour check in warn mode only');
fs.rmSync(tmp, { recursive: true, force: true });

// An errored field must stand out more than a normal one (spec 5.3: error border = --st-danger-text)
assert(t['--border-invalid'] === t['--st-danger-text'], '--border-invalid is the danger text colour');
assert(pair('--border-invalid', '--surface') >= 3, `--border-invalid on --surface is ${pair('--border-invalid', '--surface')} (needs 3)`);

console.log('\n✅ design tokens OK');
