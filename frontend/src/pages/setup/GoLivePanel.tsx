// Hospital Admin › Onboarding progress on a client copy (client onboarding Phase 5): the go-live checklist. One line per
// master each switched-on module needs, with its real count and who fills it, and the "Go live" button, which works only
// when every required line and the admin's own sections are done. Until then every workspace shows "Setup mode".
import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Circle, Rocket } from 'lucide-react';
import { HMS, HmsBadge, HmsButton, HmsModal, HmsNotice, PANEL, SECTION_LABEL } from '../../components/hms';
import { refreshHospitalBrand } from '../../components/onboarding/useHospitalBrand';
import api from '../../services/api';

interface Line { key: string; label: string; unit: string; who: string; required: boolean; count: number; done: boolean }
interface Group { module: string; name: string; lines: Line[] }
interface Checklist { groups: Group[]; requiredDone: number; requiredTotal: number; ready: boolean; mineReady: boolean; live: boolean; liveAt: string | null }

export const GoLivePanel: React.FC<{ reloadKey?: unknown }> = ({ reloadKey }) => {
  const [c, setC] = useState<Checklist | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => setC((await api.get('/onboarding/golive/')).data), []);
  useEffect(() => { void load().catch(() => setC(null)); }, [load, reloadKey]);
  if (!c) return null;

  const canGo = c.ready && c.mineReady && !c.live;
  const goLive = async () => {
    setBusy(true);
    setError('');
    try {
      await api.post('/onboarding/golive/');
      setAsking(false);
      refreshHospitalBrand();
      await load();
    } catch (e) {
      setError(String((e as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Could not go live.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={{ ...PANEL, overflow: 'hidden' }}>
      <div style={{ ...SECTION_LABEL, display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', background: HMS.subtle, borderBottom: `1px solid ${HMS.border}` }}>
        <span>Go-live checklist</span>
        <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 600 }}>{c.requiredDone} of {c.requiredTotal} required done</span>
      </div>
      {c.live
        ? <div style={{ padding: '16px' }}><HmsNotice tone="green">This hospital is live{c.liveAt ? ` since ${new Date(c.liveAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}.</HmsNotice></div>
        : null}
      {c.groups.map((g) => (
        <div key={g.module} style={{ borderBottom: `1px solid ${HMS.divider}` }}>
          <div style={{ padding: '10px 16px 4px', fontSize: '12px', fontWeight: 700, color: HMS.textMuted, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{g.name}</div>
          {g.lines.map((l) => (
            <div key={l.key} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '8px 16px' }}>
              {l.done ? <CheckCircle2 size={18} color="#16a34a" /> : <Circle size={18} color="#cbd5e1" />}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '14px', fontWeight: 600, color: HMS.textSecondary }}>{l.label}</div>
                <div style={{ fontSize: '13px', color: HMS.textMuted }}>{l.count} {l.unit} · filled by {l.who}</div>
              </div>
              {l.required ? <HmsBadge tone={l.done ? 'green' : 'amber'}>{l.done ? 'DONE' : 'NEEDED'}</HmsBadge> : <HmsBadge tone="gray">OPTIONAL</HmsBadge>}
            </div>
          ))}
        </div>
      ))}
      {!c.live && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px 16px', flexWrap: 'wrap' }}>
          <div style={{ fontSize: '13px', color: HMS.textMuted }}>
            {!c.mineReady ? 'Finish your own sections above first.' : !c.ready ? 'Each department admin fills their lines; the counts update here.' : 'Everything required is in place.'}
          </div>
          <HmsButton variant="primary" icon={Rocket} disabled={!canGo} onClick={() => { setError(''); setAsking(true); }}>Go live</HmsButton>
        </div>
      )}
      {asking && (
        <HmsModal title="Go live" onClose={() => setAsking(false)} busy={busy} width={480}
          footer={<><HmsButton onClick={() => setAsking(false)} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={Rocket} onClick={() => void goLive()} disabled={busy}>{busy ? 'Going live…' : 'Go live'}</HmsButton></>}>
          <div style={{ fontSize: '14px', lineHeight: 1.6 }}>The "Setup mode" banner goes away and the hospital starts taking real patients. This is recorded in the audit trail and cannot be undone here.</div>
          {error && <div role="alert"><HmsNotice tone="red">{error}</HmsNotice></div>}
        </HmsModal>
      )}
    </section>
  );
};

export default GoLivePanel;
