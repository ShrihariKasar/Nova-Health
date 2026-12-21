// HR › staff record on a client copy (decision 17 Nov 2026): the person's duty type — Shift duty, General duty (office
// hours) or On call / visiting — which decides how attendance treats them (server: onboarding/duty.py). Not shown on the demo.
import React, { useEffect, useState } from 'react';
import { HMS, HmsBadge, HmsSection } from '../../components/hms';
import api from '../../services/api';
import { instanceInfo } from '../../services/signInService';

interface DutyInfo { duty: string; label: string; about: string; types: { key: string; label: string; about: string }[] }

export const DutyTypeSection: React.FC<{ workerId: string; canEdit: boolean; notify: (m: string, t?: 'success' | 'error') => void }> = ({ workerId, canEdit, notify }) => {
  const [info, setInfo] = useState<DutyInfo | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setInfo(null);
    instanceInfo()
      .then(async (i) => {
        if (i.instance !== 'client') return;
        const d = (await api.get('/onboarding/duty/', { params: { worker: workerId } })).data;
        if (live) setInfo(d);
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [workerId]);
  if (!info) return null;

  const pick = async (key: string) => {
    if (key === info.duty || busy) return;
    setBusy(true);
    try {
      const d = (await api.post('/onboarding/duty/', { worker: workerId, duty: key })).data;
      setInfo(d);
      notify(`Duty type set to ${d.label}.`);
    } catch (e) {
      notify(String((e as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Could not change the duty type.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <HmsSection title="Duty type" right={<HmsBadge tone="blue">{info.label.toUpperCase()}</HmsBadge>}>
      <div role="radiogroup" aria-label="Duty type" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {info.types.map((t) => {
          const on = t.key === info.duty;
          return (
            <button key={t.key} type="button" role="radio" aria-checked={on} disabled={!canEdit || busy} onClick={() => void pick(t.key)}
              style={{ textAlign: 'left', padding: '10px 12px', borderRadius: '10px', cursor: canEdit ? 'pointer' : 'default',
                border: `1px solid ${on ? HMS.primary : HMS.border}`, background: on ? HMS.primaryTint : '#fff' }}>
              <div style={{ fontSize: '14px', fontWeight: 600, color: on ? HMS.primaryStrong : HMS.text }}>{t.label}</div>
              <div style={{ fontSize: '12px', color: HMS.textSecondary }}>{t.about}</div>
            </button>
          );
        })}
      </div>
    </HmsSection>
  );
};

export default DutyTypeSection;
