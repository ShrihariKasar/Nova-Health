// Shows `client` on a client copy and `demo` on the demo copy (client onboarding). Used where the demo's screen carries
// North Hospital's sample data and a client hospital needs its own, honest screen instead.
import React, { useEffect, useState } from 'react';
import { instanceInfo } from '../../services/signInService';

export const ClientOr: React.FC<{ client: React.ReactNode; demo: React.ReactNode }> = ({ client, demo }) => {
  const [isClient, setIsClient] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    instanceInfo().then((i) => live && setIsClient(i.instance === 'client')).catch(() => live && setIsClient(false));
    return () => { live = false; };
  }, []);
  if (isClient === null) return null;
  return <>{isClient ? client : demo}</>;
};

export default ClientOr;
