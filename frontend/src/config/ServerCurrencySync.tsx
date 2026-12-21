// Signed in, the hospital profile on the hospital server decides the currency; this browser keeps only a copy of it
// (integration plan Task 7, 7 Dec 2026). Read again whenever someone else signs in. Kept apart from currency.tsx,
// which money formatting everywhere imports, so that file stays free of the api client.
import { useEffect } from 'react';
import api from '../services/api';
import { opdApiMode } from '../services/opdService';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from './currency';
import { currencyOf } from './currencyFromServer';

export const ServerCurrencySync: React.FC = () => {
  const { user } = useAuth();
  const { setCurrency } = useCurrency();
  const userId = user?.id;
  useEffect(() => {
    if (!userId || !opdApiMode()) return;
    let live = true;
    api.get('/organization/profile')
      .then((r) => {
        const c = currencyOf(r.data);
        if (live && c) setCurrency(c);
      })
      // server not answering: the last copy stays (the shell already warns that the server cannot be reached)
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // setCurrency is a new function each render; the currency is read once per signed-in person
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
  return null;
};
