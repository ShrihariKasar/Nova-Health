// Hospital Admin · Inventory permissions (HMS bible 19.6). The only place Inventory profiles are given or ended:
// Pharmacy and Lab requesters and approvers (named per department), storekeepers, procurement, stock controllers,
// managers. Every change needs a reason and is audited on the server; nobody gives themselves a profile.
import React, { useCallback, useEffect, useState } from 'react';
import { KeySquare, UserMinus, UserPlus } from 'lucide-react';
import {
  HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal, HmsNotice,
  HmsRow, HmsSection, HmsStatStrip, INPUT, TEXTAREA, resolveActiveKey,
} from '../../../components/hms';
import type { HmsListRow } from '../../../components/hms';
import { inventoryService, serverMessage } from '../../../services/inventoryService';
import type { InvProfile, InvProfileCandidate } from '../../../services/inventoryService';
import { useHaTag } from '../useHaTag';

type Notify = (message: string, tone?: 'success' | 'error') => void;
const PROFILES: [string, string, string][] = [
  ['REQUESTER', 'Department Requester', 'Asks the central store for stock for one department, and confirms what arrives. Never moves or counts stock.'],
  ['APPROVER', 'Department Approver', 'Approves one department\'s requisitions up to ₹5,000 (the Department Approver level). Never their own.'],
  ['STOREKEEPER', 'Storekeeper', 'Receives, issues and counts stock at the stores (not the vault).'],
  ['PROCUREMENT', 'Procurement Officer', 'Turns approved purchase requests into orders; never receives what they ordered.'],
  ['STOCK_CONTROLLER', 'Stock Controller', 'Counts any store (not the vault); never moves stock or approves.'],
  ['MANAGER', 'Inventory Manager', 'Inventory Manager rights: all stores (not the vault), approvals up to ₹25,000.'],
  ['DEPARTMENT_ADMIN', 'Inventory Department Admin', 'Approvals up to ₹1,00,000, budgets and reorder rules.'],
];
const DEPTS: [string, string][] = [['PHARMACY', 'Pharmacy'], ['LAB', 'Laboratory'], ['INVENTORY', 'Inventory'], ['IPD_WARD', 'Inpatient wards']];
const NEEDS_DEPT = new Set(['REQUESTER', 'APPROVER']);
const label = (p: string) => PROFILES.find(([k]) => k === p)?.[1] || p;
const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };

const GiveDialog: React.FC<{ onClose: () => void; onDone: (m: string) => void }> = ({ onClose, onDone }) => {
  const [profile, setProfile] = useState('');   // chosen, never assumed (gap §30.11 HA3)
  const [department, setDepartment] = useState('');
  const [people, setPeople] = useState<InvProfileCandidate[] | null>(null);
  const [userId, setUserId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dept = NEEDS_DEPT.has(profile) ? department || null : null;
  const ready = !!profile && (!NEEDS_DEPT.has(profile) || !!department) && !!userId;
  useEffect(() => {
    let live = true;
    inventoryService.profileCandidates(dept || undefined).then((p) => { if (live) { setPeople(p); setUserId((u) => (p.some((x) => x.id === u) ? u : '')); } })
      .catch((e) => setError(serverMessage(e, 'Staff could not be loaded.')));
    return () => { live = false; };
  }, [dept]);
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await inventoryService.assignProfile(userId, profile, dept, reason.trim());
      const who = people?.find((p) => p.id === userId)?.name || 'They';
      onDone(`${who} is now ${label(profile)}${dept ? ` for ${dept}` : ''}.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The permission could not be given.'));
    } finally {
      setBusy(false);
    }
  };
  const desc = PROFILES.find(([k]) => k === profile)?.[2];
  return (
    <HmsModal title="Give an inventory permission" onClose={onClose} busy={busy}
      description="The person keeps their own role and login; this adds inventory rights. Recorded with your reason."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={UserPlus} onClick={() => void submit()} disabled={busy || !ready || reason.trim().length < 5}>{busy ? 'Saving…' : 'Give permission'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: NEEDS_DEPT.has(profile) ? '1fr 1fr' : '1fr', gap: '12px' }}>
          <HmsField label="Permission" htmlFor="gp-profile" required>
            <select id="gp-profile" style={INPUT} value={profile} onChange={(e) => setProfile(e.target.value)}><option value="">Choose…</option>{PROFILES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </HmsField>
          {NEEDS_DEPT.has(profile) && (
            <HmsField label="For department" htmlFor="gp-dept" required>
              <select id="gp-dept" style={INPUT} value={department} onChange={(e) => setDepartment(e.target.value)}><option value="">Choose…</option>{DEPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </HmsField>
          )}
        </div>
        {desc && <HmsNotice tone="blue">{desc}</HmsNotice>}
        <HmsField label="Person" htmlFor="gp-user" required hint={dept ? `${dept} staff are listed first` : undefined}>
          <select id="gp-user" style={INPUT} value={userId} onChange={(e) => setUserId(e.target.value)} disabled={!people}>
            <option value="">Choose…</option>
            {(people || []).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.roleLabel}{p.inDepartment ? ' ★' : ''}</option>)}
          </select>
        </HmsField>
        <HmsField label="Reason" htmlFor="gp-why" required hint="At least 5 characters, e.g. 'Chief pharmacist, approves pharmacy requisitions'">
          <textarea id="gp-why" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} />
        </HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const EndDialog: React.FC<{ p: InvProfile; onClose: () => void; onDone: (m: string) => void }> = ({ p, onClose, onDone }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await inventoryService.endProfile(p.id, reason.trim());
      onDone(`${p.user}'s ${p.profileLabel} permission ended.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The permission could not be ended.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={`End ${p.profileLabel} · ${p.user}`} onClose={onClose} busy={busy} description="Kept on record as ended, never deleted."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Back</HmsButton><HmsButton variant="danger" icon={UserMinus} onClick={() => void submit()} disabled={busy || reason.trim().length < 5}>{busy ? 'Saving…' : 'End permission'}</HmsButton></>}>
      <HmsField label="Reason" htmlFor="ep-why" required hint="At least 5 characters"><textarea id="ep-why" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} /></HmsField>
      {error && <div role="alert" style={{ ...ERR, marginTop: '10px' }}>{error}</div>}
    </HmsModal>
  );
};

export const AdminInventoryPermissionsView: React.FC<{ notify: Notify }> = ({ notify }) => {
  const { v2, tag } = useHaTag();
  const [rows0, setRows0] = useState<InvProfile[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('active');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'give' } | { kind: 'end'; p: InvProfile } | null>(null);
  const load = useCallback(() => inventoryService.profiles().then(setRows0).catch((e) => setError(serverMessage(e, 'Permissions could not be loaded.'))), []);
  useEffect(() => { void load(); }, [load]);
  const all = rows0 || [];
  const sets: Record<string, InvProfile[]> = {
    active: all.filter((p) => p.active), PHARMACY: all.filter((p) => p.active && p.department === 'PHARMACY'), LAB: all.filter((p) => p.active && p.department === 'LAB'),
    stores: all.filter((p) => p.active && !NEEDS_DEPT.has(p.profile)), ended: all.filter((p) => !p.active),
  };
  const q = search.trim().toLowerCase();
  const shown = (sets[pill] || sets.active).filter((p) => !q || `${p.user} ${p.profileLabel} ${p.department || ''} ${p.reason}`.toLowerCase().includes(q));
  const rows: HmsListRow[] = shown.map((p) => ({
    key: p.id, title: p.user, badge: p.active ? tag('green', 'ACTIVE') : tag('gray', 'ENDED'),
    sub: `${p.profileLabel}${p.department ? ` · ${p.department}` : ''}`, metaLeft: `Given by ${p.assignedBy}`, metaRight: new Date(p.assignedAt).toLocaleDateString('en-IN'),
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const p = shown.find((x) => x.id === activeKey) || null;
  const done = (m: string) => { notify(m); void load(); };
  if (error && !rows0) return <HmsNotice tone="red">{error}</HmsNotice>;
  return (
    <>
      <HmsMasterDetail
        listId="ha-invperm" title="Inventory permissions" total={all.length} rows={rows} search={search} onSearch={setSearch}
        description="Who may request, approve, keep stores, buy or count stock beyond their own role. Requesters and approvers act for one department."
        searchPlaceholder="Search person, permission, department or reason"
        pills={[{ key: 'active', label: 'Active', count: sets.active.length }, { key: 'PHARMACY', label: 'Pharmacy', count: sets.PHARMACY.length },
          { key: 'LAB', label: 'Lab', count: sets.LAB.length }, { key: 'stores', label: 'Stores & buying', count: sets.stores.length }, { key: 'ended', label: 'Ended', count: sets.ended.length }]}
        activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
        headerAction={<HmsButton variant="primary" icon={UserPlus} onClick={() => setDialog({ kind: 'give' })}>{v2 ? 'Give permission' : 'Give'}</HmsButton>}
        {...(v2 ? { layout: 'table' as const, tableHeaders: { title: 'Person', metaLeft: 'Given by', metaRight: 'Given on', badge: 'Status' } } : {})}
        primaryLabel="open" detailLabel="Permission" emptyText={rows0 === null ? 'Loading…' : 'No permission here yet.'}
        renderDetail={() => {
          if (!p) return <HmsEmpty>No inventory permission given yet. Use “Give” to add a Pharmacy or Lab requester or approver.</HmsEmpty>;
          return (
            <>
              <HmsDetailHeader icon={KeySquare} title={p.user} badge={p.active ? tag('green', 'ACTIVE') : tag('gray', 'ENDED')}
                subtitle={`${p.profileLabel}${p.department ? ` for ${p.department}` : ''}`} />
              <HmsStatStrip items={[{ label: 'Given by', value: p.assignedBy }, { label: 'Given on', value: new Date(p.assignedAt).toLocaleDateString('en-IN') },
                { label: 'Department', value: p.department || 'All stores' }, { label: 'Ended', value: p.endedAt ? new Date(p.endedAt).toLocaleDateString('en-IN') : '—' }]} />
              <HmsDetailBody>
                <HmsSection title="What it allows"><HmsRow label={PROFILES.find(([k]) => k === p.profile)?.[2] || p.profileLabel} last /></HmsSection>
                <HmsSection title="Reason recorded"><HmsRow label={p.reason} last /></HmsSection>
              </HmsDetailBody>
              {p.active && <HmsDetailFooter><HmsButton variant="danger" block icon={UserMinus} onClick={() => setDialog({ kind: 'end', p })}>End this permission</HmsButton></HmsDetailFooter>}
            </>
          );
        }}
      />
      {dialog?.kind === 'give' && <GiveDialog onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'end' && <EndDialog p={dialog.p} onClose={() => setDialog(null)} onDone={done} />}
    </>
  );
};

export default AdminInventoryPermissionsView;
