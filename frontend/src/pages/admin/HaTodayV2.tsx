// Hospital Admin · new look (docs/HEALTHRAY_GAP.md section 25, phase HA2): "Today's work" on Home, one row per kind of
// waiting work (critical results, overdue approvals and expired licences first). Choosing a row opens its page. Rows
// come from haWorkRows (./haRules.ts); the counts from calls the screens already make.
import React from 'react';
import { HmsStatusPill, HmsTable } from '../../components/hms';
import type { HmsColumn, HmsState } from '../../components/hms';
import { T } from '../../styles/tokens';
import { haSectionLabel } from './haRules';
import type { HaWorkRow } from './haRules';

const STATE: Record<HaWorkRow['tone'], HmsState> = { red: 'danger', amber: 'waiting', blue: 'new' };

export const HaTodayV2: React.FC<{ rows: HaWorkRow[] | null; onOpen: (tab: string, filter?: string) => void }> = ({ rows, onOpen }) => {
  const columns: HmsColumn<HaWorkRow>[] = [
    { key: 'status', header: 'Status', width: '160px', render: (r) => <HmsStatusPill state={STATE[r.tone]} label={r.status} /> },
    { key: 'work', header: 'Work', render: (r) => <span style={{ fontWeight: 600 }}>{r.label}</span> },
    { key: 'section', header: 'Section', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{haSectionLabel(r.go.tab)}</span> },
    { key: 'action', header: 'Next step', render: () => <span style={{ fontWeight: 700, color: T['primary-strong'], whiteSpace: 'nowrap' }}>Open</span> },
  ];
  return (
    <HmsTable<HaWorkRow>
      caption={`Today's work (${rows?.length ?? 0})`}
      showCaption
      columns={columns}
      rows={rows || []}
      rowKey={(r) => r.key}
      loading={rows === null}
      empty={rows === null ? 'Loading your work…' : 'Nothing is waiting on you. Approvals, joining requests, critical results, licences, Fire NOC and beds to place will appear here.'}
      onRowClick={(r) => onOpen(r.go.tab, r.go.filter)}
    />
  );
};
