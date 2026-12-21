// Pharmacy · OPD counter · stock lookup, new look (docs/HEALTHRAY_GAP.md section 21, phase P5): level chips (the same bands as
// the old filters), the search box (arrow keys move through the list, as before), a table and a side panel with counter /
// central / total stock, every batch with its expiry pill, and same-generic alternatives. Request transfer sends the same
// request to the central store as before; New OTC sale starts a walk-in sale.
import React from 'react';
import { Boxes, Plus, X } from 'lucide-react';
import { HmsBadge, HmsButton, HmsCountChips, HmsStatusPill, HmsTable, INPUT } from '../../../../components/hms';
import type { HmsColumn } from '../../../../components/hms';
import { T } from '../../../../styles/tokens';
import { pharmacyInventoryService } from '../../../../services/pharmacyInventoryService';
import { isNearExpiry, stockLevel } from '../pharmacyRules';
import type { OpdWorkspace } from './useOpdWorkspace';
import { MONO_FONT, highlightMatch } from './opdShared';
import { ExpiryPill } from './OpdItemsV2';
import { DETAIL, DETAIL_BODY, DETAIL_HEAD, EMPTY, SECTION, SPLIT } from './OpdSalesV2';

type StockRow = { id: string; name: string; code: string; generic?: string; in_stock: number; counter_stock?: number; central_stock?: number; reorder_level: number; status?: string; is_narcotic?: boolean; schedule?: string; is_cold_chain?: boolean; unit_price?: number };
const CHIP_KEYS = [
  { key: 'all', label: 'All' },
  { key: 'low', label: 'Low stock' },
  { key: 'out', label: 'Out of stock' },
  { key: 'exp', label: 'Near expiry' },
] as const;
const CELL: React.CSSProperties = { padding: '8px 10px', borderBottom: `1px solid ${T.divider}`, verticalAlign: 'middle' };
const HEAD: React.CSSProperties = { ...CELL, fontSize: '12px', fontWeight: 700, color: T.label, textTransform: 'uppercase', letterSpacing: '0.04em', background: T['surface-subtle'], textAlign: 'left' };
const NUM: React.CSSProperties = { textAlign: 'right', fontFamily: MONO_FONT, whiteSpace: 'nowrap' };

export const OpdStockV2: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeStockItem, filteredStockItems, handleStockListKey, onSubTabChange, setIsCreatingOtcSale, setSelectedStockId, setStockPill, setStockSearch, setTab, showNotice, stockItems, stockLoading, stockPill, stockSearch, stockView } = w;
  const s = activeStockItem as StockRow | null;
  const items = stockItems as StockRow[];
  // The server filters on the chosen chip, so every count is known only while "All" is chosen.
  const counts: Record<string, number> = {
    all: items.length,
    low: items.filter((x) => x.in_stock > 0 && x.in_stock < x.reorder_level).length,
    out: items.filter((x) => x.in_stock === 0).length,
    exp: items.filter((x) => isNearExpiry(x.status)).length,
  };
  const columns: HmsColumn<StockRow>[] = [
    { key: 'name', header: 'Medicine', render: (r) => (
      <div id={`stock-row-${r.id}`} style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
        <span style={{ fontWeight: 600 }}>{highlightMatch(r.name, stockSearch)}</span>
        <span style={{ fontFamily: MONO_FONT, fontSize: '12px', color: T['text-secondary'] }}>{highlightMatch(r.code, stockSearch)}{r.generic ? ` · ${r.generic}` : ''}</span>
      </div>
    ) },
    { key: 'counter', header: 'Counter', align: 'right', mono: true, render: (r) => r.counter_stock ?? 0 },
    { key: 'total', header: 'Total', align: 'right', mono: true, render: (r) => r.in_stock },
    { key: 'level', header: 'Level', render: (r) => {
      const l = stockLevel(r);
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
          <span style={{ whiteSpace: 'nowrap' }}><HmsStatusPill state={l.state} label={l.label} /></span>
          {isNearExpiry(r.status) && <HmsBadge tone="orange">Near expiry</HmsBadge>}
        </div>
      );
    } },
  ];

  const requestTransfer = async () => {
    if (!s || !stockView) return;
    try {
      const res = await pharmacyInventoryService.createTransfer({
        medicine_id: s.id,
        quantity: s.reorder_level || 50,
        destination: 'OPD Counter 2',
        priority: stockView.counter === 0 ? 'STAT' : 'ROUTINE',
        notes: `OPD counter replenishment for ${s.name}`,
      });
      showNotice(`Transfer request ${res.transfer_number || ''} sent to the central store for ${s.name}.`);
    } catch (err: any) {
      showNotice(`Transfer request for ${s.name} failed: ${err?.response?.data?.error || err?.response?.data?.detail || 'please retry'}.`);
    }
  };

  return (
    <div style={SPLIT}>
      <section aria-label="Counter stock" style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
        <HmsCountChips label="Stock level" value={stockPill} onChange={setStockPill}
          items={CHIP_KEYS.map((c) => ({ key: c.key, label: c.label, count: stockLoading && !items.length ? null : stockPill === 'all' ? counts[c.key] : c.key === stockPill ? filteredStockItems.length : undefined, state: c.key === 'out' ? 'danger' : c.key === 'low' ? 'waiting' : c.key === 'exp' ? 'blocked' : 'neutral' }))} />
        <div style={{ position: 'relative', minWidth: 0 }}>
          <input
            id="pharmacy-stock-search-input"
            data-hms-search
            aria-label="Search medicine, generic or code"
            placeholder="Search medicine, generic or code (arrow keys move through the list)"
            value={stockSearch}
            onChange={(e) => setStockSearch(e.target.value)}
            onKeyDown={(e) => handleStockListKey(e, true)}
            autoFocus
            style={{ ...INPUT, paddingRight: '40px' }}
          />
          {stockSearch && (
            <button type="button" aria-label="Clear search" onClick={() => setStockSearch('')}
              style={{ position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)', width: '32px', height: '32px', border: 'none', background: 'transparent', color: T['text-secondary'], cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        <div onKeyDown={(e) => handleStockListKey(e)} style={{ maxHeight: 'calc(100vh - 290px)', overflowY: 'auto', minWidth: 0 }}>
          <HmsTable<StockRow> caption="Counter stock, from the inventory ledger" columns={columns} rows={filteredStockItems as StockRow[]} rowKey={(r) => r.id}
            loading={stockLoading && !items.length} selectedKey={s?.id || null} onRowClick={(r) => setSelectedStockId(r.id)} empty="No medicine matches this search or filter." />
        </div>
        <div style={{ fontSize: '12px', color: T['text-secondary'] }}>{filteredStockItems.length} medicine{filteredStockItems.length === 1 ? '' : 's'} · totals exclude expired and quarantined batches</div>
      </section>

      <aside aria-label="Medicine stock" data-hms-detail style={DETAIL}>
        {!s || !stockView ? <div style={EMPTY}>{stockLoading ? 'Loading stock…' : 'Select a medicine to see its counter and central-store stock.'}</div> : (
          <>
            <div style={DETAIL_HEAD}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h2 aria-live="polite" style={{ fontSize: '18px', fontWeight: 700, color: T.text, margin: 0 }}>{s.name}</h2>
                  <div style={{ fontSize: '13px', color: T['text-secondary'], marginTop: '2px' }}>
                    <span style={{ fontFamily: MONO_FONT }}>{s.code}</span>{s.generic ? ` · ${s.generic}` : ''}
                  </div>
                </div>
                <span style={{ whiteSpace: 'nowrap' }}><HmsStatusPill state={stockLevel(s).state} label={stockLevel(s).label} /></span>
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <HmsBadge tone="dark">{s.is_narcotic ? 'Schedule X' : `Schedule ${s.schedule || 'H'}`}</HmsBadge>
                {s.is_cold_chain && <HmsBadge tone="blue">Cold chain 2–8 °C</HmsBadge>}
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <HmsButton size="sm" icon={Boxes} onClick={requestTransfer}>Request transfer to counter</HmsButton>
                <HmsButton size="sm" variant="primary" icon={Plus} onClick={() => { setIsCreatingOtcSale(true); if (onSubTabChange) onSubTabChange('otc'); else setTab('otc'); }}>New OTC sale</HmsButton>
              </div>
            </div>
            <div style={DETAIL_BODY}>
              <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '12px', margin: 0 }}>
                {([
                  ['On the counter', stockView.counter, stockView.counter === 0 ? 'var(--st-danger-text)' : T.text],
                  ['Central store', stockView.central, T.text],
                  ['Total sellable', stockView.total, stockView.total === 0 ? 'var(--st-danger-text)' : stockView.total < s.reorder_level ? 'var(--st-waiting-text)' : 'var(--st-done-text)'],
                  ['Reorder at', s.reorder_level, T.text],
                ] as [string, number, string][]).map(([k, v, color]) => (
                  <div key={k} style={{ minWidth: 0 }}>
                    <dt style={{ fontSize: '12px', color: T['text-secondary'] }}>{k}</dt>
                    <dd style={{ margin: '2px 0 0', fontSize: '18px', fontWeight: 700, fontFamily: MONO_FONT, color }}>{v}</dd>
                  </div>
                ))}
              </dl>

              <div style={SECTION}>Batches, first to expire first</div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px', color: T.text }}>
                <caption style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Batches by location</caption>
                <thead>
                  <tr>
                    <th scope="col" style={HEAD}>Batch</th>
                    <th scope="col" style={HEAD}>Where</th>
                    <th scope="col" style={HEAD}>Expiry</th>
                    <th scope="col" style={{ ...HEAD, textAlign: 'right' }}>Qty</th>
                    <th scope="col" style={{ ...HEAD, textAlign: 'right' }}>MRP</th>
                  </tr>
                </thead>
                <tbody>
                  {stockView.batches.length === 0 ? (
                    <tr><td colSpan={5} style={{ ...CELL, color: T['text-secondary'] }}>No sellable batches: every batch is expired, quarantined or used up.</td></tr>
                  ) : stockView.batches.map((b: any, i: number) => {
                    const qty = b.available_quantity ?? 0;
                    return (
                      <tr key={b.id || i}>
                        <td style={{ ...CELL, fontFamily: MONO_FONT, fontSize: '12px' }}>
                          {b.batch_number}
                          {b.id === stockView.dispenseNextId && <div style={{ marginTop: '4px' }}><HmsBadge tone="green">Give next</HmsBadge></div>}
                        </td>
                        <td style={CELL} title={b.storage_location || undefined}>
                          <span style={{ fontWeight: 600 }}>{b.is_counter_stock ? 'Counter' : 'Central store'}</span>
                          {b.storage_location ? <div style={{ fontSize: '12px', color: T['text-secondary'] }}>{b.storage_location}</div> : null}
                        </td>
                        <td style={{ ...CELL, whiteSpace: 'nowrap' }}><ExpiryPill expiry={b.expiry_date || null} /></td>
                        <td style={{ ...CELL, ...NUM, fontWeight: 700, color: qty === 0 ? 'var(--st-danger-text)' : T.text }}>{qty}</td>
                        <td style={{ ...CELL, ...NUM }}>₹{Number(b.mrp_price ?? s.unit_price ?? 0).toFixed(2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div style={{ fontSize: '13px', color: T['text-secondary'] }}>
                Counter <strong style={{ color: T.text }}>{stockView.counter}</strong> + central store <strong style={{ color: T.text }}>{stockView.central}</strong> = total sellable <strong style={{ color: T.text }}>{stockView.total}</strong>
                {stockView.batchTotal !== stockView.total && (
                  <div role="alert" style={{ color: 'var(--st-waiting-text)', fontWeight: 600, marginTop: '4px' }}>
                    The batches add up to {stockView.batchTotal}, not {stockView.total}. Refresh, or report it to Inventory.
                  </div>
                )}
              </div>

              <div style={SECTION}>Same generic, other brands</div>
              {stockView.sameGeneric.length > 0 ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
                  {stockView.sameGeneric.slice(0, 4).map((alt: any) => {
                    const shown = filteredStockItems.some((x) => x.id === alt.id);
                    return (
                      <button key={alt.id} type="button" onClick={() => setSelectedStockId(alt.id)} disabled={!shown}
                        title={shown ? 'Show this medicine' : 'Hidden by the current search or filter'}
                        style={{ textAlign: 'left', background: T.surface, border: `1px solid ${T['border-card']}`, borderRadius: T['r-md'], padding: '10px 12px', cursor: shown ? 'pointer' : 'not-allowed', fontFamily: 'inherit', opacity: shown ? 1 : 0.6, minHeight: '44px' }}>
                        <div style={{ fontSize: '14px', fontWeight: 600, color: T.text }}>{alt.name}</div>
                        <div style={{ fontSize: '12px', color: T['text-secondary'], fontFamily: MONO_FONT }}>{alt.code}</div>
                        <div style={{ fontSize: '12px', fontWeight: 600, marginTop: '4px', color: (alt.counter_stock ?? 0) > 0 ? 'var(--st-done-text)' : 'var(--st-waiting-text)' }}>
                          Counter {alt.counter_stock ?? 0} · total {alt.in_stock}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div style={{ fontSize: '13px', color: T['text-secondary'] }}>
                  {s.generic ? `No other ${s.generic} products in this stock list.` : 'Generic name not recorded for this medicine.'}
                </div>
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
};
