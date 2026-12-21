// New accounts (docs/HEALTHRAY_GAP.md section 27; plan Task 1): "Register your hospital" from the sign-in page, and the
// owner's list of hospital requests with Approve / Decline. ("Request access" was removed 13 Dec 2026: the Hospital Admin
// creates every staff login.) The server side is gap doc section
// 27.1 (built after the frontend); until then every call is refused with "This server does not take requests yet."
// Every refusal is an OnboardingRefused holding field errors in plain words (pages/auth/authRules.ts requestError).
import api from './api';
import { OnboardingRefused } from './onboardingService';
import type { OwnerResult } from './onboardingService';
import { requestError } from '../pages/auth/authRules';
import type { RegisterForm } from '../pages/auth/authRules';

export interface HospitalRequest {
  id: string;
  hospitalName: string;
  city: string;
  contactName: string;
  email: string;
  phone: string;
  beds: number | null;
  note: string;
  status: 'PENDING' | 'APPROVED' | 'DECLINED';
  receivedAt: string;
  decidedAt: string | null;
  hospitalCode: string;
  declineReason: string;
  /** the email already has a login at a hospital: the owner checks with them before approving */
  emailHasLogin: boolean;
}

const refused = (e: unknown): OnboardingRefused => {
  const response = (e as { response?: { status?: number; data?: unknown } })?.response;
  return new OnboardingRefused(requestError(response?.status, response?.data ?? null));
};

/** The trap field is sent only when something filled it in. */
const withoutEmptyTrap = <T extends { website: string }>(f: T) => {
  const { website, ...rest } = f;
  return website ? f : rest;
};

const call = async <T>(run: () => Promise<{ data: T }>): Promise<T> => {
  try {
    return (await run()).data;
  } catch (e) {
    throw refused(e);
  }
};

export const accountRequestService = {
  /** POST /onboarding/register/ — a hospital asks to be set up. Usually the owner approves it later and the reply is the
   *  same whether or not the email has a login (null here). A server with self sign-up on (HMS_SELF_SIGNUP, test copies)
   *  creates the hospital at once and answers with the owner form's result marked `created`: returned so the page shows
   *  the hospital code, the admin's email and the one-time password. */
  registerHospital: async (f: RegisterForm): Promise<OwnerResult | null> => {
    const body = withoutEmptyTrap({ ...f, hospitalName: f.hospitalName.trim(), city: f.city.trim(), contactName: f.contactName.trim(),
      email: f.email.trim(), phone: f.phone.trim(), beds: f.beds.trim() ? Number(f.beds.trim()) : null, note: f.note.trim() });
    const data = await call<(OwnerResult & { created?: boolean }) | { received?: boolean }>(() => api.post('/onboarding/register/', body));
    return data && 'created' in data && data.created && data.admin?.oneTimePassword ? data : null;
  },
  /** POST /onboarding/requests/ {ownerKey} — the owner's list. The key goes in the body, as on the owner form and on
   *  approve/decline: a custom header would need the server's CORS list changed and ends up in more logs. */
  ownerRequests: async (ownerKey: string): Promise<HospitalRequest[]> => {
    const data = await call<{ requests?: HospitalRequest[] }>(() => api.post('/onboarding/requests/', { ownerKey }));
    return Array.isArray(data?.requests) ? data.requests : [];
  },
  /** POST /onboarding/requests/<id>/approve/ — creates the hospital and its Hospital Admin login (one-time password). */
  approveRequest: async (ownerKey: string, id: string, f: { plan: string; extraModules: string[]; hospitalName: string }): Promise<OwnerResult> =>
    call<OwnerResult>(() => api.post(`/onboarding/requests/${encodeURIComponent(id)}/approve/`, { ownerKey, ...f, hospitalName: f.hospitalName.trim() })),
  /** POST /onboarding/requests/<id>/decline/ — a reason is required. */
  declineRequest: async (ownerKey: string, id: string, reason: string): Promise<void> => {
    await call(() => api.post(`/onboarding/requests/${encodeURIComponent(id)}/decline/`, { ownerKey, reason: reason.trim() }));
  },
};

export const { registerHospital, ownerRequests, approveRequest, declineRequest } = accountRequestService;
