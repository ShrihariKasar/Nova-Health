// Reception patient directory: asks the server for its patients (integration R1, docs/HEALTHRAY_GAP.md 28.1).
// The rules are in serverPatients.ts.
import { useEffect, useState } from 'react';
import api from '../../services/api';
import type { SharedPatient } from '../../services/patientJourneyService';
import { directoryNote, exactUhid, fromServerPatient, serverQuery } from './serverPatients';
import type { ServerPatient } from './serverPatients';

/** One patient by UHID from the server (Job A Task 6: the desk's list holds only patients opened since sign-in).
 *  Resolves null when the server has no such patient; throws when the server could not be reached. */
export const fetchPatientByUhid = async (uhid: string): Promise<SharedPatient | null> => {
  const r = await api.get<ServerPatient[]>('/patients/', { params: { uhid } });
  const hit = exactUhid(Array.isArray(r.data) ? r.data : [], uhid);
  return hit ? fromServerPatient(hit) : null;
};

/** The server's patients for a search, asked 300 ms after typing stops. `enabled` false asks nothing. */
export const useServerPatients = (search: string, enabled = true) => {
  const query = enabled ? serverQuery(search) : null;
  const [state, setState] = useState<{ query: string; rows: SharedPatient[]; failed: boolean }>({ query: '', rows: [], failed: false });
  useEffect(() => {
    if (query === null) return undefined;
    let live = true;
    const timer = window.setTimeout(() => {
      api.get<ServerPatient[]>('/patients/', { params: query ? { q: query } : {} })
        .then((r) => { if (live) setState({ query, rows: (Array.isArray(r.data) ? r.data : []).map((p) => fromServerPatient(p)), failed: false }); })
        .catch(() => { if (live) setState({ query, rows: [], failed: true }); });
    }, 300);
    return () => { live = false; window.clearTimeout(timer); };
  }, [query]);
  return { rows: state.rows, query: state.query, failed: state.failed, note: directoryNote({ count: state.rows.length, query: state.query, failed: state.failed }) };
};
