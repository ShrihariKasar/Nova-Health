// Stock by location: every item with its quantity at each location (left) → batches, expiry and recent movements (right).
import React, { useMemo, useState } from 'react';
import { Boxes } from 'lucide-react';
import {
  HmsMasterDetail, HmsListRow, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsSection, HmsRow, HmsEmpty, HmsNotice,
  HmsStatusPill, resolveActiveKey,
} from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { pickedKey, stockPill } from '../invRules';
import { useCurrency } from '../../../config/currency';
import type { InventoryData } from '../useInventoryData';
import { InvTag } from '../invUi';
import { TYPE_LABEL, day, locName, qty, when } from '../invFormat';

const LOW = (i: { total: number; reorderLevel: number }) => i.reorderLevel > 0 && i.total < i.reorderLevel;

export const InvStockView: React.FC<{ data: InventoryData; loading: boolean; initialFilter?: string }> = ({ data, loading, initialFilter }) => {
  const { format: money } = useCurrency();
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'all');
  const [selected, setSelected] = useState<string | null>(null);
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I3): a table with stock pills; the panel opens on a click
  const items = useMemo(() => data.items || [], [data.items]);

  const test: Record<string, (i: (typeof items)[number]) => boolean> = {
    all: () => true,
    low: LOW,
    out: (i) => i.total === 0,
    medicine: (i) => i.type === 'MEDICINE',
    lab: (i) => i.type !== 'MEDICINE',
    controlled: (i) => i.controlled,
  };
  const q = search.trim().toLowerCase();
  const filtered = items.filter((i) => (test[pill] || test.all)(i) && (!q || `${i.name} ${i.code} ${i.generic}`.toLowerCase().includes(q)));
  const rows: HmsListRow[] = filtered.map((i) => ({
    key: i.id,
    title: i.name,
    badge: v2 ? <HmsStatusPill {...stockPill(i.total, i.reorderLevel, LOW(i))} /> : i.total === 0 ? <InvTag tone="red">OUT</InvTag> : LOW(i) ? <InvTag tone="amber">LOW</InvTag> : <InvTag tone="green">IN STOCK</InvTag>,
    sub: <><span style={{ fontFamily: 'monospace' }}>{i.code}</span> · {TYPE_LABEL[i.type] || i.type}{i.controlled ? ' · Controlled' : ''}</>,
    metaLeft: Object.keys(i.byLocation).map((c) => `${c} ${qty(i.byLocation[c])}`).join(' · ') || 'No stock anywhere',
    metaRight: `${qty(i.total)} ${i.unit.toLowerCase()}`,
  }));
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const active = items.find((i) => i.id === activeKey) || null;
  const batches = (data.batches || []).filter((b) => b.itemId === activeKey);
  const moves = (data.movements || []).filter((m) => active && m.code === active.code).slice(0, 12);

  return (
    <HmsMasterDetail
      layout="table"
      tableHeaders={{ title: 'Item', metaLeft: 'Where', metaRight: 'Total', badge: 'Stock' }}
      listId="inv-stock"
      title="Stock by location"
      description="Every item's quantity at each location, from the stock ledger."
      total={items.length}
      rows={rows}
      search={search}
      onSearch={setSearch}
      searchPlaceholder="Search item name or code"
      pills={[
        { key: 'all', label: 'All', count: items.length },
        { key: 'low', label: 'Below reorder', count: items.filter(LOW).length, tone: 'amber' },
        { key: 'out', label: 'Out of stock', count: items.filter((i) => i.total === 0).length, tone: 'red' },
        { key: 'medicine', label: 'Medicines', count: items.filter((i) => i.type === 'MEDICINE').length },
        { key: 'lab', label: 'Lab items', count: items.filter((i) => i.type !== 'MEDICINE').length },
        { key: 'controlled', label: 'Controlled', count: items.filter((i) => i.controlled).length },
      ]}
      activePill={pill}
      onPill={setPill}
      selectedKey={activeKey}
      onSelect={setSelected}
      primaryLabel="view batches"
      detailLabel="Item stock"
      emptyText={loading ? 'Loading stock…' : data.items ? 'Nothing matches this search or filter.' : 'Stock could not be loaded.'}
      renderDetail={() =>
        !active ? (
          <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>
        ) : (
          <>
            <HmsDetailHeader icon={Boxes} title={active.name} badge={active.controlled ? <InvTag tone="red">CONTROLLED</InvTag> : undefined}
              subtitle={<><span style={{ fontFamily: 'monospace' }}>{active.code}</span> · {TYPE_LABEL[active.type] || active.type} · {active.billable ? 'Billable' : 'Not billed to patients'}</>} />
            <HmsStatStrip items={[
              { label: 'On hand', value: qty(active.total), note: active.unit.toLowerCase() },
              { label: 'Reorder level', value: active.reorderLevel ? qty(active.reorderLevel) : '—', tone: LOW(active) ? 'amber' : 'default' },
              { label: 'Value', value: money(Number(active.value)), note: 'at batch cost' },
              { label: 'Supplier', value: active.supplier || '—', tone: active.supplier ? 'default' : 'amber' },
            ]} />
            <HmsDetailBody>
              <HmsSection title="By location">
                {Object.keys(active.byLocation).length === 0 ? (
                  <HmsRow label="No stock at any location" last />
                ) : (
                  Object.entries(active.byLocation).map(([c, n], i, arr) => (
                    <HmsRow key={c} label={locName(data.locations, c)} hint={c} value={qty(n)} last={i === arr.length - 1} />
                  ))
                )}
              </HmsSection>
              <HmsSection title={`Batches (${batches.length})`}>
                {batches.length === 0 ? (
                  <HmsRow label="No batches with stock" last />
                ) : (
                  batches.map((b, i, arr) => (
                    <HmsRow key={b.id} label={<span style={{ fontFamily: 'monospace' }}>{b.batch}</span>}
                      hint={`Expires ${day(b.expiry)}${b.daysToExpiry < 0 ? ' · EXPIRED' : b.daysToExpiry <= 30 ? ` · ${b.daysToExpiry} days left` : ''}${b.quarantined ? ' · quarantined' : ''}`}
                      value={Object.entries(b.byLocation).map(([c, n]) => `${c} ${qty(n)}`).join(' · ') || '0'} last={i === arr.length - 1} />
                  ))
                )}
              </HmsSection>
              <HmsSection title="Recent movements">
                {moves.length === 0 ? (
                  <HmsRow label="No recent movements" last />
                ) : (
                  moves.map((m, i, arr) => (
                    <HmsRow key={m.id} label={`${m.typeLabel}${m.location ? ` · ${m.location}` : ''}`} hint={`${when(m.at)} · ${m.by || '—'}`}
                      value={<span style={{ color: m.quantity < 0 ? '#B45309' : m.quantity > 0 ? '#15803D' : '#64748B', fontWeight: 600 }}>{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</span>}
                      last={i === arr.length - 1} />
                  ))
                )}
              </HmsSection>
              {active.controlled && <HmsNotice tone="blue">Controlled drug: kept in the Pharmacy Vault; only Pharmacy staff move it, and every movement is in the register.</HmsNotice>}
            </HmsDetailBody>
          </>
        )
      }
    />
  );
};
