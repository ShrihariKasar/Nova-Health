// The sign-out page. New look since 18 Dec 2026 (old look task 3): design tokens only; same behaviour — signs the
// person out, counts down three seconds and opens the sign-in page (or at once with the button).
import React, { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { ShieldCheck, LogIn, CheckCircle2 } from 'lucide-react';
import { T } from '../../styles/tokens';

export const LogoutPage: React.FC = () => {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [countdown, setCountdown] = useState(3);

  useEffect(() => {
    // Perform session cleanup safely
    const timeout = setTimeout(() => {
      logout();
    }, 0);

    // Auto-countdown to redirect
    const interval = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          navigate('/login?loggedOut=true');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => { clearTimeout(timeout); clearInterval(interval); };
  }, [logout, navigate]);

  return (
    <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: T['sp-6'], background: T.page, fontFamily: T['font-ui'], color: T.text }}>
      <section aria-labelledby="logout-title" style={{ width: '100%', maxWidth: '440px', background: T.surface, border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], boxShadow: T['sh-1'], padding: T['sp-6'], textAlign: 'center' }}>
        <div aria-hidden="true" style={{ display: 'inline-flex', padding: T['sp-3'], borderRadius: T['r-lg'], background: T['st-done-bg'], border: `1px solid ${T['st-done-border']}`, marginBottom: T['sp-4'] }}>
          <CheckCircle2 size={32} color={T['st-done-text']} />
        </div>

        <h1 id="logout-title" style={{ margin: 0, fontSize: T['fs-xl'], fontWeight: 700, color: T['text-strong'] }}>
          Logged out successfully
        </h1>

        <p style={{ margin: `${T['sp-2']} 0 ${T['sp-5']}`, color: T['text-secondary'], lineHeight: 1.5 }}>
          Your clinical session has been safely closed and access tokens revoked. No departmental data was saved locally.
        </p>

        <div role="status" style={{ padding: T['sp-3'], background: T['surface-subtle'], border: `1px solid ${T['border-card']}`, borderRadius: T['r-md'], marginBottom: T['sp-5'], display: 'flex', alignItems: 'center', justifyContent: 'center', gap: T['sp-2'], fontSize: T['fs-sm'], fontWeight: 600 }}>
          <ShieldCheck size={16} color={T.primary} aria-hidden="true" />
          <span>Redirecting to login in <strong>{countdown}</strong> second{countdown === 1 ? '' : 's'}…</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: T['sp-3'] }}>
          <button type="button" onClick={() => navigate('/login?loggedOut=true')}
            style={{ width: '100%', height: T['control-h'], borderRadius: T['r-control'], background: T.primary, color: T['on-primary'], border: `1px solid ${T.primary}`, fontSize: T['fs-md'], fontWeight: 600, fontFamily: T['font-ui'], cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
            <LogIn size={16} aria-hidden="true" />
            <span>Go to login immediately</span>
          </button>

          <Link to="/login" style={{ fontSize: T['fs-sm'], color: T['text-secondary'], textDecoration: 'none' }}>
            Switch to a different department account
          </Link>
        </div>
      </section>
    </main>
  );
};
