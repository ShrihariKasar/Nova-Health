// IPD · Bed status (bed-management plan Phase 3, decisions 10 Nov 2026). Every bed with its one status, equipment and open
// cleaning ticket. A Ward Manager runs the beds of their own wards and the IPD admin every ward: maintenance in and out
// for a free bed, and equipment. Only the IPD admin corrects a stuck status, with a reason. A bed with a patient is
// moved only by admission, bed move or discharge. The server checks every rule; this screen only offers what it allows.
import React, { useCallback, useEffect, useState } from 'react';
import { BedDouble, CheckCircle2, RotateCcw, Save, ShieldAlert, Wrench } from 'lucide-react';
import {
  HmsBadge, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal, HmsNotice, HmsRow,
  HmsSection, HmsStatStrip, INPUT, TEXTAREA, resolveActiveKey,
} from '../../components/hms';
import type { HmsListRow, HmsTone } from '../../components/hms';
import api from '../../services/api';
import { useUiPrefs } from '../../styles/useUiPrefs';

type Equipment = { monitor: boolean; ventilator: boolean; pipedO2: boolean; suction: boolean; airMattress: boolean; fowler: boolean };
type BedRow = {
  id: string; number: string; type: string; status: string; ward: { id: string | null; code: string; name: string }; room: string | null;
  equipment: Equipment; patient: { name: string; uhid: string; admission: string } | null;
  cleaning: { id: string; ticket: string; stage: string; since: string; startedAt: string | null } | null; canManage: boolean;
};
type Board = { isAdmin: boolean; beds: BedRow[]; correctable: string[] };
type Dialog = { kind: 'maintenance-on' | 'maintenance-off' | 'correct' | 'reject'; bed: BedRow } | null;

const STATUS: Record<string, { label: string; tone: HmsTone }> = {
  AVAILABLE: { label: 'Free', tone: 'green' }, OCCUPIED: { label: 'Occupied', tone: 'blue' }, RESERVED: { label: 'Reserved', tone: 'amber' },
  DIRTY_CLEANING: { label: 'Dirty', tone: 'amber' }, MAINTENANCE: { label: 'Maintenance', tone: 'red' },
};
const STAGE: Record<string, string> = { DIRTY_CLEANING: 'waiting for housekeeping', IN_PROGRESS: 'being cleaned', INSPECTION_FAILED: 'cleaning failed inspection',
  AWAITING_CHECK: 'cleaned: check it' };
const toCheck = (b: BedRow) => b.canManage && b.cleaning?.stage === 'AWAITING_CHECK';
const EQUIPMENT: [keyof Equipment, string][] = [['monitor', 'Monitor'], ['ventilator', 'Ventilator'], ['pipedO2', 'Piped O2'], ['suction', 'Suction'],
  ['airMattress', 'Air mattress'], ['fowler', 'Electric Fowler']];
const TYPE: Record<string, string> = { STANDARD: 'Standard', SEMI_PRIVATE: 'Semi-private', DELUXE_SUITE: 'Deluxe suite', ICU: 'ICU', ICU_VENTILATOR: 'ICU + ventilator',
  HDU_MONITORED: 'HDU', INCUBATOR_WARMER: 'Incubator', ISOLATION_BARRIER: 'Isolation', DAYCARE_CHAIR: 'Day-care chair',
  VIP_SUITE: 'VIP suite', CCU: 'CCU', PICU: 'PICU' };
const err = (e: unknown, f: string) => String((e as { response?: { data?: { error?: string } } })?.response?.data?.error || f);
const statusBadge = (s: string) => <HmsBadge tone={STATUS[s]?.tone || 'gray'}>{(STATUS[s]?.label || s).toUpperCase()}</HmsBadge>;

export const BedStatusBoard: React.FC<{ notify: (m: string, tone?: 'success' | 'error') => void }> = ({ notify }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [data, setData] = useState<Board | null>(null);
  const [failed, setFailed] = useState('');
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('mine');
  const [selected, setSelected] = useState<string | null>(null);
  const [equip, setEquip] = useState<Equipment | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [reason, setReason] = useState('');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get<Board>('/ipd/bed-status').then((r) => { setData(r.data); setFailed(''); })
    .catch((e) => setFailed(err(e, 'Beds could not be loaded.'))), []);
  useEffect(() => { void load(); }, [load]);

  const act = async (bed: BedRow, body: Record<string, unknown>, done: string) => {
    setBusy(true);
    setError('');
    try {
      if (body.action === 'verify' || body.action === 'reject') {   // Phase 5: the Ward Manager checks Housekeeping's work
        await api.post(`/ipd/cleaning/${bed.cleaning?.id}`, body);
        await load();
      } else setData((await api.post<Board>(`/ipd/bed-status/${bed.id}`, body)).data);
      notify(done);
      setDialog(null);
      setEquip(null);
    } catch (e) {
      const m = err(e, 'Not saved.');
      if (dialog) setError(m); else notify(m, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (failed && !data) return <HmsNotice tone="red">{failed}</HmsNotice>;
  if (!data) return <HmsEmpty>Loading…</HmsEmpty>;
  const all = data.beds;
  const mineCount = all.filter((b) => b.canManage).length;
  const view = (data.isAdmin || !mineCount) && pill === 'mine' ? 'all' : pill;   // nothing of their own yet: start on All
  const q = search.trim().toLowerCase();
  const inPill = (b: BedRow) => view === 'all' || (view === 'mine' ? b.canManage : view === 'CHECK' ? toCheck(b) : b.status === view);
  const shown = all.filter((b) => inPill(b) && (!q || [b.number, b.ward.code, b.ward.name, b.patient?.name, b.patient?.uhid].some((x) => (x || '').toLowerCase().includes(q))));
  const rows: HmsListRow[] = shown.map((b) => ({
    key: b.id, title: `Bed ${b.number}`, sub: `${b.ward.code} · ${b.ward.name}${b.room ? ` · room ${b.room}` : ''}`, badge: statusBadge(b.status),
    metaLeft: b.patient ? b.patient.name : TYPE[b.type] || b.type,
    metaRight: b.cleaning ? STAGE[b.cleaning.stage] || 'cleaning' : EQUIPMENT.filter(([k]) => b.equipment[k]).map(([, l]) => l).slice(0, 2).join(' · ') || undefined,
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const bed = shown.find((b) => b.id === activeKey) || null;
  const count = (s: string) => all.filter((b) => b.status === s).length;

  return (
    <>
      {!data.isAdmin && !mineCount && <div style={{ marginBottom: '12px' }}><HmsNotice tone="amber">No ward is assigned to you yet, so you can look but not change beds. The IPD admin assigns wards under Ward managers.</HmsNotice></div>}
      <HmsMasterDetail listId="ipd-bed-status" title="Bed status" total={all.length} rows={rows} search={search} onSearch={setSearch}
        layout={v2 ? 'table' : undefined} tableHeaders={{ title: 'Bed · ward', metaLeft: 'Patient or type', metaRight: 'Cleaning or equipment', badge: 'Status' }}
        description={data.isAdmin ? 'Every bed in every ward. You run all wards and can correct a stuck status.' : `Every bed; you run the ${mineCount} in your wards.`}
        searchPlaceholder="Search bed, ward or patient"
        pills={[
          ...(data.isAdmin || !mineCount ? [] : [{ key: 'mine', label: 'My wards', count: mineCount }]),
          { key: 'all', label: 'All', count: all.length },
          { key: 'AVAILABLE', label: 'Free', count: count('AVAILABLE') },
          { key: 'OCCUPIED', label: 'Occupied', count: count('OCCUPIED') },
          { key: 'DIRTY_CLEANING', label: 'Dirty', count: count('DIRTY_CLEANING'), tone: count('DIRTY_CLEANING') ? 'amber' as const : undefined },
          { key: 'MAINTENANCE', label: 'Maintenance', count: count('MAINTENANCE'), tone: count('MAINTENANCE') ? 'red' as const : undefined },
          ...(all.some(toCheck) ? [{ key: 'CHECK', label: 'To check', count: all.filter(toCheck).length, tone: 'amber' as const }] : []),
          ...(count('RESERVED') ? [{ key: 'RESERVED', label: 'Reserved', count: count('RESERVED') }] : []),
        ]}
        activePill={view} onPill={(k) => { setPill(k); setSelected(null); setEquip(null); }}
        selectedKey={activeKey} onSelect={(k) => { setSelected(k); setEquip(null); }} primaryLabel="open" onPrimary={setSelected} detailLabel="Bed"
        emptyText={all.length ? 'Nothing matches this search or filter.' : 'No beds yet. The Hospital Admin adds them under Campus & beds.'}
        renderDetail={() => {
          if (!bed) return <HmsEmpty>Select a bed.</HmsEmpty>;
          const eq = equip || bed.equipment;
          const eqChanged = !!equip && EQUIPMENT.some(([k]) => equip[k] !== bed.equipment[k]);
          return (
            <>
              <HmsDetailHeader icon={BedDouble} title={`Bed ${bed.number}`} badge={statusBadge(bed.status)} subtitle={`${bed.ward.code} · ${bed.ward.name}${bed.room ? ` · room ${bed.room}` : ''}`} />
              <HmsStatStrip items={[
                { label: 'Status', value: STATUS[bed.status]?.label || bed.status, tone: STATUS[bed.status]?.tone === 'green' ? 'green' : STATUS[bed.status]?.tone === 'red' ? 'red' : undefined },
                { label: 'Type', value: TYPE[bed.type] || bed.type },
                { label: 'Patient', value: bed.patient ? bed.patient.name : '—', note: bed.patient ? `${bed.patient.uhid} · ${bed.patient.admission}` : undefined },
                { label: 'Cleaning', value: bed.cleaning ? (STAGE[bed.cleaning.stage] || bed.cleaning.stage) : '—', note: bed.cleaning?.ticket },
              ]} />
              <HmsDetailBody>
                {!bed.canManage && <HmsNotice tone="blue">Not one of your wards: you can look, not change.</HmsNotice>}
                {toCheck(bed) ? (
                  <HmsNotice tone="green" action={<span style={{ display: 'flex', gap: '6px' }}>
                    <HmsButton size="sm" variant="primary" icon={CheckCircle2} disabled={busy} onClick={() => void act(bed, { action: 'verify' }, `${bed.number} checked and free.`)}>Checked, free the bed</HmsButton>
                    <HmsButton size="sm" icon={RotateCcw} disabled={busy} onClick={() => { setDialog({ kind: 'reject', bed }); setReason(''); setError(''); }}>Send back</HmsButton>
                  </span>}>Housekeeping has finished this bed. Check it, then free it or send it back.</HmsNotice>
                ) : bed.status === 'DIRTY_CLEANING' && <HmsNotice tone="amber">Housekeeping cleans this bed; the Ward Manager then checks it before it is free again.</HmsNotice>}
                <HmsSection title="Equipment">
                  {EQUIPMENT.map(([k, label], i) => (
                    <HmsRow key={k} last={i === EQUIPMENT.length - 1} label={label}
                      value={bed.canManage
                        ? <input type="checkbox" aria-label={label} checked={eq[k]} onChange={(e) => setEquip({ ...eq, [k]: e.target.checked })} />
                        : (eq[k] ? 'Yes' : '—')} />
                  ))}
                </HmsSection>
              </HmsDetailBody>
              {bed.canManage && (
                <HmsDetailFooter>
                  <div style={{ display: 'grid', gridTemplateColumns: data.isAdmin ? '1fr 1fr 1fr' : '1fr 1fr', gap: '8px', width: '100%' }}>
                    <HmsButton block icon={Save} variant={eqChanged ? 'primary' : 'secondary'} disabled={!eqChanged || busy}
                      onClick={() => void act(bed, { action: 'equipment', equipment: equip }, `Equipment saved for ${bed.number}.`)}>Save equipment</HmsButton>
                    {bed.status === 'MAINTENANCE'
                      ? <HmsButton block icon={Wrench} onClick={() => { setDialog({ kind: 'maintenance-off', bed }); setReason(''); setError(''); }}>Back in service</HmsButton>
                      : <HmsButton block icon={Wrench} disabled={bed.status !== 'AVAILABLE'} title={bed.status === 'AVAILABLE' ? '' : 'Only a free bed goes into maintenance'}
                          onClick={() => { setDialog({ kind: 'maintenance-on', bed }); setReason(''); setError(''); }}>Maintenance</HmsButton>}
                    {data.isAdmin && <HmsButton block variant="danger" icon={ShieldAlert}
                      onClick={() => { setDialog({ kind: 'correct', bed }); setReason(''); setTarget(''); setError(''); }}>Correct status</HmsButton>}
                  </div>
                </HmsDetailFooter>
              )}
            </>
          );
        }}
      />
      {dialog && (
        <HmsModal title={dialog.kind === 'reject' ? `Send back · ${dialog.bed.number}` : dialog.kind === 'correct' ? `Correct status · ${dialog.bed.number}` : dialog.kind === 'maintenance-on' ? `Maintenance · ${dialog.bed.number}` : `Back in service · ${dialog.bed.number}`}
          description={dialog.kind === 'correct' ? 'For a status that is wrong or stuck. A bed with a patient keeps it: discharge or a bed move frees it.' : undefined}
          onClose={() => setDialog(null)} busy={busy}
          footer={<><HmsButton onClick={() => setDialog(null)} disabled={busy}>Cancel</HmsButton>
            <HmsButton variant={dialog.kind === 'correct' ? 'danger' : 'primary'} disabled={busy || (dialog.kind !== 'maintenance-off' && reason.trim().length < 5) || (dialog.kind === 'correct' && !target)}
              onClick={() => void act(dialog.bed, { action: dialog.kind, reason, status: target || undefined },
                dialog.kind === 'reject' ? `${dialog.bed.number} sent back to Housekeeping.` : dialog.kind === 'correct' ? `${dialog.bed.number} corrected.` : dialog.kind === 'maintenance-on' ? `${dialog.bed.number} is in maintenance.` : `${dialog.bed.number} is back in service.`)}>
              {busy ? 'Saving…' : dialog.kind === 'reject' ? 'Send back' : dialog.kind === 'correct' ? 'Correct' : dialog.kind === 'maintenance-on' ? 'Take out of service' : 'Back in service'}</HmsButton></>}>
          <div style={{ display: 'grid', gap: '12px' }}>
            {dialog.kind === 'correct' && (
              <HmsField label="Correct to" htmlFor="bs-target" required>
                <select id="bs-target" style={INPUT} value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">— choose —</option>
                  {data.correctable.filter((s) => s !== dialog.bed.status).map((s) => <option key={s} value={s}>{STATUS[s]?.label || s}</option>)}
                </select>
              </HmsField>
            )}
            <HmsField label={dialog.kind === 'maintenance-off' ? 'Note' : dialog.kind === 'reject' ? 'What needs doing again' : 'Reason'} htmlFor="bs-reason" required={dialog.kind !== 'maintenance-off'}
              hint={dialog.kind === 'maintenance-off' ? 'Optional, e.g. what was fixed' : 'At least 5 characters; kept in the audit trail'}>
              <textarea id="bs-reason" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} />
            </HmsField>
          </div>
          {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px', marginTop: '10px' }}>{error}</div>}
        </HmsModal>
      )}
    </>
  );
};

export default BedStatusBoard;
