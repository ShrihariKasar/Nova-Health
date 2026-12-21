// Radiology operations (radiology plan, phase 7): turnaround by modality and priority, pending reports, downtime,
// critical findings, cancellations and quality, all counted from the source records; and the Radiology store, which is
// stocked only through Central Inventory requisitions (the normal approval levels apply).
import React, { useCallback, useEffect, useState } from 'react';
import { PackagePlus, Plus, Trash2 } from 'lucide-react';
import { PANEL, HmsBadge, HmsButton, HmsEmpty, HmsField, HmsModal, HmsNotice, HmsRow, HmsSection, HmsStatStrip, INPUT, TEXTAREA } from '../../../components/hms';
import { radiologyOps, serverMessage } from '../../../services/radiologyService';
import type { RadOps, RadState, RadStore, TatStat } from '../../../services/radiologyService';

type Notify = (message: string, tone?: 'success' | 'error') => void;
const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };
const day = (n = 0) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const mins = (m: number | null) => (m === null ? '—' : m >= 120 ? `${Math.round(m / 6) / 10} h` : `${m} min`);
const tat = (t: TatStat) => (t.count ? `${mins(t.median)} median · ${mins(t.p90)} p90 · n=${t.count}` : 'No data');

const Panel: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div style={{ ...PANEL, padding: '18px 20px' }}><HmsSection title={title}>{children}</HmsSection></div>
);

export const OperationsView: React.FC<{ state: RadState }> = () => {
  const [from, setFrom] = useState(day(29));
  const [to, setTo] = useState(day());
  const [d, setD] = useState<RadOps | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { radiologyOps.dashboard(from, to).then((x) => { setD(x); setError(''); }).catch((e) => setError(serverMessage(e, 'Could not load.'))); }, [from, to]);
  const byMod = d ? d.turnaround.filter((t) => t.group === 'modality') : [];
  const byPri = d ? d.turnaround.filter((t) => t.group === 'priority') : [];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <strong>Operations</strong>
        <input aria-label="From" type="date" style={{ ...INPUT, height: '32px', width: 'auto' }} value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        <input aria-label="To" type="date" style={{ ...INPUT, height: '32px', width: 'auto' }} value={to} max={day()} onChange={(e) => setTo(e.target.value)} />
        <span style={{ color: '#6b7280', fontSize: '13px' }}>Orders placed in the period; every figure is counted from the records.</span>
      </div>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      {!d ? (!error && <HmsEmpty>Loading…</HmsEmpty>) : (
        <>
          <HmsStatStrip items={[
            { label: 'Ordered', value: String(d.volume.ordered) }, { label: 'Scanned', value: String(d.volume.scanned) }, { label: 'Reported', value: String(d.volume.reported) },
            { label: 'Waiting for a report', value: String(d.pendingReports.count), note: d.pendingReports.overdue ? `${d.pendingReports.overdue} overdue` : undefined, tone: d.pendingReports.overdue ? 'red' : 'default' },
            { label: 'Cancelled', value: String(d.volume.cancelled) },
            { label: 'Machines', value: `${d.machines.inService} in service`, note: d.machines.down ? `${d.machines.down} down` : undefined, tone: d.machines.down ? 'amber' : 'default' },
          ]} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
            <Panel title="Turnaround by modality">
              {byMod.length === 0 ? <HmsEmpty>No orders.</HmsEmpty> : byMod.map((t, i) => (
                <HmsRow key={t.key} last={i === byMod.length - 1} label={t.label} hint={`Order → scan: ${tat(t.orderToScan)} · Scan → report: ${tat(t.scanToReport)}`}
                  value={t.overTarget ? <HmsBadge tone="amber">{`${t.overTarget}/${t.reported} LATE`}</HmsBadge> : <HmsBadge tone="green">ON TARGET</HmsBadge>} />
              ))}
            </Panel>
            <Panel title="Turnaround by priority">
              {byPri.length === 0 ? <HmsEmpty>No orders.</HmsEmpty> : byPri.map((t, i) => (
                <HmsRow key={t.key} last={i === byPri.length - 1} label={t.label} hint={`Order → scan: ${tat(t.orderToScan)} · Scan → report: ${tat(t.scanToReport)}`}
                  value={t.overTarget ? <HmsBadge tone="amber">{`${t.overTarget} LATE`}</HmsBadge> : undefined} />
              ))}
            </Panel>
            <Panel title="Critical findings">
              <HmsRow label="Raised" value={String(d.critical.raised)} />
              <HmsRow label="Still open" value={<HmsBadge tone={d.critical.open ? 'red' : 'green'}>{String(d.critical.open)}</HmsBadge>} />
              <HmsRow label="Escalated" hint={d.critical.toHospitalAdmin ? `${d.critical.toHospitalAdmin} reached the Hospital Admin` : undefined} value={String(d.critical.escalated)} />
              <HmsRow label="Time to read-back" value={tat(d.critical.readBack)} last />
            </Panel>
            <Panel title="Machine downtime">
              {d.downtime.length === 0 ? <HmsEmpty>No downtime in the period.</HmsEmpty> : d.downtime.map((x, i) => (
                <HmsRow key={x.machine} last={i === d.downtime.length - 1} label={x.machine} hint={`${x.events} event${x.events === 1 ? '' : 's'}`}
                  value={<HmsBadge tone={x.open ? 'red' : 'gray'}>{x.open ? `DOWN · ${mins(x.minutes)}` : mins(x.minutes)}</HmsBadge>} />
              ))}
            </Panel>
            <Panel title="Quality">
              <HmsRow label="Completed scans" value={String(d.quality.scans)} />
              <HmsRow label="Repeat exposures" hint={d.quality.scans ? `${Math.round((100 * d.quality.repeats) / d.quality.scans)} per 100 scans` : undefined} value={String(d.quality.repeats)} />
              <HmsRow label="Abandoned attempts" value={String(d.quality.abandoned)} />
              <HmsRow label="Contrast reactions" value={<HmsBadge tone={d.quality.contrastReactions ? 'amber' : 'green'}>{String(d.quality.contrastReactions)}</HmsBadge>} last />
            </Panel>
            <Panel title="Cancellations">
              {d.cancellations.length === 0 ? <HmsEmpty>None.</HmsEmpty> : d.cancellations.slice(0, 8).map((c, i, a) => (
                <HmsRow key={c.reason} last={i === a.length - 1} label={c.reason} value={String(c.count)} />
              ))}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
};

const RequestDialog: React.FC<{ store: RadStore; onClose: () => void; onDone: (m: string) => void }> = ({ store, onClose, onDone }) => {
  const suggested = store.rules.filter((r) => r.below && r.suggest > 0 && store.central.some((c) => c.itemId === r.itemId))
    .map((r) => ({ itemId: r.itemId, qty: String(r.suggest) }));
  const [lines, setLines] = useState(suggested.length ? suggested : [{ itemId: store.central[0]?.itemId || '', qty: '1' }]);
  const [reason, setReason] = useState(suggested.length ? 'Refill to the Radiology store maximum' : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const bad = reason.trim().length < 5 || !lines.length || lines.some((l) => !l.itemId || !(Number(l.qty) > 0));
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await radiologyOps.requestStock(store.from, store.to, lines.map((l) => ({ item_id: l.itemId, quantity: Number(l.qty) })), reason.trim());
      onDone('Requisition raised: it goes for approval in Central Inventory.');
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The requisition could not be raised.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title="Request stock from the Central Store" onClose={onClose} busy={busy} width={640}
      description="Raises a Central Inventory requisition for the Radiology store. Approval follows the inventory levels and budgets; the store sends it."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="primary" icon={PackagePlus} disabled={busy || bad} onClick={() => void submit()}>{busy ? 'Sending…' : 'Raise requisition'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <HmsSection title="Items" right={<HmsButton size="sm" icon={Plus} onClick={() => setLines((x) => [...x, { itemId: store.central[0]?.itemId || '', qty: '1' }])}>Add</HmsButton>}>
          {lines.map((l, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 90px 36px', gap: '8px', marginBottom: '8px' }}>
              <select aria-label="Item" style={INPUT} value={l.itemId} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, itemId: e.target.value } : y)))}>
                {store.central.map((c) => <option key={c.itemId} value={c.itemId}>{c.name} · {c.available} {c.unit} in Central Store</option>)}
              </select>
              <input aria-label="Quantity" type="number" min={1} style={INPUT} value={l.qty} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, qty: e.target.value } : y)))} />
              <HmsButton size="sm" icon={Trash2} aria-label="Remove" onClick={() => setLines((x) => x.filter((_, j) => j !== i))} />
            </div>
          ))}
        </HmsSection>
        <HmsField label="What it is for" htmlFor="rq-r" required hint="At least 5 characters"><textarea id="rq-r" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} /></HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

export const StoreView: React.FC<{ state: RadState; notify?: Notify }> = ({ notify }) => {
  const [s, setS] = useState<RadStore | null>(null);
  const [open, setOpen] = useState(false);
  const load = useCallback(() => radiologyOps.store().then(setS).catch(() => setS(null)), []);
  useEffect(() => { void load(); }, [load]);
  if (!s) return <HmsEmpty>Loading…</HmsEmpty>;
  const below = s.rules.filter((r) => r.below);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
      <Panel title="Radiology store">
        <div style={{ marginBottom: '10px' }}><HmsButton size="sm" variant="primary" icon={PackagePlus} disabled={!s.central.length} onClick={() => setOpen(true)}>Request stock</HmsButton></div>
        <HmsNotice tone="blue">Contrast media, gel, films and syringes come in only by requisition from the Central Store; scans use them first-expiring first.</HmsNotice>
        {below.length > 0 && <HmsNotice tone="amber">{below.length} item{below.length === 1 ? '' : 's'} at or below the minimum.</HmsNotice>}
        {s.onHand.length === 0 ? <HmsEmpty>The store is empty.</HmsEmpty>
          : s.onHand.map((x, i) => <HmsRow key={x.itemId} last={i === s.onHand.length - 1} label={x.name} hint={x.code} value={`${x.onHand} ${x.unit}`} />)}
      </Panel>
      <Panel title="Reorder rules and requisitions">
        {s.rules.length === 0 ? <HmsEmpty>No reorder rule for the Radiology store yet (the Inventory Admin sets them).</HmsEmpty>
          : s.rules.map((r) => <HmsRow key={r.itemId} label={r.name} hint={`min ${r.min} · max ${r.max}`} value={<HmsBadge tone={r.below ? 'amber' : 'green'}>{`${r.onHand} ON HAND`}</HmsBadge>} />)}
        {s.requisitions.length === 0 ? <HmsEmpty>No requisition yet.</HmsEmpty> : s.requisitions.map((q, i) => (
          <HmsRow key={q.id} last={i === s.requisitions.length - 1} label={q.number}
            hint={`${q.lines.map((l) => `${l.qty} × ${l.name}`).join(', ')} · ${new Date(q.requestedAt).toLocaleDateString('en-IN')}`}
            value={<HmsBadge tone="blue">{q.statusLabel.toUpperCase()}</HmsBadge>} />
        ))}
      </Panel>
      {open && <RequestDialog store={s} onClose={() => setOpen(false)} onDone={(m) => { notify?.(m); void load(); }} />}
    </div>
  );
};
