// IPD · Ward managers (bed-management plan Phase 2, decision 10 Nov 2026). The IPD Department Admin says which wards each
// Ward Manager runs: a Ward Manager manages beds only in those wards. Everyone in IPD can see the list; only the IPD
// admin changes it (the server checks). Assignments are ended with a reason, never deleted.
import React, { useCallback, useEffect, useState } from 'react';
import { Plus, UserMinus } from 'lucide-react';
import { HmsBadge, HmsButton, HmsEmpty, HmsField, HmsModal, HmsNotice, HmsRow, HmsSection, HmsTable, INPUT, PANEL, TEXTAREA } from '../../components/hms';
import type { HmsColumn } from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { T } from '../../styles/tokens';
import api from '../../services/api';

type Person = { id: string; name: string; email: string };
type Manager = Person & { assignmentId: string; since: string };
type WardRow = { id: string; code: string; name: string; type: string; place: string; managers: Manager[] };
type Data = { canAssign: boolean; myWards: string[] | null; wards: WardRow[]; candidates: Person[] };
type Dialog = { kind: 'assign'; ward: WardRow } | { kind: 'end'; ward: WardRow; manager: Manager } | null;

const err = (e: unknown, f: string) => String((e as { response?: { data?: { error?: string } } })?.response?.data?.error || f);

export const WardManagersView: React.FC<{ notify: (m: string, tone?: 'success' | 'error') => void }> = ({ notify }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState('');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [pick, setPick] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get<Data>('/ipd/ward-managers').then((r) => { setData(r.data); setFailed(''); })
    .catch((e) => setFailed(err(e, 'Ward assignments could not be loaded.'))), []);
  useEffect(() => { void load(); }, [load]);

  const open = (d: Dialog) => { setDialog(d); setPick(''); setReason(''); setError(''); };
  const save = async () => {
    if (!dialog) return;
    setBusy(true);
    setError('');
    try {
      const body = dialog.kind === 'assign'
        ? { action: 'assign', ward_id: dialog.ward.id, user_id: pick, reason }
        : { action: 'end', assignment_id: dialog.manager.assignmentId, reason };
      setData((await api.post<Data>('/ipd/ward-managers', body)).data);
      notify(dialog.kind === 'assign' ? `Ward Manager assigned to ${dialog.ward.code}.` : `${dialog.manager.name} no longer manages ${dialog.ward.code}.`);
      setDialog(null);
    } catch (e) {
      setError(err(e, 'Not saved.'));
    } finally {
      setBusy(false);
    }
  };

  if (failed && !data) return <HmsNotice tone="red">{failed}</HmsNotice>;
  if (!data) return <HmsEmpty>Loading…</HmsEmpty>;
  const unmanaged = data.wards.filter((w) => !w.managers.length).length;
  const mine = data.myWards;
  const managersCell = (w: WardRow) => (
    <span style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
      {!w.managers.length && <HmsBadge tone="amber">No Ward Manager</HmsBadge>}
      {w.managers.map((m) => (
        <span key={m.assignmentId} style={{ display: 'inline-flex', gap: '4px', alignItems: 'center' }}>
          <HmsBadge tone="gray">{m.name}</HmsBadge>
          {data.canAssign && <HmsButton size="sm" icon={UserMinus} aria-label={`Remove ${m.name} from ${w.code}`} title="End this assignment"
            onClick={() => open({ kind: 'end', ward: w, manager: m })} />}
        </span>
      ))}
      {data.canAssign && <HmsButton size="sm" icon={Plus} onClick={() => open({ kind: 'assign', ward: w })}>Assign</HmsButton>}
    </span>
  );
  // new look: the wards as a table; the old look keeps its section
  let list: React.ReactNode;
  if (v2) {
    const cols: HmsColumn<WardRow>[] = [
      { key: 'ward', header: 'Ward', render: (w) => (
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, color: T.text }}>{w.code} · {w.name}{mine?.includes(w.id) && <span style={{ marginLeft: '8px' }}><HmsBadge tone="green">Yours</HmsBadge></span>}</div>
          <div style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>{w.type} · {w.place}</div>
        </div>
      ) },
      { key: 'managers', header: 'Ward Managers', align: 'right', render: managersCell },
    ];
    list = (
      <section aria-label="Wards" style={{ ...PANEL, padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <h2 style={{ fontSize: '16px', fontWeight: 700, color: T.text, margin: 0 }}>Wards</h2>
          <span style={{ fontSize: '12px', fontWeight: 700, padding: '0 8px', borderRadius: T['r-pill'], background: T['primary-tint'], color: T['primary-strong'] }}>{data.wards.length}</span>
        </div>
        <HmsTable<WardRow> caption="Wards and their Ward Managers" columns={cols} rows={data.wards} rowKey={(w) => w.id}
          empty="No wards yet. The Hospital Admin adds wards under Campus & beds." />
      </section>
    );
  } else list = (
      <HmsSection title={`Wards (${data.wards.length})`}>
        {!data.wards.length && <HmsRow label="No wards yet" hint="The Hospital Admin adds wards under Campus & beds." value="—" last />}
        {data.wards.map((w, i) => (
          <HmsRow key={w.id} last={i === data.wards.length - 1}
            label={<>{w.code} · {w.name}{mine?.includes(w.id) && <span style={{ marginLeft: '8px' }}><HmsBadge tone="green">Yours</HmsBadge></span>}</>}
            hint={`${w.type} · ${w.place}`}
            value={<span style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {!w.managers.length && <HmsBadge tone="amber">No Ward Manager</HmsBadge>}
              {w.managers.map((m) => (
                <span key={m.assignmentId} style={{ display: 'inline-flex', gap: '4px', alignItems: 'center' }}>
                  <HmsBadge tone="gray">{m.name}</HmsBadge>
                  {data.canAssign && <HmsButton size="sm" icon={UserMinus} aria-label={`Remove ${m.name} from ${w.code}`} title="End this assignment"
                    onClick={() => open({ kind: 'end', ward: w, manager: m })} />}
                </span>
              ))}
              {data.canAssign && <HmsButton size="sm" icon={Plus} onClick={() => open({ kind: 'assign', ward: w })}>Assign</HmsButton>}
            </span>} />
        ))}
      </HmsSection>
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <HmsNotice tone={unmanaged ? 'amber' : 'blue'}>
        {data.canAssign
          ? `You assign Ward Managers to wards. A Ward Manager runs beds only in their own wards; you can run every ward.${unmanaged ? ` ${unmanaged} ward${unmanaged === 1 ? ' has' : 's have'} no Ward Manager yet.` : ''}`
          : mine === null ? 'You can run beds in every ward.'
            : mine.length ? `You run beds in ${mine.length} ward${mine.length === 1 ? '' : 's'} (marked "Yours"). The IPD admin assigns wards.`
              : 'No ward is assigned to you yet. Ask the IPD admin to assign your wards.'}
      </HmsNotice>
      {list}
      {dialog && (
        <HmsModal title={dialog.kind === 'assign' ? `Assign a Ward Manager · ${dialog.ward.code}` : `End assignment · ${dialog.ward.code}`}
          onClose={() => setDialog(null)} busy={busy}
          footer={<><HmsButton onClick={() => setDialog(null)} disabled={busy}>Cancel</HmsButton>
            <HmsButton variant={dialog.kind === 'end' ? 'danger' : 'primary'} onClick={() => void save()}
              disabled={busy || (dialog.kind === 'assign' ? !pick : reason.trim().length < 5)}>{busy ? 'Saving…' : dialog.kind === 'assign' ? 'Assign' : 'End assignment'}</HmsButton></>}>
          {dialog.kind === 'assign' ? (
            <>
              <HmsField label="Ward Manager" htmlFor="wm-pick" required>
                <select id="wm-pick" style={INPUT} value={pick} onChange={(e) => setPick(e.target.value)}>
                  <option value="">— choose —</option>
                  {data.candidates.filter((c) => !dialog.ward.managers.some((m) => m.id === c.id)).map((c) => <option key={c.id} value={c.id}>{c.name} ({c.email})</option>)}
                </select>
              </HmsField>
              {!data.candidates.length && <HmsNotice tone="amber">No Ward Manager logins yet. HR adds staff with the Ward Manager role.</HmsNotice>}
              <HmsField label="Note" htmlFor="wm-note" hint="Optional"><input id="wm-note" style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} /></HmsField>
            </>
          ) : (
            <HmsField label={`Why ${dialog.manager.name} stops managing ${dialog.ward.code}`} htmlFor="wm-reason" required hint="At least 5 characters; kept in the audit trail">
              <textarea id="wm-reason" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} />
            </HmsField>
          )}
          {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px', marginTop: '10px' }}>{error}</div>}
        </HmsModal>
      )}
    </div>
  );
};

export default WardManagersView;
