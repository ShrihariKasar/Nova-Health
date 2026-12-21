// OPD setup documents (integration plan Job A, Task 7, 7 Dec 2026). The OPD admin's settings are five documents on the
// hospital server (/opd/config/<kind>/). A save goes to the server first; this browser's copy is written only after
// the server said yes, so a refused or failed save leaves the browser exactly as it was. The demo sign-in has no
// server and keeps its settings in this browser, as before. No import of the api client, so the tests can load it.

export type OpdConfigKind = 'workspace' | 'doctors' | 'rooms' | 'schedules' | 'tariff';
export type KV = { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void };

export const OPD_DEPT_ID = '1';
export const OPD_CONFIG_KEYS: Record<OpdConfigKind, string> = {
  workspace: 'north_hospital_dept_workspaces',
  doctors: 'north_hospital_dept_doctors',
  rooms: 'north_hospital_dept_rooms',
  schedules: 'north_hospital_dept_schedules',
  tariff: 'north_hospital_dept_tariffs_v1',
};
export const OPD_CONFIG_VERSIONS = 'nh_opd_config_versions';

const readJson = <T,>(store: KV, key: string, fallback: T): T => {
  try {
    const raw = store.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

export const configVersions = (store: KV): Record<string, number> => readJson(store, OPD_CONFIG_VERSIONS, {});
export const setConfigVersion = (store: KV, kind: OpdConfigKind, v: number) =>
  store.setItem(OPD_CONFIG_VERSIONS, JSON.stringify({ ...configVersions(store), [kind]: v }));

const isOpd = (x: { departmentId?: string }) => String(x?.departmentId ?? OPD_DEPT_ID) === OPD_DEPT_ID;

/** Write one OPD document into this browser's copy, replacing only the OPD department's part. */
export function applyConfigDoc(store: KV, kind: OpdConfigKind, data: unknown) {
  const key = OPD_CONFIG_KEYS[kind];
  if (kind === 'workspace') {
    const ws = data as { id?: string; departmentId?: string };
    const all = readJson<Array<{ id?: string; departmentId?: string }>>(store, key, []);
    const i = all.findIndex((w) => w.id === ws.id || (ws.departmentId && w.departmentId === ws.departmentId));
    store.setItem(key, JSON.stringify(i === -1 ? [...all, ws] : all.map((w, j) => (j === i ? ws : w))));
  } else if (kind === 'tariff') {
    const t = data as { departmentId?: string };
    store.setItem(key, JSON.stringify({ ...readJson<Record<string, unknown>>(store, key, {}), [t.departmentId || OPD_DEPT_ID]: t }));
  } else {
    const others = readJson<Array<{ departmentId?: string }>>(store, key, []).filter((x) => !isOpd(x));
    store.setItem(key, JSON.stringify([...(data as unknown[]), ...others]));
  }
}

/**
 * Save one OPD document. `put` sends it to the server with the version this browser holds (`base`, 0 for none; step 3
 * OPD, 9 Dec 2026: the server refuses a save made on an old copy) and returns the server's new version; it is null for
 * the demo sign-in. A failure of `put` is thrown to the caller and nothing is written here.
 */
export async function saveConfigDoc(
  store: KV,
  kind: OpdConfigKind,
  data: unknown,
  put: ((kind: OpdConfigKind, data: unknown, base: number) => Promise<number>) | null,
): Promise<number | null> {
  const version = put ? await put(kind, data, configVersions(store)[kind] ?? 0) : null;
  applyConfigDoc(store, kind, data);
  if (version !== null) setConfigVersion(store, kind, version);
  return version;
}

/** Replace the item with the same id where it is, or put a new one first (as the department store did). */
export const upsertById = <T extends { id: string }>(list: T[], item: T): T[] =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list];

type DoctorFee = { id: string; staffId?: string; consultationFee?: number };
type RoomFee = { id: string; facilityFee?: number; hourlyProcedureRate?: number };
type TariffFees = {
  doctorTariffs?: Array<{ doctorId?: string; staffId?: string; standardFee?: number }>;
  roomTariffs?: Array<{ roomId?: string; facilityFee?: number; hourlyProcedureRate?: number }>;
};

/**
 * A saved fee tariff carries its fees to the doctor list (consultation fee) and the chamber list (facility fees), as
 * the department store did. Returns only the lists that changed (null = nothing to save).
 */
export function tariffFollowOn<D extends DoctorFee, R extends RoomFee>(tariff: TariffFees, doctors: D[], rooms: R[]): { doctors: D[] | null; rooms: R[] | null } {
  let docChanged = false;
  const nextDoctors = doctors.map((d) => {
    const t = (tariff.doctorTariffs || []).find((x) => x.doctorId === d.id || (!!x.staffId && x.staffId === d.staffId));
    if (!t || t.standardFee === undefined || d.consultationFee === t.standardFee) return d;
    docChanged = true;
    return { ...d, consultationFee: t.standardFee };
  });
  let roomChanged = false;
  const nextRooms = rooms.map((r) => {
    const t = (tariff.roomTariffs || []).find((x) => x.roomId === r.id);
    if (!t || (r.facilityFee === t.facilityFee && r.hourlyProcedureRate === t.hourlyProcedureRate)) return r;
    roomChanged = true;
    return { ...r, facilityFee: t.facilityFee, hourlyProcedureRate: t.hourlyProcedureRate };
  });
  return { doctors: docChanged ? nextDoctors : null, rooms: roomChanged ? nextRooms : null };
}
