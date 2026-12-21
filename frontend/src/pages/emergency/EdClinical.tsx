// Emergency phase 3, inside the visit panel and the board (emergency plan rules E4 and E7): the doctor orders one item
// or a whole order set in one tap; a nurse records a verbal order by naming the doctor who gave it, and that doctor
// co-signs it later; the nurse ticks each order off as a task on the bed; short timed notes. Plus the doctor's co-sign
// list and the in-charge's order-set editor. The server enforces every rule; these components only follow it.
import React, { useEffect, useState } from 'react';
import { Check, ClipboardList, PenLine, Plus, Save, X } from 'lucide-react';
import { HMS, INPUT, SECTION_LABEL, HmsBadge, HmsButton, HmsEmpty, HmsField, HmsNotice } from '../../components/hms';
import { EdFrame } from './EdFrame';
import { RoleType } from '../../types';
import { edError, emergencyService } from '../../services/emergencyService';
import type { EdCosignItem, EdOrder, EdOrderSet, EdOrderSetItem, EdVisitDetail, NoteKind, OrderKind } from '../../services/emergencyService';

const ADMINS = [RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN];
const isInCharge = (r: RoleType) => [RoleType.DEPARTMENT_ADMIN, ...ADMINS].includes(r);

const KIND_LABEL: Record<OrderKind, string> = { LAB: 'Lab', IMAGING: 'Imaging', DRUG: 'Drug', PROCEDURE: 'Procedure', NURSING: 'Nursing' };
const KINDS = Object.keys(KIND_LABEL) as OrderKind[];
// what the nurse's tick means for each kind of order
const DONE_LABEL: Record<OrderKind, string> = { LAB: 'Sample sent', IMAGING: 'Sent', DRUG: 'Given', PROCEDURE: 'Done', NURSING: 'Done' };
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');
const BOX: React.CSSProperties = { border: `1px solid ${HMS.border}`, borderRadius: '10px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' };

type Run = (fn: () => Promise<unknown>, msg: string) => Promise<void>;

// ---------------------------------------------------------------- orders and tasks (visit panel)

export const OrdersSection: React.FC<{
  v: EdVisitDetail; role: RoleType; userId: string; busy: boolean; run: Run;
  sets: EdOrderSet[]; doctors: { id: string; name: string }[];
}> = ({ v, role, userId, busy, run, sets, doctors }) => {
  const doctor = role === RoleType.DOCTOR;
  const [verbalFrom, setVerbalFrom] = useState(v.doctorId || '');
  const [single, setSingle] = useState<{ kind: OrderKind; name: string; instructions: string }>({ kind: 'LAB', name: '', instructions: '' });
  const ready = doctor || !!verbalFrom;               // a nurse must name the doctor before ordering
  const by = doctor ? {} : { verbalFrom };
  const open = v.orders.filter((o) => o.status === 'ORDERED');
  const closed = v.orders.filter((o) => o.status !== 'ORDERED');
  const canCancel = doctor || isInCharge(role);
  const canAck = doctor || isInCharge(role);
  const reported = v.orders.filter((o) => o.link?.results);

  const orderOne = () => {
    if (!ready || !single.name.trim()) return;
    void run(() => emergencyService.order(v.id, { ...single, ...by }), `${single.name} ordered`).then(() => setSingle((s) => ({ ...s, name: '', instructions: '' })));
  };
  const cancel = (o: EdOrder) => {
    const reason = window.prompt(`Why is "${o.name}" cancelled?`);
    if (reason && reason.trim()) void run(() => emergencyService.orderCancel(o.id, reason.trim()), `${o.name} cancelled`);
  };

  return (
    <section style={BOX}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <div style={SECTION_LABEL}>Orders — one tap orders the whole set</div>
        {!doctor && (
          <select aria-label="Verbal order from" style={{ ...INPUT, width: 'auto', minWidth: '200px', height: '34px', fontSize: '13px' }}
            value={verbalFrom} onChange={(e) => setVerbalFrom(e.target.value)}>
            <option value="">Verbal order from…</option>
            {doctors.map((d) => <option key={d.id} value={d.id}>Dr {d.name}</option>)}
          </select>
        )}
      </div>
      {!doctor && <div style={{ fontSize: '12px', color: HMS.textSecondary }}>Recorded as a verbal order with the time and your name; the doctor co-signs it later.</div>}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {sets.map((s) => (
          <HmsButton key={s.id} size="sm" variant="secondary" icon={ClipboardList} disabled={busy || !ready} title={s.items.map((i) => i.name).join(', ')}
            onClick={() => void run(() => emergencyService.order(v.id, { orderSetId: s.id, ...by }), `${s.name}: ${s.items.length} orders placed`)}>
            {s.name}
          </HmsButton>
        ))}
      </div>
      <form style={{ display: 'grid', gridTemplateColumns: '120px 1fr 1fr auto', gap: '8px' }} onSubmit={(e) => { e.preventDefault(); orderOne(); }}>
        <select aria-label="Order kind" style={{ ...INPUT, height: '36px', fontSize: '13px' }} value={single.kind} onChange={(e) => setSingle((s) => ({ ...s, kind: e.target.value as OrderKind }))}>
          {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
        <input aria-label="Order" placeholder="Single order, e.g. Adrenaline 1 mg" style={{ ...INPUT, height: '36px', fontSize: '13px' }} value={single.name} onChange={(e) => setSingle((s) => ({ ...s, name: e.target.value }))} />
        <input aria-label="Instructions" placeholder="Dose / route / note" style={{ ...INPUT, height: '36px', fontSize: '13px' }} value={single.instructions} onChange={(e) => setSingle((s) => ({ ...s, instructions: e.target.value }))} />
        <HmsButton size="sm" icon={Plus} disabled={busy || !ready || !single.name.trim()} onClick={orderOne}>Order</HmsButton>
        <button type="submit" hidden />
      </form>

      {reported.length > 0 && (
        <>
          <div style={{ ...SECTION_LABEL, marginTop: '4px' }}>Results</div>
          {reported.map((o) => {
            const critical = o.link!.critical && !o.criticalAckAt;
            return (
              <div key={o.id} style={{ fontSize: '13px', padding: '8px 10px', borderRadius: '8px', background: critical ? '#fef2f2' : HMS.subtle, border: `1px solid ${critical ? '#fecaca' : HMS.border}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <b style={{ flex: 1 }}>{o.name} <span style={{ fontWeight: 400, color: HMS.textSecondary }}>· {o.link!.number}</span></b>
                  {o.link!.critical && (o.criticalAckAt ? <HmsBadge tone="gray">CRITICAL · SEEN {time(o.criticalAckAt)}</HmsBadge> : <HmsBadge tone="red" dot>CRITICAL</HmsBadge>)}
                  {critical && canAck && (
                    <HmsButton size="sm" variant="danger" icon={Check} disabled={busy} onClick={() => void run(() => emergencyService.ackCritical(o.id), `Critical ${o.name} acknowledged`)}>Acknowledge</HmsButton>
                  )}
                </div>
                {(o.link!.results || []).map((r) => (
                  <div key={r.name} style={{ display: 'flex', gap: '8px', color: r.flag.startsWith('CRITICAL') ? '#dc2626' : r.flag === 'NORMAL' ? HMS.text : '#b45309', fontWeight: r.flag === 'NORMAL' ? 400 : 600 }}>
                    <span style={{ flex: 1 }}>{r.name}</span><span>{r.value} {r.unit}</span><span style={{ color: HMS.textSecondary, fontWeight: 400 }}>{r.range}</span>
                  </div>
                ))}
              </div>
            );
          })}
        </>
      )}

      <div style={{ ...SECTION_LABEL, marginTop: '4px' }}>Tasks on this bed ({open.length})</div>
      {open.length === 0 ? <HmsEmpty>No open tasks.</HmsEmpty> : open.map((o) => (
        <div key={o.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', flexWrap: 'wrap' }}>
          <HmsBadge tone="gray">{KIND_LABEL[o.kind]}</HmsBadge>
          <span style={{ flex: 1, minWidth: '160px' }}>
            <b>{o.name}</b>{o.instructions ? ` · ${o.instructions}` : ''}
            <span style={{ color: HMS.textSecondary, fontSize: '12px' }}> · {time(o.orderedAt)} Dr {o.doctor}</span>
          </span>
          <LinkChip o={o} />
          {o.isVerbal && <CosignBadge o={o} />}
          {o.isVerbal && !o.cosignedAt && o.doctorId === userId && (
            <HmsButton size="sm" variant="secondary" icon={PenLine} disabled={busy} onClick={() => void run(() => emergencyService.cosign(o.id), `${o.name} co-signed`)}>Co-sign</HmsButton>
          )}
          <HmsButton size="sm" icon={Check} disabled={busy} onClick={() => void run(() => emergencyService.orderDone(o.id), `${o.name}: ${DONE_LABEL[o.kind].toLowerCase()}`)}>{DONE_LABEL[o.kind]}</HmsButton>
          {canCancel && <HmsButton size="sm" variant="ghost" icon={X} disabled={busy} onClick={() => cancel(o)} title="Cancel order">Cancel</HmsButton>}
        </div>
      ))}
      {closed.length > 0 && (
        <details>
          <summary style={{ fontSize: '13px', color: HMS.textSecondary, cursor: 'pointer' }}>Done and cancelled ({closed.length})</summary>
          {closed.map((o) => (
            <div key={o.id} style={{ fontSize: '13px', color: HMS.textSecondary, padding: '4px 0', display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ textDecoration: o.status === 'CANCELLED' ? 'line-through' : 'none' }}>{o.name}</span>
              {o.status === 'DONE' ? `· ${DONE_LABEL[o.kind].toLowerCase()} ${time(o.doneAt)} by ${o.doneBy}${o.doneNote ? ` (${o.doneNote})` : ''}` : `· cancelled: ${o.cancelReason}`}
              <LinkChip o={o} />
              {o.isVerbal && <CosignBadge o={o} />}
              {o.isVerbal && !o.cosignedAt && o.doctorId === userId && (
                <HmsButton size="sm" variant="secondary" icon={PenLine} disabled={busy} onClick={() => void run(() => emergencyService.cosign(o.id), `${o.name} co-signed`)}>Co-sign</HmsButton>
              )}
            </div>
          ))}
        </details>
      )}
    </section>
  );
};

// where the order is in the Lab / Pharmacy (STAT), or why it stayed an ED task
const LinkChip: React.FC<{ o: EdOrder }> = ({ o }) =>
  // a test outside the Lab catalogue is not a lab order until the Lab maps it (decision 9 Nov 2026)
  o.link && (o.link.status === 'NEEDS_REVIEW' || o.link.status === 'CATALOGUE_REQUESTED')
    ? <HmsBadge tone="amber" title={o.linkNote || ''}>{o.link.statusLabel.toUpperCase()}</HmsBadge>
    : o.link ? <HmsBadge tone={o.link.critical ? 'red' : o.link.results || o.link.statusLabel === 'Issued' ? 'green' : 'blue'} title={o.link.number}>
    {o.link.department === 'LAB' ? 'LAB' : 'PHARMACY'} · {o.link.statusLabel.toUpperCase()}
  </HmsBadge>
    : o.linkNote ? <span title={o.linkNote}><HmsBadge tone="gray">ED ONLY</HmsBadge></span> : null;

const CosignBadge: React.FC<{ o: EdOrder }> = ({ o }) =>
  o.cosignedAt ? <HmsBadge tone="green">VERBAL · SIGNED</HmsBadge>
    : <HmsBadge tone={o.cosignOverdue ? 'red' : 'amber'} title={`Verbal order taken by ${o.receivedBy}; co-sign due ${time(o.cosignDueAt)}`}>{o.cosignOverdue ? 'CO-SIGN OVERDUE' : 'VERBAL · TO SIGN'}</HmsBadge>;

// ---------------------------------------------------------------- notes (visit panel)

const NOTE_LABEL: Record<NoteKind, string> = { ASSESSMENT: 'Assessment', PROGRESS: 'Progress', PROCEDURE: 'Procedure', NURSING: 'Nursing' };

export const NotesSection: React.FC<{ v: EdVisitDetail; role: RoleType; busy: boolean; run: Run }> = ({ v, role, busy, run }) => {
  const doctor = role === RoleType.DOCTOR;
  const [kind, setKind] = useState<NoteKind>(doctor ? 'ASSESSMENT' : 'NURSING');
  const [text, setText] = useState('');
  return (
    <section style={BOX}>
      <div style={SECTION_LABEL}>Notes</div>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
        {doctor && (
          <select aria-label="Note kind" style={{ ...INPUT, width: '130px', height: '36px', fontSize: '13px' }} value={kind} onChange={(e) => setKind(e.target.value as NoteKind)}>
            {(['ASSESSMENT', 'PROGRESS', 'PROCEDURE'] as NoteKind[]).map((k) => <option key={k} value={k}>{NOTE_LABEL[k]}</option>)}
          </select>
        )}
        <textarea aria-label="Note" rows={2} placeholder={doctor ? 'History, findings, plan…' : 'Nursing note…'} style={{ ...INPUT, height: 'auto', flex: 1, fontSize: '13px', padding: '8px 10px' }}
          value={text} onChange={(e) => setText(e.target.value)} />
        <HmsButton size="sm" icon={Save} disabled={busy || !text.trim()}
          onClick={() => void run(() => emergencyService.note(v.id, kind, text.trim()), 'Note saved').then(() => setText(''))}>Save</HmsButton>
      </div>
      {v.notes.map((n) => (
        <div key={n.id} style={{ fontSize: '13px' }}>
          <span style={{ color: HMS.textSecondary }}>{time(n.at)} · {NOTE_LABEL[n.kind]} · {n.by}: </span>
          <span style={{ whiteSpace: 'pre-wrap' }}>{n.text}</span>
        </div>
      ))}
    </section>
  );
};

// ---------------------------------------------------------------- co-sign list (doctor: own; in-charge: overdue)

export const CosignDialog: React.FC<{ role: RoleType; onClose: () => void; onChanged: (msg: string) => void; page?: boolean }> = ({ role, onClose, onChanged, page }) => {
  const [items, setItems] = useState<EdCosignItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => emergencyService.cosignQueue().then(setItems).catch((e) => setError(edError(e)));
  useEffect(() => { void load(); }, []);
  const sign = async (o: EdCosignItem) => {
    setBusy(true); setError('');
    try { await emergencyService.cosign(o.id); onChanged(`${o.name} co-signed`); await load(); } catch (e) { setError(edError(e)); } finally { setBusy(false); }
  };
  return (
    <EdFrame page={page} title="Verbal orders to co-sign" onClose={onClose} busy={busy} width={720}
      description={isInCharge(role) ? 'Overdue verbal orders across the department (escalated to you).' : 'Verbal orders nurses recorded from you. Check each one, then sign.'}
      footer={page ? undefined : <HmsButton variant="secondary" onClick={onClose}>Close</HmsButton>}>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      {!items ? <HmsEmpty>Loading…</HmsEmpty> : items.length === 0 ? <HmsEmpty>Nothing to co-sign.</HmsEmpty> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {items.map((o) => (
            <div key={o.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', flexWrap: 'wrap', borderBottom: `1px solid ${HMS.border}`, paddingBottom: '8px' }}>
              <span style={{ flex: 1, minWidth: '220px' }}>
                <b>{o.name}</b>{o.instructions ? ` · ${o.instructions}` : ''}
                <div style={{ fontSize: '12px', color: HMS.textSecondary }}>
                  {o.edNumber} · {o.patientName} · taken by {o.receivedBy} at {time(o.orderedAt)}{isInCharge(role) ? ` · from Dr ${o.doctor}` : ''} · {o.status.toLowerCase()}
                </div>
              </span>
              <CosignBadge o={o} />
              <HmsButton size="sm" icon={PenLine} disabled={busy} onClick={() => void sign(o)}>Co-sign</HmsButton>
            </div>
          ))}
        </div>
      )}
    </EdFrame>
  );
};

// ---------------------------------------------------------------- order-set editor (ED in-charge)

const blankItem = (): EdOrderSetItem => ({ kind: 'LAB', name: '', instructions: '' });

export const OrderSetEditor: React.FC<{ onClose: () => void; onChanged: (msg: string) => void; page?: boolean }> = ({ onClose, onChanged, page }) => {
  const [sets, setSets] = useState<EdOrderSet[] | null>(null);
  const [edit, setEdit] = useState<{ id?: string; code: string; name: string; isActive: boolean; items: EdOrderSetItem[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => emergencyService.orderSets(true).then(setSets).catch((e) => setError(edError(e)));
  useEffect(() => { void load(); }, []);

  const save = async () => {
    if (!edit) return;
    setBusy(true); setError('');
    const items = edit.items.filter((i) => i.name.trim());
    try {
      if (edit.id) await emergencyService.updateOrderSet(edit.id, { name: edit.name, isActive: edit.isActive, items });
      else await emergencyService.createOrderSet({ code: edit.code, name: edit.name, items });
      onChanged(`Order set ${edit.name} saved`); setEdit(null); await load();
    } catch (e) { setError(edError(e)); } finally { setBusy(false); }
  };
  const setItem = (n: number, patch: Partial<EdOrderSetItem>) =>
    setEdit((s) => (s ? { ...s, items: s.items.map((i, k) => (k === n ? { ...i, ...patch } : i)) } : s));

  return (
    <EdFrame page={page} title={edit ? (edit.id ? `Edit ${edit.name}` : 'New order set') : 'Order sets'} onClose={onClose} busy={busy} width={760}
      description={page && edit ? (edit.id ? `Editing ${edit.name}` : "New order set") : "The bundles ED doctors order in one tap."}
      footer={edit
        ? <><HmsButton variant="secondary" onClick={() => setEdit(null)} disabled={busy}>Back</HmsButton><HmsButton icon={Save} onClick={() => void save()} disabled={busy || !edit.name.trim()}>Save</HmsButton></>
        : <>{!page && <HmsButton variant="secondary" onClick={onClose}>Close</HmsButton>}<HmsButton icon={Plus} onClick={() => setEdit({ code: '', name: '', isActive: true, items: [blankItem()] })}>New order set</HmsButton></>}>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      {!edit ? (
        !sets ? <HmsEmpty>Loading…</HmsEmpty> : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {sets.map((s) => (
              <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', borderBottom: `1px solid ${HMS.border}`, paddingBottom: '8px' }}>
                <span style={{ flex: 1 }}><b>{s.name}</b> <span style={{ color: HMS.textSecondary, fontSize: '12px' }}>· {s.items.length} items · {s.items.map((i) => i.name).join(', ')}</span></span>
                {!s.isActive && <HmsBadge tone="gray">OFF</HmsBadge>}
                <HmsButton size="sm" variant="secondary" onClick={() => setEdit({ id: s.id, code: s.code, name: s.name, isActive: s.isActive, items: s.items.map((i) => ({ ...i })) })}>Edit</HmsButton>
              </div>
            ))}
          </div>
        )
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '12px', alignItems: 'end' }}>
            <HmsField label="Name"><input style={INPUT} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></HmsField>
            <HmsField label="Code" hint={edit.id ? 'Fixed' : 'e.g. ASTHMA'}><input style={INPUT} value={edit.code} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, code: e.target.value })} /></HmsField>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '14px', height: '40px' }}>
              <input type="checkbox" checked={edit.isActive} onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })} /> In use
            </label>
          </div>
          <div style={SECTION_LABEL}>Items</div>
          {edit.items.map((i, n) => (
            <div key={n} style={{ display: 'grid', gridTemplateColumns: '120px 1fr 1fr auto', gap: '8px' }}>
              <select aria-label="Kind" style={{ ...INPUT, height: '36px', fontSize: '13px' }} value={i.kind} onChange={(e) => setItem(n, { kind: e.target.value as OrderKind })}>
                {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
              <input aria-label="Item" placeholder="Item" style={{ ...INPUT, height: '36px', fontSize: '13px' }} value={i.name} onChange={(e) => setItem(n, { name: e.target.value })} />
              <input aria-label="Instructions" placeholder="Dose / route / note" style={{ ...INPUT, height: '36px', fontSize: '13px' }} value={i.instructions} onChange={(e) => setItem(n, { instructions: e.target.value })} />
              <HmsButton size="sm" variant="ghost" icon={X} title="Remove item" onClick={() => setEdit({ ...edit, items: edit.items.filter((_, k) => k !== n) })}>Remove</HmsButton>
            </div>
          ))}
          <div><HmsButton size="sm" variant="secondary" icon={Plus} onClick={() => setEdit({ ...edit, items: [...edit.items, blankItem()] })}>Add item</HmsButton></div>
        </div>
      )}
    </EdFrame>
  );
};
