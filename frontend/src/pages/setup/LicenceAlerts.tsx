// Hospital Admin › Overview on a client copy (decision 17 Nov 2026): licences that have expired or expire within 30 days,
// from the licence register in Hospital profile. Nothing shows when every licence is valid, or on the demo copy.
import React, { useEffect, useState } from 'react';
import { HmsButton, HmsNotice } from '../../components/hms';
import api from '../../services/api';
import { instanceInfo } from '../../services/signInService';

interface Row { name: string; number: string; validTill: string; daysLeft: number | null; status: string }

const when = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export const LicenceAlerts: React.FC<{ onOpenProfile: () => void }> = ({ onOpenProfile }) => {
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    let live = true;
    instanceInfo()
      .then(async (i) => {
        if (i.instance !== 'client' || !i.onboarded) return;
        const all: Row[] = (await api.get('/onboarding/setup/')).data.licences || [];
        if (live) setRows(all.filter((r) => r.status === 'EXPIRED' || r.status === 'EXPIRING'));
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  if (!rows.length) return null;
  const expired = rows.filter((r) => r.status === 'EXPIRED');
  const soon = rows.filter((r) => r.status === 'EXPIRING');
  const line = (r: Row) => `${r.name}${r.number ? ` (${r.number})` : ''}: ${r.status === 'EXPIRED' ? `expired on ${when(r.validTill)}` : `expires ${when(r.validTill)}, ${r.daysLeft} day${r.daysLeft === 1 ? '' : 's'} left`}`;
  return (
    <div role="alert" style={{ marginBottom: '20px' }}>
      <HmsNotice tone={expired.length ? 'red' : 'amber'} action={<HmsButton size="sm" onClick={onOpenProfile}>Licences</HmsButton>}>
        <strong>{expired.length ? `${expired.length} licence${expired.length === 1 ? ' has' : 's have'} expired` : `${soon.length} licence${soon.length === 1 ? '' : 's'} expiring soon`}</strong>
        {[...expired, ...soon].map((r) => <div key={r.name + r.validTill} style={{ fontSize: '13px' }}>{line(r)}</div>)}
      </HmsNotice>
    </div>
  );
};

export default LicenceAlerts;
