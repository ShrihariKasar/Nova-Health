// Emergency phase 6 (emergency plan rules E2 and E9): the running ED bill and the MLC register.
// The bill is Billing's own records (charges, invoices, payments, deposits, discount approvals) read for one visit; it
// never blocks care. Only the ED cashier takes money, on their own open counter shift. A waiver (free care, scheme,
// MLC, staff) is a Billing discount approval that a billing supervisor decides. The MLC section opens the visit's
// medico-legal record and records the police intimation. The server enforces every rule; this only follows it.
import React, { useCallback, useEffect, useState } from 'react';
import { Gavel, IndianRupee, Receipt, Shield, Wallet } from 'lucide-react';
import { HMS, INPUT, SECTION_LABEL, TEXTAREA, HmsBadge, HmsButton, HmsEmpty, HmsField, HmsNotice } from '../../components/hms';
import { EdFrame } from './EdFrame';
import type { HmsTone } from '../../components/hms';
import { RoleType } from '../../types';
import { edError, emergencyService } from '../../services/emergencyService';
import type { BillStatus, EdBill, EdBillRow, EdLegalRow, EdVisitDetail, IncidentType, Tender, WaiverKind } from '../../services/emergencyService';

type Run = (fn: () => Promise<unknown>, msg: string) => Promise<void>;
const ADMINS = [RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN];
const isCashier = (r: RoleType) => [RoleType.CASHIER, ...ADMINS].includes(r);
const BOX: React.CSSProperties = { border: `1px solid ${HMS.border}`, borderRadius: '10px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' };
const ROW: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '13px' };
const rupees = (s: string) => `₹${Number(s).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STATUS: Record<BillStatus, [string, HmsTone]> = {
  OPEN: ['Running', 'blue'], OUTSTANDING: ['Due', 'red'], SETTLED: ['Settled', 'green'], TO_IPD: ['On the IPD bill', 'amber'], NO_CHARGES: ['No charges', 'gray'],
};
const TENDERS: [Tender, string][] = [['CASH', 'Cash'], ['UPI', 'UPI'], ['CARD', 'Card'], ['NETBANKING', 'Netbanking'], ['CHEQUE', 'Cheque'], ['DEPOSIT_DEDUCTION', 'From deposit']];
const WAIVERS: [WaiverKind, string][] = [['MLC', 'MLC free care'], ['SCHEME', 'Government scheme'], ['CHARITY', 'Charity / free care'], ['STAFF', 'Staff concession']];
const INCIDENTS: [IncidentType, string][] = [
  ['RTA', 'Road traffic accident'], ['ASSAULT', 'Assault'], ['BURNS', 'Burns'], ['POISONING', 'Poisoning'], ['FALL', 'Fall from height'],
  ['SEXUAL_ASSAULT', 'Sexual assault'], ['SELF_HARM', 'Self-harm / suicide attempt'], ['BROUGHT_DEAD', 'Brought dead'], ['OTHER', 'Other'],
];

// ---------------------------------------------------------------- the bill (visit panel)

export const BillSection: React.FC<{ v: EdVisitDetail; role: RoleType; busy: boolean; run: Run }> = ({ v, role, busy, run }) => {
  const [b, setB] = useState<EdBill | null>(null);
  const [error, setError] = useState('');
  const [shift, setShift] = useState<{ open: boolean; counter: string | null } | null>(null);
  const [pay, setPay] = useState<{ tenderMode: Tender; amount: string; reference: string }>({ tenderMode: 'CASH', amount: '', reference: '' });
  const [deposit, setDeposit] = useState('');
  const [waiver, setWaiver] = useState<{ kind: WaiverKind; reason: string; percent: string } | null>(null);
  const [details, setDetails] = useState(false);
  const cashier = isCashier(role);
  const canWaive = cashier || role === RoleType.DEPARTMENT_ADMIN;

  const load = useCallback(() => {
    emergencyService.bill(v.id).then(setB).catch((e) => setError(edError(e, 'Could not load the bill.')));
    if (cashier) emergencyService.shift().then(setShift).catch(() => setShift(null));
  }, [v.id, cashier]);
  // the visit panel reloads after every action; reload the bill with it
  useEffect(() => { load(); }, [load, v]);

  const act = (fn: () => Promise<unknown>, msg: string) => run(fn, msg).then(load);
  if (!b) return <section style={BOX}><div style={SECTION_LABEL}>ED bill</div>{error ? <HmsNotice tone="red">{error}</HmsNotice> : <HmsEmpty>Loading…</HmsEmpty>}</section>;
  const [label, tone] = STATUS[b.status];
  const t = b.totals;
  const due = Number(t.due) > 0;

  return (
    <section style={BOX}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <div style={SECTION_LABEL}>ED bill — never holds up treatment</div>
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          <HmsBadge tone={tone}>{label.toUpperCase()}</HmsBadge>
          <HmsButton size="sm" variant="secondary" icon={Receipt} onClick={() => setDetails((x) => !x)}>{details ? 'Hide lines' : 'Show lines'}</HmsButton>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: '8px', fontSize: '13px' }}>
        {[['Charges', t.gross], ['Paid', t.paid], ['Due', t.due], ['Deposit held', t.depositHeld]].map(([k, x]) => (
          <div key={k} style={{ border: `1px solid ${HMS.border}`, borderRadius: '8px', padding: '8px 10px' }}>
            <div style={{ color: HMS.textSecondary, fontSize: '12px' }}>{k}</div><b>{rupees(x)}</b>
          </div>
        ))}
      </div>
      {b.status === 'TO_IPD' && <HmsNotice tone="amber">Admitted: these charges and the deposit are on the IPD running bill — settle them there.</HmsNotice>}

      {details && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {b.lines.map((l) => (
            <div key={l.id} style={ROW}><span>{l.name} <span style={{ color: HMS.textSecondary }}>· {l.department}{l.invoice ? ` · ${l.invoice}` : ''}</span></span><b>{rupees(l.amount)}</b></div>
          ))}
          {b.orders.filter((o) => !o.amount).map((o) => (
            <div key={o.id} style={{ ...ROW, color: HMS.textSecondary }}><span>{o.name}</span><span>{o.note}</span></div>
          ))}
          {b.invoices.map((i) => (
            <div key={i.id} style={ROW}><span>Invoice {i.number} · {i.status.replace('_', ' ').toLowerCase()}{Number(i.discount) > 0 ? ` · waived ${rupees(i.discount)}` : ''}</span><span>{rupees(i.paid)} of {rupees(i.total)}</span></div>
          ))}
          {b.deposits.map((d) => <div key={d.number} style={ROW}><span>Deposit {d.number} · {d.tender}</span><span>{rupees(d.available)} left of {rupees(d.amount)}</span></div>)}
          {b.waivers.map((w) => <div key={w.id} style={ROW}><span>Waiver {w.number} · {w.reason}</span><HmsBadge tone={w.status === 'APPROVED' ? 'green' : w.status === 'REJECTED' ? 'red' : 'amber'}>{w.used ? 'USED' : w.status}</HmsBadge></div>)}
        </div>
      )}

      {cashier && b.status !== 'TO_IPD' && shift && !shift.open && (
        <HmsNotice tone="blue" action={<HmsButton size="sm" icon={Wallet} disabled={busy} onClick={() => void act(() => emergencyService.openShift('5000'), 'ED counter shift opened')}>Open shift</HmsButton>}>
          Open your counter shift at the ED desk to take money (close it at the Billing cashier desk).
        </HmsNotice>
      )}
      {cashier && b.status !== 'TO_IPD' && shift?.open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <select aria-label="Payment mode" style={{ ...INPUT, width: 'auto', height: '34px', fontSize: '13px' }} value={pay.tenderMode} onChange={(e) => setPay((s) => ({ ...s, tenderMode: e.target.value as Tender }))}>
              {TENDERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <input aria-label="Amount" placeholder={due ? `Amount (due ${t.due})` : 'Amount'} inputMode="decimal" style={{ ...INPUT, width: '150px', height: '34px', fontSize: '13px' }} value={pay.amount} onChange={(e) => setPay((s) => ({ ...s, amount: e.target.value }))} />
            {pay.tenderMode !== 'CASH' && pay.tenderMode !== 'DEPOSIT_DEDUCTION' && (
              <input aria-label="Reference" placeholder="Reference" style={{ ...INPUT, width: '150px', height: '34px', fontSize: '13px' }} value={pay.reference} onChange={(e) => setPay((s) => ({ ...s, reference: e.target.value }))} />
            )}
            <HmsButton size="sm" icon={IndianRupee} disabled={busy || (!due && Number(t.pending) <= 0)}
              onClick={() => void act(() => emergencyService.settle(v.id, pay.amount ? [{ ...pay }] : []), pay.amount ? `₹${pay.amount} received` : 'ED bill raised').then(() => setPay((s) => ({ ...s, amount: '', reference: '' })))}>
              {pay.amount ? 'Take payment' : 'Raise bill'}
            </HmsButton>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input aria-label="Deposit amount" placeholder="Deposit amount" inputMode="decimal" style={{ ...INPUT, width: '150px', height: '34px', fontSize: '13px' }} value={deposit} onChange={(e) => setDeposit(e.target.value)} />
            <HmsButton size="sm" variant="secondary" icon={Wallet} disabled={busy || !deposit}
              onClick={() => void act(() => emergencyService.deposit(v.id, { amount: deposit, tenderMode: pay.tenderMode === 'DEPOSIT_DEDUCTION' ? 'CASH' : pay.tenderMode, reference: pay.reference }), `Deposit ₹${deposit} taken`).then(() => setDeposit(''))}>
              Collect deposit
            </HmsButton>
          </div>
        </div>
      )}
      {canWaive && b.status !== 'TO_IPD' && Number(t.pending) > 0 && !waiver && (
        <div><HmsButton size="sm" variant="secondary" icon={Shield} disabled={busy} onClick={() => setWaiver({ kind: v.isMlc ? 'MLC' : 'CHARITY', reason: '', percent: '100' })}>Request waiver / free care</HmsButton></div>
      )}
      {waiver && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: '10px' }}>
          <HmsField label="Kind" required>
            <select aria-label="Waiver kind" style={INPUT} value={waiver.kind} onChange={(e) => setWaiver((w) => w && ({ ...w, kind: e.target.value as WaiverKind }))}>
              {WAIVERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </HmsField>
          <HmsField label="Percent of unbilled charges" required>
            <input aria-label="Waiver percent" inputMode="decimal" style={INPUT} value={waiver.percent} onChange={(e) => setWaiver((w) => w && ({ ...w, percent: e.target.value }))} />
          </HmsField>
          <div style={{ gridColumn: '1 / -1' }}>
            <HmsField label="Reason (a billing supervisor decides)" required>
              <textarea aria-label="Waiver reason" rows={2} style={TEXTAREA} value={waiver.reason} onChange={(e) => setWaiver((w) => w && ({ ...w, reason: e.target.value }))} />
            </HmsField>
          </div>
          <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '8px' }}>
            <HmsButton disabled={busy} onClick={() => void act(() => emergencyService.waiver(v.id, { kind: waiver.kind, reason: waiver.reason, percent: waiver.percent }), 'Waiver sent for approval').then(() => setWaiver(null))}>Send for approval</HmsButton>
            <HmsButton variant="secondary" disabled={busy} onClick={() => setWaiver(null)}>Cancel</HmsButton>
          </div>
        </div>
      )}
    </section>
  );
};

// ---------------------------------------------------------------- MLC (visit panel)

export const LegalSection: React.FC<{ v: EdVisitDetail; busy: boolean; run: Run }> = ({ v, busy, run }) => {
  const rec = v.legal;
  const [form, setForm] = useState({ incidentType: rec?.incidentType || 'OTHER', incidentLocation: rec?.incidentLocation || '', injuryNature: rec?.injuryNature || '', evidenceSealed: rec?.evidenceSealed || false });
  const [police, setPolice] = useState({ policeStation: rec?.policeStation || '', officer: rec?.officer || '' });
  const [editing, setEditing] = useState(false);

  if (!v.isMlc && !editing) {
    return (
      <section style={BOX}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={SECTION_LABEL}>Medico-legal</div>
          <HmsButton size="sm" variant="secondary" icon={Gavel} onClick={() => setEditing(true)}>Mark as MLC</HmsButton>
        </div>
      </section>
    );
  }
  return (
    <section style={BOX}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <div style={SECTION_LABEL}>Medico-legal {rec ? `· ${rec.mlcNumber}` : ''}</div>
        {rec && (rec.intimatedAt
          ? <HmsBadge tone="green">POLICE INFORMED {new Date(rec.intimatedAt).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</HmsBadge>
          : <HmsBadge tone="red" dot>POLICE NOT INFORMED</HmsBadge>)}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: '10px' }}>
        <HmsField label="Incident">
          <select aria-label="Incident type" style={INPUT} value={form.incidentType} onChange={(e) => setForm((f) => ({ ...f, incidentType: e.target.value as IncidentType }))}>
            {INCIDENTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </HmsField>
        <HmsField label="Where it happened">
          <input aria-label="Incident location" style={INPUT} value={form.incidentLocation} onChange={(e) => setForm((f) => ({ ...f, incidentLocation: e.target.value }))} />
        </HmsField>
        <div style={{ gridColumn: '1 / -1' }}>
          <HmsField label="Nature of injuries">
            <input aria-label="Nature of injuries" style={INPUT} value={form.injuryNature} onChange={(e) => setForm((f) => ({ ...f, injuryNature: e.target.value }))} />
          </HmsField>
        </div>
        <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13px' }}>
          <input type="checkbox" checked={form.evidenceSealed} onChange={(e) => setForm((f) => ({ ...f, evidenceSealed: e.target.checked }))} /> Evidence / clothes sealed
        </label>
        <div>
          <HmsButton size="sm" disabled={busy} onClick={() => void run(() => emergencyService.markMlc(v.id, form), rec ? 'MLC details saved' : 'Marked as MLC').then(() => setEditing(false))}>
            {rec ? 'Save details' : 'Mark as MLC'}
          </HmsButton>
        </div>
      </div>
      {rec && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <HmsField label="Police station" required>
            <input aria-label="Police station" style={{ ...INPUT, width: '200px' }} value={police.policeStation} onChange={(e) => setPolice((p) => ({ ...p, policeStation: e.target.value }))} />
          </HmsField>
          <HmsField label="Officer informed (name / badge)" required>
            <input aria-label="Officer informed" style={{ ...INPUT, width: '220px' }} value={police.officer} onChange={(e) => setPolice((p) => ({ ...p, officer: e.target.value }))} />
          </HmsField>
          <HmsButton size="sm" icon={Shield} disabled={busy || !police.policeStation || !police.officer}
            onClick={() => void run(() => emergencyService.intimate(v.id, police), 'Police intimation recorded')}>{rec.intimatedAt ? 'Correct intimation' : 'Police informed'}</HmsButton>
        </div>
      )}
    </section>
  );
};

// ---------------------------------------------------------------- lists (header actions)

export const BillsDialog: React.FC<{ onClose: () => void; onOpen: (visitId: string) => void; page?: boolean }> = ({ onClose, onOpen, page }) => {
  const [rows, setRows] = useState<EdBillRow[] | null>(null);
  const [all, setAll] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { emergencyService.bills(all).then(setRows).catch((e) => setError(edError(e))); }, [all]);
  return (
    <EdFrame page={page} title="ED bills" description="Open visits and last week's with money due" onClose={onClose} width={760}
      footer={<><HmsButton variant="secondary" onClick={() => setAll((x) => !x)}>{all ? 'Only with money due' : 'Show all'}</HmsButton>{!page && <HmsButton variant="secondary" onClick={onClose}>Close</HmsButton>}</>}>
      {error ? <HmsNotice tone="red">{error}</HmsNotice> : !rows ? <HmsEmpty>Loading…</HmsEmpty> : rows.length === 0 ? <HmsEmpty>No ED bills with money due.</HmsEmpty> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {rows.map((r) => {
            const [label, tone] = STATUS[r.status];
            return (
              <button key={r.visitId} type="button" onClick={() => onOpen(r.visitId)}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '10px 12px', border: `1px solid ${HMS.border}`, borderRadius: '8px', background: '#fff', cursor: 'pointer', textAlign: 'left' }}>
                <span style={{ fontSize: '14px' }}><b>{r.patient.name}</b> · {r.edNumber} · {r.patient.uhid}</span>
                <span style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13px' }}>
                  Due <b>{rupees(r.totals.due)}</b><HmsBadge tone={tone}>{label.toUpperCase()}</HmsBadge>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </EdFrame>
  );
};

export const MlcRegisterDialog: React.FC<{ onClose: () => void; onOpen: (visitId: string) => void; page?: boolean }> = ({ onClose, onOpen, page }) => {
  const [rows, setRows] = useState<EdLegalRow[] | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { emergencyService.mlcRegister(pending).then(setRows).catch((e) => setError(edError(e))); }, [pending]);
  return (
    <EdFrame page={page} title="MLC register" description="Every medico-legal ED visit and its police intimation" onClose={onClose} width={820}
      footer={<><HmsButton variant="secondary" onClick={() => setPending((x) => !x)}>{pending ? 'Show all' : 'Police not informed only'}</HmsButton>{!page && <HmsButton variant="secondary" onClick={onClose}>Close</HmsButton>}</>}>
      {error ? <HmsNotice tone="red">{error}</HmsNotice> : !rows ? <HmsEmpty>Loading…</HmsEmpty> : rows.length === 0 ? <HmsEmpty>No MLC records.</HmsEmpty> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {rows.map((r) => (
            <button key={r.mlcNumber} type="button" onClick={() => onOpen(r.visitId)}
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '10px 12px', border: `1px solid ${HMS.border}`, borderRadius: '8px', background: '#fff', cursor: 'pointer', textAlign: 'left', fontSize: '13px' }}>
              <span><b>{r.mlcNumber}</b> · {r.patientName} · {r.edNumber} · {r.incidentLabel}{r.incidentLocation ? ` · ${r.incidentLocation}` : ''}</span>
              {r.intimatedAt ? <HmsBadge tone="green">{r.policeStation} · {r.officer}</HmsBadge> : <HmsBadge tone="red" dot>POLICE NOT INFORMED</HmsBadge>}
            </button>
          ))}
        </div>
      )}
    </EdFrame>
  );
};
