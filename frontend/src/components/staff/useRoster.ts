// One loader for a department's Staff & roster sections (shared by Billing, Accounts and Inventory admins).
import { useCallback, useEffect, useState } from 'react';
import { serverMessage, staffRosterService } from '../../services/staffRosterService';
import type { RosterOverview } from '../../services/staffRosterService';

export const isoMonday = (d: Date) => {
  const x = new Date(d);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

export const shiftWeek = (iso: string, weeks: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + 7 * weeks);
  return isoMonday(d);
};

export const useRoster = (department: string) => {
  const [week, setWeek] = useState(() => isoMonday(new Date()));
  const [data, setData] = useState<RosterOverview | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(
    () => staffRosterService.overview(department, week).then((d) => { setData(d); setError(''); }).catch((e) => setError(serverMessage(e, 'The roster could not be loaded.'))),
    [department, week],
  );
  useEffect(() => { void load(); }, [load]);
  return { week, setWeek, data, error, reload: load };
};
