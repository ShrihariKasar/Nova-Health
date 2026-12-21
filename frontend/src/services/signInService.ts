// Sign-in for the plain login page (client onboarding Phase 2; server: accounts LoginView + onboarding/signin.py).
// The server decides everything about the person: role, department, home screen and workspaces. Nothing is guessed here.
import api from './api';
import { chooseHospital, forgetHospital } from './hospitalCode';
import type { RoleType, User } from '../types';

export interface InstanceInfo {
  /** 'demo' = North Hospital with its demo logins; 'client' = a hospital set up from zero */
  instance: 'demo' | 'client';
  /** a hospital has been set up on this copy */
  onboarded: boolean;
  hospital: { name: string; logoUrl: string } | null;
  /** the Hospital Admin has pressed Go live (always true on the demo) */
  live: boolean;
  /** switched-on modules on a client copy (null on the demo: everything is on) */
  modules: string[] | null;
  /** Job 3: one server for every hospital; `hospital` is null until a hospital code is chosen */
  multiHospital: boolean;
}

export const instanceInfo = async (): Promise<InstanceInfo> => {
  const d = (await api.get('/onboarding/instance/')).data || {};
  return {
    multiHospital: d.multiHospital === true,
    instance: d.instance === 'client' ? 'client' : 'demo',
    onboarded: Boolean(d.onboarded),
    live: d.live !== false,
    modules: Array.isArray(d.modules) ? d.modules.map(String) : null,
    hospital: d.hospital ? { name: String(d.hospital.name || ''), logoUrl: String(d.hospital.logoUrl || '') } : null,
  };
};

/** A refused sign-in: the server's reason, the tries left before the login is locked, or the seconds still locked. */
export class SignInRefused extends Error {
  triesLeft?: number;
  lockedSeconds?: number;
  constructor(message: string, extra: { triesLeft?: number; lockedSeconds?: number } = {}) {
    super(message);
    this.triesLeft = extra.triesLeft;
    this.lockedSeconds = extra.lockedSeconds;
  }
}

export const signIn = async (emailOrUsername: string, password: string): Promise<{ token: string; user: User }> => {
  try {
    // F16: the login decides the hospital, never the browser. Forget the last one so the request carries no X-Hospital
    // and the server finds the hospital from the email (otherwise a Saiyadri login is checked against Sunrise).
    forgetHospital();
    const res = await api.post('/auth/login/', { emailOrUsername, password });
    const u = res.data?.user || {};
    if (!res.data?.accessToken || !u.id) throw new SignInRefused('The server did not sign you in. Try again.');
    // Job 3: on a server shared by every hospital the reply names the hospital the login belongs to. From now on every
    // request carries it; a different hospital than this browser's last one clears its saved data first.
    if (res.data?.hospital?.code) chooseHospital(String(res.data.hospital.code));
    return {
      token: res.data.accessToken,
      user: {
        id: u.id,
        username: u.username,
        email: u.email,
        firstName: u.firstName || '',
        lastName: u.lastName || '',
        role: u.role as RoleType,
        employeeId: u.username,
        departmentId: u.departmentCode ? String(u.departmentCode).toLowerCase() : undefined,
        departmentCode: u.departmentCode || undefined,
        departmentName: u.departmentName || undefined,
        mustChangePassword: Boolean(u.mustChangePassword),
        assignedDepartments: u.assignedDepartments || [],
        workspaceAccess: u.workspaceAccess || [],
        inventoryProfiles: u.inventoryProfiles || [],
        otRole: u.otRole || undefined,
        homeRoute: u.homeRoute,
        workspaces: u.workspaces || [],
        doctorProfile: u.doctorProfile || undefined,
        designation: u.designation,
      },
    };
  } catch (e) {
    if (e instanceof SignInRefused) throw e;
    const data = (e as { response?: { data?: Record<string, unknown> } })?.response?.data;
    if (!data) throw new SignInRefused('Could not reach the hospital server. Check your connection and try again.');
    const message = String((data.non_field_errors as string[] | undefined)?.[0] || data.error || data.detail || 'Sign-in was refused.');
    throw new SignInRefused(message, {
      triesLeft: typeof data.triesLeft === 'number' ? data.triesLeft : undefined,
      lockedSeconds: typeof data.lockedSeconds === 'number' ? data.lockedSeconds : undefined,
    });
  }
};
