// Hospital Admin · Campus & beds (hospital-admin plan phase 7, HMS bible 19.6). Replaces the browser-only screen with the
// server's structure: buildings → floors → wards and rooms, and where each bed is. Physical structure only: admissions,
// ward nursing rosters, bed cleaning and bed tariffs belong to the IPD department, which is built later.
import React, { useCallback, useEffect, useState } from 'react';
import { BedDouble, Building2, ChevronDown, ChevronRight, CloudUpload, DoorOpen, Layers, Pencil, Plus, Power, Trash2, X } from 'lucide-react';
import { useCurrency } from '../../../config/currency';
import {
  HMS, HmsBadge, HmsBedCard, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal, HmsNotice, HmsRow,
  HmsSection, HmsStatStrip, HmsStatusPill, INPUT, TEXTAREA, resolveActiveKey,
} from '../../../components/hms';
import type { HmsListRow } from '../../../components/hms';
import { campusService } from '../../../services/campusService';
import type { Campus, CampusBuilding, CampusFloor, CampusRoom, CampusWard } from '../../../services/campusService';
import { BED_TYPE_LABEL, CampusBuildingWizard } from './CampusBuildingWizard';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { T } from '../../../styles/tokens';
import { haBedCard, haBuildingPill, haTag } from '../haRules';

type Notify = (message: string, tone?: 'success' | 'error') => void;
type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const BROWSER_KEY = 'north_hospital_campus_buildings';
const COPIED_KEY = 'north_hospital_campus_copied_to_server';
const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px', marginTop: '10px' };
const serverMsg = (e: unknown, f: string) => String((e as { response?: { data?: Raw } })?.response?.data?.error || f);
const NOC_LABEL: Record<string, string> = { APPROVED: 'Approved', RENEWAL_DUE: 'Renewal due', INSPECTION_PENDING: 'Inspection pending' };

/** choose: the select starts on "Choose…" with nothing picked (gap §30.11 HA4) */
type Field = { key: string; label: string; type?: 'text' | 'number' | 'date' | 'select' | 'check'; options?: { value: string; label: string }[]; required?: boolean; hint?: string; createOnly?: boolean; choose?: boolean };

const browserCampus = (): unknown[] => {
  try {
    if (localStorage.getItem(COPIED_KEY)) return [];
    const v = JSON.parse(localStorage.getItem(BROWSER_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

const FormDialog: React.FC<{ title: string; description?: string; fields: Field[]; initial: Raw; editing: boolean; submitLabel: string;
  onSubmit: (v: Raw) => Promise<Campus>; onClose: () => void; onDone: (c: Campus) => void }> = ({ title, description, fields, initial, editing, submitLabel, onSubmit, onClose, onDone }) => {
  const [v, setV] = useState<Raw>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shown = fields.filter((f) => !(editing && f.createOnly));
  const ok = shown.every((f) => !f.required || String(v[f.key] ?? '').trim());
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      onDone(await onSubmit(v));
      onClose();
    } catch (e) {
      setError(serverMsg(e, 'Not saved.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={title} description={description} width={680} onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" onClick={() => void submit()} disabled={busy || !ok}>{busy ? 'Saving…' : submitLabel}</HmsButton></>}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
        {shown.map((f) => (
          <HmsField key={f.key} label={f.label} htmlFor={`cf-${f.key}`} required={f.required} hint={f.hint}>
            {f.type === 'select' ? (
              <select id={`cf-${f.key}`} style={INPUT} value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })}>
                {f.choose && <option value="">Choose…</option>}
                {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : f.type === 'check' ? (
              <label style={{ display: 'flex', gap: '8px', alignItems: 'center', height: '40px' }}><input id={`cf-${f.key}`} type="checkbox" checked={!!v[f.key]} onChange={(e) => setV({ ...v, [f.key]: e.target.checked })} /> Yes</label>
            ) : (
              <input id={`cf-${f.key}`} type={f.type || 'text'} style={INPUT} value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
            )}
          </HmsField>
        ))}
      </div>
      {error && <div role="alert" style={ERR}>{error}</div>}
    </HmsModal>
  );
};

const ReasonDialog: React.FC<{ title: string; label: string; onSubmit: (r: string) => Promise<Campus>; onClose: () => void; onDone: (c: Campus) => void }> = ({ title, label, onSubmit, onClose, onDone }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <HmsModal title={title} onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Back</HmsButton><HmsButton variant="danger" disabled={busy || reason.trim().length < 5}
        onClick={() => { setBusy(true); setError(''); onSubmit(reason.trim()).then((c) => { onDone(c); onClose(); }).catch((e) => setError(serverMsg(e, 'Not saved.'))).finally(() => setBusy(false)); }}>{busy ? 'Saving…' : label}</HmsButton></>}>
      <HmsField label="Reason" htmlFor="cr-reason" required hint="At least 5 characters; kept in the audit trail"><textarea id="cr-reason" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} /></HmsField>
      {error && <div role="alert" style={ERR}>{error}</div>}
    </HmsModal>
  );
};

type Dialog = { kind: 'form'; title: string; description?: string; fields: Field[]; initial: Raw; editing: boolean; submitLabel: string; submit: (v: Raw) => Promise<Campus> }
  | { kind: 'reason'; title: string; label: string; submit: (r: string) => Promise<Campus> } | null;

const small: React.CSSProperties = { display: 'flex', gap: '6px', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' };
const PILLS = ['active', 'noc', 'inactive', 'all'];

/** `roomFor`: opened from Departments › "give it rooms" — show how to give that department a room.
 *  `pillFilter` (new look): open on a pill, e.g. Home's Fire NOC row opens "Fire NOC". */
export const AdminCampusView: React.FC<{ notify: Notify; roomFor?: string; onCloseGuide?: () => void; pillFilter?: string }> = ({ notify, roomFor, onCloseGuide, pillFilter }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [data, setData] = useState<Campus | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(v2 && pillFilter && PILLS.includes(pillFilter) ? pillFilter : 'active');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [browserCount, setBrowserCount] = useState(() => browserCampus().length);
  const [wizard, setWizard] = useState(false);
  const [openWards, setOpenWards] = useState<Set<string>>(new Set());
  const toggleWard = (id: string) => setOpenWards((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const load = useCallback(() => campusService.get().then((d) => { setData(d); setError(''); }).catch((e) => setError(serverMsg(e, 'The campus could not be loaded.'))), []);
  useEffect(() => { void load(); }, [load]);

  const o = data?.options;
  const { format } = useCurrency();
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const bedLabel = (t: string) => `${BED_TYPE_LABEL[t] || t}${o?.bedPrices?.[t] ? ` · ${format(o.bedPrices[t])}/day` : ''}`;
  const opts = (xs: string[]) => xs.map((x) => ({ value: x, label: x }));
  const deptOpts = [{ value: '', label: '— none —' }, ...(data?.departments || []).map((d) => ({ value: d.code, label: d.name }))];
  const BUILDING: Field[] = [
    { key: 'code', label: 'Code', required: true, createOnly: true, hint: 'e.g. BLK-A; cannot change later' }, { key: 'name', label: 'Name', required: true },
    { key: 'type', label: 'Type', type: 'select', options: opts(o?.buildingTypes || []), choose: true, required: true },
    { key: 'fire_noc_status', label: 'Fire NOC', type: 'select', options: (o?.noc || []).map((x) => ({ value: x, label: NOC_LABEL[x] || x })), choose: true, required: true },
    { key: 'fire_noc_valid_until', label: 'Fire NOC valid until', type: 'date' }, { key: 'power_backup_kva', label: 'Power backup (kVA)', type: 'number', required: true, hint: '0 if there is none' },
    { key: 'stretcher_lifts', label: 'Stretcher lifts', type: 'number', required: true, hint: '0 if there are none' }, { key: 'intercom', label: 'Intercom' }, { key: 'central_oxygen', label: 'Central oxygen', type: 'check' },
    { key: 'notes', label: 'Notes' },
  ];
  const FLOOR: Field[] = [{ key: 'code', label: 'Code', required: true, createOnly: true, hint: 'e.g. F0, F1, B1' }, { key: 'level', label: 'Level', type: 'number', hint: '0 ground, -1 basement' },
    { key: 'label', label: 'Name', hint: 'e.g. Ground floor' }, { key: 'wing', label: 'Wing' }, { key: 'access_zone', label: 'Access zone' }];
  const WARD: Field[] = [{ key: 'code', label: 'Code', required: true, createOnly: true, hint: 'e.g. W4B' }, { key: 'name', label: 'Name', required: true },
    { key: 'type', label: 'Type', type: 'select', options: opts(o?.wardTypes || []), choose: true, required: true }, { key: 'department', label: 'Department', type: 'select', options: deptOpts },
    { key: 'nurse_in_charge', label: 'Nurse in charge' },
    { key: 'planned_beds', label: 'Planned beds', type: 'number', hint: 'Beds can be added up to this; not below the beds already there' }];
  const bedTypeOpts = (usual: string) => [{ value: '', label: `${bedLabel(usual)} (usual)` },
    ...(o?.bedTypes || []).map((t) => ({ value: t, label: bedLabel(t) }))];
  const NEW_WARD: Field[] = [{ key: 'name', label: 'Ward name', required: true }, { key: 'type', label: 'Ward type', type: 'select', options: opts(o?.wardTypes || []), choose: true, required: true },
    { key: 'department', label: 'Department', type: 'select', options: deptOpts }, { key: 'nurse_in_charge', label: 'Nurse in charge' },
    { key: 'bed_type', label: 'Bed type', type: 'select', options: bedTypeOpts('STANDARD').map((x, i) => (i ? x : { value: '', label: 'Usual for the ward type' })), hint: "Priced from Billing's bed tariff" },
    { key: 'rooms', label: 'Rooms', type: 'number', hint: '0 = open bay, beds in the ward' }, { key: 'beds', label: 'Beds', type: 'number', required: true, hint: "Becomes the ward's planned beds (0 is allowed)" }];
  const ROOM: Field[] = [{ key: 'number', label: 'Room number', required: true, createOnly: true }, { key: 'type', label: 'Type', type: 'select', options: opts(o?.roomTypes || []), choose: true, required: true },
    { key: 'capacity', label: 'Capacity', type: 'number' }, { key: 'department', label: 'Department', type: 'select', options: deptOpts }];

  const form = (title: string, fields: Field[], initial: Raw, editing: boolean, submit: (v: Raw) => Promise<Campus>, msg: string, description?: string) =>
    setDialog({ kind: 'form', title, fields, initial, editing, submitLabel: editing ? 'Save' : 'Add', description, submit: (v) => submit(v).then((c) => { notify(msg); return c; }) });
  const reason = (title: string, label: string, submit: (r: string) => Promise<Campus>, msg: string) =>
    setDialog({ kind: 'reason', title, label, submit: (r) => submit(r).then((c) => { notify(msg); return c; }) });

  const all = data?.buildings || [];
  const q = search.trim().toLowerCase();
  const shown = all.filter((b) => (pill === 'all' || (pill === 'active' ? b.active : pill === 'noc' ? b.fireNocStatus !== 'APPROVED' : !b.active))
    && (!q || [b.code, b.name, b.type, ...b.floors.flatMap((f) => f.wards.map((w) => `${w.code} ${w.name}`))].some((x) => x.toLowerCase().includes(q))));
  const rows: HmsListRow[] = shown.map((b) => ({
    key: b.id, title: `${b.code} · ${b.name}`,
    badge: v2 ? <HmsStatusPill {...haBuildingPill(b)} />
      : !b.active ? <HmsBadge tone="gray">INACTIVE</HmsBadge> : b.fireNocStatus !== 'APPROVED' ? <HmsBadge tone="amber">NOC {NOC_LABEL[b.fireNocStatus]?.toUpperCase()}</HmsBadge> : <HmsBadge tone="green">ACTIVE</HmsBadge>,
    sub: `${plural(b.floors.length, 'floor')} · ${plural(b.wards, 'ward')} · ${plural(b.rooms, 'room')}`, metaLeft: b.type || undefined, metaRight: plural(b.beds.total, 'bed'),
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const b = shown.find((x) => x.id === activeKey) || null;
  const count = (fn: (x: CampusBuilding) => boolean) => all.filter(fn).length;

  const addBeds = (w: CampusWard) => {
    const room = w.plannedBeds - w.beds.total;
    if (room <= 0) { notify(`${w.code} has all ${w.plannedBeds} planned beds. Edit the ward to raise planned beds first.`, 'error'); return; }
    form(`Add beds · ${w.code}`, [{ key: 'count', label: 'How many beds', type: 'number', required: true, hint: `Up to ${room} more (${w.beds.total} of ${w.plannedBeds} planned)` },
      { key: 'room_id', label: 'In room', type: 'select', options: [{ value: '', label: 'Open bay (no room)' }, ...w.rooms.map((r) => ({ value: r.id, label: r.number }))] },
      { key: 'bed_type', label: 'Bed type', type: 'select', options: bedTypeOpts(w.bedType) }],
      { count: 1, room_id: '', bed_type: '' }, false, (v) => campusService.addBeds(w.id, Number(v.count), v.room_id, v.bed_type), `Beds added to ${w.code}.`,
      `Numbered after the ward or room (${w.code}-B01 …); they start available and empty, priced from Billing's bed tariff.`);
  };
  const addWardRoom = (w: CampusWard) => form(`Add a room · ${w.code}`, ROOM, { type: '', capacity: 1, department: w.department || '' }, false,
    (v) => campusService.saveRoom({ ...v, ward_id: w.id }), 'Room added.');
  const editWard = (w: CampusWard) => form(`Edit · ${w.code}`, WARD, { name: w.name, type: w.type, department: w.department || '', nurse_in_charge: w.nurseInCharge, planned_beds: w.plannedBeds }, true,
    (v) => campusService.saveWard(v, w.id), `${w.code} saved.`);
  const switchWard = (w: CampusWard) => reason(`${w.active ? 'Deactivate' : 'Reactivate'} ${w.code}`, w.active ? 'Deactivate' : 'Reactivate',
    (r) => campusService.setActive('ward', w.id, !w.active, r), `${w.code} ${w.active ? 'deactivated' : 'reactivated'}.`);
  const wardHint = (w: CampusWard) => [w.type, w.departmentName, w.nurseInCharge && `Nurse ${w.nurseInCharge}`, bedLabel(w.bedType)].filter(Boolean).join(' · ');

  // old look: a ward as a text row with icon buttons; the new look uses wardBlockV2
  const wardRow = (w: CampusWard, last: boolean) => (
    <HmsRow key={w.id} last={last}
      label={<>{w.code} · {w.name}{w.active ? '' : ' (inactive)'}</>}
      hint={wardHint(w)}
      value={<span style={small}>
        <HmsBadge tone={w.beds.total > w.plannedBeds ? 'amber' : w.beds.total === w.plannedBeds ? 'green' : 'gray'}
          title={w.beds.total > w.plannedBeds ? 'More beds than planned: remove the extra or raise the plan' : 'Beds / planned beds'}>{w.beds.total}/{w.plannedBeds || 0} beds</HmsBadge>
        {!!w.bedList.length && <HmsButton size="sm" icon={openWards.has(w.id) ? ChevronDown : ChevronRight} aria-label={openWards.has(w.id) ? `Hide ${w.code} beds` : `Show ${w.code} beds`}
          title={openWards.has(w.id) ? 'Hide beds' : 'Show beds'} onClick={() => toggleWard(w.id)} />}
        {w.active && <HmsButton size="sm" icon={BedDouble} aria-label={`Add beds to ${w.code}`} title="Add beds" onClick={() => addBeds(w)} />}
        {w.active && <HmsButton size="sm" icon={DoorOpen} aria-label={`Add a room to ${w.code}`} title="Add room" onClick={() => addWardRoom(w)} />}
        <HmsButton size="sm" icon={Pencil} aria-label={`Edit ${w.code}`} title="Edit ward" onClick={() => editWard(w)} />
        <HmsButton size="sm" icon={w.active ? X : Power} aria-label={w.active ? 'Deactivate' : 'Reactivate'} title={w.active ? 'Deactivate ward' : 'Reactivate ward'} onClick={() => switchWard(w)} />
      </span>} />
  );

  // a room's type, capacity and department can change later (the number stays): e.g. a room made before its department
  const editRoom = (r: CampusRoom) => form(`Edit room · ${r.number}`, ROOM.map((fl) => (fl.key === 'type' && !(o?.roomTypes || []).includes(r.type)
    ? { ...fl, options: opts([r.type, ...(o?.roomTypes || [])]) } : fl)),
  { type: r.type, capacity: r.capacity, department: r.department || '' }, true, (v) => campusService.saveRoom(v, r.id), `Room ${r.number} saved.`,
  'Changing the department frees the room from the doctor seated in it.');
  const editRoomButton = (r: CampusRoom) => (
    <HmsButton size="sm" icon={Pencil} aria-label={`Edit room ${r.number}`} title="Edit room" onClick={() => editRoom(r)} />
  );

  // new look: a room as a small card (number, type, department, size) with a labelled Edit button
  const roomCardV2 = (r: CampusRoom, size: string) => (
    <div key={r.id} style={{ border: `1px solid ${HMS.border}`, borderRadius: T['r-md'], padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '6px', background: T.surface, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
        <DoorOpen size={14} aria-hidden="true" color={T['text-secondary']} style={{ flexShrink: 0 }} />
        <strong style={{ fontSize: '14px', color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Room {r.number}</strong>
      </div>
      <div style={{ fontSize: '12px', color: T['text-secondary'] }}>{[r.type, r.departmentName, size].filter(Boolean).join(' · ')}</div>
      <div><HmsButton size="sm" icon={Pencil} aria-label={`Edit room ${r.number}`} onClick={() => editRoom(r)}>Edit</HmsButton></div>
    </div>
  );
  const GRID: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '8px' };
  const SUBHEAD: React.CSSProperties = { fontSize: '12px', fontWeight: 600, color: T['text-secondary'] };
  const wardBlockV2 = (w: CampusWard) => (
    <div key={w.id} role="group" aria-label={`Ward ${w.code}`} style={{ padding: '12px 14px', borderBottom: `1px solid ${HMS.border}`, display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>
          <div style={{ fontWeight: 700, color: T.text }}>{w.code} · {w.name}{w.active ? '' : ' (inactive)'}</div>
          <div style={{ fontSize: '12px', color: T['text-secondary'] }}>{wardHint(w)}</div>
        </div>
        <span title={w.beds.total > w.plannedBeds ? 'More beds than planned: remove the extra or raise the plan' : 'Beds / planned beds'}>
          <HmsStatusPill {...haTag(w.beds.total > w.plannedBeds ? 'amber' : w.beds.total === w.plannedBeds ? 'green' : 'gray', `${w.beds.total} of ${w.plannedBeds || 0} beds`)} />
        </span>
      </div>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {w.active && <HmsButton size="sm" icon={BedDouble} aria-label={`Add beds to ${w.code}`} onClick={() => addBeds(w)}>Add beds</HmsButton>}
        {w.active && <HmsButton size="sm" icon={DoorOpen} aria-label={`Add a room to ${w.code}`} onClick={() => addWardRoom(w)}>Add room</HmsButton>}
        <HmsButton size="sm" icon={Pencil} aria-label={`Edit ${w.code}`} onClick={() => editWard(w)}>Edit ward</HmsButton>
        <HmsButton size="sm" icon={w.active ? X : Power} aria-label={`${w.active ? 'Deactivate' : 'Reactivate'} ${w.code}`} onClick={() => switchWard(w)}>{w.active ? 'Deactivate' : 'Reactivate'}</HmsButton>
      </div>
      <div role="group" aria-label={`${w.code} beds`} style={{ ...GRID, gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
        {w.bedList.map((x) => {
          const card = haBedCard(x.status);
          return (
            // a free bed (never used) can be removed from its card
            <HmsBedCard key={x.id} bed={x.number} state={card.state} patient={BED_TYPE_LABEL[x.type] || x.type}
              meta={[x.room && `Room ${x.room}`, card.removable ? 'Select to remove' : card.note].filter(Boolean).join(' · ') || undefined}
              onClick={card.removable ? () => reason(`Remove bed ${x.number}`, 'Remove bed', (r) => campusService.removeBed(x.id, r), `${x.number} removed.`) : undefined} />
          );
        })}
        {!w.bedList.length && (
          <div style={{ border: `1px dashed ${HMS.border}`, borderRadius: T['r-md'], padding: '12px', display: 'flex', flexDirection: 'column', gap: '4px', justifyContent: 'center', minHeight: '72px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 600, color: T.text, fontSize: '13px' }}><BedDouble size={14} aria-hidden="true" />No beds yet</span>
            <span style={{ fontSize: '12px', color: T['text-secondary'] }}>{w.plannedBeds ? `${w.plannedBeds} planned. ` : ''}{w.active ? 'Use Add beds.' : 'Reactivate the ward to add beds.'}</span>
          </div>
        )}
      </div>
      {!!w.rooms.length && (<>
        <div style={SUBHEAD}>Rooms in this ward ({w.rooms.length})</div>
        <div style={GRID}>{w.rooms.map((r) => roomCardV2(r, `${r.beds.total} bed${r.beds.total === 1 ? '' : 's'}`))}</div>
      </>)}
    </div>
  );

  const floorSection = (f: CampusFloor) => (
    <HmsSection key={f.id} title={`Floor ${f.code}${f.label ? ` · ${f.label}` : ''}${f.wing ? ` · ${f.wing} wing` : ''}${f.active ? '' : ' (inactive)'}`}>
      {v2 && f.wards.map((w) => wardBlockV2(w))}
      {v2 && !!f.rooms.length && (
        <div style={{ padding: '12px 14px', borderBottom: `1px solid ${HMS.border}`, display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={SUBHEAD}>Rooms on this floor ({f.rooms.length})</div>
          <div style={GRID}>{f.rooms.map((r) => roomCardV2(r, `capacity ${r.capacity}`))}</div>
        </div>
      )}
      {!v2 && f.wards.map((w, i) => (
        <React.Fragment key={w.id}>
          {wardRow(w, i === f.wards.length - 1 && f.rooms.length === 0 && !w.rooms.length && !openWards.has(w.id))}
          {openWards.has(w.id) && w.bedList.map((x) => (
            <HmsRow key={x.id} label={<span style={{ paddingLeft: '16px' }}>{x.number}</span>}
              hint={<span style={{ paddingLeft: '16px' }}>{[x.room && `Room ${x.room}`, o?.bedPrices?.[x.type] ? bedLabel(x.type) : `${BED_TYPE_LABEL[x.type] || x.type} · no price yet (Billing → Tariff master)`, x.status === 'AVAILABLE' ? 'free' : x.status.toLowerCase().replace(/_/g, ' ')].filter(Boolean).join(' · ')}</span>}
              value={<span style={small}>
                <HmsButton size="sm" variant="danger" icon={Trash2} disabled={x.status !== 'AVAILABLE'} aria-label={`Remove ${x.number}`}
                  title={x.status === 'AVAILABLE' ? 'Remove this bed (only if it was never used)' : 'Only a free bed can be removed'}
                  onClick={() => reason(`Remove bed ${x.number}`, 'Remove bed', (r) => campusService.removeBed(x.id, r), `${x.number} removed.`)} />
              </span>} />
          ))}
        </React.Fragment>
      ))}
      {!v2 && f.wards.flatMap((w) => w.rooms.map((r) => <HmsRow key={r.id} label={`   Room ${r.number} (in ${w.code}) · ${r.type}${r.departmentName ? ` · ${r.departmentName}` : ''}`}
        value={<span style={small}>{`${r.beds.total} bed${r.beds.total === 1 ? '' : 's'}`}{editRoomButton(r)}</span>} />))}
      {!v2 && f.rooms.map((r) => <HmsRow key={r.id} label={`Room ${r.number} · ${r.type}${r.departmentName ? ` · ${r.departmentName}` : ''}`}
        value={<span style={small}>{`capacity ${r.capacity}`}{editRoomButton(r)}</span>} />)}
      {!f.wards.length && !f.rooms.length && (v2
        ? <div style={{ padding: '12px 14px', fontSize: '13px', color: T['text-secondary'] }}>Nothing on this floor yet. Use Add ward or Add room.</div>
        : <HmsRow label="Nothing on this floor yet" value="—" />)}
      {f.active && (
        <div style={{ display: 'flex', gap: '8px', padding: '10px 14px' }}>
          <HmsButton size="sm" icon={Plus} onClick={() => form(`Add a ward · floor ${f.code}`, NEW_WARD, { type: '', department: '', nurse_in_charge: '', bed_type: '', rooms: 0, beds: '' }, false,
            (v) => campusService.addWard(f.id, { ...v, rooms: Number(v.rooms) || 0, beds: Number(v.beds) || 0, department: v.department || null, bed_type: v.bed_type || null }), 'Ward added with its rooms and beds.',
            `Coded ${b?.code || 'BLD'}-${f.code}-W1, W2 …; rooms ${'…'}-R1 and beds …-B01 are made with it.`)}>Add ward</HmsButton>
          <HmsButton size="sm" icon={DoorOpen} onClick={() => form(`Add a room · floor ${f.code}`, ROOM, { type: '', capacity: 1, department: '' }, false, (v) => campusService.saveRoom({ ...v, floor_id: f.id }), 'Room added.')}>Add room</HmsButton>
          <HmsButton size="sm" icon={Pencil} onClick={() => form(`Edit floor ${f.code}`, FLOOR, { level: f.level, label: f.label, wing: f.wing, access_zone: f.accessZone }, true, (v) => campusService.saveFloor(v, f.id), 'Floor saved.')}>Edit</HmsButton>
          <HmsButton size="sm" icon={X} onClick={() => reason(`Deactivate floor ${f.code}`, 'Deactivate', (r) => campusService.setActive('floor', f.id, false, r), `Floor ${f.code} deactivated.`)}>Deactivate</HmsButton>
        </div>
      )}
    </HmsSection>
  );

  if (error && !data) return <HmsNotice tone="red">{error}</HmsNotice>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {roomFor && (
        <HmsNotice tone="blue" action={onCloseGuide && <HmsButton size="sm" icon={X} onClick={onCloseGuide}>Close</HmsButton>}>
          <strong>Give {roomFor} a room</strong>
          <div style={{ fontSize: '13px', marginTop: '4px', lineHeight: 1.6 }}>
            1. Open a building on the left (no building yet? press <strong>Add building</strong>).<br />
            2. Under its floor, press the pencil <strong>✎</strong> next to a room, choose <strong>{roomFor}</strong> as its <strong>Department</strong>, and save.<br />
            3. No free room? Press <strong>Add room</strong> under the floor, name it (e.g. "{roomFor} office") and choose <strong>{roomFor}</strong> as its Department.<br />
            The room then shows on the department's page under <strong>Rooms</strong>.
          </div>
        </HmsNotice>
      )}
      {browserCount > 0 && (
        <HmsNotice tone="amber" action={<HmsButton size="sm" icon={CloudUpload} onClick={() => void campusService.importBrowser(browserCampus())
          .then((c) => { setData(c); try { localStorage.setItem(COPIED_KEY, new Date().toISOString()); } catch { /* private window */ } setBrowserCount(0); const m = c.imported || {}; notify(`Copied to the server: ${m.buildings || 0} buildings, ${m.floors || 0} floors, ${m.wards || 0} wards, ${m.rooms || 0} rooms${m.skipped ? ` (${m.skipped} already there or unreadable)` : ''}.`); })
          .catch((e) => notify(serverMsg(e, 'Not copied.'), 'error'))}>Copy to server</HmsButton>}>
          This browser still holds {browserCount} building{browserCount > 1 ? 's' : ''} from the old screen. Copy the structure to the server once (buildings, floors, wards and rooms; patient and nursing details are not copied).
        </HmsNotice>
      )}
      {!!data?.unplacedBeds.length && (
        <HmsNotice tone="amber">{data.unplacedBeds.length} bed{data.unplacedBeds.length > 1 ? 's are' : ' is'} not in any ward yet ({data.unplacedBeds.slice(0, 6).map((x) => x.number).join(', ')}{data.unplacedBeds.length > 6 ? '…' : ''}). Open a building and use a ward's Place bed to put them in.</HmsNotice>
      )}
      <HmsMasterDetail
        listId="ha-campus" title="Campus & beds" total={all.length} rows={rows} search={search} onSearch={setSearch}
        description={data ? `${all.length} buildings · ${data.allBeds.total} beds in the hospital (${data.allBeds.available} free, ${data.allBeds.occupied} occupied).` : 'Buildings, floors, wards and rooms.'}
        searchPlaceholder="Search building or ward"
        headerAction={<HmsButton size="sm" variant="primary" icon={Plus} disabled={!data} onClick={() => setWizard(true)}>Add building</HmsButton>}
        pills={[
          { key: 'active', label: 'Active', count: count((x) => x.active) },
          { key: 'noc', label: 'Fire NOC', count: count((x) => x.fireNocStatus !== 'APPROVED'), tone: count((x) => x.fireNocStatus !== 'APPROVED') ? 'amber' : undefined },
          { key: 'inactive', label: 'Inactive', count: count((x) => !x.active) },
          { key: 'all', label: 'All', count: all.length },
        ]}
        activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
        {...(v2 ? { layout: 'table' as const, tableHeaders: { title: 'Building', metaLeft: 'Type', metaRight: 'Beds', badge: 'Status' } } : {})}
        primaryLabel="open" onPrimary={setSelected} detailLabel="Building" emptyText={data === null ? 'Loading…' : 'No building yet. Add one, or copy the old screen\'s campus to the server.'}
        renderDetail={() => {
          if (!b || !data) return <HmsEmpty>{data === null ? 'Loading…' : 'Add a building to start.'}</HmsEmpty>;
          const wards = b.floors.flatMap((f) => f.wards.filter((w) => w.active));
          return (
            <>
              <HmsDetailHeader icon={Building2} title={`${b.code} · ${b.name}`} subtitle={b.type || 'Building'}
                badge={v2 ? <HmsStatusPill {...haBuildingPill(b)} /> : b.active ? <HmsBadge tone="green">ACTIVE</HmsBadge> : <HmsBadge tone="gray">INACTIVE</HmsBadge>} />
              <HmsStatStrip items={[
                { label: 'Floors', value: b.floors.length, note: `${b.floors.filter((f) => f.level >= 0).length} above ground · ${b.floors.filter((f) => f.level < 0).length} basement` },
                { label: 'Wards · rooms', value: `${b.wards} · ${b.rooms}` },
                { label: 'Beds', value: b.beds.total, note: `${b.beds.available} free · ${b.beds.occupied} occupied` },
                { label: 'Fire NOC', value: NOC_LABEL[b.fireNocStatus] || b.fireNocStatus, tone: b.fireNocStatus === 'APPROVED' ? 'green' : 'amber', note: b.fireNocValidUntil ? `until ${new Date(b.fireNocValidUntil).toLocaleDateString('en-IN')}` : undefined },
              ]} />
              <HmsDetailBody>
                <HmsSection title="Building">
                  <HmsRow label="Central oxygen · stretcher lifts" value={`${b.centralOxygen ? 'Yes' : 'No'} · ${b.stretcherLifts}`} />
                  <HmsRow label="Power backup · intercom" value={`${b.powerBackupKva} kVA · ${b.intercom || '—'}`} />
                  <HmsRow label="Notes" value={b.notes || '—'} last />
                </HmsSection>
                {b.floors.length ? b.floors.map(floorSection) : <HmsNotice tone="amber">No floors yet: add the floors, then the wards and rooms on each.</HmsNotice>}
                {!!data.unplacedBeds.length && wards.length > 0 && (
                  <HmsSection title="Beds not in any ward">
                    {data.unplacedBeds.map((x, i) => (
                      <HmsRow key={x.id} label={`${x.number}${x.room ? ` (room ${x.room})` : ''} · ${x.status.toLowerCase()}`} last={i === data.unplacedBeds.length - 1}
                        value={<HmsButton size="sm" icon={Layers} disabled={x.status === 'OCCUPIED'} onClick={() => form(`Place bed ${x.number}`, [{ key: 'ward_id', label: 'Ward', type: 'select', choose: true, required: true, options: wards.map((w) => ({ value: w.id, label: `${w.code} · ${w.name}` })) }],
                          { ward_id: '' }, false, (v) => campusService.placeBed(x.id, v.ward_id), `${x.number} placed.`)}>Place bed</HmsButton>} />
                    ))}
                  </HmsSection>
                )}
              </HmsDetailBody>
              <HmsDetailFooter>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px', width: '100%' }}>
                  <HmsButton block variant="primary" icon={Plus} disabled={!b.active} onClick={() => form(`Add a floor · ${b.code}`, FLOOR, { level: b.floors.length, label: '', wing: '', access_zone: '' }, false,
                    (v) => campusService.saveFloor({ ...v, building_id: b.id }), 'Floor added.')}>Add floor</HmsButton>
                  <HmsButton block icon={Pencil} onClick={() => form(`Edit · ${b.code}`, BUILDING, { name: b.name, type: b.type || '', total_floors: b.totalFloors, basements: b.basements, fire_noc_status: b.fireNocStatus,
                    fire_noc_valid_until: b.fireNocValidUntil || '', power_backup_kva: b.powerBackupKva, stretcher_lifts: b.stretcherLifts, intercom: b.intercom, central_oxygen: b.centralOxygen, notes: b.notes }, true,
                    (v) => campusService.saveBuilding(v, b.id), `${b.code} saved.`)}>Edit building</HmsButton>
                  <HmsButton block variant={b.active ? 'danger' : 'primary'} icon={b.active ? X : Power} onClick={() => reason(`${b.active ? 'Deactivate' : 'Reactivate'} ${b.code}`, b.active ? 'Deactivate' : 'Reactivate',
                    (r) => campusService.setActive('building', b.id, !b.active, r), `${b.code} ${b.active ? 'deactivated' : 'reactivated'}.`)}>{b.active ? 'Deactivate' : 'Reactivate'}</HmsButton>
                </div>
              </HmsDetailFooter>
            </>
          );
        }}
      />
      {dialog?.kind === 'form' && <FormDialog title={dialog.title} description={dialog.description} fields={dialog.fields} initial={dialog.initial} editing={dialog.editing}
        submitLabel={dialog.submitLabel} onSubmit={dialog.submit} onClose={() => setDialog(null)} onDone={(c) => setData(c)} />}
      {wizard && data && <CampusBuildingWizard campus={data} onClose={() => setWizard(false)}
        onDone={(c) => { setData(c); const m = c.provisioned || {}; notify(`Building created: ${m.floors || 0} floors, ${m.wards || 0} wards, ${m.rooms || 0} rooms, ${m.beds || 0} beds.`); }} />}
      {dialog?.kind === 'reason' && <ReasonDialog title={dialog.title} label={dialog.label} onSubmit={dialog.submit} onClose={() => setDialog(null)} onDone={(c) => setData(c)} />}
    </div>
  );
};

export default AdminCampusView;
