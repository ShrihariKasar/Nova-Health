// Hospital Admin › Onboarding progress (client onboarding Phase 3b): on a client copy the tab shows the real setup
// (sections and progress, saved on the server); the demo keeps its own onboarding screen.
import React, { useEffect, useState } from 'react';
import { instanceInfo } from '../../services/signInService';
import { SetupChecklist } from './SetupChecklist';

export const ClientOnboardingTab: React.FC<{ demo: React.ReactNode; onOpenTab: (tab: string) => void }> = ({ demo, onOpenTab }) => {
  const [client, setClient] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    instanceInfo().then((i) => live && setClient(i.instance === 'client')).catch(() => live && setClient(false));
    return () => { live = false; };
  }, []);
  if (client === null) return null;
  return client ? <SetupChecklist onOpenTab={onOpenTab} /> : <>{demo}</>;
};

export default ClientOnboardingTab;
