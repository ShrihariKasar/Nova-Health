// Masters: items (the one hospital list), suppliers (the one list, M4), locations.
import React, { useMemo, useState } from 'react';
import { Building2, MapPin, Package } from 'lucide-react';
import {
  HmsMasterDetail, HmsListRow, HmsBadge, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsSection, HmsRow, HmsEmpty, HmsNotice,
  HmsButton, HmsField, HmsModal, INPUT, resolveActiveKey,
} from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { pickedKey } from '../invRules';
import { inventoryService } from '../../../services/inventoryService';
import type { InvItem } from '../../../services/inventoryService';
import type { InventoryData } from '../useInventoryData';
import { ReasonDialog, InvTag } from '../invUi';
import { TYPE_LABEL, pretty, qty, run } from '../invFormat';

type Notify = (m: string, t?: 'success' | 'error') => void;

/* ------------------------------------------------------------------ items */

/** Inventory Manager: brand, maker, generic and strength of one item. */
const ItemEditDialog: React.FC<{ item: InvItem; onClose: () => void; onDone: () => void }> = ({ item, onClose, onDone }) => {
  const [f, setF] = useState({ brand: item.brand, manufacturer: item.manufacturer, generic_name: item.generic, strength: item.strength });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await run(() => inventoryService.editItem(item.id, f), onDone, 'The item could not be saved.');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The item could not be saved.');
    } finally {
      setBusy(false);
    }
  };
  const field = (k: keyof typeof f, label: string, hint?: string) => (
    <HmsField label={label} htmlFor={`it-${k}`} hint={hint}>
      <input id={`it-${k}`} style={INPUT} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </HmsField>
  );
  return (
    <HmsModal title={`Details · ${item.name}`} description="What the doctor sees when prescribing. Stock, price and controls do not change here." onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</HmsButton></>}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
        {field('generic_name', 'Generic name', 'e.g. Paracetamol')}
        {field('strength', 'Strength', 'e.g. 650 mg; the doctor can prescribe by generic + strength')}
        {field('brand', 'Brand', 'e.g. Dolo 650')}
        {field('manufacturer', 'Manufacturer', 'e.g. Micro Labs')}
      </div>
      {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px', marginTop: '10px' }}>{error}</div>}
    </HmsModal>
  );
};

const FORMS = ['TABLET', 'CAPSULE', 'SYRUP', 'INJECTION', 'IV_FLUID', 'OINTMENT', 'INHALER', 'DROPS', 'OTHER'];

/** Inventory Manager: a new medicine (13 Nov 2026). No stock: it arrives through a goods receipt. */
const NewItemDialog: React.FC<{ onClose: () => void; onDone: (name: string, code: string) => void }> = ({ onClose, onDone }) => {
  const [f, setF] = useState({ name: '', generic_name: '', strength: '', category: '', brand: '', manufacturer: '', mrp: '', schedule: '', cold_chain: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ok = !!f.category && !!f.schedule && f.name.trim().length >= 3 && f.generic_name.trim().length >= 3 && Number(f.mrp) > 0;
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      let code = '';
      await run(async () => { code = (await inventoryService.createItem(f)).code; }, () => onDone(f.name.trim(), code), 'The medicine could not be added.');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The medicine could not be added.');
    } finally {
      setBusy(false);
    }
  };
  const field = (k: 'name' | 'generic_name' | 'strength' | 'brand' | 'manufacturer' | 'mrp', label: string, hint?: string, required?: boolean) => (
    <HmsField label={label} htmlFor={`ni-${k}`} hint={hint} required={required}>
      <input id={`ni-${k}`} style={INPUT} inputMode={k === 'mrp' ? 'decimal' : undefined} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </HmsField>
  );
  return (
    <HmsModal title="New medicine" description="Added with no stock: stock arrives through a goods receipt. Refused if the same medicine is already listed. Controlled drugs are added by the Pharmacy." onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" onClick={() => void save()} disabled={busy || !ok}>{busy ? 'Adding…' : 'Add medicine'}</HmsButton></>}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
        {field('name', 'Name on the pack', 'e.g. Dolo 650 tablet', true)}
        {field('generic_name', 'Generic name', 'e.g. Paracetamol', true)}
        {field('strength', 'Strength', 'e.g. 650 mg')}
        <HmsField label="Form" htmlFor="ni-category">
          <select id="ni-category" style={INPUT} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            <option value="">Choose…</option>
            {FORMS.map((c) => <option key={c} value={c}>{pretty(c)}</option>)}
          </select>
        </HmsField>
        {field('brand', 'Brand', 'e.g. Dolo')}
        {field('manufacturer', 'Manufacturer', 'e.g. Micro Labs')}
        {field('mrp', 'MRP per unit (₹)', 'As printed on the pack; it becomes the selling price', true)}
        <HmsField label="Schedule" htmlFor="ni-schedule">
          <select id="ni-schedule" style={INPUT} value={f.schedule} onChange={(e) => setF({ ...f, schedule: e.target.value })}>
            <option value="">Choose…</option>
            {['H', 'H1', 'G', 'OTC'].map((s) => <option key={s} value={s}>{s === 'OTC' ? 'OTC (no prescription)' : `Schedule ${s}`}</option>)}
          </select>
        </HmsField>
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '12px', fontSize: '14px' }}>
        <input type="checkbox" checked={f.cold_chain} onChange={(e) => setF({ ...f, cold_chain: e.target.checked })} /> Cold chain (kept refrigerated)
      </label>
      {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px', marginTop: '10px' }}>{error}</div>}
    </HmsModal>
  );
};

export const InvItemsView: React.FC<{ data: InventoryData; loading: boolean; canManage?: boolean; onChanged?: () => void; notify?: Notify }> = ({ data, loading, canManage, onChanged, notify }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('all');
  const [adding, setAdding] = useState(false);
  const [dialog, setDialog] = useState<'edit' | 'merge' | null>(null);
  const [into, setInto] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const items = useMemo(() => data.items || [], [data.items]);
  const types = Array.from(new Set(items.map((i) => i.type)));
  const q = search.trim().toLowerCase();
  const filtered = items.filter((i) => (pill === 'all' || i.type === pill || (pill === 'nosupplier' && !i.supplier) || (pill === 'dupes' && i.possibleDuplicate))
    && (!q || `${i.name} ${i.code} ${i.generic} ${i.brand} ${i.manufacturer}`.toLowerCase().includes(q)));
  const rows: HmsListRow[] = filtered.map((i) => ({
    key: i.id, title: i.name,
    badge: i.mergedInto ? <InvTag tone="gray">MERGED</InvTag> : i.possibleDuplicate ? <InvTag tone="amber">DUPLICATE?</InvTag> : <HmsBadge tone={i.type === 'MEDICINE' ? 'blue' : 'gray'}>{TYPE_LABEL[i.type] || i.type}</HmsBadge>,
    sub: <><span style={{ fontFamily: 'monospace' }}>{i.code}</span>{i.generic ? ` · ${i.generic}` : ''}{i.brand ? ` · ${i.brand}` : ''}{i.manufacturer ? ` · ${i.manufacturer}` : ''}</>,
    metaLeft: i.supplier || 'no supplier', metaRight: [i.controlled ? 'controlled' : '', i.coldChain ? 'cold chain' : '', i.billable ? '' : 'not billed'].filter(Boolean).join(' · '),
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I3): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const i = items.find((x) => x.id === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Item', metaLeft: 'Supplier', metaRight: 'Flags', badge: 'Type' }}
        listId="inv-items" title="Items" description="The one hospital item list: medicines and lab items. Prices stay in Billing."
      total={items.length} rows={rows} search={search} onSearch={setSearch} searchPlaceholder="Search name, code or generic"
      headerAction={canManage ? <>
        <HmsButton variant="primary" onClick={() => setAdding(true)}>New medicine</HmsButton>
        {adding && <NewItemDialog onClose={() => setAdding(false)} onDone={(name, code) => { notify?.(`${name} added (${code}).`); onChanged?.(); }} />}
      </> : undefined}
      pills={[{ key: 'all', label: 'All', count: items.length }, ...types.map((t) => ({ key: t, label: TYPE_LABEL[t] || t, count: items.filter((x) => x.type === t).length })),
        { key: 'nosupplier', label: 'No supplier', count: items.filter((x) => !x.supplier).length, tone: 'amber' as const },
        { key: 'dupes', label: 'Possible duplicates', count: items.filter((x) => x.possibleDuplicate).length, tone: 'amber' as const }]}
      activePill={pill} onPill={setPill} selectedKey={activeKey} onSelect={setSelected} primaryLabel="view item" detailLabel="Item"
      emptyText={loading ? 'Loading items…' : 'Nothing matches this search or filter.'}
      renderDetail={() =>
        !i ? <HmsEmpty>Select an item from the list to see its details.</HmsEmpty> : (
          <>
            <HmsDetailHeader icon={Package} title={i.name} badge={<HmsBadge tone={i.active ? 'green' : 'gray'}>{i.active ? 'ACTIVE' : 'INACTIVE'}</HmsBadge>} subtitle={<><span style={{ fontFamily: 'monospace' }}>{i.code}</span> · {TYPE_LABEL[i.type] || i.type}</>} />
            <HmsStatStrip items={[
              { label: 'Unit', value: i.unit.toLowerCase() }, { label: 'On hand', value: qty(i.total) },
              { label: 'Reorder level', value: i.reorderLevel ? qty(i.reorderLevel) : '—' }, { label: 'Schedule', value: i.schedule || '—' },
            ]} />
            <HmsDetailBody>
              <HmsSection title="Controls">
                <HmsRow label="Controlled drug" value={i.controlled ? 'Yes — Pharmacy Vault, witness, register' : 'No'} />
                <HmsRow label="Cold chain" value={i.coldChain ? 'Yes' : 'No'} />
                <HmsRow label="Billable to a patient" value={i.billable ? 'Yes (price in Billing)' : 'No'} last />
              </HmsSection>
              <HmsSection title="Medicine" right={canManage && i.active ? <span style={{ display: 'inline-flex', gap: '6px' }}>
                <HmsButton size="sm" onClick={() => setDialog('edit')}>Edit details</HmsButton>
                {!i.controlled && <HmsButton size="sm" onClick={() => { setInto(''); setDialog('merge'); }}>Merge into…</HmsButton>}
              </span> : undefined}>
                <HmsRow label="Generic name" value={i.generic || '—'} />
                <HmsRow label="Strength · form" value={`${i.strength || '—'} · ${(i.category || '—').toLowerCase()}`} />
                <HmsRow label="Brand" value={i.brand || '—'} />
                <HmsRow label="Manufacturer" value={i.manufacturer || '—'} last />
              </HmsSection>
              {i.mergedInto && <HmsNotice tone="blue">Merged into {i.mergedInto}: its stock and history moved there. Kept for the record.</HmsNotice>}
              {i.possibleDuplicate && !i.mergedInto && <HmsNotice tone="amber">Another item has the same name (or generic, strength and form). If it is the same medicine, merge one into the other.</HmsNotice>}
              <HmsSection title="Supplier"><HmsRow label="Usual supplier" value={i.supplier || '—'} last /></HmsSection>
              {!i.supplier && <HmsNotice tone="amber">No supplier on the hospital list: it can't be ordered until Procurement matches or adds one (Suppliers).</HmsNotice>}
            </HmsDetailBody>
            {dialog === 'edit' && <ItemEditDialog item={i} onClose={() => setDialog(null)} onDone={() => { notify?.(`${i.name} saved.`); onChanged?.(); }} />}
            {dialog === 'merge' && (
              <ReasonDialog title={`Merge ${i.name} (${i.code})`} confirm="Merge" danger
                description="Moves this item's batches, stock, ledger, orders and dispensing to the item you keep, then retires this one (kept for the record, never deleted). The kept item's price applies. Controlled drugs cannot be merged here."
                onClose={() => setDialog(null)}
                onSubmit={async (reason) => {
                  if (!into) throw new Error('Choose the item to keep.');
                  await run(() => inventoryService.mergeItem(i.id, into, reason), () => { notify?.(`${i.name} merged.`); onChanged?.(); }, 'The items could not be merged.');
                }}>
                <HmsField label="Keep this item" required htmlFor="inv-merge-into" hint="The same medicine: same generic name (or name), form and strength">
                  <select id="inv-merge-into" style={INPUT} value={into} onChange={(e) => setInto(e.target.value)}>
                    <option value="">Choose…</option>
                    {items.filter((x) => x.id !== i.id && x.active && !x.controlled && x.type === i.type
                      && ((x.generic && x.generic.toLowerCase() === i.generic.toLowerCase()) || x.name.toLowerCase() === i.name.toLowerCase()))
                      .map((x) => <option key={x.id} value={x.id}>{x.name} · {x.code}{x.brand ? ` · ${x.brand}` : ''} · {qty(x.total)} on hand</option>)}
                  </select>
                </HmsField>
              </ReasonDialog>
            )}
          </>
        )
      }
    />
  );
};

/* ------------------------------------------------------------------ suppliers */

export const InvSuppliersView: React.FC<{ data: InventoryData; loading: boolean; onChanged: () => void; notify: Notify }> = ({ data, loading, onChanged, notify }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [resolve, setResolve] = useState<string | null>(null);
  const [target, setTarget] = useState('');
  const sups = useMemo(() => data.suppliers || [], [data.suppliers]);
  const lab = data.unmatched?.labSupplierNames || [];
  const q = search.trim().toLowerCase();
  const supRows = sups.filter((s) => (pill === 'all' || (pill === 'novendor' && !s.vendor)) && (!q || `${s.name} ${s.code}`.toLowerCase().includes(q)))
    .map((s): HmsListRow => ({ key: `s:${s.id}`, title: s.name, badge: s.vendor ? <InvTag tone="green">LINKED</InvTag> : <InvTag tone="amber">NO VENDOR</InvTag>,
      sub: <><span style={{ fontFamily: 'monospace' }}>{s.code}</span> · {s.status}</>, metaLeft: s.phone || '—', metaRight: `${s.leadDays} days lead time` }));
  const labRows = lab.filter((l) => (pill === 'all' || pill === 'lab') && (!q || l.name.toLowerCase().includes(q)))
    .map((l): HmsListRow => ({ key: `l:${l.name}`, title: l.name, badge: <InvTag tone="red">UNMATCHED</InvTag>, sub: 'Lab supplier name (not on the hospital list)', metaLeft: l.items.join(', ') }));
  const rows = [...labRows, ...supRows];
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I3): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const s = activeKey?.startsWith('s:') ? sups.find((x) => `s:${x.id}` === activeKey) || null : null;
  const l = activeKey?.startsWith('l:') ? lab.find((x) => `l:${x.name}` === activeKey) || null : null;
  return (
    <>
      <HmsMasterDetail
        layout="table" tableHeaders={{ title: 'Supplier', metaLeft: 'Phone', metaRight: 'Lead time', badge: 'Vendor link' }}
        listId="inv-suppliers" title="Suppliers" description="One supplier list for every department, linked to Accounts' vendor records. Unmatched names are resolved by a person, never invented."
        total={sups.length + lab.length} rows={rows} search={search} onSearch={setSearch} searchPlaceholder="Search supplier name or code"
        pills={[{ key: 'all', label: 'All', count: sups.length + lab.length }, { key: 'lab', label: 'Unmatched Lab names', count: lab.length, tone: 'red' },
          { key: 'novendor', label: 'No Accounts vendor', count: sups.filter((x) => !x.vendor).length, tone: 'amber' }]}
        activePill={pill} onPill={setPill} selectedKey={activeKey} onSelect={setSelected} primaryLabel="view supplier" detailLabel="Supplier"
        emptyText={loading ? 'Loading suppliers…' : 'Nothing matches this search or filter.'}
        renderDetail={() =>
          s ? (
            <>
              <HmsDetailHeader icon={Building2} title={s.name} badge={s.vendor ? <InvTag tone="green">LINKED</InvTag> : <InvTag tone="amber">NO VENDOR</InvTag>} subtitle={s.code} />
              <HmsStatStrip items={[{ label: 'Lead time', value: `${s.leadDays} days` }, { label: 'Payment terms', value: `${s.terms} days` }, { label: 'Status', value: s.status }]} />
              <HmsDetailBody>
                <HmsSection title="Contact"><HmsRow label="Phone" value={s.phone || '—'} /><HmsRow label="Email" value={s.email || '—'} last /></HmsSection>
                {!s.vendor && <HmsNotice tone="amber">Not linked to an Accounts vendor record yet: Procurement or a Hospital Admin links it, so vendor bills match.</HmsNotice>}
              </HmsDetailBody>
            </>
          ) : l ? (
            <>
              <HmsDetailHeader icon={Building2} title={l.name} badge={<InvTag tone="red">UNMATCHED</InvTag>} subtitle="Lab supplier name" />
              <HmsDetailBody>
                <HmsSection title={`Lab items using it (${l.items.length})`}>{l.items.map((n, i, arr) => <HmsRow key={n} label={n} last={i === arr.length - 1} />)}</HmsSection>
                <HmsNotice tone="amber">These items can't be ordered until this name points at a supplier on the hospital list.</HmsNotice>
                <div><HmsButton variant="primary" onClick={() => { setTarget(sups.length === 1 ? sups[0].id : ''); setResolve(l.name); }} disabled={!sups.length}>Match to a supplier</HmsButton></div>
              </HmsDetailBody>
            </>
          ) : <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>
        }
      />
      {resolve && (
        <ReasonDialog title={`Match "${resolve}"`} description="Every Lab item with this supplier name will use the hospital supplier you choose (Procurement or a Hospital Admin)." label="Note (optional)" required={false} confirm="Match"
          onClose={() => setResolve(null)}
          onSubmit={() => run(() => inventoryService.resolveLabSupplier(resolve, target), () => { notify(`"${resolve}" matched.`); onChanged(); }, 'The supplier could not be matched.')}>
          <HmsField label="Hospital supplier" required htmlFor="sup-target">
            <select id="sup-target" style={INPUT} value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Choose…</option>
              {sups.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.code})</option>)}
            </select>
          </HmsField>
        </ReasonDialog>
      )}
    </>
  );
};

/* ------------------------------------------------------------------ locations */

export const InvLocationsView: React.FC<{ data: InventoryData; loading: boolean }> = ({ data, loading }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const locs = useMemo(() => data.locations || [], [data.locations]);
  const value = data.reports?.valueByLocation || [];
  const types = Array.from(new Set(locs.map((x) => x.type)));
  const q = search.trim().toLowerCase();
  const filtered = locs.filter((x) => (pill === 'all' || x.type === pill) && (!q || `${x.name} ${x.code} ${x.department}`.toLowerCase().includes(q)));
  const rows: HmsListRow[] = filtered.map((x) => ({
    key: x.code, title: x.name, badge: x.restricted ? <InvTag tone="red">RESTRICTED</InvTag> : <InvTag tone={x.active ? 'green' : 'gray'}>{x.active ? 'OPEN' : 'CLOSED'}</InvTag>,
    sub: <><span style={{ fontFamily: 'monospace' }}>{x.code}</span> · {x.typeLabel} · {x.department}{x.provisional ? ' · provisional' : ''}</>,
    metaRight: `${qty(value.find((v) => v.location === x.code)?.units ?? 0)} units`,
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I3): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const loc = locs.find((x) => x.code === activeKey) || null;
  const v = value.find((x) => x.location === activeKey);
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Location', metaRight: 'Stock', badge: 'Status' }}
        listId="inv-locations" title="Locations" description="Real places stock is kept. Locations are closed, never deleted."
      total={locs.length} rows={rows} search={search} onSearch={setSearch} searchPlaceholder="Search location, code or department"
      pills={[{ key: 'all', label: 'All', count: locs.length }, ...types.map((t) => ({ key: t, label: pretty(t), count: locs.filter((x) => x.type === t).length }))]}
      activePill={pill} onPill={setPill} selectedKey={activeKey} onSelect={setSelected} primaryLabel="view location" detailLabel="Location"
      emptyText={loading ? 'Loading locations…' : 'Nothing matches this search or filter.'}
      renderDetail={() =>
        !loc ? <HmsEmpty>Select an item from the list to see its details.</HmsEmpty> : (
          <>
            <HmsDetailHeader icon={MapPin} title={loc.name} subtitle={`${loc.code} · ${loc.typeLabel}`} badge={loc.restricted ? <InvTag tone="red">RESTRICTED</InvTag> : undefined} />
            <HmsStatStrip items={[{ label: 'Department', value: loc.department }, { label: 'Units held', value: qty(v?.units ?? 0) }, { label: 'Status', value: loc.active ? 'Open' : 'Closed' }]} />
            <HmsDetailBody>
              <HmsSection title="Who moves stock here">
                <HmsRow label={loc.restricted ? 'Pharmacy staff only (pharmacists and the Pharmacy Admin). Inventory profiles see totals only.' : `${loc.department} staff, the Inventory Manager and store profiles.`} last />
              </HmsSection>
              {loc.provisional && <HmsNotice tone="amber">Provisional: proposed, waiting for the hospital to confirm it (plan §19.2, Q6). Not final hospital configuration.</HmsNotice>}
            </HmsDetailBody>
          </>
        )
      }
    />
  );
};
