// Reception redesign: the four stages a receptionist sees (docs/HEALTHRAY_GAP.md, rule 3).
// Display only — the real queue status is unchanged and still shown in the side panel.
// Kept free of service imports so it can be tested and reused anywhere.

export type Stage = 'waiting' | 'engaged' | 'checkout' | 'done';

/** The fields the stage depends on (a subset of SharedQueueToken). */
export interface StageInput {
  status: string;
  callingStatus?: string;
  awaitingReports?: boolean;
  feePaid?: boolean;
  totalFee?: number;
}

export const STAGES: { key: Stage; label: string; state: 'waiting' | 'engaged' | 'checkout' | 'done' }[] = [
  { key: 'waiting', label: 'Waiting', state: 'waiting' },
  { key: 'engaged', label: 'Engaged', state: 'engaged' },
  { key: 'checkout', label: 'Checkout', state: 'checkout' },
  { key: 'done', label: 'Done', state: 'done' },
];

const CANCELLED = ['NO_SHOW', 'CANCELLED'];

export const stageOf = (t: StageInput): Stage => {
  if (CANCELLED.includes(t.status)) return 'done';
  if (t.status === 'COMPLETED') return !t.feePaid && (t.totalFee || 0) > 0 ? 'checkout' : 'done';
  if (t.status === 'IN_CONSULTATION' || t.awaitingReports || t.callingStatus === 'CALLING') return 'engaged';
  return 'waiting';
};

export const stageLabel = (s: Stage) => STAGES.find((x) => x.key === s)?.label || s;

/** +91 98XXX XX177 — enough to recognise a patient at a public counter, not enough to copy the number. */
export const maskPhone = (phone?: string | null): string => {
  const p = (phone || '').trim();
  if (!p) return '—';
  const m = p.match(/^(\+\d{1,3}\s?)?(\d{10})$/);
  if (!m) return p;
  const d = m[2];
  return `${m[1] ? m[1].trim() + ' ' : ''}${d.slice(0, 2)}XXX XX${d.slice(7)}`;
};

/** Doctor names written differently in different places ("Dr. Rao", "Rao (Medicine)") still match. */
export const norm = (s?: string | null) => (s || '').toLowerCase().replace(/^(dr\.?\s*)+/, '').replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
export function sameDoctor(a?: string | null, b?: string | null) {
  const x = norm(a);
  const y = norm(b);
  return !!x && !!y && (x === y || x.startsWith(y) || y.startsWith(x));
}

/** "Dr. Dr. Nikhil" (a title typed into the name and added again) → "Dr. Nikhil". Display only. */
export const doctorTitle = (name: string): string => {
  const rest = name.replace(/^\s*(dr\.?\s+)+/i, '');
  return rest === name.trim() ? name.trim() : `Dr. ${rest}`;
};
