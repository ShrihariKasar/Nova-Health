// Results follow the patient (12 Nov 2026): the safety net for a patient who never comes back.
// Doctor: "Results to review", the reports of tests they ordered, with the report and the Reviewed button.
// Doctor assistant: "Reports to follow up", the same reports of the doctors they assist, without the findings: they
// remind the doctor, call the patient back or book the follow-up, and note each step. Red after 3 days waiting.
import React, { useCallback, useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import {
  HmsBadge, HmsButton, HmsDetailBody, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsNotice, HmsRow, HmsSection,
  INPUT, resolveActiveKey,
} from '../hms';
import type { HmsListRow } from '../hms';
import { resultError, resultsService } from '../../services/resultsService';
import type { ResultReport, WaitingResult } from '../../services/resultsService';
import { ReportText } from './ResultsWaiting';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export const ResultsToReviewView: React.FC<{ doctor: boolean; notify: (m: string, t?: 'success' | 'error') => void; onCount?: (n: number) => void }> = ({ doctor, notify, onCount }) => {
  const [rows, setRows] = useState<WaitingResult[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [read, setRead] = useState<Record<string, ResultReport>>({});
  const q = search.trim().toLowerCase();
  const load = useCallback(() => resultsService.mine().then((r) => { setRows(r); onCount?.(r.length); }).catch(() => setRows([])), [onCount]);
  useEffect(() => { void load(); }, [load]);
  const list: HmsListRow[] = (rows || []).filter((r) => !q || `${r.patient} ${r.uhid} ${r.test} ${r.orderedBy}`.toLowerCase().includes(q)).map((r) => ({
    key: r.kind + r.id, title: `${r.patient} · ${r.test}`,
    badge: r.report?.critical ? <HmsBadge tone="red">CRITICAL</HmsBadge> : r.overdue ? <HmsBadge tone="red">{r.daysWaiting} DAYS</HmsBadge> : <HmsBadge tone="amber">WAITING</HmsBadge>,
    sub: `${r.uhid} · ${r.kind === 'LAB' ? 'Lab' : 'Radiology'} · ${r.department}`,
    metaLeft: doctor ? `Signed ${when(r.signedAt)}` : `${r.orderedBy} · signed ${when(r.signedAt)}`,
    metaRight: r.notes.length ? `${r.notes.length} follow-up note${r.notes.length === 1 ? '' : 's'}` : undefined,
  }));
  const active = resolveActiveKey(list, selected);
  const r = (rows || []).find((x) => x.kind + x.id === active) || null;
  // the assistant reads a report when they open it (logged on the server)
  useEffect(() => {
    if (doctor || !r || r.report || read[r.id]) return;
    resultsService.read(r).then((rep) => setRead((x) => ({ ...x, [r.id]: rep }))).catch(() => undefined);
  }, [doctor, r, read]);
  const act = (fn: () => Promise<unknown>, done: string) => fn().then(() => { notify(done); setText(''); void load(); }).catch((e) => notify(resultError(e, 'Not saved.'), 'error'));
  return (
    <HmsMasterDetail
      listId={doctor ? 'doc-results-review' : 'ast-results-follow'} title={doctor ? 'Results to review' : 'Reports to follow up'} total={list.length} rows={list}
      description={doctor
        ? 'Reports of tests you ordered that no doctor has reviewed yet, so a patient who does not come back is not forgotten. Critical findings still come by phone.'
        : 'Reports of the doctors you assist that are not reviewed yet. Read them, remind the doctor, call the patient back or book the follow-up, and note each step. Only the doctor marks a report reviewed.'}
      search={search} onSearch={setSearch} searchPlaceholder="Search patient, UHID, test or doctor"
      selectedKey={active} onSelect={setSelected} primaryLabel="open" detailLabel="Report"
      emptyText={rows === null ? 'Loading…' : 'Nothing waiting. Every report is reviewed.'}
      renderDetail={() => !r ? <HmsEmpty>{rows === null ? 'Loading…' : 'Nothing waiting.'}</HmsEmpty> : (
        <>
          <HmsDetailHeader icon={FileText} title={`${r.patient} · ${r.test}`} subtitle={`${r.uhid} · ordered by ${r.orderedBy} · ${r.department} · visit ${r.visit}`}
            badge={r.overdue ? <HmsBadge tone="red">{r.daysWaiting} DAYS WAITING</HmsBadge> : <HmsBadge tone="amber">WAITING</HmsBadge>} />
          <HmsDetailBody>
            {r.overdue && <HmsNotice tone="red">Signed {r.daysWaiting} days ago and not reviewed.{doctor ? '' : ' Remind the doctor and make sure the patient is called back.'}</HmsNotice>}
            {(r.report || read[r.id]) && <HmsSection title="Report"><div style={{ padding: '10px 14px' }}><ReportText r={r.report ? r : { ...r, report: read[r.id] }} /></div></HmsSection>}
            <HmsSection title={`Follow-up · ${r.notes.length}`}>
              {r.notes.length ? r.notes.map((n, i) => <HmsRow key={i} label={n.text} hint={`${n.by} · ${when(n.at)}`} value="" last={i === r.notes.length - 1} />)
                : <HmsRow label="Nothing noted yet" value="—" last />}
            </HmsSection>
            <HmsField label="Add a follow-up note" htmlFor="res-note" hint="e.g. Reminded Dr. Raj · Called the patient, coming Friday · Follow-up booked 15 Nov">
              <input id="res-note" style={INPUT} value={text} onChange={(e) => setText(e.target.value)} />
            </HmsField>
            <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
              <HmsButton disabled={text.trim().length < 3} onClick={() => act(() => resultsService.note(r, text.trim()), 'Follow-up noted.')}>Add note</HmsButton>
              {doctor && <HmsButton variant="primary" onClick={() => act(() => resultsService.review(r, text.trim()), `${r.test} reviewed.`)}>Mark reviewed</HmsButton>}
            </div>
          </HmsDetailBody>
        </>
      )}
    />
  );
};

export default ResultsToReviewView;
