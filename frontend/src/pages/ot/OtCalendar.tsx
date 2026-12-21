// OT · the day calendar in the new look (docs/HEALTHRAY_GAP.md section 20, decisions "Theatres × hours grid" and
// "Pin + picker + rows"). Columns: one column per theatre, the hours down the side (7 AM to 9 PM, wider when a case
// falls outside). Rows (the default past six theatres): one row per theatre, the hours across. Each case is a block
// as long as its booked time, coloured by its stage (cases that overlap sit side by side); a released emergency window
// is shaded. The theatre names and the hours stay pinned while the calendar scrolls. A picker chooses which theatres
// to show; the choice and the layout are remembered on this computer per user. A manager may click a free hour to book
// a waiting request there. Draws the board it is given; no server calls.
import React from 'react';
import { ChevronDown, Clock } from 'lucide-react';
import { HmsBadge, HmsButton, PANEL } from '../../components/hms';
import { T } from '../../styles/tokens';
import type { OtBoard, Surgery } from '../../services/otService';
import {
  OT_STAGES, calendarHours, calendarPrefsKey, defaultLayout, layoutLanes, minuteOfDay, otStage, pickTheatres, readCalendarPrefs, theatrePickerLabel,
} from './otRules';
import type { CalendarLayout, OtChip } from './otRules';

type Theatre = OtBoard['theatres'][number];

const HOUR_PX = 64; // columns: height of one hour
const PX = HOUR_PX / 60;
const HOUR_W = 72; // rows: least width of one hour (wider screens stretch it)
const LANE_H = 48; // rows: height of one lane of cases
const NAME_W = 170; // rows: the pinned theatre-name column
const GUTTER = 64; // columns: the pinned hour column
const SCROLL_BOX: React.CSSProperties = { overflow: 'auto', maxHeight: 'calc(100vh - 230px)', minHeight: '320px', position: 'relative' };

const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—');
const clock = (h: number) => `${(h % 12) || 12} ${h < 12 || h === 24 ? 'AM' : 'PM'}`;
const booked = (t: Theatre) => `${Math.round(t.bookedMinutes / 6) / 10} h booked`;

/** Store the picker and layout on this computer (a private window may refuse; the choice then lasts the visit). */
const savePrefs = (key: string, v: { theatres: string[] | null; layout: CalendarLayout | null }) => {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private window */ }
};

const TheatreName: React.FC<{ t: Theatre; stacked?: boolean }> = ({ t, stacked }) => (
  <>
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontWeight: 700, color: T.text }}>{t.code}</div>
      <div style={{ fontSize: '12px', color: T['text-secondary'], whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={t.name}>{t.name}</div>
      {stacked && <div style={{ fontSize: '12px', color: T['text-secondary'], whiteSpace: 'nowrap' }}><Clock size={11} aria-hidden="true" style={{ verticalAlign: '-1px' }} /> {booked(t)}</div>}
    </div>
    {stacked ? (t.emergencyReserved && <HmsBadge tone="red">EMERG</HmsBadge>) : (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px' }}>
        {t.emergencyReserved && <HmsBadge tone="red">EMERGENCY</HmsBadge>}
        <span style={{ fontSize: '12px', color: T['text-secondary'], whiteSpace: 'nowrap' }}><Clock size={11} aria-hidden="true" style={{ verticalAlign: '-1px' }} /> {booked(t)}</span>
      </div>
    )}
  </>
);

const CaseBlock: React.FC<{ s: Surgery; selected: boolean; compact?: boolean; onOpen: () => void; style: React.CSSProperties }> = ({ s, selected, compact, onOpen, style }) => {
  const stage = OT_STAGES.find((x) => x.key === otStage(s.status))!;
  return (
    <button type="button" aria-pressed={selected} onClick={onOpen}
      title={`${hm(s.scheduledStart)}–${hm(s.scheduledEnd)} · ${s.patient.name} · ${s.procedureName} · ${stage.label}`}
      style={{ position: 'absolute', zIndex: 2, overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: '1px', padding: compact ? '3px 6px' : '4px 8px',
        textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', fontSize: '12px', minWidth: 0,
        background: `var(--st-${stage.state}-bg)`, color: T.text, border: `1px solid var(--st-${stage.state}-border)`, borderLeft: `4px solid var(--st-${stage.state}-solid)`,
        borderRadius: T['r-sm'], boxShadow: selected ? `0 0 0 2px ${T['selected-border']}` : 'none', ...style }}>
      {compact ? (
        <>
          <span style={{ fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            <span style={{ color: `var(--st-${stage.state}-text)` }}>{hm(s.scheduledStart)}</span> {s.patient.name}
          </span>
          <span style={{ color: T['text-secondary'], whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {s.urgency !== 'ELECTIVE' ? `${s.urgency} · ` : ''}{stage.label} · {s.procedureName}
          </span>
        </>
      ) : (
        <>
          <span style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', fontWeight: 700, color: `var(--st-${stage.state}-text)`, whiteSpace: 'nowrap' }}>
            <span>{hm(s.scheduledStart)}–{hm(s.scheduledEnd)}</span>
            <span>{s.urgency !== 'ELECTIVE' ? `${s.urgency} · ` : ''}{stage.label}</span>
          </span>
          <span style={{ fontWeight: 700, fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.patient.name}</span>
          <span style={{ color: T['text-secondary'], whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.procedureName}{s.surgeon ? ` · ${s.surgeon}` : ''}</span>
        </>
      )}
    </button>
  );
};

/** "Theatres: All 12 ▾" — tick the theatres to show. At least one stays ticked. */
const TheatrePicker: React.FC<{ theatres: Theatre[]; shown: Theatre[]; onChange: (ids: string[] | null) => void }> = ({ theatres, shown, onChange }) => {
  const [open, setOpen] = React.useState(false);
  const box = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return undefined;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const ids = shown.map((t) => t.id);
  const set = (next: string[]) => onChange(next.length >= theatres.length ? null : next);
  const toggle = (id: string) => set(ids.includes(id) ? ids.filter((x) => x !== id) : theatres.map((t) => t.id).filter((x) => x === id || ids.includes(x)));
  return (
    <div ref={box} style={{ position: 'relative' }}>
      <HmsButton size="sm" variant="secondary" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)}>
        Theatres: {theatrePickerLabel(shown.length, theatres.length)} <ChevronDown size={14} aria-hidden="true" style={{ verticalAlign: '-2px' }} />
      </HmsButton>
      {open && (
        <div role="group" aria-label="Choose theatres"
          style={{ ...PANEL, position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 20, width: '300px', maxHeight: '360px', overflowY: 'auto', padding: '8px', boxShadow: T['sh-2'] }}>
          <div style={{ display: 'flex', gap: '6px', padding: '0 4px 8px', borderBottom: `1px solid ${T.divider}`, marginBottom: '4px', flexWrap: 'wrap' }}>
            <HmsButton size="sm" variant="ghost" onClick={() => onChange(null)}>Show all</HmsButton>
            {theatres.some((t) => t.emergencyReserved) && theatres.some((t) => !t.emergencyReserved) && (
              <HmsButton size="sm" variant="ghost" onClick={() => set(theatres.filter((t) => !t.emergencyReserved).map((t) => t.id))}>Hide emergency</HmsButton>
            )}
          </div>
          {theatres.map((t) => {
            const on = ids.includes(t.id);
            const last = on && ids.length === 1;
            return (
              <label key={t.id} title={last ? 'At least one theatre stays shown' : undefined}
                style={{ display: 'flex', alignItems: 'center', gap: '8px', minHeight: '36px', padding: '4px', borderRadius: T['r-sm'], cursor: last ? 'not-allowed' : 'pointer', fontSize: '13px' }}>
                <input type="checkbox" checked={on} disabled={last} onChange={() => toggle(t.id)} style={{ width: '16px', height: '16px' }} />
                <span style={{ fontWeight: 700, color: T.text, minWidth: '48px' }}>{t.code}</span>
                <span style={{ flex: 1, minWidth: 0, color: T['text-secondary'], whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</span>
                {t.emergencyReserved && <HmsBadge tone="red">EMERG</HmsBadge>}
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const OtCalendar: React.FC<{
  board: OtBoard;
  chip: OtChip;
  selectedId: string | null;
  onOpen: (id: string) => void;
  /** a free hour clicked: book a waiting request in this theatre at this minute (managers, while requests wait) */
  onSlot?: (theatreId: string, minute: number) => void;
  /** whose picker and layout to remember */
  userId: string;
}> = ({ board, chip, selectedId, onOpen, onSlot, userId }) => {
  const key = calendarPrefsKey(userId);
  const [prefs, setPrefs] = React.useState(() => {
    try { return readCalendarPrefs(localStorage.getItem(key)); } catch { return readCalendarPrefs(null); }
  });
  const change = (next: Partial<typeof prefs>) => setPrefs((p) => { const v = { ...p, ...next }; savePrefs(key, v); return v; });

  const day = board.date;
  const theatres = pickTheatres(board.theatres, prefs.theatres);
  const layout: CalendarLayout = prefs.layout ?? defaultLayout(board.theatres.length);
  const [from, to] = calendarHours(board.theatres.flatMap((t) => t.cases), day);
  const hours: number[] = [];
  for (let h = from; h < to; h += 1) hours.push(h);
  const total = (to - from) * 60;
  const show = (s: Surgery) => {
    const st = otStage(s.status);
    return !!st && !!s.scheduledStart && (chip === 'all' || st === chip);
  };
  const span = (s: Surgery) => { const a = minuteOfDay(s.scheduledStart!, day); return { a, b: s.scheduledEnd ? minuteOfDay(s.scheduledEnd, day) : a + (s.expectedMinutes || 60) }; };
  const prep = (t: Theatre) => {
    const cases = t.cases.filter(show);
    const lanes = layoutLanes(cases.map((s) => ({ id: s.id, from: span(s).a, to: span(s).b })));
    const releases = board.releases.filter((r) => r.theatreId === t.id && !r.revoked);
    return { cases, lanes, releases, depth: Math.max(1, ...cases.map((s) => lanes[s.id].lanes)) };
  };
  const nowMin = day === new Date().toLocaleDateString('en-CA') ? minuteOfDay(new Date().toISOString(), day) : null;
  const nowShown = nowMin !== null && nowMin >= from * 60 && nowMin <= to * 60;
  const clip = (a: number, b: number) => [Math.max(a, from * 60), Math.min(b, to * 60)] as const;

  const toolbar = (
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 12px', borderBottom: `1px solid ${T['border-card']}`, flexWrap: 'wrap' }}>
      <TheatrePicker theatres={board.theatres} shown={theatres} onChange={(ids) => change({ theatres: ids })} />
      <span style={{ flex: 1 }} />
      <div role="group" aria-label="Calendar layout" style={{ display: 'inline-flex', border: `1px solid ${T['border-field']}`, borderRadius: T['r-sm'], overflow: 'hidden' }}>
        {(['columns', 'rows'] as CalendarLayout[]).map((l) => (
          <button key={l} type="button" aria-pressed={layout === l} onClick={() => change({ layout: l })}
            style={{ minHeight: '32px', padding: '0 12px', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: '13px', fontWeight: 600,
              background: layout === l ? T['selected-bg'] : T.surface, color: layout === l ? T['primary-strong'] : T['text-secondary'] }}>
            {l === 'columns' ? <>Columns</> : <>Rows</>}
          </button>
        ))}
      </div>
    </div>
  );

  // ------------------------------------------------------------ columns: theatres across, hours down
  const columns = () => {
    const cols = `${GUTTER}px repeat(${theatres.length || 1}, minmax(200px, 1fr))`;
    const y = (minute: number) => (minute - from * 60) * PX;
    const height = (to - from) * HOUR_PX;
    return (
      <div style={SCROLL_BOX}>
        <div style={{ minWidth: `${GUTTER + 200 * theatres.length}px` }}>
          {/* theatre headers, pinned to the top */}
          <div style={{ position: 'sticky', top: 0, zIndex: 5, display: 'grid', gridTemplateColumns: cols, borderBottom: `1px solid ${T['border-card']}`, background: T['surface-subtle'] }}>
            <div style={{ position: 'sticky', left: 0, zIndex: 6, background: T['surface-subtle'] }} />
            {theatres.map((t) => (
              <div key={t.id} style={{ padding: '10px 12px', borderLeft: `1px solid ${T['border-card']}`, display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                <TheatreName t={t} />
              </div>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: cols, position: 'relative' }}>
            {/* hours, pinned to the left */}
            <div style={{ position: 'sticky', left: 0, zIndex: 4, height, background: T.surface }}>
              {hours.map((h) => (
                <div key={h} style={{ position: 'absolute', top: y(h * 60), right: '8px', fontSize: '12px', color: T['text-muted'], fontVariantNumeric: 'tabular-nums', transform: 'translateY(4px)' }}>{clock(h)}</div>
              ))}
            </div>
            {theatres.map((t) => {
              const { cases, lanes, releases } = prep(t);
              return (
                <div key={t.id} aria-label={`${t.code} calendar`} style={{ position: 'relative', height, borderLeft: `1px solid ${T['border-card']}` }}>
                  {hours.map((h) => (onSlot ? (
                    <button key={h} type="button" className="hms-slot-free" aria-label={`Book ${t.code} at ${clock(h)}`} onClick={() => onSlot(t.id, h * 60)}
                      style={{ position: 'absolute', left: 0, right: 0, top: y(h * 60), height: HOUR_PX, border: 'none', borderTop: `1px solid ${T.divider}`, background: 'transparent', cursor: 'pointer', textAlign: 'left', padding: '4px 8px', fontSize: '12px', color: T['text-muted'], fontFamily: 'inherit' }}>
                      <span className="hms-slot-hint">+ Book</span>
                    </button>
                  ) : (
                    <div key={h} style={{ position: 'absolute', left: 0, right: 0, top: y(h * 60), height: HOUR_PX, borderTop: `1px solid ${T.divider}` }} />
                  )))}
                  {releases.map((r) => {
                    const [a, b] = clip(minuteOfDay(r.startsAt, day), minuteOfDay(r.endsAt, day));
                    return (
                      <div key={r.id} title={`Released ${hm(r.startsAt)}–${hm(r.endsAt)} · ${r.reason}`}
                        style={{ position: 'absolute', left: 0, right: 0, top: y(a), height: Math.max(0, (b - a) * PX), pointerEvents: 'none',
                          background: 'var(--st-waiting-bg)', borderLeft: '3px dashed var(--st-waiting-border)', opacity: 0.7, fontSize: '11px', fontWeight: 700, color: 'var(--st-waiting-text)', padding: '2px 6px' }}>
                        RELEASED {hm(r.startsAt)}–{hm(r.endsAt)}
                      </div>
                    );
                  })}
                  {cases.map((s) => {
                    const { a, b } = span(s);
                    const { lane, lanes: n } = lanes[s.id];
                    return (
                      <CaseBlock key={s.id} s={s} selected={selectedId === s.id} onOpen={() => onOpen(s.id)}
                        style={{ left: `calc(${(lane * 100) / n}% + 4px)`, width: `calc(${100 / n}% - 8px)`, top: y(a) + 1, height: Math.max(36, (b - a) * PX - 2) }} />
                    );
                  })}
                </div>
              );
            })}
            {nowShown && (
              <div aria-hidden="true" style={{ position: 'absolute', left: `${GUTTER}px`, right: 0, top: y(nowMin!), borderTop: `2px solid ${T['st-danger-solid']}`, zIndex: 3, pointerEvents: 'none' }} />
            )}
          </div>
        </div>
      </div>
    );
  };

  // ------------------------------------------------------------ rows: theatres down, hours across
  const rows = () => {
    const pct = (minute: number) => `${((minute - from * 60) / total) * 100}%`;
    const wide = (a: number, b: number) => `${((b - a) / total) * 100}%`;
    const cols = `${NAME_W}px minmax(0, 1fr)`;
    return (
      <div style={SCROLL_BOX}>
        <div style={{ minWidth: `${NAME_W + HOUR_W * hours.length}px` }}>
          {/* hours, pinned to the top */}
          <div style={{ position: 'sticky', top: 0, zIndex: 5, display: 'grid', gridTemplateColumns: cols, borderBottom: `1px solid ${T['border-card']}`, background: T['surface-subtle'] }}>
            <div style={{ position: 'sticky', left: 0, zIndex: 6, background: T['surface-subtle'], padding: '8px 12px', fontSize: '12px', fontWeight: 700, color: T['text-secondary'] }}>Theatre</div>
            <div style={{ position: 'relative', height: '34px' }}>
              {hours.map((h) => (
                <div key={h} style={{ position: 'absolute', left: pct(h * 60), top: 0, bottom: 0, borderLeft: `1px solid ${T.divider}`, paddingLeft: '6px', display: 'flex', alignItems: 'center', fontSize: '12px', color: T['text-muted'], fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{clock(h)}</div>
              ))}
            </div>
          </div>
          {theatres.map((t) => {
            const { cases, lanes, releases, depth } = prep(t);
            const height = depth * LANE_H + 8;
            return (
              <div key={t.id} style={{ display: 'grid', gridTemplateColumns: cols, borderBottom: `1px solid ${T['border-card']}` }}>
                {/* theatre name, pinned to the left */}
                <div style={{ position: 'sticky', left: 0, zIndex: 4, background: T.surface, borderRight: `1px solid ${T['border-card']}`, padding: '6px 10px', display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                  <TheatreName t={t} stacked />
                </div>
                <div aria-label={`${t.code} calendar`} style={{ position: 'relative', height, minHeight: '56px' }}>
                  {hours.map((h) => (onSlot ? (
                    <button key={h} type="button" className="hms-slot-free" aria-label={`Book ${t.code} at ${clock(h)}`} onClick={() => onSlot(t.id, h * 60)}
                      style={{ position: 'absolute', top: 0, bottom: 0, left: pct(h * 60), width: wide(0, 60), border: 'none', borderLeft: `1px solid ${T.divider}`, background: 'transparent', cursor: 'pointer', textAlign: 'left', padding: '4px 6px', fontSize: '12px', color: T['text-muted'], fontFamily: 'inherit' }}>
                      <span className="hms-slot-hint">+ Book</span>
                    </button>
                  ) : (
                    <div key={h} style={{ position: 'absolute', top: 0, bottom: 0, left: pct(h * 60), borderLeft: `1px solid ${T.divider}` }} />
                  )))}
                  {releases.map((r) => {
                    const [a, b] = clip(minuteOfDay(r.startsAt, day), minuteOfDay(r.endsAt, day));
                    return (
                      <div key={r.id} title={`Released ${hm(r.startsAt)}–${hm(r.endsAt)} · ${r.reason}`}
                        style={{ position: 'absolute', top: 0, bottom: 0, left: pct(a), width: wide(a, Math.max(a, b)), pointerEvents: 'none', overflow: 'hidden', whiteSpace: 'nowrap',
                          background: 'var(--st-waiting-bg)', borderTop: '3px dashed var(--st-waiting-border)', opacity: 0.7, fontSize: '11px', fontWeight: 700, color: 'var(--st-waiting-text)', padding: '2px 6px' }}>
                        RELEASED {hm(r.startsAt)}–{hm(r.endsAt)}
                      </div>
                    );
                  })}
                  {cases.map((s) => {
                    const { a, b } = span(s);
                    const { lane } = lanes[s.id];
                    return (
                      <CaseBlock key={s.id} s={s} compact selected={selectedId === s.id} onOpen={() => onOpen(s.id)}
                        style={{ left: `calc(${pct(a)} + 2px)`, width: `max(28px, calc(${wide(a, b)} - 4px))`, top: 4 + lane * LANE_H, height: LANE_H - 4 }} />
                    );
                  })}
                  {nowShown && (
                    <div aria-hidden="true" style={{ position: 'absolute', top: 0, bottom: 0, left: pct(nowMin!), borderLeft: `2px solid ${T['st-danger-solid']}`, zIndex: 3, pointerEvents: 'none' }} />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <section aria-label="Theatre calendar" style={{ ...PANEL, padding: 0, minWidth: 0, overflow: 'visible' }}>
      {toolbar}
      {layout === 'rows' ? rows() : columns()}
    </section>
  );
};
