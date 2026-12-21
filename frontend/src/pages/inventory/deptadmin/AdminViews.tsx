// Inventory Department Admin sections (HMS bible 19.6): decide approvals, govern budgets and reorder rules, watch the
// department's performance, its team and its audit trail. Day-to-day operations stay in the Inventory workspace.
import React, { useState } from 'react';
import { Check, FileSearch, Gauge, ScrollText, ShieldCheck, Users, Wallet, X } from 'lucide-react';
import {
  HMS, PANEL, HmsBadge, HmsButton, HmsDetailBody, HmsDetailFooter, HmsDetailHeader, HmsEmpty, HmsMasterDetail, HmsNotice,
  HmsProgress, HmsRow, HmsSection, HmsStatStrip, resolveActiveKey,
} from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { pickedKey } from '../invRules';
import { InvTag } from '../invUi';
import type { HmsListRow, HmsTone } from '../../../components/hms';
import type { AdminData, Approval, ApprovalKind } from './useDeptAdminData';
import { KIND_LABEL } from './useDeptAdminData';
import { day, locName, qty, when } from '../invFormat';
import { DEPARTMENTS, inr } from '../procurement/procFormat';

export interface AdminActions {
  decide: (item: Approval, approve: boolean) => void;
  budget: (initial?: { department: string; amount: string }) => void;
  rule: (initial?: { itemId: string; location: string; min: number; max: number }) => void;
}

export interface AdminViewProps {
  data: AdminData;
  loading: boolean;
  initialFilter?: string;
  /** new look: the approval a desk row opened (its panel starts open) */
  initialSelected?: string;
  act: AdminActions;
  onNavigate: (tab: string, filter?: string) => void;
  notify?: (message: string, tone?: 'success' | 'error') => void;
}

const list = <T,>(v: T[] | null | undefined) => v || [];
const has = (q: string, ...parts: (string | null | undefined)[]) => !q || parts.join(' ').toLowerCase().includes(q);
const deptName = (code: string) => DEPARTMENTS.find(([c]) => c === code)?.[1] || code;
const KIND_TONE: Record<ApprovalKind, HmsTone> = { requisition: 'blue', purchase: 'amber', emergency: 'red', count: 'gray' };
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0);

/* ------------------------------------------------------------------ overview */

export const AdminOverviewView: React.FC<AdminViewProps> = ({ data, loading, onNavigate }) => {
  const s = data.sources;
  const kinds: ApprovalKind[] = ['requisition', 'purchase', 'emergency', 'count'];
  const ledger = s.reports?.ledgerAgreement;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {ledger && !ledger.ok && <HmsNotice tone="red" action={<HmsButton size="sm" onClick={() => onNavigate('performance')}>Open performance</HmsButton>}>The stock ledger disagrees with itself ({ledger.problems.length} problem{ledger.problems.length === 1 ? '' : 's'}). Ask the Stock Controller to investigate.</HmsNotice>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="Waiting for your decision" right={<HmsButton size="sm" onClick={() => onNavigate('approvals')}>Open</HmsButton>}>
            {data.approvals === null ? <HmsEmpty>{loading ? 'Loading…' : 'Unavailable'}</HmsEmpty>
              : kinds.map((k, i) => {
                const items = list(data.approvals).filter((a) => a.kind === k);
                return <HmsRow key={k} label={`${KIND_LABEL[k]}s`} hint={items.length ? `${inr(items.reduce((a, x) => a + x.value, 0))}${items.some((x) => x.overdue) ? ' · some overdue' : ''}` : 'None'}
                  value={<HmsBadge tone={items.length ? KIND_TONE[k] : 'green'}>{items.length ? String(items.length) : 'CLEAR'}</HmsBadge>} last={i === kinds.length - 1} />;
              })}
          </HmsSection>
        </div>
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="Stock value by location" right={<HmsButton size="sm" onClick={() => onNavigate('performance')}>Open</HmsButton>}>
            {!s.reports ? <HmsEmpty>{loading ? 'Loading…' : 'Unavailable'}</HmsEmpty>
              : s.reports.valueByLocation.map((v, i, all) => <HmsRow key={v.location} label={v.name} hint={`${qty(v.units)} units`} value={inr(v.value)} last={i === all.length - 1} />)}
          </HmsSection>
        </div>
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="Budgets this month" right={<HmsButton size="sm" onClick={() => onNavigate('budgets')}>Open</HmsButton>}>
            {!s.budgets ? <HmsEmpty>{loading ? 'Loading…' : 'Unavailable'}</HmsEmpty>
              : s.budgets.length === 0 ? <HmsEmpty>No budget set: approvals follow value only.</HmsEmpty>
                : s.budgets.slice(0, 5).map((b, i, all) => <HmsRow key={`${b.department}-${b.period}`} label={`${deptName(b.department)} · ${b.period}`}
                  hint={`${inr(b.committed)} of ${inr(b.amount)}`} value={<HmsBadge tone={pct(Number(b.committed), Number(b.amount)) >= 100 ? 'red' : 'green'}>{`${pct(Number(b.committed), Number(b.amount))}%`}</HmsBadge>} last={i === all.length - 1} />)}
          </HmsSection>
        </div>
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="Team activity, 30 days" right={<HmsButton size="sm" onClick={() => onNavigate('team')}>Open</HmsButton>}>
            {!s.team ? <HmsEmpty>{loading ? 'Loading…' : 'Unavailable'}</HmsEmpty>
              : s.team.slice(0, 6).map((m, i, all) => <HmsRow key={m.id} label={m.name} hint={m.roleLabel} value={`${m.actions30d} actions · ${m.movements30d} moves`} last={i === all.length - 1} />)}
          </HmsSection>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ approvals */

export const AdminApprovalsView: React.FC<AdminViewProps> = ({ data, loading, initialFilter, initialSelected, act }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter || 'all');
  const [selected, setSelected] = useState<string | null>(initialSelected || null);
  const q = search.trim().toLowerCase();
  const all = list(data.approvals);
  const sets: Record<string, Approval[]> = {
    all, requisition: all.filter((a) => a.kind === 'requisition'), purchase: all.filter((a) => a.kind === 'purchase'),
    emergency: all.filter((a) => a.kind === 'emergency'), count: all.filter((a) => a.kind === 'count'), finance: all.filter((a) => a.needsFinance),
  };
  const shown = (sets[pill] || all).filter((a) => has(q, a.number, a.title, a.sub, a.raisedBy, a.note));
  const rows: HmsListRow[] = shown.map((a) => ({
    key: a.key, title: `${a.number} · ${a.title}`, badge: a.overdue ? <InvTag tone="red">OVERDUE</InvTag> : <InvTag tone={KIND_TONE[a.kind]}>{KIND_LABEL[a.kind].toUpperCase()}</InvTag>,
    sub: a.sub, metaLeft: `${a.raisedBy || '—'} · ${when(a.raisedAt)}`, metaRight: inr(a.value),
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I7): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const a = shown.find((x) => x.key === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Document · what', metaLeft: 'Raised', metaRight: 'Value', badge: 'Status' }}
      listId="ida-approvals" title="Approvals" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="Everything waiting for a department decision, oldest first. Your level reaches ₹1,00,000; above it the Finance authority decides. You never decide what you raised."
      searchPlaceholder="Search number, location, item or person"
      pills={[{ key: 'all', label: 'All', count: all.length, tone: all.some((x) => x.overdue) ? 'red' : undefined }, { key: 'requisition', label: 'Requisitions', count: sets.requisition.length },
        { key: 'purchase', label: 'Purchases', count: sets.purchase.length }, { key: 'emergency', label: 'Emergency', count: sets.emergency.length, tone: sets.emergency.length ? 'amber' : undefined },
        { key: 'count', label: 'Counts', count: sets.count.length }, { key: 'finance', label: 'Needs Finance', count: sets.finance.length }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="approve" onPrimary={(k) => { const x = shown.find((y) => y.key === k); if (x) act.decide(x, true); }}
      detailLabel="Approval detail" emptyText={loading ? 'Loading…' : 'Nothing waits for a decision.'}
      renderDetail={() => {
        if (!a) return <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>;
        return (
          <>
            <HmsDetailHeader icon={FileSearch} title={a.number} badge={<InvTag tone={KIND_TONE[a.kind]}>{KIND_LABEL[a.kind].toUpperCase()}</InvTag>} subtitle={a.title} />
            <HmsStatStrip items={[
              { label: 'Value', value: inr(a.value) }, { label: 'Needs', value: a.levelLabel, tone: a.needsFinance ? 'amber' : 'default' },
              { label: 'Raised by', value: a.raisedBy || '—', note: when(a.raisedAt) }, { label: 'Status', value: a.overdue ? 'Overdue' : 'Waiting', tone: a.overdue ? 'red' : 'default' },
            ]} />
            <HmsDetailBody>
              {a.needsFinance && <HmsNotice tone="amber">Above the department level: the Finance authority decides this one.</HmsNotice>}
              <HmsSection title="What it is"><HmsRow label={a.sub} /><HmsRow label="Note" value={a.note || '—'} last /></HmsSection>
            </HmsDetailBody>
            <HmsDetailFooter>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', width: '100%' }}>
                <HmsButton variant="primary" block icon={Check} onClick={() => act.decide(a, true)}>Approve</HmsButton>
                <HmsButton variant="danger" block icon={X} onClick={() => act.decide(a, false)}>Reject</HmsButton>
              </div>
            </HmsDetailFooter>
          </>
        );
      }}
    />
  );
};

/* ------------------------------------------------------------------ budgets */

export const AdminBudgetsView: React.FC<AdminViewProps> = ({ data, loading, act }) => {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(data.sources.budgets);
  const key = (b: (typeof all)[number]) => `${b.department}-${b.period}`;
  const shown = all.filter((b) => has(q, b.department, deptName(b.department), b.period));
  const rows: HmsListRow[] = shown.map((b) => {
    const used = pct(Number(b.committed), Number(b.amount));
    return { key: key(b), title: `${deptName(b.department)} · ${b.period}`, badge: <InvTag tone={used >= 100 ? 'red' : used >= 80 ? 'amber' : 'green'}>{`${used}%`}</InvTag>,
      sub: `${inr(b.committed)} of ${inr(b.amount)}`, progress: { pct: used, doneLabel: 'Fully committed', tone: used >= 100 ? 'red' : 'blue' } };
  });
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I7): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const b = shown.find((x) => key(x) === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Department · month', badge: 'Used' }}
      listId="ida-budgets" title="Department budgets" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="What each department may commit in a month. Over budget, a request needs the next approval level."
      searchPlaceholder="Search department or month" selectedKey={activeKey} onSelect={setSelected}
      headerAction={<HmsButton variant="primary" icon={Wallet} onClick={() => act.budget()} title="Set a budget (Alt+N)" aria-keyshortcuts="Alt+N">Set</HmsButton>}
      primaryLabel="change" onPrimary={(k) => { const x = shown.find((y) => key(y) === k); if (x) act.budget({ department: x.department, amount: x.amount }); }}
      detailLabel="Budget detail" emptyText={loading ? 'Loading…' : 'No budget set yet.'}
      renderDetail={() => {
        if (!b) return <HmsEmpty>No budget is set. Without one, approvals follow value only.</HmsEmpty>;
        const left = Number(b.amount) - Number(b.committed);
        return (
          <>
            <HmsDetailHeader icon={Wallet} title={`${deptName(b.department)} · ${b.period}`} subtitle={`Set by ${b.setBy || '—'} · ${when(b.setAt)}`} />
            <HmsStatStrip items={[{ label: 'Budget', value: inr(b.amount) }, { label: 'Committed', value: inr(b.committed) },
              { label: 'Left', value: inr(left), tone: left < 0 ? 'red' : 'default' }, { label: 'Used', value: `${pct(Number(b.committed), Number(b.amount))}%` }]} />
            <HmsDetailBody>
              <HmsSection title="Use"><HmsProgress pct={pct(Number(b.committed), Number(b.amount))} doneLabel="Fully committed" label="Committed against the month's budget" /></HmsSection>
              <HmsSection title="Why this budget"><div style={{ fontSize: '14px', color: HMS.text }}>{b.reason || '—'}</div></HmsSection>
            </HmsDetailBody>
            <HmsDetailFooter><HmsButton block icon={Wallet} onClick={() => act.budget({ department: b.department, amount: b.amount })}>Change budget</HmsButton></HmsDetailFooter>
          </>
        );
      }}
    />
  );
};

/* ------------------------------------------------------------------ reorder rules */

export const AdminRulesView: React.FC<AdminViewProps> = ({ data, loading, act }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('alerts');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const rules = list(data.sources.reorderRules);
  const alerts = list(data.sources.reorderAlerts);
  const alertKey = (x: { itemId: string; location: string }) => `${x.itemId}-${x.location}`;
  const alerted = new Set(alerts.map(alertKey));
  const shownRules = rules.filter((r) => (pill === 'all' || alerted.has(alertKey(r))) && has(q, r.item, r.location));
  const rows: HmsListRow[] = shownRules.map((r) => {
    const al = alerts.find((x) => alertKey(x) === alertKey(r));
    return { key: r.id, title: r.item, badge: al ? <InvTag tone="red">{`BELOW MIN · ${al.onHand}`}</InvTag> : <InvTag tone="green">OK</InvTag>,
      sub: `${locName(data.sources.locations, r.location)} · min ${r.min} · max ${r.max}`, metaRight: al ? `suggest ${al.suggested}` : undefined };
  });
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I7): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const r = shownRules.find((x) => x.id === activeKey) || null;
  const al = r ? alerts.find((x) => alertKey(x) === alertKey(r)) : null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Item · location', metaRight: 'Suggested', badge: 'Status' }}
      listId="ida-rules" title="Reorder rules" total={rules.length} rows={rows} search={search} onSearch={setSearch}
      description="Minimum and maximum per item and location: the trigger for requisitions and purchasing."
      searchPlaceholder="Search item or location"
      pills={[{ key: 'alerts', label: 'Below minimum', count: rules.filter((x) => alerted.has(alertKey(x))).length, tone: alerts.length ? 'red' : undefined }, { key: 'all', label: 'All rules', count: rules.length }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      headerAction={<HmsButton variant="primary" icon={Gauge} onClick={() => act.rule()} title="New reorder rule (Alt+N)" aria-keyshortcuts="Alt+N">New rule</HmsButton>}
      primaryLabel="change" onPrimary={(k) => { const x = shownRules.find((y) => y.id === k); if (x) act.rule({ itemId: x.itemId, location: x.location, min: x.min, max: x.max }); }}
      detailLabel="Rule detail" emptyText={loading ? 'Loading…' : pill === 'alerts' ? 'Nothing is below its minimum.' : 'No reorder rule set yet.'}
      renderDetail={() => {
        if (!r) return <HmsEmpty>Select a rule, or add one.</HmsEmpty>;
        return (
          <>
            <HmsDetailHeader icon={Gauge} title={r.item} badge={al ? <InvTag tone="red">BELOW MIN</InvTag> : <InvTag tone="green">OK</InvTag>} subtitle={locName(data.sources.locations, r.location)} />
            <HmsStatStrip items={[{ label: 'Minimum', value: qty(r.min) }, { label: 'Maximum', value: qty(r.max) },
              { label: 'On hand', value: al ? qty(al.onHand) : '—', tone: al ? 'red' : 'default' }, { label: 'In transit', value: al ? qty(al.inTransit) : '—', note: al ? `suggest ${al.suggested}` : undefined }]} />
            <HmsDetailBody><HmsSection title="How it is used"><div style={{ fontSize: '14px', color: HMS.text }}>When {locName(data.sources.locations, r.location)} holds {r.min} or fewer, the store is refilled up to {r.max}.</div></HmsSection></HmsDetailBody>
            <HmsDetailFooter><HmsButton block icon={Gauge} onClick={() => act.rule({ itemId: r.itemId, location: r.location, min: r.min, max: r.max })}>Change rule</HmsButton></HmsDetailFooter>
          </>
        );
      }}
    />
  );
};

/* ------------------------------------------------------------------ performance (dashboard) */

export const AdminPerformanceView: React.FC<AdminViewProps> = ({ data, loading }) => {
  const s = data.sources;
  const counts = list(s.counts).filter((c) => c.status === 'Posted');
  const exact = counts.filter((c) => c.difference === 0).length;
  const variance = counts.reduce((a, c) => a + Number(c.value || 0), 0);
  const sup = list(s.suppliers).filter((x) => x.onTimePct !== null);
  const onTime = sup.length ? Math.round(sup.reduce((a, x) => a + (x.onTimePct || 0), 0) / sup.length) : null;
  const overdueOrders = list(s.orders).filter((o) => o.overdue).length;
  const rows = list(s.control?.balances);
  const expired = rows.filter((r) => r.daysToExpiry !== null && r.daysToExpiry < 0);
  const soon = rows.filter((r) => r.daysToExpiry !== null && r.daysToExpiry >= 0 && r.daysToExpiry <= 90);
  const slow = rows.filter((r) => r.slowMoving);
  const shortTransfers = list(s.transfers).filter((t) => t.lines.some((l) => l.received !== null && l.received < l.sent && !l.resolution)).length;
  const val = (xs: typeof rows) => xs.reduce((a, r) => a + Number(r.value), 0);
  const tiles = [
    { label: 'Count accuracy', value: counts.length ? `${Math.round((100 * exact) / counts.length)}%` : '—', note: `${counts.length} posted counts · ${inr(variance)} variance` },
    { label: 'Supplier on-time', value: onTime === null ? '—' : `${onTime}%`, note: `${overdueOrders} order${overdueOrders === 1 ? '' : 's'} overdue now` },
    { label: 'Expired on shelves', value: inr(val(expired)), note: `${expired.length} batch lines · ${inr(val(soon))} expiring in 90 days` },
    { label: 'Slow-moving value', value: inr(val(slow)), note: `${slow.length} batch lines idle 90+ days` },
    { label: 'Transfer differences', value: String(shortTransfers), note: 'short receipts not resolved' },
    { label: 'Ledger', value: s.reports ? (s.reports.ledgerAgreement.ok ? 'Agrees' : 'Problems') : '—', note: s.reports ? `${s.reports.ledgerAgreement.balances} balances checked` : 'Unavailable' },
  ];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '16px' }}>
        {tiles.map((t) => (
          <div key={t.label} style={{ ...PANEL, padding: '18px 20px' }}>
            <div style={{ fontSize: '14px', fontWeight: 600, color: '#4B5563' }}>{t.label}</div>
            <div style={{ fontSize: '28px', fontWeight: 700, color: HMS.text, margin: '8px 0 4px' }}>{loading && t.value === '—' ? '…' : t.value}</div>
            <div style={{ fontSize: '12px', color: HMS.textMuted }}>{t.note}</div>
          </div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px', alignItems: 'start' }}>
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="Use by department, 30 days">
            {!s.reports ? <HmsEmpty>{loading ? 'Loading…' : 'Unavailable'}</HmsEmpty> : s.reports.useByDepartment30d.length === 0 ? <HmsEmpty>No use recorded.</HmsEmpty>
              : s.reports.useByDepartment30d.map((u, i, all) => <HmsRow key={`${u.department}-${u.type}`} label={`${u.department} · ${u.type.replace(/_/g, ' ').toLowerCase()}`} hint={`${u.movements} movements`} value={`${qty(u.units)} units`} last={i === all.length - 1} />)}
          </HmsSection>
        </div>
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="Ledger check">
            {!s.reports ? <HmsEmpty>{loading ? 'Loading…' : 'Unavailable'}</HmsEmpty> : s.reports.ledgerAgreement.ok
              ? <HmsEmpty>Every balance equals its opening figure plus its movements.</HmsEmpty>
              : s.reports.ledgerAgreement.problems.map((p, i, all) => <HmsRow key={`${i}-${p}`} label={p} last={i === all.length - 1} />)}
          </HmsSection>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ team */

export const AdminTeamView: React.FC<AdminViewProps> = ({ data, loading }) => {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(data.sources.team);
  const shown = all.filter((m) => has(q, m.name, m.email, m.roleLabel, ...m.profiles.map((p) => p.label)));
  const rows: HmsListRow[] = shown.map((m) => ({
    key: m.id, title: m.name, badge: m.active ? <InvTag tone="green">ACTIVE</InvTag> : <InvTag tone="gray">INACTIVE</InvTag>,
    sub: `${m.roleLabel}${m.profiles.length ? ` · +${m.profiles.map((p) => p.label).join(', ')}` : ''}`, metaLeft: m.lastLogin ? `Signed in ${day(m.lastLogin)}` : 'Never signed in',
    metaRight: `${m.actions30d} actions`,
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I7): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const m = shown.find((x) => x.id === activeKey) || null;
  const audit = list(data.sources.audit);
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Person · role', metaLeft: 'Last sign-in', metaRight: 'Activity', badge: 'Status' }}
      listId="ida-team" title="Team & permissions" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="Everyone who works inventory, with their role, extra Inventory permissions and recent activity. A Hospital Admin gives or ends permissions."
      searchPlaceholder="Search name, email, role or permission" selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="open" detailLabel="Team member" emptyText={loading ? 'Loading…' : 'No one found.'}
      renderDetail={() => {
        if (!m) return <HmsEmpty>Select a person to see their details.</HmsEmpty>;
        const mine = audit.filter((a) => a.by === m.name).slice(0, 8);
        return (
          <>
            <HmsDetailHeader icon={Users} title={m.name} badge={m.active ? <InvTag tone="green">ACTIVE</InvTag> : <InvTag tone="gray">INACTIVE</InvTag>} subtitle={`${m.roleLabel} · ${m.email}`} />
            <HmsStatStrip items={[{ label: 'Last sign-in', value: m.lastLogin ? day(m.lastLogin) : 'Never' }, { label: 'Actions, 30 days', value: m.actions30d },
              { label: 'Stock moves, 30 days', value: m.movements30d }, { label: 'Extra permissions', value: m.profiles.length || '—' }]} />
            <HmsDetailBody>
              <HmsSection title="Inventory permissions">
                {m.profiles.length === 0 ? <HmsEmpty>Only their role's own rights.</HmsEmpty>
                  : m.profiles.map((p, i) => <HmsRow key={p.id} label={p.label} value={p.department || 'All stores'} last={i === m.profiles.length - 1} />)}
              </HmsSection>
              <HmsSection title="Recent actions">
                {mine.length === 0 ? <HmsEmpty>No recent inventory action.</HmsEmpty>
                  : mine.map((a, i) => <HmsRow key={a.id} label={a.action.replace(/_/g, ' ').toLowerCase()} hint={a.entity} value={when(a.at)} last={i === mine.length - 1} />)}
              </HmsSection>
              <HmsNotice tone="blue">To give or end a permission (storekeeper, procurement, stock controller, requester, approver), ask a Hospital Admin: it is recorded with a reason.</HmsNotice>
            </HmsDetailBody>
          </>
        );
      }}
    />
  );
};

/* ------------------------------------------------------------------ audit trail */

export const AdminAuditView: React.FC<AdminViewProps> = ({ data, loading }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const all = list(data.sources.audit);
  const groups: Record<string, (a: (typeof all)[number]) => boolean> = {
    all: () => true, approvals: (a) => /APPROVED|REJECTED/.test(a.action), stock: (a) => /^STOCK_|CONTROLLED/.test(a.action),
    purchasing: (a) => /^PO_|PURCHASE|EXCEPTION|GOODS/.test(a.action), config: (a) => /BUDGET|RULE|PROFILE|POSTING_CONFIG/.test(a.action),
  };
  const shown = all.filter((a) => (groups[pill] || groups.all)(a) && has(q, a.action, a.entity, a.by, JSON.stringify(a.details)));
  const rows: HmsListRow[] = shown.map((a) => ({
    key: a.id, title: a.action.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()), sub: `${a.entity} · ${a.by || 'system'}`, metaLeft: when(a.at),
    metaRight: String((a.details as Record<string, unknown>).number || (a.details as Record<string, unknown>).po || ''),
  }));
  const v2 = useUiPrefs().theme === 'v2';  // new look (section 22, I7): a table; the panel opens on a click
  const activeKey = v2 ? pickedKey(rows, selected) : resolveActiveKey(rows, selected);
  const a = shown.find((x) => x.id === activeKey) || null;
  return (
    <HmsMasterDetail
      layout="table" tableHeaders={{ title: 'Action · document', metaLeft: 'When', metaRight: 'Number' }}
      listId="ida-audit" title="Audit trail" total={all.length} rows={rows} search={search} onSearch={setSearch}
      description="Every recorded inventory action, newest first: who did what, when, and the details kept with it."
      searchPlaceholder="Search action, document, person or detail"
      pills={[{ key: 'all', label: 'All', count: all.length }, { key: 'approvals', label: 'Decisions', count: all.filter(groups.approvals).length },
        { key: 'stock', label: 'Stock', count: all.filter(groups.stock).length }, { key: 'purchasing', label: 'Purchasing', count: all.filter(groups.purchasing).length },
        { key: 'config', label: 'Settings', count: all.filter(groups.config).length }]}
      activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
      primaryLabel="open" detailLabel="Audit entry" emptyText={loading ? 'Loading…' : 'Nothing recorded yet.'}
      renderDetail={() => {
        if (!a) return <HmsEmpty>Select an entry to see its details.</HmsEmpty>;
        const det = Object.entries(a.details);
        return (
          <>
            <HmsDetailHeader icon={ScrollText} title={a.action.replace(/_/g, ' ')} subtitle={`${a.entity} · ${a.entityId}`} />
            <HmsStatStrip items={[{ label: 'By', value: a.by || 'system' }, { label: 'When', value: when(a.at) }, { label: 'Document', value: a.entity }, { label: 'Read-only', value: <ShieldCheck size={18} aria-label="recorded" /> }]} />
            <HmsDetailBody>
              <HmsSection title="Details kept">
                {det.length === 0 ? <HmsEmpty>No details.</HmsEmpty>
                  : det.map(([k, v], i) => <HmsRow key={k} label={k.replace(/_/g, ' ')} value={typeof v === 'object' ? JSON.stringify(v) : String(v)} last={i === det.length - 1} />)}
              </HmsSection>
            </HmsDetailBody>
          </>
        );
      }}
    />
  );
};
