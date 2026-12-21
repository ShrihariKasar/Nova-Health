// OPD admin configuration on the server. The OPD admin screens save through saveOpdConfig: the server first, then this
// browser's copy (integration plan Task 7, 7 Dec 2026). Changes made on other browsers are pulled in, so every desk
// prices, books and checks policy from the same settings. Other screens that still write the department store are
// published in the background (OPD admin only), as before.
import api from './api';
import { OPD_CONFIG_KEYS, OpdConfigKind, applyConfigDoc, configVersions, saveConfigDoc, setConfigVersion } from './opdConfigDocs';
import {
  getDepartmentDoctors,
  getDepartmentRooms,
  getDepartmentSchedules,
  getDepartmentTariffMaster,
  getDepartmentWorkspaceById,
} from '../pages/department/departmentWorkspaceStore';

const OPD = '1';
type Kind = OpdConfigKind;
const KEYS = OPD_CONFIG_KEYS;
const EVENTS: Record<string, Kind> = {
  north_hospital_workspaces_updated: 'workspace',
  north_hospital_dept_doctors_updated: 'doctors',
  north_hospital_dept_rooms_updated: 'rooms',
  north_hospital_dept_schedules_updated: 'schedules',
  north_hospital_dept_tariff_updated: 'tariff',
};
const ADMIN_ROLES = ['DEPARTMENT_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'];

let applying = false;
let started = false;
const timers: Partial<Record<Kind, ReturnType<typeof setTimeout>>> = {};

const signedIn = () => {
  const t = localStorage.getItem('token');
  return !!t && !t.startsWith('local-');
};
const isAdmin = () => {
  try {
    return ADMIN_ROLES.includes(JSON.parse(localStorage.getItem('user') || '{}').role);
  } catch {
    return false;
  }
};
const versions = () => configVersions(localStorage);
const setVersion = (kind: Kind, v: number) => setConfigVersion(localStorage, kind, v);

/** What this browser holds for the OPD department, in the shape the server stores. */
const local = (kind: Kind): unknown => {
  switch (kind) {
    case 'workspace': return getDepartmentWorkspaceById(OPD);
    case 'doctors': return getDepartmentDoctors(OPD);
    case 'rooms': return getDepartmentRooms(OPD);
    case 'schedules': return getDepartmentSchedules(OPD);
    default: return getDepartmentTariffMaster(OPD);
  }
};

async function publish(kind: Kind) {
  if (!signedIn() || !isAdmin()) return;
  try {
    const res = await api.put<{ version: number; changes: string[] }>(`/opd/config/${kind}/`, { data: local(kind), base_version: versions()[kind] ?? 0 });
    setVersion(kind, res.data.version);
  } catch (err) {
    // step 3 OPD (9 Dec 2026): another admin saved first, so this copy was old: show the latest settings
    if ((err as { response?: { status?: number } })?.response?.status === 409) void pullOpdConfig();
    const msg = (err as { response?: { data?: { detail?: string } } }).response?.data?.detail || 'OPD settings were not saved on the server.';
    window.dispatchEvent(new CustomEvent('nh_opd_api_error', { detail: msg }));
  }
}

/** Write a server document into the browser cache (replacing only the OPD department's part). */
const apply = (kind: Kind, data: unknown) => applyConfigDoc(localStorage, kind, data);

/** Tell the open screens which documents changed (the background publisher ignores these). */
function announce(changed: Kind[]) {
  applying = true;
  try {
    Object.entries(EVENTS).forEach(([ev, kind]) => changed.includes(kind) && window.dispatchEvent(new CustomEvent(ev)));
    window.dispatchEvent(new Event('nh_data_sync'));
  } finally {
    applying = false;
  }
}

/**
 * Save one OPD setup document: signed in, on the hospital server first (a refusal or a server that cannot be reached
 * is thrown to the screen, and nothing changes in this browser); then this browser's copy. Demo sign-in: the copy only.
 */
export async function saveOpdConfig(kind: Kind, data: unknown): Promise<void> {
  const put = signedIn()
    ? async (k: Kind, d: unknown, base: number) => {
        try {
          return (await api.put<{ version: number }>(`/opd/config/${k}/`, { data: d, base_version: base })).data.version;
        } catch (err) {
          // another admin saved first: show the latest settings; the screen tells the admin to make the change again
          if ((err as { response?: { status?: number } })?.response?.status === 409) await pullOpdConfig();
          throw err;
        }
      }
    : null;
  await saveConfigDoc(localStorage, kind, data, put);
  announce([kind]);
}

export async function pullOpdConfig() {
  if (!signedIn()) return;
  try {
    const res = await api.get<{ docs: Record<string, { data: unknown; version: number }> }>('/opd/config/');
    const docs = res.data.docs || {};
    const mine = versions();
    const changed: Kind[] = [];
    (Object.keys(KEYS) as Kind[]).forEach((kind) => {
      const doc = docs[kind];
      if (!doc) return; // nothing on the server yet: this browser no longer publishes its own copy (the one-time move does that)
      if ((mine[kind] || 0) < doc.version) {
        apply(kind, doc.data);
        setVersion(kind, doc.version);
        changed.push(kind);
      }
    });
    if (changed.length) announce(changed);
  } catch {
    /* offline: keep the cached settings */
  }
}

export function startOpdConfigSync() {
  if (started || typeof window === 'undefined') return;
  started = true;
  Object.entries(EVENTS).forEach(([ev, kind]) =>
    window.addEventListener(ev, () => {
      if (applying || !signedIn() || !isAdmin()) return;
      clearTimeout(timers[kind]);
      timers[kind] = setTimeout(() => void publish(kind), 400);
    }),
  );
  void pullOpdConfig();
  setInterval(() => {
    if (signedIn() && document.visibilityState === 'visible') void pullOpdConfig();
  }, 15000);
}
