// Pharmacy · OPD counter · OTC sales and completed today, new look (docs/HEALTHRAY_GAP.md section 21, phase P5): payment chips,
// search, a table and a side panel with the sale or prescription, its medicines and totals. Print bill prints the real bill
// (the same A5 bill as the dispense pop-up, P3); Start a return opens the return form on Returns & refunds, as before.
// Only what the records hold is shown: no made-up batch, payment reference, counter or clinical checklist.
import React from 'react';
import { Plus, Printer, RotateCcw, Search } from 'lucide-react';
import { HmsBadge, HmsButton, HmsCountChips, HmsStatusPill, HmsTable, INPUT, PANEL } from '../../../../components/hms';
import type { HmsColumn } from '../../../../components/hms';
import { T } from '../../../../styles/tokens';
import { brandName } from '../../../../components/onboarding/useHospitalBrand';
import type { CompletedItem, OTCSale } from '../../../../services/pharmacyOpdService';
import { COMP_CHIPS, OTC_MODE_CHIPS, compInChip, completedBillLines, otcBillLines, otcInMode } from '../pharmacyRules';
import { printPharmacyBill } from '../pharmacyBill';
import type { OpdWorkspace } from './useOpdWorkspace';
import { formatINR, MONO_FONT } from './opdShared';

export const SPLIT: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(520px, 1.2fr)', gap: '16px', alignItems: 'start', width: '100%', minWidth: 0 };
// a list page with no tab row above it: the column is capped at the screen and only the list scrolls (chips may wrap)
export const FILL_COLUMN: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0, maxHeight: 'calc(100vh - 92px)' };
export const FILL_LIST: React.CSSProperties = { flex: '0 1 auto', minHeight: 0, overflowY: 'auto', minWidth: 0 };
export const DETAIL: React.CSSProperties ={ ...PANEL, width: '100%', minWidth: 0, boxSizing: 'border-box', position: 'sticky', top: '16px', maxHeight: 'calc(100vh - 150px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' };
export const DETAIL_HEAD: React.CSSProperties = { padding: '16px 20px', borderBottom: `1px solid ${T['border-card']}`, display: 'flex', flexDirection: 'column', gap: '10px', flexShrink: 0 };
export const DETAIL_BODY: React.CSSProperties = { flex: 1, overflowY: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '14px' };
export const SECTION: React.CSSProperties = { fontSize: '12px', fontWeight: 700, color: T.label, letterSpacing: '0.04em', textTransform: 'uppercase' };
export const EMPTY: React.CSSProperties = { padding: '48px 24px', textAlign: 'center', color: T['text-secondary'], fontSize: '14px' };
const CELL: React.CSSProperties = { padding: '8px 10px', borderBottom: `1px solid ${T.divider}`, verticalAlign: 'top' };
const HEAD_CELL: React.CSSProperties = { ...CELL, fontSize: '12px', fontWeight: 700, color: T.label, textTransform: 'uppercase', letterSpacing: '0.04em', background: T['surface-subtle'], textAlign: 'left' };
const R: React.CSSProperties = { textAlign: 'right', fontFamily: MONO_FONT, whiteSpace: 'nowrap' };

/** Search box shared by the new-look tables ("/" focuses the first one on the page). Put it in a row: it grows sideways. */
export const SearchBox: React.FC<{ id: string; label: string; value: string; onChange: (v: string) => void }> = ({ id, label, value, onChange }) => (
  <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 0 }}>
    <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: T['text-muted'] }} />
    <input id={id} data-hms-search aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} style={{ ...INPUT, paddingLeft: '36px' }} />
  </div>
);

/** Medicines of a sale or prescription, with the total underneath. */
const LinesTable: React.FC<{ caption: string; rows: { key: string; name: React.ReactNode; batch: string; qty: number; rate: number; amount: number }[]; total: number }> = ({ caption, rows, total }) => (
  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px', color: T.text }}>
    <caption style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{caption}</caption>
    <thead>
      <tr>
        <th scope="col" style={HEAD_CELL}>Medicine</th>
        <th scope="col" style={HEAD_CELL}>Batch</th>
        <th scope="col" style={{ ...HEAD_CELL, textAlign: 'right' }}>Qty</th>
        <th scope="col" style={{ ...HEAD_CELL, textAlign: 'right' }}>Rate</th>
        <th scope="col" style={{ ...HEAD_CELL, textAlign: 'right' }}>Amount</th>
      </tr>
    </thead>
    <tbody>
      {rows.length === 0 ? (
        <tr><td colSpan={5} style={{ ...CELL, color: T['text-secondary'] }}>No medicine lines recorded.</td></tr>
      ) : rows.map((l) => (
        <tr key={l.key}>
          <td style={CELL}>{l.name}</td>
          <td style={{ ...CELL, fontFamily: MONO_FONT, fontSize: '12px', color: T['text-secondary'] }}>{l.batch || '—'}</td>
          <td style={{ ...CELL, ...R }}>{l.qty}</td>
          <td style={{ ...CELL, ...R }}>{formatINR(l.rate)}</td>
          <td style={{ ...CELL, ...R, fontWeight: 600 }}>{formatINR(l.amount)}</td>
        </tr>
      ))}
    </tbody>
    <tfoot>
      <tr>
        <td colSpan={4} style={{ ...CELL, borderBottom: 'none', fontWeight: 700 }}>Total</td>
        <td style={{ ...CELL, ...R, borderBottom: 'none', fontWeight: 700 }}>{formatINR(total)}</td>
      </tr>
    </tfoot>
  </table>
);

/** Label / value rows (payment, invoice …). */
export const Facts: React.FC<{ rows: [string, React.ReactNode][] }> = ({ rows }) => (
  <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '6px 16px', margin: 0, fontSize: '14px' }}>
    {rows.map(([k, v]) => (
      <React.Fragment key={k}>
        <dt style={{ color: T['text-secondary'] }}>{k}</dt>
        <dd style={{ margin: 0, color: T.text, fontWeight: 600 }}>{v}</dd>
      </React.Fragment>
    ))}
  </dl>
);

const timeOf = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

/* ---------------- OTC sales ---------------- */
export const OpdOtcV2: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeOtcSale: s, filteredOtcSales, otcLoading, otcModeFilter, otcSales, otcSearch, setIsCreatingOtcSale, setNewReturnOpen, setNewReturnSearch, setOtcModeFilter, setOtcSearch, setSelectedOtcId, setTab, showNotice } = w;
  const columns: HmsColumn<OTCSale>[] = [
    { key: 'sale', header: 'Sale', render: (r) => (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
        <span style={{ fontWeight: 600 }}>{r.customer_name || 'Walk-in customer'}</span>
        <span style={{ fontFamily: MONO_FONT, fontSize: '12px', color: T['text-secondary'] }}>{r.sale_number}{r.customer_phone ? ` · ${r.customer_phone}` : ''}</span>
      </div>
    ) },
    { key: 'items', header: 'Items', render: (r) => (
      <span style={{ color: T['text-secondary'] }}>{r.items?.length ? `${r.items[0].medicine_name}${r.items.length > 1 ? ` +${r.items.length - 1} more` : ''}` : '—'}</span>
    ) },
    { key: 'amount', header: 'Amount', align: 'right', mono: true, render: (r) => formatINR(Number(r.total_amount)) },
    { key: 'paid', header: 'Paid', render: (r) => (
      <span style={{ whiteSpace: 'nowrap' }}><HmsStatusPill state={r.cashier_settled === false ? 'waiting' : 'done'} label={r.payment_mode || 'Paid'} /></span>
    ) },
  ];
  const print = () => {
    if (!s) return;
    const ok = printPharmacyBill({
      hospital: brandName('North Hospital'), title: 'OTC sale · tax invoice', number: s.sale_number, when: timeOf(s.created_at),
      patient: s.customer_name || 'Walk-in customer', uhid: s.customer_phone || '', doctor: '', pharmacist: s.sold_by_name || '',
      lines: otcBillLines(s.items || []),
      payment: [['Paid by', `${s.payment_mode || '—'}${s.payment_reference ? ` · ${s.payment_reference}` : ''}`], ['Tax included', formatINR(Number(s.tax_amount || 0))]],
    });
    if (!ok) showNotice('The browser blocked the print window. Allow pop-ups for this site, then press Print bill again.', 'error');
  };
  const lines = s ? otcBillLines(s.items || []) : [];
  return (
    <div style={SPLIT}>
      <section aria-label="OTC sales" style={FILL_COLUMN}>
        <HmsCountChips label="Payment" value={otcModeFilter} onChange={(k) => setOtcModeFilter(k as typeof otcModeFilter)}
          items={OTC_MODE_CHIPS.map((c) => ({ key: c.key, label: c.label, count: otcLoading && !otcSales.length ? null : otcSales.filter((x) => otcInMode(x, c.key)).length, state: 'neutral' as const }))} />
        <div style={{ display: 'flex' }}><SearchBox id="otc-sales-search" label="Search invoice, customer or phone" value={otcSearch} onChange={setOtcSearch} /></div>
        <div style={FILL_LIST}>
          <HmsTable<OTCSale> caption="OTC sales" columns={columns} rows={filteredOtcSales} rowKey={(r) => r.id} loading={otcLoading && !otcSales.length}
            selectedKey={s?.id || null} onRowClick={(r) => setSelectedOtcId(r.id)} empty="No OTC sales here. Press New OTC sale to record one." />
        </div>
        <div style={{ fontSize: '12px', color: T['text-secondary'] }}>{filteredOtcSales.length} sale{filteredOtcSales.length === 1 ? '' : 's'} · walk-in sales without a prescription</div>
      </section>
      <aside aria-label="OTC sale" data-hms-detail style={DETAIL}>
        {!s ? <div style={EMPTY}>No OTC sales yet. Press New OTC sale to record one.</div> : (
          <>
            <div style={DETAIL_HEAD}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h2 style={{ fontSize: '18px', fontWeight: 700, color: T.text, margin: 0 }}>{s.customer_name || 'Walk-in customer'}</h2>
                  <div style={{ fontSize: '13px', color: T['text-secondary'], marginTop: '2px' }}>
                    <span style={{ fontFamily: MONO_FONT }}>{s.sale_number}</span>{s.customer_phone ? ` · ${s.customer_phone}` : ''}{s.created_at ? ` · ${timeOf(s.created_at)}` : ''}{s.sold_by_name ? ` · sold by ${s.sold_by_name}` : ''}
                  </div>
                </div>
                <span style={{ whiteSpace: 'nowrap' }}><HmsStatusPill state={s.cashier_settled === false ? 'waiting' : 'done'} label={s.cashier_settled === false ? 'Not settled' : 'Paid'} /></span>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <HmsButton size="sm" icon={Printer} onClick={print}>Print bill</HmsButton>
                <HmsButton size="sm" icon={RotateCcw} onClick={() => { setTab('returns'); setNewReturnOpen(true); setNewReturnSearch(s.sale_number || ''); }}>Start a return</HmsButton>
                <HmsButton size="sm" variant="primary" icon={Plus} onClick={() => setIsCreatingOtcSale(true)}>New OTC sale</HmsButton>
              </div>
            </div>
            <div style={DETAIL_BODY}>
              <div style={SECTION}>Medicines sold ({lines.length})</div>
              <LinesTable caption="Medicines sold" total={Number(s.total_amount || 0)}
                rows={lines.map((l, i) => ({ key: `${i}`, name: <span style={{ fontWeight: 600 }}>{l.name}</span>, batch: l.batch, qty: l.qty, rate: l.rate, amount: l.amount }))} />
              <Facts rows={[
                ['Subtotal', formatINR(Number(s.subtotal_amount || 0))],
                ['Tax', formatINR(Number(s.tax_amount || 0))],
                ['Paid by', s.payment_mode || '—'],
                ...(s.payment_reference ? [['Reference', <span key="r" style={{ fontFamily: MONO_FONT }}>{s.payment_reference}</span>] as [string, React.ReactNode]] : []),
              ]} />
            </div>
          </>
        )}
      </aside>
    </div>
  );
};

/* ---------------- Completed today ---------------- */
const payState = (text: string): 'done' | 'waiting' | 'neutral' => {
  const t = (text || '').toLowerCase();
  if (/unpaid|pending|due|partial/.test(t)) return 'waiting';
  if (/paid|settled|cleared/.test(t)) return 'done';
  return 'neutral';
};

export const OpdCompletedV2: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeCompleted: c, compFilter, compSearch, completedList, filteredCompleted, setCompFilter, setCompSearch, setNewReturnOpen, setNewReturnSearch, setSelectedCompId, setTab, showNotice } = w;
  const columns: HmsColumn<CompletedItem>[] = [
    { key: 'patient', header: 'Patient', render: (r) => (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
        <span style={{ fontWeight: 600 }}>{r.patient}</span>
        <span style={{ fontFamily: MONO_FONT, fontSize: '12px', color: T['text-secondary'] }}>{r.uhid}{r.time ? ` · ${r.time}` : ''}</span>
      </div>
    ) },
    { key: 'items', header: 'Medicines', render: (r) => (
      <div style={{ maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: T['text-secondary'] }} title={r.items}>{r.items || '—'}</div>
    ) },
    { key: 'amount', header: 'Amount', align: 'right', mono: true, render: (r) => (r.total_amount ? formatINR(r.total_amount) : '—') },
    { key: 'pay', header: 'Payment', render: (r) => (
      <span style={{ whiteSpace: 'nowrap' }}><HmsStatusPill state={payState(r.pay?.text)} label={r.mode || r.pay?.text || '—'} /></span>
    ) },
  ];
  const paid = c ? c.lines.reduce((sum, l) => sum + (Number(l.amt) || 0), 0) : 0;
  const print = () => {
    if (!c) return;
    const ok = printPharmacyBill({
      hospital: brandName('North Hospital'), title: 'Pharmacy bill', number: c.invoice || c.id, when: c.time || '',
      patient: c.patient, uhid: c.uhid, doctor: c.doctor, pharmacist: '',
      lines: completedBillLines(c.lines),
      payment: [['Paid by', c.payment_method || c.mode || '—'], ['Status', c.pay?.text || '—']],
    });
    if (!ok) showNotice('The browser blocked the print window. Allow pop-ups for this site, then press Print bill again.', 'error');
  };
  return (
    <div style={SPLIT}>
      <section aria-label="Completed today" style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
        <HmsCountChips label="Payment" value={compFilter} onChange={setCompFilter}
          items={COMP_CHIPS.map((k) => ({ key: k.key, label: k.label, count: completedList.filter((x) => compInChip(x.mode, k.key)).length, state: 'neutral' as const }))} />
        <div style={{ display: 'flex' }}><SearchBox id="completed-search" label="Search patient, UHID or dispense ID" value={compSearch} onChange={setCompSearch} /></div>
        <div style={{ maxHeight: 'calc(100vh - 290px)', overflowY: 'auto', minWidth: 0 }}>
          <HmsTable<CompletedItem> caption="Prescriptions dispensed today" columns={columns} rows={filteredCompleted} rowKey={(r) => r.id}
            selectedKey={c?.id || null} onRowClick={(r) => setSelectedCompId(r.id)} empty="Nothing dispensed under this filter today." />
        </div>
        <div style={{ fontSize: '12px', color: T['text-secondary'] }}>{filteredCompleted.length} dispensed · stock and the patient's bill already updated</div>
      </section>
      <aside aria-label="Dispensed prescription" data-hms-detail style={DETAIL}>
        {!c ? <div style={EMPTY}>Nothing dispensed yet today.</div> : (
          <>
            <div style={DETAIL_HEAD}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h2 style={{ fontSize: '18px', fontWeight: 700, color: T.text, margin: 0 }}>{c.patient}</h2>
                  <div style={{ fontSize: '13px', color: T['text-secondary'], marginTop: '2px' }}>
                    <span style={{ fontFamily: MONO_FONT }}>{c.id}</span>{c.uhid ? <> · <span style={{ fontFamily: MONO_FONT }}>{c.uhid}</span></> : null}{c.doctor ? ` · ${c.doctor}` : ''}{c.time ? ` · ${c.time}` : ''}
                  </div>
                </div>
                <span style={{ whiteSpace: 'nowrap' }}><HmsStatusPill state="done" label="Dispensed" /></span>
              </div>
              {c.flags?.length > 0 && (
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>{c.flags.map((f, i) => <HmsBadge key={i} tone="gray">{f.text}</HmsBadge>)}</div>
              )}
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <HmsButton size="sm" icon={Printer} onClick={print}>Print bill</HmsButton>
                <HmsButton size="sm" icon={RotateCcw} onClick={() => { setTab('returns'); setNewReturnOpen(true); setNewReturnSearch(c.id || ''); }}>Start a return</HmsButton>
              </div>
            </div>
            <div style={DETAIL_BODY}>
              <div style={SECTION}>Medicines given ({c.lines.length})</div>
              {c.lines.length > 0 ? (
                <LinesTable caption="Medicines given" total={paid} rows={c.lines.map((l) => ({
                  key: l.id,
                  name: (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                      <span style={{ fontWeight: 600 }}>{l.name}</span>
                      {(l.is_cd || l.is_cold) && <span style={{ display: 'flex', gap: '4px' }}>{l.is_cd && <HmsBadge tone="dark">CD</HmsBadge>}{l.is_cold && <HmsBadge tone="blue">Cold chain</HmsBadge>}</span>}
                    </div>
                  ),
                  batch: l.batch, qty: l.qty, rate: Number(l.unit_price) || 0, amount: Number(l.amt) || 0,
                }))} />
              ) : (
                <div style={{ fontSize: '14px', color: T.text }}>{c.items}<div style={{ fontSize: '12px', color: T['text-secondary'] }}>{c.items_sub}</div></div>
              )}
              <Facts rows={[
                ['Invoice', c.invoice ? <span style={{ fontFamily: MONO_FONT }}>{c.invoice}</span> : '—'],
                ['Paid by', c.payment_method || c.mode || '—'],
                ['Payment', c.pay?.text || '—'],
              ]} />
            </div>
          </>
        )}
      </aside>
    </div>
  );
};
