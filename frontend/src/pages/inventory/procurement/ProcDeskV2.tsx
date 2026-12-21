// Inventory · procurement · new look (docs/HEALTHRAY_GAP.md section 22, phase I5): the desk as one table, most urgent first
// (overdue deliveries, approved requests to order, items below reorder with nothing coming, deliveries due this week).
// Choosing a row opens what the old page's button opened (new promised date, order on agreed terms, raise request) or
// the order itself. The old four panels are gone.
import React from 'react';
import { HmsStatusPill, HmsTable } from '../../../components/hms';
import type { HmsColumn } from '../../../components/hms';
import { T } from '../../../styles/tokens';
import { day } from '../invFormat';
import { DEPARTMENTS, inr } from './procFormat';
import type { ProcViewProps } from './ProcViews';
import { procQueue } from './procRules';
import type { ProcWork } from './procRules';

const deptName = (code: string) => DEPARTMENTS.find(([c]) => c === code)?.[1] || code;

export const ProcDeskV2: React.FC<ProcViewProps & { onOpen: (w: ProcWork) => void }> = ({ data, loading, onOpen }) => {
  const rows = procQueue(data, deptName);
  const loaded = data.toOrder && data.overdue && data.dueSoon && data.needs;
  const columns: HmsColumn<ProcWork>[] = [
    { key: 'pill', header: 'Status', render: (w) => <HmsStatusPill state={w.pill.state} label={w.pill.label} /> },
    { key: 'doc', header: 'Order · request · item', render: (w) => <span style={{ fontWeight: 600, whiteSpace: w.kind === 'need' ? 'normal' : 'nowrap' }}>{w.doc}</span> },
    { key: 'party', header: 'Supplier / for', render: (w) => w.party },
    { key: 'what', header: 'What', render: (w) => <span style={{ display: 'inline-block', minWidth: 180 }}>{w.what}</span> },
    { key: 'when', header: 'When', render: (w) => (!w.since ? '—' : <span style={{ whiteSpace: 'nowrap' }}>{w.kind === 'order' ? `Approved ${day(w.since)}` : `Due ${day(w.since)}`}</span>) },
    { key: 'amount', header: 'Value', align: 'right', mono: true, render: (w) => (w.amount === null ? '—' : inr(w.amount)) },
    { key: 'action', header: 'Next step', render: (w) => <span style={{ fontWeight: 700, color: T['primary-strong'], whiteSpace: 'nowrap' }}>{w.action}</span> },
  ];
  return (
    <HmsTable<ProcWork>
      caption={`Procurement desk (${rows.length})`}
      showCaption
      columns={columns}
      rows={rows}
      rowKey={(w) => w.key}
      loading={loading && !loaded}
      empty={loading && !loaded ? 'Loading the desk…' : 'Nothing waits: no late delivery, no approved request, every low item is on order.'}
      onRowClick={onOpen}
    />
  );
};
