// Stock ledger: movements newest first (left) → the full movement with its location, balance after and source (right).
import React, { useMemo, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import {
  HmsMasterDetail, HmsListRow, HmsBadge, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsSection, HmsRow, HmsEmpty, HmsNotice,
  resolveActiveKey,
} from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { pickedKey } from '../invRules';
import type { InventoryData } from '../useInventoryData';
import { locName, pretty, qty, when } from '../invFormat';

const GROUP: Record<string, string> = {
  RECEIVE_PO: 'in', OPENING_STOCK: 'in', RETURN_RESTOCK: 'in', TRANSFER_IN: 'move', TRANSFER_OUT: 'move',
  DISPENSE_OPD: 'out', ISSUE_IPD: 'out', SALE_OTC: 'out', CONSUMPTION: 'out', EXPIRED_DISPOSAL: 'out', RETURN_QUARANTINE: 'out',
  AUDIT_ADJUSTMENT: 'count',
};

export const InvLedgerView: React.FC<{ data: InventoryData; loading: boolean }> = ({ data, loading }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const moves = useMemo(() => data.movements || [], [data.movements]);
  const q = search.trim().toLowerCase();
  const filtered = moves.filter((m) => (pill === 'all' || GROUP[m.type] === pill) &&
    (!q || `${m.item} ${m.code} ${m.batch || ''} ${m.referenceType} ${m.by || ''} ${m.location || ''}`.toLowerCase().includes(q)));
  const rows: HmsListRow[] = filtered.map((m) => ({
    key: m.id,
    title: m.item,
    badge: <HmsBadge tone={m.quantity < 0 ? 'amber' : m.quantity > 0 ? 'green' : 'gray'}>{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</HmsBadge>,
    sub: `${m.typeLabel} · ${m.location || 'before locations'}`,
    metaLeft: when(m.at),
    metaRight: m.locationBalanceAfter === null ? '' : `balance ${qty(m.locationBalanceAfter)}`,
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I3): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const m = moves.find((x) => x.id === activeKey) || null;
  const count = (g: string) => moves.filter((x) => GROUP[x.type] === g).length;

  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Movement', metaLeft: 'When', metaRight: 'Balance after', badge: 'Quantity' }}
        listId="inv-ledger"
      title="Stock ledger"
      description="Every stock movement, newest first (the latest 300). Movements are never edited; corrections are new movements."
      total={moves.length}
      rows={rows}
      search={search}
      onSearch={setSearch}
      searchPlaceholder="Search item, batch, person, location"
      pills={[
        { key: 'all', label: 'All', count: moves.length },
        { key: 'in', label: 'Received', count: count('in') },
        { key: 'out', label: 'Issued / used', count: count('out') },
        { key: 'move', label: 'Transfers', count: count('move') },
        { key: 'count', label: 'Counts', count: count('count') },
      ]}
      activePill={pill}
      onPill={setPill}
      selectedKey={activeKey}
      onSelect={setSelected}
      primaryLabel="view movement"
      detailLabel="Movement"
      emptyText={loading ? 'Loading the ledger…' : data.movements ? 'No movements match this search or filter.' : 'The ledger could not be loaded.'}
      renderDetail={() =>
        !m ? (
          <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>
        ) : (
          <>
            <HmsDetailHeader icon={ArrowLeftRight} title={m.typeLabel} badge={<HmsBadge tone="gray">{pretty(m.referenceType)}</HmsBadge>} subtitle={`${m.item} · ${when(m.at)}`} />
            <HmsStatStrip items={[
              { label: 'Quantity', value: m.quantity > 0 ? `+${m.quantity}` : String(m.quantity), tone: m.quantity < 0 ? 'amber' : m.quantity > 0 ? 'green' : 'default' },
              { label: 'Location', value: m.location || '—', note: locName(data.locations, m.location) },
              { label: 'Balance after', value: qty(m.locationBalanceAfter), note: 'at that location' },
              { label: 'By', value: m.by || '—' },
            ]} />
            <HmsDetailBody>
              <HmsSection title="Movement">
                <HmsRow label="Item" value={<><span style={{ fontFamily: 'monospace' }}>{m.code}</span> · {m.item}</>} />
                <HmsRow label="Batch" value={m.batch ? <span style={{ fontFamily: 'monospace' }}>{m.batch}</span> : '—'} />
                <HmsRow label="Source document" value={pretty(m.referenceType)} hint={m.referenceId ? <span style={{ fontFamily: 'monospace', fontSize: '12px' }}>{m.referenceId}</span> : undefined} />
                <HmsRow label="Notes" value={m.notes || '—'} last />
              </HmsSection>
              {!m.location && <HmsNotice tone="blue">Recorded before stock had locations (phase 1); it is part of the batch's opening figure.</HmsNotice>}
            </HmsDetailBody>
          </>
        )
      }
    />
  );
};
