// Requisitions: department requests to a store (left) → lines, approval level, split check, decide / send (right).
import React, { useMemo, useState } from 'react';
import { ClipboardList, Plus, Send, Trash2 } from 'lucide-react';
import {
  HmsMasterDetail, HmsListRow, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsSection, HmsRow, HmsEmpty, HmsNotice,
  HmsDetailFooter, HmsButton, HmsField, HmsModal, HmsStatusPill, INPUT, TEXTAREA, resolveActiveKey,
} from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { REQ_CHIPS, pickedKey, reqChipCounts, reqChipOf, reqInChip, reqStatus } from '../invRules';
import { useCurrency } from '../../../config/currency';
import { inventoryService, serverMessage } from '../../../services/inventoryService';
import type { InventoryData } from '../useInventoryData';
import { ReasonDialog, StatusBadge } from '../invUi';
import { locName, qty, run, when } from '../invFormat';

type Dialog = { kind: 'approve' | 'reject' | 'cancel' | 'send'; id: string } | { kind: 'new' } | null;

const NewRequisition: React.FC<{ data: InventoryData; onClose: () => void; onDone: (n: string) => void }> = ({ data, onClose, onDone }) => {
  const stores = (data.locations || []).filter((l) => l.active && !l.restricted && (l.type === 'CENTRAL_STORE' || l.type === 'DEPARTMENT_STORE'));
  const targets = (data.locations || []).filter((l) => l.active && l.type !== 'TRANSIT' && !l.restricted);
  const items = (data.items || []).filter((i) => i.active && !i.controlled);
  const [from, setFrom] = useState(stores.length === 1 ? stores[0].code : '');
  const [to, setTo] = useState(() => { const t = targets.filter((l) => stores.length !== 1 || l.code !== stores[0].code); return t.length === 1 ? t[0].code : ''; });
  const [reason, setReason] = useState('');
  const [lines, setLines] = useState<{ itemId: string; quantity: string }[]>([{ itemId: '', quantity: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await inventoryService.raiseRequisition({ from, to, reason, lines: lines.filter((l) => l.itemId).map((l) => ({ itemId: l.itemId, quantity: Number(l.quantity) })) });
      onDone(r.number);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The requisition could not be raised.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title="New requisition" description="Ask a store for stock. The approval level follows the value (added up with similar requests in the last 7 days)." onClose={onClose} busy={busy} width={640}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={Send} onClick={() => void submit()} disabled={busy || !from || !to}>{busy ? 'Raising…' : 'Raise requisition'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <HmsField label="From store" required htmlFor="rq-from">
            <select id="rq-from" style={INPUT} value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="">Choose…</option>
              {stores.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
          </HmsField>
          <HmsField label="Deliver to" required htmlFor="rq-to">
            <select id="rq-to" style={INPUT} value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Choose…</option>
              {targets.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
          </HmsField>
        </div>
        {lines.map((l, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 120px 40px', gap: '8px', alignItems: 'end' }}>
            <HmsField label={i === 0 ? 'Item' : ''} htmlFor={`rq-item-${i}`}>
              <select id={`rq-item-${i}`} style={INPUT} value={l.itemId} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, itemId: e.target.value } : x)))}>
                <option value="">Choose an item…</option>
                {items.map((it) => <option key={it.id} value={it.id}>{it.name} ({it.code})</option>)}
              </select>
            </HmsField>
            <HmsField label={i === 0 ? 'Quantity' : ''} htmlFor={`rq-qty-${i}`}>
              <input id={`rq-qty-${i}`} type="number" min={1} style={INPUT} value={l.quantity} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} />
            </HmsField>
            <HmsButton variant="ghost" icon={Trash2} aria-label="Remove line" title="Remove line" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))} />
          </div>
        ))}
        <div><HmsButton size="sm" icon={Plus} onClick={() => setLines([...lines, { itemId: '', quantity: '' }])}>Add line</HmsButton></div>
        <HmsField label="What it is for" required htmlFor="rq-reason">
          <textarea id="rq-reason" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} />
        </HmsField>
        <div style={{ fontSize: '12px', color: '#64748B' }}>Controlled drugs are not listed: they stay in the Pharmacy Vault.</div>
        {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>{error}</div>}
      </div>
    </HmsModal>
  );
};

export const InvRequisitionsView: React.FC<{
  data: InventoryData; loading: boolean; initialFilter?: string; newSignal: number; onChanged: () => void; notify: (m: string, t?: 'success' | 'error') => void;
  /** new look (section 22, I2): the requisition a Today row opened */
  initialSelected?: string;
}> = ({ data, loading, initialFilter, newSignal, onChanged, notify, initialSelected }) => {
  const { format: money } = useCurrency();
  const [search, setSearch] = useState('');
  // new look (section 22, I3): a table with the shared stage chips (All · Requested · Approved · Issued · Received); the panel opens on a click
  const v2 = useUiPrefs().theme === 'v2';
  const [pill, setPill] = useState(v2 ? reqChipOf(initialFilter) : initialFilter && initialFilter !== 'new' ? initialFilter : 'SUBMITTED');
  const [selected, setSelected] = useState<string | null>(initialSelected || null);
  const [dialog, setDialog] = useState<Dialog>(initialFilter === 'new' ? { kind: 'new' } : null);
  const [lastSignal, setLastSignal] = useState(newSignal);
  if (newSignal !== lastSignal) {  // Alt+N (HMS bible 19.11): open the "new" dialog when the signal changes
    setLastSignal(newSignal);
    if (newSignal > 0) setDialog({ kind: 'new' });
  }

  const reqs = useMemo(() => data.requisitions || [], [data.requisitions]);
  const q = search.trim().toLowerCase();
  const inPill = (status: string) => (v2 ? reqInChip(status, pill) : pill === 'all' || status === pill || (pill === 'RECEIVED' && status === 'RECEIVED_SHORT'));
  const filtered = reqs.filter((r) => inPill(r.status) &&
    (!q || `${r.number} ${r.from} ${r.to} ${r.reason} ${r.requestedBy || ''} ${r.lines.map((l) => l.item).join(' ')}`.toLowerCase().includes(q)));
  const rows: HmsListRow[] = filtered.map((r) => ({
    key: r.id,
    title: `${r.number} · ${r.lines.map((l) => l.item).join(', ')}`,
    badge: v2 ? <HmsStatusPill {...reqStatus(r.status, r.statusLabel)} /> : <StatusBadge status={r.status} label={r.statusLabel} />,
    sub: `${r.from} → ${r.to} · ${r.requestedBy || '—'}`,
    metaLeft: when(r.requestedAt),
    metaRight: `${money(Number(r.estimatedValue))}${r.splitSuspected ? ' · split?' : ''}`,
  }));
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const r = reqs.find((x) => x.id === activeKey) || null;
  const count = (s: string) => reqs.filter((x) => x.status === s).length;
  const act = (kind: 'approve' | 'reject' | 'cancel' | 'send', id: string, note: string) =>
    run(() => inventoryService.requisitionAction(id, kind, note), () => {
      notify(kind === 'send' ? 'Sent: the stock is in transit to the department.' : `Requisition ${kind === 'approve' ? 'approved' : kind === 'reject' ? 'rejected' : 'cancelled'}.`);
      onChanged();
    }, `The requisition could not be ${kind === 'send' ? 'sent' : kind + 'd'}.`);

  return (
    <>
      <HmsMasterDetail
        layout="table" tableHeaders={{ title: 'Request · items', metaLeft: 'Raised', metaRight: 'Value', badge: 'Status' }}
        listId="inv-requisitions"
        title="Requisitions"
        description="Department requests to a store: approve at the right level, then pick (earliest expiry first) and send."
        total={reqs.length}
        rows={rows}
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search number, item, location or person"
        pills={v2 ? (() => { const c = reqChipCounts(reqs); return REQ_CHIPS.map((x) => ({ key: x.key, label: x.label, count: c[x.key], tone: x.key === 'requested' ? 'amber' as const : undefined })); })() : [
          { key: 'SUBMITTED', label: 'To approve', count: count('SUBMITTED'), tone: 'amber' },
          { key: 'APPROVED', label: 'To send', count: count('APPROVED') },
          { key: 'SENT', label: 'In transit', count: count('SENT') },
          { key: 'RECEIVED', label: 'Received', count: count('RECEIVED') + count('RECEIVED_SHORT') },
          { key: 'all', label: 'All', count: reqs.length },
        ]}
        activePill={pill}
        onPill={setPill}
        selectedKey={activeKey}
        onSelect={setSelected}
        primaryLabel="decide"
        headerAction={<HmsButton variant="primary" icon={Plus} shortcut="Alt+N" onClick={() => setDialog({ kind: 'new' })}>New</HmsButton>}
        detailLabel="Requisition"
        emptyText={loading ? 'Loading requisitions…' : data.requisitions ? 'No requisitions match this search or filter.' : 'Requisitions could not be loaded.'}
        renderDetail={() =>
          !r ? (
            <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>
          ) : (
            <>
              <HmsDetailHeader icon={ClipboardList} title={r.number} badge={<StatusBadge status={r.status} label={r.statusLabel} />}
                subtitle={`${locName(data.locations, r.from)} → ${locName(data.locations, r.to)}`} />
              <HmsStatStrip items={[
                { label: 'Value', value: money(Number(r.estimatedValue)), note: 'estimate' },
                { label: 'Approval level', value: r.requiredLevelLabel, note: `on ${money(Number(r.levelValue))}` },
                { label: 'Raised by', value: r.requestedBy || '—', note: when(r.requestedAt) },
                { label: 'Decided by', value: r.decidedBy || '—', note: r.decidedAt ? when(r.decidedAt) : undefined },
              ]} />
              <HmsDetailBody>
                <HmsSection title={`Lines (${r.lines.length})`}>
                  {r.lines.map((l, i, arr) => <HmsRow key={l.itemId} label={l.item} hint={`${money(Number(l.unitCost))} each (estimate)`} value={qty(l.quantity)} last={i === arr.length - 1} />)}
                </HmsSection>
                <HmsSection title="Request">
                  <HmsRow label="What it is for" value={r.reason} />
                  <HmsRow label="Decision note" value={r.decisionNote || '—'} last />
                </HmsSection>
                {r.splitSuspected && (
                  <HmsNotice tone="amber">Possible split request: added up with {r.splitWith.join(', ')} for the same item(s) in the last 7 days, so the level is chosen on {money(Number(r.levelValue))}.</HmsNotice>
                )}
              </HmsDetailBody>
              {(r.status === 'SUBMITTED' || r.status === 'APPROVED') && (
                <HmsDetailFooter>
                  {r.status === 'SUBMITTED' && <HmsButton variant="primary" onClick={() => setDialog({ kind: 'approve', id: r.id })}>Approve</HmsButton>}
                  {r.status === 'SUBMITTED' && <HmsButton variant="danger" onClick={() => setDialog({ kind: 'reject', id: r.id })}>Reject</HmsButton>}
                  {r.status === 'APPROVED' && <HmsButton variant="primary" icon={Send} onClick={() => setDialog({ kind: 'send', id: r.id })}>Pick and send</HmsButton>}
                  <HmsButton onClick={() => setDialog({ kind: 'cancel', id: r.id })}>Cancel request</HmsButton>
                </HmsDetailFooter>
              )}
            </>
          )
        }
      />
      {dialog?.kind === 'new' && <NewRequisition data={data} onClose={() => setDialog(null)} onDone={(n) => { notify(`${n} raised.`); onChanged(); }} />}
      {dialog && dialog.kind !== 'new' && (
        <ReasonDialog
          title={{ approve: 'Approve requisition', reject: 'Reject requisition', cancel: 'Cancel requisition', send: 'Pick and send' }[dialog.kind]}
          description={{
            approve: 'You approve at your level; the person who raised it cannot.',
            reject: 'The department is told why.',
            cancel: 'Only the person who raised it can cancel, before it is sent.',
            send: 'Earliest-expiring batches are picked at the store; the stock leaves the store and is in transit until the department confirms it.',
          }[dialog.kind]}
          label={dialog.kind === 'reject' ? 'Reason' : 'Note (optional)'}
          required={dialog.kind === 'reject'}
          confirm={{ approve: 'Approve', reject: 'Reject', cancel: 'Cancel request', send: 'Send' }[dialog.kind]}
          danger={dialog.kind === 'reject' || dialog.kind === 'cancel'}
          onClose={() => setDialog(null)}
          onSubmit={(note) => act(dialog.kind as 'approve', dialog.id, note)}
        />
      )}
    </>
  );
};
