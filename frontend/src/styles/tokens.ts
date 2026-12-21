// Design token names as var() strings for inline styles (docs/UI_TOKEN_SPEC.md).
// Layers 2 and 3 only; base colours stay private to tokens.css. Keep in step with tokens.css (the token test checks).

export const TOKEN_NAMES = [
  'page', 'surface', 'surface-subtle', 'surface-hover', 'text', 'text-strong',
  'text-secondary', 'text-muted', 'text-disabled', 'label', 'border-card', 'divider',
  'border-field', 'switch-off', 'focus-ring', 'overlay', 'primary', 'primary-strong',
  'on-primary', 'primary-tint', 'primary-border', 'selected-bg', 'selected-border', 'st-new-bg',
  'st-new-text', 'st-new-border', 'st-new-solid', 'st-waiting-bg', 'st-waiting-text', 'st-waiting-border',
  'st-waiting-solid', 'st-waiting-fill', 'st-done-bg', 'st-done-text', 'st-done-border', 'st-done-solid',
  'st-done-flash', 'st-danger-bg', 'st-danger-text', 'st-danger-border', 'st-danger-solid', 'st-blocked-bg',
  'st-blocked-text', 'st-blocked-border', 'st-blocked-solid', 'st-occupied-bg', 'st-occupied-text', 'st-occupied-border',
  'st-occupied-solid', 'st-neutral-bg', 'st-neutral-text', 'st-neutral-border', 'toast-bg', 'toast-error-bg',
  'toast-text', 'toast-close', 'toast-icon-ok', 'toast-icon-error', 'font-ui', 'font-mono',
  'fs-xs', 'fs-sm', 'fs-md', 'fs-lg', 'fs-xl', 'fs-2xl',
  'fs-title', 'sp-1', 'sp-2', 'sp-3', 'sp-4', 'sp-5',
  'sp-6', 'sp-7', 'sp-8', 'row-pad-y', 'cell-pad-x', 'control-h',
  'control-h-sm', 'r-sm', 'r-md', 'r-lg', 'r-xl', 'r-full',
  'sh-1', 'sh-2', 'sh-3', 'sh-toast', 'sh-alert', 'on-primary-chip-bg',
  'on-primary-chip-border', 'dur-press', 'dur-fast', 'dur-normal', 'dur-slow', 'ease',
  'primary-tint-strong', 'focus-glow', 'sh-nav-active', 'sh-menu', 'sh-dialog', 'sh-chip-on', 'sh-kpi-hover', 'sh-knob', 'border-invalid', 'dur-instant',
  'selected-strong', 'r-pill', 'r-xs', 'r-control', 'r-control-sm', 'fs-title-weight',
  'chip-on-bg',
  'st-engaged-bg', 'st-engaged-text', 'st-engaged-border', 'st-engaged-solid', 'st-checkout-bg', 'st-checkout-text', 'st-checkout-border', 'st-checkout-solid',
] as const;

export type TokenName = (typeof TOKEN_NAMES)[number];

export const T = Object.fromEntries(TOKEN_NAMES.map((n) => [n, `var(--${n})`])) as Record<TokenName, string>;
