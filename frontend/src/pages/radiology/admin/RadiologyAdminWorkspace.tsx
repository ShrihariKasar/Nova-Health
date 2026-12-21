// Radiology Admin workspace (radiology plan, phase 1): the head of Radiology & Imaging. Modalities and the study
// catalogue, machines with their licences and due dates, staff credentials and rosters (shared HMS staff service),
// settings and the change history. Radiology staff see the same picture read-only. Every rule is checked on the server.
import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Activity, BadgeCheck, Boxes, CalendarClock, Images, CalendarDays, ClipboardList, FilePen, FileSignature, LayoutTemplate, Siren, History, Radiation, ShieldCheck, LayoutDashboard, Play, Plus, RefreshCw, ScanLine, Settings, Stethoscope, UserPlus, Users } from 'lucide-react';
import { HmsBadge, HmsCountChips, HmsEmpty, HmsKpiRow, HmsNotice, HmsPageHeader, HmsShell, HmsSubTabs, HmsToast, useHmsToast } from '../../../components/hms';
import type { HmsNavGroup } from '../../../components/hms';
import { DutySchedulingSection, NewJoinersSection, StaffCredentialsSection } from '../../../components/staff/StaffRosterSections';
import { radiologyOrders, radiologyReports, radiologyService } from '../../../services/radiologyService';
import type { RadMachine, RadOrder, RadState, RadStudy, ReportingRow } from '../../../services/radiologyService';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { RAD_STAGES, STAGE_VIEW, nextToScan, primaryFor, radStageOf, stageOfView, workHome } from '../radRules';
import type { RadStage } from '../radRules';
import { MachineDialog, SettingsDialog, StudyDialog } from './RadiologyDialogs';
import { HistoryView, MachinesView, OverviewView, SettingsView, StudiesView } from './RadiologyViews';
import type { RadActions, RadViewProps } from './RadiologyViews';
import { ScheduleView, WorklistView } from './RadiologyDesk';
import { DosimetryView, PndtView, ProtocolView } from './RadiologySafety';
import { TechnologistView } from './RadiologyScanning';
import { CriticalView, ReportingView, TemplatesView } from './RadiologyReporting';
import { ClosureView } from './RadiologyDelivery';
import { OperationsView, StoreView } from './RadiologyOps';
import { PacsView } from './RadiologyPacsView';

const VIEWS: Record<string, React.FC<RadViewProps>> = {
  overview: OverviewView, worklist: ({ state, notify, initialFilter }) => <WorklistView state={state} notify={notify} initialFilter={initialFilter} />,
  schedule: ({ state }) => <ScheduleView state={state} />,
  technologist: ({ state, notify, initialFilter, initialSelect }) => <TechnologistView state={state} notify={notify} initialFilter={initialFilter} initialSelect={initialSelect} />,
  reporting: ({ state, notify, initialFilter }) => <ReportingView state={state} notify={notify} initialFilter={initialFilter} />,
  critical: ({ state, notify }) => <CriticalView state={state} notify={notify} />,
  templates: ({ state, notify }) => <TemplatesView state={state} notify={notify} />,
  closure: ({ state, notify }) => <ClosureView state={state} notify={notify} />,
  operations: ({ state }) => <OperationsView state={state} />, pacs: ({ state }) => <PacsView state={state} />, store: ({ state, notify }) => <StoreView state={state} notify={notify} />,
  protocol: ({ state, notify }) => <ProtocolView state={state} notify={notify} />, pndt: ({ state, notify }) => <PndtView state={state} notify={notify} />,
  dosimetry: ({ state, notify }) => <DosimetryView state={state} notify={notify} />, studies: StudiesView, machines: MachinesView, settings: SettingsView, history: HistoryView,
  staff: ({ notify }) => <StaffCredentialsSection department="RADIOLOGY" notify={notify} />,
  scheduling: ({ notify }) => <DutySchedulingSection department="RADIOLOGY" notify={notify} />,
  joiners: ({ notify }) => <NewJoinersSection department="RADIOLOGY" notify={notify} />,
};
const ADMIN_ONLY = new Set(['staff', 'scheduling', 'joiners']);
const ADMIN_ROLES = ['DEPARTMENT_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'];

// New look (docs/HEALTHRAY_GAP.md section 16): a short menu, stage chips over the worklists, sub-tabs inside each section
const V2_SECTIONS = ['worklist', 'critical', 'protocol', 'studies', 'staff', 'overview'] as const;
type Section = (typeof V2_SECTIONS)[number];
const V2_PARENT: Record<string, Section> = {
  technologist: 'worklist', reporting: 'worklist', schedule: 'worklist', pndt: 'protocol', dosimetry: 'protocol',
  templates: 'studies', machines: 'studies', store: 'studies', pacs: 'studies', scheduling: 'staff', joiners: 'staff',
  operations: 'overview', closure: 'overview', settings: 'overview', history: 'overview',
};
const V2_TITLE: Record<Section, string> = { worklist: 'Worklist', critical: 'Critical findings', protocol: 'Safety & compliance', studies: 'Catalogue & machines', staff: 'Team', overview: 'Department' };
const V2_TABS: Partial<Record<Section, [string, { key: string; label: string }[]]>> = {
  protocol: ['Safety sections', [{ key: 'protocol', label: 'Safety protocol' }, { key: 'pndt', label: 'PC-PNDT register' }, { key: 'dosimetry', label: 'Dosimetry & incidents' }]],
  studies: ['Catalogue sections', [{ key: 'studies', label: 'Studies' }, { key: 'templates', label: 'Report templates' }, { key: 'machines', label: 'Machines' }, { key: 'store', label: 'Store' }, { key: 'pacs', label: 'PACS / images' }]],
  staff: ['Team sections', [{ key: 'staff', label: 'Staff & credentials' }, { key: 'scheduling', label: 'Duty scheduling' }, { key: 'joiners', label: 'New joiners' }]],
  overview: ['Department sections', [{ key: 'overview', label: 'Overview' }, { key: 'operations', label: 'Operations' }, { key: 'closure', label: 'Verify & reconcile' }, { key: 'settings', label: 'Settings' }, { key: 'history', label: 'Change history' }]],
};
/** The pill a list opens on, so its stage chip lights when nothing was picked. */
const DEFAULT_PILL: Record<string, string> = { worklist: 'open', technologist: 'todo' };
type StageData = { orders: RadOrder[]; todo: ReportingRow[]; signed: number };

type Dialog = { kind: 'study'; study?: RadStudy } | { kind: 'machine'; machine?: RadMachine } | { kind: 'settings' } | null;

export const RadiologyAdminWorkspace: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [state, setState] = useState<RadState | null>(null);
  const [failed, setFailed] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const { toast, show, clear } = useHmsToast();
  const isAdmin = !!state && ADMIN_ROLES.includes(state.myRole);
  const home = !state ? 'overview' : state.myRole === 'RADIOGRAPHER' ? 'technologist' : state.myRole === 'RADIOLOGIST' ? 'reporting' : state.myRole === 'RADIOLOGY_FRONT_DESK' ? 'worklist' : 'overview';
  const requested = searchParams.get('tab') || home;
  const activeTab = VIEWS[requested] && (isAdmin || !ADMIN_ONLY.has(requested)) ? requested : home;
  const initialFilter = searchParams.get('filter') || undefined;
  const initialSelect = searchParams.get('select') || undefined;
  const v2 = useUiPrefs().theme === 'v2';
  const [stages, setStages] = useState<StageData | null>(null);
  const [press, setPress] = useState(0);   // a second press of the main button opens its form again

  const load = useCallback(() => radiologyService.state().then((s) => { setState(s); setFailed(false); }).catch(() => setFailed(true)), []);
  useEffect(() => { void load(); }, [load]);
  // new look: the stage counts come from today's worklist and the reporting lists, read again on every move
  const loadStages = useCallback(() => Promise.all([radiologyOrders.worklist(), radiologyReports.worklist('todo'), radiologyReports.worklist('signed')])
    .then(([w, todo, signed]) => setStages({ orders: w.orders, todo, signed: signed.length })).catch(() => setStages(null)), []);
  const where = searchParams.toString();
  useEffect(() => { if (v2) void loadStages(); }, [v2, loadStages, where]);

  const goTo = (tab: string, filter?: string, select?: string) => {
    const next: Record<string, string> = {};
    if (tab !== home) next.tab = tab;
    if (filter) next.filter = filter;
    if (select) next.select = select;
    setSearchParams(next);
  };
  const done = (m: string) => { show(m); void load(); };
  const refresh = () => { void Promise.all([load(), v2 ? loadStages() : null]).then(() => show('Refreshed')); };
  const act: RadActions = {
    study: (study) => setDialog({ kind: 'study', study }),
    machine: (machine) => setDialog({ kind: 'machine', machine }),
    settings: () => setDialog({ kind: 'settings' }),
  };

  const alerts = state?.alerts || [];
  const red = alerts.filter((a) => a.tone === 'red').length;
  const credentials = state?.credentialAlerts || [];
  const down = state ? state.machines.filter((m) => m.status === 'DOWN').length : 0;

  const navGroups: HmsNavGroup[] = [
    { label: 'Overview', items: [{ key: 'overview', label: 'Department overview', icon: LayoutDashboard, alert: red > 0 }, { key: 'operations', label: 'Operations', icon: Activity }] },
    {
      label: 'Patients',
      items: [
        { key: 'worklist', label: 'Front desk worklist', icon: ClipboardList },
        { key: 'schedule', label: 'Slot calendar', icon: CalendarClock },
        { key: 'technologist', label: 'Technologist worklist', icon: ScanLine },
      ],
    },
    {
      label: 'Catalogue & machines',
      items: [
        { key: 'studies', label: 'Study catalogue', icon: Stethoscope, count: state?.studies.length },
        { key: 'machines', label: 'Machines', icon: ScanLine, count: state?.machines.length, alert: alerts.some((a) => a.machineId) },
        { key: 'store', label: 'Radiology store', icon: Boxes },
      ],
    },
    {
      label: 'Reporting',
      items: [
        { key: 'reporting', label: 'Reporting worklist', icon: FilePen },
        { key: 'critical', label: 'Critical findings', icon: Siren },
        { key: 'templates', label: 'Report templates', icon: LayoutTemplate },
        { key: 'pacs', label: 'PACS / images', icon: Images },
        { key: 'closure', label: 'Verify & reconcile', icon: BadgeCheck },
      ],
    },
    {
      label: 'Safety & compliance',
      items: [
        { key: 'protocol', label: 'Safety protocol', icon: ShieldCheck },
        { key: 'pndt', label: 'PC-PNDT register', icon: FileSignature },
        { key: 'dosimetry', label: 'Dosimetry & incidents', icon: Radiation },
      ],
    },
    ...(isAdmin ? [{
      label: 'Staff & roster',
      items: [
        { key: 'staff', label: 'Staff & credentials', icon: Users, alert: credentials.length > 0 },
        { key: 'scheduling', label: 'Duty scheduling', icon: CalendarDays },
        { key: 'joiners', label: 'New joiners', icon: UserPlus },
      ],
    }] : []),
    { label: 'Records', items: [{ key: 'settings', label: 'Settings', icon: Settings }, { key: 'history', label: 'Change history', icon: History }] },
  ];

  const role = state?.myRole || '';
  const parent: Section = V2_PARENT[activeTab] || (activeTab as Section);
  const stageCount = (k: RadStage) => (!stages ? 0
    : k === 'scanned' ? stages.todo.filter((r) => !r.draftBy).length
      : k === 'reported' ? stages.todo.filter((r) => r.draftBy).length
        : k === 'signed' ? stages.signed : stages.orders.filter((o) => radStageOf(o) === k).length);
  const startScan = () => {
    const next = stages && nextToScan(stages.orders);
    if (!next) return show('Nobody is checked in and waiting for a scan', 'error');
    goTo('technologist', 'start', next.id);
  };
  const PRIMARY_BY_ROLE = {
    start: { label: 'Start scan', icon: Play, onClick: startScan },
    report: { label: 'Report next', icon: FilePen, onClick: () => goTo('reporting', 'new') },
    walkin: { label: 'Walk-in', icon: Plus, onClick: () => goTo('worklist', 'walkin') },
    study: { label: 'Add study', icon: Plus, onClick: () => act.study() },
  }[primaryFor(role)];
  const PRIMARY = { ...PRIMARY_BY_ROLE, onClick: () => { setPress((n) => n + 1); PRIMARY_BY_ROLE.onClick(); } };
  const v2Nav: HmsNavGroup[] = [{
    label: 'Radiology',
    items: [
      { key: 'worklist', label: 'Worklist: orders by stage, scan room and reporting', icon: ClipboardList,
        count: stageCount('checkedin') + stageCount('scanning') || undefined, alert: !!stages?.orders.some((o) => o.status === 'ARRIVED' && o.priority === 'STAT') },
      { key: 'critical', label: 'Critical findings', icon: Siren },
      { key: 'protocol', label: 'Safety & compliance', icon: ShieldCheck },
      { key: 'studies', label: 'Catalogue & machines', icon: ScanLine, alert: alerts.some((a) => a.machineId) },
      ...(isAdmin ? [{ key: 'staff', label: 'Team: staff, duty scheduling, new joiners', icon: Users, alert: credentials.length > 0 }] : []),
      { key: 'overview', label: 'Department: overview, operations, settings, history', icon: LayoutDashboard, alert: red > 0 },
    ],
  }];
  const subTabs = v2 ? V2_TABS[parent] : undefined;

  const View = VIEWS[activeTab];
  return (
    <HmsShell
      navLabel="Radiology navigation" navGroups={v2 ? v2Nav : navGroups} activeKey={v2 ? parent : activeTab}
      onNavigate={v2 ? (k) => goTo(k === 'worklist' ? workHome(role) : k) : goTo}
      department={{ name: 'Radiology & Imaging', scope: 'X-ray · Ultrasound · CT · MRI', roleBadge: isAdmin ? 'ADMIN' : 'STAFF',
        roleName: isAdmin ? 'Radiology Admin' : 'Radiology staff', responsibility: isAdmin ? 'Catalogue · machines · compliance · staff' : 'Read-only view' }}
      roleLabel={isAdmin ? 'Radiology Admin' : 'Radiology'}
      crumb="Radiology · Department"
      crumbChip={<span style={{ marginLeft: '8px' }}><HmsBadge tone={failed ? 'red' : state ? 'green' : 'gray'} dot>{failed ? 'Not loaded' : state ? 'Live' : 'Loading'}</HmsBadge></span>}
      altShortcuts={{ KeyR: refresh, KeyM: () => goTo('machines'), KeyS: () => goTo('studies'), ...(v2 ? { KeyN: PRIMARY.onClick } : {}) }}
      shortcutHelp={[['Alt+M', 'Machines'], ['Alt+S', 'Study catalogue'], ['Alt+R', 'Refresh'], ...(v2 ? [['Alt+N', PRIMARY.label] as [string, string]] : [])]}
    >
      <HmsToast toast={toast} onClose={clear} />
      <HmsPageHeader
        title={v2 ? V2_TITLE[parent] : isAdmin ? 'Radiology Admin Workspace' : 'Radiology'}
        description="Modalities and the study catalogue, machines with their AERB licences and PC-PNDT registrations, staff credentials and the change history."
        actions={v2 ? [
          ...(parent === 'worklist' ? [{ label: 'Slot calendar', icon: CalendarClock, onClick: () => goTo('schedule') }] : []),
          ...(state ? [{ ...PRIMARY, primary: true, shortcutKey: 'N' }] : []),
        ] : [{ label: 'Refresh', icon: RefreshCw, onClick: refresh, shortcutKey: 'R' }]}
      />
      {failed && !state && <HmsNotice tone="red">Radiology could not be loaded. Check the connection and refresh (Alt+R).</HmsNotice>}
      {!state ? (!failed && <HmsEmpty>Loading…</HmsEmpty>) : (
        <>
          {!v2 && (<HmsKpiRow items={[
            { key: 'alerts', label: 'Compliance alerts', unit: 'machines', value: alerts.length, alert: red > 0,
              badge: red ? { text: `${red} EXPIRED/MISSING`, tone: 'red' } : alerts.length ? { text: 'DUE SOON', tone: 'amber' } : { text: 'CLEAR', tone: 'green' },
              caption: 'Licences, registrations, QA, maintenance', onOpen: () => goTo('machines', 'alerts'), title: 'Open machines with alerts' },
            { key: 'machines', label: 'Machines in service', unit: 'of all', value: `${state.machines.filter((m) => m.status === 'IN_SERVICE').length}/${state.machines.filter((m) => m.status !== 'RETIRED').length}`,
              badge: down ? { text: `${down} DOWN`, tone: 'amber' } : { text: 'OK', tone: 'green' }, caption: `${state.modalities.length} modalities`,
              onOpen: () => goTo('machines'), title: 'Open machines' },
            { key: 'studies', label: 'Studies offered', unit: 'orderable', value: state.studies.filter((s) => s.active).length,
              badge: state.studies.length ? { text: 'CATALOGUE', tone: 'blue' } : { text: 'EMPTY', tone: 'gray' }, caption: 'Prices held by Billing',
              onOpen: () => goTo('studies'), title: 'Open the study catalogue' },
            { key: 'creds', label: 'Credentials due', unit: 'staff', value: credentials.length,
              badge: credentials.some((c) => c.tone === 'red') ? { text: 'EXPIRED', tone: 'red' } : credentials.length ? { text: 'SOON', tone: 'amber' } : { text: 'CLEAR', tone: 'green' },
              caption: `${state.staff.length} Radiology staff${state.settings.rso ? '' : ' · no RSO'}`, captionTone: state.settings.rso ? 'muted' : 'amber',
              onOpen: () => goTo(isAdmin ? 'staff' : 'overview'), title: 'Open staff & credentials' },
          ]} />)}
          {v2 && parent === 'worklist' && (
            <HmsCountChips label="Radiology stages" value={stageOfView(activeTab, initialFilter || DEFAULT_PILL[activeTab])} onChange={(k) => goTo(...STAGE_VIEW[k as RadStage])}
              items={RAD_STAGES.map((st) => ({ key: st.key, label: st.label, count: stageCount(st.key), state: st.state }))} />
          )}
          {subTabs && <HmsSubTabs label={subTabs[0]} value={activeTab} onChange={(k) => goTo(k)} items={subTabs[1].filter((t) => isAdmin || !ADMIN_ONLY.has(t.key))} />}
          <View key={`${activeTab}-${initialFilter || ''}-${initialSelect || ''}-${press}`} state={state} isAdmin={isAdmin} act={act} onNavigate={goTo} initialFilter={initialFilter} initialSelect={initialSelect} notify={show} reload={() => void load()} />
          {dialog?.kind === 'study' && <StudyDialog state={state} study={dialog.study} onClose={() => setDialog(null)} onDone={done} />}
          {dialog?.kind === 'machine' && <MachineDialog state={state} machine={dialog.machine} onClose={() => setDialog(null)} onDone={done} />}
          {dialog?.kind === 'settings' && <SettingsDialog state={state} onClose={() => setDialog(null)} onDone={done} />}
        </>
      )}
    </HmsShell>
  );
};

export default RadiologyAdminWorkspace;
