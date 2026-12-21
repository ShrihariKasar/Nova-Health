// Billing · Supervisor — manual charges (F58). A charge entered at the counter without a department order is an
// exception: it carries the requester's reason and cannot be billed until a supervisor (not the requester) approves it.
import React, { useCallback, useEffect, useState } from 'react';
import { FilePlus2, Check, X } from 'lucide-react';
import { HmsMasterDetail, HmsListRow, HmsBadge, HmsButton, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsDetailFooter, HmsSection, HmsRow, HmsNotice, HmsEmpty, HmsField, HmsTone, TEXTAREA } from '../../../components/hms';
import { BillableChargeItem, ManualChargeQueue, billingService } from '../../../services/billingService';
import { useCurrency } from '../../../config/currency';
import { apiError } from '../executive/executiveUi';
import { ageText } from './supervisorMath';
import { MONO, fmtClock } from './supervisorDeskData';

export interface SupManualChargesViewProps {
  notify: (message: string, tone?: 'success' | 'error') => void;
  /** Lets the workspace show the waiting count in its navigation. */
  onCount?: (n: number) => void;
}

const STATUS: Record<string, { label: string; tone: HmsTone }> = {
  AWAITING_APPROVAL: { label: 'Awaiting approval', tone: 'amber' },
  PENDING: { label: 'Approved · billable', tone: 'green' },
  INVOICED: { label: 'Approved · billed', tone: 'green' },
  CANCELLED: { label: 'Rejected', tone: 'red' },
};
const MIN_REJECT = 5;

const minutesSince = (iso?: string | null) => (iso ? Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)) : 0);

export const SupManualChargesView: React.FC<SupManualChargesViewProps> = ({ notify, onCount }) => {
  const { format } = useCurrency();
  const [queue, setQueue] = useState<ManualChargeQueue | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('open');
  const [selected, setSelected] = useState<string | null>(null);
  const [note, setNote] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = await billingService.getManualChargeQueue();
      setQueue(q);
      setError('');
      onCount?.(q.pending.filter((c) => c.can_decide).length);
    } catch (e) {
      setError(apiError(e, 'Manual charges could not be loaded'));
    } finally {
      setLoading(false);
    }
  }, [onCount]);

  useEffect(() => {
    load();
  }, [load]);

  const all: BillableChargeItem[] = [...(queue?.pending || []), ...(queue?.decided || [])];
  const match = (c: BillableChargeItem, p: string) =>
    p === 'open' ? c.status === 'AWAITING_APPROVAL' && !!c.can_decide : p === 'mine' ? c.status === 'AWAITING_APPROVAL' && !c.can_decide : c.status !== 'AWAITING_APPROVAL';
  const q = search.trim().toLowerCase();
  const visible = all.filter((c) => match(c, pill) && (!q || [c.patientName, c.uhid, c.service_name, c.department, c.requested_by_name, c.manual_reason].some((v) => (v || '').toLowerCase().includes(q))));
  const rows: HmsListRow[] = visible.map((c) => {
    const st = STATUS[c.status] || { label: c.status, tone: 'gray' as HmsTone };
    return {
      key: c.id,
      title: c.patientName || c.uhid || 'Patient',
      badge: <HmsBadge tone={st.tone}>{st.label}</HmsBadge>,
      sub: (
        <>
          {c.department} · {c.service_name} · {c.requested_by_name || '—'}
        </>
      ),
      metaLeft: c.status === 'AWAITING_APPROVAL' ? `Waiting ${ageText(minutesSince(c.created_at))}` : `Decided by ${c.decided_by_name || '—'}`,
      metaRight: format(Number(c.total_amount)),
    };
  });

  const decide = async (c: BillableChargeItem, action: 'APPROVE' | 'REJECT', noteText: string) => {
    setBusy(true);
    try {
      await billingService.decideManualCharge(c.id, action, noteText.trim());
      notify(
        action === 'APPROVE'
          ? `${c.service_name} approved · ${format(Number(c.total_amount))} is now billable for ${c.patientName || c.uhid}`
          : `${c.service_name} rejected · ${c.requested_by_name || 'the requester'} sees the reason`
      );
      setSelected(null);
      await load();
    } catch (e) {
      notify(apiError(e, 'The decision failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const renderDetail = (key: string | null) => {
    if (loading && !queue) return <HmsEmpty>Loading manual charges…</HmsEmpty>;
    if (error && !queue) return <HmsNotice tone="red">{error}</HmsNotice>;
    const sel = all.find((c) => c.id === key);
    if (!sel) return <HmsEmpty>{all.length ? 'Select a charge from the list.' : 'No manual charges waiting or decided today.'}</HmsEmpty>;
    const noteText = note[sel.id] || '';
    const st = STATUS[sel.status] || { label: sel.status, tone: 'gray' as HmsTone };
    const waiting = sel.status === 'AWAITING_APPROVAL';
    const rejectDisabled = noteText.trim().length < MIN_REJECT;

    return (
      <>
        <HmsDetailHeader
          icon={FilePlus2}
          title={`Manual charge · ${sel.patientName || sel.uhid}`}
          badge={<HmsBadge tone={st.tone}>{st.label}</HmsBadge>}
          subtitle={
            <>
              <span style={MONO}>{sel.uhid}</span> · {sel.department} · {sel.service_name}
            </>
          }
        />
        <HmsStatStrip
          items={[
            { label: 'Amount', value: format(Number(sel.total_amount)), note: `${sel.quantity} × ${format(Number(sel.unit_price))}` },
            { label: 'Department', value: sel.department, note: sel.service_code || 'No tariff code' },
            { label: waiting ? 'Waiting' : 'Decided', value: waiting ? ageText(minutesSince(sel.created_at)) : fmtClock(sel.decided_at || ''), tone: waiting ? 'amber' : 'default' },
            { label: 'Department order', value: 'None', tone: 'red', note: 'Entered at the counter' },
          ]}
        />
        <HmsDetailBody>
          {waiting && sel.can_decide && (
            <HmsNotice tone="amber">
              No {sel.department.toLowerCase()} order backs this charge. Approve only if you have checked the service was given (for example the casualty register); it then becomes billable at the counter.
            </HmsNotice>
          )}
          {waiting && !sel.can_decide && <HmsNotice tone="blue">You raised this charge, so another supervisor must decide it.</HmsNotice>}

          <HmsSection title="Request">
            <HmsRow label="Reason" value={`“${sel.manual_reason || '—'}”`} />
            <HmsRow label="Raised" value={`${fmtClock(sel.created_at)} by ${sel.requested_by_name || '—'}`} last />
          </HmsSection>

          {waiting && sel.can_decide ? (
            <HmsSection title="Your decision" padded>
              <HmsField label="Decision note" htmlFor="sup-manual-note" hint={`Required to reject (at least ${MIN_REJECT} characters).`}>
                <textarea id="sup-manual-note" style={TEXTAREA} value={noteText} placeholder="What you checked" onChange={(e) => setNote((n) => ({ ...n, [sel.id]: e.target.value }))} />
              </HmsField>
            </HmsSection>
          ) : (
            !waiting && (
              <HmsNotice tone={sel.status === 'CANCELLED' ? 'red' : 'green'}>
                {sel.status === 'CANCELLED' ? 'Rejected' : 'Approved'} by {sel.decided_by_name || '—'}
                {sel.decision_note ? ` · ${sel.decision_note}` : ''}
                {sel.invoiceNumber ? ` · billed on ${sel.invoiceNumber}` : ''}
              </HmsNotice>
            )
          )}
        </HmsDetailBody>
        {waiting && sel.can_decide && (
          <HmsDetailFooter>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
              <HmsButton variant="danger" icon={X} block disabled={busy || rejectDisabled} onClick={() => decide(sel, 'REJECT', noteText)} title={rejectDisabled ? 'Add a note to reject' : 'Reject this charge'}>
                Reject
              </HmsButton>
              <HmsButton variant="primary" icon={Check} block disabled={busy} onClick={() => decide(sel, 'APPROVE', noteText)}>
                Approve charge
              </HmsButton>
            </div>
          </HmsDetailFooter>
        )}
      </>
    );
  };

  const pending = queue?.pending || [];
  return (
    <HmsMasterDetail
      layout="table"
      tableHeaders={{ title: 'Patient', metaLeft: 'Waiting · decided', metaRight: 'Amount', badge: 'Status' }}
      listId="sup-manual-charges"
      title="Manual charges"
      description="Charges entered at the counter without a department order. They stay off the bill until a supervisor other than the requester approves them."
      total={all.length}
      rows={rows}
      search={search}
      onSearch={setSearch}
      searchPlaceholder="Search patient, service, department or requester"
      pills={[
        { key: 'open', label: 'To decide', count: pending.filter((c) => c.can_decide).length },
        { key: 'mine', label: 'Raised by me', count: pending.filter((c) => !c.can_decide).length, tone: 'amber' },
        { key: 'decided', label: 'Decided today', count: (queue?.decided || []).length },
      ]}
      activePill={pill}
      onPill={(k) => {
        setPill(k);
        setSelected(null);
      }}
      selectedKey={selected}
      onSelect={setSelected}
      primaryLabel="decide"
      detailLabel="Manual charge"
      emptyText="No manual charges match this search or filter."
      renderDetail={renderDetail}
    />
  );
};
