// The hospital name and logo for the workspace frame (client onboarding): a client copy shows its own hospital; the demo
// keeps "North Hospital". Read once per page load and shared by every workspace; a rename on the setup page refreshes it.
import { useEffect, useState } from 'react';
import { instanceInfo } from '../../services/signInService';

export interface HospitalBrand { name: string; tagline: string; logoUrl: string; client: boolean; setupMode: boolean; modules: string[] | null }

const DEMO: HospitalBrand = { name: 'North Hospital', tagline: 'Clinical Enterprise HMS', logoUrl: '', client: false, setupMode: false, modules: null };
let cached: Promise<HospitalBrand> | null = null;
const listeners = new Set<(b: HospitalBrand) => void>();

let current: HospitalBrand | null = null;
const load = () => instanceInfo()
  .then((i) => (i.instance === 'client' ? { name: i.hospital?.name || 'Hospital', tagline: 'Hospital Management System', logoUrl: i.hospital?.logoUrl || '', client: true, setupMode: i.onboarded && !i.live, modules: i.modules } : DEMO))
  .catch(() => DEMO)
  .then((b) => { current = b; return b; });

/** Read the brand once at start-up (main.tsx waits for it briefly), so brandName() is right on the first screen. */
export const primeHospitalBrand = () => {
  if (!cached) cached = load();
  return cached;
};

/**
 * The hospital's name for screens, printouts and patient messages. The demo keeps its own wording exactly (pass it as
 * `demo`, e.g. 'North Hospital & Medical Research Center'); a client copy always shows its own hospital's name.
 */
export const brandName = (demo = 'North Hospital') => (current?.client ? current.name : demo);

/** Read the brand again (after the Hospital Admin renames the hospital or changes the logo). */
export const refreshHospitalBrand = () => {
  cached = load();
  void cached.then((b) => listeners.forEach((fn) => fn(b)));
};

export const useHospitalBrand = (): HospitalBrand | null => {
  const [brand, setBrand] = useState<HospitalBrand | null>(null);
  useEffect(() => {
    if (!cached) cached = load();
    let live = true;
    void cached.then((b) => live && setBrand(b));
    const fn = (b: HospitalBrand) => setBrand(b);
    listeners.add(fn);
    return () => { live = false; listeners.delete(fn); };
  }, []);
  return brand;
};

/** True on a client copy (after start-up): for demo-only details such as North Hospital's UPI ID. */
export const isClientCopy = () => Boolean(current?.client);
/** True only once start-up has confirmed this is the demo (23 Nov 2026): demo doctors and chambers are never shown
 *  while the hospital is still unknown, so they cannot leak into a client hospital's screens. */
export const isConfirmedDemo = () => current !== null && !current.client;

/**
 * Is this module in the hospital's plan? Always true on the demo. Used to hide buttons and tabs that lead to a module
 * that is off (RADIOLOGY, IPD, EMERGENCY, OT …), instead of letting them end in "not in your plan".
 */
export const moduleOn = (key: string) => !current?.client || !current.modules || current.modules.includes(key);
