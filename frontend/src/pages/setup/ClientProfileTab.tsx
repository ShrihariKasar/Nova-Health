// Hospital Admin › Hospital profile on a client copy: the real hospital details (the setup page's sections, saved on the
// server). The demo's older profile screen starts from North Hospital's sample values and its save would write them over
// a client's record, so it is shown on the demo copy only.
import React, { useEffect, useState } from 'react';
import { instanceInfo } from '../../services/signInService';
import { HospitalProfilePage } from './HospitalProfilePage';

export const ClientProfileTab: React.FC<{ demo: React.ReactNode }> = ({ demo }) => {
  const [client, setClient] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    instanceInfo().then((i) => live && setClient(i.instance === 'client')).catch(() => live && setClient(false));
    return () => { live = false; };
  }, []);
  if (client === null) return null;
  return client ? <HospitalProfilePage /> : <>{demo}</>;
};

export default ClientProfileTab;
