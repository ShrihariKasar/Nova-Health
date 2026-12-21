// Radiology reporting (radiology plan, phase 5): the radiologist's worklist (STAT first, overdue against the report
// target), the report on its template with the machine files beside it, sign-off, addenda (never overwriting), and
// critical findings that stay open until a read-back. Templates are edited by the Radiology Admin or a radiologist.
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, FilePen, PenLine, Phone, Plus, Save, ShieldCheck, Trash2 } from 'lucide-react';
import {
  PANEL, HmsBadge, HmsButton, HmsDetailBody, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal, HmsNotice,
  HmsRow, HmsSection, HmsStatStrip, HmsToggle, INPUT, TEXTAREA, resolveActiveKey,
} from '../../../components/hms';
import type { HmsListRow } from '../../../components/hms';
import { RecordFiles } from '../../../components/files/RecordFiles';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { PacsImagesRow } from './RadiologyPacs';
import { MODALITY_NAME, radiologyOrders, radiologyReports, serverMessage } from '../../../services/radiologyService';
import type { CriticalCall, RadOrder, RadState, RadTemplate, ReportSection, ReportingRow } from '../../../services/radiologyService';

type Notify = (message: string, tone?: 'success' | 'error') => void;
const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };
const COL: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '14px' };
const FILE_KINDS: [string, string][] = [['MACHINE_OUTPUT', 'Machine output'], ['DOSE_REPORT', 'Dose report'], ['KEY_IMAGE', 'Key image'], ['PRIOR_REPORT', 'Prior report']];
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const has = (q: string, ...p: (string | null | undefined)[]) => !q || p.join(' ').toLowerCase().includes(q.toLowerCase());

const useBusy = () => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>, fallback: string) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      return true;
    } catch (e) {
      setError(serverMessage(e, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
};

/* ------------------------------------------------------------------ report editor */

const ReportEditor: React.FC<{ order: RadOrder; isRadiologist: boolean; me: string; notify?: Notify; onSaved: () => void }> = ({ order, isRadiologist, me, notify, onSaved }) => {
  const r = order.report;
  const [sections, setSections] = useState<ReportSection[]>(r?.sections || []);
  const [critical, setCritical] = useState(!!r?.critical);
  const [finding, setFinding] = useState(r?.criticalFinding || '');
  const [takeOver, setTakeOver] = useState('');
  const [addendum, setAddendum] = useState('');
  const { busy, error, run } = useBusy();
  const signed = r?.status === 'SIGNED';
  const othersDraft = !!r && !signed && r.authorId !== me;
  const body = { sections: sections.map((s) => ({ key: s.key, text: s.text || '' })), critical, criticalFinding: finding, takeOverReason: takeOver };
  const start = () => void run(async () => { const o = await radiologyReports.act(order.id, { action: 'draft', sections: [] }); setSections(o.report?.sections || []); onSaved(); }, 'The report could not be started.');
  if (!r && !isRadiologist) return <HmsSection title="Report"><HmsEmpty>Not reported yet.</HmsEmpty></HmsSection>;
  if (!r) return <HmsSection title="Report"><HmsButton variant="primary" icon={FilePen} disabled={busy} onClick={start}>Start report</HmsButton>{error && <div role="alert" style={ERR}>{error}</div>}</HmsSection>;

  if (signed) {
    return (
      <HmsSection title={`Report · signed by ${r.signedBy} · ${when(r.signedAt || '')}`}>
        {r.sections.filter((s) => (s.text || '').trim()).map((s) => <HmsRow key={s.key} label={s.label} hint={<span style={{ whiteSpace: 'pre-wrap' }}>{s.text}</span>} />)}
        {r.critical && <HmsNotice tone="red">Critical finding: {r.criticalFinding}</HmsNotice>}
        {r.addenda.map((a) => <HmsNotice key={a.id} tone="blue">Addendum by {a.by}, {when(a.at)}: {a.text}</HmsNotice>)}
        {isRadiologist && (
          <div style={COL}>
            <HmsField label="Addendum" htmlFor="rp-add" hint="A signed report is never changed; an addendum is added below it"><textarea id="rp-add" style={TEXTAREA} value={addendum} onChange={(e) => setAddendum(e.target.value)} /></HmsField>
            <div><HmsButton icon={Plus} disabled={busy || addendum.trim().length < 5}
              onClick={() => void run(async () => { await radiologyReports.act(order.id, { action: 'addendum', text: addendum.trim() }); setAddendum(''); notify?.('Addendum added.'); onSaved(); }, 'The addendum could not be added.')}>Add addendum</HmsButton></div>
          </div>
        )}
        {error && <div role="alert" style={ERR}>{error}</div>}
      </HmsSection>
    );
  }

  return (
    <HmsSection title={`Report draft · ${r.templateName || 'template'} · ${r.author}`}>
      <HmsNotice tone="amber">Draft: not released to anyone until you sign it.</HmsNotice>
      {sections.map((s, i) => (
        <HmsField key={s.key} label={s.label} htmlFor={`rp-${s.key}`} required={s.required}>
          <textarea id={`rp-${s.key}`} style={{ ...TEXTAREA, minHeight: s.key === 'findings' ? '140px' : '84px' }} disabled={!isRadiologist || othersDraft}
            value={s.text || ''} onChange={(e) => setSections((x) => x.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)))} />
        </HmsField>
      ))}
      {isRadiologist && !othersDraft && (
        <>
          <HmsToggle checked={critical} onChange={setCritical} label="Critical finding: call the ordering clinician" showLabel />
          {critical && <HmsField label="Critical finding (for the call-back)" htmlFor="rp-crit" required><input id="rp-crit" style={INPUT} value={finding} onChange={(e) => setFinding(e.target.value)} /></HmsField>}
        </>
      )}
      {othersDraft && isRadiologist && (
        <HmsField label={`Take over ${r.author}'s draft`} htmlFor="rp-to" hint="Say why (at least 5 characters); it is recorded">
          <div style={{ display: 'flex', gap: '8px' }}>
            <input id="rp-to" style={INPUT} value={takeOver} onChange={(e) => setTakeOver(e.target.value)} />
            <HmsButton disabled={busy || takeOver.trim().length < 5} onClick={() => void run(async () => { await radiologyReports.act(order.id, { action: 'draft', ...body }); notify?.('Draft taken over.'); onSaved(); }, 'Could not take over.')}>Take over</HmsButton>
          </div>
        </HmsField>
      )}
      {isRadiologist && !othersDraft && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <HmsButton icon={Save} disabled={busy} onClick={() => void run(async () => { await radiologyReports.act(order.id, { action: 'draft', ...body }); notify?.('Draft saved.'); onSaved(); }, 'The draft could not be saved.')}>Save draft</HmsButton>
          <HmsButton variant="primary" icon={PenLine} disabled={busy || (critical && finding.trim().length < 5)}
            onClick={() => void run(async () => { await radiologyReports.act(order.id, { action: 'sign', ...body }); notify?.(critical ? 'Report signed: critical call-back opened.' : 'Report signed.'); onSaved(); }, 'The report could not be signed.')}>Sign report</HmsButton>
        </div>
      )}
      {error && <div role="alert" style={ERR}>{error}</div>}
    </HmsSection>
  );
};

/* ------------------------------------------------------------------ reporting worklist */

// new look: the to-report list splits into studies nobody has started (Scanned) and drafts (Reported)
const PART: Record<'all' | 'new' | 'draft', (r: ReportingRow) => boolean> = { all: () => true, new: (r) => !r.draftBy, draft: (r) => !!r.draftBy };

export const ReportingView: React.FC<{ state: RadState; notify?: Notify; initialFilter?: string }> = ({ state, notify, initialFilter }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [scope, setScope] = useState<'todo' | 'signed'>(initialFilter === 'signed' ? 'signed' : 'todo');
  const [part, setPart] = useState<keyof typeof PART>(initialFilter === 'new' || initialFilter === 'draft' ? initialFilter : 'all');
  const [rows, setRows] = useState<ReportingRow[] | null>(null);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<RadOrder | null>(null);
  const [rev, setRev] = useState(0);
  const isRadiologist = state.myRole === 'RADIOLOGIST';
  const load = useCallback(() => radiologyReports.worklist(scope).then(setRows).catch(() => setRows([])), [scope]);
  useEffect(() => { void load(); }, [load]);
  const shown = (rows || []).filter((r) => (scope === 'signed' || PART[part](r)) && has(search, r.accession, r.patient.name, r.patient.uhid, r.study.name));
  const todoCount = (k: keyof typeof PART) => (scope === 'todo' ? (rows || []).filter(PART[k]).length : 0);
  const list: HmsListRow[] = shown.map((r) => ({
    key: r.id, title: `${r.patient.name} · ${r.study.name}`,
    badge: <HmsBadge tone={r.critical ? 'red' : r.priority === 'STAT' ? 'red' : r.overdue ? 'amber' : r.signedBy ? 'green' : 'gray'}>{r.critical ? 'CRITICAL' : r.signedBy ? 'SIGNED' : r.priority !== 'ROUTINE' ? r.priority : r.overdue ? 'OVERDUE' : r.draftBy ? 'DRAFT' : 'TO REPORT'}</HmsBadge>,
    sub: `${r.accession} · ${r.patient.uhid} · ${MODALITY_NAME[r.study.modality] || r.study.modality}`,
    metaLeft: r.signedBy ? `Signed by ${r.signedBy}` : r.draftBy ? `Draft: ${r.draftBy}${r.mine ? ' (you)' : ''}` : `Scanned ${when(r.scannedAt)}`,
    metaRight: scope === 'todo' ? `due ${when(r.dueAt)}` : '',
  }));
  const activeKey = resolveActiveKey(list, selected);
  useEffect(() => { if (activeKey) radiologyOrders.detail(activeKey).then(setDetail).catch(() => setDetail(null)); }, [activeKey, rows, rev]);
  const o = detail && detail.id === activeKey ? detail : null;
  const saved = () => { setRev((x) => x + 1); void load(); };
  const lastScan = o?.scans?.find((s) => s.status === 'COMPLETED');
  return (
    <HmsMasterDetail listId="rad-report" title="Reporting worklist" total={rows?.length || 0} rows={list} search={search} onSearch={setSearch}
      description="Scanned studies waiting for a report, STAT first, then overdue against each study's report target. Only a radiologist writes and signs."
      searchPlaceholder="Search accession, patient, UHID or study"
      layout="table" tableHeaders={{ title: 'Patient · study', metaLeft: 'Scanned / draft', metaRight: scope === 'todo' ? 'Report due' : undefined, badge: 'Status' }}
      pills={v2 ? [
        { key: 'all', label: 'To report', count: todoCount('all'), tone: scope === 'todo' && rows?.some((r) => r.overdue) ? 'amber' : undefined },
        { key: 'new', label: 'Not started', count: todoCount('new') }, { key: 'draft', label: 'Draft', count: todoCount('draft') },
        { key: 'signed', label: 'Signed, 7 days', count: scope === 'signed' ? rows?.length || 0 : 0 }]
        : [{ key: 'todo', label: 'To report', count: scope === 'todo' ? rows?.length || 0 : 0, tone: rows?.some((r) => r.overdue) ? 'amber' : undefined }, { key: 'signed', label: 'Signed, 7 days', count: scope === 'signed' ? rows?.length || 0 : 0 }]}
      activePill={v2 ? (scope === 'signed' ? 'signed' : part) : scope}
      onPill={(k) => {
        const next = k === 'signed' ? 'signed' : 'todo';
        if (v2 && k !== 'signed' && k !== 'todo') setPart(k as keyof typeof PART);
        setSelected(null);
        if (next !== scope) { setScope(next); setRows(null); }
      }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="open" detailLabel="Report" emptyText={rows === null ? 'Loading…' : scope === 'todo' ? 'Nothing waiting for a report.' : 'No report signed in the last 7 days.'}
      renderDetail={() => {
        if (!o) return <HmsEmpty>{activeKey ? 'Loading…' : 'Select a study to report.'}</HmsEmpty>;
        return (
          <>
            <HmsDetailHeader icon={FilePen} title={`${o.patient.name} · ${o.study.name}`} badge={<HmsBadge tone={o.priority === 'STAT' ? 'red' : 'gray'}>{o.priority}</HmsBadge>}
              subtitle={`${o.accession} · ${o.patient.uhid} · ${o.patient.gender}${o.patient.age !== null ? ` · ${o.patient.age} y` : ''}`} />
            <HmsStatStrip items={[
              { label: 'Indication', value: o.indication ? o.indication.slice(0, 40) : '—' },
              { label: 'Scan', value: lastScan ? `${lastScan.machine} · ${when(lastScan.endedAt || lastScan.startedAt)}` : '—', note: lastScan?.operator },
              { label: 'Dose', value: lastScan?.dose.dlpMgyCm ? `${lastScan.dose.dlpMgyCm} mGy·cm` : '—' },
              { label: 'Contrast', value: lastScan?.contrast ? `${lastScan.contrast.agent} ${lastScan.contrast.volumeMl} ml` : 'No' },
            ]} />
            <HmsDetailBody>
              {o.criticalFinding && <HmsNotice tone={o.criticalFinding.acknowledged ? 'green' : 'red'}>Critical: {o.criticalFinding.finding} · {o.criticalFinding.acknowledged ? `read back by ${o.criticalFinding.receivedBy}` : `open ${o.criticalFinding.minutesOpen} min — see Critical findings`}</HmsNotice>}
              {lastScan?.notes && <HmsNotice tone="blue">Technologist: {lastScan.notes}</HmsNotice>}
              <PacsImagesRow key={`px-${o.id}`} orderId={o.id} />
              <RecordFiles key={`rf-${o.id}`} ownerType="radiology.order" ownerId={o.id} kinds={FILE_KINDS} canUpload={isRadiologist} maxMb={state.settings.uploadMaxMb} notify={notify} />
              <HmsNotice tone="blue">The machine files are evidence beside the report; they are never the report.</HmsNotice>
              <ReportEditor key={`${o.id}-${o.report?.updatedAt || 'new'}-${o.report?.addenda.length || 0}`} order={o} isRadiologist={isRadiologist} me={state.me} notify={notify} onSaved={saved} />
            </HmsDetailBody>
          </>
        );
      }} />
  );
};

/* ------------------------------------------------------------------ critical findings */

export const CriticalView: React.FC<{ state: RadState; notify?: Notify }> = ({ state, notify }) => {
  const [rows, setRows] = useState<CriticalCall[] | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'attempt' | 'ack'; c: CriticalCall } | null>(null);
  const load = useCallback(() => radiologyReports.critical().then(setRows).catch(() => setRows([])), []);
  useEffect(() => { void load(); }, [load]);
  const open = (rows || []).filter((r) => !r.acknowledged);
  const closed = (rows || []).filter((r) => r.acknowledged).slice(0, 20);
  const row = (c: CriticalCall, i: number, arr: CriticalCall[]) => (
    <HmsRow key={c.id} last={i === arr.length - 1} label={`${c.accession} · ${c.patient} · ${c.study}`}
      hint={[c.finding, `to ${c.orderingClinician || 'the ordering clinician'}`, `raised by ${c.raisedBy} ${when(c.raisedAt)}`,
        c.attempts.length && `${c.attempts.length} call attempt${c.attempts.length === 1 ? '' : 's'}`,
        c.escalations.length && `escalated: ${c.escalations.map((e) => `${e.label}${e.noOneAvailable ? ' (no one available)' : ''}`).join(' → ')}`,
        c.acknowledged && `read back by ${c.receivedBy} (${c.receivedRole}) ${when(c.acknowledgedAt || '')}`].filter(Boolean).join(' · ')}
      value={c.acknowledged ? <HmsBadge tone="green">{`CLOSED · ${c.minutesOpen} MIN`}</HmsBadge> : (
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          <HmsBadge tone={c.overdue ? 'red' : 'amber'}>{`${c.minutesOpen} / ${c.windowMinutes} MIN`}</HmsBadge>
          <HmsButton size="sm" icon={Phone} onClick={() => setDialog({ kind: 'attempt', c })}>No answer</HmsButton>
          <HmsButton size="sm" variant="primary" icon={ShieldCheck} onClick={() => setDialog({ kind: 'ack', c })}>Read back</HmsButton>
        </div>)} />
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ ...PANEL, padding: '18px 20px' }}>
        <HmsSection title={`Open critical findings · ${open.length}`}>
          <HmsNotice tone="blue">Call the ordering clinician and record the read-back. If no one acknowledges within {state.settings.criticalAckMinutes} minutes it escalates: radiologists and the doctor again, then the Radiology Admin, then the Hospital Admin.</HmsNotice>
          {rows === null ? <HmsEmpty>Loading…</HmsEmpty> : open.length === 0 ? <HmsEmpty>No open critical finding.</HmsEmpty> : open.map(row)}
        </HmsSection>
      </div>
      <div style={{ ...PANEL, padding: '18px 20px' }}>
        <HmsSection title="Recently closed" defaultOpen={false}>{closed.length === 0 ? <HmsEmpty>None.</HmsEmpty> : closed.map(row)}</HmsSection>
      </div>
      {dialog && <CriticalDialog kind={dialog.kind} c={dialog.c} onClose={() => setDialog(null)} onDone={(m) => { notify?.(m); void load(); }} />}
    </div>
  );
};

const CriticalDialog: React.FC<{ kind: 'attempt' | 'ack'; c: CriticalCall; onClose: () => void; onDone: (m: string) => void }> = ({ kind, c, onClose, onDone }) => {
  const [outcome, setOutcome] = useState('');
  const [note, setNote] = useState('');
  const [who, setWho] = useState(c.orderingClinician || '');
  const [whoRole, setWhoRole] = useState('');
  const [readBack, setReadBack] = useState(false);
  const { busy, error, run } = useBusy();
  const ack = kind === 'ack';
  return (
    <HmsModal title={ack ? 'Record the read-back' : 'Record a call attempt'} onClose={onClose} busy={busy} description={`${c.accession} · ${c.patient}: ${c.finding}`}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Back</HmsButton>
        <HmsButton variant="primary" disabled={busy || (ack ? (who.trim().length < 3 || whoRole.trim().length < 2 || !readBack) : !outcome)}
          onClick={() => void run(async () => {
            await radiologyReports.criticalAct(c.id, ack ? { action: 'acknowledge', receivedBy: who, receivedRole: whoRole, readBack } : { action: 'attempt', outcome, note });
            onDone(ack ? 'Read-back recorded: call-back closed.' : 'Call attempt recorded.');
            onClose();
          }, 'It could not be recorded.')}>{busy ? 'Saving…' : ack ? 'Close call-back' : 'Record'}</HmsButton></>}>
      <div style={COL}>
        {ack ? (
          <>
            <HmsField label="Received by" htmlFor="cr-w" required><input id="cr-w" style={INPUT} value={who} onChange={(e) => setWho(e.target.value)} /></HmsField>
            <HmsField label="Their role" htmlFor="cr-r" required hint="e.g. OPD doctor, duty medical officer"><input id="cr-r" style={INPUT} value={whoRole} onChange={(e) => setWhoRole(e.target.value)} /></HmsField>
            <HmsToggle checked={readBack} onChange={setReadBack} label="They repeated the finding back correctly" showLabel />
          </>
        ) : (
          <>
            <HmsField label="Outcome" htmlFor="cr-o" required>
              <select id="cr-o" style={INPUT} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
                <option value="">Choose…</option><option value="NO_ANSWER">No answer</option><option value="BUSY">Busy</option><option value="LEFT_MESSAGE">Left a message</option><option value="WRONG_CONTACT">Wrong contact</option>
              </select>
            </HmsField>
            <HmsField label="Note" htmlFor="cr-n"><input id="cr-n" style={INPUT} value={note} onChange={(e) => setNote(e.target.value)} /></HmsField>
          </>
        )}
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

/* ------------------------------------------------------------------ templates */

export const TemplatesView: React.FC<{ state: RadState; notify?: Notify }> = ({ state, notify }) => {
  const [rows, setRows] = useState<RadTemplate[] | null>(null);
  const [edit, setEdit] = useState<RadTemplate | 'new' | null>(null);
  const canEdit = ['DEPARTMENT_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN', 'RADIOLOGIST'].includes(state.myRole);
  const load = useCallback(() => radiologyReports.templates().then(setRows).catch(() => setRows([])), []);
  useEffect(() => { void load(); }, [load]);
  return (
    <div style={{ ...PANEL, padding: '18px 20px', maxWidth: '860px' }}>
      <HmsSection title="Report templates" right={canEdit ? <HmsButton size="sm" variant="primary" icon={Plus} onClick={() => setEdit('new')}>New</HmsButton> : undefined}>
        <HmsNotice tone="amber">Starter templates (headings with free text). Replace them with the radiologists' own; a study's template wins over its modality's.</HmsNotice>
        {rows === null ? <HmsEmpty>Loading…</HmsEmpty> : rows.map((t, i) => (
          <HmsRow key={t.id} last={i === rows.length - 1} label={t.name}
            hint={`${t.studyName ? `Study: ${t.studyName}` : `Modality: ${MODALITY_NAME[t.modality || ''] || t.modality}`} · ${t.sections.map((s) => `${s.label}${s.required ? '*' : ''}`).join(', ')}`}
            value={<div style={{ display: 'flex', gap: '6px' }}><HmsBadge tone={t.active ? 'green' : 'gray'}>{t.active ? 'ACTIVE' : 'OFF'}</HmsBadge>{canEdit && <HmsButton size="sm" onClick={() => setEdit(t)}>Edit</HmsButton>}</div>} />
        ))}
      </HmsSection>
      {edit && <TemplateDialog state={state} t={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={(m) => { notify?.(m); void load(); }} />}
    </div>
  );
};

const TemplateDialog: React.FC<{ state: RadState; t: RadTemplate | null; onClose: () => void; onDone: (m: string) => void }> = ({ state, t, onClose, onDone }) => {
  const [name, setName] = useState(t?.name || '');
  const [scope, setScope] = useState(t?.study ? `study:${t.study}` : `mod:${t?.modality || 'XR'}`);
  const [active, setActive] = useState(t?.active ?? true);
  const [sections, setSections] = useState<ReportSection[]>(t?.sections || [{ key: 'findings', label: 'Findings', required: true }, { key: 'impression', label: 'Impression', required: true }]);
  const { busy, error, run } = useBusy();
  const upd = (i: number, patch: Partial<ReportSection>) => setSections((x) => x.map((y, j) => (j === i ? { ...y, ...patch } : y)));
  const body = { name, active, sections, ...(scope.startsWith('study:') ? { studyId: scope.slice(6) } : { modality: scope.slice(4) }) };
  return (
    <HmsModal title={t ? `Edit ${t.name}` : 'New report template'} onClose={onClose} busy={busy} width={680}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="primary" icon={Save} disabled={busy || name.trim().length < 3}
          onClick={() => void run(async () => { await radiologyReports.saveTemplate(body, t?.id); onDone('Template saved.'); onClose(); }, 'The template could not be saved.')}>{busy ? 'Saving…' : 'Save'}</HmsButton></>}>
      <div style={COL}>
        <HmsField label="Name" htmlFor="tp-n" required><input id="tp-n" style={INPUT} value={name} onChange={(e) => setName(e.target.value)} /></HmsField>
        <HmsField label="For" htmlFor="tp-s" required>
          <select id="tp-s" style={INPUT} value={scope} onChange={(e) => setScope(e.target.value)}>
            {state.modalities.map((m) => <option key={m.code} value={`mod:${m.code}`}>All {MODALITY_NAME[m.code] || m.name} studies</option>)}
            {state.studies.map((s) => <option key={s.id} value={`study:${s.id}`}>Study: {s.name}</option>)}
          </select>
        </HmsField>
        <HmsSection title="Sections" right={<HmsButton size="sm" icon={Plus} onClick={() => setSections((x) => [...x, { key: '', label: '', required: false }])}>Add</HmsButton>}>
          {sections.map((s, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto 36px', gap: '8px', alignItems: 'center', marginBottom: '8px' }}>
              <input aria-label="Heading" style={INPUT} value={s.label} placeholder="Heading" onChange={(e) => upd(i, { label: e.target.value })} />
              <HmsToggle checked={!!s.required} onChange={(v) => upd(i, { required: v })} label="Required" showLabel />
              <HmsButton size="sm" icon={Trash2} aria-label="Remove" onClick={() => setSections((x) => x.filter((_, j) => j !== i))} />
            </div>
          ))}
        </HmsSection>
        <HmsToggle checked={active} onChange={setActive} label="Active" showLabel />
        {!active && <HmsNotice tone="amber"><AlertTriangle size={14} aria-hidden /> Switched off: new reports fall back to the modality's template.</HmsNotice>}
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};
