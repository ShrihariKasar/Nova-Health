// Accounts · executive · new look (docs/HEALTHRAY_GAP.md section 23, phase A2): Today's work as one table, most urgent
// first (the same queue as the old list: returned work, duplicate-risk bills, events, drafts, bank lines, expenses,
// overdue receivables, GST drafts). Choosing a row opens its own section with that record selected, as the old
// "Open in …" button did.
import React, { useMemo } from 'react';
import { HmsStatusPill, HmsTable } from '../../../components/hms';
import type { HmsColumn } from '../../../components/hms';
import { T } from '../../../styles/tokens';
import { fmtDate, inr2 } from './executiveData';
import type { ExecutiveViewProps } from './executiveHelpers';
import { buildWorkQueue } from './executiveQueue';
import type { WorkItem } from './executiveQueue';
import { execRow } from './execRules';

export const ExecTodayV2: React.FC<ExecutiveViewProps & { onOpenItem: (tab: string, filter: string | undefined, id: string) => void }> = ({ data, onOpenItem }) => {
  const rows = useMemo(() => buildWorkQueue(data), [data]);
  const columns: HmsColumn<WorkItem>[] = [
    { key: 'pill', header: 'Status', render: (w) => { const p = execRow(w).pill; return <HmsStatusPill state={p.state} label={p.label} />; } },
    { key: 'title', header: 'Entry', render: (w) => <span style={{ fontWeight: 600 }}>{w.title}</span> },
    { key: 'ref', header: 'Reference', mono: true, render: (w) => <span style={{ whiteSpace: 'nowrap' }}>{w.ref}</span> },
    { key: 'section', header: 'Section', render: (w) => <span style={{ whiteSpace: 'nowrap' }}>{w.section}</span> },
    { key: 'date', header: 'Date', render: (w) => <span style={{ whiteSpace: 'nowrap' }}>{w.date ? fmtDate(w.date) : '—'}</span> },
    { key: 'amount', header: 'Amount', align: 'right', mono: true, render: (w) => <span style={{ whiteSpace: 'nowrap' }}>{inr2(w.amount)}</span> },
    { key: 'action', header: 'Next step', render: (w) => <span style={{ fontWeight: 700, color: T['primary-strong'], whiteSpace: 'nowrap' }}>{execRow(w).action}</span> },
  ];
  return (
    <HmsTable<WorkItem>
      caption={`Today's work (${rows.length})`}
      showCaption
      columns={columns}
      rows={rows}
      rowKey={(w) => w.key}
      loading={data.loading && rows.length === 0}
      empty={data.loading ? 'Loading your work…' : 'Nothing is waiting on you. New events, returns and unmatched lines will appear here.'}
      onRowClick={(w) => onOpenItem(w.tab, w.filter, w.id)}
    />
  );
};
