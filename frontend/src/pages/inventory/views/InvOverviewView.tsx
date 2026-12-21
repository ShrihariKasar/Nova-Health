// Inventory dashboard: what needs someone today, stock value by location, and whether the ledger agrees with itself.
import React from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { HMS, PANEL, HmsBadge, HmsSection, HmsRow, HmsNotice } from '../../../components/hms';
import { useCurrency } from '../../../config/currency';
import type { InventoryData } from '../useInventoryData';
import { locName, qty } from '../invFormat';

interface Tile { key: string; label: string; value: number | null; note: string; tab: string; filter?: string; urgent?: boolean }

export const InvOverviewView: React.FC<{
  data: InventoryData; loading: boolean; onNavigate: (tab: string, filter?: string) => void;
  /** new look (section 22, I2): false hides the six "Open" tiles; their work is in the attention chip and the counts */
  tiles?: boolean;
}> = ({
  data,
  loading,
  onNavigate,
  tiles: showTiles = true,
}) => {
  const { format: money } = useCurrency();
  const k = data.kpis;
  const tiles: Tile[] = [
    { key: 'counts', label: 'Opening counts to approve', value: k ? k.openingCountsPending : null, note: 'Lab stock joins the ledger only when its admin approves a real count', tab: 'counts', filter: 'PENDING', urgent: !!k?.openingCountsPending },
    { key: 'grn', label: 'Deliveries to inspect', value: k ? k.deliveriesDue.receiptsToInspect : null, note: 'Goods receipts waiting for inspection and posting', tab: 'receipts', filter: 'Pending QC', urgent: !!k?.deliveriesDue.receiptsToInspect },
    { key: 'req', label: 'Requisitions waiting', value: k ? k.requisitionsWaiting.approval + k.requisitionsWaiting.toSend : null, note: k ? `${k.requisitionsWaiting.approval} to approve · ${k.requisitionsWaiting.toSend} to send` : 'Loading…', tab: 'requisitions', filter: 'SUBMITTED' },
    { key: 'transit', label: 'In transit', value: k ? k.inTransit : null, note: k ? `${k.differencesOpen} short receipt${k.differencesOpen === 1 ? '' : 's'} open` : 'Loading…', tab: 'transfers', filter: 'IN_TRANSIT', urgent: !!k?.differencesOpen },
    { key: 'exc', label: 'Emergency purchases to approve', value: k ? k.exceptionsWaiting : null, note: 'Bought first, approved after the event', tab: 'exceptions', urgent: !!k?.exceptionsWaiting },
    { key: 'low', label: 'Below reorder level', value: k ? k.belowReorder.count : null, note: k ? `${k.belowReorder.outOfStock} out of stock` : 'Loading…', tab: 'stock', filter: 'low' },
  ];
  const agreement = data.reports?.ledgerAgreement;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {showTiles && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '16px' }}>
        {tiles.map((t) => (
          <div
            key={t.key}
            role="button"
            tabIndex={0}
            title={`Open ${t.label.toLowerCase()}`}
            onClick={() => onNavigate(t.tab, t.filter)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onNavigate(t.tab, t.filter);
              }
            }}
            className="hms-kpi"
            style={{ ...PANEL, padding: '18px 20px', cursor: 'pointer', border: t.urgent ? '1.5px solid #FECACA' : PANEL.border }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '14px', fontWeight: 600, color: t.urgent ? '#B91C1C' : '#4B5563' }}>{t.label}</span>
              {t.value !== null && <HmsBadge tone={t.value ? (t.urgent ? 'red' : 'amber') : 'green'}>{t.value ? 'ACTION' : 'CLEAR'}</HmsBadge>}
            </div>
            <div style={{ fontSize: '28px', fontWeight: 700, color: HMS.text, margin: '8px 0 4px' }}>{t.value === null ? '—' : t.value}</div>
            <div style={{ fontSize: '12px', color: '#94A3B8' }}>{t.value === null && !loading ? 'Unavailable' : t.note}</div>
          </div>
        ))}
      </div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)', gap: '16px', alignItems: 'start' }}>
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="Stock value by location">
            {!data.reports ? (
              <HmsRow label={loading ? 'Loading…' : 'Unavailable'} last />
            ) : data.reports.valueByLocation.length === 0 ? (
              <HmsRow label="No stock in any location yet" last />
            ) : (
              data.reports.valueByLocation.map((r, i, arr) => (
                <HmsRow key={r.location} label={locName(data.locations, r.location)} hint={`${qty(r.units)} units`} value={money(Number(r.value))} last={i === arr.length - 1} />
              ))
            )}
          </HmsSection>
          <div style={{ fontSize: '12px', color: '#94A3B8', marginTop: '8px' }}>Value = quantity × each batch's actual cost. Lab items opened from old records have cost 0 (not known) until real receipts arrive.</div>
        </div>
        <div style={{ ...PANEL, padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <HmsSection title="Ledger agreement (end-of-day check)">
            {!agreement ? (
              <HmsRow label={loading ? 'Loading…' : 'Unavailable'} last />
            ) : agreement.ok ? (
              <HmsRow label={<span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#15803D' }}><CheckCircle2 size={16} /> Every balance = opening + movements</span>} hint={`${agreement.balances} balances checked`} last />
            ) : (
              agreement.problems.slice(0, 6).map((p, i, arr) => (
                <HmsRow key={p} label={<span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#DC2626' }}><AlertTriangle size={16} /> {p}</span>} last={i === arr.length - 1} />
              ))
            )}
          </HmsSection>
          {k && k.expiring30.expiredBatches > 0 && (
            <HmsNotice tone="amber">{k.expiring30.expiredBatches} batch{k.expiring30.expiredBatches === 1 ? ' is' : 'es are'} past expiry and still holding stock: write off or return them from Batches & expiry.</HmsNotice>
          )}
        </div>
      </div>
    </div>
  );
};
