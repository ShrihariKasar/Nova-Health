// WCAG 2.1 contrast helpers for the design tokens (UI redesign Phase 1).
// Used by the token test today and by the hospital brand-colour check in Phase 2.

const channel = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const luminance = (hex: string) => {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

/** Contrast ratio of two #rgb / #rrggbb colours, rounded to 2 decimals. */
export function contrastRatio(fg: string, bg: string): number {
  const [lo, hi] = [luminance(fg), luminance(bg)].sort((a, b) => a - b);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

/**
 * Every `--name: value` in the :root block, with `var(--x)` chains resolved.
 * With a scope (e.g. `[data-theme="v2"]`), that block's values override :root first.
 */
export function readTokens(css: string, scope?: string): Record<string, string> {
  const block = (sel: string) => css.match(new RegExp(`(?:^|\\n)\\s*${sel.replace(/[[\]"=]/g, '\\$&')}\\s*\\{([\\s\\S]*?)\\n\\}`))?.[1] ?? '';
  const raw: Record<string, string> = {};
  for (const b of [block(':root'), scope ? block(scope) : '']) {
    for (const m of b.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) raw[m[1]] = m[2].trim();
  }
  const resolve = (v: string, depth = 0): string => {
    const ref = v.match(/^var\((--[\w-]+)\)$/);
    return ref && depth < 10 && raw[ref[1]] !== undefined ? resolve(raw[ref[1]], depth + 1) : v;
  };
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, resolve(v)]));
}
