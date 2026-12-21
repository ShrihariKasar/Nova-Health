// Billing · Cashier — the discount, void and refund requests this cashier raised, the supervisor's decision on each,
// and paying an approved cash refund out of the drawer.
import React, { useState } from 'react';
import { ClipboardList, Banknote, Printer } from 'lucide-react';
import { HmsMasterDetail, HmsListRow, HmsBadge, HmsButton, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsDetailFooter, HmsSection, HmsRow, HmsNotice, HmsEmpty, HmsModal, HmsTone } from '../../../components/hms';
import { billingService } from '../../../services/billingService';
import { useCurrency } from '../../../config/currency';
import { apiError } from '../executive/executiveUi';
import { CashierDeskData, CashierRequestRow, fmtTime } from './cashierDeskData';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { brandName } from '../../../components/onboarding/useHospitalBrand';
import { refundVoucherHtml } from '../billRules';

export interface CashierRequestsViewProps {
  data: CashierDeskData;
  notify: (message: string, tone?: 'success' | 'error') => void;
  initialFilter?: string;
  initialSelect?: string;
  shiftOpen: boolean;
}

const STATUS: Record<string, { label: string; tone: HmsTone }> = {
  PENDING: { label: 'With supervisor', tone: 'amber' },
  APPROVED: { label: 'Approved', tone: 'green' },
  AWAITING_ACCOUNTS: { label: 'With Accounts', tone: 'blue' },
  REJECTED: { label: 'Rejected', tone: 'red' },
  DISBURSED: { label: 'Paid out', tone: 'gray' },
  WITHDRAWN: { label: 'Withdrawn', tone: 'gray' },
};
const PILLS = ['all', 'pay', 'PENDING', 'APPROVED', 'REJECTED'];

export const CashierRequestsView: React.FC<CashierRequestsViewProps> = ({ data, notify, initialFilter, initialSelect, shiftOpen }) => {
  const { format } = useCurrency();
  const list = data.requests;
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter && PILLS.includes(initialFilter) ? initialFilter : 'all');
  const [selected, setSelected] = useState<string | null>(initialSelect ? `q:${initialSelect}` : null);
  const [payOut, setPayOut] = useState<CashierRequestRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [reversalRef, setReversalRef] = useState('');
  const isCash = (r: CashierRequestRow | null) => !r || (r.tender || 'CASH') === 'CASH';
  const v2 = useUiPrefs().theme === 'v2';
  // new look: the patient signs a refund voucher when the money goes back (approved to pay, or already paid out)
  const voucherFor = (r: CashierRequestRow) => v2 && r.type === 'Refund' && (r.payable || r.status === 'DISBURSED');
  const printVoucher = (r: CashierRequestRow) => {
    const w = window.open('', '_blank', 'width=700,height=800');
    if (!w) return notify('Allow pop-ups to print the voucher', 'error');
    w.document.write(refundVoucherHtml({
      hospital: brandName('North Hospital'), number: r.number, patient: r.patient || '—', uhid: r.uhid || '—', against: r.invoice || '—',
      paidBy: r.status === 'DISBURSED' ? r.detail : `${r.tender || 'CASH'} (to be paid)`, amount: format(r.amount),
      when: new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
    }));
    w.document.close();
  };

  const match = (r: CashierRequestRow, p: string) => (p === 'all' ? true : p === 'pay' ? r.payable : r.status === p);
  const q = search.trim().toLowerCase();
  const visible = list.filter((r) => match(r, pill) && (!q || [r.number, r.patient, r.uhid, r.invoice, r.type, r.reason].some((v) => (v || '').toLowerCase().includes(q))));
  const rows: HmsListRow[] = visible.map((r) => ({
    key: `q:${r.number}`,
    title: `${r.type} · ${r.patient || r.uhid || '—'}`,
    badge: r.payable ? <HmsBadge tone="blue">{isCash(r) ? 'Pay from drawer' : `Reverse to ${r.tender}`}</HmsBadge> : <HmsBadge tone={(STATUS[r.status] || STATUS.PENDING).tone}>{(STATUS[r.status] || { label: r.status }).label}</HmsBadge>,
    sub: `${r.number}${r.invoice ? ` · ${r.invoice}` : ''}`,
    metaLeft: r.detail,
    metaRight: format(r.amount),
  }));

  const confirmPay = async () => {
    if (!payOut) return;
    setBusy(true);
    try {
      const res = await billingService.payCashRefund(payOut.id, isCash(payOut) ? '' : reversalRef.trim());
      const note = res.credit_note?.credit_note_number || 'deposit refunded';   // an excess deposit has no credit note
      notify(isCash(payOut)
        ? `${payOut.number}: ${format(payOut.amount)} paid from your drawer · ${note}`
        : `${payOut.number}: ${format(payOut.amount)} reversed to the patient's ${payOut.tender} · ${note}`);
      setPayOut(null);
      setReversalRef('');
      await data.reload();
    } catch (e) {
      notify(apiError(e, 'The cash payout failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const renderDetail = (key: string | null) => {
    if (data.loading && !list.length) return <HmsEmpty>Loading your requests…</HmsEmpty>;
    const r = list.find((x) => `q:${x.number}` === key);
    if (!r) return <HmsEmpty>{list.length ? 'Select a request from the list.' : 'You have not raised any discount, void or refund requests.'}</HmsEmpty>;
    const st = STATUS[r.status] || { label: r.status, tone: 'blue' as HmsTone };
    return (
      <>
        <HmsDetailHeader icon={ClipboardList} title={`${r.type} request · ${r.number}`} badge={<HmsBadge tone={st.tone}>{st.label}</HmsBadge>} subtitle={`${r.patient || '—'}${r.uhid ? ` · ${r.uhid}` : ''}${r.invoice ? ` · ${r.invoice}` : ''}`} />
        <HmsStatStrip
          items={[
            { label: 'Amount', value: format(r.amount), note: r.type === 'Discount' ? 'Discount value' : r.type === 'Void' ? 'Invoice value' : 'To refund' },
            { label: 'Raised', value: fmtTime(r.at) },
            { label: 'Decision', value: st.label, tone: r.status === 'REJECTED' ? 'red' : r.status === 'APPROVED' ? 'green' : 'amber' },
            { label: 'Next step', value: r.payable ? (isCash(r) ? 'Pay out cash' : `Reverse to ${r.tender}`) : r.status === 'PENDING' || r.status === 'AWAITING_ACCOUNTS' ? 'Wait' : 'None', tone: r.payable ? 'amber' : 'default' },
          ]}
        />
        <HmsDetailBody>
          {r.payable && (isCash(r)
            ? <HmsNotice tone="amber">Approved. Pay {format(r.amount)} in cash from your drawer and get the patient to sign the voucher.</HmsNotice>
            : <HmsNotice tone="amber">Approved. Reverse {format(r.amount)} to the patient's {r.tender} on the terminal / gateway, then record its reference here.</HmsNotice>)}
          {r.status === 'AWAITING_ACCOUNTS' && <HmsNotice tone="blue">Above the Accounts limit: it is paid out once Accounts approves it.</HmsNotice>}
          {r.status === 'REJECTED' && <HmsNotice tone="red">{r.decisionNote}</HmsNotice>}
          <HmsSection title="Request">
            <HmsRow label="What" value={r.detail} />
            <HmsRow label="Reason" value={r.reason || '—'} />
            <HmsRow label="Supervisor" value={r.decisionNote || 'Not decided yet'} last />
          </HmsSection>
        </HmsDetailBody>
        {(r.payable || voucherFor(r)) && (
          <HmsDetailFooter>
            {voucherFor(r) && (
              <div style={{ width: '100%' }}>
                <HmsButton icon={Printer} block onClick={() => printVoucher(r)}>Print refund voucher</HmsButton>
              </div>
            )}
            {r.payable && <HmsButton variant="primary" icon={Banknote} block disabled={isCash(r) && !shiftOpen}
              title={!isCash(r) ? 'Record the card / UPI reversal' : shiftOpen ? 'Pay this refund from your drawer' : 'Open your counter shift to pay out cash'}
              onClick={() => setPayOut(r)}>
              {isCash(r) ? `Pay ${format(r.amount)} from drawer` : `Record ${r.tender} reversal of ${format(r.amount)}`}
            </HmsButton>}
          </HmsDetailFooter>
        )}
      </>
    );
  };

  return (
    <>
      <HmsMasterDetail
        listId="cashier-requests"
        title="My requests"
        description="Discounts, voids and refunds you raised, with the supervisor’s decision."
        total={list.length}
        rows={rows}
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search request, patient or invoice"
        pills={[
          { key: 'all', label: 'All', count: list.length },
          { key: 'pay', label: 'To pay out', count: list.filter((r) => r.payable).length, tone: 'amber' },
          { key: 'PENDING', label: 'With supervisor', count: list.filter((r) => r.status === 'PENDING').length },
          { key: 'APPROVED', label: 'Approved', count: list.filter((r) => r.status === 'APPROVED').length },
          { key: 'REJECTED', label: 'Rejected', count: list.filter((r) => r.status === 'REJECTED').length, tone: 'red' },
        ]}
        activePill={pill}
        onPill={(k) => {
          setPill(k);
          setSelected(null);
        }}
        selectedKey={selected}
        onSelect={setSelected}
        layout="table"
        tableHeaders={{ title: 'Request · patient', metaLeft: 'What', metaRight: 'Amount', badge: 'Status' }}
        primaryLabel="open request"
        detailLabel="Request"
        emptyText="No requests match this search or filter."
        renderDetail={renderDetail}
      />
      {payOut && (
        <HmsModal
          title={isCash(payOut) ? `Pay ${format(payOut.amount)} from your drawer?` : `Record the ${payOut.tender} reversal of ${format(payOut.amount)}`}
          description={isCash(payOut)
            ? `${payOut.number} · ${payOut.patient}. The drawer's expected cash goes down by this amount.`
            : `${payOut.number} · ${payOut.patient}. Do the reversal on the card terminal / UPI gateway first.`}
          onClose={() => setPayOut(null)}
          busy={busy}
          footer={
            <>
              <HmsButton onClick={() => setPayOut(null)} data-autofocus>
                Cancel
              </HmsButton>
              <HmsButton variant="primary" icon={Banknote} onClick={confirmPay} disabled={busy || (!isCash(payOut) && reversalRef.trim().length < 4)}>
                {busy ? 'Saving…' : isCash(payOut) ? 'Pay out' : 'Record reversal'}
              </HmsButton>
            </>
          }
        >
          {isCash(payOut) ? (
            <HmsNotice tone="amber">Hand the cash over only after the patient signs the refund voucher.</HmsNotice>
          ) : (
            <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px', fontWeight: 600 }}>
              Reversal reference (terminal approval code / UPI reference)
              <input value={reversalRef} onChange={(e) => setReversalRef(e.target.value)} autoFocus
                style={{ height: '38px', padding: '0 10px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '14px' }} />
            </label>
          )}
        </HmsModal>
      )}
    </>
  );
};
