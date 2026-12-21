// Patient history on the OPD consultation (patient-history plan, 17 Dec 2026): one timeline of everything this patient
// has had at the hospital, newest first — OPD visits, hospital stays, Emergency visits, operations, tests from every
// source, medicines dispensed or bought over the counter, OPD procedures. Grouped by department (default), month or year
// and narrowed to one department (grouping plan); a stay is a folder holding that admission's tests, operations and
// medicines. Read only; the doctor and their assistant see it (the server refuses everyone else). No amounts. Loaded
// once per patient.
import React, { useEffect, useState } from 'react';
import { HmsBadge, HmsButton, HmsSection, HMS, INPUT } from '../hms';
import type { HmsTone } from '../hms';
import { ReportText } from './ResultsWaiting';
import { departmentCounts, groupEntries } from './historyGroups';
import type { GroupBy } from './historyGroups';
import { resultError, resultsService } from '../../services/resultsService';
import type { ResultReport } from '../../services/resultsService';
import { patientHistoryService } from '../../services/patientHistoryService';
import type { HistoryEntry, HistoryMedicineLine, StaySummary } from '../../services/patientHistoryService';

type Kind = HistoryEntry['kind'];

const KIND: Record<Kind, { label: string; tone: HmsTone }> = {
  OPD_VISIT: { label: 'OPD', tone: 'blue' },
  PROCEDURE: { label: 'Procedure', tone: 'blue' },
  STAY: { label: 'Stay', tone: 'dark' },
  ED_VISIT: { label: 'Emergency', tone: 'red' },
  SURGERY: { label: 'Operation', tone: 'orange' },
  TEST: { label: 'Test', tone: 'gray' },
  MEDICINES: { label: 'Medicines', tone: 'green' },
  OTC: { label: 'Over the counter', tone: 'green' },
};

const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const MUTED: React.CSSProperties = { padding: '12px 14px', fontSize: '13px', color: HMS.textSecondary };
const BODY: React.CSSProperties = { fontSize: '13px', lineHeight: 1.5, marginTop: '6px', color: HMS.text };

const Line: React.FC<{ label: string; text?: string | null }> = ({ label, text }) =>
  text ? <div style={{ marginTop: '4px' }}><strong>{label}:</strong> {text}</div> : null;

const medicineText = (m: HistoryMedicineLine) =>
  [m.name || 'Medicine', [m.dose, m.frequency, m.days ? `${m.days} days` : ''].filter(Boolean).join(' · '),
    m.quantity ? `× ${m.quantity}` : '', m.instruction ? `(${m.instruction})` : ''].filter(Boolean).join(' ');

const Medicines: React.FC<{ title: string; lines?: HistoryMedicineLine[] }> = ({ title, lines }) =>
  lines && lines.length ? (
    <div style={{ marginTop: '4px' }}>
      <strong>{title}</strong>
      {lines.map((m, i) => <div key={i} style={{ paddingLeft: '8px' }}>{medicineText(m)}</div>)}
    </div>
  ) : null;

const StaySummaryView: React.FC<{ s: StaySummary }> = ({ s }) => (
  <>
    <Line label="Final diagnosis" text={s.finalDiagnosis} />
    <Line label="Hospital course" text={s.course} />
    <Line label="Procedures" text={s.procedures} />
    <Line label="Condition at discharge" text={s.condition} />
    <Line label="Follow-up" text={[s.followUpDate ? day(s.followUpDate) : '', s.followUp].filter(Boolean).join(' · ')} />
    {s.medicines.length > 0 && (
      <div style={{ marginTop: '4px' }}>
        <strong>Discharge medicines</strong>
        {s.medicines.map((m, i) => (
          <div key={i} style={{ paddingLeft: '8px' }}>
            {m.medicineName || 'Medicine'} {[m.dosage, m.frequency, m.duration].filter(Boolean).join(' · ')}
            {m.instructions ? <span style={{ color: HMS.textSecondary }}> ({m.instructions})</span> : null}
          </div>
        ))}
      </div>
    )}
    {s.signedBy && <div style={{ color: HMS.textSecondary, marginTop: '4px' }}>Signed by {s.signedBy}{s.signedAt ? ` on ${day(s.signedAt)}` : ''}</div>}
  </>
);

/** The details an entry opens to (null when it has none) */
const details = (e: HistoryEntry): React.ReactNode => {
  const x = e.extra;
  switch (e.kind) {
    case 'OPD_VISIT':
      return (x.chiefComplaint || x.advice || x.medicines?.length) ? (
        <><Line label="Complaint" text={x.chiefComplaint} /><Line label="Advice" text={x.advice} /><Medicines title="Medicines" lines={x.medicines} /></>
      ) : null;
    case 'STAY':
      if (x.summary) return <StaySummaryView s={x.summary} />;
      return x.summaryPending ? <div style={{ color: HMS.textSecondary, marginTop: '4px' }}>Discharge summary not signed yet.</div> : null;
    case 'ED_VISIT':
      return (
        <>
          <Line label="Triage" text={x.triage} />
          <Line label="Complaint" text={x.chiefComplaint} />
          <Line label="Disposition" text={x.disposition ? [x.disposition.kind, x.disposition.diagnosis].filter(Boolean).join(' · ') : ''} />
          <Line label="Advice" text={x.disposition?.advice} />
        </>
      );
    case 'SURGERY':
      return (x.urgency || x.anaesthesia || x.postOpNotes) ? (
        <><Line label="Urgency" text={x.urgency} /><Line label="Anaesthesia" text={x.anaesthesia} /><Line label="Post-op notes" text={x.postOpNotes} /></>
      ) : null;
    case 'MEDICINES':
    case 'OTC':
      return (x.items?.length || x.rxNumber) ? (
        <><Line label="Outside prescription" text={x.rxNumber} /><Medicines title="Medicines" lines={x.items} /></>
      ) : null;
    case 'PROCEDURE':
      return (x.route || x.site || x.note) ? (
        <><Line label="Route" text={x.route} /><Line label="Site" text={x.site} /><Line label="Note" text={x.note} /></>
      ) : null;
    default:
      return null;
  }
};

const statusTone = (e: HistoryEntry): HmsTone =>
  e.kind !== 'TEST' ? 'gray' : e.status === 'Reviewed' ? 'green' : e.status === 'To review' ? 'amber' : 'blue';

export const PatientHistory: React.FC<{ uhid?: string }> = ({ uhid }) => {
  const [loaded, setLoaded] = useState<{ uhid: string; entries: HistoryEntry[]; more: boolean; failed: boolean } | null>(null);
  const [groupBy, setGroupBy] = useState<GroupBy>('department');
  const [show, setShow] = useState('all');
  const [closedGroups, setClosedGroups] = useState<Set<string>>(new Set());   // every group starts open
  const [openStays, setOpenStays] = useState<Set<string>>(new Set());         // every stay folder starts closed
  const [open, setOpen] = useState<string | null>(null);
  const [reports, setReports] = useState<Record<string, ResultReport>>({});
  const [error, setError] = useState('');
  useEffect(() => {
    if (!uhid) return undefined;
    let gone = false;
    patientHistoryService.forPatient(uhid)
      .then((d) => { if (!gone) setLoaded({ uhid, entries: d.entries, more: d.more, failed: false }); })
      .catch(() => { if (!gone) setLoaded({ uhid, entries: [], more: false, failed: true }); });
    return () => { gone = true; };
  }, [uhid]);
  if (!uhid) return null;
  const current = loaded && loaded.uhid === uhid ? loaded : null;
  const all = current ? current.entries : [];
  const departments = departmentCounts(all);
  const showKey = show === 'all' || departments.some((d) => d.name === show) ? show : 'all';   // another patient may not have it
  const groups = groupEntries(all, groupBy, showKey);
  const shown = groups.flatMap((g) => g.items.flatMap((n) => [n.entry, ...n.children]));
  const flip = (set: Set<string>, key: string) => { const next = new Set(set); if (next.has(key)) next.delete(key); else next.add(key); return next; };

  const toggle = (e: HistoryEntry) => {
    if (open === e.id) return setOpen(null);
    setOpen(e.id);
    setError('');
    const x = e.extra;
    if (e.kind === 'TEST' && x.canRead && x.kind && x.id && !reports[e.id]) {
      resultsService.read({ kind: x.kind, id: x.id })
        .then((rep) => setReports((r) => ({ ...r, [e.id]: rep })))
        .catch((err) => setError(resultError(err, 'The report could not be opened.')));
    }
  };

  /** One entry; `inStay` indents it inside its stay folder */
  const row = (e: HistoryEntry, inStay: boolean) => {
    const more = details(e);
    const isTest = e.kind === 'TEST';
    const canOpen = isTest ? !!e.extra.canRead : !!more;
    return (
      <div key={e.id} style={{ padding: inStay ? '8px 0 0 14px' : '10px 14px', marginLeft: inStay ? '14px' : 0, borderLeft: inStay ? `2px solid ${HMS.border}` : 'none', fontSize: '13px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', alignItems: 'center' }}>
          <span><span style={{ color: HMS.textSecondary }}>{day(e.at)}</span> · <strong>{e.title}</strong></span>
          <HmsBadge tone={KIND[e.kind].tone}>{KIND[e.kind].label}</HmsBadge>
        </div>
        {e.detail && <div style={{ marginTop: '2px' }}>{e.detail}</div>}
        <div style={{ color: HMS.textSecondary, marginTop: '2px', display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
          <span>{[e.by, e.place].filter(Boolean).join(' · ')}</span>
          {e.status && (isTest ? <HmsBadge tone={statusTone(e)}>{e.status}</HmsBadge> : <span>· {e.status}</span>)}
        </div>
        {canOpen && (
          <div style={{ marginTop: '6px' }}>
            <HmsButton size="sm" onClick={() => toggle(e)}>
              {isTest ? (open === e.id ? 'Hide report' : 'Read report') : (open === e.id ? 'Hide details' : 'Details')}
            </HmsButton>
          </div>
        )}
        {open === e.id && !isTest && more && <div style={BODY}>{more}</div>}
        {open === e.id && isTest && reports[e.id] && <ReportText r={{ report: reports[e.id] }} />}
      </div>
    );
  };

  return (
    <HmsSection title={`Patient history · ${shown.length}`}>
      {current && all.length > 0 && (
        <div style={{ padding: '10px 14px 0', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <select aria-label="Group by" style={{ ...INPUT, width: 'auto' }} value={groupBy} onChange={(ev) => setGroupBy(ev.target.value as GroupBy)}>
            <option value="department">Department</option>
            <option value="month">Month</option>
            <option value="year">Year</option>
          </select>
          <select aria-label="Show" style={{ ...INPUT, width: 'auto' }} value={showKey} onChange={(ev) => setShow(ev.target.value)}>
            <option value="all">{`All departments (${all.length})`}</option>
            {departments.map((d) => <option key={d.name} value={d.name}>{`${d.name} (${d.count})`}</option>)}
          </select>
        </div>
      )}
      {!current && <div style={MUTED}>Loading patient history…</div>}
      {current?.failed && <div role="alert" style={{ ...MUTED, color: 'var(--st-danger-text)' }}>Patient history could not be loaded.</div>}
      {current && !current.failed && !all.length && <div style={MUTED}>No history at this hospital yet.</div>}
      {current?.more && <div style={MUTED}>Showing the latest 500 entries.</div>}
      {groups.map((g) => {
        const isOpen = !closedGroups.has(g.key);
        return (
          <div key={g.key} style={{ borderTop: `1px solid ${HMS.border}`, marginTop: '8px' }}>
            <button type="button" aria-expanded={isOpen} onClick={() => setClosedGroups((s) => flip(s, g.key))}
              style={{ background: 'transparent', border: 'none', font: 'inherit', textAlign: 'left', cursor: 'pointer', display: 'block', width: '100%',
                boxSizing: 'border-box', padding: '10px 14px 2px', fontWeight: 600, color: HMS.text }}>
              {isOpen ? '▾' : '▸'} {`${g.label} · ${g.count}`}
            </button>
            {isOpen && g.items.map((n) => (
              <div key={n.entry.id}>
                {row(n.entry, false)}
                {n.children.length > 0 && (
                  <div style={{ padding: '0 14px 10px' }}>
                    <HmsButton size="sm" aria-expanded={openStays.has(n.entry.id)} onClick={() => setOpenStays((s) => flip(s, n.entry.id))}>
                      {openStays.has(n.entry.id) ? 'Hide entries' : `${n.children.length} entries in this stay`}
                    </HmsButton>
                    {openStays.has(n.entry.id) && n.children.map((c) => row(c, true))}
                  </div>
                )}
              </div>
            ))}
          </div>
        );
      })}
      {error && <div role="alert" style={{ ...MUTED, color: 'var(--st-danger-text)' }}>{error}</div>}
    </HmsSection>
  );
};
