// "Cannot reach the hospital server" (integration D3, docs/HEALTHRAY_GAP.md 28.1, R3): shown under the top bar of every
// department while server calls fail, in both looks. While down it re-checks /health/ every 30 seconds and when the
// network comes back; any call that gets an answer clears it. Same strip as the Setup mode notice, in the danger tone.
import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { T } from '../../styles/tokens';
import { useUiPrefs } from '../../styles/useUiPrefs';
import api from '../../services/api';
import { sinceLabel, useServerReach } from '../../services/serverReach';
import { HmsButton } from './HmsPrimitives';

const RECHECK_MS = 30000;

export const HmsServerNotice: React.FC = () => {
  const { state, since } = useServerReach();
  const [checking, setChecking] = useState(false);
  const down = state === 'down';
  const v2 = useUiPrefs().theme === 'v2';

  const check = () => {
    setChecking(true);
    // The interceptor in services/api.ts records the result; this only asks
    api.get('/health/').catch(() => undefined).finally(() => setChecking(false));
  };

  useEffect(() => {
    if (!down) return;
    const recheck = () => { api.get('/health/').catch(() => undefined); };
    const tick = window.setInterval(recheck, RECHECK_MS);
    window.addEventListener('online', recheck);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener('online', recheck);
    };
  }, [down]);

  if (!down) return null;
  return (
    <div
      role="alert"
      style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: v2 ? '6px 24px' : '8px 24px', background: T['st-danger-bg'], borderBottom: '1px solid var(--st-danger-border)', color: T['st-danger-text'], fontSize: v2 ? '12px' : '13px', fontWeight: 600 }}
    >
      <WifiOff size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
      <span style={{ flex: 1, minWidth: 0 }}>
        Cannot reach the hospital server{since ? ` since ${sinceLabel(since)}` : ''}. Lists may be out of date and changes made now may not reach other desks. Checking again every 30 seconds.
      </span>
      <HmsButton size="sm" variant="danger" onClick={check} disabled={checking}>
        {checking ? 'Checking…' : 'Try again'}
      </HmsButton>
    </div>
  );
};
