// Emergency · the live board in the new look (docs/HEALTHRAY_GAP.md section 19, decision "Bays + colour bands").
// Patients without a bay sit on top (RED first, then not yet triaged, then ORANGE → BLUE, longest wait first); below,
// one section per bay. Every patient card has a full-width triage colour band with the bed (or ED number) and the time
// in the ED (a grey band until triaged; the card then says NEEDS TRIAGE). One chip over the board filters it: with a chip on, free bays and other patients are hidden.
// Draws the board it is given; no server calls.
import React from 'react';
import { Clock } from 'lucide-react';
import { HmsBadge, HmsEmpty, PANEL } from '../../components/hms';
import { T } from '../../styles/tokens';
import type { EdBoard, EdBoardBed, EdVisit } from '../../services/emergencyService';
import { TRIAGE } from './edTriage';
import { ED_BAYS, bandInk, edChipMatch, edWait, sortWaiting } from './edRules';
import type { EdChip } from './edRules';

const GRID: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))', gap: '10px' };

const PatientCard: React.FC<{ v: EdVisit; label: string; selected: boolean; onOpen: () => void }> = ({ v, label, selected, onOpen }) => {
  const c = v.triageCategory;
  const ink = bandInk(c) === 'light' ? T['on-primary'] : T.text;
  const late = v.timers.flag === 'red';
  return (
    <button type="button" aria-pressed={selected} onClick={onOpen} title={`Open ${v.patient.name}`}
      style={{ display: 'flex', flexDirection: 'column', width: '100%', padding: 0, overflow: 'hidden', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit',
        background: T.surface, borderRadius: T['r-md'], border: `1px solid ${selected ? T['selected-border'] : late ? T['st-danger-border'] : T['border-card']}`,
        boxShadow: selected ? `0 0 0 2px ${T['selected-border']}` : T['sh-1'] }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '6px 10px', background: c ? TRIAGE[c].color : T['surface-subtle'],
        color: c ? ink : T['text-secondary'], borderBottom: c ? 'none' : `1px solid ${T['border-card']}` }}>
        <span style={{ fontWeight: 700, fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', fontWeight: 700, whiteSpace: 'nowrap' }}>
          {c ? `${TRIAGE[c].short} · ` : null}<Clock size={12} aria-hidden="true" />{edWait(v.timers.sinceArrival)}
        </span>
      </div>
      <div style={{ padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
        <div style={{ fontWeight: 700, color: T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.patient.name}</div>
        <div style={{ fontSize: '12px', color: T['text-secondary'], whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {v.chiefComplaint || 'No complaint recorded'}{v.doctor ? ` · Dr ${v.doctor}` : ''}
        </div>
        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
          {v.timers.waitingFor && <HmsBadge tone={late ? 'red' : 'amber'} dot>NEEDS {v.timers.waitingFor.toUpperCase()}</HmsBadge>}
          {v.critical > 0 && <HmsBadge tone="red" dot>CRITICAL RESULT</HmsBadge>}
          {v.isMlc && <HmsBadge tone="red">MLC</HmsBadge>}
          {v.mlc && !v.mlc.intimated && <HmsBadge tone="red">POLICE NOT INFORMED</HmsBadge>}
          {v.patient.isTemporary && <HmsBadge tone="amber">UNIDENTIFIED</HmsBadge>}
          {v.tasks > 0 && <HmsBadge tone="blue">{v.tasks} TASK{v.tasks > 1 ? 'S' : ''}</HmsBadge>}
          {v.cosignPending > 0 && <HmsBadge tone="amber">CO-SIGN</HmsBadge>}
          {v.mciTag && <HmsBadge tone="red">{v.mciTag.split('-').slice(-1)[0]} · MCI</HmsBadge>}
          {v.disposition && <HmsBadge tone={v.disposition.kind === 'ADMITTED' ? 'amber' : 'green'}>
            {v.disposition.kind === 'ADMITTED' ? 'AWAITING IPD BED' : v.disposition.label.toUpperCase()}</HmsBadge>}
        </div>
      </div>
    </button>
  );
};

const FreeBay: React.FC<{ b: EdBoardBed }> = ({ b }) => (
  <div style={{ border: `1px dashed ${T['border-field']}`, borderRadius: T['r-md'], background: T['surface-subtle'], padding: '8px 10px', minHeight: '72px', display: 'flex', flexDirection: 'column', gap: '6px', alignItems: 'flex-start' }}>
    <span style={{ fontWeight: 700, fontSize: '13px', color: T.label }}>{b.code}</span>
    <HmsBadge tone={b.status === 'AVAILABLE' ? 'green' : b.status === 'CLEANING' ? 'amber' : 'gray'}>{b.status === 'AVAILABLE' ? 'FREE' : b.status.replace(/_/g, ' ')}</HmsBadge>
  </div>
);

const Section: React.FC<{ title: string; note?: string; children: React.ReactNode }> = ({ title, note, children }) => (
  <section aria-label={title} style={{ ...PANEL, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
    <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
      <h2 style={{ fontSize: '14px', fontWeight: 700, color: T.text, margin: 0 }}>{title}</h2>
      {note && <span style={{ fontSize: '12px', color: T['text-secondary'] }}>{note}</span>}
    </div>
    {children}
  </section>
);

export const EdBoardV2: React.FC<{ board: EdBoard | null; chip: EdChip; selectedId: string | null; onOpen: (id: string) => void }> = ({ board, chip, selectedId, onOpen }) => {
  if (!board) return <HmsEmpty>Loading the board…</HmsEmpty>;
  const show = (v: EdVisit) => edChipMatch(chip, v);
  const waiting = sortWaiting(board.waiting.filter(show));
  const bays = ED_BAYS.map(({ type, label }) => {
    const beds = board.beds.filter((b) => b.bayType === type);
    const shown = beds.filter((b) => (b.visit ? show(b.visit) : chip === 'all'));
    return { type, label, beds, shown };
  }).filter((b) => b.beds.length && b.shown.length);
  if (chip !== 'all' && !waiting.length && !bays.length) return <HmsEmpty>No patients at this stage.</HmsEmpty>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
      {(chip === 'all' || waiting.length > 0) && (
        <Section title={`Waiting for a bay (${waiting.length})`} note="Red first, then not yet triaged, then by colour; longest wait first">
          {waiting.length === 0 ? <div style={{ fontSize: '13px', color: T['text-secondary'] }}>Nobody is waiting for a bay.</div> : (
            <div style={GRID}>{waiting.map((v) => <PatientCard key={v.id} v={v} label={v.edNumber} selected={selectedId === v.id} onOpen={() => onOpen(v.id)} />)}</div>
          )}
        </Section>
      )}
      {bays.map(({ type, label, beds, shown }) => (
        <Section key={type} title={label} note={`${beds.filter((b) => b.visit).length} of ${beds.length} occupied`}>
          <div style={GRID}>
            {shown.map((b) => (b.visit
              ? <PatientCard key={b.id} v={b.visit} label={b.code} selected={selectedId === b.visit.id} onOpen={() => onOpen(b.visit!.id)} />
              : <FreeBay key={b.id} b={b} />))}
          </div>
        </Section>
      ))}
    </div>
  );
};
