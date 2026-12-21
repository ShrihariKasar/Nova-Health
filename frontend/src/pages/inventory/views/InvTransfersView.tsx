// Transfers: stock moving between locations (left) → lines, receive what arrived, resolve a short receipt (right).
import React, { useMemo, useState } from 'react';
import { Truck } from 'lucide-react';
import {
  HmsMasterDetail, HmsListRow, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsSection, HmsRow, HmsEmpty, HmsNotice,
  HmsDetailFooter, HmsButton, HmsField, HmsModal, INPUT, resolveActiveKey,
} from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { pickedKey } from '../invRules';
import { inventoryService, serverMessage, InvTransfer } from '../../../services/inventoryService';
import type { InventoryData } from '../useInventoryData';
import { ReasonDialog, InvStatus } from '../invUi';
import { locName, qty, run, when } from '../invFormat';

export const ReceiveDialog: React.FC<{ tr: InvTransfer; onClose: () => void; onDone: () => void }> = ({ tr, onClose, onDone }) => {
  const [got, setGot] = useState<Record<string, string>>(Object.fromEntries(tr.lines.map((l) => [l.id, String(l.sent)])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await inventoryService.receiveTransfer(tr.id, Object.fromEntries(Object.entries(got).map(([k, v]) => [k, Number(v)])));
      onDone();
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The receipt could not be recorded.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={`Receive ${tr.number}`} description="Enter what actually arrived. Anything short stays in transit as a difference for the Inventory Manager." onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" onClick={() => void submit()} disabled={busy}>{busy ? 'Saving…' : 'Confirm receipt'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {tr.lines.map((l) => (
          <HmsField key={l.id} label={`${l.item} · ${l.batch}`} hint={`Sent ${l.sent}`} htmlFor={`rcv-${l.id}`}>
            <input id={`rcv-${l.id}`} type="number" min={0} max={l.sent} style={INPUT} value={got[l.id]} onChange={(e) => setGot({ ...got, [l.id]: e.target.value })} />
          </HmsField>
        ))}
        {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>{error}</div>}
      </div>
    </HmsModal>
  );
};

type Dialog = { kind: 'receive'; tr: InvTransfer } | { kind: 'resolve'; lineId: string; resolution: 'RETURNED' | 'WRITTEN_OFF' } | null;

export const InvTransfersView: React.FC<{ data: InventoryData; loading: boolean; initialFilter?: string; onChanged: () => void; notify: (m: string, t?: 'success' | 'error') => void }> = ({
  data, loading, initialFilter, onChanged, notify,
}) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'IN_TRANSIT');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const trs = useMemo(() => data.transfers || [], [data.transfers]);
  const q = search.trim().toLowerCase();
  const filtered = trs.filter((t) => (pill === 'all' || t.status === pill) && (!q || `${t.number} ${t.from} ${t.to} ${t.requisition || ''} ${t.lines.map((l) => `${l.item} ${l.batch}`).join(' ')}`.toLowerCase().includes(q)));
  const rows: HmsListRow[] = filtered.map((t) => ({
    key: t.id,
    title: `${t.number} · ${t.from} → ${t.to}`,
    badge: <InvStatus status={t.status} label={t.statusLabel} />,
    sub: t.lines.map((l) => `${l.item} × ${l.sent}`).join(', '),
    metaLeft: when(t.sentAt),
    metaRight: t.requisition || 'direct',
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I3): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const t = trs.find((x) => x.id === activeKey) || null;
  const count = (s: string) => trs.filter((x) => x.status === s).length;

  return (
    <>
      <HmsMasterDetail
        layout="table" tableHeaders={{ title: 'Transfer', metaLeft: 'Sent', metaRight: 'Requisition', badge: 'Status' }}
        listId="inv-transfers"
        title="Transfers"
        description="Stock leaves one location and is in transit until the receiving location confirms it. Hospital totals never change."
        total={trs.length}
        rows={rows}
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search number, location, item or batch"
        pills={[
          { key: 'IN_TRANSIT', label: 'In transit', count: count('IN_TRANSIT'), tone: 'amber' },
          { key: 'RECEIVED_SHORT', label: 'Short receipt', count: count('RECEIVED_SHORT'), tone: 'red' },
          { key: 'RECEIVED', label: 'Received', count: count('RECEIVED') },
          { key: 'CLOSED', label: 'Resolved', count: count('CLOSED') },
          { key: 'all', label: 'All', count: trs.length },
        ]}
        activePill={pill}
        onPill={setPill}
        selectedKey={activeKey}
        onSelect={setSelected}
        primaryLabel="receive"
        onPrimary={(k) => { const x = trs.find((y) => y.id === k); if (x?.status === 'IN_TRANSIT') setDialog({ kind: 'receive', tr: x }); }}
        detailLabel="Transfer"
        emptyText={loading ? 'Loading transfers…' : data.transfers ? 'No transfers match this filter.' : 'Transfers could not be loaded.'}
        renderDetail={() =>
          !t ? (
            <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>
          ) : (
            <>
              <HmsDetailHeader icon={Truck} title={t.number} badge={<InvStatus status={t.status} label={t.statusLabel} />}
                subtitle={`${locName(data.locations, t.from)} → ${locName(data.locations, t.to)}${t.requisition ? ` · ${t.requisition}` : ''}`} />
              <HmsStatStrip items={[
                { label: 'Sent', value: qty(t.lines.reduce((s, l) => s + l.sent, 0)), note: t.sentBy || '—' },
                { label: 'Received', value: t.receivedAt ? qty(t.lines.reduce((s, l) => s + (l.received || 0), 0)) : '—', note: t.receivedBy || 'not yet' },
                { label: 'Difference', value: qty(t.lines.reduce((s, l) => s + l.difference, 0)), tone: t.lines.some((l) => l.difference && !l.resolution) ? 'red' : 'default' },
                { label: 'Sent at', value: when(t.sentAt) },
              ]} />
              <HmsDetailBody>
                <HmsSection title={`Lines (${t.lines.length})`}>
                  {t.lines.map((l, i, arr) => (
                    <HmsRow key={l.id} label={`${l.item} · ${l.batch}`}
                      hint={l.difference ? `${l.difference} short${l.resolution ? ` · ${l.resolution === 'RETURNED' ? 'found, returned' : 'written off'}: ${l.resolutionReason}` : ' · open'}` : undefined}
                      value={l.received === null ? `${qty(l.sent)} sent` : `${qty(l.received)} / ${qty(l.sent)}`}
                      last={i === arr.length - 1} />
                  ))}
                </HmsSection>
                {t.status === 'RECEIVED_SHORT' && (
                  <HmsSection title="Open differences">
                    {t.lines.filter((l) => l.difference > 0 && !l.resolution).map((l, i, arr) => (
                      <HmsRow key={l.id} label={`${l.item} · ${l.difference} short`} last={i === arr.length - 1}
                        value={<span style={{ display: 'inline-flex', gap: '8px' }}>
                          <HmsButton size="sm" onClick={() => setDialog({ kind: 'resolve', lineId: l.id, resolution: 'RETURNED' })}>Found</HmsButton>
                          <HmsButton size="sm" variant="danger" onClick={() => setDialog({ kind: 'resolve', lineId: l.id, resolution: 'WRITTEN_OFF' })}>Write off</HmsButton>
                        </span>} />
                    ))}
                  </HmsSection>
                )}
                {t.status === 'IN_TRANSIT' && <HmsNotice tone="blue">Someone at {locName(data.locations, t.to)} confirms what arrived; the sender cannot.</HmsNotice>}
              </HmsDetailBody>
              {t.status === 'IN_TRANSIT' && (
                <HmsDetailFooter><HmsButton variant="primary" block onClick={() => setDialog({ kind: 'receive', tr: t })}>Receive</HmsButton></HmsDetailFooter>
              )}
            </>
          )
        }
      />
      {dialog?.kind === 'receive' && <ReceiveDialog tr={dialog.tr} onClose={() => setDialog(null)} onDone={() => { notify('Receipt recorded.'); onChanged(); }} />}
      {dialog?.kind === 'resolve' && (
        <ReasonDialog
          title={dialog.resolution === 'RETURNED' ? 'Difference found' : 'Write off the difference'}
          description={dialog.resolution === 'RETURNED' ? 'The units go back to the sending store.' : 'The units are recorded as lost in transit.'}
          confirm={dialog.resolution === 'RETURNED' ? 'Return to sender' : 'Write off'}
          danger={dialog.resolution === 'WRITTEN_OFF'}
          onClose={() => setDialog(null)}
          onSubmit={(reason) => run(() => inventoryService.resolveDifference(dialog.lineId, dialog.resolution, reason), () => { notify('Difference resolved.'); onChanged(); }, 'The difference could not be resolved.')}
        />
      )}
    </>
  );
};
