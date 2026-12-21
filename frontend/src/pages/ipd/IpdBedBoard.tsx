// IPD bed board in the new look (docs/HEALTHRAY_GAP.md section 18): one card per bed, grouped by ward. An occupied bed
// shows the patient, the day of stay, the stage and the MEWS; it opens the patient record. A free bed shows its type and
// price; it opens Admit. The stage chips above choose which stays show. No server calls of its own.
import React, { useState } from 'react';
import { Search, LogOut } from 'lucide-react';
import { HmsButton, HmsCountChips, HmsEmpty, PANEL } from '../../components/hms';
import type { HmsState } from '../../components/hms';
import type { InpatientAdmissionRecord } from '../../services/ipdService';
import { T } from '../../styles/tokens';
import { STAY_STAGES, stayStage, type StayStage } from './ipdRules';

type Adm = InpatientAdmissionRecord;
export interface BoardBed { id: string; bedNumber: string; wardName: string; bedType?: string; dailyTariff?: string | number }

const MEWS_STATE: Record<string, HmsState> = { RED_CRITICAL: 'danger', ORANGE_URGENT: 'waiting', YELLOW_WATCH: 'waiting', NORMAL: 'done' };
const STAGE = Object.fromEntries(STAY_STAGES.map((s) => [s.key, s])) as Record<StayStage, (typeof STAY_STAGES)[number]>;
const daysIn = (a: Adm, now: Date) => Math.max(1, Math.ceil((now.getTime() - new Date(a.admissionDate).getTime()) / 86400000));
const prettify = (s?: string | null) => (s ? s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '');
const has = (q: string, ...parts: (string | null | undefined)[]) => !q || parts.join(' ').toLowerCase().includes(q.toLowerCase());
const byBed = (x: string, y: string) => (x || '').localeCompare(y || '', undefined, { numeric: true });

const pill = (state: HmsState, text: string) => (
  <span style={{ fontSize: T['fs-xs'], fontWeight: 700, padding: '1px 8px', borderRadius: T['r-pill'], whiteSpace: 'nowrap', background: `var(--st-${state}-bg)`, color: `var(--st-${state}-text)` }}>{text}</span>
);
const CARD: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: '4px', minHeight: '96px', padding: '12px 14px', textAlign: 'left', borderRadius: T['r-md'],
  border: `1px solid ${T['border-card']}`, background: T.surface, font: 'inherit', color: T.text, boxSizing: 'border-box', minWidth: 0,
};
const line = (extra?: React.CSSProperties): React.CSSProperties => ({ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', minWidth: 0, ...extra });
const clip: React.CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };

export const IpdBedBoard: React.FC<{
  admissions: Adm[]; leftToday: Adm[]; beds: BoardBed[]; stage: StayStage | ''; money: (n: number) => string;
  onOpen: (a: Adm) => void; onAdmit: () => void; onAllDischarged?: () => void;
}> = ({ admissions, leftToday, beds, stage: initialStage, money, onOpen, onAdmit, onAllDischarged }) => {
  const [search, setSearch] = useState('');
  // one filter for the whole board: all beds, free beds, a stage of stay, or MEWS >= 4 (a stage link from elsewhere opens on it)
  const [show, setShow] = useState<string>(initialStage ? `stage:${initialStage}` : 'all');
  const stage = (show.startsWith('stage:') ? show.slice(6) : '') as StayStage | '';
  const now = new Date();
  const leavers = stage === 'discharged';

  type Card = { key: string; ward: string; bed: string; adm?: Adm; free?: BoardBed };
  const occupied: Card[] = (leavers ? leftToday : admissions)
    .filter((a) => leavers || !stage || stayStage(a, now) === stage)
    .map((a) => ({ key: `adm-${a.id}`, ward: a.wardName || 'No ward', bed: a.bedNumber || '—', adm: a }));
  const free: Card[] = stage || show === 'mews' ? [] : beds.map((b) => ({ key: `bed-${b.id}`, ward: b.wardName || 'No ward', bed: b.bedNumber || '—', free: b }));
  const cards = [...(show === 'free' ? [] : occupied), ...free]
    .filter((c) => (show !== 'mews' || (!!c.adm && (c.adm.latestMewsScore || 0) >= 4))
      && has(search, c.bed, c.ward, c.adm?.patientName, c.adm?.uhid, c.adm?.admissionNumber, c.adm?.doctor));
  const wards = [...new Set(cards.map((c) => c.ward))].sort();

  const card = (c: Card) => {
    if (c.free) {
      const b = c.free;
      return (
        <button key={c.key} type="button" onClick={onAdmit} aria-label={`Bed ${c.bed} free, ${prettify(b.bedType) || 'bed'}: admit a patient`}
          style={{ ...CARD, cursor: 'pointer', borderStyle: 'dashed', borderColor: 'var(--st-done-border)', background: T['surface-subtle'] }}>
          <span style={line()}><b style={clip} title={c.bed}>{c.bed}</b>{pill('done', 'Free')}</span>
          <span style={{ ...clip, color: T['text-secondary'], fontSize: T['fs-sm'] }}>{prettify(b.bedType) || 'Bed'}</span>
          <span style={{ color: T['text-muted'], fontSize: T['fs-sm'] }}>{money(Number(b.dailyTariff || 0))}/day</span>
        </button>
      );
    }
    const a = c.adm!;
    if (leavers) {
      return (
        <div key={c.key} style={{ ...CARD, background: T['surface-subtle'], color: T['text-secondary'] }}>
          <span style={line()}><b style={clip}>{c.bed}</b>{pill('neutral', prettify(a.status) || 'Left')}</span>
          <span style={{ ...clip, fontWeight: 600 }}>{a.patientName}</span>
          <span style={{ fontSize: T['fs-sm'] }}>Left {a.dischargeDate ? new Date(a.dischargeDate).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : 'today'} · {daysIn(a, new Date(a.dischargeDate || now))} day stay</span>
        </div>
      );
    }
    const st = STAGE[stayStage(a, now) || 'care'];
    const level = a.latestAlertLevel || 'NORMAL';
    return (
      <button key={c.key} type="button" onClick={() => onOpen(a)}
        aria-label={`Bed ${c.bed}, ${a.patientName}, day ${daysIn(a, now)}, ${st.label}, MEWS ${a.latestMewsScore ?? 'not recorded'}: open the record`}
        style={{ ...CARD, cursor: 'pointer', boxShadow: `inset 4px 0 0 var(--st-${st.state}-solid)` }}>
        <span style={line()}><b style={clip} title={c.bed}>{c.bed}</b>{pill(MEWS_STATE[level] || 'neutral', `MEWS ${a.latestMewsScore ?? '—'}`)}</span>
        <span style={{ ...clip, fontWeight: 600 }}>{a.patientName}</span>
        <span style={line({ fontSize: T['fs-sm'], color: T['text-secondary'] })}>
          <span style={clip}>Day {daysIn(a, now)} · {st.label}</span>
          {a.patientAllergies?.length > 0 && <span style={{ color: 'var(--st-danger-text)', fontWeight: 600 }}>Allergy</span>}
        </span>
      </button>
    );
  };

  return (
    <div style={{ ...PANEL, padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: T['fs-lg'], fontWeight: 700 }}>Bed board</h2>
        <HmsCountChips label="Bed filter" value={show} onChange={setShow} items={[
          { key: 'all', label: 'All beds', count: admissions.length + beds.length },
          { key: 'free', label: 'Free', count: beds.length, state: 'done' },
          ...STAY_STAGES.map((x) => ({ key: `stage:${x.key}`, label: x.key === 'discharged' ? 'Discharged today' : x.label, state: x.state,
            count: x.key === 'discharged' ? leftToday.length : admissions.filter((a) => stayStage(a, now) === x.key).length })),
          { key: 'mews', label: 'MEWS ≥ 4', count: admissions.filter((a) => (a.latestMewsScore || 0) >= 4).length, state: 'danger' },
        ]} />
        <span style={{ flex: 1 }} />
        {leavers && onAllDischarged && <HmsButton size="sm" icon={LogOut} onClick={onAllDischarged}>All discharged patients</HmsButton>}
        <label style={{ position: 'relative', flex: '0 1 300px', minWidth: '200px' }}>
          <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: T['text-muted'] }} />
          <input data-hms-search value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search bed, ward, patient or doctor" aria-label="Search bed, ward, patient or doctor"
            style={{ width: '100%', height: T['control-h'], padding: '0 12px 0 36px', border: `1px solid ${T['border-field']}`, borderRadius: T['r-control'], fontSize: '14px', boxSizing: 'border-box' }} />
        </label>
      </div>
      {wards.length === 0 && <HmsEmpty>{search ? 'No bed matches this search.' : leavers ? 'Nobody has left the ward today.' : stage ? `No patient is at the ${STAGE[stage].label} stage.` : show !== 'all' ? 'No bed matches this filter.' : 'No beds are set up yet.'}</HmsEmpty>}
      {wards.map((w) => {
        const inWard = cards.filter((c) => c.ward === w).sort((x, y) => byBed(x.bed, y.bed));
        const adm = inWard.filter((c) => c.adm).length;
        const fr = inWard.length - adm;
        return (
          <section key={w} aria-label={w} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <h3 style={{ margin: 0, fontSize: T['fs-sm'], fontWeight: 700, color: T.label, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {w} <span style={{ fontWeight: 600, textTransform: 'none', letterSpacing: 0, color: T['text-muted'] }}>· {[show !== 'free' && `${adm} ${leavers ? 'left' : 'admitted'}`, !stage && show !== 'mews' && `${fr} free`].filter(Boolean).join(' · ')}</span>
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))', gap: '10px' }}>{inWard.map(card)}</div>
          </section>
        );
      })}
    </div>
  );
};
