// Pharmacy · OPD counter · medicine rows, new look (docs/HEALTHRAY_GAP.md section 21, phase P3). One table per step:
// the Check step lists each medicine with its batch, an expiry pill (red expired, amber within 90 days, green), the real
// stock and the "give now" quantity; the Pick step ticks each pack picked. Every control of the old rows stays: partial
// selection, Give another brand, quantity − / +, the selected total. Batch, expiry and stock come from the server only:
// when there is none the row says so (the old rows filled in a made-up batch and always said "In stock").
import React from 'react';
import { HmsBadge, HmsStatusPill } from '../../../../components/hms';
import { T } from '../../../../styles/tokens';
import type { QueueOrderItem } from '../../../../services/pharmacyOpdService';
import { SubstituteBrandModal } from '../SubstituteBrandModal';
import { expiryLabel, expiryState, localDay, stockState } from '../pharmacyRules';
import type { OpdWorkspace } from './useOpdWorkspace';
import { MONO_FONT, formatINR } from './opdShared';

const batchOf = (it: QueueOrderItem) => it.batch_number || it.suggested_fefo_batch?.batch_number || '';
const expiryOf = (it: QueueOrderItem) => it.expiry_date || it.suggested_fefo_batch?.expiry_date || null;

export const ExpiryPill: React.FC<{ expiry: string | null }> = ({ expiry }) => {
  const s = expiryState(expiry, localDay(new Date().toISOString()));
  const d = expiryLabel(expiry);
  if (s === 'none') return <HmsStatusPill state="neutral" label="No expiry date" dot={false} />;
  if (s === 'expired') return <HmsStatusPill state="danger" label={`Expired ${d}`} />;
  if (s === 'soon') return <span title="Expires within 90 days"><HmsStatusPill state="waiting" label={`Exp ${d} (soon)`} /></span>;
  return <HmsStatusPill state="done" label={`Exp ${d}`} />;
};

export const StockPill: React.FC<{ available?: number | null; needed: number }> = ({ available, needed }) => {
  const s = stockState(available, needed);
  if (!s) return null;
  return <HmsStatusPill state={s.state === 'out' ? 'danger' : s.state === 'low' ? 'waiting' : 'done'} label={s.label} />;
};

const BatchCell: React.FC<{ it: QueueOrderItem }> = ({ it }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
    <span style={{ fontFamily: MONO_FONT, fontSize: '12px', color: batchOf(it) ? T.text : T['text-muted'] }}>{batchOf(it) || 'No batch'}</span>
    <span style={{ whiteSpace: 'nowrap' }}><ExpiryPill expiry={expiryOf(it)} /></span>
  </div>
);

const TH: React.CSSProperties = { textAlign: 'left', padding: '8px 10px', fontSize: '12px', fontWeight: 700, color: T.label, textTransform: 'uppercase', letterSpacing: '0.04em', borderBottom: `1px solid ${T['border-card']}`, background: T['surface-subtle'], whiteSpace: 'nowrap' };
const TD: React.CSSProperties = { padding: '10px', borderBottom: `1px solid ${T.divider}`, verticalAlign: 'top' };
const STEP_BTN: React.CSSProperties = { width: '40px', height: '40px', border: '1px solid var(--border-field)', borderRadius: T['r-control'], background: T.surface, fontSize: '20px', fontWeight: 600, color: T.text, cursor: 'pointer' };
const SECTION: React.CSSProperties = { fontSize: '12px', fontWeight: 700, letterSpacing: '0.06em', color: T['text-secondary'], textTransform: 'uppercase' };

/** Check step: the prescribed medicines. */
export const OpdRxItemsV2: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeOrder, billableItems, billableTotal, handleToggleDispenseItem, loadQueue, owedOf, prescriptionOutcome, qtyOf, selectedDispenseItems, setQty, setSubstituting, substituting } = w;
  const partial = prescriptionOutcome === 'PARTIAL_PURCHASE';
  const buying = partial || prescriptionOutcome === 'FULL_PURCHASE';
  const items = activeOrder.items || [];
  return (
    <section aria-label="Prescribed medicines" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <h3 style={{ ...SECTION, margin: 0 }}>Medicines · batch · expiry · stock</h3>
        {partial && <HmsBadge tone="amber">{billableItems.length} of {items.length} selected</HmsBadge>}
      </div>
      {partial && <div style={{ fontSize: '13px', color: T['text-secondary'] }}>Tick the medicines given now. The others stay for a later collection.</div>}
      {substituting && activeOrder && (
        <SubstituteBrandModal orderId={activeOrder.id} itemId={substituting.id} itemName={substituting.name}
          onClose={() => setSubstituting(null)} onDone={() => void loadQueue()} />
      )}
      <div style={{ border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], overflow: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px', color: T.text }}>
          <caption style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Prescribed medicines with batch, expiry and stock</caption>
          <thead>
            <tr>
              {partial && <th scope="col" style={{ ...TH, width: '36px' }}><span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Give now</span></th>}
              <th scope="col" style={TH}>Medicine</th>
              <th scope="col" style={TH}>Batch · expiry</th>
              <th scope="col" style={TH}>Stock</th>
              <th scope="col" style={{ ...TH, textAlign: 'right' }}>Give now</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => {
              const on = selectedDispenseItems[it.id] !== false;
              return (
                <tr key={it.id} onClick={() => { if (partial) handleToggleDispenseItem(it.id); }}
                  style={{ cursor: partial ? 'pointer' : 'default', opacity: partial && !on ? 0.6 : 1, background: partial && on ? T['selected-bg'] : undefined }}>
                  {partial && (
                    <td style={TD}>
                      <input type="checkbox" checked={on} aria-label={`Give ${it.medicine_name} now`} onClick={(e) => e.stopPropagation()} onChange={() => handleToggleDispenseItem(it.id)} style={{ width: '18px', height: '18px', cursor: 'pointer' }} />
                    </td>
                  )}
                  <td style={TD}>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 600 }}>{it.medicine_name}</span>
                      {it.is_narcotic && <HmsBadge tone="dark">CD</HmsBadge>}
                      {it.is_cold_chain && <HmsBadge tone="blue">Cold chain</HmsBadge>}
                      {it.has_allergy_conflict && <HmsBadge tone="red">Allergy</HmsBadge>}
                    </div>
                    <div style={{ fontSize: '13px', color: T['text-secondary'], marginTop: '2px' }}>{it.dosage_instruction} · × {it.prescribed_quantity}</div>
                    {it.substitution_note && <div style={{ fontSize: '13px', color: T['primary-strong'], marginTop: '2px' }}>{it.substitution_note}</div>}
                    {!it.is_dispensed && (
                      <button type="button" onClick={(e) => { e.stopPropagation(); setSubstituting({ id: it.id, name: it.medicine_name }); }}
                        style={{ marginTop: '4px', border: 'none', background: 'none', padding: 0, color: T.primary, fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                        Give another brand
                      </button>
                    )}
                  </td>
                  <td style={TD}><BatchCell it={it} /></td>
                  <td style={TD}><StockPill available={it.total_available_stock} needed={owedOf(it)} /></td>
                  <td style={{ ...TD, textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                    {buying && on && owedOf(it) > 0 ? (
                      <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <button type="button" aria-label={`Give one less ${it.medicine_name}`} disabled={qtyOf(it) <= 1} onClick={() => setQty(it, qtyOf(it) - 1)}
                            style={{ ...STEP_BTN, cursor: qtyOf(it) <= 1 ? 'not-allowed' : 'pointer', opacity: qtyOf(it) <= 1 ? 0.4 : 1 }}>−</button>
                          <input type="number" min={1} max={owedOf(it)} value={qtyOf(it)} aria-label={`Quantity of ${it.medicine_name} to give now`}
                            onChange={(e) => setQty(it, Number(e.target.value))} onFocus={(e) => e.target.select()}
                            style={{ width: '64px', height: '40px', border: '1px solid var(--border-field)', borderRadius: T['r-control'], padding: '0 6px', fontSize: '16px', fontWeight: 700, textAlign: 'center', color: T.text, background: T.surface }} />
                          <button type="button" aria-label={`Give one more ${it.medicine_name}`} disabled={qtyOf(it) >= owedOf(it)} onClick={() => setQty(it, qtyOf(it) + 1)}
                            style={{ ...STEP_BTN, cursor: qtyOf(it) >= owedOf(it) ? 'not-allowed' : 'pointer', opacity: qtyOf(it) >= owedOf(it) ? 0.4 : 1 }}>+</button>
                        </div>
                        <span style={{ fontSize: '12px', color: T['text-secondary'], whiteSpace: 'nowrap' }}>of {owedOf(it)} · {formatINR(Number(it.unit_price || 0) * qtyOf(it))}</span>
                      </div>
                    ) : (
                      <span style={{ fontSize: '13px', color: T['text-muted'] }}>{partial && !on ? 'Later collection' : owedOf(it) === 0 ? 'Given' : '—'}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {partial && (
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', padding: '8px 10px', background: T['surface-subtle'], borderRadius: T['r-md'] }}>
          <span style={{ color: T['text-secondary'] }}>Selected to give now</span>
          <strong style={{ fontFamily: MONO_FONT }}>{formatINR(billableTotal)}</strong>
        </div>
      )}
    </section>
  );
};

/** Pick step: tick each pack as it is picked from the shelf (first-expiring batch first). */
export const OpdPickItemsV2: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { billableItems, pickedLines, qtyOf, setPickedLines } = w;
  return (
    <div role="group" aria-label="Medicines to pick" style={{ border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], overflow: 'hidden' }}>
      {billableItems.map((it, i) => {
        const picked = !!pickedLines[it.id];
        return (
          <label key={it.id} style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', padding: '12px', cursor: 'pointer', borderTop: i ? `1px solid ${T.divider}` : 'none', background: picked ? T['selected-bg'] : T.surface }}>
            <input type="checkbox" checked={picked} onChange={() => setPickedLines({ ...pickedLines, [it.id]: !picked })} style={{ width: '18px', height: '18px', marginTop: '2px', cursor: 'pointer' }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, color: T.text }}>
                {it.medicine_name} × {qtyOf(it)}{qtyOf(it) !== it.prescribed_quantity ? <span style={{ fontWeight: 400, color: T['text-secondary'] }}> (prescribed {it.prescribed_quantity})</span> : null}
              </div>
              <div style={{ fontSize: '13px', color: T['text-secondary'], marginTop: '2px' }}>{it.dosage_instruction}</div>
            </div>
            <BatchCell it={it} />
          </label>
        );
      })}
    </div>
  );
};
