// The in-theatre case card of one surgery (ot-plan.md Phase 4, R2 / R6). Shown in the OT case panel from receiving in
// OT until recovery: the WHO Sign-In / Time-Out / Sign-Out, one-tap time stamps, the swab / needle / instrument count,
// the anaesthesia drug and vitals log, consumables and implants; then recovery and the notes (RecoverySection, Phase 5). Each part is recorded by the role the server names;
// a wrong entry is voided with a reason and stays visible. The WHO steps and the count are hard gates.
import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRightCircle, Ban, CheckCircle2, Circle, Plus, Timer } from 'lucide-react';
import { HMS, INPUT, SECTION_LABEL, HmsBadge, HmsButton, HmsField, HmsNotice } from '../../components/hms';
import { useAuth } from '../../context/AuthContext';
import { otError, otService } from '../../services/otService';
import { RecoverySection } from './RecoverySection';
import type { CaseCard as Card, Counted, IntraOpEntry, IntraOpKind, OtStoreItem, TimeMark, WhoStep } from '../../services/otService';

export const hm = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const words = (s: string) => s.toLowerCase().replace(/_/g, ' ');
const MARK_LABEL: Record<TimeMark, string> = {
  WHEELS_IN: 'Wheels in', ANAESTHESIA_START: 'Anaesthesia start', INCISION: 'Incision', CLOSURE: 'Closure',
  ANAESTHESIA_END: 'Anaesthesia end', WHEELS_OUT: 'Wheels out',
};
const WHO_LABEL: Record<WhoStep, string> = { SIGN_IN: 'Sign-In (before induction)', TIME_OUT: 'Time-Out (before incision)', SIGN_OUT: 'Sign-Out (before leaving theatre)' };
const COUNTED: (keyof Counted)[] = ['swabs', 'needles', 'instruments'];
export const ROW = { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' as const };
const BOX = { display: 'flex', flexDirection: 'column' as const, gap: '8px', padding: '10px', background: HMS.subtle, borderRadius: '8px', marginTop: '6px' };

/** A small inline form with Save / Cancel and its own error line. */
export const Inline: React.FC<{ onSave: () => Promise<void>; onCancel: () => void; children: React.ReactNode; label?: string }> = ({ onSave, onCancel, children, label = 'Save' }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => { setBusy(true); setError(''); try { await onSave(); } catch (e) { setError(otError(e)); setBusy(false); } };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }} style={BOX}>
      {children}
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
        <HmsButton size="sm" variant="secondary" onClick={onCancel} disabled={busy}>Cancel</HmsButton>
        <HmsButton size="sm" variant="primary" submit disabled={busy}>{label}</HmsButton>
      </div>
    </form>
  );
};

const Tick: React.FC<{ on: boolean; label: string; set: (v: boolean) => void }> = ({ on, label, set }) => (
  <label style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '14px', cursor: 'pointer' }}>
    <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} style={{ marginTop: '3px' }} />{label}
  </label>
);

// ---------------------------------------------------------------- WHO step form

const WhoForm: React.FC<{ step: WhoStep; card: Card; onSave: (body: Record<string, unknown>) => Promise<void>; onCancel: () => void }> = ({ step, card, onSave, onCancel }) => {
  const q = card.whoQuestions[step];
  const [f, setF] = useState<Record<string, unknown>>({});
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Inline onSave={() => onSave(f)} onCancel={onCancel} label={`Complete ${step === 'SIGN_IN' ? 'Sign-In' : step === 'TIME_OUT' ? 'Time-Out' : 'Sign-Out'}`}>
      {Object.entries(q.confirm).map(([k, label]) => <Tick key={k} on={f[k] === true} label={label} set={(v) => set(k, v)} />)}
      {step === 'SIGN_OUT' && card.count.closing && (
        <div style={{ fontSize: '13px', color: HMS.textSecondary }}>Closing count (from the count): {COUNTED.map((k) => `${card.count.closing![k]} ${k}`).join(' · ')}</div>
      )}
      {Object.entries(q.answers).map(([k, allowed]) => (
        <div key={k} style={ROW}>
          <span style={{ fontSize: '14px', minWidth: '150px' }}>{words(k.replace(/([A-Z])/g, '_$1')).replace('blood loss500', 'blood loss > 500 ml')}</span>
          {allowed.map((a) => <HmsButton key={a} size="sm" variant={f[k] === a ? 'primary' : 'secondary'} onClick={() => set(k, a)}>{words(a)}</HmsButton>)}
        </div>
      ))}
      {q.follow.filter((x) => f[x.question] === x.answer).map((x) => x.type === 'tick'
        ? <Tick key={x.needs} on={f[x.needs] === true} label={words(x.needs.replace(/([A-Z])/g, '_$1'))} set={(v) => set(x.needs, v)} />
        : <HmsField key={x.needs} label={words(x.needs.replace(/([A-Z])/g, '_$1'))}><input style={INPUT} value={String(f[x.needs] ?? '')} onChange={(e) => set(x.needs, e.target.value)} /></HmsField>)}
      {step === 'SIGN_OUT' && (
        <HmsField label="Key concerns for recovery"><input style={INPUT} value={String(f.recoveryConcerns ?? '')} onChange={(e) => set('recoveryConcerns', e.target.value)} /></HmsField>
      )}
    </Inline>
  );
};

// ---------------------------------------------------------------- generic small entry forms

type FieldDef = { key: string; label: string; type?: 'number' | 'select'; options?: string[]; labels?: Record<string, string>; ph?: string };
export const EntryForm: React.FC<{ fields: FieldDef[]; initial?: Record<string, unknown>; onSave: (body: Record<string, unknown>) => Promise<void>; onCancel: () => void }> = ({ fields, initial = {}, onSave, onCancel }) => {
  const [f, setF] = useState<Record<string, unknown>>(initial);
  return (
    <Inline onSave={() => onSave(f)} onCancel={onCancel}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '8px' }}>
        {fields.map((d) => (
          <HmsField key={d.key} label={d.label}>
            {d.type === 'select'
              ? <select style={INPUT} value={String(f[d.key] ?? '')} onChange={(e) => setF((x) => ({ ...x, [d.key]: e.target.value }))}>
                  <option value="">—</option>{d.options!.map((o) => <option key={o} value={o}>{d.labels?.[o] ?? o}</option>)}
                </select>
              : <input style={INPUT} type={d.type === 'number' ? 'number' : 'text'} inputMode={d.type === 'number' ? 'decimal' : undefined} placeholder={d.ph}
                  value={String(f[d.key] ?? '')} onChange={(e) => setF((x) => ({ ...x, [d.key]: e.target.value }))} />}
          </HmsField>
        ))}
      </div>
    </Inline>
  );
};

const describe = (e: IntraOpEntry): string => {
  const v = e.value as Record<string, string | number>;
  switch (e.kind) {
    case 'DRUG': return `${v.drug} ${v.dose} ${v.unit} ${v.route}`;
    case 'VITALS': return [v.hr && `HR ${v.hr}`, v.sbp && `BP ${v.sbp}/${v.dbp}`, v.spo2 && `SpO₂ ${v.spo2}%`, v.etco2 && `EtCO₂ ${v.etco2}`, v.temp && `${v.temp} °C`].filter(Boolean).join(' · ');
    case 'CONSUMABLE': return `${v.item} × ${v.qty} ${v.unit}`;
    case 'IMPLANT': return `${v.item} · SN ${v.serial} · batch ${v.batch}${v.vendor ? ` · ${v.vendor}` : ''}${v.size ? ` · ${v.size}` : ''}`;
    case 'COUNT': return `${words(String(v.stage))}: ${COUNTED.filter((k) => v.stage !== 'ADDED' || v[k]).map((k) => `${v[k]} ${k}`).join(' · ')}`;
    default: return '';
  }
};

// ---------------------------------------------------------------- the card

export const CaseCard: React.FC<{ surgeryId: string; canClose?: boolean; onMoved: (msg: string) => void }> = ({ surgeryId, canClose = false, onMoved }) => {
  const { user } = useAuth();
  const role = String(user?.role || '');
  const [c, setC] = useState<Card | null>(null);
  const [open, setOpen] = useState<string | null>(null);        // which inline form is open
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [store, setStore] = useState<OtStoreItem[]>([]);         // Phase 7: what the OT store holds
  useEffect(() => { if (open === 'consumable' || open === 'implant') otService.store().then(setStore).catch(() => setStore([])); }, [open]);
  const load = useCallback(() => otService.intraop(surgeryId).then(setC).catch((e) => setError(otError(e))), [surgeryId]);
  useEffect(() => { void load(); }, [load]);

  if (error && !c) return <HmsNotice tone="red">{error}</HmsNotice>;
  if (!c) return <div style={{ fontSize: '13px', color: HMS.textSecondary }}>Loading the case card…</div>;
  const may = (k: IntraOpKind) => c.recordedBy[k]?.includes(role);
  const inTheatre = c.status === 'RECEIVED_IN_OT' || c.status === 'IN_SURGERY';
  const log = async (kind: IntraOpKind, body: Record<string, unknown>) => { const x = await otService.logIntraop(surgeryId, kind, body); setC(x); setOpen(null); };
  const tap = async (kind: IntraOpKind, body: Record<string, unknown>) => {
    setBusy(true); setError('');
    try { await log(kind, body); } catch (e) { setError(otError(e)); } finally { setBusy(false); }
  };
  const voidIt = async (e: IntraOpEntry) => {
    const reason = window.prompt(`Why void this entry? (${describe(e) || words(e.kind)})`);
    if (!reason) return;
    try { setC(await otService.voidIntraop(e.id, reason)); } catch (x) { setError(otError(x)); }
  };
  const move = async (fn: () => Promise<{ bookingNumber: string }>, msg: string) => {
    setBusy(true); setError('');
    try { const r = await fn(); onMoved(`${r.bookingNumber} ${msg}`); } catch (e) { setError(otError(e)); setBusy(false); }
  };
  const canVoid = (e: IntraOpEntry) => !e.voided && may(e.kind) && !(['SIGN_IN', 'TIME_OUT', 'SIGN_OUT', 'XRAY'] as IntraOpKind[]).includes(e.kind)
    && !((['TIME', 'COUNT'] as IntraOpKind[]).includes(e.kind) && c.who.SIGN_OUT);
  const List: React.FC<{ rows: IntraOpEntry[] }> = ({ rows }) => (
    <>{rows.map((e) => (
      <div key={e.id} style={{ ...ROW, fontSize: '13px', padding: '4px 0', opacity: e.voided ? 0.55 : 1 }}>
        <span style={{ color: HMS.textSecondary, minWidth: '44px' }}>{hm(e.at)}</span>
        <span style={{ flex: 1, textDecoration: e.voided ? 'line-through' : undefined }}>{describe(e)}</span>
        <span style={{ color: HMS.textSecondary }}>{e.by}</span>
        {e.voided && <span style={{ color: HMS.textSecondary }}>voided: {e.voidReason}</span>}
        {canVoid(e) && <HmsButton size="sm" variant="secondary" icon={Ban} onClick={() => void voidIt(e)}>Void</HmsButton>}
      </div>
    ))}</>
  );
  const section = (title: string, extra?: React.ReactNode) => (
    <div style={{ ...ROW, justifyContent: 'space-between', marginTop: '6px' }}><div style={SECTION_LABEL}>{title}</div>{extra}</div>
  );
  const addBtn = (key: string, kind: IntraOpKind, label: string) =>
    inTheatre || c.status === 'IN_RECOVERY' ? (may(kind) && open !== key && <HmsButton size="sm" variant="secondary" icon={Plus} onClick={() => setOpen(key)}>{label}</HmsButton>) : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      {/* the next move and what blocks it */}
      <div style={{ ...ROW, justifyContent: 'space-between' }}>
        <HmsBadge tone={c.blockers.length ? 'amber' : 'green'} dot>
          {c.status === 'IN_RECOVERY' ? 'IN RECOVERY' : c.blockers.length ? `NEEDS ${c.blockers.join(', ').toUpperCase()}` : c.status === 'RECEIVED_IN_OT' ? 'READY TO START' : 'READY FOR RECOVERY'}
        </HmsBadge>
        {c.status === 'RECEIVED_IN_OT' && ['ANESTHETIST', 'SURGEON'].includes(role) && (
          <HmsButton variant="primary" icon={ArrowRightCircle} disabled={busy || !!c.blockers.length} onClick={() => void move(() => otService.start(surgeryId), 'is in surgery')}>Start surgery</HmsButton>
        )}
        {c.status === 'IN_SURGERY' && role === 'ANESTHETIST' && (
          <HmsButton variant="primary" icon={ArrowRightCircle} disabled={busy || !!c.blockers.length} onClick={() => void move(() => otService.toRecovery(surgeryId), 'moved to recovery')}>To recovery</HmsButton>
        )}
      </div>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}

      {/* WHO checklist */}
      {section('WHO surgical safety checklist')}
      {(['SIGN_IN', 'TIME_OUT', 'SIGN_OUT'] as WhoStep[]).map((step) => {
        const done = c.who[step];
        const due = !done && ((step === 'SIGN_IN' && c.status === 'RECEIVED_IN_OT') || (step === 'TIME_OUT' && c.status === 'IN_SURGERY' && !!c.who.SIGN_IN)
          || (step === 'SIGN_OUT' && c.status === 'IN_SURGERY' && !!c.who.TIME_OUT));
        return (
          <div key={step} style={{ borderTop: `1px solid ${HMS.border}`, padding: '6px 0' }}>
            <div style={ROW}>
              {done ? <CheckCircle2 size={18} color="#16a34a" /> : <Circle size={18} color="#9ca3af" />}
              <span style={{ flex: 1, fontSize: '14px', fontWeight: 600 }}>{WHO_LABEL[step]}</span>
              {done && <span style={{ fontSize: '13px', color: HMS.textSecondary }}>{done.by}, {hm(done.at)}</span>}
              {due && may(step) && open !== step && <HmsButton size="sm" variant="primary" onClick={() => setOpen(step)}>Do {step === 'SIGN_IN' ? 'Sign-In' : step === 'TIME_OUT' ? 'Time-Out' : 'Sign-Out'}</HmsButton>}
            </div>
            {step === 'SIGN_OUT' && due && c.signOutBlockers.length > 0 && <div style={{ fontSize: '13px', color: '#b45309', marginLeft: '26px' }}>Needs {c.signOutBlockers.join('; ')}.</div>}
            {open === step && <WhoForm step={step} card={c} onCancel={() => setOpen(null)} onSave={(b) => log(step, b)} />}
          </div>
        );
      })}

      {/* one-tap time stamps */}
      {section('Times')}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '6px' }}>
        {(Object.keys(MARK_LABEL) as TimeMark[]).map((m) => {
          const t = c.times[m];
          const tappable = !t && m !== 'WHEELS_OUT' && may('TIME') && (m === 'WHEELS_IN' ? inTheatre : c.status === 'IN_SURGERY');
          return t ? (
            <div key={m} style={{ padding: '6px 8px', border: `1px solid ${HMS.border}`, borderRadius: '8px', fontSize: '13px' }} title={t.backTimed ? `Entered late: ${t.backTimed}` : undefined}>
              <div style={{ color: HMS.textSecondary }}>{MARK_LABEL[m]}</div><div style={{ fontWeight: 600 }}>{hm(t.at)}{t.backTimed ? ' *' : ''}</div>
            </div>
          ) : (
            <HmsButton key={m} variant="secondary" icon={Timer} disabled={!tappable || busy} onClick={() => void tap('TIME', { mark: m })}>{MARK_LABEL[m]}</HmsButton>
          );
        })}
      </div>

      {/* count */}
      {section('Swab · needle · instrument count', (
        <div style={ROW}>
          {!c.count.initial && addBtn('count-INITIAL', 'COUNT', 'Initial count')}
          {c.count.initial && c.status === 'IN_SURGERY' && !c.who.SIGN_OUT && <>{addBtn('count-ADDED', 'COUNT', 'Added')}{addBtn('count-CLOSING', 'COUNT', c.count.closing ? 'Recount' : 'Closing count')}</>}
        </div>
      ))}
      {c.count.expected && (
        <div style={{ ...ROW, fontSize: '13px' }}>
          {COUNTED.map((k) => {
            const off = c.count.mismatch.includes(k);
            return <HmsBadge key={k} tone={!c.count.closing ? 'gray' : off ? 'red' : 'green'}>{k}: {c.count.closing ? `${c.count.closing[k]} / ` : ''}{c.count.expected![k]}</HmsBadge>;
          })}
          {c.count.closing && <HmsBadge tone={c.count.ok ? 'green' : 'red'} dot>{c.count.ok ? (c.count.mismatch.length ? 'X-RAY CLEAR' : 'COUNT OK') : 'MISMATCH'}</HmsBadge>}
        </div>
      )}
      {c.count.mismatch.length > 0 && !c.count.ok && (
        <HmsNotice tone="red">Count does not match ({c.count.mismatch.join(', ')}). Search and recount; if still short, the surgeon records an X-ray. Sign-Out stays blocked.
          {may('XRAY') && open !== 'xray' && <> <HmsButton size="sm" variant="secondary" onClick={() => setOpen('xray')}>Record X-ray</HmsButton></>}
        </HmsNotice>
      )}
      {(['INITIAL', 'ADDED', 'CLOSING'] as const).map((st) => open === `count-${st}` && (
        <EntryForm key={st} fields={COUNTED.map((k) => ({ key: k, label: k, type: 'number' as const }))} onCancel={() => setOpen(null)} onSave={(b) => log('COUNT', { ...b, stage: st })} />
      ))}
      {open === 'xray' && (
        <EntryForm fields={[{ key: 'clear', label: 'Result', type: 'select', options: ['CLEAR', 'RETAINED ITEM SEEN'] }, { key: 'note', label: 'Finding' }]}
          onCancel={() => setOpen(null)} onSave={(b) => log('XRAY', { note: b.note, clear: b.clear === 'CLEAR' })} />
      )}
      <List rows={c.counts} />

      {/* anaesthesia log */}
      {section('Anaesthesia log', <div style={ROW}>{addBtn('drug', 'DRUG', 'Drug')}{addBtn('vitals', 'VITALS', 'Vitals')}</div>)}
      {open === 'drug' && (
        <EntryForm initial={{ route: 'IV', unit: 'mg' }} fields={[{ key: 'drug', label: 'Drug' }, { key: 'dose', label: 'Dose', type: 'number' }, { key: 'unit', label: 'Unit' },
          { key: 'route', label: 'Route', type: 'select', options: c.routes }]} onCancel={() => setOpen(null)} onSave={(b) => log('DRUG', b)} />
      )}
      {open === 'vitals' && (
        <EntryForm fields={[['hr', 'HR'], ['sbp', 'Systolic'], ['dbp', 'Diastolic'], ['spo2', 'SpO₂ %'], ['etco2', 'EtCO₂'], ['temp', 'Temp °C']].map(([key, label]) => ({ key, label, type: 'number' as const }))}
          onCancel={() => setOpen(null)} onSave={(b) => log('VITALS', Object.fromEntries(Object.entries(b).filter(([, v]) => v !== '')))} />
      )}
      <List rows={[...c.drugs, ...c.vitals].sort((a, b) => a.at.localeCompare(b.at))} />
      {!c.drugs.length && !c.vitals.length && <div style={{ fontSize: '13px', color: HMS.textSecondary }}>Nothing logged yet.</div>}

      {/* consumables and implants (charged in Phase 7) */}
      {section('Consumables and implants', <div style={ROW}>{addBtn('consumable', 'CONSUMABLE', 'Consumable')}{addBtn('implant', 'IMPLANT', 'Implant')}</div>)}
      {(open === 'consumable' || open === 'implant') && (() => {
        const kind = open === 'consumable' ? 'CONSUMABLE' : 'IMPLANT';
        const pick = store.filter((x) => (kind === 'IMPLANT' ? x.type === 'IMPLANT' : x.type !== 'IMPLANT'));
        const storeField: FieldDef = { key: 'itemId', label: 'From the OT store', type: 'select', options: pick.map((x) => x.id),
          labels: Object.fromEntries(pick.map((x) => [x.id, `${x.name} (${x.quantity} left · ₹${x.unitPrice})`])) };
        const fields: FieldDef[] = kind === 'CONSUMABLE'
          ? [storeField, { key: 'item', label: 'Or type the item' }, { key: 'qty', label: 'Qty', type: 'number' }, { key: 'unit', label: 'Unit' }, { key: 'unitPrice', label: 'Price (if typed)', type: 'number' }]
          : [storeField, { key: 'item', label: 'Or type the implant' }, { key: 'serial', label: 'Serial no.' }, { key: 'batch', label: 'Batch / lot' }, { key: 'vendor', label: 'Vendor' }, { key: 'size', label: 'Size' }, { key: 'unitPrice', label: 'Price (if typed)', type: 'number' }];
        return (
          <>
            <EntryForm key={kind} initial={kind === 'CONSUMABLE' ? { qty: 1, unit: 'nos' } : {}} fields={fields} onCancel={() => setOpen(null)}
              onSave={(b) => { const it = pick.find((x) => x.id === b.itemId); return log(kind, { ...b, item: b.item || it?.name || '' }); }} />
            <div style={{ fontSize: '12px', color: HMS.textSecondary }}>Picking from the OT store takes it from stock now (a void puts it back). A typed item is not tracked in stock; its price goes on the bill, or Billing sets it.</div>
          </>
        );
      })()}
      <List rows={[...c.consumables, ...c.implants].sort((a, b) => a.at.localeCompare(b.at))} />

      <RecoverySection c={c} role={role} canClose={canClose} open={open} setOpen={setOpen} log={log} onMoved={onMoved} onError={(e) => setError(otError(e))} />
    </div>
  );
};
