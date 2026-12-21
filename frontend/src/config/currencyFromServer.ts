// The hospital's currency is decided on the hospital server (GET /organization/profile, field `currency`); this
// browser keeps only a copy of it (integration plan Task 7, 7 Dec 2026). No React and no api client here, so the tests
// can load it.
import type { CurrencyCode } from './currency';

/** The server's currency as one of the codes the screens support, or null when it is missing or not supported. */
export const currencyOf = (profile: unknown): CurrencyCode | null => {
  const raw = String((profile as { currency?: unknown } | null)?.currency ?? '').toUpperCase();
  if (raw.startsWith('USD')) return 'USD';
  if (raw.startsWith('INR')) return 'INR';
  return null;
};
