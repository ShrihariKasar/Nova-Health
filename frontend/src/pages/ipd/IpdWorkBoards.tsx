// IPD work boards in the new look (docs/HEALTHRAY_GAP.md section 18, second pass): the ward's medicine round (every
// patient's doses today) and the doctor round list (who has been seen today, specialist consults waiting). Choosing a
// row opens the patient record beside the board, on Medicines or Doctor. They read only what the record reads (each
// patient's doses and rounds) plus the consult list; the server decides what each role may see.
import React, { useEffect, useState } from 'react';
import { GitPullRequest, Search, X } from 'lucide-react';
import { HmsBadge, HmsButton, HmsCountChips, HmsNotice, HmsTable, PANEL } from '../../components/hms';
import type { HmsColumn, HmsTone } from '../../components/hms';
import { ipdService } from '../../services/ipdService';
import type { InpatientAdmissionRecord, InpatientCrossConsultationRecord } from '../../services/ipdService';
import { T } from '../../styles/tokens';
import { RecordCard } from './IpdChartGrid';
import { MED_ROUND_FILTERS, MED_ROUND_STATE, medRound, medRoundMatch, roundStatus, type MedRoundItem } from './ipdRules';

type Adm = InpatientAdmissionRecord;
const has = (q: string, ...parts: (string | null | undefined)[]) => !q || parts.join(' ').toLowerCase().includes(q.toLowerCase());
const hhmm = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const pill = (state: string, text: string) => (
  <span style={{ fontSize: T['fs-xs'], fontWeight: 700, padding: '1px 8px', borderRadius: T['r-pill'], whiteSpace: 'nowrap', background: `var(--st-${state}-bg)`, color: `var(--st-${state}-text)` }}>{text}</span>
);
const who = (name: string, line: React.ReactNode) => (
  <div style={{ minWidth: 0 }}>
    <div style={{ fontWeight: 700, color: T.text }}>{name}</div>
    <div style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>{line}</div>
  </div>
);

/** The board on the left, the chosen patient's record on the right (same frame as the Inpatients page). */
const Board: React.FC<{
  title: string; count: number; search: string; onSearch: (q: string) => void; placeholder: string; chips: React.ReactNode; note?: React.ReactNode;
  children: React.ReactNode; record: React.ReactNode; onClose: () => void;
}> = ({ title, count, search, onSearch, placeholder, chips, note, children, record, onClose }) => (
  <div style={{ display: 'grid', gridTemplateColumns: record ? 'minmax(0, 1fr) minmax(460px, 1.1fr)' : 'minmax(0, 1fr)', gap: '16px', alignItems: 'start' }}>
    <section aria-label={title} style={{ ...PANEL, padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: '16px', fontWeight: 700, color: T.text, margin: 0 }}>{title}</h2>
        <span style={{ fontSize: '12px', fontWeight: 700, padding: '0 8px', borderRadius: T['r-pill'], background: T['primary-tint'], color: T['primary-strong'] }}>{count}</span>
        <span style={{ flex: 1 }} />
        <label style={{ position: 'relative', flex: '0 1 300px', minWidth: '200px' }}>
          <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: T['text-muted'] }} />
          <input data-hms-search value={search} onChange={(e) => onSearch(e.target.value)} placeholder={placeholder} aria-label={placeholder}
            style={{ width: '100%', height: T['control-h'], padding: '0 12px 0 36px', border: `1px solid ${T['border-field']}`, borderRadius: T['r-control'], fontSize: '14px', boxSizing: 'border-box' }} />
        </label>
      </div>
      {chips}
      {note}
      {children}
    </section>
    {record && (
      <aside aria-label="Patient panel" style={{ ...PANEL, position: 'sticky', top: '16px', maxHeight: 'calc(100vh - 120px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '6px 6px 0' }}>
          <HmsButton size="sm" variant="ghost" icon={X} aria-label="Close Patient panel" onClick={onClose}>Close</HmsButton>
        </div>
        {record}
      </aside>
    )}
  </div>
);

/* ------------------------------------------------------------------ medicine round */

export const IpdMedRound: React.FC<{ admissions: Adm[]; renderRecord: (a: Adm) => React.ReactNode }> = ({ admissions, renderRecord }) => {
  const [items, setItems] = useState<MedRoundItem[] | null>(null);
  const [failed, setFailed] = useState(0);
  const [filter, setFilter] = useState('give');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    // the record's own dose list, read for each patient on the ward (no ward-wide list on the server)
    void Promise.all(admissions.map((a) => ipdService.getMarRecords(a.id).then((doses) => ({ a, doses, ok: true })).catch(() => ({ a, doses: [], ok: false }))))
      .then((rows) => { if (!live) return; setItems(medRound(rows, new Date())); setFailed(rows.filter((r) => !r.ok).length); });
    return () => { live = false; };
  }, [admissions]);

  const all = items || [];
  const shown = all.filter((x) => medRoundMatch(filter, x.state) && has(search, x.patient, x.bed, x.ward, x.medicine));
  const chosen = admissions.find((a) => a.id === selected);
  const cols: HmsColumn<MedRoundItem>[] = [
    { key: 'time', header: 'Time', width: '70px', mono: true, render: (x) => hhmm(x.time) },
    { key: 'patient', header: 'Patient · bed', render: (x) => who(x.patient, `Bed ${x.bed} · ${x.ward}`) },
    { key: 'medicine', header: 'Medicine', render: (x) => (
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>{x.medicine} {x.highAlert && <HmsBadge tone="red">High alert</HmsBadge>}</div>
        <div style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>{x.route}</div>
      </div>
    ) },
    { key: 'status', header: 'Status', width: '150px', render: (x) => (
      <div>{pill(MED_ROUND_STATE[x.state], x.status)}{x.by && !chosen && <div style={{ fontSize: T['fs-xs'], color: T['text-muted'], marginTop: '2px' }}>by {x.by}</div>}</div>
    ) },
  ];
  return (
    <Board title="Today's medicine round" count={all.length} search={search} onSearch={setSearch} placeholder="Search patient, bed or medicine"
      chips={<HmsCountChips label="Dose filter" value={filter} onChange={setFilter}
        items={MED_ROUND_FILTERS.map((f) => ({ key: f.key, label: f.label, state: f.state, count: items ? all.filter((x) => medRoundMatch(f.key, x.state)).length : undefined }))} />}
      note={failed > 0 ? <HmsNotice tone="amber">{failed} patient{failed === 1 ? "'s" : "s'"} doses could not be loaded. Refresh to try again.</HmsNotice> : undefined}
      record={chosen ? renderRecord(chosen) : null} onClose={() => setSelected(null)}>
      <HmsTable<MedRoundItem> caption="Today's medicine round" columns={cols} rows={shown} rowKey={(x) => x.key} loading={!items}
        selectedKey={shown.find((x) => x.admissionId === selected)?.key ?? null} onRowClick={(x) => setSelected(x.admissionId)}
        empty={search ? 'No dose matches this search.' : filter === 'give' ? 'Nothing to give right now.' : 'No doses here today.'} />
    </Board>
  );
};

/* ------------------------------------------------------------------ doctor round list */

type RoundRow = { a: Adm; seenToday: boolean; when: string; by: string };
const PRIORITY: Record<string, { label: string; tone: HmsTone }> = { STAT_EMERGENCY: { label: 'Emergency', tone: 'red' }, URGENT: { label: 'Urgent', tone: 'amber' }, ROUTINE: { label: 'Routine', tone: 'gray' } };

export const IpdRoundList: React.FC<{ admissions: Adm[]; renderRecord: (a: Adm) => React.ReactNode; badge: (a: Adm) => React.ReactNode; onConsultQueue: () => void }> = ({ admissions, renderRecord, badge, onConsultQueue }) => {
  const [rows, setRows] = useState<RoundRow[] | null>(null);
  const [consults, setConsults] = useState<InpatientCrossConsultationRecord[]>([]);
  const [filter, setFilter] = useState('not-seen');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const now = new Date();
    // the record's own round list, read for each patient on the ward
    void Promise.all(admissions.map((a) => ipdService.getRounds(a.id).then((r) => ({ a, ...roundStatus(r, now) })).catch(() => ({ a, ...roundStatus([], now) }))))
      .then((r) => { if (live) setRows(r.map(({ a, seenToday, when, by }) => ({ a, seenToday, when, by }))); });
    ipdService.getCrossConsultations().then((c) => { if (live) setConsults(c.filter((x) => x.status === 'REQUESTED' || x.status === 'ACKNOWLEDGED')); }).catch(() => undefined);
    return () => { live = false; };
  }, [admissions]);

  const all = rows || [];
  const FILTER: Record<string, (r: RoundRow) => boolean> = { 'not-seen': (r) => !r.seenToday, seen: (r) => r.seenToday, all: () => true };
  const shown = all.filter((r) => FILTER[filter](r) && has(search, r.a.patientName, r.a.bedNumber, r.a.wardName, r.a.doctor))
    .sort((x, y) => Number(x.seenToday) - Number(y.seenToday) || (y.a.latestMewsScore || 0) - (x.a.latestMewsScore || 0)
      || (x.a.bedNumber || '').localeCompare(y.a.bedNumber || '', undefined, { numeric: true }));
  const chosen = admissions.find((a) => a.id === selected);
  const cols: HmsColumn<RoundRow>[] = [
    { key: 'patient', header: 'Patient · bed', render: (r) => who(r.a.patientName, `Bed ${r.a.bedNumber || '—'} · ${r.a.wardName || '—'}`) },
    ...(chosen ? [] : [{ key: 'doctor', header: 'Consultant', render: (r: RoundRow) => <span style={{ color: T['text-secondary'] }}>{r.a.doctor || '—'}</span> }]),
    { key: 'last', header: 'Last round', render: (r) => (r.when ? <span style={{ whiteSpace: 'nowrap' }}>{r.when}<span style={{ color: T['text-muted'] }}> · {r.by}</span></span>
      : <span style={{ color: T['text-muted'], whiteSpace: 'nowrap' }}>No round yet</span>) },
    // with the record open the chips already say seen / not seen, so the column makes room
    ...(chosen ? [] : [{ key: 'status', header: 'Today', width: '130px', render: (r: RoundRow) => pill(r.seenToday ? 'done' : 'waiting', r.seenToday ? 'Seen today' : 'Not seen today') }]),
    { key: 'mews', header: 'MEWS', width: '150px', render: (r) => badge(r.a) },
  ];
  const waiting = consults.length;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {waiting > 0 && (
        <RecordCard title={`Specialist consults waiting (${waiting})`} note={<HmsButton size="sm" icon={GitPullRequest} onClick={onConsultQueue}>Consult queue</HmsButton>}>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {consults.slice(0, 5).map((c, i) => (
              <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '8px 0', borderTop: i ? `1px solid ${T.divider}` : undefined, fontSize: T['fs-sm'], flexWrap: 'wrap' }}>
                <b>{c.patientName}</b>
                <span style={{ color: T['text-secondary'] }}>Bed {c.bedNumber || '—'} · {c.targetSpecialty}</span>
                <HmsBadge tone={PRIORITY[c.priority]?.tone || 'gray'}>{PRIORITY[c.priority]?.label || c.priority}</HmsBadge>
                <span style={{ flex: 1 }} />
                <span style={{ color: T['text-muted'], fontSize: T['fs-xs'] }}>asked by {c.requestingDoctorName || '—'} · {new Date(c.requestedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
              </div>
            ))}
            {waiting > 5 && <span style={{ fontSize: T['fs-xs'], color: T['text-muted'], paddingTop: '4px' }}>and {waiting - 5} more in the consult queue</span>}
          </div>
        </RecordCard>
      )}
      <Board title="Doctor rounds" count={all.length} search={search} onSearch={setSearch} placeholder="Search patient, bed or doctor"
        chips={<HmsCountChips label="Round filter" value={filter} onChange={setFilter} items={[
          { key: 'not-seen', label: 'Not seen today', state: 'waiting', count: rows ? all.filter(FILTER['not-seen']).length : undefined },
          { key: 'seen', label: 'Seen today', state: 'done', count: rows ? all.filter(FILTER.seen).length : undefined },
          { key: 'all', label: 'All', count: rows ? all.length : undefined },
        ]} />}
        record={chosen ? renderRecord(chosen) : null} onClose={() => setSelected(null)}>
        <HmsTable<RoundRow> caption="Doctor rounds" columns={cols} rows={shown} rowKey={(r) => r.a.id} loading={!rows}
          selectedKey={selected} onRowClick={(r) => setSelected(r.a.id)}
          empty={search ? 'No patient matches this search.' : filter === 'not-seen' ? 'Every patient has been seen today.' : 'No patients here.'} />
      </Board>
    </div>
  );
};
