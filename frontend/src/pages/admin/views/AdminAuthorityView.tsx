// Hospital Admin · Roles & permissions (hospital-admin plan phase 5). Replaces the demo screen: the hospital-wide
// authorities from the server (organization/authority.py), which roles hold each, and who that is today. HR is
// deferred: the Hospital Admin holds the staff authorities until an HR role exists, then they move to HR by role.
import React, { useEffect, useState } from 'react';
import { HmsBadge, HmsEmpty, HmsNotice, HmsRow, HmsSection, HmsStatusPill, HmsTable } from '../../../components/hms';
import type { HmsColumn } from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { T } from '../../../styles/tokens';
import { approvalLimitsService } from '../../../services/approvalLimitsService';
import type { Authority } from '../../../services/approvalLimitsService';

export const AdminAuthorityView: React.FC<{ onNavigateTab: (tab: string) => void }> = ({ onNavigateTab }) => {
  const [rows, setRows] = useState<Authority[] | null>(null);
  const [error, setError] = useState('');
  const v2 = useUiPrefs().theme === 'v2';
  useEffect(() => {
    approvalLimitsService.get().then((d) => setRows(d.authorities)).catch(() => setError('The authorities could not be loaded.'));
  }, []);
  if (error) return <HmsNotice tone="red">{error}</HmsNotice>;
  if (!rows) return <HmsEmpty>Loading…</HmsEmpty>;
  if (v2) {
    // new look: one table, one row per authority (read only; roles and departments are changed in Staff & logins)
    const columns: HmsColumn<Authority>[] = [
      { key: 'label', header: 'Authority', render: (a) => <span style={{ fontWeight: 700 }}>{a.label}</span> },
      { key: 'roles', header: 'Held by role', render: (a) => (
        <span style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>{a.roles.map((r) => <HmsStatusPill key={r.role} state="new" label={r.label} dot={false} />)}</span>
      ) },
      { key: 'holders', header: 'People today', render: (a) => (a.holders.length ? a.holders.map((h) => h.name).join(', ')
        : <HmsStatusPill state="danger" label="Nobody holds this" />) },
      { key: 'note', header: 'Note', render: (a) => <span style={{ color: T['text-secondary'] }}>{a.note}</span> },
    ];
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <HmsNotice tone="blue">
          Hospital-wide authorities and who holds them, from the server. Each person's own role and department are changed in{' '}
          <button type="button" onClick={() => onNavigateTab('accounts')} style={{ background: 'none', border: 'none', color: T['primary-strong'], fontWeight: 600, cursor: 'pointer', padding: 0, font: 'inherit' }}>Staff & logins</button>.
        </HmsNotice>
        <HmsTable<Authority> caption={`Roles & permissions (${rows.length})`} showCaption columns={columns} rows={rows} rowKey={(a) => a.key}
          empty="No hospital-wide authority is set up on the server." />
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <HmsNotice tone="blue">
        Hospital-wide authorities and who holds them, from the server. HR is not set up yet, so the Hospital Admin holds the staff authorities; when an HR
        role is added they move to HR here, by role. Each person's own role and department are managed in{' '}
        <button type="button" onClick={() => onNavigateTab('accounts')} style={{ background: 'none', border: 'none', color: '#1D4ED8', fontWeight: 600, cursor: 'pointer', padding: 0, font: 'inherit' }}>Staff & logins</button>.
      </HmsNotice>
      {rows.map((a) => (
        <HmsSection key={a.key} title={a.label}>
          <HmsRow label="Held by role" value={<span style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>{a.roles.map((r) => <HmsBadge key={r.role} tone="blue">{r.label}</HmsBadge>)}</span>} />
          <HmsRow label="People today" value={a.holders.length ? a.holders.map((h) => h.name).join(', ') : <span style={{ color: '#dc2626' }}>Nobody holds this</span>} />
          <HmsRow label="Note" value={<span style={{ color: '#64748b' }}>{a.note}</span>} last />
        </HmsSection>
      ))}
    </div>
  );
};

export default AdminAuthorityView;
