// The one-time move of old browser records to the hospital's server (integration plan Job A, Task 8, 8 Dec 2026).
// Before 7 Dec 2026 nurse handovers, outside patient documents and the chamber assistant's contact log were kept only
// in this browser. After a sign-in to the server each old record is sent as moved (`imported`: it keeps who wrote it
// and when) with its old browser id as its reference, so a repeat (another tab, another sign-in, another user on a
// shared PC) never makes a second copy. A record leaves the browser only after the server has saved it:
// - refused (400, 404, 409, 413): that record stays; the others go on;
// - not allowed for this user (401, 403): that kind stays for a user who may save it;
// - server unreachable or failing (no answer, 5xx): the move stops and everything left stays, for the next sign-in.
// Unreadable stores, records without an id and scans that cannot be read stay untouched. No other key is touched.
// No server import here: the caller passes the sender, so the tests run without a server.

/** The only three browser keys this move reads or changes. */
export const MOVE_KEYS = {
  handovers: 'nh_nurse_handovers',
  documents: 'nh_patient_documents',
  contacts: 'nh_assistant_log',
} as const;

/** The old records go only into North Hospital: the one hospital this app served before the multi-hospital sign-in
 *  (user decision, 8 Dec 2026). Nothing in the browser says which hospital (or the demo) wrote them; since that
 *  sign-in, choosing another hospital clears this browser first. Signed in anywhere else, they are left untouched. */
export const MOVE_HOSPITAL = 'NORTH-01';
export const movesInto = (code: string): boolean => code.trim().toUpperCase() === MOVE_HOSPITAL;

export interface MoveStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Posts one moved record. Resolves when the server saved it (or already had it); throws the server's error. */
export interface MoveSender {
  handover(body: Record<string, unknown>): Promise<unknown>;
  document(fields: Record<string, string>, file: File | null): Promise<unknown>;
  contact(body: Record<string, unknown>): Promise<unknown>;
}

type Rec = Record<string, unknown> & { id: string };
type Kind = keyof typeof MOVE_KEYS;
/** What to do after a failed send. */
type Next = 'keep' | 'stop-kind' | 'stop-all';

const statusOf = (err: unknown): number | null => {
  const s = (err as { response?: { status?: unknown } } | null)?.response?.status;
  return typeof s === 'number' ? s : null;
};
const nextAfter = (err: unknown): Next => {
  const s = statusOf(err);
  if (s === null || s >= 500 || s === 408 || s === 429) return 'stop-all';   // no answer, failing or busy
  if (s === 401 || s === 403) return 'stop-kind';
  return 'keep';
};

/** The store's records, or null when it is missing or cannot be read (then it is left alone). */
const readList = (store: MoveStore, key: string): unknown[] | null => {
  const raw = store.getItem(key);
  if (raw === null) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
};
const hasId = (r: unknown): r is Rec => !!r && typeof r === 'object' && typeof (r as Rec).id === 'string' && (r as Rec).id !== '';

/** Removes the one moved record (same id and content), re-reading the store first so a record written meanwhile,
 *  or a twin with the same id, is never lost. */
const dropMoved = (store: MoveStore, key: string, moved: Rec) => {
  const now = readList(store, key);
  if (!now) return;
  const same = JSON.stringify(moved);
  const at = now.findIndex((r) => JSON.stringify(r) === same);
  if (at < 0) return;
  const left = now.filter((_, i) => i !== at);
  if (left.length) store.setItem(key, JSON.stringify(left));
  else store.removeItem(key);
};

/** A short fixed fingerprint of a record's content (FNV-1a), so the same record always gets the same reference. */
const fingerprint = (text: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
};
/** The server reference for each record: its old id, or (when old records share an id, as `alog-<time>` ids made in
 *  the same millisecond do) the id plus a fingerprint of its content, at most 64 characters. */
const referencesOf = (records: Rec[]) => {
  const count = new Map<string, number>();
  for (const r of records) count.set(r.id, (count.get(r.id) || 0) + 1);
  return (r: Rec) => ((count.get(r.id) || 0) > 1 ? `${r.id.slice(0, 55)}#${fingerprint(JSON.stringify(r))}` : r.id.slice(0, 64));
};

/** A scan kept as a data URL, back as a file; null when it cannot be read. */
const fileOf = (d: Rec): File | null | 'unreadable' => {
  const url = d.dataUrl;
  if (typeof url !== 'string' || !url) return null;
  const m = /^data:([^;,]*)(?:;[^;,=]+=[^;,]*)*(;base64)?,(.*)$/s.exec(url);   // media type, optional name=value parts
  if (!m) return 'unreadable';
  try {
    const bytes = m[2] ? Uint8Array.from(atob(m[3]), (ch) => ch.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(m[3]));
    const type = m[1] || (typeof d.fileType === 'string' ? d.fileType : '') || 'application/octet-stream';
    return new File([bytes], typeof d.fileName === 'string' && d.fileName ? d.fileName : 'document', { type });
  } catch {
    return 'unreadable';
  }
};

const str = (v: unknown) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));
const pick = (r: Rec, keys: string[]) => Object.fromEntries(keys.filter((k) => r[k] !== undefined && r[k] !== null).map((k) => [k, r[k]]));

/** Builds the send for one record, or null when it cannot be sent faithfully (it stays). */
const sendFor = (kind: Kind, r: Rec, ref: string, send: MoveSender): (() => Promise<unknown>) | null => {
  if (kind === 'handovers') {
    const body = { ...pick(r, ['at', 'shift', 'from', 'to', 'situation', 'background', 'assessment', 'recommendation', 'checklist', 'exceptions', 'counts']), clientRef: ref, imported: true };
    return () => send.handover(body);
  }
  if (kind === 'contacts') {
    const body = { ...pick(r, ['kind', 'ref', 'uhid', 'at', 'by', 'note']), clientRef: ref, imported: true };
    return () => send.contact(body);
  }
  const file = fileOf(r);
  if (file === 'unreadable') return null;
  const fields: Record<string, string> = { clientRef: ref, imported: 'true' };
  for (const k of ['uhid', 'title', 'category', 'source', 'reportDate', 'note', 'doctor', 'uploadedBy', 'uploadedAt', 'shownToDoctorAt']) {
    const v = str(r[k]);
    if (v) fields[k] = v;
  }
  return () => send.document(fields, file);
};

/** Moves every old record it can. Returns how many moved, how many stay in the browser, and whether the move was
 *  stopped because the server did not answer (then it should run again soon). */
export async function moveBrowserData(store: MoveStore, send: MoveSender): Promise<{ moved: number; kept: number; stopped: boolean }> {
  let moved = 0;
  let kept = 0;
  let stopAll = false;
  for (const kind of Object.keys(MOVE_KEYS) as Kind[]) {
    const key = MOVE_KEYS[kind];
    const records = readList(store, key);
    if (!records) continue;
    const refOf = referencesOf(records.filter(hasId));
    let stopKind = false;
    for (const r of records) {
      if (stopAll || stopKind) {
        kept += 1;
        continue;
      }
      const go = hasId(r) ? sendFor(kind, r, refOf(r), send) : null;
      if (!go) {
        kept += 1;
        console.warn(`Old browser record not moved (${kind}): it has no id or its scan cannot be read; it stays in this browser.`);
        continue;
      }
      try {
        await go();
        dropMoved(store, key, r as Rec);
        moved += 1;
      } catch (err) {
        kept += 1;
        const next = nextAfter(err);
        if (next === 'stop-all') stopAll = true;
        if (next === 'stop-kind') stopKind = true;
        console.warn(`Old browser record not moved yet (${kind}, ${(r as Rec).id}): HTTP ${statusOf(err) ?? 'no answer'}; it stays for the next sign-in.`);
      }
    }
  }
  return { moved, kept, stopped: stopAll };
}
