// The Hospital Admin's "Set up your hospital" page (client onboarding Phase 3b; server: onboarding/sections.py).
import api from './api';
import { OnboardingRefused } from './onboardingService';
import type { FieldErrors, OnboardingForm, OnboardingOptions, ShiftTimes } from './onboardingService';

export type SectionKey = 'hospital' | 'contact' | 'campuses' | 'modules' | 'shifts' | 'profile';

export interface SetupState {
  hospital: { name: string; shortName: string; type: string; registrationNo: string; gstin: string; pan: string; hasLogo: boolean };
  contact: OnboardingForm['contact'];
  campuses: { name: string; address: string }[];
  modules: { plan: string; on: string[]; purchaseMode: string; starterLists: boolean };
  shifts: { shifts: Record<string, ShiftTimes>; opd: { days: string[]; from: string; to: string } };
  profile: { name: string; email: string; mobile: string; designation: string };
  progress: {
    mine: { key: SectionKey; title: string; done: boolean }[];
    mineDone: number;
    mineTotal: number;
    departments: { code: string; name: string; admins: number; staff: number; done: boolean }[];
    departmentsDone: number;
    departmentsTotal: number;
    percent: number;
    ready: boolean;
  };
  options: OnboardingOptions;
}

/** The section of the shared step screens (OnboardingSteps) each setup section uses. */
export const STEP_OF: Record<SectionKey, number> = { hospital: 0, contact: 1, campuses: 2, modules: 3, shifts: 4, profile: 5 };
/** Server field name -> the step screens' field key. */
const PREFIX: Record<SectionKey, (k: string) => string> = {
  hospital: (k) => (k ? `hospital.${k}` : ''), contact: (k) => (k ? `contact.${k}` : ''), campuses: (k) => k, modules: (k) => k,
  shifts: (k) => k, profile: (k) => (k ? `admin.${k}` : ''),
};

/** The step screens' form, filled from what the server has saved. The logo is shown from the server, not re-sent. */
export const formFrom = (s: SetupState, logoUrl: string): OnboardingForm => ({
  hospital: { name: s.hospital.name, shortName: s.hospital.shortName, type: s.hospital.type || 'HOSPITAL', registrationNo: s.hospital.registrationNo, gstin: s.hospital.gstin, pan: s.hospital.pan, logo: s.hospital.hasLogo ? logoUrl : '' },
  contact: { ...s.contact },
  campuses: s.campuses.length ? s.campuses.map((c) => ({ ...c })) : [{ name: 'Main campus', address: '' }],
  plan: s.modules.plan,
  extraModules: s.modules.on.filter((k) => !s.options.modules.find((m) => m.key === k)?.always),
  starterLists: s.modules.starterLists,
  shifts: JSON.parse(JSON.stringify(s.shifts.shifts)),
  opd: { ...s.shifts.opd, days: [...s.shifts.opd.days] },
  admin: { ...s.profile },
  setupKey: '',
});

const body = (section: SectionKey, f: OnboardingForm, logoChanged: boolean) => {
  if (section === 'hospital') {
    const { logo, ...rest } = f.hospital;
    return logoChanged ? { ...rest, logo } : rest;
  }
  if (section === 'contact') return f.contact;
  if (section === 'campuses') return { campuses: f.campuses };
  if (section === 'modules') return { plan: f.plan, extraModules: f.extraModules, starterLists: f.starterLists };
  if (section === 'shifts') return { shifts: f.shifts, opd: f.opd };
  return { name: f.admin.name, mobile: f.admin.mobile, designation: f.admin.designation };
};

export const setupService = {
  state: async (): Promise<SetupState> => (await api.get('/onboarding/setup/')).data,
  save: async (section: SectionKey, f: OnboardingForm, logoChanged: boolean): Promise<SetupState> => {
    try {
      return (await api.post(`/onboarding/setup/${section}/`, body(section, f, logoChanged))).data;
    } catch (e) {
      const data = (e as { response?: { data?: { errors?: FieldErrors } } })?.response?.data;
      if (data?.errors) {
        const mapped: FieldErrors = {};
        Object.entries(data.errors).forEach(([k, v]) => { mapped[PREFIX[section](k)] = v; });
        throw new OnboardingRefused(mapped);
      }
      throw new OnboardingRefused({ '': 'Could not reach the hospital server. Check your connection and try again.' });
    }
  },
};
