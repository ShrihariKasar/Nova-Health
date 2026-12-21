// Housekeeping department (bed-management plan Phase 2, decision 10 Nov 2026). Its own department so it can serve every
// area; IPD bed cleaning comes first. The Housekeeping admin says where each staff member works; a staff member sees
// their own areas. The bed cleaning work list (dirty beds → start → finish, Ward Manager verifies) arrives in Phase 5.
import React, { useCallback, useEffect, useState } from 'react';
import { MapPin, Plus, Sparkles, UserMinus } from 'lucide-react';
import {
  HmsBadge, HmsButton, HmsEmpty, HmsField, HmsModal, HmsNotice, HmsRow, HmsSection, HmsShell, HmsToast, INPUT, TEXTAREA, useHmsToast,
} from '../../components/hms';
import type { HmsNavGroup } from '../../components/hms';
import api from '../../services/api';
import { BedCleaningList } from './BedCleaningList';

type Assignment = { id: string; userId: string; name: string; area: string; areaLabel: string; wardId: string | null; ward: string | null; since: string };
type Data = { canAssign: boolean; areas: { code: string; label: string }[]; liveAreas: string[]; staff: { id: string; name: string; email: string }[];
  assignments: Assignment[]; wards: { id: string; label: string }[] };
type Dialog = { kind: 'assign' } | { kind: 'end'; a: Assignment } | null;

const err = (e: unknown, f: string) => String((e as { response?: { data?: { error?: string } } })?.response?.data?.error || f);

export const HousekeepingWorkspace: React.FC = () => {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState('');
  const [tab, setTab] = useState('cleaning');
  const [toClean, setToClean] = useState<number | undefined>(undefined);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [form, setForm] = useState({ user_id: '', area: 'IPD', ward_id: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { toast, show, clear } = useHmsToast();
  const load = useCallback(() => api.get<Data>('/organization/housekeeping').then((r) => { setData(r.data); setFailed(''); })
    .catch((e) => setFailed(err(e, 'Housekeeping could not be loaded.'))), []);
  useEffect(() => { void load(); }, [load]);

  const open = (d: Dialog) => { setDialog(d); setForm({ user_id: '', area: 'IPD', ward_id: '', reason: '' }); setError(''); };
  const save = async () => {
    if (!dialog) return;
    setBusy(true);
    setError('');
    try {
      const body = dialog.kind === 'assign' ? { action: 'assign', user_id: form.user_id, area: form.area, ward_id: form.ward_id || null }
        : { action: 'end', assignment_id: dialog.a.id, reason: form.reason };
      setData((await api.post<Data>('/organization/housekeeping', body)).data);
      show(dialog.kind === 'assign' ? 'Assigned.' : 'Assignment ended.');
      setDialog(null);
    } catch (e) {
      setError(err(e, 'Not saved.'));
    } finally {
      setBusy(false);
    }
  };

  const navGroups: HmsNavGroup[] = [
    { label: 'Housekeeping', items: [
      { key: 'cleaning', label: 'Bed cleaning', icon: Sparkles, count: toClean || undefined, alert: !!toClean },
      { key: 'areas', label: data?.canAssign ? 'Staff & areas' : 'My areas', icon: MapPin, count: data ? data.assignments.length : undefined },
    ] },
  ];

  let view: React.ReactNode;
  if (failed && !data) view = <HmsNotice tone="red">{failed}</HmsNotice>;
  else if (!data) view = <HmsEmpty>Loading…</HmsEmpty>;
  else if (tab === 'cleaning') view = <BedCleaningList notify={show} onAlerts={(a) => setToClean(a.toClean)} />;
  else {
    const rows = data.assignments;
    const unplaced = data.canAssign ? data.staff.filter((s) => !rows.some((a) => a.userId === s.id)) : [];
    view = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <HmsNotice tone={unplaced.length ? 'amber' : 'blue'}>
          {data.canAssign
            ? `Say where each housekeeping staff member works: an area, and for inpatient wards optionally one ward. Cleaning work lists run for ${data.liveAreas.map((c) => data.areas.find((x) => x.code === c)?.label || c).join(', ')} now; other areas follow.${unplaced.length ? ` ${unplaced.length} staff member${unplaced.length === 1 ? ' has' : 's have'} no area yet.` : ''}`
            : rows.length ? 'Where you work. Your admin changes this.' : 'No area is assigned to you yet. Ask the Housekeeping admin.'}
        </HmsNotice>
        <HmsSection title={data.canAssign ? `Assignments (${rows.length})` : 'My areas'}>
          {!rows.length && <HmsRow label="Nothing assigned yet" value="—" last />}
          {rows.map((a, i) => (
            <HmsRow key={a.id} last={i === rows.length - 1 && !unplaced.length}
              label={data.canAssign ? a.name : a.areaLabel}
              hint={[data.canAssign ? a.areaLabel : null, a.ward || (a.area === 'IPD' ? 'Every ward' : null), `since ${new Date(a.since).toLocaleDateString('en-IN')}`].filter(Boolean).join(' · ')}
              value={<span style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                {!data.liveAreas.includes(a.area) && <HmsBadge tone="gray">Work list later</HmsBadge>}
                {data.canAssign && <HmsButton size="sm" icon={UserMinus} aria-label={`End ${a.name} in ${a.areaLabel}`} title="End this assignment" onClick={() => open({ kind: 'end', a })} />}
              </span>} />
          ))}
          {unplaced.map((s, i) => <HmsRow key={s.id} label={s.name} hint={`${s.email} · no area`} value={<HmsBadge tone="amber">Unassigned</HmsBadge>} last={i === unplaced.length - 1} />)}
        </HmsSection>
      </div>
    );
  }

  return (
    <HmsShell navLabel="Housekeeping navigation" navGroups={navGroups} activeKey={tab} onNavigate={setTab}
      department={{ name: 'Housekeeping', scope: 'Wards · OT · ER · OPD', roleBadge: data?.canAssign ? 'ADMIN' : 'STAFF',
        roleName: data?.canAssign ? 'Housekeeping admin' : 'Housekeeping', responsibility: 'Bed and area cleaning' }}
      roleLabel={data?.canAssign ? 'Housekeeping admin' : 'Housekeeping'} crumb="Housekeeping"
      altShortcuts={{ KeyR: () => { void load().then(() => show('Refreshed')); } }} shortcutHelp={[['Alt+R', 'Refresh']]}>
      <HmsToast toast={toast} onClose={clear} />
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '12px' }}>
        {data?.canAssign && tab === 'areas' && <HmsButton variant="primary" icon={Plus} onClick={() => open({ kind: 'assign' })}>Assign staff</HmsButton>}
      </div>
      {view}
      {dialog && data && (
        <HmsModal title={dialog.kind === 'assign' ? 'Assign housekeeping staff' : `End · ${dialog.a.name}`} onClose={() => setDialog(null)} busy={busy}
          footer={<><HmsButton onClick={() => setDialog(null)} disabled={busy}>Cancel</HmsButton>
            <HmsButton variant={dialog.kind === 'end' ? 'danger' : 'primary'} onClick={() => void save()}
              disabled={busy || (dialog.kind === 'assign' ? !form.user_id : form.reason.trim().length < 5)}>{busy ? 'Saving…' : dialog.kind === 'assign' ? 'Assign' : 'End assignment'}</HmsButton></>}>
          {dialog.kind === 'assign' ? (
            <div style={{ display: 'grid', gap: '12px' }}>
              <HmsField label="Staff member" htmlFor="hk-user" required>
                <select id="hk-user" style={INPUT} value={form.user_id} onChange={(e) => setForm({ ...form, user_id: e.target.value })}>
                  <option value="">— choose —</option>{data.staff.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.email})</option>)}
                </select>
              </HmsField>
              <HmsField label="Area" htmlFor="hk-area">
                <select id="hk-area" style={INPUT} value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value, ward_id: '' })}>
                  {data.areas.map((a) => <option key={a.code} value={a.code}>{a.label}{data.liveAreas.includes(a.code) ? '' : ' (work list later)'}</option>)}
                </select>
              </HmsField>
              {form.area === 'IPD' && (
                <HmsField label="Ward" htmlFor="hk-ward" hint="Leave as every ward, or pick one">
                  <select id="hk-ward" style={INPUT} value={form.ward_id} onChange={(e) => setForm({ ...form, ward_id: e.target.value })}>
                    <option value="">Every ward</option>{data.wards.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
                  </select>
                </HmsField>
              )}
              {!data.staff.length && <HmsNotice tone="amber">No Housekeeping logins yet. HR adds staff with the Housekeeping role.</HmsNotice>}
            </div>
          ) : (
            <HmsField label="Reason" htmlFor="hk-reason" required hint="At least 5 characters; kept in the audit trail">
              <textarea id="hk-reason" style={TEXTAREA} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </HmsField>
          )}
          {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px', marginTop: '10px' }}>{error}</div>}
        </HmsModal>
      )}
    </HmsShell>
  );
};

export default HousekeepingWorkspace;
