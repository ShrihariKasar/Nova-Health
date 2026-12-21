// Pharmacy · OPD counter · prescription queue, new look (docs/HEALTHRAY_GAP.md section 21, phase P2): stage chips
// (All · New · Billed · Dispensed · On hold), "More filters" with the old extra filters, a table with one row per patient
// and the same side panel (Check → Pay → Give). The next prescription is called from the header's Dispense button.
// Clicking a row opens it (a new one is claimed, as before); each step then runs from the panel's own button, so the
// list has no step button that could run a step by accident.
import React from 'react';
import { Search } from 'lucide-react';
import { HmsBadge, HmsCountChips, HmsStatusPill, HmsTable, INPUT } from '../../../../components/hms';
import type { HmsColumn } from '../../../../components/hms';
import { T } from '../../../../styles/tokens';
import type { QueueOrder } from '../../../../services/pharmacyOpdService';
import { RX_CHIPS, RX_CHIP_LABEL, RX_STATUS, localDay, rxInChip, rxRows, rxStatus, rxWait } from '../pharmacyRules';
import type { RxChip } from '../pharmacyRules';
import type { OpdWorkspace } from './useOpdWorkspace';
import { MONO_FONT } from './opdShared';
import { OpdQueuePanel } from './OpdQueuePanel';

type Row = { order: QueueOrder; first: boolean; more: number };

const CHIP_STATE: Record<RxChip, 'neutral' | 'new' | 'checkout' | 'done' | 'blocked'> = { all: 'neutral', new: 'new', billed: 'checkout', dispensed: 'done', hold: 'blocked' };
const PAYMENT_LABEL: Record<string, string> = {
  PAID: 'Paid', UNPAID: 'Unpaid', PARTIALLY_PAID: 'Part paid', INSURANCE_PENDING: 'Insurance pending',
  CORPORATE_PENDING: 'Corporate pending', CREDIT_AUTHORIZED: 'Credit authorised',
};
const BASIC_PILLS = ['all', 'new', 'payment', 'hold'];

export const OpdQueueV2: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeOrder, expandedPatients, handleOpenOrder, qSearch, queue, queueLoading, queuePill, rxChip, setExpandedPatients, setQSearch, setQueuePill, setRxChip } = w;
  const today = localDay(new Date().toISOString());
  const now = Date.now();
  const inChip = queue.filter((o) => rxInChip(rxChip, o, today));
  const rows = rxRows(inChip, expandedPatients);
  const statCount = inChip.filter((o) => o.priority === 'STAT').length;

  const columns: HmsColumn<Row>[] = [
    {
      key: 'patient', header: 'Patient',
      render: (r) => {
        const o = r.order;
        const isCd = o.items.some((it) => it.is_narcotic || it.medicine_schedule === 'H1');
        const dup = o.same_medicine_elsewhere || [];
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', minWidth: 0 }}>
              {!r.first && <span style={{ fontSize: '12px', color: T['text-muted'] }} title="Same patient">↳</span>}
              <span style={{ fontWeight: 600, color: T.text }}>{o.patient_name}</span>
              {o.priority === 'STAT' ? <HmsBadge tone="red">STAT</HmsBadge> : o.priority === 'URGENT' ? <HmsBadge tone="amber">Urgent</HmsBadge> : null}
              {isCd && <HmsBadge tone="dark">CD</HmsBadge>}
              {o.has_allergy_warning && <HmsBadge tone="red">Allergy</HmsBadge>}
              {dup.length > 0 && <HmsBadge tone="amber" title={`Also on ${dup.map((d) => `${d.order_number} (${d.medicines.join(', ')})`).join('; ')}`}>Duplicate</HmsBadge>}
              {r.first && r.more > 0 && (
                <button
                  type="button"
                  aria-expanded={!!expandedPatients[o.patient]}
                  title="This patient's other prescriptions"
                  onClick={(e) => { e.stopPropagation(); setExpandedPatients((x) => ({ ...x, [o.patient]: !x[o.patient] })); }}
                  style={{ border: `1px solid ${T['border-card']}`, background: T['surface-subtle'], color: T['primary-strong'], borderRadius: T['r-pill'], fontSize: '12px', fontWeight: 600, padding: '0 8px', cursor: 'pointer', lineHeight: '20px' }}
                >
                  {expandedPatients[o.patient] ? 'Hide' : `+${r.more} more`}
                </button>
              )}
            </div>
            <span style={{ fontFamily: MONO_FONT, fontSize: '12px', color: T['text-secondary'], whiteSpace: 'nowrap' }}>{o.patient_uhid}</span>
          </div>
        );
      },
    },
    {
      key: 'medicines', header: 'Medicines',
      render: (r) => {
        const first = r.order.items[0]?.medicine_name || 'Prescription items';
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, maxWidth: '220px' }}>
            <span title={first} style={{ color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{first}</span>
            <span style={{ fontSize: '12px', color: T['text-secondary'], overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {r.order.items.length > 1 ? `+${r.order.items.length - 1} more · ` : ''}{r.order.doctor_name || r.order.order_number}
            </span>
          </div>
        );
      },
    },
    {
      key: 'status', header: 'Status · waiting',
      render: (r) => {
        const s = RX_STATUS[rxStatus(r.order)];
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
            <span style={{ whiteSpace: 'nowrap' }}><HmsStatusPill state={s.state} label={s.label} /></span>
            <span style={{ fontSize: '12px', color: T['text-secondary'], whiteSpace: 'nowrap' }}>
              {PAYMENT_LABEL[r.order.payment_status] || r.order.payment_status} · <span style={{ fontFamily: MONO_FONT }} title="Waiting since the prescription arrived">{rxWait(r.order.created_at, now)}</span>
            </span>
          </div>
        );
      },
    },
  ];

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(520px, 1.2fr)', gap: '16px', alignItems: 'start', width: '100%', minWidth: 0 }}>
      <section aria-label="Prescription queue" style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
        <HmsCountChips
          label="Prescription stage"
          value={rxChip}
          onChange={(k) => setRxChip(k as RxChip)}
          items={RX_CHIPS.map((c) => ({ key: c, label: RX_CHIP_LABEL[c], count: queueLoading && !queue.length ? null : queue.filter((o) => rxInChip(c, o, today)).length, state: CHIP_STATE[c] }))}
        />
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 0 }}>
            <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: T['text-muted'] }} />
            <input
              id="rx-queue-search"
              data-hms-search
              aria-label="Search patient, UHID or medicine"
              value={qSearch}
              onChange={(e) => setQSearch(e.target.value)}
              placeholder="Search patient, UHID or medicine"
              style={{ ...INPUT, paddingLeft: '36px' }}
            />
          </div>
          <select
            aria-label="More filters"
            value={BASIC_PILLS.includes(queuePill) ? '' : queuePill}
            onChange={(e) => setQueuePill(e.target.value || 'all')}
            style={{ ...INPUT, width: 'auto', flex: '0 0 auto', cursor: 'pointer', fontWeight: BASIC_PILLS.includes(queuePill) ? 400 : 600, background: BASIC_PILLS.includes(queuePill) ? T.surface : T['primary-tint'] }}
          >
            <option value="">More filters</option>
            <option value="verify">Being checked</option>
            <option value="dispensing">Paid, to give</option>
            <option value="partially_dispensed">Partly given</option>
            <option value="stat">STAT only</option>
            <option value="cd">Controlled drugs</option>
            <option value="expired">Not collected (7+ days)</option>
          </select>
        </div>
        <div style={{ maxHeight: 'calc(100vh - 290px)', overflowY: 'auto', minWidth: 0 }}>
          <HmsTable<Row>
            caption="Prescriptions, STAT first, then urgent and routine by waiting time"
            columns={columns}
            rows={rows}
            rowKey={(r) => r.order.id}
            loading={queueLoading && !queue.length}
            selectedKey={activeOrder?.id || null}
            onRowClick={(r) => { if (r.order.id !== activeOrder?.id) handleOpenOrder(r.order); }}
            empty={queue.length === 0 ? 'No prescriptions waiting. New ones appear here automatically.' : `Nothing under "${RX_CHIP_LABEL[rxChip]}".`}
          />
        </div>
        <div style={{ fontSize: '12px', color: T['text-secondary'] }}>
          {inChip.length} prescription{inChip.length === 1 ? '' : 's'} · {statCount} STAT · STAT first, then urgent and routine by waiting time
        </div>
      </section>
      <OpdQueuePanel w={w} />
    </div>
  );
};
