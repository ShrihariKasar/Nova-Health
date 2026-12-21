// Doctor-access Phase 4 (department switcher): the last workspace a person opened, per login, in this browser.
// Only a convenience: the server's list (user.workspaces) decides what may be opened, and an entry that is no longer in
// it is ignored. Browser storage can be missing or blocked, so every read and write is guarded.
import type { User } from '../types';

const key = (userId: string | number) => `hms.lastWorkspace.${userId}`;
const path = (route: string) => route.split('?')[0];

/** The workspace of the server's list that this pathname belongs to, if any. */
export const workspaceFor = (user: User | null | undefined, pathname: string) =>
  (user?.workspaces || []).find((w) => pathname === path(w.route) || pathname.startsWith(`${path(w.route)}/`));

export const rememberWorkspace = (user: User | null | undefined, route: string) => {
  if (!user?.id) return;
  try { localStorage.setItem(key(user.id), route); } catch { /* storage unavailable: nothing remembered */ }
};

/** The workspace this person opened last in this browser, if it is still one of theirs; otherwise null. */
export const lastWorkspace = (user: User | null | undefined) => {
  if (!user?.id) return null;
  let last: string | null = null;
  try { last = localStorage.getItem(key(user.id)); } catch { last = null; }
  return last && (user.workspaces || []).some((w) => w.route === last) ? last : null;
};

/** Where to land after sign-in: the last workspace opened if it is still one of theirs, else the server's home. */
export const preferredHome = (user: User | null | undefined) => {
  const home = user?.homeRoute || '/unauthorized';
  if (!user?.id) return home;
  let last: string | null = null;
  try { last = localStorage.getItem(key(user.id)); } catch { last = null; }
  return last && (user.workspaces || []).some((w) => w.route === last) ? last : home;
};
