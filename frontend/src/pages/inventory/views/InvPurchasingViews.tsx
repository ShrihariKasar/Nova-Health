// Purchasing (central purchasing, plan §6.3): purchase requests → purchase orders → goods receipts (inspect and post).
import React, { useMemo, useState } from 'react';
import { FileText, PackageCheck, ShoppingCart } from 'lucide-react';
import {
  HmsMasterDetail, HmsListRow, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsSection, HmsRow, HmsEmpty, HmsNotice,
  HmsDetailFooter, HmsButton, HmsModal, resolveActiveKey,
} from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { pickedKey } from '../invRules';
import { useCurrency } from '../../../config/currency';
import { inventoryService, serverMessage, InvGoodsReceipt } from '../../../services/inventoryService';
import type { InventoryData } from '../useInventoryData';
import { ReasonDialog, InvStatus, InvTag } from '../invUi';
import { day, locName, qty, run, when } from '../invFormat';

type Notify = (m: string, t?: 'success' | 'error') => void;
interface ViewProps { data: InventoryData; loading: boolean; initialFilter?: string; onChanged: () => void; notify: Notify }

/* ------------------------------------------------------------------ purchase requests */

type PrAct = 'submit' | 'approve' | 'reject' | 'issue_po' | 'record_delivery';
const PR_ACT: Record<PrAct, { title: string; text: string; confirm: string; done: string; reason?: boolean; danger?: boolean }> = {
  submit: { title: 'Submit for approval', text: 'It goes to the approver for its value.', confirm: 'Submit', done: 'Submitted for approval.' },
  approve: { title: 'Approve purchase request', text: 'Approval at the level for its value (plan §11); never by the person who raised it.', confirm: 'Approve', done: 'Approved.' },
  reject: { title: 'Reject purchase request', text: 'Say why.', confirm: 'Reject', done: 'Rejected.', reason: true, danger: true },
  issue_po: { title: 'Issue purchase order', text: 'Only a Procurement Officer issues orders; whoever issues it never receives its goods.', confirm: 'Issue order', done: 'Purchase order issued.' },
  record_delivery: { title: 'Record delivery', text: "Creates the goods receipt; the receiving store inspects and posts it.", confirm: 'Record delivery', done: 'Delivery recorded: waiting for inspection.' },
};

export const InvPurchaseRequestsView: React.FC<ViewProps> = ({ data, loading, initialFilter, onChanged, notify }) => {
  const { format: money } = useCurrency();
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'open');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ act: PrAct; id: string } | null>(null);
  const prs = useMemo(() => data.purchaseRequests || [], [data.purchaseRequests]);
  const OPEN = ['Draft', 'Pending approval', 'Approved', 'PO issued', 'Receiving'];
  const test: Record<string, (s: string) => boolean> = {
    open: (s) => OPEN.includes(s), 'Pending approval': (s) => s === 'Pending approval', Approved: (s) => s === 'Approved',
    'PO issued': (s) => s === 'PO issued' || s === 'Receiving', Closed: (s) => s === 'Closed', all: () => true,
  };
  const q = search.trim().toLowerCase();
  const filtered = prs.filter((p) => (test[pill] || test.all)(p.status) && (!q || `${p.number} ${p.supplier || ''} ${p.department} ${p.lines.map((l) => l.item).join(' ')}`.toLowerCase().includes(q)));
  const rows: HmsListRow[] = filtered.map((p) => ({
    key: p.id,
    title: `${p.number} · ${p.lines.map((l) => l.item).join(', ')}`,
    badge: <InvStatus status={p.status} />,
    sub: `${p.department} · ${p.supplier || 'no supplier'}`,
    metaLeft: when(p.createdAt),
    metaRight: money(Number(p.value)),
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I3): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const p = prs.find((x) => x.id === activeKey) || null;
  const next: PrAct[] = !p ? [] : p.status === 'Draft' ? ['submit'] : p.status === 'Pending approval' ? ['approve', 'reject']
    : p.status === 'Approved' ? ['issue_po'] : p.status === 'PO issued' ? ['record_delivery'] : [];

  return (
    <>
      <HmsMasterDetail
        layout="table" tableHeaders={{ title: 'Request · items', metaLeft: 'Raised', metaRight: 'Value', badge: 'Status' }}
        listId="inv-prs" title="Purchase requests" description="Every department's purchase requests; Procurement turns approved ones into orders."
        total={prs.length} rows={rows} search={search} onSearch={setSearch} searchPlaceholder="Search number, item, supplier or department"
        pills={[
          { key: 'open', label: 'Open', count: prs.filter((x) => OPEN.includes(x.status)).length },
          { key: 'Pending approval', label: 'To approve', count: prs.filter((x) => x.status === 'Pending approval').length, tone: 'amber' },
          { key: 'Approved', label: 'To order', count: prs.filter((x) => x.status === 'Approved').length },
          { key: 'PO issued', label: 'Ordered', count: prs.filter((x) => x.status === 'PO issued' || x.status === 'Receiving').length },
          { key: 'Closed', label: 'Closed', count: prs.filter((x) => x.status === 'Closed').length },
          { key: 'all', label: 'All', count: prs.length },
        ]}
        activePill={pill} onPill={setPill} selectedKey={activeKey} onSelect={setSelected} primaryLabel="next step"
        onPrimary={() => next[0] && p && setDialog({ act: next[0], id: p.id })} detailLabel="Purchase request"
        emptyText={loading ? 'Loading purchase requests…' : data.purchaseRequests ? 'Nothing matches this search or filter.' : 'Purchase requests could not be loaded.'}
        renderDetail={() =>
          !p ? <HmsEmpty>Select an item from the list to see its details.</HmsEmpty> : (
            <>
              <HmsDetailHeader icon={FileText} title={p.number} badge={<InvStatus status={p.status} />} subtitle={`${p.department} · ${p.supplier || 'no supplier'} · ${p.priority}`} />
              <HmsStatStrip items={[
                { label: 'Value', value: money(Number(p.value)), note: 'estimate' },
                { label: 'Raised by', value: p.requestedBy || '—', note: when(p.createdAt) },
                { label: 'Approved by', value: p.approvedBy || '—', note: p.approvedAt ? when(p.approvedAt) : undefined },
                { label: 'Order', value: p.poNumber || '—', note: p.grnNumber || undefined },
              ]} />
              <HmsDetailBody>
                <HmsSection title={`Lines (${p.lines.length})`}>
                  {p.lines.map((l, i, arr) => <HmsRow key={l.code + i} label={l.item} hint={`${l.code} · ${money(Number(l.unitCost))} each`} value={qty(l.quantity)} last={i === arr.length - 1} />)}
                </HmsSection>
                <HmsSection title="Notes"><HmsRow label="Notes" value={p.notes || '—'} last={!p.rejectionReason} />{p.rejectionReason && <HmsRow label="Rejected because" value={p.rejectionReason} last />}</HmsSection>
                {!p.supplier && <HmsNotice tone="amber">No supplier on the hospital list: Procurement must match or add one before ordering.</HmsNotice>}
              </HmsDetailBody>
              {next.length > 0 && (
                <HmsDetailFooter>
                  {next.map((a, i) => <HmsButton key={a} variant={PR_ACT[a].danger ? 'danger' : i === 0 ? 'primary' : 'secondary'} onClick={() => setDialog({ act: a, id: p.id })}>{PR_ACT[a].confirm}</HmsButton>)}
                </HmsDetailFooter>
              )}
            </>
          )
        }
      />
      {dialog && (
        <ReasonDialog title={PR_ACT[dialog.act].title} description={PR_ACT[dialog.act].text} confirm={PR_ACT[dialog.act].confirm} danger={PR_ACT[dialog.act].danger}
          label={PR_ACT[dialog.act].reason ? 'Reason' : 'Note (optional)'} required={!!PR_ACT[dialog.act].reason} onClose={() => setDialog(null)}
          onSubmit={(reason) => run(() => inventoryService.purchaseRequestAction(dialog.id, dialog.act, reason), () => { notify(PR_ACT[dialog.act].done); onChanged(); }, 'The server refused this step.')} />
      )}
    </>
  );
};

/* ------------------------------------------------------------------ purchase orders */

export const InvPurchaseOrdersView: React.FC<Omit<ViewProps, 'onChanged' | 'notify'>> = ({ data, loading, initialFilter }) => {
  const { format: money } = useCurrency();
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'open');
  const [selected, setSelected] = useState<string | null>(null);
  const pos = useMemo(() => data.purchaseOrders || [], [data.purchaseOrders]);
  const isOpen = (s: string) => s === 'ISSUED' || s === 'PARTIALLY_RECEIVED';
  const test: Record<string, (o: (typeof pos)[number]) => boolean> = {
    open: (o) => isOpen(o.status), overdue: (o) => o.overdue, COMPLETED: (o) => o.status === 'COMPLETED', all: () => true,
  };
  const q = search.trim().toLowerCase();
  const filtered = pos.filter((o) => (test[pill] || test.all)(o) && (!q || `${o.number} ${o.supplier} ${o.prNumber || ''} ${o.lines.map((l) => l.item).join(' ')}`.toLowerCase().includes(q)));
  const rows: HmsListRow[] = filtered.map((o) => ({
    key: o.id, title: `${o.number} · ${o.supplier}`,
    badge: o.overdue ? <InvTag tone="red">OVERDUE</InvTag> : <InvStatus status={o.status} />,
    sub: `${o.department} · ${o.lines.map((l) => l.item).join(', ')}`,
    metaLeft: `expected ${day(o.expected)}`, metaRight: money(Number(o.total)),
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I3): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const o = pos.find((x) => x.id === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Order · supplier', metaLeft: 'Expected', metaRight: 'Total', badge: 'Status' }}
        listId="inv-pos" title="Purchase orders" description="Orders issued by Procurement, and what has been received against them."
      total={pos.length} rows={rows} search={search} onSearch={setSearch} searchPlaceholder="Search order, supplier or item"
      pills={[
        { key: 'open', label: 'Open', count: pos.filter((x) => isOpen(x.status)).length },
        { key: 'overdue', label: 'Overdue', count: pos.filter((x) => x.overdue).length, tone: 'red' },
        { key: 'COMPLETED', label: 'Completed', count: pos.filter((x) => x.status === 'COMPLETED').length },
        { key: 'all', label: 'All', count: pos.length },
      ]}
      activePill={pill} onPill={setPill} selectedKey={activeKey} onSelect={setSelected} primaryLabel="view order" detailLabel="Purchase order"
      emptyText={loading ? 'Loading orders…' : data.purchaseOrders ? 'No orders match this filter.' : 'Orders could not be loaded.'}
      renderDetail={() =>
        !o ? <HmsEmpty>Select an item from the list to see its details.</HmsEmpty> : (
          <>
            <HmsDetailHeader icon={ShoppingCart} title={o.number} badge={o.overdue ? <InvTag tone="red">OVERDUE</InvTag> : <InvStatus status={o.status} />} subtitle={`${o.supplier} · ${o.department}${o.prNumber ? ` · ${o.prNumber}` : ''}`} />
            <HmsStatStrip items={[
              { label: 'Total', value: money(Number(o.total)) },
              { label: 'Issued by', value: o.issuedBy || '—', note: when(o.issuedAt) },
              { label: 'Expected', value: day(o.expected), tone: o.overdue ? 'red' : 'default' },
              { label: 'Receipts', value: o.receipts.length ? o.receipts.join(', ') : '—' },
            ]} />
            <HmsDetailBody>
              <HmsSection title={`Lines (${o.lines.length})`}>
                {o.lines.map((l, i, arr) => <HmsRow key={l.item + i} label={l.item} hint={`${money(Number(l.price))} agreed`} value={`${qty(l.received)} / ${qty(l.ordered)}`} last={i === arr.length - 1} />)}
              </HmsSection>
            </HmsDetailBody>
          </>
        )
      }
    />
  );
};

/* ------------------------------------------------------------------ goods receipts */

const CHECKS: [string, string][] = [['quantity', 'Quantity matches the delivery note'], ['expiry', 'Expiry dates checked'], ['packaging', 'Packaging and seals intact'], ['documents', 'Invoice and documents present']];

export const InspectDialog: React.FC<{ grn: InvGoodsReceipt; onClose: () => void; onDone: () => void }> = ({ grn, onClose, onDone }) => {
  const list = grn.coldChain ? [...CHECKS, ['cold_chain', 'Cold chain kept (2–8 °C)'] as [string, string]] : CHECKS;
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const all = list.every(([k]) => checks[k]);
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await inventoryService.postGoodsReceipt(grn.id, Object.fromEntries(list.map(([k]) => [k, !!checks[k]])));
      onDone();
      onClose();
    } catch (e) {
      setError(serverMessage(e, 'The receipt could not be posted.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <HmsModal title={`Inspect and post ${grn.number}`} description={`The stock enters ${grn.location}${grn.controlled ? ' (controlled drugs: the Pharmacy Vault, by Pharmacy staff only)' : ''}. If any check fails, don't post: quarantine or return the delivery.`}
      onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={PackageCheck} onClick={() => void submit()} disabled={busy || !all}>{busy ? 'Posting…' : 'Post receipt'}</HmsButton></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {list.map(([k, label]) => (
          <button key={k} type="button" role="checkbox" aria-checked={!!checks[k]} onClick={() => setChecks({ ...checks, [k]: !checks[k] })}
            style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', borderRadius: '10px', border: `1px solid ${checks[k] ? '#BBF7D0' : '#E5E7EB'}`, background: checks[k] ? '#F0FDF4' : '#fff', fontSize: '14px', textAlign: 'left', cursor: 'pointer' }}>
            <span aria-hidden style={{ width: '18px', height: '18px', borderRadius: '4px', border: '1.5px solid #94A3B8', background: checks[k] ? '#16A34A' : '#fff', color: '#fff', fontSize: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{checks[k] ? '✓' : ''}</span>
            {label}
          </button>
        ))}
        {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>{error}</div>}
      </div>
    </HmsModal>
  );
};

export const InvGoodsReceiptsView: React.FC<ViewProps> = ({ data, loading, initialFilter, onChanged, notify }) => {
  const { format: money } = useCurrency();
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'Pending QC');
  const [selected, setSelected] = useState<string | null>(null);
  const [inspect, setInspect] = useState<InvGoodsReceipt | null>(null);
  const grns = useMemo(() => data.goodsReceipts || [], [data.goodsReceipts]);
  const q = search.trim().toLowerCase();
  const filtered = grns.filter((g) => (pill === 'all' || g.status === pill) && (!q || `${g.number} ${g.supplier} ${g.invoice} ${g.poNumber || ''} ${g.lines.map((l) => l.item).join(' ')}`.toLowerCase().includes(q)));
  const rows: HmsListRow[] = filtered.map((g) => ({
    key: g.id, title: `${g.number} · ${g.supplier}`,
    badge: <InvStatus status={g.status} label={g.status === 'Pending QC' ? 'TO INSPECT' : g.status} />,
    sub: `${g.location} · ${g.poNumber || g.exception || 'no order'}${g.controlled ? ' · controlled' : ''}`,
    metaLeft: when(g.receivedAt), metaRight: money(Number(g.value)),
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I3): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const g = grns.find((x) => x.id === activeKey) || null;
  return (
    <>
      <HmsMasterDetail
        layout="table" tableHeaders={{ title: 'Receipt · supplier', metaLeft: 'Received', metaRight: 'Value', badge: 'Status' }}
        listId="inv-grns" title="Goods receipts" description="Deliveries recorded by Stores: inspect at the receiving store, then post (batches and stock created)."
        total={grns.length} rows={rows} search={search} onSearch={setSearch} searchPlaceholder="Search receipt, supplier, invoice or item"
        pills={[
          { key: 'Pending QC', label: 'To inspect', count: grns.filter((x) => x.status === 'Pending QC').length, tone: 'amber' },
          { key: 'Posted', label: 'Posted', count: grns.filter((x) => x.status === 'Posted').length },
          { key: 'all', label: 'All', count: grns.length },
        ]}
        activePill={pill} onPill={setPill} selectedKey={activeKey} onSelect={setSelected} primaryLabel="inspect"
        onPrimary={(k) => { const x = grns.find((y) => y.id === k); if (x?.status === 'Pending QC') setInspect(x); }} detailLabel="Goods receipt"
        emptyText={loading ? 'Loading receipts…' : data.goodsReceipts ? 'No receipts match this filter.' : 'Receipts could not be loaded.'}
        renderDetail={() =>
          !g ? <HmsEmpty>Select an item from the list to see its details.</HmsEmpty> : (
            <>
              <HmsDetailHeader icon={PackageCheck} title={g.number} badge={<InvStatus status={g.status} />} subtitle={`${g.supplier} · invoice ${g.invoice} · into ${locName(data.locations, g.location)}`} />
              <HmsStatStrip items={[
                { label: 'Value', value: money(Number(g.value)) },
                { label: 'Order', value: g.poNumber || (g.exception ? `Emergency ${g.exception}` : '—') },
                { label: 'Recorded by', value: g.receivedBy || '—', note: when(g.receivedAt) },
                { label: 'Posted', value: g.postedAt ? when(g.postedAt) : '—' },
              ]} />
              <HmsDetailBody>
                <HmsSection title={`Lines (${g.lines.length})`}>
                  {g.lines.map((l, i, arr) => <HmsRow key={l.code + l.batch} label={`${l.item}${l.controlled ? ' · controlled' : ''}`} hint={`Batch ${l.batch} · expires ${day(l.expiry)} · ${money(Number(l.unitCost))} each`} value={qty(l.quantity)} last={i === arr.length - 1} />)}
                </HmsSection>
                {g.status === 'Posted' && (
                  <HmsSection title="Inspection">
                    {Object.keys(g.inspection).length ? Object.entries(g.inspection).map(([k, v], i, arr) => <HmsRow key={k} label={k.replace(/_/g, ' ')} value={v ? 'Passed' : 'Failed'} last={i === arr.length - 1} />) : <HmsRow label="Recorded before inspections were required" last />}
                  </HmsSection>
                )}
                {g.status === 'Pending QC' && <HmsNotice tone="blue">Someone with rights at {g.location} inspects and posts it — not the person who issued the order or made the emergency purchase.</HmsNotice>}
              </HmsDetailBody>
              {g.status === 'Pending QC' && <HmsDetailFooter><HmsButton variant="primary" icon={PackageCheck} block onClick={() => setInspect(g)}>Inspect and post</HmsButton></HmsDetailFooter>}
            </>
          )
        }
      />
      {inspect && <InspectDialog grn={inspect} onClose={() => setInspect(null)} onDone={() => { notify('Receipt posted: stock is in the ledger.'); onChanged(); }} />}
    </>
  );
};
