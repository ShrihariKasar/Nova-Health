// Radiology Admin sections (radiology plan, phase 1): overview with compliance alerts, the study catalogue, the
// machines (licences, due dates, files) and the change history.
import React, { useEffect, useState } from 'react';
import { Pencil, Plus, ScanLine, Stethoscope } from 'lucide-react';
import {
  PANEL, HmsBadge, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsMasterDetail, HmsNotice, HmsRow,
  HmsSection, HmsStatStrip, resolveActiveKey,
} from '../../../components/hms';
import type { HmsListRow } from '../../../components/hms';
import { RecordFiles } from '../../../components/files/RecordFiles';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { DowntimePanel } from './RadiologyScanning';
import { PacsStatusRow } from './RadiologyPacs';
import { MODALITY_NAME, STATUS_LABEL, radiologyService } from '../../../services/radiologyService';
import type { RadAlert, RadHistory, RadMachine, RadState, RadStudy } from '../../../services/radiologyService';

export interface RadActions {
  study: (s?: RadStudy) => void;
  machine: (m?: RadMachine) => void;
  settings: () => void;
}
export interface RadViewProps {
  state: RadState;
  isAdmin: boolean;
  act: RadActions;
  onNavigate: (tab: string, filter?: string) => void;
  initialFilter?: string;
  /** New look: the order a stage chip or Start scan opens. */
  initialSelect?: string;
  notify?: (message: string, tone?: 'success' | 'error') => void;
  reload?: () => void;
}

const has = (q: string, ...parts: (string | null | undefined)[]) => !q || parts.join(' ').toLowerCase().includes(q.toLowerCase());
const day = (s: string | null) => (s ? new Date(`${s}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const inr = (v: string | number) => `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const worst = (alerts: RadAlert[]) => (alerts.some((a) => a.tone === 'red') ? 'red' : alerts.length ? 'amber' : null);

const AlertList: React.FC<{ alerts: { tone: 'red' | 'amber'; text: string }[]; empty: string }> = ({ alerts, empty }) =>
  alerts.length === 0 ? <HmsEmpty>{empty}</HmsEmpty> : (
    <>{alerts.map((a, i) => <HmsRow key={`${a.text}-${i}`} label={a.text} value={<HmsBadge tone={a.tone}>{a.tone === 'red' ? 'ACT NOW' : 'SOON'}</HmsBadge>} last={i === alerts.length - 1} />)}</>
  );

/* ------------------------------------------------------------------ overview */

export const OverviewView: React.FC<RadViewProps> = ({ state, onNavigate }) => {
  const machineAlerts = state.alerts;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="Machines and compliance" right={<HmsButton size="sm" onClick={() => onNavigate('machines')}>Open</HmsButton>}>
            <AlertList alerts={machineAlerts} empty="No licence, QA or maintenance alerts." />
          </HmsSection>
        </div>
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="Staff credentials" right={<HmsButton size="sm" onClick={() => onNavigate('staff')}>Open</HmsButton>}>
            <AlertList alerts={state.credentialAlerts} empty="No credential expires in the warning window." />
          </HmsSection>
        </div>
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="Modalities" right={<HmsButton size="sm" onClick={() => onNavigate('studies')}>Catalogue</HmsButton>}>
            {state.modalities.map((m, i, all) => (
              <HmsRow key={m.code} label={MODALITY_NAME[m.code] || m.name} hint={`${m.studies} studies${m.pndt ? ' · PC-PNDT applies' : ''}`}
                value={<HmsBadge tone={m.machines === 0 ? 'gray' : m.inService === m.machines ? 'green' : 'amber'}>{m.machines ? `${m.inService}/${m.machines} IN SERVICE` : 'NO MACHINE'}</HmsBadge>}
                last={i === all.length - 1} />
            ))}
          </HmsSection>
        </div>
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="Department" right={<HmsButton size="sm" onClick={() => onNavigate('settings')}>Settings</HmsButton>}>
            <HmsRow label="Radiation Safety Officer" value={state.settings.rso ? state.settings.rso.name : <HmsBadge tone="amber">NOT DESIGNATED</HmsBadge>} />
            <HmsRow label="Staff" value={String(state.staff.length)} />
            <HmsRow label="Warning window" value={`${state.settings.warnDays} days`} last />
          </HmsSection>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ studies */

export const StudiesView: React.FC<RadViewProps> = ({ state, isAdmin, act }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const v2 = useUiPrefs().theme === 'v2';
  const shown = state.studies.filter((s) => (pill === 'all' || s.modality === pill) && has(search, s.code, s.name, s.bodyPart));
  const rows: HmsListRow[] = shown.map((s) => ({
    key: s.id, title: s.name, badge: <HmsBadge tone={s.active ? 'blue' : 'gray'}>{s.active ? s.modality : 'INACTIVE'}</HmsBadge>,
    sub: `${s.code}${s.bodyPart ? ` · ${s.bodyPart}` : ''}`, metaLeft: `${s.durationMinutes} min · report in ${s.tatHours} h`, metaRight: inr(s.price),
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const s = shown.find((x) => x.id === activeKey);
  return (
    <HmsMasterDetail listId="rad-studies" title="Study catalogue" total={state.studies.length} rows={rows} search={search} onSearch={setSearch}
      description="What can be ordered, with preparation and report targets. Prices are Billing's tariffs once a study is created."
      searchPlaceholder="Search code, name or body part"
      pills={[{ key: 'all', label: 'All', count: state.studies.length }, ...state.modalities.map((m) => ({ key: m.code, label: MODALITY_NAME[m.code] || m.name, count: state.studies.filter((x) => x.modality === m.code).length }))]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      layout="table" tableHeaders={{ title: 'Study', metaLeft: 'Duration · report target', metaRight: 'Price', badge: 'Modality' }}
      headerAction={isAdmin && !v2 ? <HmsButton variant="primary" icon={Plus} onClick={() => act.study()}>Add</HmsButton> : undefined}
      primaryLabel="change" onPrimary={isAdmin ? (k) => { const x = shown.find((y) => y.id === k); if (x) act.study(x); } : undefined}
      detailLabel="Study detail" emptyText={state.studies.length ? 'No study matches.' : 'The catalogue is empty: add the studies the hospital offers.'}
      renderDetail={() => {
        if (!s) return <HmsEmpty>Select a study to see its details.</HmsEmpty>;
        return (
          <>
            <HmsDetailHeader icon={Stethoscope} title={s.name} badge={<HmsBadge tone={s.active ? 'green' : 'gray'}>{s.active ? 'ORDERABLE' : 'INACTIVE'}</HmsBadge>} subtitle={`${s.code} · ${MODALITY_NAME[s.modality] || s.modality}`} />
            <HmsStatStrip items={[
              { label: 'Price', value: inr(s.price), note: s.priceSource === 'BILLING' ? 'Billing tariff' : 'Not yet with Billing', tone: s.priceSource === 'BILLING' ? 'default' : 'amber' },
              { label: 'Duration', value: `${s.durationMinutes} min` }, { label: 'Report target', value: `${s.tatHours} h` },
              { label: 'Contrast', value: s.contrast ? 'Yes' : 'No', tone: s.contrast ? 'amber' : 'default' },
            ]} />
            <HmsDetailBody>
              {s.pndt && <HmsNotice tone="amber">Obstetric ultrasound: PC-PNDT rules apply (Form F and declarations, in phase 3).</HmsNotice>}
              <HmsSection title="Details">
                <HmsRow label="Body part" value={s.bodyPart || '—'} />
                <HmsRow label="Patient preparation" hint={s.preparation || 'None recorded'} last />
              </HmsSection>
            </HmsDetailBody>
            {isAdmin && <HmsDetailFooter><HmsButton block icon={Pencil} onClick={() => act.study(s)}>Change</HmsButton></HmsDetailFooter>}
          </>
        );
      }} />
  );
};

/* ------------------------------------------------------------------ machines */

const MACHINE_FILE_KINDS: [string, string][] = [['AERB_LICENCE', 'AERB licence'], ['PNDT_REGISTRATION', 'PC-PNDT registration'],
  ['QA_CERTIFICATE', 'QA certificate'], ['SERVICE_REPORT', 'Service report'], ['DOCUMENT', 'Other document']];

export const MachinesView: React.FC<RadViewProps> = ({ state, isAdmin, act, notify, initialFilter, reload }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter === 'alerts' ? 'alerts' : 'all');
  const [selected, setSelected] = useState<string | null>(null);
  const canUpload = ['DEPARTMENT_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN', 'RADIOLOGIST', 'RADIOGRAPHER'].includes(state.myRole);
  const shown = state.machines.filter((m) => (pill === 'all' || (pill === 'alerts' ? m.alerts.length > 0 : m.modality === pill)) && has(search, m.code, m.name, m.serialNo, m.make, m.model));
  const rows: HmsListRow[] = shown.map((m) => {
    const w = worst(m.alerts);
    return {
      key: m.id, title: `${m.code} · ${m.name}`,
      badge: <HmsBadge tone={m.status === 'IN_SERVICE' ? (w || 'green') : m.status === 'DOWN' ? 'amber' : 'gray'}>{m.status === 'IN_SERVICE' && w ? `${m.alerts.length} ALERT${m.alerts.length === 1 ? '' : 'S'}` : STATUS_LABEL[m.status].toUpperCase()}</HmsBadge>,
      sub: `${MODALITY_NAME[m.modality] || m.modality}${m.make ? ` · ${m.make} ${m.model}` : ''}`, metaLeft: m.room ? `Room ${m.room.number}` : 'Not placed', metaRight: `S/N ${m.serialNo}`,
    };
  });
  const activeKey = resolveActiveKey(rows, selected);
  const m = shown.find((x) => x.id === activeKey);
  const aerb = m && (m.modality === 'XR' || m.modality === 'CT');
  const pndt = m && state.modalities.find((x) => x.code === m.modality)?.pndt;
  return (
    <HmsMasterDetail listId="rad-machines" title="Machines" total={state.machines.length} rows={rows} search={search} onSearch={setSearch}
      description="Every imaging machine with its room, AERB licence or PC-PNDT registration, and QA and maintenance due dates."
      searchPlaceholder="Search code, name, make or serial"
      pills={[{ key: 'all', label: 'All', count: state.machines.length },
        { key: 'alerts', label: 'With alerts', count: state.machines.filter((x) => x.alerts.length).length, tone: state.machines.some((x) => worst(x.alerts) === 'red') ? 'red' : undefined },
        ...state.modalities.map((x) => ({ key: x.code, label: MODALITY_NAME[x.code] || x.name, count: state.machines.filter((y) => y.modality === x.code).length }))]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      layout="table" tableHeaders={{ title: 'Machine', metaLeft: 'Room', metaRight: 'Serial no.', badge: 'Status' }}
      headerAction={isAdmin ? <HmsButton variant="primary" icon={Plus} onClick={() => act.machine()}>Register</HmsButton> : undefined}
      primaryLabel="change" onPrimary={isAdmin ? (k) => { const x = shown.find((y) => y.id === k); if (x) act.machine(x); } : undefined}
      detailLabel="Machine detail" emptyText={state.machines.length ? 'No machine matches.' : 'No machine registered yet.'}
      renderDetail={() => {
        if (!m) return <HmsEmpty>Select a machine to see its details.</HmsEmpty>;
        return (
          <>
            <HmsDetailHeader icon={ScanLine} title={`${m.code} · ${m.name}`} badge={<HmsBadge tone={m.status === 'IN_SERVICE' ? 'green' : m.status === 'DOWN' ? 'amber' : 'gray'}>{STATUS_LABEL[m.status].toUpperCase()}</HmsBadge>}
              subtitle={`${MODALITY_NAME[m.modality] || m.modality}${m.make ? ` · ${m.make} ${m.model}` : ''} · S/N ${m.serialNo}`} />
            <HmsStatStrip items={[
              { label: 'Room', value: m.room ? m.room.number : '—' },
              ...(aerb ? [{ label: 'AERB licence', value: day(m.aerbLicenceExpiry), note: m.aerbLicenceNo || 'Not recorded', tone: (m.alerts.some((a) => a.text.includes('AERB')) ? 'red' : 'default') as 'red' | 'default' }] : []),
              ...(pndt ? [{ label: 'PC-PNDT', value: day(m.pndtRegistrationExpiry), note: m.pndtRegistrationNo || 'Not recorded', tone: (m.alerts.some((a) => a.text.includes('PNDT')) ? 'red' : 'default') as 'red' | 'default' }] : []),
              { label: 'QA due', value: day(m.qaDue) }, { label: 'Maintenance due', value: day(m.maintenanceDue) },
            ]} />
            <HmsDetailBody>
              {m.alerts.length > 0 && <HmsSection title="Alerts"><AlertList alerts={m.alerts} empty="" /></HmsSection>}
              {m.status !== 'IN_SERVICE' && m.statusNote && <HmsNotice tone="amber">{m.statusNote}</HmsNotice>}
              <DowntimePanel key={`dt-${m.id}`} machine={m} myRole={state.myRole} notify={notify} onChange={reload} />
              <RecordFiles key={m.id} ownerType="radiology.machine" ownerId={m.id} kinds={MACHINE_FILE_KINDS} canUpload={canUpload} maxMb={state.settings.uploadMaxMb} notify={notify} />
            </HmsDetailBody>
            {isAdmin && <HmsDetailFooter><HmsButton block icon={Pencil} onClick={() => act.machine(m)}>Change</HmsButton></HmsDetailFooter>}
          </>
        );
      }} />
  );
};

/* ------------------------------------------------------------------ settings and history */

export const SettingsView: React.FC<RadViewProps> = ({ state, isAdmin, act }) => (
  <div style={{ ...PANEL, padding: '18px 20px', maxWidth: '720px' }}>
    <HmsSection title="Radiology settings" right={isAdmin ? <HmsButton size="sm" icon={Pencil} onClick={act.settings}>Change</HmsButton> : undefined}>
      <HmsRow label="Radiation Safety Officer (RSO)" hint="A designation, not a login" value={state.settings.rso ? state.settings.rso.name : 'Not designated'} />
      <HmsRow label="Warning window" hint="Licences, QA, maintenance and credentials warn this far ahead" value={`${state.settings.warnDays} days`} />
      <HmsRow label="Expired licence" hint="Hospital decision, 29 Oct 2026" value="Warn only" />
      <HmsRow label="Uploads" hint="PDF, JPG or PNG; never overwritten (withdrawn with a reason)" value={`Up to ${state.settings.uploadMaxMb} MB`} />
      <PacsStatusRow />
    </HmsSection>
  </div>
);

export const HistoryView: React.FC<RadViewProps> = () => {
  const [rows, setRows] = useState<RadHistory[] | null>(null);
  useEffect(() => { radiologyService.history().then(setRows).catch(() => setRows([])); }, []);
  return (
    <div style={{ ...PANEL, padding: '18px 20px' }}>
      <HmsSection title="Change history">
        {rows === null ? <HmsEmpty>Loading…</HmsEmpty> : rows.length === 0 ? <HmsEmpty>No changes yet.</HmsEmpty>
          : rows.map((r, i) => <HmsRow key={r.id} label={r.text} hint={`${r.by || 'System'} · ${new Date(r.at).toLocaleString('en-IN')}`} last={i === rows.length - 1} />)}
      </HmsSection>
    </div>
  );
};
