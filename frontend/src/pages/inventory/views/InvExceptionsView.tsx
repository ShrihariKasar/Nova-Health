// Emergency purchases: bought first, approved after the event within the time limit (left) → approve or reject (right).
import React, { useMemo, useState } from 'react';
import { Siren } from 'lucide-react';
import {
  HmsMasterDetail, HmsListRow, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsSection, HmsRow, HmsEmpty, HmsNotice,
  HmsDetailFooter, HmsButton, resolveActiveKey,
} from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { pickedKey } from '../invRules';
import { useCurrency } from '../../../config/currency';
import { inventoryService } from '../../../services/inventoryService';
import type { InventoryData } from '../useInventoryData';
import { ReasonDialog, InvStatus, InvTag } from '../invUi';
import { locName, run, when } from '../invFormat';

export const InvExceptionsView: React.FC<{ data: InventoryData; loading: boolean; onChanged: () => void; notify: (m: string, t?: 'success' | 'error') => void }> = ({
  data, loading, onChanged, notify,
}) => {
  const { format: money } = useCurrency();
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ id: string; approve: boolean } | null>(null);
  const list = useMemo(() => data.exceptions || [], [data.exceptions]);
  const q = search.trim().toLowerCase();
  const filtered = list.filter((e) => (pill === 'all' || (pill === 'overdue' ? e.overdue : e.status === pill)) &&
    (!q || `${e.number} ${e.supplier} ${e.location} ${e.reason} ${e.raisedBy}`.toLowerCase().includes(q)));
  const rows: HmsListRow[] = filtered.map((e) => ({
    key: e.id, title: `${e.number} · ${e.supplier}`,
    badge: e.overdue ? <InvTag tone="red">OVERDUE</InvTag> : <InvStatus status={e.status} label={e.status === 'AWAITING_APPROVAL' ? 'TO APPROVE' : e.status} />,
    sub: `${e.location} · ${e.raisedBy}`, metaLeft: when(e.raisedAt), metaRight: money(Number(e.value)),
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I3): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const e = list.find((x) => x.id === activeKey) || null;
  return (
    <>
      <HmsMasterDetail
        layout="table" tableHeaders={{ title: 'Purchase · supplier', metaLeft: 'Raised', metaRight: 'Value', badge: 'Status' }}
        listId="inv-exceptions" title="Emergency purchases"
        description="Bought without an order in an emergency. Each stays on this review list until approved (rejected ones stay too: the goods already arrived)."
        total={list.length} rows={rows} search={search} onSearch={setSearch} searchPlaceholder="Search number, supplier, location or reason"
        pills={[
          { key: 'all', label: 'For review', count: list.length },
          { key: 'overdue', label: 'Overdue', count: list.filter((x) => x.overdue).length, tone: 'red' },
          { key: 'AWAITING_APPROVAL', label: 'To approve', count: list.filter((x) => x.status === 'AWAITING_APPROVAL').length, tone: 'amber' },
          { key: 'REJECTED', label: 'Rejected', count: list.filter((x) => x.status === 'REJECTED').length },
        ]}
        activePill={pill} onPill={setPill} selectedKey={activeKey} onSelect={setSelected} primaryLabel="decide" detailLabel="Emergency purchase"
        emptyText={loading ? 'Loading…' : data.exceptions ? 'No emergency purchases waiting for review.' : 'Emergency purchases could not be loaded.'}
        renderDetail={() =>
          !e ? <HmsEmpty>Select an item from the list to see its details.</HmsEmpty> : (
            <>
              <HmsDetailHeader icon={Siren} title={e.number} badge={e.overdue ? <InvTag tone="red">OVERDUE</InvTag> : <InvStatus status={e.status} label={e.statusLabel} />} subtitle={`${e.supplier} · into ${locName(data.locations, e.location)}`} />
              <HmsStatStrip items={[
                { label: 'Value', value: money(Number(e.value)) },
                { label: 'Approval level', value: e.requiredLevelLabel, note: e.escalations ? `escalated ${e.escalations}×` : undefined },
                { label: 'Approve by', value: when(e.approveBy), tone: e.overdue ? 'red' : 'default' },
                { label: 'Bought by', value: e.raisedBy, note: when(e.raisedAt) },
              ]} />
              <HmsDetailBody>
                <HmsSection title="Emergency"><HmsRow label="What happened" value={e.reason} /><HmsRow label="Decision note" value={e.decisionNote || '—'} last /></HmsSection>
                {e.levelNote && <HmsNotice tone="amber">{e.levelNote}</HmsNotice>}
                {e.status === 'REJECTED' && <HmsNotice tone="red">Rejected after the goods arrived: someone must decide what happens to them (return, or keep with a new approval).</HmsNotice>}
              </HmsDetailBody>
              {e.status === 'AWAITING_APPROVAL' && (
                <HmsDetailFooter>
                  <HmsButton variant="primary" onClick={() => setDialog({ id: e.id, approve: true })}>Approve</HmsButton>
                  <HmsButton variant="danger" onClick={() => setDialog({ id: e.id, approve: false })}>Reject</HmsButton>
                </HmsDetailFooter>
              )}
            </>
          )
        }
      />
      {dialog && (
        <ReasonDialog title={dialog.approve ? 'Approve emergency purchase' : 'Reject emergency purchase'}
          description={dialog.approve ? "Approval after the event, by the receiving department's approver at the right level — never the buyer. A late approval is recorded as late." : 'Say why.'}
          label={dialog.approve ? 'Note (optional)' : 'Reason'} required={!dialog.approve} confirm={dialog.approve ? 'Approve' : 'Reject'} danger={!dialog.approve}
          onClose={() => setDialog(null)}
          onSubmit={(note) => run(() => inventoryService.decideException(dialog.id, dialog.approve, note), () => { notify(dialog.approve ? 'Approved.' : 'Rejected.'); onChanged(); }, 'The server refused this decision.')} />
      )}
    </>
  );
};
