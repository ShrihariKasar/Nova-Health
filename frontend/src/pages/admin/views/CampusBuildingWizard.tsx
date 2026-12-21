// Hospital Admin · Add a building: the old campus screen's flow (decision 10 Nov 2026), now saved on the server.
// Step 1 the building; step 2 its floors, the wards on each floor, and each ward's rooms and beds; step 3 a check of
// every code before anything is made. The server makes it all together or not at all (POST campus action=provision).
// Floor and basement counts come from the floors added; a ward's planned beds is the beds it gets.
import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Plus, Trash2 } from 'lucide-react';
import { HmsButton, HmsField, HmsModal, HmsNotice, INPUT } from '../../../components/hms';
import { useCurrency } from '../../../config/currency';
import { campusService } from '../../../services/campusService';
import type { Campus } from '../../../services/campusService';

/** beds: null until typed (gap §30.11 HA4: never a made-up number) */
type WardDraft = { key: number; name: string; type: string; department: string; nurse: string; bedType: string; rooms: number; beds: number | null };
type FloorDraft = { key: number; level: number; label: string; wing: string; wards: WardDraft[] };

const NOC_LABEL: Record<string, string> = { APPROVED: 'Approved', RENEWAL_DUE: 'Renewal due', INSPECTION_PENDING: 'Inspection pending' };
export const BED_TYPE_LABEL: Record<string, string> = {
  STANDARD: 'Standard ward bed', SEMI_PRIVATE: 'Semi-private', DELUXE_SUITE: 'Deluxe suite', ICU: 'ICU (no ventilator)', ICU_VENTILATOR: 'ICU with ventilator',
  HDU_MONITORED: 'HDU (monitored)', INCUBATOR_WARMER: 'Neonatal incubator', ISOLATION_BARRIER: 'Isolation', DAYCARE_CHAIR: 'Day-care chair',
  VIP_SUITE: 'VIP suite', CCU: 'CCU (cardiac care)', PICU: 'PICU (paediatric ICU)',
};
const floorCode = (level: number) => (level < 0 ? `B${-level}` : `F${level}`);
const floorName = (level: number) => (level < 0 ? `Basement ${-level}` : level === 0 ? 'Ground floor' : `Floor ${level}`);
const clean = (s: string) => s.trim().toUpperCase().replace(/\s+/g, '-');
const num = (v: string, max: number) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
let seq = 0;
const nextKey = () => ++seq;

/** Rooms and beds the server will make for a ward: beds spread over the rooms, the first rooms taking one extra each. */
export function wardLayout(code: string, rooms: number, beds: number): { room: string | null; beds: string[] }[] {
  if (!rooms) return [{ room: null, beds: Array.from({ length: beds }, (_, i) => `${code}-B${String(i + 1).padStart(2, '0')}`) }];
  return Array.from({ length: rooms }, (_, r) => {
    const room = `${code}-R${r + 1}`;
    const n = Math.floor(beds / rooms) + (r < beds % rooms ? 1 : 0);
    return { room, beds: Array.from({ length: n }, (_, i) => `${room}-B${String(i + 1).padStart(2, '0')}`) };
  });
}

export const CampusBuildingWizard: React.FC<{ campus: Campus; onClose: () => void; onDone: (c: Campus) => void }> = ({ campus, onClose, onDone }) => {
  const o = campus.options;
  const { format } = useCurrency();
  /** A bed type with its daily price from Billing's tariff (never typed here). */
  const bedLabel = (t: string) => `${BED_TYPE_LABEL[t] || t}${o.bedPrices[t] ? ` · ${format(o.bedPrices[t])}/day` : ''}`;
  const [step, setStep] = useState<1 | 2 | 3>(1);
  // type, Fire NOC, power backup and lifts are chosen or typed, never assumed (gap §30.11 HA4)
  const [b, setB] = useState({ code: '', name: '', type: '', fire_noc_status: '', fire_noc_valid_until: '',
    power_backup_kva: '', stretcher_lifts: '', intercom: '', central_oxygen: false, notes: '' });
  const [floors, setFloors] = useState<FloorDraft[]>([{ key: nextKey(), level: 0, label: 'Ground floor', wing: '', wards: [] }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const code = clean(b.code);
  const usual = (type: string) => o.wardBedType[type] || 'STANDARD';
  const setFloor = (k: number, patch: Partial<FloorDraft>) => setFloors((fs) => fs.map((f) => (f.key === k ? { ...f, ...patch } : f)));
  const setWard = (fk: number, wk: number, patch: Partial<WardDraft>) =>
    setFloors((fs) => fs.map((f) => (f.key === fk ? { ...f, wards: f.wards.map((w) => (w.key === wk ? { ...w, ...patch } : w)) } : f)));
  const addFloor = (below: boolean) => setFloors((fs) => {
    const level = below ? Math.min(0, ...fs.map((f) => f.level)) - 1 : Math.max(-1, ...fs.map((f) => f.level)) + 1;
    return [...fs, { key: nextKey(), level, label: floorName(level), wing: '', wards: [] }].sort((x, y) => x.level - y.level);
  });
  const addWard = (fk: number) => setFloors((fs) => fs.map((f) => (f.key === fk ? { ...f, wards: [...f.wards,
    { key: nextKey(), name: '', type: '', department: '', nurse: '', bedType: '', rooms: 0, beds: null }] } : f)));
  const wardCode = (f: FloorDraft, i: number) => `${code || 'BLD'}-${floorCode(f.level)}-W${i + 1}`;

  const above = floors.filter((f) => f.level >= 0).length;
  const basements = floors.length - above;
  const allWards = floors.flatMap((f) => f.wards);
  const totalBeds = allWards.reduce((n, w) => n + (w.beds ?? 0), 0);
  const totalRooms = allWards.reduce((n, w) => n + w.rooms, 0);

  const step1Error = !code ? 'Give the building a code.' : !/^[A-Z0-9][A-Z0-9_-]*$/.test(code) ? 'Code: letters, digits, "-" or "_".'
    : campus.buildings.some((x) => x.code === code) ? `Building ${code} already exists.` : b.name.trim().length < 2 ? 'Give the building a name.'
    : !b.type ? 'Choose the building type.' : !b.fire_noc_status ? 'Choose the Fire NOC status.'
    : !b.power_backup_kva.trim() ? 'Type the power backup in kVA (0 if there is none).' : !b.stretcher_lifts.trim() ? 'Type the number of stretcher lifts (0 if there are none).' : '';
  const step2Error = !floors.length ? 'Add at least one floor.'
    : new Set(floors.map((f) => f.level)).size !== floors.length ? 'Two floors have the same level.'
    : allWards.find((w) => w.name.trim().length < 2) ? 'Every ward needs a name.'
    : allWards.find((w) => !w.type) ? 'Every ward needs a type.'
    : allWards.find((w) => w.beds === null) ? 'Every ward needs its number of beds (0 is allowed).'
    : allWards.find((w) => w.beds && w.rooms > w.beds) ? 'A ward has more rooms than beds.' : '';

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const c = await campusService.provision({
        ...b, code, power_backup_kva: num(b.power_backup_kva, 100000), stretcher_lifts: num(b.stretcher_lifts, 100), fire_noc_valid_until: b.fire_noc_valid_until || null,
        floors: floors.map((f) => ({ level: f.level, code: floorCode(f.level), label: f.label, wing: f.wing,
          wards: f.wards.map((w) => ({ name: w.name.trim(), type: w.type, department: w.department || null, nurse_in_charge: w.nurse, bed_type: w.bedType || null, rooms: w.rooms, beds: w.beds ?? 0 })) })),
      });
      onDone(c);
      onClose();
    } catch (e) {
      setError(String((e as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Not saved.'));
    } finally {
      setBusy(false);
    }
  };

  const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' };
  const card: React.CSSProperties = { border: '1px solid var(--border-color)', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' };
  const muted: React.CSSProperties = { fontSize: '12px', color: 'var(--text-secondary)' };

  const footer = (
    <>
      {step > 1 && <HmsButton icon={ArrowLeft} onClick={() => setStep((s) => (s - 1) as 1 | 2)} disabled={busy}>Back</HmsButton>}
      <HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
      {step === 1 && <HmsButton variant="primary" icon={ArrowRight} disabled={!!step1Error} onClick={() => setStep(2)}>Floors & wards</HmsButton>}
      {step === 2 && <HmsButton variant="primary" icon={ArrowRight} disabled={!!step2Error} onClick={() => setStep(3)}>Check & create</HmsButton>}
      {step === 3 && <HmsButton variant="primary" icon={Check} disabled={busy} onClick={() => void create()}>{busy ? 'Creating…' : `Create ${code}`}</HmsButton>}
    </>
  );

  return (
    <HmsModal title={`Add a building · step ${step} of 3`} width={920} onClose={onClose} busy={busy} footer={footer}
      description={step === 1 ? 'The building itself.' : step === 2 ? 'Its floors, the wards on each floor, and each ward\'s rooms and beds.' : 'Every code below is made together, or nothing is.'}>
      {step === 1 && (
        <div style={grid}>
          <HmsField label="Code" required htmlFor="bw-code" hint="e.g. BLD1; starts every ward, room and bed code"><input id="bw-code" style={INPUT} value={b.code} onChange={(e) => setB({ ...b, code: e.target.value })} /></HmsField>
          <HmsField label="Name" required htmlFor="bw-name"><input id="bw-name" style={INPUT} value={b.name} onChange={(e) => setB({ ...b, name: e.target.value })} /></HmsField>
          <HmsField label="Type" required htmlFor="bw-type"><select id="bw-type" style={INPUT} value={b.type} onChange={(e) => setB({ ...b, type: e.target.value })}><option value="">Choose…</option>{o.buildingTypes.map((t) => <option key={t}>{t}</option>)}</select></HmsField>
          <HmsField label="Fire NOC" required htmlFor="bw-noc"><select id="bw-noc" style={INPUT} value={b.fire_noc_status} onChange={(e) => setB({ ...b, fire_noc_status: e.target.value })}><option value="">Choose…</option>{o.noc.map((x) => <option key={x} value={x}>{NOC_LABEL[x] || x}</option>)}</select></HmsField>
          <HmsField label="Fire NOC valid until" htmlFor="bw-nocd"><input id="bw-nocd" type="date" style={INPUT} value={b.fire_noc_valid_until} onChange={(e) => setB({ ...b, fire_noc_valid_until: e.target.value })} /></HmsField>
          <HmsField label="Power backup (kVA)" required hint="0 if there is none" htmlFor="bw-kva"><input id="bw-kva" type="number" min={0} style={INPUT} value={b.power_backup_kva} onChange={(e) => setB({ ...b, power_backup_kva: e.target.value })} /></HmsField>
          <HmsField label="Stretcher lifts" required hint="0 if there are none" htmlFor="bw-lifts"><input id="bw-lifts" type="number" min={0} style={INPUT} value={b.stretcher_lifts} onChange={(e) => setB({ ...b, stretcher_lifts: e.target.value })} /></HmsField>
          <HmsField label="Intercom" htmlFor="bw-ic"><input id="bw-ic" style={INPUT} value={b.intercom} onChange={(e) => setB({ ...b, intercom: e.target.value })} /></HmsField>
          <HmsField label="Central oxygen" htmlFor="bw-o2"><label style={{ display: 'flex', gap: '8px', alignItems: 'center', height: '40px' }}><input id="bw-o2" type="checkbox" checked={b.central_oxygen} onChange={(e) => setB({ ...b, central_oxygen: e.target.checked })} /> Yes</label></HmsField>
          <HmsField label="Notes" htmlFor="bw-notes"><input id="bw-notes" style={INPUT} value={b.notes} onChange={(e) => setB({ ...b, notes: e.target.value })} /></HmsField>
          {step1Error && b.code && <div role="alert" style={{ color: '#dc2626', fontSize: '13px', gridColumn: '1 / -1' }}>{step1Error}</div>}
        </div>
      )}

      {step === 2 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={muted}>{above} floor{above === 1 ? '' : 's'} above ground · {basements} basement{basements === 1 ? '' : 's'} · {allWards.length} ward{allWards.length === 1 ? "" : "s"} · {totalRooms} room{totalRooms === 1 ? "" : "s"} · {totalBeds} bed{totalBeds === 1 ? "" : "s"}</div>
          {floors.map((f) => (
            <div key={f.key} style={card}>
              <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr 1fr auto', gap: '10px', alignItems: 'end' }}>
                <HmsField label="Floor" htmlFor={`fl-${f.key}`}><input id={`fl-${f.key}`} style={{ ...INPUT, background: 'var(--bg-secondary)' }} value={floorCode(f.level)} readOnly /></HmsField>
                <HmsField label="Name" htmlFor={`fn-${f.key}`}><input id={`fn-${f.key}`} style={INPUT} value={f.label} onChange={(e) => setFloor(f.key, { label: e.target.value })} /></HmsField>
                <HmsField label="Wing" htmlFor={`fw-${f.key}`}><input id={`fw-${f.key}`} style={INPUT} value={f.wing} placeholder="e.g. East" onChange={(e) => setFloor(f.key, { wing: e.target.value })} /></HmsField>
                <HmsButton size="sm" variant="danger" icon={Trash2} aria-label={`Remove ${floorCode(f.level)}`} onClick={() => setFloors((fs) => fs.filter((x) => x.key !== f.key))} />
              </div>
              {f.wards.map((w, i) => (
                <div key={w.key} style={{ ...card, background: 'var(--bg-secondary)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: '13px' }}>Ward {wardCode(f, i)}</strong>
                    <HmsButton size="sm" variant="danger" icon={Trash2} aria-label={`Remove ward ${wardCode(f, i)}`} onClick={() => setFloor(f.key, { wards: f.wards.filter((x) => x.key !== w.key) })} />
                  </div>
                  <div style={grid}>
                    <HmsField label="Ward name" required htmlFor={`wn-${w.key}`}><input id={`wn-${w.key}`} style={INPUT} value={w.name} placeholder="e.g. General Ward A" onChange={(e) => setWard(f.key, w.key, { name: e.target.value })} /></HmsField>
                    <HmsField label="Ward type" required htmlFor={`wt-${w.key}`}><select id={`wt-${w.key}`} style={INPUT} value={w.type} onChange={(e) => setWard(f.key, w.key, { type: e.target.value })}><option value="">Choose…</option>{o.wardTypes.map((t) => <option key={t}>{t}</option>)}</select></HmsField>
                    <HmsField label="Department" htmlFor={`wd-${w.key}`}><select id={`wd-${w.key}`} style={INPUT} value={w.department} onChange={(e) => setWard(f.key, w.key, { department: e.target.value })}>
                      <option value="">— none —</option>{campus.departments.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}</select></HmsField>
                    <HmsField label="Nurse in charge" htmlFor={`wnc-${w.key}`}><input id={`wnc-${w.key}`} style={INPUT} value={w.nurse} onChange={(e) => setWard(f.key, w.key, { nurse: e.target.value })} /></HmsField>
                    <HmsField label="Bed type" htmlFor={`wb-${w.key}`} hint="Priced from Billing's bed tariff"><select id={`wb-${w.key}`} style={INPUT} value={w.bedType} onChange={(e) => setWard(f.key, w.key, { bedType: e.target.value })}>
                      <option value="">{bedLabel(usual(w.type))} (usual)</option>{o.bedTypes.map((t) => <option key={t} value={t}>{bedLabel(t)}</option>)}</select></HmsField>
                    <HmsField label="Rooms" htmlFor={`wr-${w.key}`} hint="0 = open bay, beds in the ward"><input id={`wr-${w.key}`} type="number" min={0} style={INPUT} value={w.rooms} onChange={(e) => setWard(f.key, w.key, { rooms: num(e.target.value, 100) })} /></HmsField>
                    <HmsField label="Beds" required htmlFor={`wbn-${w.key}`} hint="Becomes the ward's planned beds"><input id={`wbn-${w.key}`} type="number" min={0} style={INPUT} value={w.beds ?? ''} onChange={(e) => setWard(f.key, w.key, { beds: e.target.value === '' ? null : num(e.target.value, 500) })} /></HmsField>
                  </div>
                  <div style={muted}>{wardLayout(wardCode(f, i), w.rooms, w.beds ?? 0).map((g) => `${g.room ? `${g.room}: ` : ''}${g.beds.length} bed${g.beds.length === 1 ? '' : 's'}`).join(' · ') || 'No beds'}</div>
                </div>
              ))}
              <div><HmsButton size="sm" icon={Plus} onClick={() => addWard(f.key)}>Add ward on {floorCode(f.level)}</HmsButton></div>
            </div>
          ))}
          <div style={{ display: 'flex', gap: '8px' }}>
            <HmsButton size="sm" icon={Plus} onClick={() => addFloor(false)}>Add floor above</HmsButton>
            <HmsButton size="sm" icon={Plus} onClick={() => addFloor(true)}>Add basement</HmsButton>
          </div>
          {step2Error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>{step2Error}</div>}
        </div>
      )}

      {step === 3 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <HmsNotice tone="blue">{code} · {b.name} — {above} floor{above === 1 ? '' : 's'} above ground, {basements} basement{basements === 1 ? '' : 's'}, {allWards.length} ward{allWards.length === 1 ? "" : "s"}, {totalRooms} room{totalRooms === 1 ? "" : "s"}, {totalBeds} bed{totalBeds === 1 ? "" : "s"}.</HmsNotice>
          {floors.map((f) => (
            <div key={f.key} style={card}>
              <strong style={{ fontSize: '13px' }}>{floorCode(f.level)} · {f.label || floorName(f.level)}{f.wing ? ` · ${f.wing} wing` : ''}</strong>
              {!f.wards.length && <span style={muted}>No wards (rooms such as clinics can be added on this floor later).</span>}
              {f.wards.map((w, i) => (
                <div key={w.key} style={{ fontSize: '13px' }}>
                  <div><strong>{wardCode(f, i)}</strong> · {w.name} · {w.type} · {bedLabel(w.bedType || usual(w.type))} · {w.beds} beds{w.nurse ? ` · ${w.nurse}` : ''}</div>
                  {wardLayout(wardCode(f, i), w.rooms, w.beds ?? 0).map((g) => (
                    <div key={g.room || 'bay'} style={{ ...muted, paddingLeft: '12px' }}>{g.room ? `${g.room}: ` : 'Open bay: '}{g.beds.join(', ') || '—'}</div>
                  ))}
                </div>
              ))}
            </div>
          ))}
          {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>{error}</div>}
        </div>
      )}
    </HmsModal>
  );
};

export default CampusBuildingWizard;
