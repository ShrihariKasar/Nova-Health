// The chart grid in the Summary tab of the IPD patient record (new look, docs/HEALTHRAY_GAP.md section 18): the last 6
// vitals readings and today's medication chart, read only. Recording still happens in the Nursing and Medicines tabs.
// RecordCard is the plain card (heading, no collapse) the Summary tab is built from.
import React, { useEffect, useState } from 'react';
import { ipdService } from '../../services/ipdService';
import type { InpatientAdmissionRecord, InpatientVitalsRecord, MedicationAdministrationRecord } from '../../services/ipdService';
import { T } from '../../styles/tokens';
import { medicationChart, vitalsGrid } from './ipdRules';

/** A record card: a heading with an optional note on the right, then its content. Always open.
 *  `flush`: the content brings its own padding (the IPD task forms do). */
export const RecordCard: React.FC<{ title: string; note?: React.ReactNode; flush?: boolean; children: React.ReactNode }> = ({ title, note, flush, children }) => (
  <section aria-label={title} style={{ flexShrink: 0, border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], background: T.surface, overflow: 'hidden' }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '10px 16px', minHeight: '20px', borderBottom: `1px solid ${T.divider}` }}>
      <h3 style={{ margin: 0, fontSize: T['fs-sm'], fontWeight: 700, color: T.text }}>{title}</h3>
      {note && <span style={{ fontSize: T['fs-xs'], color: T['text-muted'], textAlign: 'right' }}>{note}</span>}
    </div>
    <div style={{ padding: flush ? 0 : '12px 16px' }}>{children}</div>
  </section>
);

const TABLE: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: T['fs-sm'], fontVariantNumeric: 'tabular-nums' };
const TH: React.CSSProperties = { textAlign: 'left', padding: '6px 8px', fontSize: T['fs-xs'], fontWeight: 700, color: T.label, borderBottom: `1px solid ${T['border-card']}`, whiteSpace: 'nowrap' };
const TD: React.CSSProperties = { padding: '6px 8px', borderBottom: `1px solid ${T.divider}`, whiteSpace: 'nowrap' };
const Muted: React.FC<{ children: React.ReactNode }> = ({ children }) => <p style={{ margin: 0, fontSize: T['fs-sm'], color: T['text-muted'] }}>{children}</p>;
const Scroll: React.FC<{ children: React.ReactNode }> = ({ children }) => <div style={{ overflowX: 'auto' }}>{children}</div>;

/** `a` is the admission as the ward last loaded it: a new copy (after a vitals entry or a dose) reloads the grids. */
export const IpdChartGrid: React.FC<{ a: InpatientAdmissionRecord }> = ({ a }) => {
  const [vitals, setVitals] = useState<InpatientVitalsRecord[] | null>(null);
  const [doses, setDoses] = useState<MedicationAdministrationRecord[] | null>(null);
  useEffect(() => {
    ipdService.getVitals(a.id).then(setVitals).catch(() => setVitals([]));
    ipdService.getMarRecords(a.id).then(setDoses).catch(() => setDoses([]));
  }, [a]);
  const now = new Date();
  const vg = vitals && vitalsGrid(vitals, now);
  const mc = doses && medicationChart(doses, now);
  return (
    <>
      <RecordCard title="Vitals" note={vg && vg.times.length > 0 ? <>Last {vg.times.length} reading{vg.times.length === 1 ? '' : 's'} · <span style={{ color: 'var(--st-danger-text)', fontWeight: 600 }}>red</span> = outside the usual range</> : undefined}>
        {!vg ? <Muted>Loading the vitals…</Muted> : vg.times.length === 0 ? <Muted>No vitals recorded yet.</Muted> : (
          <Scroll>
            <table style={TABLE}>
              <thead><tr><th scope="col" style={{ ...TH, width: '110px' }}>Reading</th>{vg.times.map((t, i) => <th scope="col" key={i} style={TH}>{t}</th>)}</tr></thead>
              <tbody>
                {vg.rows.map((r, ri) => (
                  <tr key={r.label}>
                    <th scope="row" style={{ ...TD, textAlign: 'left', fontWeight: 600, color: T['text-secondary'], borderBottom: ri === vg.rows.length - 1 ? 'none' : TD.borderBottom }}>{r.label}</th>
                    {r.cells.map((c, i) => (
                      <td key={i} title={c.flag ? 'Outside the usual range' : undefined}
                        style={{ ...TD, borderBottom: ri === vg.rows.length - 1 ? 'none' : TD.borderBottom, fontWeight: c.flag ? 700 : 400, color: c.flag ? 'var(--st-danger-text)' : T.text, background: c.flag ? 'var(--st-danger-bg)' : undefined }}>{c.text}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
        )}
      </RecordCard>
      <RecordCard title="Medication chart" note="Today">
        {!mc ? <Muted>Loading the medication chart…</Muted> : mc.rows.length === 0 ? <Muted>No doses are scheduled today.</Muted> : (
          <Scroll>
            <table style={TABLE}>
              <thead><tr><th scope="col" style={TH}>Medicine</th>{mc.slots.map((s) => <th scope="col" key={s} style={TH}>{s}</th>)}</tr></thead>
              <tbody>
                {mc.rows.map((r, ri) => (
                  <tr key={r.label}>
                    <th scope="row" style={{ ...TD, borderBottom: ri === mc.rows.length - 1 ? 'none' : TD.borderBottom, textAlign: 'left', fontWeight: 600, whiteSpace: 'normal', minWidth: '160px' }}>
                      {r.label} <span style={{ fontWeight: 400, color: T['text-muted'] }}>{r.route}</span>
                    </th>
                    {r.cells.map((c, i) => (
                      <td key={i} style={{ ...TD, borderBottom: ri === mc.rows.length - 1 ? 'none' : TD.borderBottom }}>
                        {c ? <span style={{ fontSize: T['fs-xs'], fontWeight: 700, padding: '1px 8px', borderRadius: T['r-pill'], background: `var(--st-${c.state}-bg)`, color: `var(--st-${c.state}-text)` }}>{c.text}</span>
                          : <span aria-label="No dose" style={{ color: T['text-disabled'] }}>·</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
        )}
      </RecordCard>
    </>
  );
};
