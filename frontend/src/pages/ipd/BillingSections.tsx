// Running bill of the IPD patient panel (HMS design, no pop-up). Sends exactly what RunningLedgerModal sent.
import React, { useCallback, useEffect, useState } from 'react';
import { Bed, Cpu, Plus, RefreshCw, Send } from 'lucide-react';
import { INPUT, HmsBadge, HmsButton, HmsField, HmsNotice, HmsToggle } from '../../components/hms';
import { ipdService } from '../../services/ipdService';
import type { InpatientAdmissionRecord, IPDRunningBillSummaryRecord, TpaClaimDetailRecord } from '../../services/ipdService';
import { Actions, Body, Choice, Grid, GridButton, Muted, SubHead, Table } from './sectionParts';

const rs = (n?: number | string | null) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const apiError = (e: unknown, fallback: string) => (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;
const CHARGE_TYPES: [string, string][] = [['OT_PROCEDURE', 'OT & procedure'], ['LAB_TEST', 'Lab / scan'], ['PHARMACY_ISSUE', 'Ward pharmacy'],
  ['CONSULTATION_VISIT', 'Specialist visit'], ['EQUIPMENT_RENTAL', 'Equipment rental'], ['ATTENDANT_SERVICE', 'Attendant service']];
const ATTENDANT: Record<string, [string, string, string]> = { EXTRA_BED: ['Extra cot / bed', 'Attendant Extra Folding Cot', '500'],
  MEAL_DIET: ['Attendant meal tray', 'Attendant Meal Tray', '250'], VISITOR_PASS: ['Extra visitor pass', 'Extra Visitor Pass', '100'] };
const ENHANCE_REASONS = ['Mid-stay clinical necessity / ICU escalation', 'ICU Escalation / Invasive Ventilation', 'Additional Surgical Exploration / Revision',
  'High-Alert Antimicrobial / Chemotherapy Therapy', 'Extended Length of Stay (Clinical Deterioration)', 'Blood Bank Multiple Components Transfusion'];

const Stat: React.FC<{ label: string; value: string; tone?: string }> = ({ label, value, tone }) => (
  <div style={{ border: '1px solid #E5E7EB', borderRadius: '8px', padding: '10px 12px' }}>
    <div style={{ fontSize: '12px', color: '#6B7280' }}>{label}</div>
    <div style={{ fontSize: '18px', fontWeight: 700, color: tone || '#111827' }}>{value}</div>
  </div>
);

export const RunningBillSection: React.FC<{ admission: InpatientAdmissionRecord; onChanged: () => void }> = ({ admission, onChanged }) => {
  const [bill, setBill] = useState<IPDRunningBillSummaryRecord | null>(null);
  const [tpa, setTpa] = useState<{ hasTpa: boolean; claim: TpaClaimDetailRecord | null }>({ hasTpa: false, claim: null });
  const [view, setView] = useState('ITEMS');
  const [filter, setFilter] = useState('ALL');
  const [cType, setCType] = useState('OT_PROCEDURE');
  const [cDesc, setCDesc] = useState('');
  const [cAmount, setCAmount] = useState('');
  const [cQty, setCQty] = useState(1);
  const [cCode, setCCode] = useState('');
  const [aType, setAType] = useState('EXTRA_BED');
  const [aDesc, setADesc] = useState(ATTENDANT.EXTRA_BED[1]);
  const [aAmount, setAAmount] = useState(ATTENDANT.EXTRA_BED[2]);
  const [aQty, setAQty] = useState(1);
  const [eAmount, setEAmount] = useState('25000');
  const [eReason, setEReason] = useState(ENHANCE_REASONS[0]);
  const [eJust, setEJust] = useState('');
  const [eAuto, setEAuto] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const load = useCallback(() => {
    ipdService.getRunningLedger(admission.id).then(setBill).catch((e) => setError(apiError(e, 'Could not load the bill.')));
    ipdService.getTpaClaim(admission.id).then((t) => setTpa({ hasTpa: t.has_tpa, claim: t.claim })).catch(() => undefined);
  }, [admission.id]);
  useEffect(load, [load]);
  const run = async (fn: () => Promise<unknown>, ok: string | ((x: any) => string), fail: string) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    setBusy(true); setError(''); setDone('');
    try { const x = await fn(); setDone(typeof ok === 'string' ? ok : ok(x)); load(); onChanged(); return true; }
    catch (e) { setError(apiError(e, fail)); return false; }
    finally { setBusy(false); }
  };

  const entries = bill?.entries || [];
  const shown = filter === 'ALL' ? entries : entries.filter((e) => e.item_type === filter);
  const types = Array.from(new Set(entries.map((e) => e.item_type)));
  const alert = bill?.alert_level;

  return (
    <Body>
      {bill && (
        <>
          <Grid cols="repeat(4, minmax(0, 1fr))">
            <Stat label="Bill so far" value={rs(bill.bill_total)} />
            <Stat label="Deposits held" value={rs(bill.total_deposit_balance)} />
            <Stat label={bill.has_tpa ? `Insurance (${bill.tpa_provider || 'TPA'})` : 'Insurance'} value={bill.has_tpa ? rs(bill.tpa_preauth_amount) : 'None'} />
            <Stat label="Balance due" value={rs(bill.net_balance)} tone={bill.net_balance > 0 ? '#B45309' : '#15803D'} />
          </Grid>
          {alert === 'DEPLETED_100' && <HmsNotice tone="red">Deposit used up: the bill is {rs(bill.shortfall_amount)} over the cover. Ask for a top-up of {rs(bill.topup_recommended)}.</HmsNotice>}
          {alert === 'WARNING_80' && <HmsNotice tone="amber">{bill.utilization_percent}% of the deposit and cover is used. Suggested top-up {rs(bill.topup_recommended)}.</HmsNotice>}
          <Muted>{bill.days_admitted} day(s) admitted · {bill.ward_name} {bill.bed_number || ''}</Muted>
        </>
      )}

      <Choice options={[['ITEMS', `Bill items (${entries.length})`], ['CHARGES', 'Add charges'], ...(tpa.hasTpa ? [['TPA', 'Insurance'] as [string, string]] : [])]}
        value={view} onChange={(v) => { setView(v); setError(''); setDone(''); }} />

      {view === 'ITEMS' && (
        <>
          {bill && bill.category_split.length > 0 && (
            <Table head={['Category', 'Amount']} rows={bill.category_split.map((c) => [c.label, rs(c.amount)])} />
          )}
          {types.length > 1 && <Choice options={[['ALL', 'All'], ...types.map((t) => [t, t.replace(/_/g, ' ').toLowerCase()] as [string, string])]} value={filter} onChange={setFilter} />}
          {shown.length === 0 ? <Muted>No items yet.</Muted> : (
            <Table head={['Date', 'Item', 'Qty', 'Rate', 'Amount', 'Type']} rows={shown.map((e) => [
              e.date, e.description, e.quantity, rs(e.unit_price), rs(e.amount), e.item_type_display || e.item_type.replace(/_/g, ' ').toLowerCase(),
            ])} />
          )}
        </>
      )}

      {view === 'CHARGES' && (
        <>
          <SubHead>Bed and equipment</SubHead>
          <Actions>
            <HmsButton variant="secondary" icon={Bed} disabled={busy} onClick={() => void run(() => ipdService.accrueBedCycles(admission.id),
              (x) => `Bed charges checked: ${x?.results?.[0]?.newly_accrued_cycles?.length || 0} new day(s) added.`, 'Could not add bed charges.')}>Add due bed charges</HmsButton>
            <HmsButton variant="secondary" icon={Cpu} disabled={busy} onClick={() => void run(() => ipdService.accrueBiomedicalEquipment(admission.id),
              (x) => `Equipment checked: ${x?.devices_accrued_count || 0} device(s), ${rs(x?.total_accrued_amount)}.`, 'Could not add equipment charges.')}>Add equipment charges</HmsButton>
          </Actions>

          <SubHead>Department or procedure charge</SubHead>
          <Grid cols="minmax(0, 1.4fr) minmax(0, 2fr) minmax(0, 1fr) minmax(0, 0.7fr) auto">
            <HmsField label="Type"><select style={INPUT} value={cType} onChange={(e) => setCType(e.target.value)}>{CHARGE_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></HmsField>
            <HmsField label="Description"><input style={INPUT} value={cDesc} onChange={(e) => setCDesc(e.target.value)} placeholder="e.g. wound dressing" /></HmsField>
            <HmsField label="Amount (₹)"><input type="number" style={INPUT} value={cAmount} onChange={(e) => setCAmount(e.target.value)} /></HmsField>
            <HmsField label="Qty"><input type="number" min={1} style={INPUT} value={cQty} onChange={(e) => setCQty(Number(e.target.value))} /></HmsField>
            <GridButton><HmsButton icon={Plus} disabled={busy || !cAmount} onClick={() => void run(() => ipdService.addRunningCharge(admission.id, {
              itemType: cType, description: cDesc || `${cType.replace('_', ' ')} charge`, amount: parseFloat(cAmount), serviceCode: cCode, quantity: cQty,
            }), 'Charge added to the bill.', 'Could not add the charge.').then((ok) => { if (ok) { setCDesc(''); setCAmount(''); setCCode(''); } })}>Add</HmsButton></GridButton>
          </Grid>
          <HmsField label="Service code"><input style={{ ...INPUT, maxWidth: '240px' }} value={cCode} onChange={(e) => setCCode(e.target.value)} placeholder="Optional" /></HmsField>

          <SubHead>Attendant</SubHead>
          <Grid cols="minmax(0, 1.4fr) minmax(0, 2fr) minmax(0, 1fr) minmax(0, 0.7fr) auto">
            <HmsField label="Item"><select style={INPUT} value={aType} onChange={(e) => { setAType(e.target.value); setADesc(ATTENDANT[e.target.value][1]); setAAmount(ATTENDANT[e.target.value][2]); }}>
              {Object.entries(ATTENDANT).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></HmsField>
            <HmsField label="Description"><input style={INPUT} value={aDesc} onChange={(e) => setADesc(e.target.value)} /></HmsField>
            <HmsField label="Amount (₹)"><input type="number" style={INPUT} value={aAmount} onChange={(e) => setAAmount(e.target.value)} /></HmsField>
            <HmsField label="Qty"><input type="number" min={1} style={INPUT} value={aQty} onChange={(e) => setAQty(Number(e.target.value))} /></HmsField>
            <GridButton><HmsButton icon={Plus} disabled={busy || !aAmount} onClick={() => void run(() => ipdService.postAttendantCharge(admission.id, {
              chargeType: aType, description: aDesc, amount: parseFloat(aAmount), quantity: aQty,
            }), 'Attendant charge added.', 'Could not add the attendant charge.')}>Add</HmsButton></GridButton>
          </Grid>

          <Actions>
            <HmsButton variant="secondary" icon={RefreshCw} disabled={busy} onClick={() => void run(() => ipdService.syncGl(admission.id),
              (x) => `Sent to Accounts: ${rs(x?.gross_accrued)}.`, 'Could not send to Accounts.')}>Send to Accounts</HmsButton>
          </Actions>
        </>
      )}

      {view === 'TPA' && (
        <>
          {tpa.claim && (
            <Table head={['Claim', 'Insurer / corporate', 'Policy', 'Pre-auth']} rows={[[tpa.claim.claim_number, tpa.claim.corporate_name, tpa.claim.policy_number,
              <HmsBadge key="p" tone="blue">{String(tpa.claim.pre_auth_status || '').replace(/_/g, ' ').toLowerCase()}</HmsBadge>]]} />
          )}
          <SubHead>Ask the insurer for more cover</SubHead>
          <Grid min={220}>
            <HmsField label="Extra amount (₹)"><input type="number" style={INPUT} value={eAmount} onChange={(e) => setEAmount(e.target.value)} /></HmsField>
            <HmsField label="Reason"><select style={INPUT} value={eReason} onChange={(e) => setEReason(e.target.value)}>{ENHANCE_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}</select></HmsField>
          </Grid>
          <HmsField label="Doctor's justification"><input style={INPUT} value={eJust} onChange={(e) => setEJust(e.target.value)} /></HmsField>
          <HmsToggle checked={eAuto} onChange={setEAuto} label="Record the insurer's approval now" showLabel />
          <Actions><HmsButton variant="primary" icon={Send} disabled={busy || !eAmount} onClick={() => void run(() => ipdService.requestTpaEnhancement(admission.id, {
            requestedAmount: parseFloat(eAmount), reason: eReason, doctorJustification: eJust, autoApprove: eAuto,
          }), (x) => `Request recorded: approved cover is now ${rs(x?.total_preauth_approved)}.`, 'Could not send the request.')}>Send request</HmsButton></Actions>
        </>
      )}
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      {done && <HmsNotice tone="green">{done}</HmsNotice>}
    </Body>
  );
};
