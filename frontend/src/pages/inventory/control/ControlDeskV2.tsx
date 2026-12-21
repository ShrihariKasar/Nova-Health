// Inventory · stock controller · new look (docs/HEALTHRAY_GAP.md section 22, phase I6): the Control desk as one table, most
// urgent first (counts due, expired stock on shelves, transfer differences, counts waiting for an approver). Choosing a
// count-due row opens the same Blind count dialog; the others open their page. The old four panels and the red ledger
// banner are gone: the banner is in the attention chip.
import React from 'react';
import { HmsStatusPill, HmsTable } from '../../../components/hms';
import type { HmsColumn } from '../../../components/hms';
import { T } from '../../../styles/tokens';
import { day, locName, when } from '../invFormat';
import { inr } from '../procurement/procFormat';
import type { ControlViewProps } from './ControlViews';
import { controlQueue } from './controlRules';
import type { ControlWork } from './controlRules';

export const ControlDeskV2: React.FC<ControlViewProps & { onOpen: (w: ControlWork) => void }> = ({ data, loading, onOpen }) => {
  const rows = controlQueue(data, (code) => locName(data.sources.locations, code));
  const loaded = data.overdue && data.rows && data.waiting && data.differences;
  const columns: HmsColumn<ControlWork>[] = [
    { key: 'pill', header: 'Status', render: (w) => <HmsStatusPill state={w.pill.state} label={w.pill.label} /> },
    { key: 'doc', header: 'Item · count · transfer', render: (w) => <span style={{ fontWeight: 600 }}>{w.doc}</span> },
    { key: 'place', header: 'Where', render: (w) => w.place },
    { key: 'what', header: 'What', render: (w) => <span style={{ display: 'inline-block', minWidth: 140 }}>{w.what}</span> },
    { key: 'since', header: 'When', render: (w) => (!w.since ? '—' : <span style={{ whiteSpace: 'nowrap' }}>{w.kind === 'due' ? `Due ${day(w.since)}` : when(w.since)}</span>) },
    { key: 'amount', header: 'Value', align: 'right', mono: true, render: (w) => (w.amount === null ? '—' : inr(w.amount)) },
    { key: 'action', header: 'Next step', render: (w) => <span style={{ fontWeight: 700, color: T['primary-strong'], whiteSpace: 'nowrap' }}>{w.action}</span> },
  ];
  return (
    <HmsTable<ControlWork>
      caption={`Control desk (${rows.length})`}
      showCaption
      columns={columns}
      rows={rows}
      rowKey={(w) => w.key}
      loading={loading && !loaded}
      empty={loading && !loaded ? 'Loading the desk…' : 'Nothing waits: every shelf is on its count cycle, nothing expired, no short transfer, no count waiting.'}
      onRowClick={onOpen}
    />
  );
};
