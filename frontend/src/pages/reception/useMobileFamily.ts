// One mobile for a family (18 Dec 2026): who already uses this mobile, how many, and how many it may hold — all from
// the server (GET /patients/mobile/?phone=, patients/family.py). The desk keeps no copy of the limit.
import { useEffect, useState } from 'react';
import api from '../../services/api';
import type { SharedPatient } from '../../services/patientJourneyService';
import { fromServerPatient } from './serverPatients';
import type { ServerPatient } from './serverPatients';
import { lastTen } from './visitForm';

interface MobileFamily {
  limit: number;
  count: number;
  patients: ServerPatient[];
}

export interface MobileFamilyState {
  /** the server's limit; null until the server answered (or when it could not be asked) */
  limit: number | null;
  count: number;
  patients: SharedPatient[];
}

const NONE: MobileFamilyState = { limit: null, count: 0, patients: [] };

/** Asked 300 ms after the 10th digit; `enabled` false asks nothing. An older answer never replaces a newer one. */
export const useMobileFamily = (phone: string, enabled = true): MobileFamilyState => {
  const key = enabled ? lastTen(phone) : '';
  const [state, setState] = useState<{ key: string; family: MobileFamilyState }>({ key: '', family: NONE });
  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    const timer = window.setTimeout(() => {
      api.get<MobileFamily>('/patients/mobile/', { params: { phone: key } })
        .then((r) => {
          if (live) setState({ key, family: { limit: r.data.limit, count: r.data.count, patients: (r.data.patients || []).map((p) => fromServerPatient(p)) } });
        })
        .catch(() => { if (live) setState({ key, family: NONE }); });
    }, 300);
    return () => { live = false; window.clearTimeout(timer); };
  }, [key]);
  return key && state.key === key ? state.family : NONE;
};
