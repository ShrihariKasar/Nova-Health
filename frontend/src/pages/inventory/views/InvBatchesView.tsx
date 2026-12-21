// Batches & expiry: batches holding stock, soonest expiry first (left) → where they are and what can be done (right).
import React, { useMemo, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import {
  HmsMasterDetail, HmsListRow, HmsBadge, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsSection, HmsRow, HmsEmpty, HmsNotice,
  HmsStatusPill, resolveActiveKey,
} from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { expiryPill, pickedKey } from '../invRules';
import { useCurrency } from '../../../config/currency';
import { BatchActions } from '../../../components/inventory/BatchActions';
import type { InventoryData } from '../useInventoryData';
import { InvTag } from '../invUi';
import { TYPE_LABEL, day, locName, qty } from '../invFormat';

export const InvBatchesView: React.FC<{ data: InventoryData; loading: boolean; initialFilter?: string; onChanged: () => void; notify: (m: string, t?: 'success' | 'error') => void }> = ({
  data, loading, initialFilter, onChanged, notify,
}) => {
  const { format: money } = useCurrency();
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'soon');
  const [selected, setSelected] = useState<string | null>(null);
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I3): a table with expiry pills; the panel opens on a click
  const batches = useMemo(() => data.batches || [], [data.batches]);
  const test: Record<string, (b: (typeof batches)[number]) => boolean> = {
    all: () => true,
    soon: (b) => b.daysToExpiry >= 0 && b.daysToExpiry <= 30,
    d90: (b) => b.daysToExpiry >= 0 && b.daysToExpiry <= 90,
    expired: (b) => b.daysToExpiry < 0,
    quarantined: (b) => b.quarantined,
  };
  const q = search.trim().toLowerCase();
  const filtered = batches.filter((b) => (test[pill] || test.all)(b) && (!q || `${b.item} ${b.code} ${b.batch}`.toLowerCase().includes(q)));
  const rows: HmsListRow[] = filtered.map((b) => ({
    key: b.id,
    title: b.item,
    badge: v2 ? <HmsStatusPill {...(b.daysToExpiry >= 0 && b.quarantined ? { state: 'danger' as const, label: 'Quarantined' } : expiryPill(b.daysToExpiry) || { state: 'neutral' as const, label: day(b.expiry) })} />
      : b.daysToExpiry < 0 ? <InvTag tone="red">EXPIRED</InvTag> : b.quarantined ? <InvTag tone="red">QUARANTINE</InvTag>
      : b.daysToExpiry <= 30 ? <HmsBadge tone="amber">{b.daysToExpiry} DAYS</HmsBadge> : <HmsBadge tone="gray">{day(b.expiry)}</HmsBadge>,
    sub: <><span style={{ fontFamily: 'monospace' }}>{b.batch}</span> · {b.code}</>,
    metaLeft: Object.entries(b.byLocation).map(([c, n]) => `${c} ${qty(n)}`).join(' · '),
    metaRight: `${qty(b.total)} units`,
  }));
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const b = batches.find((x) => x.id === activeKey) || null;

  return (
    <HmsMasterDetail
      layout="table"
      tableHeaders={{ title: 'Item · batch', metaLeft: 'Where', metaRight: 'Units', badge: 'Expiry' }}
      listId="inv-batches"
      title="Batches & expiry"
      description="Batches holding stock, soonest expiry first."
      total={batches.length}
      rows={rows}
      search={search}
      onSearch={setSearch}
      searchPlaceholder="Search item, code or batch"
      pills={[
        { key: 'soon', label: '30 days', count: batches.filter(test.soon).length, tone: 'amber' },
        { key: 'd90', label: '90 days', count: batches.filter(test.d90).length },
        { key: 'expired', label: 'Expired', count: batches.filter(test.expired).length, tone: 'red' },
        { key: 'quarantined', label: 'Quarantined', count: batches.filter(test.quarantined).length, tone: 'red' },
        { key: 'all', label: 'All', count: batches.length },
      ]}
      activePill={pill}
      onPill={setPill}
      selectedKey={activeKey}
      onSelect={setSelected}
      primaryLabel="view batch"
      detailLabel="Batch"
      emptyText={loading ? 'Loading batches…' : data.batches ? 'No batches match this filter.' : 'Batches could not be loaded.'}
      renderDetail={() =>
        !b ? (
          <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>
        ) : (
          <>
            <HmsDetailHeader icon={CalendarClock} title={b.item} subtitle={<><span style={{ fontFamily: 'monospace' }}>{b.batch}</span> · {TYPE_LABEL[b.type] || b.type}</>}
              badge={b.controlled ? <InvTag tone="red">CONTROLLED</InvTag> : undefined} />
            <HmsStatStrip items={[
              { label: 'Expires', value: day(b.expiry), tone: b.daysToExpiry < 0 ? 'red' : b.daysToExpiry <= 30 ? 'amber' : 'default',
                note: b.daysToExpiry < 0 ? `${-b.daysToExpiry} days ago` : `${b.daysToExpiry} days left` },
              { label: 'Quantity', value: qty(b.total) },
              { label: 'Unit cost', value: money(Number(b.cost)) },
              { label: 'Status', value: b.quarantined ? 'Quarantined' : b.status },
            ]} />
            <HmsDetailBody>
              <HmsSection title="Where it is">
                {Object.entries(b.byLocation).map(([c, n], i, arr) => (
                  <HmsRow key={c} label={locName(data.locations, c)} hint={c} value={qty(n)} last={i === arr.length - 1} />
                ))}
              </HmsSection>
              <HmsSection title="Source">
                <HmsRow label="Supplier" value={b.supplier || '—'} />
                <HmsRow label="Goods receipt" value={b.grn || '—'} last />
              </HmsSection>
              {(b.daysToExpiry <= 30 || b.quarantined) && (
                <HmsNotice tone={b.daysToExpiry < 0 ? 'red' : 'amber'}>
                  {b.daysToExpiry < 0 ? 'Past expiry: it can no longer be issued. Return it to the supplier or destroy it.' : 'Use it first, move it to where it will be used, or return it before expiry.'}
                  {b.controlled ? ' Controlled drug: the Pharmacy Admin does this, with a witness.' : ''}
                </HmsNotice>
              )}
              <HmsSection title="Actions"><div style={{ padding: '12px 14px' }}><BatchActions batch={b} onChanged={onChanged} notify={notify} /></div></HmsSection>
            </HmsDetailBody>
          </>
        )
      }
    />
  );
};
