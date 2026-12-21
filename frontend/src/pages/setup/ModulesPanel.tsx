// Hospital Admin › Departments on a client copy (client onboarding Phase 4): the modules not in the hospital's plan, each
// with "Add module" (test mode: no payment until the payment phase). What a module needs comes with it. Nothing shows on
// the demo copy or when every module is already on.
import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { HMS, HmsButton, HmsModal, HmsNotice, PANEL, SECTION_LABEL } from '../../components/hms';
import api from '../../services/api';
import { instanceInfo } from '../../services/signInService';
import { useHaTag } from '../admin/useHaTag';

interface ModuleRow { key: string; name: string; always: boolean; needs: string[]; about: string; on: boolean; departments: string[] }

export const ModulesPanel: React.FC<{ notify: (m: string, t?: 'success' | 'error') => void; onChanged?: () => void }> = ({ notify, onChanged }) => {
  const { tag } = useHaTag();
  const [rows, setRows] = useState<ModuleRow[] | null>(null);
  const [planName, setPlanName] = useState('');
  const [asking, setAsking] = useState<ModuleRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const info = await instanceInfo().catch(() => null);
    if (info?.instance !== 'client' || !info.onboarded) { setRows([]); return; }
    const d = (await api.get('/onboarding/modules/')).data;
    setRows(d.modules || []);
    setPlanName(d.planName || '');
  }, []);
  useEffect(() => { void load().catch(() => setRows([])); }, [load]);

  const off = (rows || []).filter((m) => !m.on);
  const on = (rows || []).filter((m) => m.on);
  if (!rows?.length) return null;
  const nameOf = (k: string) => rows?.find((m) => m.key === k)?.name || k;
  const comesWith = (m: ModuleRow) => m.needs.filter((k) => off.some((o) => o.key === k));

  const add = async () => {
    if (!asking) return;
    setBusy(true);
    setError('');
    try {
      const d = (await api.post('/onboarding/modules/', { key: asking.key })).data;
      notify(`${(d.added as string[]).map(nameOf).join(' and ')} added. Add its admin and staff below.`);
      setAsking(null);
      await load();
      onChanged?.();
    } catch (e) {
      setError(String((e as { response?: { data?: { error?: string } } })?.response?.data?.error || 'The module could not be added.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={{ ...PANEL, overflow: 'hidden', marginBottom: '20px' }}>
      <div style={{ ...SECTION_LABEL, display: 'flex', justifyContent: 'space-between', padding: '12px 16px', background: HMS.subtle, borderBottom: `1px solid ${HMS.border}` }}>
        <span>Plan and modules</span>
        <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 600 }}>{planName ? `${planName} plan · ` : ''}{on.length} on{off.length ? ` · ${off.length} not in plan` : ''}</span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', padding: '12px 16px', borderBottom: off.length ? `1px solid ${HMS.divider}` : 'none' }}>
        {on.map((m) => <React.Fragment key={m.key}>{tag('green', m.name)}</React.Fragment>)}
      </div>
      {off.map((m, i) => (
        <div key={m.key} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 16px', borderBottom: i === off.length - 1 ? 'none' : `1px solid ${HMS.divider}` }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '14px', fontWeight: 600, color: HMS.textSecondary }}>{m.name}</div>
            <div style={{ fontSize: '13px', color: HMS.textMuted }}>{m.about}{comesWith(m).length ? ` · comes with ${comesWith(m).map(nameOf).join(' and ')}` : ''}</div>
          </div>
          {tag('gray', 'NOT IN PLAN')}
          <HmsButton size="sm" icon={Plus} onClick={() => { setError(''); setAsking(m); }}>Add module</HmsButton>
        </div>
      ))}
      {asking && (
        <HmsModal title={`Add ${asking.name}`} onClose={() => setAsking(null)} busy={busy} width={480}
          footer={<><HmsButton onClick={() => setAsking(null)} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={Plus} onClick={() => void add()} disabled={busy}>{busy ? 'Adding…' : 'Add module'}</HmsButton></>}>
          <div style={{ fontSize: '14px', lineHeight: 1.6 }}>
            {asking.name} will be switched on{comesWith(asking).length ? <>, together with <strong>{comesWith(asking).map(nameOf).join(' and ')}</strong>, which it needs</> : ''}.
            Its department appears in this list; then add its admin and staff.
          </div>
          <HmsNotice tone="blue">Test mode: no payment is taken. Switching a module off later is done by the HMS owner.</HmsNotice>
          {error && <div role="alert"><HmsNotice tone="red">{error}</HmsNotice></div>}
        </HmsModal>
      )}
    </section>
  );
};

export default ModulesPanel;
