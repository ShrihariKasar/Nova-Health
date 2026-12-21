// Hospital Admin · Finance summary and Monthly report (hospital-admin plan phase 8, HMS bible 19.6). Read-only: the
// figures come from Billing's and Accounts' own records; approving, posting and paying stay in their workspaces.
// New look (docs/HEALTHRAY_GAP.md section 25, phase HA6): the lists (payment modes, departments, bank accounts,
// budgets) as tables with sentence-case pills; the same figures, nothing dropped. Old look unchanged.
import React, { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { HmsBadge, HmsButton, HmsEmpty, HmsField, HmsNotice, HmsRow, HmsSection, HmsStatStrip, HmsStatusPill, HmsTable, INPUT, PANEL } from '../../../components/hms';
import type { HmsColumn } from '../../../components/hms';
import { useCurrency } from '../../../config/currency';
import { hospitalReportsService } from '../../../services/hospitalReportsService';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { T } from '../../../styles/tokens';
import { haBudgetPill, haWords } from '../haRules';

type Notify = (message: string, tone?: 'success' | 'error') => void;
type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const monthName = (k: string) => new Date(`${k}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const serverMsg = (e: unknown, f: string) => String((e as { response?: { data?: Raw } })?.response?.data?.error || f);
const BAR: React.CSSProperties = { display: 'flex', gap: '12px', alignItems: 'end', background: '#fff', border: '1px solid #e5e7eb', borderRadius: '14px', padding: '16px' };

const useMonthData = (load: (m: string) => Promise<Raw>) => {
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<Raw | null>(null);
  const [error, setError] = useState('');
  const run = useCallback((m: string) => load(m).then((d) => { setData(d); setError(''); }).catch((e) => setError(serverMsg(e, 'Could not be loaded.'))), [load]);
  useEffect(() => { void run(month); }, [run, month]);
  return { month, setMonth, data, error };
};

const Unavailable = () => <HmsRow label="Could not be read from the server" value="—" last />;
// new look: the month bar on the HMS panel, and a notice where a part could not be read
const BAR_V2: React.CSSProperties = { ...PANEL, display: 'flex', gap: '12px', alignItems: 'end', padding: '16px', flexWrap: 'wrap' };
const NOTE_V2: React.CSSProperties = { color: T['text-secondary'], fontSize: '13px', paddingBottom: '10px' };
// every row keeps its own key, even when the server sends the same line twice (the old look lists both too)
const numbered = (rows: Raw[]): Raw[] => rows.map((r, n) => ({ ...r, _n: n }));
const Missing: React.FC<{ what: string }> = ({ what }) => <HmsNotice tone="amber">{what} could not be read from the server.</HmsNotice>;

const FinanceV2: React.FC<{ data: Raw; month: string; setMonth: (m: string) => void; money: (n: number) => string }> = ({ data, month, setMonth, money }) => {
  const b = data.billing, l = data.ledger, o = data.owed, k = data.banks;
  const amount = (v: unknown) => money(Number(v));
  const modes: HmsColumn<Raw>[] = [
    { key: 'mode', header: 'Payment mode', render: (r) => <strong>{haWords(String(r.mode))}</strong> },
    { key: 'count', header: 'Payments', align: 'right', mono: true, render: (r) => r.count },
    { key: 'amount', header: 'Collected', align: 'right', mono: true, render: (r) => amount(r.amount) },
  ];
  const depts: HmsColumn<Raw>[] = [
    { key: 'department', header: 'Department', render: (r) => <strong>{haWords(String(r.department))}</strong> },
    { key: 'amount', header: 'Invoiced', align: 'right', mono: true, render: (r) => amount(r.amount) },
  ];
  const banks: HmsColumn<Raw>[] = [
    { key: 'bank', header: 'Bank', render: (a) => <strong>{a.bank}</strong> },
    { key: 'account', header: 'Account', mono: true, render: (a) => a.account },
    { key: 'purpose', header: 'Used for', render: (a) => haWords(String(a.purpose)) },
    { key: 'rec', header: 'Last reconciled', render: (a) => (a.last_reconciled_on ? new Date(a.last_reconciled_on).toLocaleDateString('en-IN') : 'Not reconciled') },
    { key: 'balance', header: 'Book balance', align: 'right', mono: true, render: (a) => amount(a.book_balance) },
    { key: 'status', header: 'Status', width: '120px', render: (a) => <HmsStatusPill state={a.frozen ? 'danger' : 'done'} label={a.frozen ? 'Frozen' : 'Active'} /> },
  ];
  const budgets: HmsColumn<Raw>[] = [
    { key: 'department', header: 'Department', render: (r) => <strong>{haWords(String(r.department))}</strong> },
    { key: 'head', header: 'Head', render: (r) => r.head || '—' },
    { key: 'used', header: 'Spent and committed', align: 'right', mono: true, render: (r) => money(Number(r.consumed) + Number(r.committed)) },
    { key: 'allocated', header: 'Allocated', align: 'right', mono: true, render: (r) => amount(r.allocated) },
    { key: 'status', header: 'Status', width: '130px', render: (r) => <HmsStatusPill {...haBudgetPill(r.used_pct)} /> },
  ];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={BAR_V2}>
        <HmsField label="Month" htmlFor="fs-month"><input id="fs-month" type="month" style={INPUT} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></HmsField>
        <div style={NOTE_V2}>View only. Accounts approves, posts and pays in its own workspace; Billing collects at the counters.</div>
      </div>
      <HmsStatStrip items={[
        { label: `Collected · ${monthName(month)}`, value: b ? money(Number(b.collected)) : '—', note: b ? `${b.payments} payments` : undefined, tone: 'green' },
        { label: 'Invoiced', value: b ? money(Number(b.invoiced)) : '—', note: b ? `${b.invoices} invoices` : undefined },
        { label: 'Ledger surplus', value: l ? money(Number(l.surplus)) : '—', note: l ? (l.provisional ? 'Provisional: month not closed' : 'Month closed') : undefined, tone: l?.provisional ? 'amber' : 'default' },
        { label: 'Bank (book)', value: k ? money(Number(k.book_balance)) : '—', note: k?.frozen ? `${k.frozen} frozen` : undefined, tone: k?.frozen ? 'red' : 'default' },
      ]} />
      {l?.provisional && <HmsNotice tone="amber">Accounts has not closed {monthName(month)} yet ({haWords(String(l.period_status)).toLowerCase()}), so its ledger figures can still change.</HmsNotice>}
      {b ? (<>
        <HmsTable<Raw> caption={`Collected by payment mode (${b.by_mode.length})`} showCaption columns={modes} rows={b.by_mode} rowKey={(r) => String(r.mode)} empty="Nothing collected this month." />
        <HmsTable<Raw> caption={`Invoiced by department (${b.by_department.length})`} showCaption columns={depts} rows={b.by_department} rowKey={(r) => String(r.department)} empty="Nothing invoiced this month." />
        <HmsSection title="Billing totals">
          <HmsRow label="Discounts given" value={money(Number(b.discounts))} />
          <HmsRow label="Invoices unpaid or part-paid (all dates)" value={b.unpaid_invoices} last />
        </HmsSection>
      </>) : <Missing what="Billing" />}
      <HmsSection title="Accounts: posted to the ledger">
        {l ? (<>
          <HmsRow label="Revenue posted" value={money(Number(l.revenue))} />
          <HmsRow label="Expenses posted" value={money(Number(l.expense))} />
          <HmsRow label="Ledger entries" value={l.entries} last />
        </>) : <Unavailable />}
      </HmsSection>
      <HmsSection title="Money owed (today)">
        {o ? (<>
          <HmsRow label="Owed to the hospital (insurance, corporate, patient credit)" value={money(Number(o.receivables_outstanding))} />
          <HmsRow label="Of which older than 90 days" value={money(Number(o.receivables_90_plus))} />
          <HmsRow label="Vendor bills overdue" value={`${o.bills_overdue} · ${money(Number(o.bills_overdue_amount))}`} />
          <HmsRow label="Vendor bills due in 7 days" value={`${o.bills_due_7d} · ${money(Number(o.bills_due_7d_amount))}`} last />
        </>) : <Unavailable />}
      </HmsSection>
      {k ? <HmsTable<Raw> caption={`Bank accounts, book balance (${k.accounts.length})`} showCaption columns={banks} rows={numbered(k.accounts)} rowKey={(a) => String(a._n)} empty="No bank account set up." />
        : <Missing what="Bank accounts" />}
      {data.budgets ? <HmsTable<Raw> caption={`Department budgets, this financial year (${data.budgets.length})`} showCaption columns={budgets} rows={numbered(data.budgets)}
        rowKey={(r) => String(r._n)} empty="No budgets set." />
        : <Missing what="Department budgets" />}
    </div>
  );
};

export const AdminFinanceView: React.FC = () => {
  const { format: money } = useCurrency();
  const { month, setMonth, data, error } = useMonthData(hospitalReportsService.finance);
  const v2 = useUiPrefs().theme === 'v2';
  if (error && !data) return <HmsNotice tone="red">{error}</HmsNotice>;
  if (!data) return <HmsEmpty>Loading…</HmsEmpty>;
  if (v2) return <FinanceV2 data={data} month={month} setMonth={setMonth} money={money} />;
  const b = data.billing, l = data.ledger, o = data.owed, k = data.banks;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={BAR}>
        <HmsField label="Month" htmlFor="fs-month"><input id="fs-month" type="month" style={INPUT} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></HmsField>
        <div style={{ color: '#64748b', fontSize: '13px', paddingBottom: '10px' }}>Read-only. Accounts approves, posts and pays in its own workspace; Billing collects at the counters.</div>
      </div>
      <HmsStatStrip items={[
        { label: `Collected · ${monthName(month)}`, value: b ? money(Number(b.collected)) : '—', note: b ? `${b.payments} payments` : undefined, tone: 'green' },
        { label: 'Invoiced', value: b ? money(Number(b.invoiced)) : '—', note: b ? `${b.invoices} invoices` : undefined },
        { label: 'Ledger surplus', value: l ? money(Number(l.surplus)) : '—', note: l ? (l.provisional ? 'provisional: month not closed' : 'month closed') : undefined, tone: l?.provisional ? 'amber' : 'default' },
        { label: 'Bank (book)', value: k ? money(Number(k.book_balance)) : '—', note: k?.frozen ? `${k.frozen} frozen` : undefined, tone: k?.frozen ? 'red' : 'default' },
      ]} />
      {l?.provisional && <HmsNotice tone="amber">{monthName(month)} is not closed by Accounts ({String(l.period_status).replace(/_/g, ' ')}), so its ledger figures can still change.</HmsNotice>}
      <HmsSection title="Billing: collections and invoices">
        {b ? (<>
          {b.by_mode.map((r: Raw) => <HmsRow key={r.mode} label={`Collected by ${String(r.mode).replace(/_/g, ' ').toLowerCase()} (${r.count})`} value={money(Number(r.amount))} />)}
          {b.by_department.map((r: Raw) => <HmsRow key={r.department} label={`Invoiced · ${r.department}`} value={money(Number(r.amount))} />)}
          <HmsRow label="Discounts given" value={money(Number(b.discounts))} />
          <HmsRow label="Invoices unpaid or part-paid (all dates)" value={b.unpaid_invoices} last />
        </>) : <Unavailable />}
      </HmsSection>
      <HmsSection title="Accounts: posted to the ledger">
        {l ? (<>
          <HmsRow label="Revenue posted" value={money(Number(l.revenue))} />
          <HmsRow label="Expenses posted" value={money(Number(l.expense))} />
          <HmsRow label="Ledger entries" value={l.entries} last />
        </>) : <Unavailable />}
      </HmsSection>
      <HmsSection title="Money owed (today)">
        {o ? (<>
          <HmsRow label="Owed to the hospital (insurance, corporate, patient credit)" value={money(Number(o.receivables_outstanding))} />
          <HmsRow label="Of which older than 90 days" value={money(Number(o.receivables_90_plus))} />
          <HmsRow label="Vendor bills overdue" value={`${o.bills_overdue} · ${money(Number(o.bills_overdue_amount))}`} />
          <HmsRow label="Vendor bills due in 7 days" value={`${o.bills_due_7d} · ${money(Number(o.bills_due_7d_amount))}`} last />
        </>) : <Unavailable />}
      </HmsSection>
      <HmsSection title="Bank accounts (book balance)">
        {k ? (k.accounts.length ? k.accounts.map((a: Raw, i: number) => (
          <HmsRow key={a.account + i} label={`${a.bank} · ${a.account} · ${a.purpose}${a.last_reconciled_on ? ` · reconciled ${new Date(a.last_reconciled_on).toLocaleDateString('en-IN')}` : ' · not reconciled'}`}
            value={<span style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>{a.frozen && <HmsBadge tone="red">FROZEN</HmsBadge>}{money(Number(a.book_balance))}</span>} last={i === k.accounts.length - 1} />
        )) : <HmsRow label="No bank account set up" value="—" last />) : <Unavailable />}
      </HmsSection>
      <HmsSection title="Department budgets (this financial year)">
        {data.budgets ? (data.budgets.length ? data.budgets.map((r: Raw, i: number) => (
          <HmsRow key={`${r.department}-${r.head}-${i}`} label={`${r.department}${r.head ? ` · ${r.head}` : ''}`} last={i === data.budgets.length - 1}
            value={<span style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              {money(Number(r.consumed) + Number(r.committed))} of {money(Number(r.allocated))}
              {r.used_pct != null && <HmsBadge tone={r.used_pct >= 100 ? 'red' : r.used_pct >= 90 ? 'amber' : 'green'}>{r.used_pct}%</HmsBadge>}
            </span>} />
        )) : <HmsRow label="No budgets set" value="—" last />) : <Unavailable />}
      </HmsSection>
    </div>
  );
};

export const AdminReportsView: React.FC<{ notify: Notify }> = ({ notify }) => {
  const { month, setMonth, data, error } = useMonthData(hospitalReportsService.monthly);
  const v2 = useUiPrefs().theme === 'v2';
  if (error && !data) return <HmsNotice tone="red">{error}</HmsNotice>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={v2 ? BAR_V2 : BAR}>
        <HmsField label="Month" htmlFor="mr-month"><input id="mr-month" type="month" style={INPUT} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></HmsField>
        <HmsButton icon={Download} onClick={() => void hospitalReportsService.exportMonthly(month).then(() => notify('Report downloaded and recorded in the audit trail.')).catch((e) => notify(serverMsg(e, 'Export failed.'), 'error'))}>Export CSV</HmsButton>
        {data && !data.complete && <span style={{ paddingBottom: '10px' }}>{v2 ? <HmsStatusPill state="waiting" label="Month in progress" /> : <HmsBadge tone="amber">MONTH IN PROGRESS</HmsBadge>}</span>}
      </div>
      {!data ? <HmsEmpty>Loading…</HmsEmpty> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
          {data.sections.map((s: Raw) => (
            <HmsSection key={s.code} title={`${s.name} · ${monthName(data.month)}`}>
              {s.available ? s.rows.map((r: Raw, i: number) => <HmsRow key={r.label} label={r.label} value={<strong>{String(r.value)}</strong>} last={i === s.rows.length - 1} />) : <Unavailable />}
            </HmsSection>
          ))}
        </div>
      )}
    </div>
  );
};
