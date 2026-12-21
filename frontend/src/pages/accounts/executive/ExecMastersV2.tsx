// Accounts · executive · new look (docs/HEALTHRAY_GAP.md section 23, phase A2): the Masters rail page. The three masters
// were menu items that opened a dialog; here they are three rows, and a row opens the same dialog. Read-only.
import React from 'react';
import { HmsTable } from '../../../components/hms';
import type { HmsColumn } from '../../../components/hms';
import { T } from '../../../styles/tokens';

type Master = 'coa' | 'dofa' | 'audit';
const ROWS: { key: Master; name: string; what: string }[] = [
  { key: 'coa', name: 'Chart of accounts', what: 'Every ledger account, its type and whether entries can be posted to it.' },
  { key: 'dofa', name: 'DoFA matrix', what: 'Who may approve what, and up to which amount (delegation of financial authority).' },
  { key: 'audit', name: 'Audit hash chain', what: 'Proof that no posted entry was changed: each day\'s records chained by hash.' },
];

export const ExecMastersV2: React.FC<{ onOpen: (m: Master) => void }> = ({ onOpen }) => {
  const columns: HmsColumn<(typeof ROWS)[number]>[] = [
    { key: 'name', header: 'Master', render: (r) => <span style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{r.name}</span> },
    { key: 'what', header: 'What it holds', render: (r) => r.what },
    { key: 'open', header: 'Next step', render: () => <span style={{ fontWeight: 700, color: T['primary-strong'], whiteSpace: 'nowrap' }}>Open</span> },
  ];
  return <HmsTable caption="Masters (3)" showCaption columns={columns} rows={ROWS} rowKey={(r) => r.key} empty="No masters." onRowClick={(r) => onOpen(r.key)} />;
};
