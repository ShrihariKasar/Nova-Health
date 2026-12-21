// Radiology Admin dialogs: a study, a machine, the settings. The server checks duplicates, the price authority and
// required reasons; its message is shown as is.
import React, { useState } from 'react';
import { Save } from 'lucide-react';
import { HmsButton, HmsField, HmsModal, HmsNotice, HmsToggle, INPUT, TEXTAREA } from '../../../components/hms';
import { MODALITY_NAME, radiologyService, serverMessage } from '../../../services/radiologyService';
import type { RadMachine, RadState, RadStudy } from '../../../services/radiologyService';

const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };
const GRID2: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' };
const COL: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '14px' };

const useSave = (onDone: (m: string) => void, onClose: () => void) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>, msg: string, fallback: string) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      onDone(msg);
      onClose();
    } catch (e) {
      setError(serverMessage(e, fallback));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
};

export const StudyDialog: React.FC<{ state: RadState; study?: RadStudy; onClose: () => void; onDone: (m: string) => void }> = ({ state, study, onClose, onDone }) => {
  const [f, setF] = useState({
    code: study?.code || '', name: study?.name || '', modality: study?.modality || 'XR', bodyPart: study?.bodyPart || '',
    contrast: study?.contrast || false, pndt: study?.pndt || false, preparation: study?.preparation || '',
    durationMinutes: String(study?.durationMinutes ?? 15), tatHours: String(study?.tatHours ?? 24), price: study?.price || '', active: study?.active ?? true,
  });
  const set = (k: keyof typeof f) => (v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const { busy, error, run } = useSave(onDone, onClose);
  const usModality = state.modalities.find((m) => m.code === f.modality)?.pndt;
  const body = { ...f, durationMinutes: Number(f.durationMinutes), tatHours: Number(f.tatHours), pndt: usModality ? f.pndt : false,
    ...(study ? { price: undefined } : {}) };
  return (
    <HmsModal title={study ? `Change ${study.code}` : 'Add a study'} onClose={onClose} busy={busy} width={640}
      description={study ? 'The code and price are with Billing now; ask Billing to change the price.' : 'The price goes to Billing’s tariffs when you save; after that Billing owns it. Treat it as provisional until Billing/Finance confirm.'}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="primary" icon={Save} disabled={busy || !f.code.trim() || !f.name.trim() || (!study && f.price === '')}
          onClick={() => void run(() => radiologyService.saveStudy(body, study?.id), `${f.code.toUpperCase()} saved.`, 'The study could not be saved.')}>{busy ? 'Saving…' : 'Save'}</HmsButton></>}>
      <div style={COL}>
        <div style={GRID2}>
          <HmsField label="Code" htmlFor="st-code" required hint="e.g. CT-HEAD-P"><input id="st-code" style={INPUT} disabled={!!study} value={f.code} onChange={(e) => set('code')(e.target.value.toUpperCase())} /></HmsField>
          <HmsField label="Modality" htmlFor="st-mod" required>
            <select id="st-mod" style={INPUT} value={f.modality} onChange={(e) => set('modality')(e.target.value)}>
              {state.modalities.filter((m) => m.active).map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}
            </select>
          </HmsField>
        </div>
        <HmsField label="Name" htmlFor="st-name" required><input id="st-name" style={INPUT} value={f.name} onChange={(e) => set('name')(e.target.value)} /></HmsField>
        <div style={GRID2}>
          <HmsField label="Body part" htmlFor="st-body"><input id="st-body" style={INPUT} value={f.bodyPart} onChange={(e) => set('bodyPart')(e.target.value)} /></HmsField>
          <HmsField label="Price (₹)" htmlFor="st-price" required={!study} hint={study ? `Billing: ₹${study.price}` : undefined}>
            <input id="st-price" type="number" min={0} style={INPUT} disabled={!!study} value={f.price} onChange={(e) => set('price')(e.target.value)} /></HmsField>
          <HmsField label="Duration (minutes)" htmlFor="st-dur" required><input id="st-dur" type="number" min={1} style={INPUT} value={f.durationMinutes} onChange={(e) => set('durationMinutes')(e.target.value)} /></HmsField>
          <HmsField label="Report target (hours)" htmlFor="st-tat" required><input id="st-tat" type="number" min={1} style={INPUT} value={f.tatHours} onChange={(e) => set('tatHours')(e.target.value)} /></HmsField>
        </div>
        <HmsField label="Patient preparation" htmlFor="st-prep" hint="Printed for the patient (fasting, full bladder…)"><textarea id="st-prep" style={TEXTAREA} value={f.preparation} onChange={(e) => set('preparation')(e.target.value)} /></HmsField>
        <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
          <HmsToggle checked={f.contrast} onChange={set('contrast')} label="Uses contrast" showLabel />
          {usModality && <HmsToggle checked={f.pndt} onChange={set('pndt')} label="Obstetric (PC-PNDT)" showLabel />}
          <HmsToggle checked={f.active} onChange={set('active')} label="Can be ordered" showLabel />
        </div>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

export const MachineDialog: React.FC<{ state: RadState; machine?: RadMachine; onClose: () => void; onDone: (m: string) => void }> = ({ state, machine, onClose, onDone }) => {
  const m = machine;
  const [f, setF] = useState({
    code: m?.code || '', name: m?.name || '', modality: m?.modality || 'XR', roomId: m?.room?.id || '', make: m?.make || '', model: m?.model || '',
    serialNo: m?.serialNo || '', aerbLicenceNo: m?.aerbLicenceNo || '', aerbLicenceExpiry: m?.aerbLicenceExpiry || '',
    pndtRegistrationNo: m?.pndtRegistrationNo || '', pndtRegistrationExpiry: m?.pndtRegistrationExpiry || '',
    qaDue: m?.qaDue || '', maintenanceDue: m?.maintenanceDue || '', status: m?.status || 'IN_SERVICE', statusNote: m?.statusNote || '',
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const { busy, error, run } = useSave(onDone, onClose);
  const aerb = f.modality === 'XR' || f.modality === 'CT';
  const pndt = state.modalities.find((x) => x.code === f.modality)?.pndt;
  const input = (k: keyof typeof f, label: string, type = 'text', required = false) => (
    <HmsField label={label} htmlFor={`mc-${k}`} required={required}><input id={`mc-${k}`} type={type} style={INPUT} value={String(f[k])} onChange={set(k)} /></HmsField>
  );
  return (
    <HmsModal title={m ? `Change ${m.code}` : 'Register a machine'} onClose={onClose} busy={busy} width={680}
      description="Licences and due dates warn ahead of time on the dashboard; an expired licence warns but does not stop the machine (hospital decision)."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="primary" icon={Save} disabled={busy || !f.code.trim() || !f.name.trim() || !f.serialNo.trim() || (f.status === 'DOWN' && !f.statusNote.trim())}
          onClick={() => void run(() => radiologyService.saveMachine(f, m?.id), `${f.code.toUpperCase()} saved.`, 'The machine could not be saved.')}>{busy ? 'Saving…' : 'Save'}</HmsButton></>}>
      <div style={COL}>
        <div style={GRID2}>
          {input('code', 'Code', 'text', true)}
          <HmsField label="Modality" htmlFor="mc-mod" required>
            <select id="mc-mod" style={INPUT} value={f.modality} onChange={set('modality')}>{state.modalities.map((x) => <option key={x.code} value={x.code}>{MODALITY_NAME[x.code] || x.name}</option>)}</select>
          </HmsField>
          {input('name', 'Name', 'text', true)}
          <HmsField label="Room" htmlFor="mc-room" hint="From the campus structure">
            <select id="mc-room" style={INPUT} value={f.roomId} onChange={set('roomId')}>
              <option value="">Not placed</option>{state.rooms.map((r) => <option key={r.id} value={r.id}>{r.number}</option>)}
            </select>
          </HmsField>
          {input('make', 'Make')}
          {input('model', 'Model')}
          {input('serialNo', 'Serial number', 'text', true)}
        </div>
        {aerb && <div style={GRID2}>{input('aerbLicenceNo', 'AERB licence number')}{input('aerbLicenceExpiry', 'AERB licence expiry', 'date')}</div>}
        {pndt && <div style={GRID2}>{input('pndtRegistrationNo', 'PC-PNDT registration number')}{input('pndtRegistrationExpiry', 'PC-PNDT registration expiry', 'date')}</div>}
        <div style={GRID2}>{input('qaDue', 'Quality assurance due', 'date')}{input('maintenanceDue', 'Maintenance due', 'date')}</div>
        <div style={GRID2}>
          <HmsField label="Status" htmlFor="mc-status" required>
            <select id="mc-status" style={INPUT} value={f.status} onChange={set('status')}>
              <option value="IN_SERVICE">In service</option><option value="DOWN">Down</option><option value="RETIRED">Retired</option>
            </select>
          </HmsField>
          <HmsField label="Status note" htmlFor="mc-note" required={f.status === 'DOWN'} hint={f.status === 'DOWN' ? 'Why it is down' : undefined}>
            <input id="mc-note" style={INPUT} value={f.statusNote} onChange={set('statusNote')} /></HmsField>
        </div>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

export const SettingsDialog: React.FC<{ state: RadState; onClose: () => void; onDone: (m: string) => void }> = ({ state, onClose, onDone }) => {
  const [rsoId, setRso] = useState(state.settings.rso?.id || '');
  const [warnDays, setWarn] = useState(String(state.settings.warnDays));
  const [ackMin, setAck] = useState(String(state.settings.criticalAckMinutes));
  const { busy, error, run } = useSave(onDone, onClose);
  return (
    <HmsModal title="Radiology settings" onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="primary" icon={Save} disabled={busy || !(Number(warnDays) >= 1)}
          onClick={() => void run(() => radiologyService.saveSettings({ rsoId: rsoId || null, warnDays: Number(warnDays), criticalAckMinutes: Number(ackMin) }), 'Settings saved.', 'The settings could not be saved.')}>{busy ? 'Saving…' : 'Save'}</HmsButton></>}>
      <div style={COL}>
        <HmsField label="Radiation Safety Officer (RSO)" htmlFor="rs-rso" hint="A designation held by a Radiology staff member, not a separate login">
          <select id="rs-rso" style={INPUT} value={rsoId} onChange={(e) => setRso(e.target.value)}>
            <option value="">Not designated</option>{state.staff.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.roleLabel}</option>)}
          </select>
        </HmsField>
        <HmsField label="Warn this many days ahead" htmlFor="rs-warn" required hint="Licences, QA, maintenance and staff credentials">
          <input id="rs-warn" type="number" min={1} max={180} style={INPUT} value={warnDays} onChange={(e) => setWarn(e.target.value)} /></HmsField>
        <HmsField label="Critical finding read-back window (minutes)" htmlFor="rs-ack" required hint="Unacknowledged call-backs escalate after this, then at 2× and 3×">
          <input id="rs-ack" type="number" min={5} max={240} style={INPUT} value={ackMin} onChange={(e) => setAck(e.target.value)} /></HmsField>
        {state.staff.length === 0 && <HmsNotice tone="amber">No Radiology staff yet: ask the Hospital Admin for logins (New joiners).</HmsNotice>}
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};
