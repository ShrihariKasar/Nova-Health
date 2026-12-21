// Billing · IPD & TPA desk — inpatient running bills and the financial discharge gate.
// One list of admissions shown two ways: "running" (bill vs deposit and cover) and "discharge" (the ward's clearances,
// what the patient pays, one Settle & clear: final bill -> payment -> clearance; 23 Nov 2026).
import React, { useEffect, useState } from 'react';
import { Banknote, Send, PlusCircle, LogOut, Printer, ShieldAlert, CheckCircle2, Circle, Wallet } from 'lucide-react';
import {
  HmsMasterDetail,
  HmsListRow,
  HmsBadge,
  HmsButton,
  HmsDetailHeader,
  HmsStatStrip,
  HmsDetailBody,
  HmsDetailFooter,
  HmsSection,
  HmsRow,
  HmsNotice,
  HmsEmpty,
  HmsModal,
  HmsField,
  HmsTone,
  INPUT,
  TEXTAREA,
  HMS,
  resolveActiveKey,
} from '../../../components/hms';
import { billingService, IpdAdmissionOverviewItem, IpdRunningBillSummary } from '../../../services/billingService';
import { useCurrency } from '../../../config/currency';
import { apiError } from '../executive/executiveUi';
import { PatientBillBreakdown } from '../shared/PatientBillBreakdown';
import { DischargeClearancePassModal } from '../executive/DischargeClearancePassModal';
import { DepositRefundPanel } from './DepositRefundPanel';
import { ADMISSION_LABEL, IpdTpaData, LEDGER_TYPES, PREAUTH_LABEL, fmtAge, fmtDateTime, inDischarge, minutesSince, overCover } from './ipdTpaData';

export interface IpdAdmissionsViewProps {
  mode: 'running' | 'discharge';
  data: IpdTpaData;
  notify: (message: string, tone?: 'success' | 'error') => void;
  initialFilter?: string;
  initialSelect?: string;
  /** Opens a new pre-auth for this admission. */
  onStartPreAuth: (admissionNumber: string) => void;
  canOverride: boolean;
  shiftOpen: boolean;
}

const STATUS_TONE: Record<IpdAdmissionOverviewItem['status'], HmsTone> = { RUNNING: 'gray', MEDICALLY_DISCHARGED: 'amber', AWAITING_TPA: 'blue', CLEARED: 'green' };
const PILLS = {
  running: ['all', 'over', 'cashless', 'self'],
  discharge: ['pending', 'insurer', 'cleared'],
};
const has = (q: string, values: (string | null | undefined)[]) => !q || values.some((v) => (v || '').toLowerCase().includes(q));
const today = () => new Date().toISOString().slice(0, 10);
const NO_SHIFT = 'Open your counter shift to take money';
const TENDERS = [
  { value: 'CASH', label: 'Cash' },
  { value: 'CARD', label: 'Card' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'DEPOSIT_DEDUCTION', label: 'From deposit' },
] as const;
type Tender = (typeof TENDERS)[number]['value'];
const REF_LABEL: Record<Tender, string> = { CASH: 'Receipt note', CARD: 'Card approval code', UPI: 'UPI transaction ID', CHEQUE: 'Cheque number', DEPOSIT_DEDUCTION: 'Receipt note' };
const DEPT_LABEL: Record<string, string> = { LAB: 'Lab', RADIOLOGY: 'Radiology', PHARMACY: 'Pharmacy', IPD: 'Ward', OPD: 'OPD', OT: 'OT', GENERAL: 'General' };
type PayTarget = { kind: 'deposit' } | { kind: 'invoice'; id: string; number: string; balance: number; final: boolean; held: number };
type OpenInvoice = IpdRunningBillSummary['open_invoices'][number];

type Pass = React.ComponentProps<typeof DischargeClearancePassModal>['pass'];

export const IpdAdmissionsView: React.FC<IpdAdmissionsViewProps> = ({ mode, data, notify, initialFilter, initialSelect, onStartPreAuth, canOverride, shiftOpen }) => {
  const { format } = useCurrency();
  const money = (n: number | null | undefined) => (n === null || n === undefined ? '—' : format(n));
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter && PILLS[mode].includes(initialFilter) ? initialFilter : PILLS[mode][0]);
  const [selected, setSelected] = useState<string | null>(initialSelect ? `a:${initialSelect}` : null);
  const [details, setDetails] = useState<Record<string, IpdRunningBillSummary>>({});
  const [detailFailed, setDetailFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Deposits and payments are taken in one HMS dialog — the bill stays in the right box
  // `settle`: taken from "Settle & clear" — once the balance reaches zero the stay is cleared straight away (23 Nov 2026)
  const [pay, setPay] = useState<{ target: PayTarget; amount: string; tender: Tender; ref: string; settle?: boolean; error?: string } | null>(null);
  const startDeposit = () => setPay({ target: { kind: 'deposit' }, amount: '', tender: 'CASH', ref: '' });
  // 20 Nov 2026: part payments allowed, and a deposit still held can pay the bill (picked first when there is one)
  const startInvoice = (inv: { id: string; invoice_number: string; balance: number }, final = false, held = 0, settle = false) =>
    setPay({
      target: { kind: 'invoice', id: inv.id, number: inv.invoice_number, balance: inv.balance, final, held },
      amount: String(held > 0 ? Math.min(held, inv.balance) : inv.balance),
      tender: held > 0 ? 'DEPOSIT_DEDUCTION' : 'CASH',
      ref: '',
      settle,
    });
  /** What the patient owes next: the final bill first, then older counter invoices. */
  const nextPayable = (d: IpdRunningBillSummary, settle = false) =>
    d.final_invoice_id && (d.final_invoice_balance || 0) > 0
      ? () => startInvoice({ id: d.final_invoice_id as string, invoice_number: d.final_invoice_number || 'Final bill', balance: d.final_invoice_balance || 0 }, true, d.total_deposit_balance || 0, settle)
      : d.open_invoices[0]
        ? () => startInvoice(d.open_invoices[0], false, d.total_deposit_balance || 0, settle)
        : null;

  const [chargeDraft, setChargeDraft] = useState<{ type: string; description: string; qty: string; price: string; date: string; error?: string } | null>(null);
  const [topupDraft, setTopupDraft] = useState<{ amount: string; note: string; error?: string } | null>(null);
  // a medicine return still waiting for Pharmacy: the cashier chooses to wait, or settle now and refund it later (24 Nov 2026)
  const [returnsAsk, setReturnsAsk] = useState<{ a: IpdAdmissionOverviewItem; d: IpdRunningBillSummary } | null>(null);
  const [overrideDraft, setOverrideDraft] = useState<{ reason: string; error?: string } | null>(null);
  const [pass, setPass] = useState<Pass>(null);

  const q = search.trim().toLowerCase();
  const all = data.admissions;
  const base = mode === 'running' ? all : all.filter((a) => inDischarge(a) || a.status === 'CLEARED');
  const pillMatch = (a: IpdAdmissionOverviewItem, p: string) => {
    switch (p) {
      case 'over':
        return overCover(a);
      case 'cashless':
        return !!a.claim_number;
      case 'self':
        return !a.claim_number;
      case 'pending':
        return a.status === 'MEDICALLY_DISCHARGED';
      case 'insurer':
        return a.status === 'AWAITING_TPA';
      case 'cleared':
        return a.status === 'CLEARED';
      default:
        return true;
    }
  };
  const visible = base.filter((a) => pillMatch(a, pill) && has(q, [a.name, a.ip, a.uhid, a.ward, a.payer, a.claim_number]));

  const rows: HmsListRow[] = visible.map((a) => {
    const checklistDone = a.checklist.filter(Boolean).length;
    const utilTone: HmsTone = a.util >= 100 ? 'red' : a.util >= 80 ? 'amber' : 'gray';
    return {
      key: `a:${a.ip}`,
      title: a.name,
      badge:
        mode === 'running' && a.status === 'RUNNING' ? (
          a.ledger > 0 ? <HmsBadge tone={utilTone}>{`${a.util}% of cover`}</HmsBadge> : <HmsBadge tone="gray">No charges</HmsBadge>
        ) : (
          <HmsBadge tone={STATUS_TONE[a.status]}>{ADMISSION_LABEL[a.status]}</HmsBadge>
        ),
      sub: `${a.ip} · ${a.uhid} · ${a.ward}`,
      metaLeft: `Day ${a.day} · ${a.claim_number ? `Cashless ${a.claim_status ? `(${PREAUTH_LABEL[a.claim_status].toLowerCase()})` : ''}` : 'Self-pay'}`,
      metaRight: a.status === 'CLEARED' ? `Cleared · ${a.pass_token || '—'}` : `Bill ${money(a.ledger)}${a.open_invoices ? ` + ${money(a.open_invoices)} unpaid` : ''} · ${a.balance > 0 ? `due ${money(a.balance)}` : a.balance < 0 ? `excess ${money(-a.balance)}` : 'nothing due'}`,
      progress: mode === 'discharge' && a.status !== 'CLEARED' ? { pct: (checklistDone / Math.max(1, a.checklist.length)) * 100, doneLabel: 'Ward clearances done' } : undefined,
    };
  });

  const activeKey = resolveActiveKey(rows, selected);
  const active = activeKey ? all.find((a) => `a:${a.ip}` === activeKey) : undefined;
  const detail = active ? details[active.ip] : undefined;
  // Re-fetch the itemised bill whenever the selected admission or its summary row changes
  const activeSig = active ? JSON.stringify(active) : '';

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    billingService.getIpdRunningBill(active.id).then(
      (d) => {
        if (cancelled) return;
        setDetails((prev) => (JSON.stringify(prev[active.ip]) === JSON.stringify(d) ? prev : { ...prev, [active.ip]: d }));
        setDetailFailed(null);
      },
      (e) => !cancelled && setDetailFailed(apiError(e, 'The running bill could not be loaded.'))
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSig]);

  const refreshDetail = async (a: IpdAdmissionOverviewItem) => {
    const d = await billingService.getIpdRunningBill(a.id);
    setDetails((prev) => ({ ...prev, [a.ip]: d }));
  };

  const run = async (fn: () => Promise<string>, a?: IpdAdmissionOverviewItem) => {
    setBusy(true);
    try {
      notify(await fn());
      await data.reload();
      if (a) await refreshDetail(a).catch(() => undefined);
      return true;
    } catch (e) {
      notify(apiError(e, 'The server refused the change'), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  /* ---------------- actions ---------------- */

  const saveCharge = async () => {
    if (!active || !chargeDraft) return;
    const qty = Number(chargeDraft.qty);
    const price = Number(chargeDraft.price);
    if (!chargeDraft.description.trim()) return setChargeDraft({ ...chargeDraft, error: 'Describe the charge.' });
    if (!Number.isInteger(qty) || qty < 1) return setChargeDraft({ ...chargeDraft, error: 'Quantity must be a whole number of 1 or more.' });
    if (!(price > 0)) return setChargeDraft({ ...chargeDraft, error: 'Enter the unit price.' });
    const ok = await run(async () => {
      await billingService.addIpdRunningCharge(active.id, { item_type: chargeDraft.type, description: chargeDraft.description.trim(), quantity: qty, unit_price: price, amount: qty * price, date: chargeDraft.date });
      return `${format(qty * price)} posted to ${active.name}'s bill`;
    }, active);
    if (ok) setChargeDraft(null);
  };

  const saveTopup = async () => {
    if (!active || !topupDraft) return;
    const amt = topupDraft.amount.trim() ? Number(topupDraft.amount) : undefined;
    if (amt !== undefined && !(amt > 0)) return setTopupDraft({ ...topupDraft, error: 'Enter a positive amount, or leave it blank.' });
    const ok = await run(async () => {
      const d = await billingService.issueIpdInterimDemand({ admission: active.ip, demanded_amount: amt, notes: topupDraft.note.trim() });
      return `Top-up ${d.demand_number} for ${format(Number(d.demanded_amount))} issued to ${active.name}'s attendant`;
    }, active);
    if (ok) setTopupDraft(null);
  };

  const savePay = async () => {
    if (!active || !pay) return;
    const amt = Number(pay.amount);
    if (!(amt > 0)) return setPay({ ...pay, error: 'Enter the amount received.' });
    if (pay.target.kind === 'invoice' && amt > pay.target.balance) return setPay({ ...pay, error: `The most that can be taken is ${money(pay.target.balance)}.` });
    if (pay.target.kind === 'invoice' && pay.tender === 'DEPOSIT_DEDUCTION' && amt > pay.target.held) return setPay({ ...pay, error: `Only ${money(pay.target.held)} is held as deposit.` });
    if (pay.tender !== 'CASH' && pay.tender !== 'DEPOSIT_DEDUCTION' && !pay.ref.trim()) return setPay({ ...pay, error: `Enter the ${REF_LABEL[pay.tender].toLowerCase()}.` });
    const t = pay.target;
    const ok = await run(async () => {
      if (t.kind === 'deposit') {
        const dep = await billingService.createDeposit({ patient: active.uhid, amount: amt, tender_mode: pay.tender, transaction_reference: pay.ref.trim() || undefined, counter_code: data.shift?.counter_code || undefined });
        return `Deposit ${(dep as { deposit_number?: string }).deposit_number || ''} of ${format(amt)} received from ${active.name}`;
      }
      await billingService.processMultiTenderPayment({
        invoice_id: t.id,
        split_payments: [{ tender_mode: pay.tender, amount: amt, transaction_reference: pay.ref.trim() || undefined }],
        counter_code: data.shift?.counter_code || undefined,
      });
      const left = Math.max(0, t.balance - amt);
      return `${format(amt)} ${pay.tender === 'DEPOSIT_DEDUCTION' ? 'taken from the deposit' : 'received'} against ${t.number}${left > 0 ? ` · ${format(left)} still due` : ' · fully paid'}`;
    }, active);
    if (!ok) return;
    const settling = pay.settle;
    setPay(null);
    // from "Settle & clear": nothing left to pay -> clear the stay now (a part payment leaves it for later)
    if (settling) {
      const fresh = await billingService.getIpdRunningBill(active.id).catch(() => null);
      if (fresh && fresh.net_balance <= 0) await issuePass();
    }
  };

  /** Make the final bill if it is not made yet (23 Nov 2026: no separate "Consolidate" step). */
  const ensureFinalBill = async (a: IpdAdmissionOverviewItem, d: IpdRunningBillSummary): Promise<IpdRunningBillSummary | null> => {
    if (d.final_invoice_number || !(d.bill_total > 0)) return d;
    try {
      await billingService.consolidateIpdFinalBill({ admission: a.ip, notes: 'Final bill made at settlement' });
      const fresh = await billingService.getIpdRunningBill(a.id);
      setDetails((prev) => ({ ...prev, [a.ip]: fresh }));
      return fresh;
    } catch (e) {
      notify(apiError(e, 'The final bill could not be made'), 'error');
      return null;
    }
  };

  /** One button: final bill -> take the payment -> clear. Stops at the payment when money is due. */
  const settle = async (a: IpdAdmissionOverviewItem, d: IpdRunningBillSummary) => {
    setBusy(true);
    const cur = await ensureFinalBill(a, d);
    setBusy(false);
    if (!cur) return;
    if (cur.net_balance > 0) {
      const open = nextPayable(cur, true);
      if (!open) return notify(`${money(cur.net_balance)} is due from charges posted after the final bill. Bill them from the Billing queue, then settle.`, 'error');
      return open();
    }
    await issuePass();
  };

  const overrideAndClear = async (reason: string) => {
    if (!active || !detail) return;
    setBusy(true);
    const cur = await ensureFinalBill(active, detail);
    setBusy(false);
    if (cur) await issuePass(reason);
  };

  const issuePass = async (override?: string) => {
    if (!active) return;
    setBusy(true);
    try {
      const c = await billingService.issueIpdDischargeClearance({ admission: active.ip, override_reason: override });
      notify(`${active.name} cleared for discharge · receipt ${c.qr_verification_token}. The ward now issues the exit pass.`);
      setOverrideDraft(null);
      setPass({
        pass_number: c.qr_verification_token,
        patient_name: active.name,
        admission_number: active.ip,
        uhid: active.uhid,
        ward_name: active.ward,
        bed_number: detail?.bed_number ?? null,
        cleared_at: c.cleared_at,
        is_override: c.clearance_status === 'OVERRIDDEN',
        override_reason: c.override_reason,
      });
      await data.reload();
      await refreshDetail(active).catch(() => undefined);
    } catch (e) {
      const msg = apiError(e, 'The clearance was refused');
      if (overrideDraft) setOverrideDraft({ ...overrideDraft, error: msg });
      else notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  /* ---------------- detail ---------------- */

  const coverSection = (a: IpdAdmissionOverviewItem, d: IpdRunningBillSummary) =>
    d.claim ? (
      <HmsSection title="Cashless cover">
        <HmsRow label="Claim" value={<span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>{d.claim.claim_number}</span>} hint={d.claim.payer} />
        <HmsRow label="Insurer decision" value={<HmsBadge tone={d.claim.pre_auth_status === 'APPROVED' ? 'green' : d.claim.pre_auth_status === 'PARTIAL' ? 'amber' : d.claim.pre_auth_status === 'QUERY_RAISED' ? 'red' : 'blue'}>{PREAUTH_LABEL[d.claim.pre_auth_status]}</HmsBadge>} />
        <HmsRow label="Requested" value={money(d.claim.requested_amount)} />
        <HmsRow label="Approved (incl. enhancements)" value={d.claim.approved_amount ? money(d.claim.approved_amount) : '—'} hint={d.claim.gop_letter_number ? `GOP ${d.claim.gop_letter_number}` : undefined} last />
      </HmsSection>
    ) : (
      <HmsSection title="Cashless cover">
        <HmsRow
          label="Self-pay"
          hint="No cashless claim on this stay. Start a pre-auth if the patient has health insurance."
          value={
            a.status === 'RUNNING' ? (
              <HmsButton size="sm" icon={PlusCircle} onClick={() => onStartPreAuth(a.ip)}>
                Start pre-auth
              </HmsButton>
            ) : undefined
          }
          last
        />
      </HmsSection>
    );

  const deptSection = (d: IpdRunningBillSummary) => {
    if (!d.department_charges.length) return null;
    const byCode = d.department_charges.reduce<Record<string, number>>((m, c) => ({ ...m, [c.service_code || c.service_name]: (m[c.service_code || c.service_name] || 0) + 1 }), {});
    const repeats = Object.entries(byCode).filter(([, n]) => n > 1);
    return (
      <>
        {repeats.length > 0 && (
          <HmsNotice tone="amber">
            {repeats.map(([code, n]) => `${n} × ${d.department_charges.find((c) => (c.service_code || c.service_name) === code)?.service_name}`).join(', ')} charged — confirm these are separate orders before the final bill.
          </HmsNotice>
        )}
        <HmsSection title={`Department charges (${d.department_charges.length})`} right={<span style={{ fontSize: '12px', color: HMS.textSecondary }}>{money(d.department_total)} · on the final bill</span>}>
          {d.department_charges.map((c, i) => (
            <HmsRow
              key={c.id}
              label={
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  {c.service_name}
                  {c.priority === 'STAT' && <HmsBadge tone="red">STAT</HmsBadge>}
                </span>
              }
              hint={`${DEPT_LABEL[c.department.toUpperCase()] || c.department.charAt(0) + c.department.slice(1).toLowerCase()} · ${c.service_code} · ${c.quantity} × ${money(c.unit_price)} · ${fmtDateTime(c.created_at)}`}
              value={money(c.total)}
              last={i === d.department_charges.length - 1}
            />
          ))}
        </HmsSection>
      </>
    );
  };

  const invoicesSection = (d: IpdRunningBillSummary) =>
    d.open_invoices.length > 0 && (
      <HmsSection title={`Unpaid invoices (${d.open_invoices.length})`} right={<span style={{ fontSize: '12px', color: '#b45309' }}>{money(d.open_invoices_total)} due</span>}>
        {d.open_invoices.map((inv: OpenInvoice, i) => (
          <HmsRow
            key={inv.id}
            label={<span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '13px' }}>{inv.invoice_number}</span>}
            hint={`${inv.date} · ${inv.category} · ${money(inv.paid)} paid of ${money(inv.total)}`}
            value={
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
                <strong>{money(inv.balance)}</strong>
                <HmsButton size="sm" icon={Banknote} disabled={!shiftOpen} title={shiftOpen ? `Take payment for ${inv.invoice_number}` : NO_SHIFT} onClick={() => startInvoice(inv, false, d.total_deposit_balance || 0)}>
                  Collect
                </HmsButton>
              </span>
            }
            last={i === d.open_invoices.length - 1}
          />
        ))}
      </HmsSection>
    );

  const renderRunning = (a: IpdAdmissionOverviewItem, d: IpdRunningBillSummary) => {
    const entries = (d.entries || []).slice(0, 8);
    const running = a.status === 'RUNNING';
    return (
      <>
        <HmsStatStrip
          items={[
            { label: 'Bill so far', value: money(d.bill_total), note: `${d.items_count} ward · ${d.department_charges.length} department charge${d.department_charges.length === 1 ? '' : 's'}` },
            { label: 'Deposits held', value: money(d.total_deposit_balance), note: `${money(d.total_deposit_received)} received`, tone: d.total_deposit_balance > 0 ? 'green' : 'default' },
            { label: 'Insurer cover', value: d.has_tpa ? money(d.tpa_settled_amount > 0 ? d.tpa_settled_amount : d.tpa_preauth_amount) : '—', note: d.has_tpa ? (d.tpa_settled_amount > 0 ? 'Settled' : 'Approved') : 'Self-pay' },
            { label: d.net_balance > 0 ? 'Balance due' : d.net_balance < 0 ? 'Excess deposit' : 'Balance', value: money(Math.abs(d.net_balance)), tone: d.net_balance > 0 ? 'amber' : d.net_balance < 0 ? 'green' : 'default', note: d.open_invoices_total > 0 ? `incl. ${money(d.open_invoices_total)} unpaid invoices` : `${d.utilization_percent}% of cover used` },
          ]}
        />
        <HmsDetailBody>
          {d.topup_demanded ? (
            <HmsNotice tone="blue">
              Top-up {d.last_demand_number} for {money(d.last_demand_amount)} was issued {fmtDateTime(d.last_demand_at)} and is awaiting the attendant's payment.
            </HmsNotice>
          ) : (
            running &&
            d.is_over_threshold && (
              <HmsNotice tone="amber">The bill has used {d.utilization_percent}% of the deposit and insurer cover. Ask the attendant for a top-up before it runs out.</HmsNotice>
            )
          )}
          <HmsSection title="Charges by category">
            {d.category_split.length ? (
              d.category_split.map((c, i) => <HmsRow key={c.category} label={c.label} value={money(c.amount)} last={i === d.category_split.length - 1} />)
            ) : (
              <HmsRow label="No charges posted yet" hint="Room, nursing and doctor-visit charges post every night; procedures and issues post as they happen." last />
            )}
          </HmsSection>
          {entries.length > 0 && (
            <HmsSection title={`Latest ward charges (${entries.length} of ${d.items_count})`} defaultOpen={false}>
              {entries.map((e, i) => (
                <HmsRow key={e.id} label={e.description} hint={`${e.date} · ${e.item_type_display} · ${e.quantity} × ${money(Number(e.unit_price))}`} value={money(Number(e.amount))} last={i === entries.length - 1} />
              ))}
            </HmsSection>
          )}
          {deptSection(d)}
          {invoicesSection(d)}
          <PatientBillBreakdown uhid={a.uhid} patientName={a.name} money={money} refreshKey={`${d.bill_total}-${d.total_deposit_received}-${d.net_balance}`} />
          {coverSection(a, d)}
        </HmsDetailBody>
        <HmsDetailFooter>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px' }}>
            <HmsButton icon={PlusCircle} block disabled={!running} title={running ? 'Post a procedure, issue or service to the bill' : 'Discharge has started — post charges before consolidating'} onClick={() => setChargeDraft({ type: 'OT_PROCEDURE', description: '', qty: '1', price: '', date: today() })}>
              Post charge
            </HmsButton>
            <HmsButton icon={Send} block disabled={!running || d.topup_demanded} title={d.topup_demanded ? 'A top-up is already pending' : 'Ask the attendant to top up the deposit'} onClick={() => setTopupDraft({ amount: '', note: '' })}>
              Request top-up
            </HmsButton>
            <HmsButton variant="primary" icon={Banknote} block disabled={!shiftOpen} title={shiftOpen ? 'Take an advance deposit' : NO_SHIFT} onClick={startDeposit}>
              Collect deposit
            </HmsButton>
          </div>
        </HmsDetailFooter>
      </>
    );
  };

  /** 23 Nov 2026 (discharge redesign): the ward's own clearances, read-only — Billing keeps no checklist of its own. */
  const wardGates = (d: IpdRunningBillSummary) =>
    d.ward_gates?.length
      ? d.ward_gates
      : d.checklist.map((c) => ({ key: c.key, label: c.label, done: c.done, by: c.by, at: c.at, billing_needs: true }));

  const renderDischarge = (a: IpdAdmissionOverviewItem, d: IpdRunningBillSummary) => {
    const cleared = a.status === 'CLEARED';
    const claimPending = !!d.claim && (d.claim.pre_auth_status === 'PENDING' || d.claim.pre_auth_status === 'QUERY_RAISED');
    const balanceDue = d.net_balance > 0;
    const gates = wardGates(d);
    // what stops Billing (the money itself is not a blocker: "Settle & clear" takes it)
    const waitingFor = [
      d.surgery_open && 'the surgery to be closed',
      ...gates.filter((g) => g.billing_needs && !g.done && g.key !== 'surgery').map((g) => g.label.toLowerCase()),
      claimPending && 'the insurer’s final approval',
    ].filter(Boolean) as string[];
    const blocked = waitingFor.length > 0;
    const waited = minutesSince(d.discharge_date || null);
    const lines = d.to_pay_lines || [];
    const settleLabel = balanceDue ? `Settle & clear · collect ${money(d.net_balance)}` : 'Settle & clear';
    return (
      <>
        <HmsStatStrip
          items={[
            { label: 'Charges', value: d.final_invoice_number ? money(d.final_invoice_total) : money(d.bill_total), note: d.final_invoice_number || 'Final bill made when you settle' },
            // a deposit collected after the final bill is still held, but it counts against the bill too (20 Nov 2026)
            { label: 'Deposits', value: money(d.final_invoice_number ? d.final_invoice_paid + d.total_deposit_balance : d.total_deposit_balance), note: d.final_invoice_number ? (d.total_deposit_balance > 0 ? `${money(d.total_deposit_balance)} held, counts against the bill` : 'Applied to the bill') : 'Held' },
            { label: 'Insurer', value: d.has_tpa ? money(d.tpa_settled_amount > 0 ? d.tpa_settled_amount : d.tpa_preauth_amount) : '—', note: d.claim ? PREAUTH_LABEL[d.claim.pre_auth_status] : 'Self-pay' },
            { label: cleared ? 'Status' : 'To pay', value: cleared ? 'Cleared' : money(Math.max(0, d.net_balance)), tone: cleared ? 'green' : balanceDue ? 'amber' : 'green', note: waited !== null && !cleared ? `Discharge started ${fmtAge(waited)} ago` : undefined },
          ]}
        />
        <HmsDetailBody>
          {cleared ? (
            <HmsNotice tone="green">
              Cleared for discharge{d.cleared_at ? ` on ${fmtDateTime(d.cleared_at)}` : ''} · receipt {d.gate_pass_token}
              {d.clearance_status === 'OVERRIDDEN' ? ` · discharged with a balance due, by supervisor: “${d.override_reason}”` : ''}. The ward issues the exit pass.
            </HmsNotice>
          ) : blocked ? (
            <>
              {d.surgery_open && <HmsNotice tone="red">{d.surgery_open}</HmsNotice>}
              <HmsNotice tone="amber">Waiting for {waitingFor.join(', ')}. Settle & clear opens as soon as they are done.</HmsNotice>
            </>
          ) : (
            <HmsNotice tone="blue">
              {balanceDue ? `Ready to settle: take ${money(d.net_balance)}, and the stay is cleared when it is paid.` : 'Ready: nothing to pay. Settle & clear to finish.'}
            </HmsNotice>
          )}
          {!cleared && (d.warnings || []).length > 0 && (
            <HmsNotice tone="amber">
              <strong>Still pending (does not stop settling):</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
                {(d.warnings || []).map((w, i) => (
                  <li key={i}>{w.text}{w.kind === 'RETURN' && w.amount > 0 ? ` · credit ${money(w.amount)}` : ''}</li>
                ))}
              </ul>
            </HmsNotice>
          )}
          {/* 25 Nov 2026: an excess deposit goes back once the stay is cleared */}
          {(cleared || d.net_balance < 0) && (
            <DepositRefundPanel admission={a.id} patientName={a.name} ip={a.ip} uhid={a.uhid} shiftOpen={shiftOpen} notify={notify} money={money}
              refreshKey={`${d.net_balance}-${d.total_deposit_balance}-${d.clearance_status}`} onDone={() => void data.reload().then(() => refreshDetail(a)).catch(() => undefined)} />
          )}
          {!cleared && lines.length > 0 && (
            <HmsSection title="What the patient pays">
              {lines.map((l, i) => (
                <HmsRow key={`${l.label}-${i}`} label={l.label} hint={l.hint || undefined} value={l.amount < 0 ? `− ${money(-l.amount)}` : money(l.amount)} />
              ))}
              <HmsRow
                label={<strong>{d.net_balance < 0 ? 'Excess deposit to refund' : 'To pay now'}</strong>}
                hint={d.net_balance < 0 ? 'Refund it below once the stay is cleared' : undefined}
                value={<strong>{money(Math.abs(d.net_balance))}</strong>}
                last
              />
            </HmsSection>
          )}
          <HmsSection title="Ward clearances" right={<span style={{ fontSize: '12px', color: HMS.textSecondary }}>Read-only · done on the ward’s discharge desk</span>}>
            {gates.map((g, i) => (
              <HmsRow
                key={g.key}
                last={i === gates.length - 1}
                label={
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    {g.done ? <CheckCircle2 size={18} color="#16a34a" aria-hidden /> : <Circle size={18} color={HMS.textMuted} aria-hidden />}
                    {g.label}
                  </span>
                }
                hint={g.done ? [g.by && `by ${g.by}`, g.at && fmtDateTime(g.at)].filter(Boolean).join(' · ') || undefined : g.billing_needs ? 'Billing waits for this' : 'Needed for the exit pass only'}
                value={<HmsBadge tone={g.done ? 'green' : g.billing_needs ? 'amber' : 'gray'}>{g.done ? 'DONE' : 'WAITING'}</HmsBadge>}
              />
            ))}
          </HmsSection>
          <PatientBillBreakdown uhid={a.uhid} patientName={a.name} money={money} refreshKey={`${d.final_invoice_total}-${d.final_invoice_paid}-${d.net_balance}`} />
          {invoicesSection(d)}
          {coverSection(a, d)}
        </HmsDetailBody>
        <HmsDetailFooter>
          {cleared ? (
            <HmsButton
              block
              icon={Printer}
              onClick={() =>
                setPass({
                  pass_number: d.gate_pass_token || '',
                  patient_name: a.name,
                  admission_number: a.ip,
                  uhid: a.uhid,
                  ward_name: d.ward_name,
                  bed_number: d.bed_number,
                  cleared_at: d.cleared_at,
                  is_override: d.clearance_status === 'OVERRIDDEN',
                  override_reason: d.override_reason,
                })
              }
            >
              View clearance receipt
            </HmsButton>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: canOverride && balanceDue ? '1fr 2fr' : '1fr', gap: '10px' }}>
              {canOverride && balanceDue && (
                <HmsButton variant="danger" icon={ShieldAlert} block disabled={blocked || busy} onClick={() => setOverrideDraft({ reason: '' })}>
                  Discharge with balance due
                </HmsButton>
              )}
              <HmsButton
                variant="primary"
                icon={balanceDue ? Banknote : LogOut}
                block
                disabled={blocked || busy || (balanceDue && !shiftOpen)}
                title={blocked ? `Waiting for ${waitingFor.join(', ')}` : balanceDue && !shiftOpen ? NO_SHIFT : 'Make the final bill if needed, take the payment, and clear the stay'}
                onClick={() => ((d.warnings || []).some((w) => w.kind === 'RETURN') ? setReturnsAsk({ a, d }) : void settle(a, d))}
              >
                {busy ? 'Working…' : settleLabel}
              </HmsButton>
            </div>
          )}
        </HmsDetailFooter>
      </>
    );
  };

  const renderDetail = () => {
    if (data.loading && !all.length) return <HmsEmpty>Loading inpatients…</HmsEmpty>;
    if (!active) return <HmsEmpty>{base.length ? 'Select an inpatient from the list.' : mode === 'running' ? 'No inpatients are admitted.' : 'No discharges in progress.'}</HmsEmpty>;
    const d = detail;
    return (
      <>
        <HmsDetailHeader
          avatar={active.name
            .split(/\s+/)
            .map((p) => p[0])
            .join('')
            .slice(0, 2)
            .toUpperCase()}
          title={active.name}
          badge={<HmsBadge tone={STATUS_TONE[active.status]}>{ADMISSION_LABEL[active.status]}</HmsBadge>}
          subtitle={`${active.ip} · ${active.uhid} · ${active.ward} · Day ${active.day}${d?.consultant && d.consultant !== 'Treating Consultant' ? ` · ${d.consultant}` : ''}`}
        />
        {!d ? <HmsEmpty>{detailFailed || 'Loading the running bill…'}</HmsEmpty> : mode === 'running' ? renderRunning(active, d) : renderDischarge(active, d)}
      </>
    );
  };

  const pillDefs =
    mode === 'running'
      ? [
          { key: 'all', label: 'All', count: base.length },
          { key: 'over', label: 'Over 80% cover', count: base.filter(overCover).length, tone: 'amber' as const },
          { key: 'cashless', label: 'Cashless', count: base.filter((a) => a.claim_number).length },
          { key: 'self', label: 'Self-pay', count: base.filter((a) => !a.claim_number).length },
        ]
      : [
          { key: 'pending', label: 'To clear', count: base.filter((a) => a.status === 'MEDICALLY_DISCHARGED').length, tone: 'amber' as const },
          { key: 'insurer', label: 'Awaiting insurer', count: base.filter((a) => a.status === 'AWAITING_TPA').length },
          { key: 'cleared', label: 'Cleared', count: base.filter((a) => a.status === 'CLEARED').length },
        ];

  return (
    <>
      <HmsMasterDetail
        layout="table"
        tableHeaders={{ title: 'Patient', metaLeft: 'Day · payer', metaRight: 'Bill', badge: 'Status' }}
        listId={`ipd-${mode}`}
        title={mode === 'running' ? 'Running bills' : 'Discharges to settle'}
        description={mode === 'running' ? 'Every admitted patient’s bill against their deposit and insurer cover.' : 'Patients the ward is discharging: what they pay, then one Settle & clear.'}
        total={base.length}
        rows={rows}
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search patient, IP no, UHID, ward or claim"
        pills={pillDefs}
        activePill={pill}
        onPill={(p) => {
          setPill(p);
          setSelected(null);
        }}
        selectedKey={activeKey}
        onSelect={setSelected}
        primaryLabel="open bill"
        detailLabel={mode === 'running' ? 'Running bill' : 'Settlement'}
        emptyText={mode === 'running' ? 'No inpatients match this search or filter.' : 'No discharges match this search or filter.'}
        renderDetail={renderDetail}
      />

      {chargeDraft && active && (
        <HmsModal
          title="Post a charge"
          description={`${active.name} · ${active.ip}. Room, nursing and doctor-visit charges post automatically every night.`}
          onClose={() => setChargeDraft(null)}
          busy={busy}
          footer={
            <>
              <HmsButton onClick={() => setChargeDraft(null)} disabled={busy}>
                Cancel
              </HmsButton>
              <HmsButton variant="primary" icon={PlusCircle} onClick={saveCharge} disabled={busy}>
                {busy ? 'Posting…' : `Post ${Number(chargeDraft.qty) * Number(chargeDraft.price) > 0 ? format(Number(chargeDraft.qty) * Number(chargeDraft.price)) : 'charge'}`}
              </HmsButton>
            </>
          }
        >
          {chargeDraft.error && <HmsNotice tone="red">{chargeDraft.error}</HmsNotice>}
          <HmsField label="Charge type" required>
            <select style={INPUT} value={chargeDraft.type} onChange={(e) => setChargeDraft({ ...chargeDraft, type: e.target.value, error: undefined })}>
              {LEDGER_TYPES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </HmsField>
          <HmsField label="Description" required>
            <input style={INPUT} value={chargeDraft.description} onChange={(e) => setChargeDraft({ ...chargeDraft, description: e.target.value, error: undefined })} placeholder="e.g. Central line insertion" />
          </HmsField>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
            <HmsField label="Quantity" required>
              <input type="number" min={1} step={1} style={INPUT} value={chargeDraft.qty} onChange={(e) => setChargeDraft({ ...chargeDraft, qty: e.target.value, error: undefined })} />
            </HmsField>
            <HmsField label="Unit price" required>
              <input type="number" min={0} step="0.01" style={INPUT} value={chargeDraft.price} onChange={(e) => setChargeDraft({ ...chargeDraft, price: e.target.value, error: undefined })} />
            </HmsField>
            <HmsField label="Service date" required>
              <input type="date" max={today()} style={INPUT} value={chargeDraft.date} onChange={(e) => setChargeDraft({ ...chargeDraft, date: e.target.value, error: undefined })} />
            </HmsField>
          </div>
        </HmsModal>
      )}

      {topupDraft && active && (
        <HmsModal
          title="Request a deposit top-up"
          description={`${active.name} · bill ${money(active.ledger)} against ${money(active.deposit)} deposit${active.preauth ? ` and ${money(active.preauth)} insurer cover` : ''}.`}
          onClose={() => setTopupDraft(null)}
          busy={busy}
          footer={
            <>
              <HmsButton onClick={() => setTopupDraft(null)} disabled={busy}>
                Cancel
              </HmsButton>
              <HmsButton variant="primary" icon={Send} onClick={saveTopup} disabled={busy}>
                {busy ? 'Issuing…' : 'Issue top-up notice'}
              </HmsButton>
            </>
          }
        >
          {topupDraft.error && <HmsNotice tone="red">{topupDraft.error}</HmsNotice>}
          <HmsField label="Amount to ask for" hint="Leave blank and the system asks for enough to cover the bill plus a buffer.">
            <input type="number" min={0} step="1" style={INPUT} value={topupDraft.amount} onChange={(e) => setTopupDraft({ ...topupDraft, amount: e.target.value, error: undefined })} />
          </HmsField>
          <HmsField label="Note to the attendant">
            <textarea style={TEXTAREA} value={topupDraft.note} onChange={(e) => setTopupDraft({ ...topupDraft, note: e.target.value })} placeholder="e.g. Surgery scheduled tomorrow; please deposit before 10 am." />
          </HmsField>
        </HmsModal>
      )}

      {returnsAsk && (
        <HmsModal
          title="A medicine return is still waiting"
          description={`${returnsAsk.a.name}: Pharmacy has not credited it yet, so the bill does not include the credit.`}
          onClose={() => setReturnsAsk(null)}
          busy={busy}
          footer={
            <>
              <HmsButton onClick={() => { setReturnsAsk(null); notify('Waiting for Pharmacy to credit the return. Settle once the bill updates.'); }} disabled={busy} data-autofocus>
                Wait for the return
              </HmsButton>
              <HmsButton variant="primary" onClick={() => { const r = returnsAsk; setReturnsAsk(null); void settle(r.a, r.d); }} disabled={busy}>
                Settle now
              </HmsButton>
            </>
          }
        >
          {(returnsAsk.d.warnings || []).filter((w) => w.kind === 'RETURN').map((w, i) => (
            <HmsRow key={i} label={w.text} value={w.amount > 0 ? money(w.amount) : '—'} />
          ))}
          <HmsNotice tone="blue">Settle now: the patient pays the bill as it is; when Pharmacy accepts the return, the credit is refunded at the counter. This is recorded on the clearance.</HmsNotice>
        </HmsModal>
      )}

      {overrideDraft && active && detail && (
        <HmsModal
          title="Discharge with balance due?"
          description={`${active.name} still owes ${money(detail.net_balance)}.`}
          onClose={() => setOverrideDraft(null)}
          busy={busy}
          footer={
            <>
              <HmsButton onClick={() => setOverrideDraft(null)} disabled={busy} data-autofocus>
                Cancel
              </HmsButton>
              <HmsButton variant="danger" icon={ShieldAlert} onClick={() => void overrideAndClear(overrideDraft.reason.trim())} disabled={busy || overrideDraft.reason.trim().length < 10}>
                {busy ? 'Clearing…' : 'Clear with balance due'}
              </HmsButton>
            </>
          }
        >
          {overrideDraft.error && <HmsNotice tone="red">{overrideDraft.error}</HmsNotice>}
          <HmsNotice tone="red">The patient leaves without paying {money(detail.net_balance)}. The override and your reason go to the billing audit trail as a high-severity event.</HmsNotice>
          <HmsField label="Reason" required hint="At least 10 characters, e.g. who approved it and why.">
            <textarea style={TEXTAREA} value={overrideDraft.reason} onChange={(e) => setOverrideDraft({ reason: e.target.value })} placeholder="e.g. Charity discharge approved by the Medical Superintendent." />
          </HmsField>
        </HmsModal>
      )}

      {pay && active && (
        <HmsModal
          title={pay.target.kind === 'deposit' ? 'Take an advance deposit' : `Take payment · ${pay.target.number}`}
          description={
            pay.target.kind === 'deposit'
              ? `${active.name} · ${active.ip}. Held against the running bill and applied on the final bill.`
              : `${active.name} · ${money(pay.target.balance)} due${pay.target.final ? ' on the final bill' : ''}. Take all of it or part of it now.${pay.target.held > 0 ? ` ${money(pay.target.held)} deposit held can pay it.` : ''}`
          }
          onClose={() => setPay(null)}
          busy={busy}
          footer={
            <>
              <HmsButton onClick={() => setPay(null)} disabled={busy}>
                Cancel
              </HmsButton>
              <HmsButton variant="primary" icon={pay.target.kind === 'deposit' ? Wallet : Banknote} onClick={savePay} disabled={busy || !shiftOpen}>
                {busy ? 'Saving…' : `Receive ${Number(pay.amount) > 0 ? money(Number(pay.amount)) : ''}`}
              </HmsButton>
            </>
          }
        >
          {pay.error && <HmsNotice tone="red">{pay.error}</HmsNotice>}
          {!shiftOpen && <HmsNotice tone="amber">{NO_SHIFT}.</HmsNotice>}
          <HmsField label="Amount" required hint={pay.target.kind === 'invoice' ? (Number(pay.amount) > 0 && Number(pay.amount) < pay.target.balance ? `Part payment · ${money(pay.target.balance - Number(pay.amount))} will still be due` : `Up to ${money(pay.target.balance)}`) : undefined}>
            <input type="number" min={0} step="1" style={INPUT} value={pay.amount} max={pay.target.kind === 'invoice' ? pay.target.balance : undefined} onChange={(e) => setPay({ ...pay, amount: e.target.value, error: undefined })} />
          </HmsField>
          <HmsField label="Paid by" required>
            <div role="radiogroup" aria-label="Paid by" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {TENDERS.filter((t) => t.value !== 'DEPOSIT_DEDUCTION' || (pay.target.kind === 'invoice' && pay.target.held > 0)).map((t) => (
                <HmsButton key={t.value} role="radio" aria-checked={pay.tender === t.value} variant={pay.tender === t.value ? 'primary' : 'secondary'} onClick={() => setPay({ ...pay, tender: t.value, error: undefined })}>
                  {t.value === 'DEPOSIT_DEDUCTION' && pay.target.kind === 'invoice' ? `From deposit (${money(pay.target.held)})` : t.label}
                </HmsButton>
              ))}
            </div>
          </HmsField>
          <HmsField label={REF_LABEL[pay.tender]} required={pay.tender !== 'CASH' && pay.tender !== 'DEPOSIT_DEDUCTION'}>
            <input style={INPUT} value={pay.ref} onChange={(e) => setPay({ ...pay, ref: e.target.value, error: undefined })} />
          </HmsField>
          {data.shift?.counter_name && <HmsRow label="Posted to" value={data.shift.counter_name} last />}
        </HmsModal>
      )}

      <DischargeClearancePassModal isOpen={!!pass} onClose={() => setPass(null)} pass={pass} />
    </>
  );
};

