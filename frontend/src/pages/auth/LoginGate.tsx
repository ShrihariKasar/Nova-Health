// The sign-in page (client onboarding Phase 2): the plain page (email and password) for every copy; the demo's
// department-card page was removed with the old look (18 Dec 2026).
// If the server cannot be reached the plain page is shown: it lists no staff, and nobody can sign in without the server.
// Job 3: on a server shared by every hospital the page asks only email + password (+ "Forgot password"). The server
// finds the hospital from the email (sign-in directory); the reply names it and the browser remembers it from then on
// (services/signInService.ts + hospitalCode.ts).
import React, { useEffect, useState } from 'react';
import { HMS } from '../../components/hms';
import { instanceInfo } from '../../services/signInService';
import type { InstanceInfo } from '../../services/signInService';
import { forgetHospital } from '../../services/hospitalCode';
import { ClientLoginPage } from './ClientLoginPage';

export const LoginGate: React.FC = () => {
  const [state, setState] = useState<{ info: InstanceInfo | null } | null>(null);
  useEffect(() => {
    let live = true;
    // the sign-in page belongs to no hospital: the next sign-in decides it (the last hospital is kept, so signing in
    // to a different one still clears the browser's saved data first)
    forgetHospital();
    instanceInfo().then((info) => live && setState({ info })).catch(() => live && setState({ info: null }));
    return () => { live = false; };
  }, []);
  if (!state) return <div aria-busy="true" style={{ minHeight: '100vh', background: HMS.page }} />;
  // one sign-in page for every copy: email + password (the demo's department-card page was removed on 18 Dec 2026)
  const info = state.info;
  return <ClientLoginPage info={info} />;
};

export default LoginGate;
