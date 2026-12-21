// OT command view (ot-plan.md Phase 8): for the OT in-charge / OT Manager, read-only for the Hospital Admin.
// Utilisation per theatre, first-case on-time start, cancellations by reason, safety and checklist compliance,
// emergencies from the ED, notes overdue, charges — over a date range — and the daily OT register (print / CSV).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Printer, RefreshCw } from 'lucide-react';
import { HMS, INPUT, PANEL, SECTION_LABEL, HmsBadge, HmsButton, HmsEmpty, HmsKpiRow, HmsNotice, HmsPageHeader } from '../../components/hms';
import { otError, otService } from '../../services/otService';
import type { OtCommandReport, OtRegister } from '../../services/otService';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
const pct = (v: number | null) => (v === null ? '—' : `${v}%`);
const CELL: React.CSSProperties = { padding: '6px 8px', borderTop: `1px solid ${HMS.border}`, fontSize: '13px', textAlign: 'left', verticalAlign: 'top' };
const HEAD: React.CSSProperties = { ...CELL, fontWeight: 600, color: HMS.textSecondary, borderTop: 'none' };

const REGISTER_COLS: [keyof OtRegister['rows'][number], string][] = [
  ['theatre', 'Theatre'], ['slot', 'Slot'], ['bookingNumber', 'Case'], ['patient', 'Patient'], ['uhid', 'UHID'], ['admission', 'IP / ED no.'],
  ['procedure', 'Procedure'], ['urgency', 'Urgency'], ['surgeon', 'Surgeon'], ['anaesthetist', 'Anaesthetist'], ['anaesthesia', 'Anaesthesia'],
  ['wheelsIn', 'In'], ['incision', 'Incision'], ['closure', 'Closure'], ['wheelsOut', 'Out'], ['status', 'Status'], ['implants', 'Implants'], ['note', 'Note'],
];
const cell = (v: unknown) => (Array.isArray(v) ? v.join('; ') : String(v ?? ''));

const Table: React.FC<{ head: string[]; rows: React.ReactNode[][]; empty: string }> = ({ head, rows, empty }) => (
  rows.length === 0 ? <HmsEmpty>{empty}</HmsEmpty> : (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>{head.map((h) => <th key={h} style={HEAD}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} style={CELL}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
);

/** `embedded`: drawn as a rail page in the new look — the page header (title, attention tray, Refresh) is the page's
 *  and `refreshTick` reloads. In both looks each KPI card opens its detail: Operated → theatre utilisation; on time and
 *  WHO → safety; Notes overdue → the theatre list (`onOpenNotes`). */
export const OtCommand: React.FC<{ embedded?: boolean; refreshTick?: number; onOpenNotes?: () => void }> = ({ embedded, refreshTick, onOpenNotes }) => {
  const [from, setFrom] = useState(daysAgo(6));
  const [to, setTo] = useState(iso(new Date()));
  const [day, setDay] = useState(iso(new Date()));
  const [r, setR] = useState<OtCommandReport | null>(null);
  const [reg, setReg] = useState<OtRegister | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    otService.command(from, to).then(setR).catch((e) => setError(otError(e)));
  }, [from, to]);
  useEffect(() => { load(); }, [load]);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => { if (refreshTick) loadRef.current(); }, [refreshTick]);
  const openNotes = () => onOpenNotes?.();
  const jump = (id: string) => () => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
  };
  useEffect(() => { otService.register(day).then(setReg).catch((e) => setError(otError(e))); }, [day]);

  const csv = () => {
    if (!reg) return;
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const text = [REGISTER_COLS.map(([, l]) => q(l)).join(','), ...reg.rows.map((row) => REGISTER_COLS.map(([k]) => q(cell(row[k]))).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    a.download = `ot-register-${reg.date}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const print = () => {
    if (!reg) return;
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<html><head><title>OT register ${reg.date}</title><style>body{font:12px sans-serif}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:3px;text-align:left}</style></head><body>`
      + `<h2>Daily OT register — ${reg.date}</h2><table><tr>${REGISTER_COLS.map(([, l]) => `<th>${l}</th>`).join('')}</tr>`
      + reg.rows.map((row) => `<tr>${REGISTER_COLS.map(([k]) => `<td>${esc(cell(row[k]))}</td>`).join('')}</tr>`).join('') + '</table></body></html>');
    w.document.close();
    w.print();
  };

  const s = r?.safety;
  return (
    <>
      {!embedded && <HmsPageHeader title="OT command view" description="How the theatres are used, what started on time, why cases were cancelled, and whether the safety steps were followed."
        actions={[{ label: 'Refresh', icon: RefreshCw, onClick: load }]} />}
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '13px', color: HMS.textSecondary }}>From</span>
        <input type="date" style={{ ...INPUT, width: '160px' }} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} aria-label="From" />
        <span style={{ fontSize: '13px', color: HMS.textSecondary }}>to</span>
        <input type="date" style={{ ...INPUT, width: '160px' }} value={to} onChange={(e) => e.target.value && setTo(e.target.value)} aria-label="To" />
        <HmsButton size="sm" variant="secondary" onClick={() => { setFrom(iso(new Date())); setTo(iso(new Date())); }}>Today</HmsButton>
        <HmsButton size="sm" variant="secondary" onClick={() => { setFrom(daysAgo(6)); setTo(iso(new Date())); }}>Last 7 days</HmsButton>
        <HmsButton size="sm" variant="secondary" onClick={() => { setFrom(daysAgo(29)); setTo(iso(new Date())); }}>Last 30 days</HmsButton>
      </div>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}

      <HmsKpiRow items={[
        { key: 'ops', label: 'Operated', unit: r ? `of ${r.volume.scheduled} listed` : '', value: r ? r.volume.operated : null, loading: !r && !error,
          badge: { text: `${r?.volume.emergency ?? 0} EMERG`, tone: 'red' }, caption: r ? `${r.volume.cancelled} cancelled · ${r.volume.abandoned} returned` : '', onOpen: jump('ot-cmd-use'), title: 'Cases' },
        { key: 'ontime', label: 'First case on time', unit: r ? `${r.onTime.onTime} of ${r.onTime.firstCases}` : '', value: r?.onTime.rate ?? null, loading: !r && !error,
          badge: { text: `±${r?.onTime.graceMinutes ?? 15} MIN`, tone: 'blue' }, caption: 'Wheels in vs the slot', onOpen: jump('ot-cmd-safety'), title: 'On-time start' },
        { key: 'who', label: 'WHO checklist complete', unit: '%', value: s?.whoRate ?? null, loading: !r && !error, alert: !!s && s.whoRate !== null && s.whoRate < 100,
          badge: { text: 'SAFETY', tone: s && s.whoRate !== null && s.whoRate < 100 ? 'red' : 'green' }, caption: s ? `${s.whoComplete} of ${s.operated} operated` : '', onOpen: jump('ot-cmd-safety'), title: 'WHO compliance' },
        { key: 'notes', label: 'Notes overdue', unit: 'cases', value: r ? r.notes.overdue : null, loading: !r && !error, alert: !!r?.notes.overdue,
          badge: { text: r?.notes.overdue ? 'CHASE' : 'OK', tone: r?.notes.overdue ? 'red' : 'green' }, caption: r ? `${r.notes.pending} waiting to close` : '', onOpen: openNotes, title: 'Notes' },
      ]} />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px', alignItems: 'start' }}>
        <section id="ot-cmd-use" tabIndex={-1} aria-label="Theatre utilisation" style={{ ...PANEL, padding: '16px', scrollMarginTop: '16px' }}>
          <div style={{ ...SECTION_LABEL, marginBottom: '8px' }}>Theatre utilisation</div>
          <Table head={['Theatre', 'Cases', 'Used', 'Booked', 'Utilisation']} empty="No theatres."
            rows={(r?.theatres || []).map((t) => [<>{t.code}{t.emergencyReserved && <> <HmsBadge tone="red">EMERG</HmsBadge></>}</>, t.cases,
              `${Math.round(t.usedMinutes / 6) / 10} h`, `${Math.round(t.bookedMinutes / 6) / 10} h`, pct(t.utilisation)])} />
          <div style={{ fontSize: '12px', color: HMS.textSecondary, marginTop: '6px' }}>Used = wheels in to wheels out, against a {r ? r.theatreDayMinutes / 60 : 8}-hour theatre day.</div>
        </section>

        <section style={{ ...PANEL, padding: '16px' }}>
          <div style={{ ...SECTION_LABEL, marginBottom: '8px' }}>Cancellations by reason ({r?.cancellations.total ?? 0}; {r?.cancellations.onDayOfSurgery ?? 0} on the day)</div>
          <Table head={['Reason', 'Cases']} empty="No cancellations." rows={(r?.cancellations.byReason || []).map((c) => [c.reason, c.count])} />
          {r && r.cancellations.abandoned.length > 0 && <>
            <div style={{ ...SECTION_LABEL, margin: '12px 0 8px' }}>Returned un-operated</div>
            <Table head={['Case', 'Reason']} empty="" rows={r.cancellations.abandoned.map((a) => [a.bookingNumber, a.reason])} />
          </>}
        </section>

        <section id="ot-cmd-safety" tabIndex={-1} aria-label="Safety" style={{ ...PANEL, padding: '16px', scrollMarginTop: '16px' }}>
          <div style={{ ...SECTION_LABEL, marginBottom: '8px' }}>Safety</div>
          {s && <Table head={['Measure', 'Count']} empty="" rows={[
            ['Emergency receive overrides (pre-op items missing)', s.emergencyOverrides],
            ['Emergency consent exceptions (D4)', <>{s.consentExceptions}{s.consentExceptionsUnreviewed > 0 && <> <HmsBadge tone="red">{s.consentExceptionsUnreviewed} NOT REVIEWED</HmsBadge></>}</>],
            ['Manual pre-op verifications (D6)', s.manualVerifications],
            ['Count mismatches needing X-ray', s.countMismatchXrays],
            ['Time stamps entered late', s.backTimedStamps],
          ]} />}
          {r && r.onTime.late.length > 0 && <>
            <div style={{ ...SECTION_LABEL, margin: '12px 0 8px' }}>Late first cases</div>
            <Table head={['Day', 'Theatre', 'Case', 'Late by']} empty="" rows={r.onTime.late.map((l) => [l.day, l.theatre, l.bookingNumber, `${l.minutesLate} min`])} />
          </>}
        </section>

        <section style={{ ...PANEL, padding: '16px' }}>
          <div style={{ ...SECTION_LABEL, marginBottom: '8px' }}>Emergencies from the ED and charges</div>
          {r && <Table head={['Measure', 'Value']} empty="" rows={[
            ['Sent from the ED', `${r.emergency.fromEd} (${Object.entries(r.emergency.byCategory).map(([k, v]) => `${k.replace('CAT_', 'Cat ')}: ${v}`).join(', ') || '—'})`],
            ['Median minutes to acceptance', r.emergency.medianMinutesToAccept ?? '—'],
            ['Category deadline missed', r.emergency.breaches.length ? <HmsBadge tone="red">{r.emergency.breaches.join(', ')}</HmsBadge> : 0],
            ['Charges posted', `₹${r.charges.posted} (${r.charges.lines} lines)`],
            ['Lines for Billing to price', r.charges.unpriced],
          ]} />}
        </section>
      </div>

      <section style={{ ...PANEL, padding: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
          <div style={SECTION_LABEL}>Daily OT register</div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <input type="date" style={{ ...INPUT, width: '160px' }} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Register date" />
            <HmsButton size="sm" variant="secondary" icon={Printer} onClick={print} disabled={!reg?.rows.length}>Print</HmsButton>
            <HmsButton size="sm" variant="secondary" icon={Download} onClick={csv} disabled={!reg?.rows.length}>CSV</HmsButton>
          </div>
        </div>
        <Table head={REGISTER_COLS.map(([, l]) => l)} empty="No cases listed that day."
          rows={(reg?.rows || []).map((row) => REGISTER_COLS.map(([k]) => cell(row[k])))} />
      </section>
    </>
  );
};
