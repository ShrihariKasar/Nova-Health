// Raw-colour ceiling (UI redesign Phase 1): screens may only lose hard-coded colours, never gain them.
// Run by `npm run build` (check:colours). Fails when the count rises above rawColourCeiling.json,
// and lowers the ceiling when the count drops.
import * as fs from 'node:fs';
import * as path from 'node:path';

const PATTERN = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\(/g;
const EXCLUDE = path.join('styles', 'tokens.css');

/** @param {string} dir @returns {string[]} */
const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

/**
 * Hard-coded colours in every .ts/.tsx/.css file under dir, except styles/tokens.css.
 * @param {string} dir
 * @returns {{ total: number, byFile: Record<string, number> }}
 */
export function countRawColours(dir) {
  /** @type {Record<string, number>} */
  const byFile = {};
  let total = 0;
  for (const file of walk(dir)) {
    const rel = path.relative(dir, file);
    if (!/\.(ts|tsx|css)$/.test(rel) || rel === EXCLUDE) continue;
    const n = (fs.readFileSync(file, 'utf-8').match(PATTERN) || []).length;
    if (n) byFile[rel] = n;
    total += n;
  }
  return { total, byFile };
}

/**
 * Compare the count with the ceiling file.
 * Above it: code 1 (warn mode: message only, code 0). Below it: the file is lowered only when update is set.
 * @param {{ srcDir: string, ceilingFile: string, warn?: boolean, update?: boolean }} opts
 * @returns {{ code: number, message: string }}
 */
export function checkCeiling({ srcDir, ceilingFile, warn = false, update = false }) {
  const { total, byFile } = countRawColours(srcDir);
  const ceiling = JSON.parse(fs.readFileSync(ceilingFile, 'utf-8')).total;
  if (total > ceiling) {
    const top = Object.entries(byFile).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([f, n]) => `  ${n}  ${f}`).join('\n');
    const message = `${warn ? '⚠' : '❌'} Hard-coded colours rose to ${total} (ceiling ${ceiling}). Use tokens from src/styles/tokens.ts.\nMost in:\n${top}`;
    return { code: warn ? 0 : 1, message };
  }
  if (total < ceiling && update) {
    fs.writeFileSync(ceilingFile, JSON.stringify({ total }, null, 2) + '\n');
    return { code: 0, message: `Lowered ceiling to ${total}` };
  }
  const hint = total < ceiling ? ' — run npm run check:colours -- --update to lower it' : '';
  return { code: 0, message: `Hard-coded colours: ${total} (ceiling ${ceiling})${hint}` };
}

// CLI: node scripts/rawColourCount.mjs [--warn] [--update], from frontend/ or the repo root
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(here, 'rawColourCount.mjs');
if (isMain) {
  const args = process.argv.slice(2);
  const { code, message } = checkCeiling({
    srcDir: path.resolve(here, '..', 'src'),
    ceilingFile: path.resolve(here, 'rawColourCeiling.json'),
    warn: args.includes('--warn'),
    update: args.includes('--update'),
  });
  (code ? console.error : console.log)(message);
  process.exit(code);
}
