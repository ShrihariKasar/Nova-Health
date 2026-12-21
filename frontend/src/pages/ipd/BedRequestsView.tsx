// IPD · Bed requests (bed-management plan Phase 4, decisions D2, D8, D9; 10 Nov 2026). The Ward Manager's queue:
// requests from the admission desk and referrals still waiting for a bed; reserve a suitable free bed in your wards
// (4 hours); reservations about to run out (last 30 minutes) with Extend (reason) and Cancel; emergency admissions
// from the ED waiting for you to confirm the handover. The server checks every rule.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BedDouble, CheckCircle2, Clock, X } from 'lucide-react';
import { HmsBadge, HmsButton, HmsCountChips, HmsEmpty, HmsField, HmsModal, HmsNotice, HmsRow, HmsSection, HmsTable, INPUT, PANEL, TEXTAREA } from '../../components/hms';
import type { HmsColumn, HmsTone } from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { T } from '../../styles/tokens';
import api from '../../services/api';

export type FreeBed = { id: string; number: string; type: string; wardId: string | null; ward: string; wardName: string; wardType: string };
export type BedReq = {
  id: string; number: string; status: string; urgency: string; patient: { id: string; name: string; uhid: string };
  wantedWardType: string; wantedBedType: string; notes: string; requestedBy: string; requestedAt: string;
  bed: { id: string; number: string; ward: string } | null; reservedBy: string | null; expiresAt: string | null; expiringSoon: boolean;
  extensions: number; override: { reason: string; receiving: string; by: string; admission: string } | null; canManage: boolean; canCancel: boolean;
};
type Referral = { id: string; patient: { id: string; name: string; uhid: string }; source: string; priority: string; wardType: string; diagnosis: string; at: string };
export type BedQueue = {
  canReserve: boolean; isAdmin: boolean; canRequest: boolean; canEmergencyAdmit: boolean; requests: BedReq[]; referrals: Referral[];
  handovers: BedReq[]; freeBeds: FreeBed[]; alerts: { waiting: number; expiringSoon: number; handovers: number }; reservationHours: number;
};
type Dialog = { kind: 'reserve'; req?: BedReq; ref?: Referral } | { kind: 'extend' | 'cancel'; req: BedReq } | null;

const URGENCY: Record<string, { label: string; tone: HmsTone }> = {
  STAT_EMERGENCY: { label: 'Emergency', tone: 'red' }, URGENT: { label: 'Urgent', tone: 'amber' }, ROUTINE: { label: 'Routine', tone: 'gray' },
};
const err = (e: unknown, f: string) => String((e as { response?: { data?: { error?: string } } })?.response?.data?.error || f);
export const timeLeft = (iso: string | null) => {
  if (!iso) return '';
  const m = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  if (m <= 0) return 'expired';
  return m < 60 ? `${m} min left` : `${Math.floor(m / 60)} h ${m % 60} min left`;
};
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const urgencyBadge = (u: string) => <HmsBadge tone={URGENCY[u]?.tone || 'gray'}>{URGENCY[u]?.label || u}</HmsBadge>;

export const BedRequestsView: React.FC<{ notify: (m: string, tone?: 'success' | 'error') => void; onChanged?: () => void }> = ({ notify, onChanged }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [stage, setStage] = useState<'waiting' | 'reserved' | 'handover'>('waiting'); // new look: one stage at a time
  const [data, setData] = useState<BedQueue | null>(null);
  const [failed, setFailed] = useState('');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [bedId, setBedId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get<BedQueue>('/ipd/bed-requests').then((r) => { setData(r.data); setFailed(''); })
    .catch((e) => setFailed(err(e, 'Bed requests could not be loaded.'))), []);
  useEffect(() => { void load(); const t = window.setInterval(() => { void load(); }, 60000); return () => window.clearInterval(t); }, [load]);

  const post = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    setError('');
    try {
      setData((await api.post<BedQueue>('/ipd/bed-requests', body)).data);
      notify(done);
      setDialog(null);
      onChanged?.();
    } catch (e) {
      const m = err(e, 'Not saved.');
      if (dialog) setError(m); else notify(m, 'error');
    } finally {
      setBusy(false);
    }
  };
  const open = (d: Dialog) => { setDialog(d); setBedId(''); setReason(''); setError(''); };

  // free beds for the reserve dialog: the wanted ward type first
  const wanted = dialog?.kind === 'reserve' ? (dialog.req?.wantedWardType || dialog.ref?.wardType || '') : '';
  const beds = useMemo(() => [...(data?.freeBeds || [])].sort((a, b) => Number(b.wardType === wanted) - Number(a.wardType === wanted) || a.number.localeCompare(b.number)),
    [data, wanted]);

  if (failed && !data) return <HmsNotice tone="red">{failed}</HmsNotice>;
  if (!data) return <HmsEmpty>Loading…</HmsEmpty>;
  const waiting = data.requests.filter((r) => r.status === 'OPEN');
  const reserved = data.requests.filter((r) => r.status === 'RESERVED');

  const dialogView = (
    <>
      {dialog && (
        <HmsModal
          title={dialog.kind === 'reserve' ? `Reserve a bed · ${(dialog.req || dialog.ref)!.patient.name}` : dialog.kind === 'extend' ? `Extend · ${dialog.req.patient.name}` : `Cancel · ${dialog.req.patient.name}`}
          description={dialog.kind === 'reserve' ? `Held for ${data.reservationHours} hours; the desk admits the patient into it.` : dialog.kind === 'extend' ? `Adds ${data.reservationHours} hours.` : 'A reserved bed is free again.'}
          onClose={() => setDialog(null)} busy={busy}
          footer={<><HmsButton onClick={() => setDialog(null)} disabled={busy}>Back</HmsButton>
            <HmsButton variant={dialog.kind === 'cancel' ? 'danger' : 'primary'} disabled={busy || (dialog.kind === 'reserve' ? !bedId : reason.trim().length < 5)}
              onClick={() => void (dialog.kind === 'reserve'
                ? post({ action: 'reserve', request_id: dialog.req?.id, referral_id: dialog.ref?.id, bed_id: bedId }, 'Bed reserved.')
                : post({ action: dialog.kind, request_id: dialog.req.id, reason }, dialog.kind === 'extend' ? 'Reservation extended.' : 'Request cancelled.'))}>
              {busy ? 'Saving…' : dialog.kind === 'reserve' ? 'Reserve' : dialog.kind === 'extend' ? 'Extend' : 'Cancel request'}</HmsButton></>}>
          {dialog.kind === 'reserve' ? (
            <HmsField label="Free bed in your wards" htmlFor="br-bed" required hint={wanted ? `Asked for: ${wanted} (listed first)` : undefined}>
              <select id="br-bed" style={INPUT} value={bedId} onChange={(e) => setBedId(e.target.value)}>
                <option value="">— choose —</option>
                {beds.map((b) => <option key={b.id} value={b.id}>{b.number} · {b.ward} {b.wardName} · {b.wardType}</option>)}
              </select>
            </HmsField>
          ) : (
            <HmsField label="Reason" htmlFor="br-reason" required hint="At least 5 characters; kept in the audit trail">
              <textarea id="br-reason" style={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} />
            </HmsField>
          )}
          {dialog.kind === 'reserve' && !beds.length && <div style={{ marginTop: '10px' }}><HmsNotice tone="amber">No free bed in your wards right now.</HmsNotice></div>}
          {error && <div role="alert" style={{ color: '#dc2626', fontSize: '13px', marginTop: '10px' }}>{error}</div>}
        </HmsModal>
      )}
    </>
  );
  const who = (name: string, uhid: string) => (
    <div style={{ minWidth: 0 }}><div style={{ fontWeight: 700, color: T.text }}>{name}</div><div style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>{uhid}</div></div>
  );
  const muted = (t: React.ReactNode) => <span style={{ color: T['text-secondary'] }}>{t}</span>;
  const stamp = (iso: string) => <span style={{ color: T['text-secondary'], whiteSpace: 'nowrap' }}>{when(iso)}</span>;
  const actions = (...b: React.ReactNode[]) => <span style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>{b}</span>;

  // new look: stage chips and one table per stage; Reserve, Extend, Cancel and Confirm stay on the row
  if (v2) {
    type Wait = { key: string; req?: BedReq; ref?: Referral };
    const waitRows: Wait[] = [...waiting.map((r) => ({ key: `r-${r.id}`, req: r })), ...data.referrals.map((f) => ({ key: `f-${f.id}`, ref: f }))];
    const waitCols: HmsColumn<Wait>[] = [
      { key: 'patient', header: 'Patient', render: (w) => who((w.req || w.ref)!.patient.name, (w.req || w.ref)!.patient.uhid) },
      { key: 'from', header: 'From', render: (w) => muted(w.req ? `Asked by ${w.req.requestedBy}` : `Referral from ${w.ref!.source.toLowerCase()}`) },
      { key: 'wanted', header: 'Ward wanted', render: (w) => muted(w.req ? [w.req.wantedWardType || 'Any ward', w.req.wantedBedType].filter(Boolean).join(' · ') : w.ref!.wardType) },
      { key: 'note', header: 'Diagnosis / note', render: (w) => muted((w.req ? w.req.notes : w.ref!.diagnosis) || '—') },
      { key: 'priority', header: 'Priority', width: '110px', render: (w) => urgencyBadge(w.req ? w.req.urgency : w.ref!.priority) },
      { key: 'since', header: 'Waiting since', width: '140px', render: (w) => stamp(w.req ? w.req.requestedAt : w.ref!.at) },
      { key: 'act', header: '', align: 'right', render: (w) => actions(
        data.canReserve && <HmsButton key="r" size="sm" variant="primary" icon={BedDouble} onClick={() => open({ kind: 'reserve', req: w.req, ref: w.ref })}>Reserve a bed</HmsButton>,
        w.req?.canCancel && <HmsButton key="c" size="sm" icon={X} aria-label={`Cancel request for ${w.req.patient.name}`} title="Cancel request" onClick={() => open({ kind: 'cancel', req: w.req! })} />,
      ) },
    ];
    const resCols: HmsColumn<BedReq>[] = [
      { key: 'patient', header: 'Patient', render: (r) => who(r.patient.name, r.patient.uhid) },
      { key: 'bed', header: 'Bed', render: (r) => <span><b>{r.bed?.number}</b>{muted(` · ${r.bed?.ward || ''}`)}</span> },
      { key: 'by', header: 'Reserved by', render: (r) => muted(`${r.reservedBy}${r.extensions ? ` · extended ${r.extensions}×` : ''}`) },
      { key: 'left', header: 'Time left', width: '150px', render: (r) => <HmsBadge tone={r.expiringSoon ? 'red' : 'gray'}><Clock size={11} style={{ marginRight: 4, verticalAlign: '-1px' }} />{timeLeft(r.expiresAt)}</HmsBadge> },
      { key: 'act', header: '', align: 'right', render: (r) => actions(
        r.canManage && <HmsButton key="e" size="sm" onClick={() => open({ kind: 'extend', req: r })}>Extend</HmsButton>,
        r.canCancel && <HmsButton key="c" size="sm" icon={X} aria-label={`Cancel reservation for ${r.patient.name}`} title="Cancel reservation" onClick={() => open({ kind: 'cancel', req: r })} />,
      ) },
    ];
    const handCols: HmsColumn<BedReq>[] = [
      { key: 'patient', header: 'Patient', render: (h) => who(h.patient.name, h.patient.uhid) },
      { key: 'bed', header: 'Bed', width: '110px', render: (h) => <b>{h.bed?.number}</b> },
      { key: 'from', header: 'From the ED', render: (h) => muted(`Admitted by ${h.override?.by} (${h.override?.admission}) · received by ${h.override?.receiving} · "${h.override?.reason}"`) },
      { key: 'when', header: 'When', width: '140px', render: (h) => stamp(h.requestedAt) },
      { key: 'act', header: '', align: 'right', render: (h) => (h.canManage
        ? <HmsButton size="sm" variant="primary" icon={CheckCircle2} disabled={busy} onClick={() => void post({ action: 'confirm-handover', request_id: h.id }, `Handover confirmed for ${h.patient.name}.`)}>Confirm handover</HmsButton>
        : <HmsBadge tone="amber">Ward Manager confirms</HmsBadge>) },
    ];
    const on = stage === 'handover' && !data.handovers.length ? 'waiting' : stage;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {!data.canReserve && <HmsNotice tone="amber">No ward is assigned to you, so you can see requests but not reserve beds. The IPD admin assigns wards under Ward managers.</HmsNotice>}
        <section aria-label="Bed requests" style={{ ...PANEL, padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <h2 style={{ fontSize: '16px', fontWeight: 700, color: T.text, margin: 0 }}>Bed requests</h2>
            <HmsCountChips label="Bed request stage" value={on} onChange={(k) => setStage(k as typeof stage)} items={[
              { key: 'waiting', label: 'Waiting for a bed', count: waitRows.length, state: waitRows.length ? 'waiting' : undefined },
              { key: 'reserved', label: 'Reserved', count: reserved.length, state: reserved.some((r) => r.expiringSoon) ? 'danger' : undefined },
              ...(data.handovers.length ? [{ key: 'handover', label: 'Emergency admissions to confirm', count: data.handovers.length, state: 'danger' as const }] : []),
            ]} />
          </div>
          {on === 'waiting' && <HmsTable<Wait> caption="Waiting for a bed" columns={waitCols} rows={waitRows} rowKey={(w) => w.key} empty="Nobody is waiting for a bed." />}
          {on === 'reserved' && <HmsTable<BedReq> caption="Reserved" columns={resCols} rows={reserved} rowKey={(r) => r.id} empty="No reservations." />}
          {on === 'handover' && <HmsTable<BedReq> caption="Emergency admissions to confirm" columns={handCols} rows={data.handovers} rowKey={(h) => h.id} empty="Nothing to confirm." />}
        </section>
        {dialogView}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {!data.canReserve && <HmsNotice tone="amber">No ward is assigned to you, so you can see requests but not reserve beds. The IPD admin assigns wards under Ward managers.</HmsNotice>}
      {data.handovers.length > 0 && (
        <HmsSection title={`Emergency admissions to confirm (${data.handovers.length})`}>
          {data.handovers.map((h, i) => (
            <HmsRow key={h.id} last={i === data.handovers.length - 1}
              label={<>{h.patient.name} · {h.patient.uhid} · bed {h.bed?.number}</>}
              hint={`Admitted from the ED by ${h.override?.by} (${h.override?.admission}) · received by ${h.override?.receiving} · "${h.override?.reason}" · ${when(h.requestedAt)}`}
              value={h.canManage ? <HmsButton size="sm" variant="primary" icon={CheckCircle2} disabled={busy}
                onClick={() => void post({ action: 'confirm-handover', request_id: h.id }, `Handover confirmed for ${h.patient.name}.`)}>Confirm handover</HmsButton>
                : <HmsBadge tone="amber">Ward Manager confirms</HmsBadge>} />
          ))}
        </HmsSection>
      )}
      <HmsSection title={`Waiting for a bed (${waiting.length + data.referrals.length})`}>
        {!waiting.length && !data.referrals.length && <HmsRow label="Nobody is waiting for a bed" value="—" last />}
        {waiting.map((r, i) => (
          <HmsRow key={r.id} last={i === waiting.length - 1 && !data.referrals.length}
            label={<>{r.patient.name} · {r.patient.uhid} <span style={{ marginLeft: '6px' }}>{urgencyBadge(r.urgency)}</span></>}
            hint={[r.wantedWardType || 'Any ward', r.wantedBedType, r.notes, `asked by ${r.requestedBy} · ${when(r.requestedAt)}`].filter(Boolean).join(' · ')}
            value={<span style={{ display: 'flex', gap: '6px' }}>
              {data.canReserve && <HmsButton size="sm" variant="primary" icon={BedDouble} onClick={() => open({ kind: 'reserve', req: r })}>Reserve a bed</HmsButton>}
              {r.canCancel && <HmsButton size="sm" icon={X} aria-label={`Cancel request for ${r.patient.name}`} title="Cancel request" onClick={() => open({ kind: 'cancel', req: r })} />}
            </span>} />
        ))}
        {data.referrals.map((f, i) => (
          <HmsRow key={f.id} last={i === data.referrals.length - 1}
            label={<>{f.patient.name} · {f.patient.uhid} <span style={{ marginLeft: '6px' }}>{urgencyBadge(f.priority)}</span></>}
            hint={`Referral from ${f.source.toLowerCase()} · ${f.wardType}${f.diagnosis ? ` · ${f.diagnosis}` : ''} · ${when(f.at)}`}
            value={data.canReserve ? <HmsButton size="sm" variant="primary" icon={BedDouble} onClick={() => open({ kind: 'reserve', ref: f })}>Reserve a bed</HmsButton> : undefined} />
        ))}
      </HmsSection>
      <HmsSection title={`Reserved (${reserved.length})`}>
        {!reserved.length && <HmsRow label="No reservations" value="—" last />}
        {reserved.map((r, i) => (
          <HmsRow key={r.id} last={i === reserved.length - 1}
            label={<>{r.patient.name} · bed {r.bed?.number} ({r.bed?.ward})</>}
            hint={`Reserved by ${r.reservedBy}${r.extensions ? ` · extended ${r.extensions}×` : ''} · the desk admits with this reservation`}
            value={<span style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <HmsBadge tone={r.expiringSoon ? 'red' : 'gray'}><Clock size={11} style={{ marginRight: 4, verticalAlign: '-1px' }} />{timeLeft(r.expiresAt)}</HmsBadge>
              {r.canManage && <HmsButton size="sm" onClick={() => open({ kind: 'extend', req: r })}>Extend</HmsButton>}
              {r.canCancel && <HmsButton size="sm" icon={X} aria-label={`Cancel reservation for ${r.patient.name}`} title="Cancel reservation" onClick={() => open({ kind: 'cancel', req: r })} />}
            </span>} />
        ))}
      </HmsSection>

      {dialogView}
    </div>
  );
};

export default BedRequestsView;
