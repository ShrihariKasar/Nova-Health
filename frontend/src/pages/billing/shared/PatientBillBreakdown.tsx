// Billing · the detailed bill for one patient, shared by the cashier counter and the IPD & TPA desk.
// Why the bill is what it is: every charge by department (bed / ICU day by day), its state, and the money received
// (advances with their tender). Reads the same patient account the cashier collects against, so both desks agree.
import React, { useCallback, useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { HmsBadge, HmsButton, HmsRow, HmsSection, HMS } from '../../../components/hms';
import { billingService } from '../../../services/billingService';
import type { PatientAccount, PatientAccountLine } from '../../../services/billingService';
import { deptName } from '../cashier/cashierDeskData';
import { brandName } from '../../../components/onboarding/useHospitalBrand';

const LINE_LABEL: Record<PatientAccountLine['state'], string> = { PAID: 'Paid', UNPAID: 'Unpaid', RUNNING: 'IPD bill', UNBILLED: 'Not billed', EXPECTED: 'Expected' };
const LINE_TONE: Record<PatientAccountLine['state'], 'green' | 'amber' | 'blue' | 'gray'> = { PAID: 'green', UNPAID: 'amber', RUNNING: 'blue', UNBILLED: 'gray', EXPECTED: 'gray' };
const KIND_LABEL: Record<string, string> = {
  BED_TARIFF: 'Bed / room', NURSING_CARE: 'Nursing care', RESIDENT_ROUNDS: 'Resident rounds', ATTENDANT_SERVICE: 'Attendant',
  EQUIPMENT_RENTAL: 'Equipment', CONSULTATION_VISIT: 'Doctor visit', OT_PROCEDURE: 'Surgery', LAB_TEST: 'Lab test',
  PHARMACY_ISSUE: 'Medicine issue', BLOOD_TRANSFUSION: 'Blood transfusion',
};
const mono: React.CSSProperties = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '12px' };
const day = (iso: string) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '—');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

/** A line's "why": when, which bill it sits on, and quantity × price where it is per unit (a bed-day, a dose). */
const why = (l: PatientAccountLine, money: (n: number) => string) =>
  [day(l.date), l.kind ? KIND_LABEL[l.kind] || l.kind : null, l.code || null, l.qty > 1 || l.unit_price ? `${l.qty} × ${money(l.unit_price ?? l.amount / (l.qty || 1))}` : null, l.source]
    .filter(Boolean)
    .join(' · ');

export interface PatientBillBreakdownProps {
  uhid: string;
  patientName: string;
  money: (n: number) => string;
  /** Pass the account when the screen already has it (the cashier); otherwise it is loaded here. */
  account?: PatientAccount;
  /** Changes when money moves, so a loaded account is read again. */
  refreshKey?: string | number;
  defaultOpen?: boolean;
}

export const PatientBillBreakdown: React.FC<PatientBillBreakdownProps> = ({ uhid, patientName, money, account, refreshKey, defaultOpen = true }) => {
  const [loaded, setLoaded] = useState<PatientAccount | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    if (account) return;
    billingService.getCashierPatientWorkspace(uhid).then((w) => { setLoaded(w.account); setError(''); }).catch(() => setError('The detailed bill could not be loaded.'));
  }, [uhid, account]);
  useEffect(() => { load(); }, [load, refreshKey]);

  const acct = account || loaded;
  if (!acct) return <HmsSection title="Detailed bill"><HmsRow label={error || 'Loading the detailed bill…'} last /></HmsSection>;

  const received = acct.deposits.reduce((s, d) => s + d.amount, 0);

  const print = () => {
    const w = window.open('', '_blank', 'width=900,height=1000');
    if (!w) return;
    const rows = acct.departments.map((d) => {
      const ls = acct.lines.filter((l) => l.department === d.department);
      return `<tr class="dept"><td colspan="4">${esc(deptName(d.department))}</td><td class="r">${money(d.total)}</td></tr>`
        + ls.map((l) => `<tr><td>${day(l.date)}</td><td>${esc(l.description)}</td><td>${l.qty}</td><td>${esc(LINE_LABEL[l.state])}</td><td class="r">${money(l.amount)}</td></tr>`).join('');
    }).join('');
    const deps = acct.deposits.map((d) => `<tr><td>${day(d.date)}</td><td>${esc(d.deposit_number)}</td><td>${esc(d.mode.replace(/_/g, ' '))}</td><td>${esc(d.received_by || '')}</td><td class="r">${money(d.amount)}</td></tr>`).join('');
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Detailed bill · ${esc(patientName)}</title><style>
      body{font:13px system-ui,sans-serif;margin:32px;color:#111}h1{font-size:18px;margin:0}table{width:100%;border-collapse:collapse;margin-top:12px}
      td,th{padding:6px 8px;border-bottom:1px solid #ddd;text-align:left}.r{text-align:right}.dept td{background:#f3f4f6;font-weight:600}
      .tot td{font-weight:700;border-top:2px solid #111}</style></head><body>
      <h1>${brandName('North Hospital')} · Detailed bill</h1><div>${esc(patientName)} · ${esc(uhid)} · printed ${new Date().toLocaleString('en-IN')}</div>
      <table><tr><th>Date</th><th>Charge</th><th>Qty</th><th>Status</th><th class="r">Amount</th></tr>${rows}
      <tr class="tot"><td colspan="4">Total charges</td><td class="r">${money(acct.gross_due + acct.paid_total)}</td></tr></table>
      <h3>Payments received</h3><table><tr><th>Date</th><th>Receipt</th><th>Mode</th><th>Received by</th><th class="r">Amount</th></tr>${deps || '<tr><td colspan="5">No advance taken</td></tr>'}
      <tr><td colspan="4">Paid on invoices</td><td class="r">${money(acct.paid_total)}</td></tr></table>
      <table><tr class="tot"><td>${acct.refundable > 0 ? 'Refundable to the patient' : 'Remaining to pay'}</td><td class="r">${money(acct.refundable > 0 ? acct.refundable : acct.net_due)}</td></tr></table>
      <script>window.print()</script></body></html>`);
    w.document.close();
  };

  return (
    <>
      <HmsSection
        title={`Detailed bill · where the charges come from (${acct.lines.length})`}
        defaultOpen={defaultOpen}
        right={<HmsButton size="sm" variant="ghost" icon={Printer} onClick={print}>Print detailed bill</HmsButton>}
      >
        {acct.departments.map((d) => {
          const ls = acct.lines.filter((l) => l.department === d.department);
          const beds = ls.filter((l) => l.kind === 'BED_TARIFF');
          return (
            <div key={d.department} style={{ marginBottom: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: `1px solid ${HMS.border}`, fontWeight: 600, fontSize: '13px' }}>
                <span>{deptName(d.department)} · {d.count} charge{d.count === 1 ? '' : 's'}</span>
                <span>
                  {money(d.total)}
                  {d.expected > 0 && <span style={{ color: HMS.textSecondary, fontWeight: 400 }}> + {money(d.expected)} expected</span>}
                </span>
              </div>
              {beds.length > 1 && (
                <div style={{ fontSize: '12px', color: HMS.textSecondary, padding: '6px 0' }}>
                  {beds.length} bed-days {day(beds[0].date)} – {day(beds[beds.length - 1].date)} · {money(beds.reduce((s, l) => s + l.amount, 0))}
                </div>
              )}
              {ls.map((l, i) => (
                <HmsRow
                  key={`${l.source}-${l.date}-${i}`}
                  last={i === ls.length - 1}
                  label={l.description}
                  hint={why(l, money)}
                  value={
                    <span style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
                      <HmsBadge tone={LINE_TONE[l.state]}>{LINE_LABEL[l.state]}</HmsBadge>
                      <span style={{ color: l.state === 'EXPECTED' ? HMS.textSecondary : undefined }}>{money(l.amount)}</span>
                    </span>
                  }
                />
              ))}
            </div>
          );
        })}
        {!acct.lines.length && <HmsRow label="No charges yet" last />}
        {acct.expected_total > 0 && (
          <div style={{ fontSize: '12px', color: HMS.textSecondary, paddingTop: '6px' }}>
            Expected lines are for a surgery not closed yet; they join the bill when the surgeon closes the case.
          </div>
        )}
      </HmsSection>

      <HmsSection title={`Payments received (${acct.deposits.length})`} defaultOpen={defaultOpen} right={<span style={{ fontSize: '12px', color: HMS.textSecondary }}>{money(acct.advance_held)} still held</span>}>
        {acct.deposits.map((d) => (
          <HmsRow
            key={d.deposit_number}
            label={<span style={mono}>{d.deposit_number}</span>}
            hint={`${day(d.date)} · ${d.mode.replace(/_/g, ' ').toLowerCase()} · received by ${d.received_by || '—'}${d.admission_number ? ` · for ${d.admission_number}` : ''}${d.used > 0 ? ` · ${money(d.used)} set against bills` : ''}`}
            value={money(d.amount)}
          />
        ))}
        {!acct.deposits.length && <HmsRow label="No advance taken" />}
        <HmsRow label="Advances received" value={money(received)} />
        <HmsRow label="Paid on invoices" hint="Includes advances set against an invoice" value={money(acct.paid_total)} />
        <HmsRow
          last
          label={acct.refundable > 0 ? 'Refundable to the patient' : 'Remaining to pay'}
          value={<strong style={{ color: acct.refundable > 0 ? '#15803d' : acct.net_due > 0 ? '#b45309' : undefined }}>{money(acct.refundable > 0 ? acct.refundable : acct.net_due)}</strong>}
        />
      </HmsSection>
    </>
  );
};
