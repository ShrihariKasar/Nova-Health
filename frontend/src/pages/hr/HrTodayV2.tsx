// HR · new look (docs/HEALTHRAY_GAP.md section 24, phase H2): "Today's HR work" on the Overview page, one row per kind
// of waiting work this person can act on (expired credentials first). Choosing a row opens its section. Rows come from
// hrWorkRows (./hrRules.ts); the counts from the list calls the sections already make.
import React from 'react';
import { HmsStatusPill, HmsTable } from '../../components/hms';
import type { HmsColumn, HmsState } from '../../components/hms';
import { T } from '../../styles/tokens';
import { hrSectionLabel } from './hrRules';
import type { HrWorkRow } from './hrRules';

const STATE: Record<HrWorkRow['tone'], HmsState> = { red: 'danger', amber: 'waiting', blue: 'new' };

export const HrTodayV2: React.FC<{ rows: HrWorkRow[] | null; onOpen: (tab: string, filter?: string) => void }> = ({ rows, onOpen }) => {
  const columns: HmsColumn<HrWorkRow>[] = [
    { key: 'status', header: 'Status', render: (r) => <HmsStatusPill state={STATE[r.tone]} label={r.status} /> },
    { key: 'work', header: 'Work', render: (r) => <span style={{ fontWeight: 600 }}>{r.label}</span> },
    { key: 'section', header: 'Section', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{hrSectionLabel(r.go.tab)}</span> },
    { key: 'action', header: 'Next step', render: () => <span style={{ fontWeight: 700, color: T['primary-strong'], whiteSpace: 'nowrap' }}>Open</span> },
  ];
  return (
    <HmsTable<HrWorkRow>
      caption={`Today's HR work (${rows?.length ?? 0})`}
      showCaption
      columns={columns}
      rows={rows || []}
      rowKey={(r) => r.key}
      loading={rows === null}
      empty={rows === null ? 'Loading your work…' : 'Nothing is waiting on you. Drafts, joining requests, leave, corrections and credentials to verify will appear here.'}
      onRowClick={(r) => onOpen(r.go.tab, r.go.filter)}
    />
  );
};
