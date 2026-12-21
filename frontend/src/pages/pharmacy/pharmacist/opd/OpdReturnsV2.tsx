// Pharmacy · OPD counter · returns & refunds, new look (docs/HEALTHRAY_GAP.md section 21, phase P5): status chips (the same
// server filter as the old pills), search, a table and a side panel with every returned medicine, the inspection checklist
// and the same actions: pass & restock, quarantine, refund, reject. New return opens the same form as before.
import React from 'react';
import { CircleX, Plus } from 'lucide-react';
import { HmsBadge, HmsButton, HmsCountChips, HmsStatusPill, HmsTable } from '../../../../components/hms';
import type { HmsColumn } from '../../../../components/hms';
import { T } from '../../../../styles/tokens';
import type { ReturnRecord } from '../../../../services/pharmacyOpdService';
import { OPD_RETURN_CHIPS, opdReturnStatus } from '../pharmacyRules';
import type { OpdWorkspace } from './useOpdWorkspace';
import { formatINR, MONO_FONT } from './opdShared';
import { DETAIL, DETAIL_BODY, DETAIL_HEAD, EMPTY, FILL_COLUMN, FILL_LIST, Facts, SECTION, SPLIT, SearchBox } from './OpdSalesV2';

const CHECKS = [
  { key: 'sealed', label: 'Pack sealed and unopened' },
  { key: 'batch_matches', label: 'Batch number matches the dispense record' },
  { key: 'expiry_ok', label: 'Expiry date more than 3 months away' },
  { key: 'storage_ok', label: 'Stored at the right temperature' },
];
const CELL: React.CSSProperties = { padding: '8px 10px', borderBottom: `1px solid ${T.divider}`, verticalAlign: 'top' };
const HEAD: React.CSSProperties = { ...CELL, fontSize: '12px', fontWeight: 700, color: T.label, textTransform: 'uppercase', letterSpacing: '0.04em', background: T['surface-subtle'], textAlign: 'left' };
const NUM: React.CSSProperties = { textAlign: 'right', fontFamily: MONO_FONT, whiteSpace: 'nowrap' };

export const OpdReturnsV2: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const {
    activeReturn, handleInspectReturnConfirm, handleProcessRefundConfirm, handleRejectReturnConfirm, retInspectChecks, returnPill,
    returnSearch, returnsList, returnsLoading, selectedReturnId, setNewReturnOpen, setRetInspectChecks, setReturnPill, setReturnSearch, setSelectedReturnId,
  } = w;
  const columns: HmsColumn<ReturnRecord>[] = [
    { key: 'patient', header: 'Patient', render: (r) => (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
        <span style={{ fontWeight: 600 }}>{r.patient_name || r.customer_name}</span>
        <span style={{ fontFamily: MONO_FONT, fontSize: '12px', color: T['text-secondary'], whiteSpace: 'nowrap' }}>{r.return_number}</span>
      </div>
    ) },
    { key: 'items', header: 'Medicines · refund', render: (r) => (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
        <div title={(r.items || []).map((i) => `${i.medicine_name} × ${i.quantity_returned}`).join(', ')} style={{ color: T.text, maxWidth: '190px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.items?.length ? `${r.items[0].medicine_name} × ${r.items[0].quantity_returned}${r.items.length > 1 ? ` +${r.items.length - 1} more` : ''}` : '—'}</div>
        <span style={{ fontFamily: MONO_FONT, fontSize: '12px', color: T['text-secondary'] }}>{formatINR(Number(r.total_refund_amount || 0))}</span>
      </div>
    ) },
    { key: 'status', header: 'Status', render: (r) => { const s = opdReturnStatus(r.status); return <span style={{ whiteSpace: 'nowrap' }}><HmsStatusPill state={s.state} label={s.label} /></span>; } },
  ];
  // The server filters on the chosen chip, so every count is known only while "All" is chosen.
  const count = (k: string) => (returnPill === 'all' ? (k === 'all' ? returnsList.length : returnsList.filter((r) => r.status === k).length) : k === returnPill ? returnsList.length : undefined);
  const firstLoad = returnsLoading && !returnsList.length;
  const r = activeReturn;
  const canInspect = r?.status === 'Requested' && !r.non_returnable_note;

  return (
    <div style={SPLIT}>
      <section aria-label="Returns and refunds" style={FILL_COLUMN}>
        <HmsCountChips label="Return status" value={returnPill} onChange={setReturnPill}
          items={OPD_RETURN_CHIPS.map((c) => ({ key: c.key, label: c.label, count: firstLoad ? null : count(c.key), state: c.key === 'all' ? 'neutral' : opdReturnStatus(c.key).state }))} />
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <SearchBox id="opd-returns-search" label="Search patient or return number" value={returnSearch} onChange={setReturnSearch} />
          <HmsButton icon={Plus} onClick={() => setNewReturnOpen(true)}>New return</HmsButton>
        </div>
        <div style={FILL_LIST}>
          <HmsTable<ReturnRecord> caption="Medicine returns" columns={columns} rows={returnsList} rowKey={(x) => x.id} loading={firstLoad}
            selectedKey={selectedReturnId || r?.id || null} onRowClick={(x) => setSelectedReturnId(x.id)} empty="No returns under this filter." />
        </div>
        <div style={{ fontSize: '12px', color: T['text-secondary'] }}>{returnsList.length} return{returnsList.length === 1 ? '' : 's'} · inspect, restock or quarantine, then refund</div>
      </section>

      <aside aria-label="Return" data-hms-detail style={DETAIL}>
        {!r ? <div style={EMPTY}>No returns yet. Press New return to take one back.</div> : (
          <>
            <div style={DETAIL_HEAD}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h2 style={{ fontSize: '18px', fontWeight: 700, color: T.text, margin: 0 }}>{r.patient_name || r.customer_name}</h2>
                  <div style={{ fontSize: '13px', color: T['text-secondary'], marginTop: '2px' }}>
                    <span style={{ fontFamily: MONO_FONT }}>{r.return_number}</span>{r.original_reference ? <> · from <span style={{ fontFamily: MONO_FONT }}>{r.original_reference}</span></> : null}{r.patient_uhid ? <> · <span style={{ fontFamily: MONO_FONT }}>{r.patient_uhid}</span></> : null}
                  </div>
                </div>
                <span style={{ whiteSpace: 'nowrap' }}><HmsStatusPill state={opdReturnStatus(r.status).state} label={opdReturnStatus(r.status).label} /></span>
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                {r.disposition && <HmsBadge tone={r.disposition === 'quarantine' ? 'amber' : 'green'}>{r.disposition === 'quarantine' ? 'Quarantined' : 'Restocked'}</HmsBadge>}
                <HmsBadge tone="blue">Refund posts to Billing</HmsBadge>
              </div>
            </div>
            <div style={DETAIL_BODY}>
              {r.non_returnable_note && (
                <div role="alert" style={{ display: 'flex', gap: '10px', padding: '12px 14px', borderRadius: T['r-md'], background: 'var(--st-danger-bg)', border: '1px solid var(--st-danger-border)' }}>
                  <CircleX size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px', color: 'var(--st-danger-text)' }} />
                  <div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--st-danger-text)' }}>This medicine cannot be returned</div>
                    <div style={{ fontSize: '13px', color: T.text, marginTop: '2px' }}>{r.non_returnable_note}</div>
                  </div>
                </div>
              )}
              <div style={SECTION}>Returned medicines ({r.items.length})</div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px', color: T.text }}>
                <caption style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Returned medicines</caption>
                <thead>
                  <tr>
                    <th scope="col" style={HEAD}>Medicine</th>
                    <th scope="col" style={HEAD}>Batch</th>
                    <th scope="col" style={{ ...HEAD, textAlign: 'right' }}>Qty</th>
                    <th scope="col" style={{ ...HEAD, textAlign: 'right' }}>Refund / unit</th>
                    <th scope="col" style={{ ...HEAD, textAlign: 'right' }}>Refund</th>
                  </tr>
                </thead>
                <tbody>
                  {r.items.length === 0 ? (
                    <tr><td colSpan={5} style={{ ...CELL, color: T['text-secondary'] }}>No medicine lines recorded.</td></tr>
                  ) : r.items.map((it) => (
                    <tr key={it.id}>
                      <td style={CELL}><span style={{ fontWeight: 600 }}>{it.medicine_name}</span>{it.action_notes ? <div style={{ fontSize: '12px', color: T['text-secondary'] }}>{it.action_notes}</div> : null}</td>
                      <td style={{ ...CELL, fontFamily: MONO_FONT, fontSize: '12px', color: T['text-secondary'] }}>{it.batch_number || '—'}</td>
                      <td style={{ ...CELL, ...NUM }}>{it.quantity_returned}</td>
                      <td style={{ ...CELL, ...NUM }}>{formatINR(Number(it.refund_unit_price || 0))}</td>
                      <td style={{ ...CELL, ...NUM, fontWeight: 600 }}>{formatINR(Number(it.line_refund_total || 0))}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4} style={{ ...CELL, borderBottom: 'none', fontWeight: 700 }}>Refund due</td>
                    <td style={{ ...CELL, ...NUM, borderBottom: 'none', fontWeight: 700 }}>{formatINR(Number(r.total_refund_amount || 0))}</td>
                  </tr>
                </tfoot>
              </table>
              <Facts rows={[
                ['Reason', r.reason || '—'],
                ['Refund to', r.refund_route || '—'],
                ...(r.rejection_reason ? [['Rejected because', r.rejection_reason] as [string, React.ReactNode]] : []),
                ...(r.processed_by_name ? [['Handled by', r.processed_by_name] as [string, React.ReactNode]] : []),
              ]} />

              {canInspect && (
                <fieldset style={{ border: `1px solid ${T['border-card']}`, borderRadius: T['r-md'], padding: '12px 14px', margin: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <legend style={{ ...SECTION, padding: '0 4px' }}>Inspection</legend>
                  {CHECKS.map((c) => (
                    <label key={c.key} style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '32px', fontSize: '14px', color: T.text, cursor: 'pointer' }}>
                      <input type="checkbox" checked={!!retInspectChecks[c.key]} onChange={() => setRetInspectChecks({ ...retInspectChecks, [c.key]: !retInspectChecks[c.key] })} style={{ width: '18px', height: '18px' }} />
                      {c.label}
                    </label>
                  ))}
                </fieldset>
              )}
              {r.status === 'Inspected' && (
                <div style={{ padding: '12px 14px', borderRadius: T['r-md'], background: 'var(--st-checkout-bg)', border: '1px solid var(--st-checkout-border)', fontSize: '14px', color: T.text }}>
                  Inspection passed ({r.disposition === 'quarantine' ? 'quarantined' : 'restocked'}). The refund posts a reversal to Billing via {r.refund_route || 'the original payment'}.
                </div>
              )}

              {(canInspect || r.status === 'Inspected' || (r.non_returnable_note && r.status !== 'Rejected')) && (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end', paddingTop: '4px' }}>
                  {canInspect && (
                    <>
                      <HmsButton variant="danger" onClick={() => handleInspectReturnConfirm('quarantine')}>Quarantine / dispose</HmsButton>
                      <HmsButton variant="primary" onClick={() => handleInspectReturnConfirm('restock')}>Pass and restock</HmsButton>
                    </>
                  )}
                  {r.status === 'Inspected' && (
                    <HmsButton variant="primary" onClick={handleProcessRefundConfirm}>Refund {formatINR(Number(r.total_refund_amount || 0))}</HmsButton>
                  )}
                  {r.non_returnable_note && r.status !== 'Rejected' && (
                    <HmsButton variant="danger" onClick={handleRejectReturnConfirm}>Reject return</HmsButton>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
};
