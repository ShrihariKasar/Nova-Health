// Inventory · department admin · new look (docs/HEALTHRAY_GAP.md section 22, phase I7): the desk is the approvals queue as
// one table, overdue first. Choosing a row opens it on the Approvals page with its panel open (Approve / Reject there,
// as before). The old four panels and the red ledger banner are gone: the banner is in the attention chip.
import React from 'react';
import { HMS, HmsStatusPill, HmsTable } from '../../../components/hms';
import type { HmsColumn } from '../../../components/hms';
import { T } from '../../../styles/tokens';
import { when } from '../invFormat';
import { inr } from '../procurement/procFormat';
import type { AdminViewProps } from './AdminViews';
import { adminQueue } from './adminRules';
import type { AdminWork } from './adminRules';

export const AdminDeskV2: React.FC<AdminViewProps & { onOpen: (w: AdminWork) => void }> = ({ data, loading, onOpen }) => {
  const rows = adminQueue(data.approvals);
  const columns: HmsColumn<AdminWork>[] = [
    { key: 'pill', header: 'Status', render: (w) => <HmsStatusPill state={w.pill.state} label={w.pill.label} /> },
    { key: 'number', header: 'Document', mono: true, render: (w) => <span style={{ whiteSpace: 'nowrap' }}>{w.number}</span> },
    {
      key: 'what', header: 'What', render: (w) => (
        <div style={{ minWidth: 200 }}>
          <div style={{ fontWeight: 600 }}>{w.title}</div>
          <div style={{ fontSize: '12px', color: HMS.textMuted }}>{w.sub}</div>
        </div>
      ),
    },
    { key: 'raised', header: 'Raised', render: (w) => <span style={{ whiteSpace: 'nowrap' }}>{`${w.raisedBy || '—'} · ${when(w.raisedAt)}`}</span> },
    { key: 'level', header: 'Needs', render: (w) => w.levelLabel },
    { key: 'value', header: 'Value', align: 'right', mono: true, render: (w) => inr(w.value) },
    { key: 'action', header: 'Next step', render: (w) => <span style={{ fontWeight: 700, color: w.needsFinance ? HMS.textMuted : T['primary-strong'], whiteSpace: 'nowrap' }}>{w.action}</span> },
  ];
  return (
    <HmsTable<AdminWork>
      caption={`Waiting for a decision (${rows.length})`}
      showCaption
      columns={columns}
      rows={rows}
      rowKey={(w) => w.key}
      loading={loading && !data.approvals}
      empty={loading && !data.approvals ? 'Loading the approvals…' : 'Nothing waits for a decision.'}
      onRowClick={onOpen}
    />
  );
};
