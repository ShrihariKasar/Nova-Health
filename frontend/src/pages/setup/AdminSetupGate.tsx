// /admin on a client copy (decision 17 Nov 2026): while the Hospital Admin's part of the setup is not done, opening /admin
// with no tab lands on Onboarding progress (the checklist), once per browser session. The demo copy, and a copy whose setup
// is done, open the workspace as usual.
import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { HMS } from '../../components/hms';
import { setupService } from '../../services/setupService';
import { instanceInfo } from '../../services/signInService';

const LANDED = 'hms.setup.landed';

export const AdminSetupGate: React.FC<{ workspace: React.ReactNode }> = ({ workspace }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    let landed = false;
    try { landed = sessionStorage.getItem(LANDED) === '1'; } catch { landed = false; }
    if (landed || searchParams.get('tab')) { setReady(true); return; }
    instanceInfo()
      .then(async (info) => {
        if (info.instance !== 'client' || !info.onboarded) return false;
        return !(await setupService.state()).progress.ready;
      })
      .catch(() => false)
      .then((toChecklist) => {
        if (!live) return;
        if (toChecklist) {
          try { sessionStorage.setItem(LANDED, '1'); } catch { /* storage blocked */ }
          setSearchParams({ tab: 'onboarding' }, { replace: true });
        }
        setReady(true);
      });
    return () => { live = false; };
    // runs once when /admin opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!ready) return <div aria-busy="true" style={{ minHeight: '100vh', background: HMS.page }} />;
  return <>{workspace}</>;
};

export default AdminSetupGate;
