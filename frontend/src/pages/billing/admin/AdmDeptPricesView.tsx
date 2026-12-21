// Billing Admin · Department prices (server: organization/clinics.py). A department the Hospital Admin creates from the
// OPD template proposes its services and consultation fee; nothing can be charged until Billing approves the price here.
// Approval (optionally at a corrected price) creates the Billing tariff; rejection needs a reason. Every decision is audited.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import api from '../../../services/api';
import {
  HmsBadge, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal, HmsNotice,
  HmsRow, HmsSection, INPUT, TEXTAREA, resolveActiveKey,
} from '../../../components/hms';
import type { HmsListRow } from '../../../components/hms';
import { Tags } from 'lucide-react';

type Svc = {
  id: string; department: string; departmentName: string; code: string; name: string; price: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED'; requestedBy: string; requestedAt: string; decidedBy: string | null; decidedAt: string | null; note: string;
};
const TONE = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red' } as const;
const TEXT = { PENDING: 'WAITING', APPROVED: 'APPROVED', REJECTED: 'REJECTED' } as const;
const money = (v: string | number) => `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const errorOf = (e: unknown) => (e as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Not saved.';

export const AdmDeptPricesView: React.FC<{ notify: (m: string, tone?: 'success' | 'error') => void }> = ({ notify }) => {
  const [all, setAll] = useState<Svc[] | null>(null);
  const [error, setError] = useState('');
  const [pill, setPill] = useState('PENDING');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<{ s: Svc; approve: boolean } | null>(null);
  const load = useCallback(() => api.get('/organization/clinic-services').then((r) => { setAll(r.data.services); setError(''); })
    .catch((e) => setError(errorOf(e))), []);
  useEffect(() => { void load(); }, [load]);

  const list = all || [];
  const q = search.trim().toLowerCase();
  const shown = list.filter((s) => (pill === 'all' || s.status === pill) && (!q || `${s.name} ${s.code} ${s.departmentName}`.toLowerCase().includes(q)));
  const rows: HmsListRow[] = shown.map((s) => ({
    key: s.id, title: `${s.name} · ${money(s.price)}`, badge: <HmsBadge tone={TONE[s.status]}>{TEXT[s.status]}</HmsBadge>,
    sub: `${s.departmentName} · ${s.code}`, metaLeft: `Proposed by ${s.requestedBy}`,
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const s = shown.find((x) => x.id === activeKey) || null;
  const count = (st: string) => list.filter((x) => x.status === st).length;
  if (error && !all) return <HmsNotice tone="red">{error}</HmsNotice>;
  return (
    <>
      <HmsMasterDetail
        layout="table"
        tableHeaders={{ title: 'Service · price', metaLeft: 'Proposed by', badge: 'Status' }}
        listId="billing-dept-prices" title="Department prices" total={list.length} rows={rows} search={search} onSearch={setSearch}
        description="Prices proposed by departments created from the OPD template. Nothing is charged until Billing approves the price."
        searchPlaceholder="Search service, code or department"
        pills={[
          { key: 'PENDING', label: 'Waiting', count: count('PENDING'), tone: count('PENDING') ? 'amber' : undefined },
          { key: 'APPROVED', label: 'Approved', count: count('APPROVED') },
          { key: 'REJECTED', label: 'Rejected', count: count('REJECTED') },
          { key: 'all', label: 'All', count: list.length },
        ]}
        activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
        primaryLabel="approve" onPrimary={(k) => { const x = shown.find((y) => y.id === k); if (x?.status === 'PENDING') setDeciding({ s: x, approve: true }); }}
        detailLabel="Price" emptyText={all === null ? 'Loading…' : 'Nothing here.'}
        renderDetail={() => !s ? <HmsEmpty>{all === null ? 'Loading…' : 'Select a price.'}</HmsEmpty> : (
          <>
            <HmsDetailHeader icon={Tags} title={s.name} badge={<HmsBadge tone={TONE[s.status]}>{TEXT[s.status]}</HmsBadge>} subtitle={`${s.departmentName} · ${s.code}`} />
            <HmsDetailBody>
              <HmsSection title="Proposal">
                <HmsRow label="Price" value={<strong>{money(s.price)}</strong>} />
                <HmsRow label="Proposed by" value={`${s.requestedBy} · ${new Date(s.requestedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`} last={!s.decidedBy} />
                {s.decidedBy && <HmsRow label="Decided by" value={`${s.decidedBy}${s.note ? ` · ${s.note}` : ''}`} last />}
              </HmsSection>
              {s.status === 'APPROVED' && <HmsNotice tone="green">The tariff {s.code} is in the Tariff master; later price changes go through the Tariff master.</HmsNotice>}
            </HmsDetailBody>
            {s.status === 'PENDING' && (
              <HmsDetailFooter>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', width: '100%' }}>
                  <HmsButton block variant="danger" icon={X} onClick={() => setDeciding({ s, approve: false })}>Reject</HmsButton>
                  <HmsButton block variant="primary" icon={Check} onClick={() => setDeciding({ s, approve: true })}>Approve</HmsButton>
                </div>
              </HmsDetailFooter>
            )}
          </>
        )}
      />
      {deciding && <DecideModal {...deciding} onClose={() => setDeciding(null)} onDone={(m) => { setDeciding(null); notify(m); void load(); }} />}
    </>
  );
};

const DecideModal: React.FC<{ s: Svc; approve: boolean; onClose: () => void; onDone: (m: string) => void }> = ({ s, approve, onClose, onDone }) => {
  const [price, setPrice] = useState(s.price);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = () => {
    setBusy(true);
    api.post(`/organization/clinic-services/${s.id}/decide`, approve ? { approve: true, price, note } : { approve: false, note })
      .then((r) => onDone(approve ? `${s.name} approved at ${money(r.data.price)}; the tariff is live.` : `${s.name} rejected.`))
      .catch((e) => { setError(errorOf(e)); setBusy(false); });
  };
  return (
    <HmsModal title={`${approve ? 'Approve' : 'Reject'} · ${s.name}`} description={`${s.departmentName} proposed ${money(s.price)}.`} onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant={approve ? 'primary' : 'danger'} disabled={busy || (!approve && note.trim().length < 5) || (approve && !(Number(price) > 0))} onClick={save}>{approve ? 'Approve price' : 'Reject'}</HmsButton></>}>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      {approve && <HmsField label="Approved price (₹)" htmlFor="dp-price" hint="Change it to approve at a different price"><input id="dp-price" type="number" min={1} style={INPUT} value={price} onChange={(e) => setPrice(e.target.value)} /></HmsField>}
      <HmsField label={approve ? 'Note' : 'Reason'} htmlFor="dp-note" required={!approve} hint={approve ? 'Optional' : 'At least 5 characters; the department sees it'}>
        <textarea id="dp-note" style={TEXTAREA} value={note} onChange={(e) => setNote(e.target.value)} />
      </HmsField>
    </HmsModal>
  );
};

export default AdmDeptPricesView;
