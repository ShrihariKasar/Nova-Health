// Control: reports (value by location, use by department, ledger agreement) and settings (policy, budgets, reorder
// rules, profiles). Every policy value shows whether it is still provisional.
import React, { useMemo, useState } from 'react';
import { BarChart3, Settings2 } from 'lucide-react';
import {
  PANEL, HmsMasterDetail, HmsListRow, HmsBadge, HmsDetailHeader, HmsDetailBody, HmsSection, HmsRow, HmsEmpty, HmsNotice,
  HmsButton, HmsField, INPUT, resolveActiveKey,
} from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { pickedKey } from '../invRules';
import { useCurrency } from '../../../config/currency';
import { inventoryService } from '../../../services/inventoryService';
import type { InventoryData } from '../useInventoryData';
import { NumberInput, ReasonDialog, InvTag } from '../invUi';
import { locName, pretty, qty, run, when } from '../invFormat';

type Notify = (m: string, t?: 'success' | 'error') => void;

/* ------------------------------------------------------------------ reports */

export const InvReportsView: React.FC<{ data: InventoryData; loading: boolean }> = ({ data, loading }) => {
  const { format: money } = useCurrency();
  const r = data.reports;
  const unavailable = loading ? 'Loading…' : 'Unavailable';
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px', alignItems: 'start' }}>
      <div style={{ ...PANEL, padding: '18px 20px' }}>
        <HmsSection title="Stock value by location" right={<BarChart3 size={16} color="#64748B" />}>
          {!r ? <HmsRow label={unavailable} last /> : r.valueByLocation.map((v, i, arr) => (
            <HmsRow key={v.location} label={locName(data.locations, v.location)} hint={`${qty(v.units)} units`} value={money(Number(v.value))} last={i === arr.length - 1} />
          ))}
          {r && r.valueByLocation.length > 0 && (
            <HmsRow label={<strong>Total</strong>} value={<strong>{money(r.valueByLocation.reduce((s, v) => s + Number(v.value), 0))}</strong>} last />
          )}
        </HmsSection>
      </div>
      <div style={{ ...PANEL, padding: '18px 20px' }}>
        <HmsSection title="Use by department (last 30 days)">
          {!r ? <HmsRow label={unavailable} last /> : r.useByDepartment30d.length === 0 ? <HmsRow label="No stock issued or used in the last 30 days" last /> : r.useByDepartment30d.map((u, i, arr) => (
            <HmsRow key={`${u.department}-${u.type}`} label={`${u.department} · ${pretty(u.type)}`} hint={`${u.movements} movement${u.movements === 1 ? '' : 's'}`} value={`${qty(u.units)} units`} last={i === arr.length - 1} />
          ))}
        </HmsSection>
      </div>
      <div style={{ ...PANEL, padding: '18px 20px', gridColumn: '1 / -1' }}>
        <HmsSection title="Ledger agreement (balance = opening + movements, batch total = its balances)">
          {!r ? <HmsRow label={unavailable} last /> : r.ledgerAgreement.ok ? (
            <HmsRow label={`All ${r.ledgerAgreement.balances} balances agree`} value={<InvTag tone="green">OK</InvTag>} last />
          ) : r.ledgerAgreement.problems.map((p, i, arr) => <HmsRow key={p} label={p} value={<InvTag tone="red">CHECK</InvTag>} last={i === arr.length - 1} />)}
        </HmsSection>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ settings */

const showValue = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return '— (not set)';
  if (typeof v === 'boolean') return v ? 'On' : 'Off';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};

type Dialog = { kind: 'budget' } | { kind: 'rule' } | null;

export const InvSettingsView: React.FC<{ data: InventoryData; loading: boolean; onChanged: () => void; notify: Notify }> = ({ data, loading, onChanged, notify }) => {
  const { format: money } = useCurrency();
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('policy');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [form, setForm] = useState({ department: '', period: new Date().toISOString().slice(0, 7), amount: '', item: '', location: '', min: '', max: '' });

  const settings = useMemo(() => data.settings || [], [data.settings]);
  const budgets = useMemo(() => data.budgets || [], [data.budgets]);
  const rules = useMemo(() => data.reorderRules || [], [data.reorderRules]);
  const profiles = useMemo(() => (data.profiles || []).filter((p) => p.active), [data.profiles]);
  const q = search.trim().toLowerCase();
  const m = (s: string) => !q || s.toLowerCase().includes(q);
  const rows: HmsListRow[] = [
    ...(pill === 'policy' ? settings.filter((s) => m(`${s.key} ${s.description}`)).map((s) => ({
      key: `s:${s.key}`, title: pretty(s.key), badge: s.provisional ? <InvTag tone="amber">PROVISIONAL</InvTag> : <InvTag tone="green">SET</InvTag>,
      sub: s.description, metaLeft: showValue(s.value).slice(0, 80),
    })) : []),
    ...(pill === 'budgets' ? budgets.filter((b) => m(b.department)).map((b) => ({
      key: `b:${b.department}`, title: `${b.department} · ${b.period}`, badge: <HmsBadge tone={Number(b.committed) > Number(b.amount) ? 'red' : 'gray'}>{money(Number(b.amount))}</HmsBadge>,
      sub: `Committed ${money(Number(b.committed))}`, metaLeft: b.reason,
    })) : []),
    ...(pill === 'rules' ? rules.filter((r) => m(`${r.item} ${r.location}`)).map((r) => ({
      key: `r:${r.id}`, title: r.item, badge: <HmsBadge tone="gray">{r.location}</HmsBadge>, sub: `Min ${r.min} · max ${r.max}`,
    })) : []),
    ...(pill === 'profiles' ? profiles.filter((p) => m(`${p.user} ${p.profileLabel}`)).map((p) => ({
      key: `p:${p.id}`, title: p.user, badge: <HmsBadge tone="blue">{p.profileLabel}</HmsBadge>, sub: `${p.department || 'All stores'} · given by ${p.assignedBy}`, metaLeft: p.reason,
    })) : []),
  ];
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I3): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const setting = activeKey?.startsWith('s:') ? settings.find((s) => `s:${s.key}` === activeKey) : undefined;
  const budget = activeKey?.startsWith('b:') ? budgets.find((b) => `b:${b.department}` === activeKey) : undefined;
  const rule = activeKey?.startsWith('r:') ? rules.find((r) => `r:${r.id}` === activeKey) : undefined;
  const profile = activeKey?.startsWith('p:') ? profiles.find((p) => `p:${p.id}` === activeKey) : undefined;
  const departments = Array.from(new Set((data.locations || []).map((l) => l.department)));

  return (
    <>
      <HmsMasterDetail
        layout="table" tableHeaders={{ title: 'Setting', metaLeft: 'Value', badge: 'State' }}
        listId="inv-settings" title="Settings" description="Approval levels and time limits, budgets, reorder rules and who holds which Inventory profile."
        total={settings.length + budgets.length + rules.length + profiles.length} rows={rows} search={search} onSearch={setSearch} searchPlaceholder="Search"
        pills={[
          { key: 'policy', label: 'Policy', count: settings.length },
          { key: 'budgets', label: 'Budgets', count: budgets.length },
          { key: 'rules', label: 'Reorder rules', count: rules.length },
          { key: 'profiles', label: 'Profiles', count: profiles.length },
        ]}
        activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected} primaryLabel="view" detailLabel="Setting"
        headerAction={pill === 'budgets' ? <HmsButton variant="primary" onClick={() => setDialog({ kind: 'budget' })}>Set budget</HmsButton>
          : pill === 'rules' ? <HmsButton variant="primary" onClick={() => setDialog({ kind: 'rule' })}>Set rule</HmsButton> : undefined}
        emptyText={loading ? 'Loading settings…' : pill === 'profiles' ? 'Nobody holds an Inventory profile yet. A Hospital Admin gives them, with a reason.' : 'Nothing set here yet.'}
        renderDetail={() =>
          setting ? (
            <>
              <HmsDetailHeader icon={Settings2} title={pretty(setting.key)} badge={setting.provisional ? <InvTag tone="amber">PROVISIONAL</InvTag> : undefined} subtitle={setting.description} />
              <HmsDetailBody>
                <HmsSection title="Value">
                  {setting.value && typeof setting.value === 'object' && !Array.isArray(setting.value)
                    ? Object.entries(setting.value as Record<string, unknown>).map(([k, v], i, arr) => <HmsRow key={k} label={pretty(k)} value={showValue(v)} last={i === arr.length - 1} />)
                    : <HmsRow label="Value" value={showValue(setting.value)} last />}
                </HmsSection>
                {setting.provisional && <HmsNotice tone="amber">A proposed default, waiting for the hospital to confirm it (plan §19.2).</HmsNotice>}
              </HmsDetailBody>
            </>
          ) : budget ? (
            <>
              <HmsDetailHeader icon={Settings2} title={`${budget.department} budget · ${budget.period}`} subtitle={`Set by ${budget.setBy || '—'} · ${when(budget.setAt)}`} />
              <HmsDetailBody>
                <HmsSection title="Budget">
                  <HmsRow label="Amount" value={money(Number(budget.amount))} />
                  <HmsRow label="Committed this month" value={money(Number(budget.committed))} />
                  <HmsRow label="Left" value={money(Number(budget.amount) - Number(budget.committed))} />
                  <HmsRow label="Reason" value={budget.reason} last />
                </HmsSection>
                <HmsNotice tone="blue">A request over what is left needs the next approval level.</HmsNotice>
              </HmsDetailBody>
            </>
          ) : rule ? (
            <>
              <HmsDetailHeader icon={Settings2} title={rule.item} subtitle={locName(data.locations, rule.location)} />
              <HmsDetailBody><HmsSection title="Rule"><HmsRow label="Minimum" value={qty(rule.min)} /><HmsRow label="Top up to" value={qty(rule.max)} last /></HmsSection></HmsDetailBody>
            </>
          ) : profile ? (
            <>
              <HmsDetailHeader icon={Settings2} title={profile.user} badge={<HmsBadge tone="blue">{profile.profileLabel}</HmsBadge>} subtitle={profile.department || 'All stores'} />
              <HmsDetailBody>
                <HmsSection title="Profile"><HmsRow label="Given by" value={profile.assignedBy} hint={when(profile.assignedAt)} /><HmsRow label="Reason" value={profile.reason} last /></HmsSection>
                <HmsNotice tone="blue">Profiles are given and ended by a Hospital Admin, with a reason and an audit entry (through the Inventory profiles API; its screen in Staff & logins is still to come).</HmsNotice>
              </HmsDetailBody>
            </>
          ) : <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>
        }
      />
      {dialog?.kind === 'budget' && (
        <ReasonDialog title="Set a department budget" description="Only a Hospital Admin or the Inventory Department Admin sets budgets; the change is audited." confirm="Save budget" onClose={() => setDialog(null)}
          onSubmit={(reason) => run(() => inventoryService.setBudget(form.department, form.period, Number(form.amount), reason), () => { notify('Budget saved.'); onChanged(); }, 'The budget could not be saved.')}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
            <HmsField label="Department" required htmlFor="bg-dept"><select id="bg-dept" style={INPUT} value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}><option value="">Choose…</option>{departments.map((d) => <option key={d}>{d}</option>)}</select></HmsField>
            <HmsField label="Month" required htmlFor="bg-period"><input id="bg-period" type="month" style={INPUT} value={form.period} onChange={(e) => setForm({ ...form, period: e.target.value })} /></HmsField>
            <HmsField label="Amount" required htmlFor="bg-amount"><NumberInput id="bg-amount" value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} /></HmsField>
          </div>
        </ReasonDialog>
      )}
      {dialog?.kind === 'rule' && (
        <ReasonDialog title="Set a reorder rule" description="Below the minimum at this location, the store tops it up to the maximum (stock in transit counts). Inventory Manager or Department Admin." label="Note (optional)" required={false} confirm="Save rule" onClose={() => setDialog(null)}
          onSubmit={() => run(() => inventoryService.setReorderRule(form.item, form.location, Number(form.min), Number(form.max)), () => { notify('Reorder rule saved.'); onChanged(); }, 'The rule could not be saved.')}>
          <HmsField label="Item" required htmlFor="rr-item"><select id="rr-item" style={INPUT} value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })}><option value="">Choose an item…</option>{(data.items || []).map((i) => <option key={i.id} value={i.id}>{i.name} ({i.code})</option>)}</select></HmsField>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
            <HmsField label="Location" required htmlFor="rr-loc"><select id="rr-loc" style={INPUT} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })}><option value="">Choose a store…</option>{(data.locations || []).filter((l) => l.type !== 'TRANSIT').map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select></HmsField>
            <HmsField label="Minimum" required htmlFor="rr-min"><NumberInput id="rr-min" value={form.min} onChange={(v) => setForm({ ...form, min: v })} /></HmsField>
            <HmsField label="Top up to" required htmlFor="rr-max"><NumberInput id="rr-max" value={form.max} onChange={(v) => setForm({ ...form, max: v })} /></HmsField>
          </div>
        </ReasonDialog>
      )}
    </>
  );
};
