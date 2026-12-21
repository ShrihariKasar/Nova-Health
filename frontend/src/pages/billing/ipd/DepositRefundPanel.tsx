// Billing · give back an excess deposit (25 Nov 2026). Shown on the discharge settlement once the stay is cleared.
// Up to the cashier limit (₹5,000) the cashier pays it at once; above it the billing supervisor approves and the
// cashier pays it from My requests. It goes back the way it came in; another mode needs a reason.
import React, { useEffect, useState } from 'react';
import { Undo2, Printer } from 'lucide-react';
import { HmsButton, HmsField, HmsModal, HmsNotice, HmsRow, HmsSection, HmsBadge, INPUT } from '../../../components/hms';
import { billingService, DepositRefundStatus, RefundRequest } from '../../../services/billingService';
import { brandName } from '../../../components/onboarding/useHospitalBrand';
import { apiError } from '../executive/executiveUi';

const MODES = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'NETBANKING', label: 'Bank transfer' },
  { value: 'CHEQUE', label: 'Cheque' },
];
const REF_LABEL: Record<string, string> = { UPI: 'UPI reference', CARD: 'Card reversal approval code', NETBANKING: 'Bank transfer reference', CHEQUE: 'Cheque number' };
const STATUS_LABEL: Record<string, string> = { PENDING: 'With supervisor', ESCALATED: 'With Billing Admin', APPROVED: 'To pay out', AWAITING_ACCOUNTS: 'With Accounts' };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

export interface DepositRefundPanelProps {
  /** admission id or number */
  admission: string;
  patientName: string;
  ip: string;
  uhid: string;
  shiftOpen: boolean;
  notify: (message: string, tone?: 'success' | 'error') => void;
  money: (n: number | null | undefined) => string;
  refreshKey: string;
  onDone: () => void;
}

export const DepositRefundPanel: React.FC<DepositRefundPanelProps> = ({ admission, patientName, ip, uhid, shiftOpen, notify, money, refreshKey, onDone }) => {
  const [st, setSt] = useState<DepositRefundStatus | null>(null);
  const [draft, setDraft] = useState<{ amount: string; tender: string; modeReason: string; ref: string; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => billingService.getDepositRefund({ admission }).then(setSt).catch(() => setSt(null));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admission, refreshKey]);

  if (!st || (st.held <= 0 && !st.pending.length)) return null;

  const original = (st.original_tender || 'CASH').toUpperCase();
  const amt = draft ? Number(draft.amount) : 0;
  const within = amt > 0 && amt <= st.cashier_limit;
  const changed = !!draft && draft.tender !== original;
  const cash = draft?.tender === 'CASH';

  const printVoucher = (r: RefundRequest) => {
    const w = window.open('', '_blank', 'width=700,height=800');
    if (!w) return;
    const amount = money(Number(r.requested_amount));
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Deposit refund · ${esc(r.refundNumber)}</title><style>
      body{font:14px system-ui,sans-serif;margin:40px;color:#111}h1{font-size:18px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin:18px 0}
      td{padding:8px;border-bottom:1px solid #ddd}td.r{text-align:right;font-weight:600}.sig{display:flex;gap:40px;margin-top:60px}
      .sig div{flex:1;border-top:1px solid #111;padding-top:6px;font-size:12px}</style></head><body>
      <h1>${brandName('North Hospital')} · Deposit refund voucher</h1><div>${esc(r.refundNumber)} · ${new Date().toLocaleString('en-IN')}</div>
      <table>
        <tr><td>Patient</td><td class="r">${esc(patientName)} · ${esc(uhid)}</td></tr>
        <tr><td>Admission</td><td class="r">${esc(ip)}</td></tr>
        <tr><td>Deposit</td><td class="r">${esc(r.depositNumber || '')}</td></tr>
        <tr><td>Paid back by</td><td class="r">${esc(r.disbursed_tender || r.original_tender || 'CASH')}${r.disbursed_reference ? ` · ${esc(r.disbursed_reference)}` : ''}</td></tr>
        <tr><td><strong>Amount refunded</strong></td><td class="r">${amount}</td></tr>
      </table>
      <div>Received the above amount as the refund of my excess deposit.</div>
      <div class="sig"><div>Patient / attendant signature &amp; name</div><div>Cashier</div></div>
      <script>window.print()</script></body></html>`);
    w.document.close();
  };

  const save = async () => {
    if (!draft) return;
    if (!(amt > 0)) return setDraft({ ...draft, error: 'Enter the amount to refund.' });
    if (amt > st.refundable) return setDraft({ ...draft, error: `At most ${money(st.refundable)} can be refunded.` });
    if (changed && draft.modeReason.trim().length < 5) return setDraft({ ...draft, error: `The deposit came in by ${original.toLowerCase()}: say why it goes back another way.` });
    if (within && !cash && draft.ref.trim().length < 4) return setDraft({ ...draft, error: `Enter the ${REF_LABEL[draft.tender].toLowerCase()}.` });
    if (within && cash && !shiftOpen) return setDraft({ ...draft, error: 'Open your counter shift: the cash comes from your drawer.' });
    setBusy(true);
    try {
      const out = await billingService.refundDeposit({
        admission, amount: amt, tender: draft.tender, mode_reason: draft.modeReason.trim() || undefined,
        reference: draft.ref.trim() || undefined, reason: 'Excess deposit returned at discharge',
      });
      const r = out.refund_request;
      if (out.paid) {
        notify(`${r.refundNumber}: ${money(amt)} refunded to ${patientName} by ${draft.tender.toLowerCase()}. Get the voucher signed.`);
        printVoucher({ ...r, disbursed_tender: draft.tender, disbursed_reference: draft.ref.trim() });
      } else if (out.needs_supervisor) {
        notify(`${r.refundNumber}: ${money(amt)} sent to the billing supervisor. Pay it out from My requests once approved.`);
      } else {
        notify(`${r.refundNumber}: ${money(amt)} ready. Pay it out from My requests.`);
      }
      setDraft(null);
      await load();
      onDone();
    } catch (e) {
      setDraft({ ...draft, error: apiError(e, 'The refund could not be raised') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <HmsSection title="Excess deposit">
        <HmsRow label="Deposit still held" value={money(st.held)} hint={st.deposits.map((d) => `${d.deposit_number} · ${d.tender.toLowerCase()}`).join(' · ') || undefined} />
        {st.pending.map((p) => (
          <HmsRow key={p.refund_number} label={`Refund ${p.refund_number}`} value={<span style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>{money(p.amount)} <HmsBadge tone="amber">{STATUS_LABEL[p.status] || p.status}</HmsBadge></span>} />
        ))}
        <HmsRow label={<strong>Can go back now</strong>} value={<strong>{money(st.refundable)}</strong>}
          hint={st.blocked || `By ${original.toLowerCase()}, the way it came in · up to ${money(st.cashier_limit)} without the supervisor`}
          last={st.refundable <= 0} />
        {st.refundable > 0 && (
          <div style={{ paddingTop: '10px' }}>
            <HmsButton variant="primary" icon={Undo2} block onClick={() => setDraft({ amount: String(st.refundable), tender: original, modeReason: '', ref: '' })}>
              Refund excess deposit · {money(st.refundable)}
            </HmsButton>
          </div>
        )}
      </HmsSection>

      {draft && (
        <HmsModal
          title={`Refund ${amt > 0 ? money(amt) : 'deposit'} to ${patientName}`}
          description={`${ip} · ${uhid}. Up to ${money(st.refundable)} is left after every bill.`}
          onClose={() => setDraft(null)}
          busy={busy}
          footer={
            <>
              <HmsButton onClick={() => setDraft(null)} disabled={busy} data-autofocus>
                Cancel
              </HmsButton>
              <HmsButton variant="primary" icon={within ? Printer : Undo2} onClick={() => void save()} disabled={busy}>
                {busy ? 'Saving…' : within ? (cash ? 'Pay from drawer & print voucher' : 'Record refund & print voucher') : 'Send to supervisor'}
              </HmsButton>
            </>
          }
        >
          {draft.error && <HmsNotice tone="red">{draft.error}</HmsNotice>}
          <HmsField label="Amount" required hint={amt > st.cashier_limit ? `Above ${money(st.cashier_limit)}: the billing supervisor approves it first` : `Up to ${money(st.cashier_limit)} you refund it yourself`}>
            <input type="number" min={0} step="1" max={st.refundable} style={INPUT} value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value, error: undefined })} />
          </HmsField>
          <HmsField label="Pay back by" required hint={`The deposit came in by ${original.toLowerCase()}`}>
            <div role="radiogroup" aria-label="Pay back by" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {MODES.map((m) => (
                <HmsButton key={m.value} role="radio" aria-checked={draft.tender === m.value} variant={draft.tender === m.value ? 'primary' : 'secondary'} onClick={() => setDraft({ ...draft, tender: m.value, error: undefined })}>
                  {m.label}{m.value === original ? ' (original)' : ''}
                </HmsButton>
              ))}
            </div>
          </HmsField>
          {changed && (
            <HmsField label="Why another way" required hint="Goes to the audit trail">
              <input style={INPUT} value={draft.modeReason} onChange={(e) => setDraft({ ...draft, modeReason: e.target.value, error: undefined })} placeholder="e.g. Card reversal failed; patient asked for cash" />
            </HmsField>
          )}
          {within && !cash && (
            <HmsField label={REF_LABEL[draft.tender]} required>
              <input style={INPUT} value={draft.ref} onChange={(e) => setDraft({ ...draft, ref: e.target.value, error: undefined })} />
            </HmsField>
          )}
          {within && cash && <HmsNotice tone="amber">{shiftOpen ? 'The cash comes from your drawer. Hand it over after the attendant signs the voucher.' : 'Open your counter shift first: the cash comes from your drawer.'}</HmsNotice>}
          {!within && amt > 0 && <HmsNotice tone="blue">It goes to the billing supervisor (and Accounts if it is large). Once approved, pay it out from My requests.</HmsNotice>}
        </HmsModal>
      )}
    </>
  );
};
