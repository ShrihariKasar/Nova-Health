// "Onboard your hospital" form (client onboarding Phase 3; server: onboarding/setup.py, modules.py).
// The server checks everything again and is the one that decides; the checks here only save a round trip.
import api from './api';

export interface ModuleInfo { key: string; name: string; always: boolean; needs: string[]; about: string }
export interface PlanInfo { key: string; name: string; modules: string[] }
export interface ShiftTimes { from: string; to: string }
export interface OnboardingOptions {
  types: { key: string; name: string }[];
  states: string[];
  days: string[];
  plans: PlanInfo[];
  modules: ModuleInfo[];
  defaults: { shifts: Record<string, ShiftTimes>; opd: { days: string[]; from: string; to: string } };
  limits: { logoBytes: number; campuses: number };
  /** the owner form can be used on this copy (an owner key is set) */
  ownerFormOpen: boolean;
  /** why a hospital cannot be set up on this copy now ('' when it can) */
  blocked: string;
}

export interface OnboardingForm {
  hospital: { name: string; shortName: string; type: string; registrationNo: string; gstin: string; pan: string; logo: string };
  contact: { address: string; city: string; state: string; pin: string; phone: string; emergencyPhone: string; email: string; website: string };
  campuses: { name: string; address: string }[];
  plan: string;
  extraModules: string[];
  starterLists: boolean;
  shifts: Record<string, ShiftTimes>;
  opd: { days: string[]; from: string; to: string };
  admin: { name: string; email: string; mobile: string; designation: string };
  setupKey: string;
}

export interface OnboardingResult {
  hospital: { name: string; shortName: string; hasLogo: boolean };
  plan: string;
  modules: { key: string; name: string }[];
  addedForANeed: { key: string; name: string }[];
  departments: string[];
  campuses: string[];
  admin: { name: string; email: string; oneTimePassword: string };
}

/** field key ('hospital.name', 'campuses', '' for the whole request) -> message */
export type FieldErrors = Record<string, string>;

export class OnboardingRefused extends Error {
  errors: FieldErrors;
  constructor(errors: FieldErrors) {
    super(Object.values(errors).join(' '));
    this.errors = errors;
  }
}

export const SHIFT_LABELS: Record<string, string> = { morning: 'Morning', evening: 'Evening', night: 'Night' };
export const DAY_LABELS: Record<string, string> = { MON: 'Mon', TUE: 'Tue', WED: 'Wed', THU: 'Thu', FRI: 'Fri', SAT: 'Sat', SUN: 'Sun' };
export const STEPS = ['Hospital', 'Contact and address', 'Campuses', 'Plan and modules', 'Shifts and hours', 'Hospital Admin', 'Review'] as const;
export const REVIEW = STEPS.length - 1;

export const emptyForm = (o: OnboardingOptions): OnboardingForm => ({
  hospital: { name: '', shortName: '', type: 'HOSPITAL', registrationNo: '', gstin: '', pan: '', logo: '' },
  contact: { address: '', city: '', state: '', pin: '', phone: '', emergencyPhone: '', email: '', website: '' },
  campuses: [{ name: 'Main campus', address: '' }],
  plan: '',
  extraModules: [],
  starterLists: true,
  shifts: JSON.parse(JSON.stringify(o.defaults.shifts)),
  opd: { ...o.defaults.opd, days: [...o.defaults.opd.days] },
  admin: { name: '', email: '', mobile: '', designation: '' },
  setupKey: '',
});

/** The modules a plan and its extras switch on, in catalogue order, and those added because another needs them. */
export const resolveModules = (o: OnboardingOptions, plan: string, extras: string[]) => {
  const byKey = new Map(o.modules.map((m) => [m.key, m]));
  const base = new Set(o.plans.find((p) => p.key === plan)?.modules || o.modules.filter((m) => m.always).map((m) => m.key));
  const on = new Set([...base, ...extras]);
  const added = new Set<string>();
  const todo = [...extras];
  while (todo.length) {
    for (const n of byKey.get(todo.pop() as string)?.needs || []) {
      if (!on.has(n)) { on.add(n); added.add(n); todo.push(n); }
    }
  }
  const order = o.modules.map((m) => m.key);
  return { on: order.filter((k) => on.has(k)), added: order.filter((k) => added.has(k)), inPlan: base };
};

const digits = (v: string) => v.replace(/\D/g, '');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The step a server (or local) field error belongs to. */
export const stepOf = (field: string) => {
  if (field.startsWith('hospital.')) return 0;
  if (field.startsWith('contact.')) return 1;
  if (field === 'campuses') return 2;
  if (field === 'plan') return 3;
  if (field.startsWith('shifts.') || field.startsWith('opd.')) return 4;
  if (field.startsWith('admin.') || field === 'setupKey') return 5;
  return REVIEW;
};

export const validateStep = (step: number, f: OnboardingForm, o: OnboardingOptions): FieldErrors => {
  const e: FieldErrors = {};
  if (step === 0) {
    if (f.hospital.name.trim().length < 3) e['hospital.name'] = 'Enter the hospital name.';
    if (!f.hospital.type) e['hospital.type'] = 'Choose the type.';
    const gstin = f.hospital.gstin.trim().toUpperCase();
    if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(gstin)) e['hospital.gstin'] = 'A GSTIN has 15 characters, like 27ABCDE1234F1Z5. Leave it blank if you do not have it now.';
    const pan = f.hospital.pan.trim().toUpperCase();
    if (pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) e['hospital.pan'] = 'A PAN looks like ABCDE1234F. Leave it blank if you do not have it now.';
  } else if (step === 1) {
    if (f.contact.address.trim().length < 5) e['contact.address'] = 'Enter the address.';
    if (!f.contact.city.trim()) e['contact.city'] = 'Enter the city.';
    if (!f.contact.state) e['contact.state'] = 'Choose the state.';
    if (f.contact.pin.trim() && !/^\d{6}$/.test(digits(f.contact.pin))) e['contact.pin'] = 'A PIN code has 6 digits. Leave it blank if you do not have it now.';
    const phone = digits(f.contact.phone).length;
    if (phone < 8 || phone > 13) e['contact.phone'] = 'Enter the reception phone number.';
    const em = digits(f.contact.emergencyPhone).length;
    if (f.contact.emergencyPhone.trim() && (em < 8 || em > 13)) e['contact.emergencyPhone'] = 'That phone number does not look right.';
    if (!EMAIL.test(f.contact.email.trim())) e['contact.email'] = "Enter the hospital's email.";
  } else if (step === 2) {
    const names = f.campuses.map((c) => c.name.trim().toLowerCase());
    if (!f.campuses.length) e.campuses = 'Name at least one campus.';
    else if (names.some((n) => n.length < 2)) e.campuses = 'Give every campus a name.';
    else if (new Set(names).size !== names.length) e.campuses = 'Two campuses have the same name.';
  } else if (step === 3) {
    if (!o.plans.some((p) => p.key === f.plan)) e.plan = 'Choose a plan.';
  } else if (step === 4) {
    for (const s of Object.keys(SHIFT_LABELS)) {
      const t = f.shifts[s];
      if (!t || !TIME.test(t.from) || !TIME.test(t.to) || t.from === t.to) e[`shifts.${s}`] = `Give the start and end time of the ${s} shift.`;
    }
    if (!f.opd.days.length) e['opd.days'] = 'Choose the OPD days.';
    if (!TIME.test(f.opd.from) || !TIME.test(f.opd.to) || f.opd.from >= f.opd.to) e['opd.hours'] = 'Give the OPD opening and closing time (opening before closing).';
  } else if (step === 5) {
    if (f.admin.name.trim().length < 3) e['admin.name'] = "Enter the Hospital Admin's full name.";
    if (!EMAIL.test(f.admin.email.trim())) e['admin.email'] = "Enter the Hospital Admin's email.";
    const m = digits(f.admin.mobile);
    if (!/^[6-9]\d{9}$/.test(m.length > 10 ? m.slice(-10) : m)) e['admin.mobile'] = 'Enter a 10-digit mobile number.';
  }
  return e;
};

export interface OwnerForm { ownerKey: string; hospitalName: string; adminEmail: string; plan: string; extraModules: string[] }
export interface OwnerResult {
  hospital: { name: string; shortName: string };
  plan: string;
  modules: { key: string; name: string }[];
  addedForANeed: { key: string; name: string }[];
  admin: { email: string; oneTimePassword: string };
  /** Job 3: on a server shared by every hospital, the code staff type at sign-in */
  hospitalCode?: string;
}

export const onboardingService = {
  options: async (): Promise<OnboardingOptions> => (await api.get('/onboarding/options/')).data,
  /** The owner form (Phase 3a): hospital name, admin email, plan and extras; needs the owner key. */
  createHospital: async (f: OwnerForm): Promise<OwnerResult> => {
    try {
      return (await api.post('/onboarding/hospital/', f)).data;
    } catch (e) {
      const data = (e as { response?: { data?: { errors?: FieldErrors } } })?.response?.data;
      if (data?.errors && typeof data.errors === 'object') throw new OnboardingRefused(data.errors);
      throw new OnboardingRefused({ '': 'Could not reach the hospital server. Check your connection and try again.' });
    }
  },
  create: async (f: OnboardingForm): Promise<OnboardingResult> => {
    try {
      return (await api.post('/onboarding/hospital/', f)).data;
    } catch (e) {
      const data = (e as { response?: { data?: { errors?: FieldErrors } } })?.response?.data;
      if (data?.errors && typeof data.errors === 'object') throw new OnboardingRefused(data.errors);
      throw new OnboardingRefused({ '': (e as { response?: unknown })?.response ? 'The hospital could not be set up. Check the details and try again.' : 'Could not reach the hospital server. Check your connection and try again.' });
    }
  },
};
