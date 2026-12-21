// Results follow the patient (12 Nov 2026): wherever this patient is open (front desk, nurse, doctor assistant, doctor)
// a report signed since their visit and not yet reviewed shows here. The front desk sees only that it is ready; the doctor,
// their assistant and the department nurse read it (each reading by a nurse or assistant is logged); only a doctor marks it
// reviewed, which clears it for everyone.
import React, { useCallback, useEffect, useState } from 'react';
import { HmsBadge, HmsButton, HmsNotice, HmsSection } from '../hms';
import { resultError, resultsService } from '../../services/resultsService';
import type { ResultReport, WaitingResult } from '../../services/resultsService';

const fmt = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
/** Where a report outside an OPD visit came from (plan B and the patient-history plan) */
const SOURCE_LABEL: Record<string, string> = { IPD: 'IPD', ED: 'Emergency', WALK_IN: 'Walk-in' };

export const ReportText: React.FC<{ r: Pick<WaitingResult, 'report'> }> = ({ r }) => {
  if (!r.report) return null;
  const rep = r.report;
  return (
    <div style={{ fontSize: '13px', lineHeight: 1.5, marginTop: '6px', color: '#0f172a' }}>
      {rep.sections?.map((s) => <div key={s.label}><strong>{s.label}:</strong> {s.text}</div>)}
      {rep.values?.map((v) => (
        <div key={v.name} style={{ color: v.abnormal ? '#b91c1c' : undefined }}>
          {v.name}: <strong>{v.value}</strong> {v.unit} <span style={{ color: '#64748b' }}>({v.range}){v.abnormal ? ` · ${v.flag.toLowerCase().replace('_', ' ')}` : ''}</span>
        </div>
      ))}
      {rep.remarks && <div><strong>Remarks:</strong> {rep.remarks}</div>}
      <div style={{ color: '#64748b' }}>Signed by {rep.signedBy}</div>
    </div>
  );
};

export const ResultsWaiting: React.FC<{ uhid?: string }> = ({ uhid }) => {
  const [rows, setRows] = useState<WaitingResult[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [read, setRead] = useState<Record<string, ResultReport>>({});
  const load = useCallback(() => {
    if (!uhid) return;
    resultsService.forPatient(uhid).then(setRows).catch(() => setRows([]));
  }, [uhid]);
  useEffect(() => { setRows([]); setOpen(null); setRead({}); load(); }, [load]);
  if (!rows.length) return null;
  const toggle = (r: WaitingResult) => {
    if (open === r.id) return setOpen(null);
    setOpen(r.id);
    if (!r.report && !read[r.id]) resultsService.read(r).then((rep) => setRead((x) => ({ ...x, [r.id]: rep }))).catch((e) => setError(resultError(e, 'The report could not be opened.')));
  };
  const review = (r: WaitingResult) => {
    setError('');
    resultsService.review(r).then(load).catch((e) => setError(resultError(e, 'Not saved.')));
  };
  return (
    <HmsNotice tone={rows.some((r) => r.report?.critical) ? 'red' : 'amber'}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {rows.map((r) => (
          <div key={r.kind + r.id}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <span>
                <strong>Report ready: {r.test}</strong> · signed {fmt(r.signedAt)} · ordered by {r.orderedBy || 'the doctor'} ({r.department})
                {!r.report && ' · the doctor reviews it'}
              </span>
              <span style={{ display: 'inline-flex', gap: '6px' }}>
                {(r.report || r.canRead) && <HmsButton size="sm" onClick={() => toggle(r)}>{open === r.id ? 'Hide report' : 'Read report'}</HmsButton>}
                {r.report && <HmsButton size="sm" variant="primary" onClick={() => review(r)}>Reviewed</HmsButton>}
              </span>
            </div>
            {open === r.id && <ReportText r={r.report ? r : { ...r, report: read[r.id] }} />}
          </div>
        ))}
        {error && <div role="alert" style={{ color: '#b91c1c' }}>{error}</div>}
      </div>
    </HmsNotice>
  );
};

/** Every signed lab / imaging report of the patient, reviewed or not: open any of them again (12 Nov 2026). */
export const ReportsHistory: React.FC<{ uhid?: string }> = ({ uhid }) => {
  const [rows, setRows] = useState<WaitingResult[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [read, setRead] = useState<Record<string, ResultReport>>({});
  const [error, setError] = useState('');
  const load = useCallback(() => {
    if (uhid) resultsService.history(uhid).then(setRows).catch(() => setRows([]));
  }, [uhid]);
  useEffect(() => {
    setRows([]); setOpen(null); setRead({}); load();
    window.addEventListener('nh_results_changed', load);
    return () => window.removeEventListener('nh_results_changed', load);
  }, [load]);
  const toggle = (r: WaitingResult) => {
    if (open === r.id) return setOpen(null);
    setOpen(r.id);
    setError('');
    if (!read[r.id]) resultsService.read(r).then((rep) => setRead((x) => ({ ...x, [r.id]: rep }))).catch((e) => setError(resultError(e, 'The report could not be opened.')));
  };
  return (
    <HmsSection title={`Reports · lab & imaging · ${rows.length}`}>
      {!rows.length && <div style={{ padding: '12px 14px', fontSize: '13px', color: '#64748b' }}>No signed reports yet.</div>}
      {rows.map((r, i) => (
        <div key={r.kind + r.id} style={{ padding: '10px 14px', borderBottom: i === rows.length - 1 ? 'none' : '1px solid #eef2f6', fontSize: '13px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', alignItems: 'center' }}>
            <strong>{r.test}</strong>
            {r.source && r.source !== 'OPD' ? <HmsBadge tone="blue">{SOURCE_LABEL[r.source]}</HmsBadge> : r.reviewed ? <HmsBadge tone="green">Reviewed</HmsBadge> : <HmsBadge tone="amber">To review</HmsBadge>}
          </div>
          <div style={{ color: '#64748b', marginTop: '2px' }}>
            {r.source && r.source !== 'OPD' && `${SOURCE_LABEL[r.source]}${r.admission ? ` · ${r.admission}` : ''} · `}{r.kind === 'LAB' ? 'Lab' : 'Radiology'} · signed {fmt(r.signedAt)} · {r.orderedBy}
            {r.reviewed && ` · reviewed by ${r.reviewed.by} on ${fmt(r.reviewed.at)}${r.reviewed.note ? ` (${r.reviewed.note})` : ''}`}
          </div>
          {r.canRead && <div style={{ marginTop: '6px' }}><HmsButton size="sm" onClick={() => toggle(r)}>{open === r.id ? 'Hide report' : 'Read report'}</HmsButton></div>}
          {open === r.id && read[r.id] && <ReportText r={{ ...r, report: read[r.id] }} />}
        </div>
      ))}
      {error && <div role="alert" style={{ padding: '8px 14px', color: '#b91c1c', fontSize: '13px' }}>{error}</div>}
    </HmsSection>
  );
};

export default ResultsWaiting;
