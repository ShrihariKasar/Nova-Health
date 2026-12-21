// Department requisitions (HMS bible 19.6), shared by Pharmacy and Lab: what the department asks the central store for.
// Requesters raise multi-item requests and follow them; approvers decide them up to their level. The server decides who
// may do what (requester / approver profiles, department admins, levels by value, never your own) and sends canDecide /
// canCancel per requisition, so the screen only offers what the server will accept.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ClipboardList, FilePlus2, Plus, Trash2, X, XCircle } from 'lucide-react';
import {
  HmsBadge, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsField, HmsMasterDetail, HmsModal, HmsNotice,
  HmsRow, HmsSection, HmsStatStrip, HmsToast, INPUT, TEXTAREA, resolveActiveKey, useHmsToast,
} from '../hms';
import type { HmsListRow, HmsTone } from '../hms';
import { inventoryService, serverMessage } from '../../services/inventoryService';
import type { InvItem, InvLocation, InvRequisition } from '../../services/inventoryService';

type Notify = (message: string, tone?: 'success' | 'error') => void;
const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };
const STATUS_TONE: Record<string, HmsTone> = { SUBMITTED: 'amber', APPROVED: 'blue', SENT: 'blue', RECEIVED: 'green', RECEIVED_SHORT: 'red', REJECTED: 'red', CANCELLED: 'gray' };
const inr = (v: string | number) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

/* ------------------------------------------------------------------ dialogs */

const NewRequisitionDialog: React.FC<{ department: string; items: InvItem[]; locations: InvLocation[]; onClose: () => void; onDone: (m: string) => void }> = ({
  department, items, locations, onClose, onDone,
}) => {
  const stores = locations.filter((l) => l.active && l.type === 'CENTRAL_STORE');
  const mine = locations.filter((l) => l.active && l.department === department && !l.restricted && l.type !== 'TRANSIT');
  const choices = items.filter((i) => i.active && !i.controlled).sort((a, b) => a.name.localeCompare(b.name));
  const [from, setFrom] = useState(stores.length === 1 ? stores[0].code : '');
  const [to, setTo] = useState(mine.length === 1 ? mine[0].code : '');
  const [lines, setLines] = useState<{ itemId: string; quantity: string }[]>([{ itemId: '', quantity: '' }]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = lines.filter((l) => l.itemId && Number(l.quantity) > 0);
  const value = ready.reduce((a, l) => {
    const it = choices.find((x) => x.id === l.itemId);
    const unit = it && it.total ? Number(it.value) / it.total : 0;
    return a + unit * Number(l.quantity);
  }, 0);
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await inventoryService.raiseRequisition({ from, to, reason: reason.trim(), lines: ready.map((l) => ({ itemId: l.itemId, quantity: Number(l.quantity) })) });
      onDone(`${r.number} raised · the ${r.requiredLevelLabel} approves it.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The requisition could not be raised.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title="New requisition" width={720} onClose={onClose} busy={busy}
      description="Ask the central store for stock. It goes to the approver for its value; once approved the store picks and sends it, and you confirm what arrives. Controlled drugs are never requisitioned between stores."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={FilePlus2} onClick={() => void submit()} disabled={busy || !from || !to || !ready.length || reason.trim().length < 5 || !to}>{busy ? 'Raising…' : 'Raise requisition'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <HmsField label="From (store)" htmlFor="nr-from" required>
            <select id="nr-from" style={INPUT} value={from} onChange={(e) => setFrom(e.target.value)}><option value="">Choose…</option>{stores.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select>
          </HmsField>
          <HmsField label="To (your location)" htmlFor="nr-to" required>
            <select id="nr-to" style={INPUT} value={to} onChange={(e) => setTo(e.target.value)}><option value="">Choose…</option>{mine.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select>
          </HmsField>
        </div>
        {lines.map((ln, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 120px 40px', gap: '10px', alignItems: 'end' }}>
            <HmsField label={i === 0 ? 'Item' : ''} htmlFor={`nr-item-${i}`}>
              <select id={`nr-item-${i}`} aria-label={`Item ${i + 1}`} style={INPUT} value={ln.itemId} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, itemId: e.target.value } : x)))}>
                <option value="">Choose an item…</option>
                {choices.map((it) => <option key={it.id} value={it.id}>{it.name} ({it.code}) · {it.byLocation[from] || 0} in store</option>)}
              </select>
            </HmsField>
            <HmsField label={i === 0 ? 'Quantity' : ''} htmlFor={`nr-qty-${i}`}>
              <input id={`nr-qty-${i}`} aria-label={`Quantity ${i + 1}`} type="number" min={1} style={INPUT} value={ln.quantity} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} />
            </HmsField>
            <HmsButton aria-label={`Remove line ${i + 1}`} title="Remove line" icon={Trash2} disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))} />
          </div>
        ))}
        <div><HmsButton size="sm" icon={Plus} onClick={() => setLines([...lines, { itemId: '', quantity: '' }])}>Add item</HmsButton></div>
        <HmsField label="What it is for" htmlFor="nr-why" required hint={ready.length ? `About ${inr(value)} at cost · the server sets the approval level` : 'At least 5 characters'}>
          <textarea id="nr-why" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} />
        </HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const DecideDialog: React.FC<{ req: InvRequisition; act: 'approve' | 'reject' | 'cancel'; onClose: () => void; onDone: (m: string) => void }> = ({ req, act, onClose, onDone }) => {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const needsNote = act === 'reject';
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await inventoryService.requisitionAction(req.id, act, note.trim());
      onDone(`${req.number} ${act === 'approve' ? 'approved: the store will pick and send it' : act === 'reject' ? 'rejected' : 'cancelled'}.`);
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'Not saved.'));
    } finally {
      setBusy(false);
    }
  };
  const label = act === 'approve' ? 'Approve' : act === 'reject' ? 'Reject' : 'Cancel requisition';
  return (
    <HmsModal title={`${label} · ${req.number}`} onClose={onClose} busy={busy}
      description={act === 'approve' ? `${inr(req.levelValue)} · you confirm the department needs it.` : act === 'reject' ? 'Say why, so the requester can act on it.' : 'Withdraw your request.'}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Back</HmsButton><HmsButton variant={act === 'approve' ? 'primary' : 'danger'} icon={act === 'approve' ? Check : act === 'reject' ? X : XCircle}
        onClick={() => void submit()} disabled={busy || (needsNote && note.trim().length < 5)}>{busy ? 'Saving…' : label}</HmsButton></>}>
      <HmsField label={needsNote ? 'Reason' : 'Note'} htmlFor="dr-note" required={needsNote} hint={needsNote ? 'At least 5 characters' : 'Optional'}>
        <textarea id="dr-note" style={TEXTAREA} value={note} onChange={(e) => setNote(e.target.value)} />
      </HmsField>
      {error && <div role="alert" style={{ ...ERR, marginTop: '10px' }}>{error}</div>}
    </HmsModal>
  );
};

/* ------------------------------------------------------------------ the section */

export const DepartmentRequisitions: React.FC<{ department: 'PHARMACY' | 'LAB'; notify?: Notify }> = ({ department, notify }) => {
  const [reqs, setReqs] = useState<InvRequisition[] | null>(null);
  const [items, setItems] = useState<InvItem[]>([]);
  const [locations, setLocations] = useState<InvLocation[]>([]);
  const [failed, setFailed] = useState('');
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('decide');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'new' } | { kind: 'decide'; req: InvRequisition; act: 'approve' | 'reject' | 'cancel' } | null>(null);
  const own = useHmsToast();  // when the host workspace passes no notify, confirm here
  const ownShow = own.show;
  const say: Notify = useCallback((m, t) => (notify ? notify(m, t) : ownShow(m, t)), [notify, ownShow]);

  const load = useCallback(() => Promise.allSettled([inventoryService.requisitions(department), inventoryService.items(), inventoryService.locations()]).then(([r, i, l]) => {
    if (r.status === 'fulfilled') setReqs(r.value); else setFailed(serverMessage(r.reason, 'Requisitions could not be loaded.'));
    if (i.status === 'fulfilled') setItems(i.value);
    if (l.status === 'fulfilled') setLocations(l.value);
  }), [department]);
  useEffect(() => { void load(); }, [load]);

  const all = useMemo(() => reqs || [], [reqs]);
  const sets: Record<string, InvRequisition[]> = {
    decide: all.filter((r) => r.canDecide), mine: all.filter((r) => r.canCancel), SUBMITTED: all.filter((r) => r.status === 'SUBMITTED'),
    moving: all.filter((r) => ['APPROVED', 'SENT'].includes(r.status)), RECEIVED: all.filter((r) => ['RECEIVED', 'RECEIVED_SHORT'].includes(r.status)),
    closed: all.filter((r) => ['REJECTED', 'CANCELLED'].includes(r.status)),
  };
  const firstPill = sets.decide.length ? 'decide' : pill === 'decide' ? 'SUBMITTED' : pill;
  const active = pill === 'decide' && !sets.decide.length ? firstPill : pill;
  const q = search.trim().toLowerCase();
  const shown = (sets[active] || all).filter((r) => !q || `${r.number} ${r.from} ${r.to} ${r.requestedBy} ${r.reason} ${r.lines.map((l) => l.item).join(' ')}`.toLowerCase().includes(q));
  const rows: HmsListRow[] = shown.map((r) => ({
    key: r.id, title: `${r.number} · ${r.from} → ${r.to}`,
    badge: r.canDecide ? <HmsBadge tone="amber">TO DECIDE</HmsBadge> : <HmsBadge tone={STATUS_TONE[r.status] || 'gray'}>{r.statusLabel.toUpperCase()}</HmsBadge>,
    sub: r.lines.map((l) => `${l.item} × ${l.quantity}`).join(', '), metaLeft: `${r.requestedBy || '—'} · ${when(r.requestedAt)}`, metaRight: inr(r.levelValue),
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const r = shown.find((x) => x.id === activeKey) || null;
  const done = (m: string) => { say(m); void load(); };

  if (failed && !reqs) return <HmsNotice tone="red">{failed}</HmsNotice>;
  return (
    <>
      {!notify && <HmsToast toast={own.toast} onClose={own.clear} />}
      <HmsMasterDetail
        listId={`dept-req-${department}`} title="Requisitions" total={all.length} rows={rows} search={search} onSearch={setSearch}
        description={`${department === 'LAB' ? 'Laboratory' : 'Pharmacy'} requests to the central store. Approvers decide up to their level by value; nobody decides their own.`}
        searchPlaceholder="Search number, item, person or reason"
        pills={[{ key: 'decide', label: 'To decide', count: sets.decide.length, tone: sets.decide.length ? 'amber' : undefined }, { key: 'mine', label: 'Mine open', count: sets.mine.length },
          { key: 'SUBMITTED', label: 'Waiting', count: sets.SUBMITTED.length }, { key: 'moving', label: 'Approved / sent', count: sets.moving.length },
          { key: 'RECEIVED', label: 'Received', count: sets.RECEIVED.length }, { key: 'closed', label: 'Rejected / cancelled', count: sets.closed.length }]}
        activePill={active} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
        primaryLabel="approve" onPrimary={(k) => { const x = shown.find((y) => y.id === k); if (x?.canDecide) setDialog({ kind: 'decide', req: x, act: 'approve' }); }}
        headerAction={<HmsButton variant="primary" icon={FilePlus2} onClick={() => setDialog({ kind: 'new' })}>New</HmsButton>}
        detailLabel="Requisition detail" emptyText={reqs === null ? 'Loading…' : 'Nothing here.'}
        renderDetail={() => {
          if (!r) return <HmsEmpty>Select a requisition to see its details.</HmsEmpty>;
          return (
            <>
              <HmsDetailHeader icon={ClipboardList} title={r.number} badge={<HmsBadge tone={STATUS_TONE[r.status] || 'gray'}>{r.statusLabel.toUpperCase()}</HmsBadge>}
                subtitle={`${r.from} → ${r.to} · raised by ${r.requestedBy || '—'} · ${when(r.requestedAt)}`} />
              <HmsStatStrip items={[
                { label: 'Value', value: inr(r.levelValue), note: r.levelValue !== r.estimatedValue ? `incl. related · this one ${inr(r.estimatedValue)}` : undefined },
                { label: 'Needs', value: r.requiredLevelLabel },
                { label: 'Decided by', value: r.decidedBy || '—', note: r.decidedAt ? when(r.decidedAt) : undefined },
                { label: 'Items', value: r.lines.length },
              ]} />
              <HmsDetailBody>
                {r.splitSuspected && <HmsNotice tone="amber">Looks like a split of a larger request ({r.splitWith.join(', ')}): its level counts them together.</HmsNotice>}
                {r.status === 'SUBMITTED' && !r.canDecide && <HmsNotice tone="blue">Waiting for the {r.requiredLevelLabel}{r.canCancel ? '. You raised it, so someone else decides it.' : '.'}</HmsNotice>}
                <HmsSection title="Reason"><HmsRow label={r.reason} last /></HmsSection>
                <HmsSection title="Lines">
                  {r.lines.map((l, i) => <HmsRow key={`${l.itemId}-${i}`} label={l.item} hint={`${inr(l.unitCost)} each`} value={String(l.quantity)} last={i === r.lines.length - 1} />)}
                </HmsSection>
                {r.decisionNote && <HmsSection title="Decision note"><HmsRow label={r.decisionNote} last /></HmsSection>}
              </HmsDetailBody>
              {(r.canDecide || r.canCancel) && (
                <HmsDetailFooter>
                  <div style={{ display: 'grid', gridTemplateColumns: r.canDecide ? '1fr 1fr' : '1fr', gap: '10px', width: '100%' }}>
                    {r.canDecide && <HmsButton variant="primary" block icon={Check} onClick={() => setDialog({ kind: 'decide', req: r, act: 'approve' })}>Approve</HmsButton>}
                    {r.canDecide && <HmsButton variant="danger" block icon={X} onClick={() => setDialog({ kind: 'decide', req: r, act: 'reject' })}>Reject</HmsButton>}
                    {r.canCancel && !r.canDecide && <HmsButton variant="danger" block icon={XCircle} onClick={() => setDialog({ kind: 'decide', req: r, act: 'cancel' })}>Cancel my requisition</HmsButton>}
                  </div>
                </HmsDetailFooter>
              )}
            </>
          );
        }}
      />
      {dialog?.kind === 'new' && <NewRequisitionDialog department={department} items={items} locations={locations} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'decide' && <DecideDialog req={dialog.req} act={dialog.act} onClose={() => setDialog(null)} onDone={done} />}
    </>
  );
};

export default DepartmentRequisitions;
