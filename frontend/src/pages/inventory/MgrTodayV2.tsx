// Inventory · manager · new look (docs/HEALTHRAY_GAP.md section 22, phase I2): the Today page. The requests waiting on the
// stores as one table (oldest first; a row opens that requisition), then stock value by location and the ledger check from
// the old dashboard. The old six "Open" tiles are gone: each is in the attention chip, a KPI card or a rail / sub-tab count.
import React from 'react';
import { HmsStatusPill, HmsTable } from '../../components/hms';
import type { HmsColumn } from '../../components/hms';
import { useCurrency } from '../../config/currency';
import type { InvRequisition } from '../../services/inventoryService';
import type { InventoryData } from './useInventoryData';
import { InvOverviewView } from './views/InvOverviewView';
import { reqStatus } from './invRules';
import { mgrQueue } from './mgrRules';
import { when } from './invFormat';

export const MgrTodayV2: React.FC<{
  data: InventoryData;
  loading: boolean;
  onNavigate: (tab: string, filter?: string, id?: string) => void;
}> = ({ data, loading, onNavigate }) => {
  const { format: money } = useCurrency();
  const queue = mgrQueue(data.requisitions || []);
  const columns: HmsColumn<InvRequisition>[] = [
    { key: 'number', header: 'Request', mono: true, render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{r.number}</span> },
    { key: 'items', header: 'Items', render: (r) => r.lines.map((l) => l.item).join(', ') || '—' },
    { key: 'route', header: 'From → to', render: (r) => `${r.from} → ${r.to}` },
    { key: 'by', header: 'Raised', render: (r) => `${r.requestedBy || '—'} · ${when(r.requestedAt)}` },
    { key: 'value', header: 'Value', align: 'right', mono: true, render: (r) => `${money(Number(r.estimatedValue))}${r.splitSuspected ? ' · split?' : ''}` },
    { key: 'status', header: 'Status', render: (r) => { const s = reqStatus(r.status, r.statusLabel); return <HmsStatusPill state={s.state} label={s.label} />; } },
  ];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
      <HmsTable<InvRequisition>
        caption={`Requests waiting on the stores (${queue.length})`}
        showCaption
        columns={columns}
        rows={queue}
        rowKey={(r) => r.id}
        loading={loading && !data.requisitions}
        empty={loading && !data.requisitions ? 'Loading requisitions…' : data.requisitions ? 'Nothing waiting: every request is approved and sent.' : 'Requisitions could not be loaded.'}
        onRowClick={(r) => onNavigate('requisitions', r.status, r.id)}
      />
      <InvOverviewView data={data} loading={loading} onNavigate={onNavigate} tiles={false} />
    </div>
  );
};
