// Which sign-in page this copy shows (client onboarding Phase 2). The server says what the copy is:
// a client hospital gets the plain page (email and password); the demo keeps its department cards.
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
import { LoginPage } from './LoginPage';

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
  const info = state.info;
  if (info?.multiHospital) return <ClientLoginPage info={info} />;   // email + password, every hospital
  return info?.instance === 'demo' ? <LoginPage /> : <ClientLoginPage info={info} />;
};

export default LoginGate;
