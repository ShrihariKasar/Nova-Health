// Radiology scanning (radiology plan, phase 4): the technologist's worklist (checked-in → scanning → scanned), the
// scan panel (patient re-identified at the machine, exposures and repeats with reasons, contrast, dose, consumables
// from the Radiology store, abandon) and machine output uploads. The server checks every rule; its message is shown.
import React, { useCallback, useEffect, useState } from 'react';
import { Ban, CheckCircle2, Play, Plus, RotateCcw, ScanLine, Trash2, Wrench } from 'lucide-react';
import {
  HmsBadge, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal, HmsNotice,
  HmsRow, HmsSection, HmsStatStrip, INPUT, TEXTAREA, resolveActiveKey,
} from '../../../components/hms';
import type { HmsListRow, HmsTone } from '../../../components/hms';
import { RecordFiles } from '../../../components/files/RecordFiles';
import { PacsImagesRow } from './RadiologyPacs';
import { MODALITY_NAME, radiologyOrders, radiologyScans, serverMessage } from '../../../services/radiologyService';
import type { Downtime, RadMachine, RadOrder, RadScan, RadState, StoreItem } from '../../../services/radiologyService';

type Notify = (message: string, tone?: 'success' | 'error') => void;
const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };
const COL: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '14px' };
const GRID2: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' };
const OPERATORS = ['RADIOGRAPHER', 'RADIOLOGIST'];
const STAFF_UPLOAD = ['RADIOGRAPHER', 'RADIOLOGIST', 'RADIOLOGY_FRONT_DESK', 'DEPARTMENT_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'];
const MACHINE_FILE_KINDS: [string, string][] = [['MACHINE_OUTPUT', 'Machine output (PDF)'], ['DOSE_REPORT', 'Dose report'], ['KEY_IMAGE', 'Key image']];
const STATUS_TONE: Record<string, HmsTone> = { ARRIVED: 'blue', SCANNING: 'amber', SCANNED: 'green' };
const time = (s: string) => new Date(s).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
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

/* ------------------------------------------------------------------ dialogs */

const StartDialog: React.FC<{ order: RadOrder; machines: RadMachine[]; onClose: () => void; onDone: (m: string) => void }> = ({ order, machines, onClose, onDone }) => {
  const fit = machines.filter((m) => m.modality === order.study.modality && m.status === 'IN_SERVICE');
  const [machineId, setMachine] = useState(order.booking?.machineId && fit.some((m) => m.id === order.booking?.machineId) ? order.booking.machineId : fit[0]?.id || '');
  const [uhid, setUhid] = useState('');
  const [dob, setDob] = useState('');
  const { busy, error, run } = useBusy();
  return (
    <HmsModal title={`Start ${order.study.name}`} onClose={onClose} busy={busy}
      description="Identify the patient at the machine: scan or type the wristband UHID and ask the date of birth. Do not copy them from this screen."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="primary" icon={Play} disabled={busy || !machineId || !uhid.trim() || !dob}
          onClick={() => void run(async () => { await radiologyScans.act(order.id, { action: 'start', machineId, uhid: uhid.trim(), dob }); onDone('Scan started.'); onClose(); }, 'The scan could not start.')}>
          {busy ? 'Checking…' : 'Confirm patient & start'}</HmsButton></>}>
      <div style={COL}>
        <HmsField label="Machine" htmlFor="st-m" required>
          <select id="st-m" style={INPUT} value={machineId} onChange={(e) => setMachine(e.target.value)}>
            {fit.map((m) => <option key={m.id} value={m.id}>{m.code} · {m.name}{m.room ? ` · room ${m.room.number}` : ''}</option>)}
          </select>
        </HmsField>
        {fit.length === 0 && <HmsNotice tone="red">No {MODALITY_NAME[order.study.modality]} machine is in service.</HmsNotice>}
        <div style={GRID2}>
          <HmsField label="UHID from the wristband" htmlFor="st-u" required><input id="st-u" autoComplete="off" style={INPUT} value={uhid} onChange={(e) => setUhid(e.target.value)} /></HmsField>
          <HmsField label="Date of birth (asked)" htmlFor="st-d" required><input id="st-d" type="date" style={INPUT} value={dob} onChange={(e) => setDob(e.target.value)} /></HmsField>
        </div>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const TextDialog: React.FC<{ title: string; description: string; label: string; action: string; danger?: boolean; onClose: () => void; onSubmit: (t: string) => Promise<boolean>; busy: boolean; error: string }> = ({
  title, description, label, action, danger, onClose, onSubmit, busy, error,
}) => {
  const [t, setT] = useState('');
  return (
    <HmsModal title={title} description={description} onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Back</HmsButton>
        <HmsButton variant={danger ? 'danger' : 'primary'} disabled={busy || t.trim().length < 5} onClick={() => void onSubmit(t.trim()).then((ok) => ok && onClose())}>{busy ? 'Saving…' : action}</HmsButton></>}>
      <div style={COL}>
        <HmsField label={label} htmlFor="sc-t" required hint="At least 5 characters"><textarea id="sc-t" style={TEXTAREA} value={t} onChange={(e) => setT(e.target.value)} /></HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const CompleteDialog: React.FC<{ order: RadOrder; store: StoreItem[]; onClose: () => void; onDone: (m: string) => void }> = ({ order, store, onClose, onDone }) => {
  const mod = order.study.modality;
  const [f, setF] = useState({ contrastAgent: '', contrastVolumeMl: '', contrastLot: '', contrastReaction: '', dlpMgyCm: '', ctdiVolMgy: '', dap: '', fluoroSeconds: '', notes: '' });
  const [lines, setLines] = useState<{ itemId: string; qty: string }[]>([]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const { busy, error, run } = useBusy();
  const bad = (order.study.contrast && (!f.contrastAgent.trim() || !(Number(f.contrastVolumeMl) > 0) || !f.contrastReaction)) || (mod === 'CT' && f.dlpMgyCm === '')
    || lines.some((l) => !l.itemId || !(Number(l.qty) > 0));
  const input = (k: keyof typeof f, label: string, type = 'text', required = false) => (
    <HmsField label={label} htmlFor={`cp-${k}`} required={required}><input id={`cp-${k}`} type={type} step="any" style={INPUT} value={f[k]} onChange={set(k)} /></HmsField>
  );
  return (
    <HmsModal title={`Complete ${order.study.name}`} onClose={onClose} busy={busy} width={680}
      description="Consumables are taken from the Radiology store once, now. Upload the machine output (PDF, dose report, key images) on the order."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="primary" icon={CheckCircle2} disabled={busy || bad}
          onClick={() => void run(async () => {
            await radiologyScans.act(order.id, { action: 'complete', ...f, consumables: lines.map((l) => ({ itemId: l.itemId, qty: Number(l.qty) })) });
            onDone('Scan completed: on the radiologist\'s list.');
            onClose();
          }, 'The scan could not be completed.')}>{busy ? 'Saving…' : 'Complete scan'}</HmsButton></>}>
      <div style={COL}>
        {order.study.contrast && (
          <div style={GRID2}>
            {input('contrastAgent', 'Contrast agent', 'text', true)}
            {input('contrastVolumeMl', 'Volume (ml)', 'number', true)}
            {input('contrastLot', 'Lot / batch')}
            <HmsField label="Reaction" htmlFor="cp-r" required>
              <select id="cp-r" style={INPUT} value={f.contrastReaction} onChange={set('contrastReaction')}><option value="">Choose…</option><option value="NONE">None</option><option value="MILD">Mild</option><option value="MODERATE">Moderate</option><option value="SEVERE">Severe</option></select>
            </HmsField>
          </div>
        )}
        {(f.contrastReaction === 'MODERATE' || f.contrastReaction === 'SEVERE') && <HmsNotice tone="red">Treat the patient first. A moderate or severe reaction is flagged in the audit trail; report it as an incident too.</HmsNotice>}
        {mod === 'CT' && <div style={GRID2}>{input('dlpMgyCm', 'DLP (mGy·cm)', 'number', true)}{input('ctdiVolMgy', 'CTDIvol (mGy)', 'number')}</div>}
        {mod === 'XR' && <div style={GRID2}>{input('dap', 'DAP', 'number')}{input('fluoroSeconds', 'Fluoroscopy time (s)', 'number')}</div>}
        <HmsSection title="Consumables used" right={<HmsButton size="sm" icon={Plus} disabled={!store.length} onClick={() => setLines((x) => [...x, { itemId: store[0]?.itemId || '', qty: '1' }])}>Add</HmsButton>}>
          {store.length === 0 ? <HmsEmpty>The Radiology store holds nothing yet: stock it from Central Inventory by requisition.</HmsEmpty>
            : lines.length === 0 ? <HmsEmpty>None recorded.</HmsEmpty>
              : lines.map((l, i) => (
                <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 90px 36px', gap: '8px', marginBottom: '8px' }}>
                  <select aria-label="Item" style={INPUT} value={l.itemId} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, itemId: e.target.value } : y)))}>
                    {store.map((s) => <option key={s.itemId} value={s.itemId}>{s.name} · {s.onHand} {s.unit} left</option>)}
                  </select>
                  <input aria-label="Quantity" type="number" min={1} style={INPUT} value={l.qty} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, qty: e.target.value } : y)))} />
                  <HmsButton size="sm" icon={Trash2} aria-label="Remove" onClick={() => setLines((x) => x.filter((_, j) => j !== i))} />
                </div>
              ))}
        </HmsSection>
        <HmsField label="Technologist notes" htmlFor="cp-n"><textarea id="cp-n" style={TEXTAREA} value={f.notes} onChange={set('notes')} /></HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

/* ------------------------------------------------------------------ scan panel */

const ScanSummary: React.FC<{ s: RadScan }> = ({ s }) => (
  <HmsRow label={`${s.machine} · ${s.operator} · ${time(s.startedAt)}${s.endedAt ? `–${time(s.endedAt)}` : ''}`}
    hint={[`${s.exposures} exposure${s.exposures === 1 ? '' : 's'}`, s.repeats.length && `repeats: ${s.repeats.map((r) => r.reason).join('; ')}`,
      s.dose.dlpMgyCm && `DLP ${s.dose.dlpMgyCm} mGy·cm`, s.contrast && `${s.contrast.agent} ${s.contrast.volumeMl} ml (${s.contrast.reaction.toLowerCase()})`,
      s.consumables.length && `used ${s.consumables.map((c) => `${c.qty} × ${c.name}`).join(', ')}`, s.abandonReason && `abandoned: ${s.abandonReason}`]
      .filter(Boolean).join(' · ')}
    value={<HmsBadge tone={s.status === 'COMPLETED' ? 'green' : s.status === 'ABANDONED' ? 'gray' : 'amber'}>{s.status.replace('_', ' ')}</HmsBadge>} />
);

type Dialog = { kind: 'start' | 'complete' | 'repeat' | 'abandon'; order: RadOrder } | null;

export const TechnologistView: React.FC<{ state: RadState; notify?: Notify; initialFilter?: string; initialSelect?: string }> = ({ state, notify, initialFilter, initialSelect }) => {
  const [date, setDate] = useState(today());
  const [rows, setRows] = useState<RadOrder[] | null>(null);
  const [store, setStore] = useState<StoreItem[]>([]);
  const [search, setSearch] = useState('');
  // new look: a stage chip opens a pill; Start scan (filter 'start') selects the next patient and opens the start dialog
  const startOnOpen = initialFilter === 'start' && !!initialSelect;
  const [pill, setPill] = useState(initialFilter === 'scanning' || initialFilter === 'done' || initialFilter === 'all' ? initialFilter : 'todo');
  const [selected, setSelected] = useState<string | null>(initialSelect || null);
  const [detail, setDetail] = useState<RadOrder | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [started, setStarted] = useState(false);
  const { busy, error, run } = useBusy();
  const operator = OPERATORS.includes(state.myRole);
  const load = useCallback(() => radiologyScans.worklist(date).then((w) => { setRows(w.orders); setStore(w.store); }).catch(() => setRows([])), [date]);
  useEffect(() => { void load(); }, [load]);
  const all = rows || [];
  const sets: Record<string, RadOrder[]> = { todo: all.filter((o) => o.status === 'ARRIVED'), scanning: all.filter((o) => o.status === 'SCANNING'), done: all.filter((o) => o.status === 'SCANNED'), all };
  const shown = (sets[pill] || all).filter((o) => has(search, o.accession, o.patient.name, o.patient.uhid, o.study.name));
  const list: HmsListRow[] = shown.map((o) => ({
    key: o.id, title: `${o.patient.name} · ${o.study.name}`, badge: <HmsBadge tone={o.priority === 'STAT' ? 'red' : STATUS_TONE[o.status] || 'gray'}>{o.priority === 'STAT' && o.status === 'ARRIVED' ? 'STAT' : o.statusLabel.toUpperCase()}</HmsBadge>,
    sub: `${o.accession} · ${o.patient.uhid} · ${MODALITY_NAME[o.study.modality] || o.study.modality}`,
    metaLeft: o.booking ? `${o.booking.machine} · ${time(o.booking.startsAt)}` : o.queue ? `Token ${o.queue.token}` : 'STAT', metaRight: o.arrivedAt ? `in ${time(o.arrivedAt)}` : '',
  }));
  const activeKey = resolveActiveKey(list, selected);
  useEffect(() => { if (activeKey) radiologyOrders.detail(activeKey).then(setDetail).catch(() => setDetail(null)); }, [activeKey, rows]);
  const o = detail && detail.id === activeKey ? detail : null;
  const active = o?.scans?.find((s) => s.status === 'IN_PROGRESS');
  useEffect(() => {
    if (!startOnOpen || started || !o || o.id !== initialSelect) return;
    setStarted(true);
    if (operator && o.status === 'ARRIVED') setDialog({ kind: 'start', order: o });
  }, [startOnOpen, started, o, initialSelect, operator]);
  const done = (m: string) => { notify?.(m); void load(); };
  const exposure = (x: RadOrder) => void run(async () => { await radiologyScans.act(x.id, { action: 'exposure' }); done('Exposure recorded.'); }, 'The exposure could not be recorded.');

  return (
    <>
      <HmsMasterDetail listId="rad-tech" title="Technologist worklist" total={all.length} rows={list} search={search} onSearch={setSearch}
        description="Checked-in patients, STAT first. Re-identify the patient at the machine, record exposures, repeats, contrast and dose, then upload the machine output."
        searchPlaceholder="Search accession, patient, UHID or study"
        layout="table" tableHeaders={{ title: 'Patient · study', metaLeft: 'Machine · slot', metaRight: 'Arrived', badge: 'Status' }}
        pills={[{ key: 'todo', label: 'Waiting', count: sets.todo.length, tone: sets.todo.some((x) => x.priority === 'STAT') ? 'red' : undefined },
          { key: 'scanning', label: 'Scanning', count: sets.scanning.length }, { key: 'done', label: 'Scanned', count: sets.done.length }, { key: 'all', label: 'All', count: all.length }]}
        activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
        headerAction={<input aria-label="Day" type="date" style={{ ...INPUT, height: '32px', width: 'auto' }} value={date} onChange={(e) => { setDate(e.target.value); setSelected(null); }} />}
        primaryLabel="open" detailLabel="Scan detail" emptyText={rows === null ? 'Loading…' : 'No checked-in patients for this day.'}
        renderDetail={() => {
          if (!o) return <HmsEmpty>{activeKey ? 'Loading…' : 'Select a patient to see the scan.'}</HmsEmpty>;
          return (
            <>
              <HmsDetailHeader icon={ScanLine} title={`${o.patient.name} · ${o.study.name}`} badge={<HmsBadge tone={STATUS_TONE[o.status] || 'gray'}>{o.statusLabel.toUpperCase()}</HmsBadge>}
                subtitle={`${o.accession} · ${o.patient.gender}${o.patient.age !== null ? ` · ${o.patient.age} y` : ''}`} />
              <HmsStatStrip items={[
                { label: 'Priority', value: o.priority, tone: o.priority === 'STAT' ? 'red' : 'default' },
                { label: 'Machine', value: active?.machine || o.booking?.machine || '—' },
                { label: 'Exposures', value: active ? String(active.exposures) : '—', note: active?.repeats.length ? `${active.repeats.length} repeat${active.repeats.length === 1 ? '' : 's'}` : undefined },
                { label: 'Contrast', value: o.study.contrast ? 'Yes' : 'No', tone: o.study.contrast ? 'amber' : 'default' },
              ]} />
              <HmsDetailBody>
                {o.safety && o.safety.status === 'OVERRIDDEN' && <HmsNotice tone="amber">Safety cleared by override: {o.safety.items.filter((i) => i.override).map((i) => `${i.label} (${i.override?.by}: ${i.override?.reason})`).join('; ')}</HmsNotice>}
                <HmsSection title="Request"><HmsRow label="Indication" hint={o.indication || 'Not given'} /><HmsRow label="Ordered by" value={o.requestingClinician || o.orderedBy} last /></HmsSection>
                {o.scans && o.scans.length > 0 && <HmsSection title="Scans">{o.scans.map((s) => <ScanSummary key={s.id} s={s} />)}</HmsSection>}
                <PacsImagesRow key={`px-${o.id}`} orderId={o.id} />
                <RecordFiles key={`files-${o.id}`} ownerType="radiology.order" ownerId={o.id} kinds={MACHINE_FILE_KINDS} canUpload={STAFF_UPLOAD.includes(state.myRole)} maxMb={state.settings.uploadMaxMb} notify={notify} />
                <HmsNotice tone="blue">A machine PDF is evidence for the radiologist, never the report.</HmsNotice>
                {error && <div role="alert" style={ERR}>{error}</div>}
              </HmsDetailBody>
              {operator && (o.status === 'ARRIVED' || o.status === 'SCANNING') && (
                <HmsDetailFooter>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', width: '100%' }}>
                    {o.status === 'ARRIVED' && <HmsButton variant="primary" icon={Play} onClick={() => setDialog({ kind: 'start', order: o })}>Start scan</HmsButton>}
                    {active && <HmsButton icon={Plus} disabled={busy} onClick={() => (active.exposures === 0 ? exposure(o) : setDialog({ kind: 'repeat', order: o }))}>{active.exposures === 0 ? 'Record exposure' : 'Repeat exposure'}</HmsButton>}
                    {active && <HmsButton variant="primary" icon={CheckCircle2} onClick={() => setDialog({ kind: 'complete', order: o })}>Complete</HmsButton>}
                    {active && <HmsButton variant="danger" icon={Ban} onClick={() => setDialog({ kind: 'abandon', order: o })}>Abandon</HmsButton>}
                  </div>
                </HmsDetailFooter>
              )}
            </>
          );
        }} />
      {dialog?.kind === 'start' && <StartDialog order={dialog.order} machines={state.machines} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'complete' && <CompleteDialog order={dialog.order} store={store} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'repeat' && <TextDialog title="Repeat exposure" description="Every repeat adds dose: say why it is needed." label="Reason (e.g. patient moved, positioning)" action="Record repeat"
        busy={busy} error={error} onClose={() => setDialog(null)}
        onSubmit={(t) => run(async () => { await radiologyScans.act(dialog.order.id, { action: 'exposure', reason: t }); done('Repeat recorded.'); }, 'The repeat could not be recorded.')} />}
      {dialog?.kind === 'abandon' && <TextDialog title="Abandon the scan" description="The attempt stays on record and the patient goes back to waiting." label="Reason" action="Abandon" danger
        busy={busy} error={error} onClose={() => setDialog(null)}
        onSubmit={(t) => run(async () => { await radiologyScans.act(dialog.order.id, { action: 'abandon', reason: t }); done('Scan abandoned.'); }, 'The scan could not be abandoned.')} />}
    </>
  );
};

/* ------------------------------------------------------------------ downtime (on the machine detail) */

export const DowntimePanel: React.FC<{ machine: RadMachine; myRole: string; notify?: Notify; onChange?: () => void }> = ({ machine, notify, onChange }) => {
  const [log, setLog] = useState<Downtime[] | null>(null);
  const [dialog, setDialog] = useState<'start' | 'end' | null>(null);
  const { busy, error, run } = useBusy();
  useEffect(() => { radiologyScans.downtimeLog().then((l) => setLog(l.filter((d) => d.machine === machine.code))).catch(() => setLog([])); }, [machine.code]);
  const open = log?.find((d) => !d.endedAt);
  const act = (body: { action: 'start' | 'end'; reason?: string; resolution?: string }, msg: string) =>
    run(async () => { setLog(await radiologyScans.downtime(machine.id, body)); notify?.(msg); onChange?.(); }, 'Not recorded.');
  return (
    <HmsSection title="Downtime" right={machine.status !== 'RETIRED' ? (open
      ? <HmsButton size="sm" icon={RotateCcw} onClick={() => setDialog('end')}>Back in service</HmsButton>
      : <HmsButton size="sm" icon={Wrench} onClick={() => setDialog('start')}>Report down</HmsButton>) : undefined}>
      {log === null ? <HmsEmpty>Loading…</HmsEmpty> : log.length === 0 ? <HmsEmpty>No downtime recorded.</HmsEmpty>
        : log.slice(0, 6).map((d, i, arr) => <HmsRow key={d.id} label={d.reason} last={i === arr.length - 1}
          hint={`${new Date(d.startedAt).toLocaleString('en-IN')} · ${d.reportedBy}${d.endedAt ? ` · fixed: ${d.resolution} (${d.closedBy})` : ''}`}
          value={<HmsBadge tone={d.endedAt ? 'gray' : 'red'}>{d.endedAt ? `${d.minutes} MIN` : 'OPEN'}</HmsBadge>} />)}
      {error && <div role="alert" style={ERR}>{error}</div>}
      {dialog === 'start' && <TextDialog title={`${machine.code} out of service`} description="The machine shows as Down: no slot can be booked and no scan started on it." label="What is wrong" action="Report down" danger
        busy={busy} error={error} onClose={() => setDialog(null)} onSubmit={(t) => act({ action: 'start', reason: t }, `${machine.code} reported down.`)} />}
      {dialog === 'end' && <TextDialog title={`${machine.code} back in service`} description="Record what fixed it." label="Resolution" action="Back in service"
        busy={busy} error={error} onClose={() => setDialog(null)} onSubmit={(t) => act({ action: 'end', resolution: t }, `${machine.code} back in service.`)} />}
    </HmsSection>
  );
};
