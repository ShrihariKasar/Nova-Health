// Formatters and small helpers for the Inventory workspace views (no components here, so fast refresh keeps working).
import { serverMessage } from '../../services/inventoryService';
import type { InvLocation } from '../../services/inventoryService';

export const when = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export const day = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const qty = (n: number | null | undefined) => (n === null || n === undefined ? '—' : n.toLocaleString('en-IN'));

export const pretty = (s: string) => (s || '').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

export const TYPE_LABEL: Record<string, string> = {
  MEDICINE: 'Medicine', REAGENT: 'Reagent', CONSUMABLE: 'Consumable', CALIBRATOR: 'Calibrator', IMPLANT: 'Implant', EQUIPMENT_SPARE: 'Spare',
};

// Status colours live with the new-look rules (section 22, I3) so the old badge and the new pill use one table
export { statusTone } from './invRules';

/** "PH-STORE" → "Pharmacy Store" from the server's own location list (the code itself if the list isn't loaded). */
export const locName = (locations: InvLocation[] | null, code: string | null | undefined) =>
  (code && locations?.find((l) => l.code === code)?.name) || code || '—';

/** Run a server action; throw the server's own message (for dialogs) and refresh on success. */
export const run = async (fn: () => Promise<unknown>, onDone: () => void, fallback: string) => {
  try {
    await fn();
    onDone();
  } catch (e) {
    throw new Error(serverMessage(e, fallback));
  }
};
