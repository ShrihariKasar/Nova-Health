// Inventory · storekeeper · new look (docs/HEALTHRAY_GAP.md section 22, phase I4): Today's work as one table, most urgent
// first (overdue orders, receipts to inspect, requisitions to send, transfers arriving, orders due). Choosing a row opens
// the same dialog the old page's button opened (record delivery, inspect and post, pick and send, receive). The old four
// panels and the red expired banner are gone: the banner is in the attention chip.
import React from 'react';
import { HmsStatusPill, HmsTable } from '../../../components/hms';
import type { HmsColumn } from '../../../components/hms';
import { T } from '../../../styles/tokens';
import { day, locName, when } from '../invFormat';
import type { StoreViewProps } from './StoreViews';
import { fefoPlan } from './storePlan';
import { storeQueue } from './storeRules';
import type { StoreWork } from './storeRules';

export const StoreTodayV2: React.FC<StoreViewProps & { onOpen: (w: StoreWork) => void }> = ({ data, loading, onOpen }) => {
  const stock = data.stock || [];
  const rows = storeQueue(data, (code) => locName(data.sources.locations, code),
    (id) => { const r = data.toIssue?.find((x) => x.id === id); return !!r && fefoPlan(r, stock).some((p) => p.short > 0); });
  const loaded = data.ordersDue && data.toInspect && data.toIssue && data.incoming;
  const columns: HmsColumn<StoreWork>[] = [
    { key: 'pill', header: 'Status', render: (w) => <HmsStatusPill state={w.pill.state} label={w.pill.label} /> },
    { key: 'doc', header: 'Document', mono: true, render: (w) => <span style={{ whiteSpace: 'nowrap' }}>{w.doc}</span> },
    { key: 'what', header: 'What', render: (w) => w.what },
    { key: 'place', header: 'From / to', render: (w) => w.place },
    { key: 'since', header: 'When', render: (w) => (w.kind === 'overdue' || w.kind === 'due' ? (w.since ? `Due ${day(w.since)}` : 'No due date') : when(w.since)) },
    { key: 'action', header: 'Next step', render: (w) => <span style={{ fontWeight: 700, color: T['primary-strong'], whiteSpace: 'nowrap' }}>{w.action}</span> },
  ];
  return (
    <HmsTable<StoreWork>
      caption={`Today's work at ${data.storeName} (${rows.length})`}
      showCaption
      columns={columns}
      rows={rows}
      rowKey={(w) => w.key}
      loading={loading && !loaded}
      empty={loading && !loaded ? 'Loading the store\'s work…' : 'Nothing waits at this store: no delivery, receipt, requisition or transfer.'}
      onRowClick={onOpen}
    />
  );
};
