// Corrections to a completed consultation (13 Nov 2026): the doctor's completed consultations. The original note is
// read-only; a correction is added under it with the part corrected and the reason, signed and dated.
// New look (dates plan, 17 Dec 2026): the list shows the chosen dates (Today · Last 7 days · Last 30 days · Custom
// From–To; Last 7 days first) and the correction form opens in a pop-up from the footer. The old look keeps the last 90
// days and its inline form.
import React, { useEffect, useState } from 'react';
import { FilePen } from 'lucide-react';
import {
  HmsBadge, HmsButton, HmsChoiceChips, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal,
  HmsNotice, HmsRow, HmsSection, HMS, INPUT, TEXTAREA, resolveActiveKey,
} from '../hms';
import type { HmsListRow } from '../hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { resultError } from '../../services/resultsService';
import { ADDENDUM_PARTS, correctionsService } from '../../services/correctionsService';
import type { AddendumPart, PastConsultation } from '../../services/correctionsService';
import { rangeError, rangeFor } from './consultDates';
import type { DateChoice } from './consultDates';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

const DATE_CHOICES: { key: DateChoice; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'Last 7 days' },
  { key: 'month', label: 'Last 30 days' },
  { key: 'custom', label: 'Custom' },
];

export const PastConsultationsView: React.FC<{ notify: (m: string, t?: 'success' | 'error') => void }> = ({ notify }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [choice, setChoice] = useState<DateChoice>('week');
  const [custom, setCustom] = useState(() => rangeFor('week', new Date()));
  const [loaded, setLoaded] = useState<{ key: string; rows: PastConsultation[]; more: boolean; error: string } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [part, setPart] = useState<AddendumPart>('DIAGNOSIS');
  const [text, setText] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);

  const customError = choice === 'custom' ? rangeError(custom.from, custom.to) : '';
  const range = choice === 'custom' ? (customError ? null : custom) : rangeFor(choice, new Date());
  const key = v2 ? (range ? `${range.from}|${range.to}` : 'none') : 'old';
  useEffect(() => {
    if (v2 && !range) return undefined;   // wrong Custom dates: say so, do not ask the server
    let gone = false;
    correctionsService.mine(v2 ? range : undefined)
      .then((d) => { if (!gone) setLoaded({ key, rows: d.consultations, more: d.more, error: '' }); })
      // the server's own message, e.g. "At most a year at a time." (the range limit lives only on the server)
      .catch((e) => { if (!gone) setLoaded({ key, rows: [], more: false, error: resultError(e, 'Past consultations could not be loaded.') }); });
    return () => { gone = true; };   // a newer choice wins over an older answer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const rows = loaded && loaded.key === key ? loaded.rows : null;

  const q = search.trim().toLowerCase();
  const list: HmsListRow[] = (rows || []).filter((c) => !q || `${c.patient} ${c.uhid} ${c.diagnosis} ${c.visit}`.toLowerCase().includes(q)).map((c) => ({
    key: c.id, title: `${c.patient} · ${c.diagnosis || 'no diagnosis'}`,
    badge: c.addenda.length ? <HmsBadge tone="amber">{c.addenda.length} CORRECTION{c.addenda.length === 1 ? '' : 'S'}</HmsBadge> : undefined,
    sub: `${c.uhid} · ${c.department} · visit ${c.visit || '—'}`,
    metaLeft: day(c.date), metaRight: c.doctor,
  }));
  const active = resolveActiveKey(list, selected);
  const c = (rows || []).find((x) => x.id === active) || null;
  const save = () => {
    if (!c) return;
    setBusy(true);
    correctionsService.add(c.id, part, text.trim(), reason.trim())
      .then((row) => {
        setLoaded((l) => (l ? { ...l, rows: l.rows.map((x) => (x.id === row.id ? row : x)) } : l));
        setText(''); setReason(''); setAdding(false);
        notify('Correction added under the consultation.');
      })
      .catch((e) => notify(resultError(e, 'Correction not saved.'), 'error'))
      .finally(() => setBusy(false));
  };
  const canSave = !busy && text.trim().length >= 3 && reason.trim().length >= 5;

  const fields = (
    <>
      <HmsField label="Part corrected" htmlFor="add-part">
        <select id="add-part" style={INPUT} value={part} onChange={(e) => setPart(e.target.value as AddendumPart)}>
          {ADDENDUM_PARTS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
      </HmsField>
      {part === 'PRESCRIPTION' && <HmsNotice tone="amber">A correction does not change the medicines given. If the patient needs different medicines, write a new prescription; record here what was wrong and why.</HmsNotice>}
      <HmsField label="Correction" htmlFor="add-text" hint="What the record should say">
        <textarea id="add-text" style={{ ...TEXTAREA, minHeight: '60px' }} value={text} onChange={(e) => setText(e.target.value)} />
      </HmsField>
      <HmsField label="Reason" htmlFor="add-reason" hint="e.g. Scan reported after the visit · Typing error · Patient gave more history by phone">
        <input id="add-reason" style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} />
      </HmsField>
    </>
  );

  const dates = v2 ? (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', margin: '4px 0 10px' }}>
      <HmsChoiceChips label="Dates" items={DATE_CHOICES} value={choice} onChange={(k) => setChoice(k as DateChoice)} />
      {choice === 'custom' && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <label style={{ fontSize: '13px', color: HMS.textSecondary }}>From{' '}
            <input type="date" aria-label="From" style={{ ...INPUT, width: 'auto' }} value={custom.from} onChange={(e) => setCustom((r) => ({ ...r, from: e.target.value }))} />
          </label>
          <label style={{ fontSize: '13px', color: HMS.textSecondary }}>To{' '}
            <input type="date" aria-label="To" style={{ ...INPUT, width: 'auto' }} value={custom.to} onChange={(e) => setCustom((r) => ({ ...r, to: e.target.value }))} />
          </label>
        </div>
      )}
      {customError && <HmsNotice tone="amber">{customError}</HmsNotice>}
      {loaded?.key === key && loaded.error && <HmsNotice tone="amber">{loaded.error}</HmsNotice>}
      {rows && loaded?.more && <HmsNotice tone="blue">Showing the newest 300 — narrow the dates to see the rest.</HmsNotice>}
    </div>
  ) : undefined;

  return (
    <>
      <HmsMasterDetail
        listId="doc-past-consults" title="Past consultations" total={list.length} rows={list}
        description={v2
          ? 'Your completed consultations for the chosen dates. The original note is never changed: a correction is added under it, signed and dated, with the reason.'
          : 'Your completed consultations of the last 90 days. The original note is never changed: a correction is added under it, signed and dated, with the reason.'}
        search={search} onSearch={setSearch} searchPlaceholder="Search patient, UHID, diagnosis or visit"
        leftExtra={dates}
        selectedKey={active} onSelect={(k) => { setSelected(k); setText(''); setReason(''); setAdding(false); }} primaryLabel="open" detailLabel="Consultation"
        emptyText={rows === null ? (customError || 'Loading…') : v2 ? 'No consultations in these dates.' : 'No completed consultations in the last 90 days.'}
        renderDetail={() => !c ? <HmsEmpty>{rows === null ? (customError || 'Loading…') : 'Select a consultation.'}</HmsEmpty> : (
          <>
            <HmsDetailHeader icon={FilePen} title={`${c.patient} · ${c.diagnosis || 'no diagnosis'}`} subtitle={`${c.uhid} · ${c.department} · ${c.doctor} · ${day(c.date)} · visit ${c.visit || '—'}`} />
            <HmsDetailBody key={c.id}>
              <HmsSection title="Consultation (as signed)" defaultOpen>
                <HmsRow label="Complaint" value={c.complaint || '—'} />
                <HmsRow label="History" value={c.history || '—'} />
                <HmsRow label="Examination" value={c.examination || '—'} />
                <HmsRow label="Diagnosis" value={`${c.diagnosis || '—'}${c.icd10.length ? ` (${c.icd10.join(', ')})` : ''}`} />
                <HmsRow label="Advice" value={c.advice || '—'} last />
              </HmsSection>
              <HmsSection title={`Corrections · ${c.addenda.length}`} defaultOpen={!v2 || c.addenda.length > 0}>
                {c.addenda.length ? c.addenda.map((a, i) => (
                  <HmsRow key={a.id} label={`${a.partLabel}: ${a.text}`} hint={`Reason: ${a.reason} · ${a.by} · ${when(a.at)}`} value="" last={i === c.addenda.length - 1} />
                )) : <HmsRow label="No corrections" value="—" last />}
              </HmsSection>
              {!v2 && c.canAdd && (
                <>
                  {fields}
                  <div style={{ marginTop: '10px' }}>
                    <HmsButton variant="primary" disabled={!canSave} onClick={save}>Add correction</HmsButton>
                  </div>
                </>
              )}
              {!c.canAdd && <HmsNotice tone="blue">Only the treating doctor or the head of the department adds a correction.</HmsNotice>}
            </HmsDetailBody>
            {v2 && c.canAdd && (
              <HmsDetailFooter>
                <HmsButton variant="primary" icon={FilePen} onClick={() => setAdding(true)}>Add correction</HmsButton>
              </HmsDetailFooter>
            )}
          </>
        )}
      />
      {v2 && adding && c && (
        <HmsModal title="Add a correction" description={`${c.patient} · ${c.diagnosis || 'no diagnosis'} · ${day(c.date)}`} onClose={() => setAdding(false)} busy={busy}
          footer={<>
            <HmsButton onClick={() => setAdding(false)} disabled={busy}>Cancel</HmsButton>
            <HmsButton variant="primary" disabled={!canSave} onClick={save}>{busy ? 'Saving…' : 'Add correction'}</HmsButton>
          </>}>
          <div style={{ display: 'grid', gap: '12px' }}>{fields}</div>
        </HmsModal>
      )}
    </>
  );
};

export default PastConsultationsView;
