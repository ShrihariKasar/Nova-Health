// Hospital Admin › Onboarding progress on a client copy (decision 17 Nov 2026): a checklist only, no forms. Each line says
// what is done and opens the screen where it is filled (Hospital profile, Departments, My profile). Below it, the
// departments and the go-live checklist with the Go live button.
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Circle } from 'lucide-react';
import { HMS, HmsBadge, HmsButton, HmsNotice, PANEL, SECTION_LABEL } from '../../components/hms';
import { setupService } from '../../services/setupService';
import type { SectionKey, SetupState } from '../../services/setupService';
import { GoLivePanel } from './GoLivePanel';
import { ImportPanel } from './ImportPanel';

const WHERE: Record<SectionKey, { tab?: string; path?: string; label: string }> = {
  hospital: { tab: 'profile', label: 'Hospital profile' },
  contact: { tab: 'profile', label: 'Hospital profile' },
  campuses: { tab: 'campus', label: 'Campus & beds' },
  shifts: { tab: 'profile', label: 'Hospital profile' },
  modules: { tab: 'departments', label: 'Departments' },
  profile: { path: '/profile', label: 'My profile' },
};
const HEAD: React.CSSProperties = { ...SECTION_LABEL, display: 'flex', justifyContent: 'space-between', padding: '12px 16px', background: HMS.subtle, borderBottom: `1px solid ${HMS.border}` };
const ROW: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 16px', borderTop: `1px solid ${HMS.divider}` };
const COUNT: React.CSSProperties = { textTransform: 'none', letterSpacing: 0, fontWeight: 600 };

export const SetupChecklist: React.FC<{ onOpenTab: (tab: string) => void }> = ({ onOpenTab }) => {
  const navigate = useNavigate();
  const [s, setS] = useState<SetupState | null>(null);
  const [error, setError] = useState('');
  const [goKey, setGoKey] = useState(0);   // the go-live counts reload after a list is imported
  useEffect(() => {
    setupService.state().then(setS).catch(() => setError('The setup could not be loaded. Check your connection and try again.'));
  }, []);
  if (error) return <HmsNotice tone="red">{error}</HmsNotice>;
  if (!s) return null;
  const p = s.progress;
  const open = (k: SectionKey) => {
    const w = WHERE[k];
    if (w.path) navigate(w.path);
    else onOpenTab(w.tab || 'profile');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div>
        <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>Onboarding progress</h1>
        <p style={{ fontSize: '13px', color: HMS.textSecondary, margin: '4px 0 0' }}>
          What is left before the hospital goes live. Each line opens the screen where it is filled.
        </p>
      </div>

      <section style={{ ...PANEL, padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <span style={SECTION_LABEL}>Overall progress</span>
          <span style={{ fontSize: '28px', fontWeight: 700 }}>{p.percent}%</span>
        </div>
        <div role="progressbar" aria-valuenow={p.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Overall setup progress"
          style={{ height: '8px', borderRadius: '9999px', background: HMS.divider, overflow: 'hidden' }}>
          <div style={{ width: `${p.percent}%`, height: '100%', background: p.percent === 100 ? '#16a34a' : HMS.primary, transition: 'width 300ms ease-out' }} />
        </div>
        <div style={{ fontSize: '12px', color: HMS.textSecondary }}>
          Your part {p.mineDone} of {p.mineTotal} · departments {p.departmentsDone} of {p.departmentsTotal}
        </div>
      </section>

      <section style={{ ...PANEL, overflow: 'hidden' }}>
        <div style={HEAD}><span>Your part</span><span style={COUNT}>{p.mineDone} of {p.mineTotal}</span></div>
        {p.mine.map((m) => (
          <div key={m.key} style={ROW}>
            {m.done ? <CheckCircle2 size={18} color="#16a34a" aria-label="done" /> : <Circle size={18} color={HMS.textMuted} aria-label="to do" />}
            <span style={{ flex: 1, fontWeight: 600 }}>{m.title}</span>
            {m.done ? <HmsBadge tone="green">DONE</HmsBadge> : <HmsBadge tone="amber">TO DO</HmsBadge>}
            <HmsButton size="sm" icon={ArrowRight} onClick={() => open(m.key)}>{WHERE[m.key].label}</HmsButton>
          </div>
        ))}
      </section>

      <section style={{ ...PANEL, overflow: 'hidden' }}>
        <div style={HEAD}><span>Departments</span><span style={COUNT}>{p.departmentsDone} of {p.departmentsTotal} ready</span></div>
        <div style={{ padding: '10px 16px', fontSize: '13px', color: HMS.textSecondary, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
          <span>Each department needs its admin and staff.</span>
          <HmsButton size="sm" icon={ArrowRight} onClick={() => onOpenTab('departments')}>Departments</HmsButton>
        </div>
        {p.departments.map((d) => (
          <div key={d.code} style={ROW}>
            {d.done ? <CheckCircle2 size={18} color="#16a34a" aria-label="ready" /> : <Circle size={18} color={HMS.textMuted} aria-label="not ready" />}
            <span style={{ flex: 1, fontWeight: 600 }}>{d.name}</span>
            <HmsBadge tone={d.admins ? 'green' : 'gray'}>{d.admins ? `${d.admins} admin${d.admins === 1 ? '' : 's'}` : 'no admin'}</HmsBadge>
            <HmsBadge tone={d.staff ? 'green' : 'gray'}>{d.staff ? `${d.staff} staff` : 'no staff'}</HmsBadge>
          </div>
        ))}
      </section>

      <ImportPanel onImported={() => setGoKey((k) => k + 1)} />

      <GoLivePanel reloadKey={goKey} />
    </div>
  );
};

export default SetupChecklist;
