// One patient's prescriptions, newest first (Job A Task 6, 7 Dec 2026): today's (live, from the OPD queue) plus every
// earlier day from the hospital server. `failed` = the earlier ones could not be loaded: say so, never "first visit".
import { useEffect, useMemo, useState } from 'react';
import type { SharedPrescription } from './patientJourneyService';
import { OpdRecords } from './opdRecords';
import { opdApiMode } from './opdService';
import { mergePrescriptions } from './rxHistory';

export function usePatientPrescriptions(uhid: string | undefined, today: SharedPrescription[]) {
  const [state, setState] = useState<{ uhid: string; list: SharedPrescription[]; failed: boolean }>({ uhid: '', list: [], failed: false });
  useEffect(() => {
    if (!uhid || !opdApiMode()) return undefined;
    let live = true;
    OpdRecords.prescriptionHistory(uhid).then(
      (list) => live && setState({ uhid, list, failed: false }),
      () => live && setState({ uhid, list: [], failed: true }),
    );
    return () => {
      live = false;
    };
  }, [uhid]);
  const mine = !!uhid && state.uhid === uhid;
  const history = mine ? state.list : null;
  const list = useMemo(
    () =>
      mergePrescriptions(today.filter((r) => r.uhid === uhid), history || []).sort(
        (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id),
      ),
    [today, uhid, history],
  );
  return { list, failed: mine && state.failed, loading: !!uhid && opdApiMode() && !mine };
}
