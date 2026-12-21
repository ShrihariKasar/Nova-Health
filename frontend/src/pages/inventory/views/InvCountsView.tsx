// Counts & adjustments: opening-stock counts (M5) and stock adjustments (left) → the count, its difference, decide (right).
import React, { useMemo, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import {
  HmsMasterDetail, HmsListRow, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsSection, HmsRow, HmsEmpty, HmsNotice,
  HmsDetailFooter, HmsButton, HmsField, INPUT, resolveActiveKey,
} from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { pickedKey } from '../invRules';
import { inventoryService } from '../../../services/inventoryService';
import type { InventoryData } from '../useInventoryData';
import { NumberInput, ReasonDialog, InvStatus } from '../invUi';
import { day, locName, qty, run, when } from '../invFormat';

type Dialog = { kind: 'approve' | 'reject' | 'count-approve' | 'count-reject'; id: string } | { kind: 'new' } | null;

export const InvCountsView: React.FC<{ data: InventoryData; loading: boolean; initialFilter?: string; onChanged: () => void; notify: (m: string, t?: 'success' | 'error') => void }> = ({
  data, loading, initialFilter, onChanged, notify,
}) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'PENDING');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [counted, setCounted] = useState('');
  const [expiry, setExpiry] = useState('');
  const [form, setForm] = useState({ batch: '', location: '', reason: 'Cycle count' });

  const counts = useMemo(() => data.openingCounts || [], [data.openingCounts]);
  const adjustments = useMemo(() => data.adjustments || [], [data.adjustments]);
  const q = search.trim().toLowerCase();
  const countRows = counts
    .filter((c) => (pill === 'all' || pill === c.status) && (!q || `${c.item} ${c.code} ${c.lot}`.toLowerCase().includes(q)))
    .map((c): HmsListRow => ({
      key: `c:${c.id}`,
      title: c.item,
      badge: <InvStatus status={c.status} label={c.status === 'PENDING' ? 'TO APPROVE' : c.status} />,
      sub: <>Opening count · {c.location} · <span style={{ fontFamily: 'monospace' }}>{c.code}</span></>,
      metaLeft: `Old record ${qty(c.oldRecord)}`,
      metaRight: c.counted === null ? 'not counted yet' : `counted ${qty(c.counted)}`,
    }));
  const adjRows = adjustments
    .filter((a) => (pill === 'all' || pill === 'adjustments') && (!q || `${a.item} ${a.code} ${a.number} ${a.batch}`.toLowerCase().includes(q)))
    .map((a): HmsListRow => ({
      key: `a:${a.id}`,
      title: a.item,
      badge: <InvStatus status={a.status} />,
      sub: <>{a.location ? `Count at ${a.location}` : 'Adjustment'} {a.number} · <span style={{ fontFamily: 'monospace' }}>{a.batch}</span></>,
      metaLeft: a.reason,
      metaRight: a.delta > 0 ? `+${a.delta}` : String(a.delta),
    }));
  const rows = [...countRows, ...adjRows];
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I3): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const c = activeKey?.startsWith('c:') ? counts.find((x) => `c:${x.id}` === activeKey) || null : null;
  const a = activeKey?.startsWith('a:') ? adjustments.find((x) => `a:${x.id}` === activeKey) || null : null;

  const openApprove = (id: string) => {
    const cc = counts.find((x) => x.id === id);
    setCounted('');
    setExpiry(cc?.expiry || '');
    setDialog({ kind: 'approve', id });
  };

  return (
    <>
      <HmsMasterDetail
        layout="table" tableHeaders={{ title: 'Item', metaLeft: 'Record', metaRight: 'Counted', badge: 'Status' }}
        listId="inv-counts"
        title="Counts & adjustments"
        description="Opening-stock counts (stock enters the ledger only when its department admin approves a real count) and stock adjustments."
        total={counts.length + adjustments.length}
        rows={rows}
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search item, code, lot or number"
        pills={[
          { key: 'PENDING', label: 'To approve', count: counts.filter((x) => x.status === 'PENDING').length, tone: 'amber' },
          { key: 'APPROVED', label: 'Approved', count: counts.filter((x) => x.status === 'APPROVED').length },
          { key: 'REJECTED', label: 'Rejected', count: counts.filter((x) => x.status === 'REJECTED').length },
          { key: 'adjustments', label: 'Adjustments', count: adjustments.length },
          { key: 'all', label: 'All', count: counts.length + adjustments.length },
        ]}
        activePill={pill}
        onPill={setPill}
        selectedKey={activeKey}
        onSelect={setSelected}
        primaryLabel="decide"
        onPrimary={(k) => k.startsWith('c:') && counts.find((x) => `c:${x.id}` === k)?.status === 'PENDING' && openApprove(k.slice(2))}
        detailLabel="Count"
        headerAction={<HmsButton variant="primary" onClick={() => { setCounted(''); setForm({ batch: '', location: '', reason: 'Cycle count' }); setDialog({ kind: 'new' }); }}>New count</HmsButton>}
        emptyText={loading ? 'Loading counts…' : 'Nothing matches this search or filter.'}
        renderDetail={() =>
          c ? (
            <>
              <HmsDetailHeader icon={ClipboardCheck} title={c.item} badge={<InvStatus status={c.status} label={c.statusLabel} />}
                subtitle={<>Opening count · {locName(data.locations, c.location)} · <span style={{ fontFamily: 'monospace' }}>{c.code}</span></>} />
              <HmsStatStrip items={[
                { label: 'Old record', value: qty(c.oldRecord), note: 'what the old list said' },
                { label: 'Counted', value: qty(c.counted), note: c.counted === null ? 'not yet' : 'approved count' },
                { label: 'Difference', value: c.counted === null ? '—' : String(c.counted - c.oldRecord), tone: c.counted !== null && c.counted !== c.oldRecord ? 'amber' : 'default' },
                { label: 'Expiry', value: day(c.expiry), tone: c.expiry ? 'default' : 'amber' },
              ]} />
              <HmsDetailBody>
                <HmsSection title="Count">
                  <HmsRow label="Lot" value={c.lot || '—'} />
                  <HmsRow label="Source" value={c.source} />
                  <HmsRow label="Raised by" value={c.raisedBy} hint={when(c.raisedAt)} />
                  <HmsRow label="Decided by" value={c.decidedBy || '—'} hint={c.decidedAt ? when(c.decidedAt) : undefined} />
                  <HmsRow label="Note" value={c.note || '—'} last />
                </HmsSection>
                {c.status === 'PENDING' && (
                  <HmsNotice tone="amber">The department admin counts the stock and enters what they found; the old record is not copied. Nobody approves a count they raised.</HmsNotice>
                )}
              </HmsDetailBody>
              {c.status === 'PENDING' && (
                <HmsDetailFooter>
                  <HmsButton variant="primary" onClick={() => openApprove(c.id)}>Approve with counted quantity</HmsButton>
                  <HmsButton variant="danger" onClick={() => setDialog({ kind: 'reject', id: c.id })}>Reject</HmsButton>
                </HmsDetailFooter>
              )}
            </>
          ) : a ? (
            <>
              <HmsDetailHeader icon={ClipboardCheck} title={a.item} badge={<InvStatus status={a.status} />} subtitle={`Adjustment ${a.number} · ${when(a.createdAt)}`} />
              <HmsStatStrip items={[
                { label: 'Change', value: a.delta > 0 ? `+${a.delta}` : String(a.delta), tone: a.delta < 0 ? 'amber' : 'green' },
                { label: 'Counted', value: a.physicalCount === null ? '—' : qty(a.physicalCount) },
                { label: 'Raised by', value: a.by },
                { label: 'Approved by', value: a.approvedBy || '—' },
              ]} />
              <HmsDetailBody>
                <HmsSection title="Adjustment">
                  <HmsRow label="Batch" value={<span style={{ fontFamily: 'monospace' }}>{a.batch}</span>} />
                  <HmsRow label="Reason" value={a.reason} />
                  <HmsRow label="Note" value={a.note || '—'} last />
                </HmsSection>
                {a.status === 'Pending approval' && !a.location && <HmsNotice tone="blue">Waiting for the Pharmacy Admin's approval in the Pharmacy workspace{a.controlled ? ' (witnessed controlled-drug count)' : ''}.</HmsNotice>}
                {a.status === 'Pending approval' && a.location && <HmsNotice tone="amber">Over the adjustment limit: an approver at the right level (not the person who counted) approves; the balance at {a.location} then becomes the count.</HmsNotice>}
              </HmsDetailBody>
              {a.status === 'Pending approval' && a.location && (
                <HmsDetailFooter>
                  <HmsButton variant="primary" onClick={() => setDialog({ kind: 'count-approve', id: a.id })}>Approve count</HmsButton>
                  <HmsButton variant="danger" onClick={() => setDialog({ kind: 'count-reject', id: a.id })}>Reject</HmsButton>
                </HmsDetailFooter>
              )}
            </>
          ) : (
            <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>
          )
        }
      />
      {dialog?.kind === 'approve' && (
        <ReasonDialog
          title="Approve opening count"
          description="Enter the quantity you physically counted. Stock is opened at the location with this figure."
          label="How it was counted (optional)"
          required={false}
          confirm="Approve count"
          onClose={() => setDialog(null)}
          onSubmit={(note) => {
            const n = counted.trim() === '' ? null : Number(counted);
            return run(() => inventoryService.decideOpeningCount(dialog.id, true, n, expiry || null, note), () => {
              notify('Count approved: stock opened at the location.');
              onChanged();
            }, 'The count could not be approved.');
          }}
        >
          <HmsField label="Counted quantity" required htmlFor="inv-counted"><NumberInput id="inv-counted" value={counted} onChange={setCounted} /></HmsField>
          <HmsField label="Expiry printed on the stock" hint="Required when the old record has none" htmlFor="inv-expiry">
            <input id="inv-expiry" type="date" style={INPUT} value={expiry} onChange={(e) => setExpiry(e.target.value)} />
          </HmsField>
        </ReasonDialog>
      )}
      {(dialog?.kind === 'count-approve' || dialog?.kind === 'count-reject') && (
        <ReasonDialog title={dialog.kind === 'count-approve' ? 'Approve count' : 'Reject count'} description="Decided at the level for its value; never by the person who counted."
          label={dialog.kind === 'count-approve' ? 'Note (optional)' : 'Reason'} required={dialog.kind === 'count-reject'} danger={dialog.kind === 'count-reject'}
          confirm={dialog.kind === 'count-approve' ? 'Approve' : 'Reject'} onClose={() => setDialog(null)}
          onSubmit={(note) => run(() => inventoryService.decideCount(dialog.id, dialog.kind === 'count-approve', note), () => { notify('Count decided.'); onChanged(); }, 'The count could not be decided.')} />
      )}
      {dialog?.kind === 'new' && (
        <ReasonDialog title="New count" description="Count one batch at one location. Within the limit it posts at once; above it, an approver decides. Controlled drugs use the witnessed stock-take."
          label="Note (optional)" required={false} confirm="Record count" onClose={() => setDialog(null)}
          onSubmit={(note) => run(() => inventoryService.raiseCount(form.batch, form.location, Number(counted), form.reason, note), () => { notify('Count recorded.'); onChanged(); }, 'The count could not be recorded.')}>
          <HmsField label="Batch and location" required htmlFor="nc-batch">
            <select id="nc-batch" style={INPUT} value={`${form.batch}|${form.location}`} onChange={(e) => { const [b, l] = e.target.value.split('|'); setForm({ ...form, batch: b, location: l }); }}>
              <option value="|">Choose…</option>
              {(data.batches || []).filter((b) => !b.controlled).flatMap((b) => Object.entries(b.byLocation).filter(([c]) => c !== 'TRANSIT' && c !== 'PH-VAULT')
                .map(([c, n]) => <option key={`${b.id}|${c}`} value={`${b.id}|${c}`}>{b.item} · {b.batch} · {c} (system {n})</option>))}
            </select>
          </HmsField>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <HmsField label="Counted quantity" required htmlFor="nc-n"><NumberInput id="nc-n" value={counted} onChange={setCounted} /></HmsField>
            <HmsField label="Why" required htmlFor="nc-r"><input id="nc-r" style={INPUT} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></HmsField>
          </div>
        </ReasonDialog>
      )}
      {dialog?.kind === 'reject' && (
        <ReasonDialog title="Reject opening count" description="No stock is opened. Say why." confirm="Reject" danger onClose={() => setDialog(null)}
          onSubmit={(note) => run(() => inventoryService.decideOpeningCount(dialog.id, false, null, null, note), () => {
            notify('Count rejected.');
            onChanged();
          }, 'The count could not be rejected.')} />
      )}
    </>
  );
};
