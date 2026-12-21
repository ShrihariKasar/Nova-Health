// Radiology delivery and closure (radiology plan, phase 6): the signed report PDF (print / open), handovers of the
// report, films and CDs, linking a patient login after an ID check (digital copy on the patient portal), checking a
// printed report's verification code, and the Billing-against-work reconciliation for the Radiology Admin.
import React, { useEffect, useState } from 'react';
import { BadgeCheck, Link2, PackageCheck, Printer, Search } from 'lucide-react';
import { PANEL, HmsBadge, HmsButton, HmsEmpty, HmsField, HmsModal, HmsNotice, HmsRow, HmsSection, HmsStatStrip, INPUT } from '../../../components/hms';
import { fileService } from '../../../services/fileService';
import { PAY_LABEL, radiologyDelivery, serverMessage } from '../../../services/radiologyService';
import type { RadOrder, RadState, Recon } from '../../../services/radiologyService';

type Notify = (message: string, tone?: 'success' | 'error') => void;
const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };
const COL: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '14px' };
const GRID2: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' };
const DESK = ['RADIOLOGY_FRONT_DESK', 'DEPARTMENT_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'];
const RELATIONS = ['SELF', 'SPOUSE', 'PARENT', 'CHILD', 'GUARDIAN', 'OTHER'];
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const useBusy = () => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>, fallback: string) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      return true;
    } catch (e) {
      setError(serverMessage(e, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
};

const HandoverDialog: React.FC<{ order: RadOrder; onClose: () => void; onDone: (m: string) => void }> = ({ order, onClose, onDone }) => {
  const reported = order.status === 'REPORTED';
  const [f, setF] = useState({ kind: reported ? 'PRINT' : 'CD', handedTo: '', relation: '', idChecked: '', note: '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const { busy, error, run } = useBusy();
  return (
    <HmsModal title="Record a handover" onClose={onClose} busy={busy} description={`${order.accession} · ${order.patient.name} (${order.patient.uhid}). Check the patient's identity before handing anything over.`}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="primary" icon={PackageCheck} disabled={busy || f.handedTo.trim().length < 3 || !f.relation || (f.relation !== 'SELF' && f.idChecked.trim().length < 4)}
          onClick={() => void run(async () => { await radiologyDelivery.handover(order.id, f); onDone('Handover recorded.'); onClose(); }, 'The handover could not be recorded.')}>{busy ? 'Saving…' : 'Record handover'}</HmsButton></>}>
      <div style={COL}>
        <div style={GRID2}>
          <HmsField label="What" htmlFor="ho-k" required>
            <select id="ho-k" style={INPUT} value={f.kind} onChange={set('kind')}>
              {reported && <option value="PRINT">Printed report</option>}<option value="FILM">Films</option><option value="CD">CD / DVD</option>
            </select>
          </HmsField>
          <HmsField label="Relation to the patient" htmlFor="ho-r" required>
            <select id="ho-r" style={INPUT} value={f.relation} onChange={set('relation')}><option value="">Choose…</option>{RELATIONS.map((r) => <option key={r} value={r}>{r.charAt(0) + r.slice(1).toLowerCase()}</option>)}</select>
          </HmsField>
          <HmsField label="Handed to" htmlFor="ho-w" required><input id="ho-w" style={INPUT} value={f.handedTo} onChange={set('handedTo')} /></HmsField>
          <HmsField label="ID checked" htmlFor="ho-i" required={f.relation !== 'SELF'} hint={f.relation !== 'SELF' ? 'Required when someone collects for the patient' : 'e.g. Aadhaar ending 4521'}>
            <input id="ho-i" style={INPUT} value={f.idChecked} onChange={set('idChecked')} /></HmsField>
        </div>
        <HmsField label="Note" htmlFor="ho-n"><input id="ho-n" style={INPUT} value={f.note} onChange={set('note')} /></HmsField>
        {!reported && <HmsNotice tone="amber">The report is not signed yet: only films or a CD can be handed over.</HmsNotice>}
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const PortalDialog: React.FC<{ order: RadOrder; onClose: () => void; onDone: (m: string) => void }> = ({ order, onClose, onDone }) => {
  const [q, setQ] = useState(order.patient.phone || '');
  const [found, setFound] = useState<{ id: string; name: string; email: string; phone: string | null }[] | null>(null);
  const [userId, setUser] = useState('');
  const [relation, setRelation] = useState('');
  const [idChecked, setId] = useState('');
  const { busy, error, run } = useBusy();
  return (
    <HmsModal title="Give the patient their report online" onClose={onClose} busy={busy} width={620}
      description="Link the patient's own portal login to this patient record. Do this only after checking their ID in person: the login then sees every signed report of this patient."
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="primary" icon={Link2} disabled={busy || !userId || !relation || idChecked.trim().length < 4}
          onClick={() => void run(async () => { await radiologyDelivery.linkPortal({ patientId: order.patient.id, userId, relation, idChecked }); onDone('Login linked: the report is on the patient portal.'); onClose(); }, 'The login could not be linked.')}>{busy ? 'Saving…' : 'Link login'}</HmsButton></>}>
      <div style={COL}>
        <HmsField label="Find the patient's login" htmlFor="pt-q" hint="E-mail or phone they registered with">
          <div style={{ display: 'flex', gap: '8px' }}>
            <input id="pt-q" style={INPUT} value={q} onChange={(e) => setQ(e.target.value)} />
            <HmsButton icon={Search} disabled={q.trim().length < 3} onClick={() => void radiologyDelivery.portalAccounts(q).then(setFound).catch(() => setFound([]))}>Search</HmsButton>
          </div>
        </HmsField>
        {found && (found.length === 0 ? <HmsEmpty>No patient login matches. The patient registers on the login page first.</HmsEmpty>
          : found.map((u, i) => <HmsRow key={u.id} label={u.name} hint={`${u.email}${u.phone ? ` · ${u.phone}` : ''}`} last={i === found.length - 1}
            value={<HmsButton size="sm" variant={userId === u.id ? 'primary' : undefined} onClick={() => setUser(u.id)}>{userId === u.id ? 'Chosen' : 'Choose'}</HmsButton>} />))}
        <div style={GRID2}>
          <HmsField label="Relation to the patient" htmlFor="pt-r" required><select id="pt-r" style={INPUT} value={relation} onChange={(e) => setRelation(e.target.value)}><option value="">Choose…</option>{RELATIONS.map((r) => <option key={r} value={r}>{r.charAt(0) + r.slice(1).toLowerCase()}</option>)}</select></HmsField>
          <HmsField label="ID checked in person" htmlFor="pt-i" required hint="e.g. Aadhaar ending 4521"><input id="pt-i" style={INPUT} value={idChecked} onChange={(e) => setId(e.target.value)} /></HmsField>
        </div>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

/** On the order detail: the report PDF, the verification code and the handovers. */
export const DeliveryPanel: React.FC<{ order: RadOrder; myRole: string; notify?: Notify; onChange?: () => void }> = ({ order, myRole, notify, onChange }) => {
  const [dialog, setDialog] = useState<'handover' | 'portal' | null>(null);
  const desk = DESK.includes(myRole);
  if (!['SCANNED', 'REPORTED'].includes(order.status)) return null;
  const done = (m: string) => { notify?.(m); onChange?.(); };
  return (
    <HmsSection title="Report & handover" right={desk ? <div style={{ display: 'flex', gap: '6px' }}>
      {order.reportPdf && <HmsButton size="sm" icon={Printer} onClick={() => fileService.open(order.reportPdf?.id || '').catch((e) => notify?.(serverMessage(e, 'The report could not be opened.'), 'error'))}>Open / print</HmsButton>}
      <HmsButton size="sm" icon={PackageCheck} onClick={() => setDialog('handover')}>Handover</HmsButton>
      {order.status === 'REPORTED' && <HmsButton size="sm" icon={Link2} onClick={() => setDialog('portal')}>Online copy</HmsButton>}</div> : undefined}>
      {order.status === 'REPORTED' ? <HmsRow label="Signed report" hint={order.reportPdf ? `Version ${order.reportPdf.version} · verification code ${order.verifyCode}` : 'Preparing the PDF…'} />
        : <HmsRow label="Report" hint="Not signed yet: films or a CD can be handed over; the report cannot." />}
      {(order.deliveries || []).map((d) => <HmsRow key={d.id} label={`${d.kindLabel}${d.kind === 'PRINT' || d.kind === 'DIGITAL' ? ` (v${d.version})` : ''}`}
        hint={`${d.handedTo}${d.relation !== 'SELF' ? ` · ${d.relation.toLowerCase()}` : ''}${d.idChecked ? ` · ID ${d.idChecked}` : ''} · ${d.by}, ${when(d.at)}`} />)}
      {dialog === 'handover' && <HandoverDialog order={order} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === 'portal' && <PortalDialog order={order} onClose={() => setDialog(null)} onDone={done} />}
    </HmsSection>
  );
};

/* ------------------------------------------------------------------ verification + reconciliation */

export const ClosureView: React.FC<{ state: RadState; notify?: Notify }> = ({ state }) => {
  const [code, setCode] = useState('');
  const [check, setCheck] = useState<Awaited<ReturnType<typeof radiologyDelivery.verify>> | null>(null);
  const [from, setFrom] = useState(daysAgo(6));
  const [to, setTo] = useState(today());
  const [recon, setRecon] = useState<Recon | null>(null);
  const [failed, setFailed] = useState('');
  const admin = ['DEPARTMENT_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'].includes(state.myRole);
  useEffect(() => {
    if (!admin) return;
    radiologyDelivery.reconcile(from, to).then((r) => { setRecon(r); setFailed(''); }).catch((e) => setFailed(serverMessage(e, 'Could not load.')));
  }, [admin, from, to]);
  const issues = recon?.rows.filter((r) => r.issues.length) || [];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ ...PANEL, padding: '18px 20px', maxWidth: '760px' }}>
        <HmsSection title="Check a printed report">
          <div style={{ display: 'flex', gap: '8px' }}>
            <input aria-label="Verification code" style={INPUT} placeholder="Verification code on the printout" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
            <HmsButton icon={BadgeCheck} disabled={code.trim().length < 6} onClick={() => void radiologyDelivery.verify(code.trim()).then(setCheck).catch(() => setCheck({ valid: false }))}>Check</HmsButton>
          </div>
          {check && (check.valid
            ? <HmsNotice tone="green">Genuine: {check.accession} · {check.patient} ({check.uhid}) · {check.study} · signed by {check.signedBy}, {when(check.signedAt || '')}. Current version {check.currentVersion}: a printout of an older version is out of date.</HmsNotice>
            : <HmsNotice tone="red">No report has this code. Treat the printout as not genuine.</HmsNotice>)}
        </HmsSection>
      </div>
      {admin && (
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="Billing reconciliation" right={<div style={{ display: 'flex', gap: '8px' }}>
            <input aria-label="From" type="date" style={{ ...INPUT, height: '32px', width: 'auto' }} value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
            <input aria-label="To" type="date" style={{ ...INPUT, height: '32px', width: 'auto' }} value={to} max={today()} onChange={(e) => setTo(e.target.value)} /></div>}>
            {failed ? <HmsNotice tone="red">{failed}</HmsNotice> : !recon ? <HmsEmpty>Loading…</HmsEmpty> : (
              <>
                <HmsStatStrip items={[
                  { label: 'Orders', value: String(recon.totals.orders) }, { label: 'Charged', value: `₹${recon.totals.charged.toLocaleString('en-IN')}` },
                  { label: 'Paid', value: `₹${recon.totals.paid.toLocaleString('en-IN')}` }, { label: 'Scanned / reported', value: `${recon.totals.scanned} / ${recon.totals.reported}` },
                  { label: 'To look at', value: String(recon.totals.issues), tone: recon.totals.issues ? 'amber' : 'green' },
                ]} />
                {issues.length === 0 ? <HmsEmpty>Billing and Radiology agree for this period.</HmsEmpty>
                  : issues.map((r, i) => <HmsRow key={r.id} last={i === issues.length - 1} label={`${r.accession} · ${r.patient} · ${r.study}`}
                    hint={`${r.issues.join(' · ')}${r.consumables.length ? ` · used ${r.consumables.map((c) => `${c.qty} × ${c.name}`).join(', ')}` : ''}`}
                    value={<HmsBadge tone={r.payment.state === 'PAID' ? 'green' : r.payment.state === 'CANCELLED' ? 'gray' : 'amber'}>{`${PAY_LABEL[r.payment.state]} · ₹${r.payment.amount}`}</HmsBadge>} />)}
              </>
            )}
          </HmsSection>
        </div>
      )}
    </div>
  );
};
