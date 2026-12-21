// Pharmacy · IPD ward supply · the list, new look (docs/HEALTHRAY_GAP.md section 21, phase P4): search, a ward filter with the
// wards that have requests, status chips on "Waiting to issue" and reason chips on "Ward returns" (the same server filters as
// the old pills), and a table with status pills. Clicking a row selects it, exactly as the old card list; nothing is saved.
// The next request opens from the header's Dispense button; the list has no button of its own for that.
import React from 'react';
import { Search } from 'lucide-react';
import { HmsBadge, HmsCountChips, HmsStatusPill, HmsTable, INPUT } from '../../../../components/hms';
import type { HmsColumn } from '../../../../components/hms';
import { T } from '../../../../styles/tokens';
import type { IPDWardRequest, IPDWardReturn } from '../../../../services/pharmacyIpdService';
import { PENDING_CHIP_LABEL, WARD_STATUS, returnStatus, wardOptions, wardStatus, wardWait } from '../pharmacyRules';
import type { IpdWorkspace } from './useIpdWorkspace';
import { PENDING_STATUS_FILTERS, TABS, WARD_RETURN_CLASSIFICATIONS } from './ipdShared';

const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const PENDING_CHIP_STATE: Record<string, 'neutral' | 'new' | 'engaged' | 'checkout' | 'done' | 'waiting'> = {
  'All Pending': 'neutral', Reviewing: 'new', Allocated: 'engaged', 'Awaiting Pickup': 'checkout', Issued: 'done', 'Partially Issued': 'waiting',
};
const REASON_TONE: Record<string, 'blue' | 'amber' | 'green' | 'red' | 'orange' | 'gray'> = {
  'Patient Discharged': 'blue', 'Medication Stopped': 'amber', Unused: 'green', Expired: 'red', Damaged: 'orange',
};
const reasonOf = (r: IPDWardReturn) => r.classification || r.type || 'Unused';
const money = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const twoLines = (top: React.ReactNode, bottom: React.ReactNode, title?: string) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
    <span title={title} style={{ color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{top}</span>
    <span style={{ fontSize: '12px', color: T['text-secondary'], overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{bottom}</span>
  </div>
);

export const IpdListV2: React.FC<{ w: IpdWorkspace }> = ({ w }) => {
  const {
    activeTab, displayedQueue, displayedReturns, getOrderPendingStatus, loading, pendingStatusFilter, queue, returnsList,
    returnClassificationFilter, searchQuery, selectedOrderId, selectedReturnId, selectedWard, setCompletedOrder,
    setPendingStatusFilter, setReturnClassificationFilter, setSearchQuery, setSelectedOrderId, setSelectedReturnId, setSelectedWard,
  } = w;
  const isReturns = activeTab === 'returns';
  const wards = wardOptions(isReturns ? returnsList.map((r) => ({ ward: r.ward || r.ward_name })) : queue, selectedWard);

  const requestColumns: HmsColumn<IPDWardRequest>[] = [
    {
      key: 'patient', header: 'Patient',
      render: (r) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', minWidth: 0 }}>
            <span style={{ fontWeight: 600, color: T.text }}>{r.patient_name}</span>
            {r.priority === 'STAT' ? <HmsBadge tone="red">STAT</HmsBadge> : r.priority === 'URGENT' ? <HmsBadge tone="amber">Urgent</HmsBadge> : r.priority === 'DISCHARGE' ? <HmsBadge tone="gray">Discharge</HmsBadge> : null}
            {r.has_cd && <HmsBadge tone="dark">CD</HmsBadge>}
            {r.has_cold_chain && <HmsBadge tone="blue">Cold chain</HmsBadge>}
            {r.allergy_conflict && !r.allergy_override && <HmsBadge tone="red">Allergy</HmsBadge>}
          </div>
          <span style={{ fontSize: '12px', color: T['text-secondary'] }}>
            <span style={{ fontFamily: MONO }}>{r.admission_number}</span> · {r.ward} · {r.bed}
          </span>
        </div>
      ),
    },
    {
      key: 'medicines', header: 'Medicines',
      render: (r) => {
        const first = r.lines[0]?.name || 'Ward request';
        return (
          <div style={{ maxWidth: '200px', minWidth: 0 }}>
            {twoLines(first, `${r.lines.length > 1 ? `+${r.lines.length - 1} more · ` : ''}${r.order_number}`, r.lines.map((l) => l.name).join(', '))}
          </div>
        );
      },
    },
    {
      key: 'status', header: 'Status · waiting',
      render: (r) => {
        const s = WARD_STATUS[wardStatus(r)];
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
            <span style={{ whiteSpace: 'nowrap' }}><HmsStatusPill state={s.state} label={s.label} /></span>
            {r.status !== 'DISPENSED' && !r.is_cancelled && <span title="Waiting since the ward sent it" style={{ fontFamily: MONO, fontSize: '12px', color: r.priority === 'STAT' ? 'var(--st-danger-text)' : T['text-secondary'], fontWeight: r.priority === 'STAT' ? 700 : 400, whiteSpace: 'nowrap' }}>
              {wardWait(r.wait_minutes)}
            </span>}
          </div>
        );
      },
    },
  ];

  const returnColumns: HmsColumn<IPDWardReturn>[] = [
    { key: 'patient', header: 'Patient', render: (r) => twoLines(<strong>{r.patient || r.customer_name}</strong>, <><span style={{ fontFamily: MONO }}>{r.return_number || r.id}</span> · {r.ward || r.ward_name || 'Ward'} · {r.bed || r.bed_number || 'Bed'}</>) },
    {
      key: 'items', header: 'Items · reason',
      render: (r) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start', maxWidth: '200px', minWidth: 0 }}>
          <span title={(r.items || []).map((i) => i.name).join(', ')} style={{ color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
            {r.items?.length ? r.items.map((i) => i.name).join(', ') : 'Returned items'}
          </span>
          <HmsBadge tone={REASON_TONE[reasonOf(r)] || 'gray'}>{reasonOf(r)}</HmsBadge>
        </div>
      ),
    },
    { key: 'credit', header: 'Credit', align: 'right', mono: true, render: (r) => money(Number(r.total_refund_amount || 0)) },
    {
      key: 'status', header: 'Status',
      render: (r) => { const s = returnStatus(r.status); return <span style={{ whiteSpace: 'nowrap' }}><HmsStatusPill state={s.state} label={s.label} /></span>; },
    },
  ];

  // Chip counts: the server filters on the chosen chip, so counts are known for every chip only while "All" is chosen.
  const pendingCount = (k: string) => (pendingStatusFilter === 'All Pending' ? (k === 'All Pending' ? queue.length : queue.filter((o) => getOrderPendingStatus(o) === k).length) : k === pendingStatusFilter ? displayedQueue.length : undefined);
  const reasonCount = (k: string) => (returnClassificationFilter === 'All returns' ? (k === 'All returns' ? returnsList.length : returnsList.filter((r) => reasonOf(r).toLowerCase() === k.toLowerCase()).length) : k === returnClassificationFilter ? displayedReturns.length : undefined);
  const firstLoad = loading && !(isReturns ? returnsList.length : queue.length);

  return (
    <section aria-label={TABS[activeTab].title} style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
      {activeTab === 'pending' && (
        <HmsCountChips
          label="Waiting to issue: status"
          value={pendingStatusFilter}
          onChange={setPendingStatusFilter}
          items={PENDING_STATUS_FILTERS.map((k) => ({ key: k, label: PENDING_CHIP_LABEL[k], count: firstLoad ? null : pendingCount(k), state: PENDING_CHIP_STATE[k] }))}
        />
      )}
      {isReturns && (
        <HmsCountChips
          label="Ward returns: reason"
          value={returnClassificationFilter}
          onChange={setReturnClassificationFilter}
          items={WARD_RETURN_CLASSIFICATIONS.map((k) => ({ key: k, label: k === 'All returns' ? 'All' : k, count: firstLoad ? null : reasonCount(k), state: 'neutral' as const }))}
        />
      )}
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 0 }}>
          <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: T['text-muted'] }} />
          <input
            id="ward-supply-search"
            data-hms-search
            aria-label="Search patient, admission or ward"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search patient, admission or ward"
            style={{ ...INPUT, paddingLeft: '36px' }}
          />
        </div>
        <select
          aria-label="Ward"
          value={selectedWard}
          onChange={(e) => setSelectedWard(e.target.value)}
          style={{ ...INPUT, width: 'auto', flex: '0 0 auto', cursor: 'pointer', fontWeight: selectedWard === 'All' ? 400 : 600, background: selectedWard === 'All' ? T.surface : T['primary-tint'] }}
        >
          {wards.map((wd) => <option key={wd} value={wd}>{wd === 'All' ? 'All wards' : wd}</option>)}
        </select>
      </div>
      <div style={{ maxHeight: 'calc(100vh - 290px)', overflowY: 'auto', minWidth: 0 }}>
        {isReturns ? (
          <HmsTable<IPDWardReturn>
            caption="Ward returns"
            columns={returnColumns}
            rows={displayedReturns}
            rowKey={(r) => r.id}
            loading={firstLoad}
            selectedKey={selectedReturnId}
            onRowClick={(r) => setSelectedReturnId(r.id)}
            empty="No ward returns."
          />
        ) : (
          <HmsTable<IPDWardRequest>
            caption={`${TABS[activeTab].title}, STAT first`}
            columns={requestColumns}
            rows={displayedQueue}
            rowKey={(r) => r.id}
            loading={firstLoad}
            selectedKey={selectedOrderId}
            onRowClick={(r) => { setCompletedOrder(null); setSelectedOrderId(r.id); }}
            empty={activeTab === 'pending' && pendingStatusFilter !== 'All Pending' ? `Nothing under "${PENDING_CHIP_LABEL[pendingStatusFilter]}".` : 'No ward requests here. New ones appear automatically.'}
          />
        )}
      </div>
      <div style={{ fontSize: '12px', color: T['text-secondary'] }}>
        {isReturns
          ? `${displayedReturns.length} return${displayedReturns.length === 1 ? '' : 's'} · credit goes back to the admission ledger`
          : `${displayedQueue.length} request${displayedQueue.length === 1 ? '' : 's'} · ${displayedQueue.filter((o) => o.priority === 'STAT').length} STAT · ${TABS[activeTab].subtitle}`}
      </div>
    </section>
  );
};
