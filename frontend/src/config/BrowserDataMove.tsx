// After each sign-in to the hospital server, old records this browser kept before 7 Dec 2026 (nurse handovers,
// outside patient documents, the assistant's contact log) are moved to the server once and then removed from the
// browser (integration plan Job A, Task 8, 8 Dec 2026; rules in services/browserDataMove.ts). Never for the demo
// sign-in, and only into North Hospital (MOVE_HOSPITAL). Runs once per signed-in person in a tab (a reload does not send refused records again); a run the server
// did not answer is tried again at the next load. Runs never overlap: a sign-in during a run waits, then runs.
import { useEffect } from 'react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { signedInToServer } from '../services/signedIn';
import { hospitalCode } from '../services/hospitalCode';
import { moveBrowserData, movesInto, type MoveSender } from '../services/browserDataMove';

const send: MoveSender = {
  handover: (body) => api.post('/opd/nurse-handovers/', body),
  document: (fields, file) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    if (file) form.append('file', file);
    return api.post('/opd/patient-documents/', form, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  contact: (body) => api.post('/opd/patient-contacts/', body),
};

/** Marks, for this tab only, that this person's move has run (not hospital data: it only spares repeat sends). */
const DONE = 'nh_browser_move_done';
let running: Promise<unknown> | null = null;

export const BrowserDataMove: React.FC = () => {
  const { user } = useAuth();
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    running = (running ?? Promise.resolve())
      .then(async () => {
        if (!signedInToServer() || !movesInto(hospitalCode()) || sessionStorage.getItem(DONE) === String(userId)) return;
        const { moved, kept, stopped } = await moveBrowserData(localStorage, send);
        if (moved || kept) console.info(`Old browser records: ${moved} moved to the hospital server, ${kept} still in this browser.`);
        if (!stopped) sessionStorage.setItem(DONE, String(userId));
      })
      .catch((err) => console.error('Moving old browser records to the hospital server stopped:', err));
  }, [userId]);
  return null;
};
