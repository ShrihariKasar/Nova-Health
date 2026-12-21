// Radiology safety and compliance (radiology plan, phase 3): the order's safety checklist (with authorised overrides),
// PC-PNDT Form F, the safety protocol (provisional until the Radiology Admin approves it), the PC-PNDT register,
// staff dosimetry and radiation incidents. The server checks every rule and its message is shown.
import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, FileSignature, Pencil, Plus, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import {
  PANEL, HmsBadge, HmsButton, HmsEmpty, HmsField, HmsModal, HmsNotice, HmsRow, HmsSection, HmsToggle, INPUT, TEXTAREA,
} from '../../../components/hms';
import { ANSWER_LABEL, MODALITY_NAME, SAFETY_LABEL, SAFETY_TONE, radiologySafety, serverMessage } from '../../../services/radiologyService';
import type { Dosimetry, Incident, PndtRow, Protocol, ProtocolState, RadOrder, RadState, SafetyItem, SafetyState } from '../../../services/radiologyService';

type Notify = (message: string, tone?: 'success' | 'error') => void;
const ERR: React.CSSProperties = { color: '#dc2626', fontSize: '13px' };
const COL: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '14px' };
const GRID2: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' };
const OVERRIDERS = ['RADIOLOGIST', 'DEPARTMENT_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'];
const ADMINS = ['DEPARTMENT_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'];
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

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

/* ------------------------------------------------------------------ order checklist */

const TextDialog: React.FC<{ title: string; description: string; label: string; action: string; danger?: boolean; onClose: () => void; onSubmit: (text: string) => Promise<boolean>; busy: boolean; error: string }> = ({
  title, description, label, action, danger, onClose, onSubmit, busy, error,
}) => {
  const [text, setText] = useState('');
  return (
    <HmsModal title={title} description={description} onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Back</HmsButton>
        <HmsButton variant={danger ? 'danger' : 'primary'} disabled={busy || text.trim().length < 5} onClick={() => void onSubmit(text.trim()).then((ok) => ok && onClose())}>{busy ? 'Saving…' : action}</HmsButton></>}>
      <div style={COL}>
        <HmsField label={label} htmlFor="td-t" required hint="At least 5 characters"><textarea id="td-t" style={TEXTAREA} value={text} onChange={(e) => setText(e.target.value)} /></HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const FormFDialog: React.FC<{ order: RadOrder; initial: Record<string, unknown> | null; onClose: () => void; onDone: (s: SafetyState) => void }> = ({ order, initial, onClose, onDone }) => {
  const i = (initial || {}) as Record<string, string | number | boolean | null>;
  const [f, setF] = useState({ lmp: String(i.lmp || ''), weeks: i.weeks == null ? '' : String(i.weeks), indication: String(i.indication || order.indication || ''),
    referredBy: String(i.referredBy || order.requestingClinician || ''), referrerRegistrationNo: String(i.referrerRegistrationNo || order.referringRegistrationNo || ''),
    sons: String(i.sons ?? 0), daughters: String(i.daughters ?? 0), patientDeclaration: !!i.patientDeclaration });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const { busy, error, run } = useBusy();
  const save = () => void run(async () => { onDone(await radiologySafety.act(order.id, { action: 'form-f', ...f })); onClose(); }, 'Form F could not be saved.');
  return (
    <HmsModal title="PC-PNDT Form F — patient part" onClose={onClose} busy={busy} width={640}
      description={`${order.patient.name} · ${order.patient.uhid}. Fill it before the scan, then upload the signed copy on the order. The sonologist signs their declaration after the scan.`}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" icon={FileSignature} disabled={busy || f.indication.trim().length < 3 || !f.patientDeclaration} onClick={save}>{busy ? 'Saving…' : 'Save Form F'}</HmsButton></>}>
      <div style={COL}>
        <div style={GRID2}>
          <HmsField label="Last menstrual period" htmlFor="ff-lmp"><input id="ff-lmp" type="date" max={today()} style={INPUT} value={f.lmp} onChange={set('lmp')} /></HmsField>
          <HmsField label="Weeks of pregnancy" htmlFor="ff-w"><input id="ff-w" type="number" min={0} max={45} style={INPUT} value={f.weeks} onChange={set('weeks')} /></HmsField>
          <HmsField label="Referred by" htmlFor="ff-ref" required><input id="ff-ref" style={INPUT} value={f.referredBy} onChange={set('referredBy')} /></HmsField>
          <HmsField label="Referrer registration no." htmlFor="ff-reg"><input id="ff-reg" style={INPUT} value={f.referrerRegistrationNo} onChange={set('referrerRegistrationNo')} /></HmsField>
          <HmsField label="Living children: sons" htmlFor="ff-s"><input id="ff-s" type="number" min={0} style={INPUT} value={f.sons} onChange={set('sons')} /></HmsField>
          <HmsField label="Living children: daughters" htmlFor="ff-d"><input id="ff-d" type="number" min={0} style={INPUT} value={f.daughters} onChange={set('daughters')} /></HmsField>
        </div>
        <HmsField label="Indication for the scan" htmlFor="ff-ind" required><input id="ff-ind" style={INPUT} value={f.indication} onChange={set('indication')} /></HmsField>
        <HmsToggle checked={f.patientDeclaration} onChange={(v) => setF((x) => ({ ...x, patientDeclaration: v }))} showLabel
          label="Patient's declaration signed: she does not want to know the sex of the foetus" />
        <HmsNotice tone="amber">Sex determination is prohibited under the PC-PNDT Act. Form F records are kept for the statutory period and never deleted.</HmsNotice>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

/** The safety checklist on an order (in the worklist detail). */
export const SafetyPanel: React.FC<{ order: RadOrder; myRole: string; notify?: Notify; onChange?: () => void }> = ({ order, myRole, notify, onChange }) => {
  const [s, setS] = useState<SafetyState | null>(order.safety || null);
  const [dialog, setDialog] = useState<{ kind: 'override' | 'note' | 'sign'; item?: SafetyItem; value?: string } | { kind: 'formf' } | null>(null);
  const { busy, error, run } = useBusy();
  const open = order.status !== 'CANCELLED';
  const update = (x: SafetyState, msg: string) => { setS(x); notify?.(msg); onChange?.(); };
  if (!s) return null;
  if (s.status === 'NOT_REQUIRED') return <HmsSection title="Safety checks"><HmsRow label="No safety checks apply to this study under the protocol." /></HmsSection>;
  const answer = (item: SafetyItem, value: string, note = '') => run(async () => update(await radiologySafety.act(order.id, { action: 'answer', item: item.key, value, note }), `${item.label}: ${ANSWER_LABEL[value] || value}`), 'The answer could not be saved.');
  const formF = s.items.find((i) => i.key === 'FORM_F');
  const ff = formF?.detail as { sonologist?: string | null; sonologistDeclaredAt?: string | null; serialNo?: string } | null | undefined;
  return (
    <HmsSection title="Safety checks" right={<HmsBadge tone={SAFETY_TONE[s.status]}>{SAFETY_LABEL[s.status].toUpperCase()}</HmsBadge>}>
      {!s.protocolApproved && <HmsNotice tone="amber">The safety protocol is provisional: the Radiology Admin has not approved it yet.</HmsNotice>}
      {s.items.map((it, idx) => (
        <HmsRow key={it.key} last={idx === s.items.length - 1}
          label={<span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>{it.ok ? <CheckCircle2 size={14} color="#16a34a" aria-hidden /> : <XCircle size={14} color="#dc2626" aria-hidden />}{it.label}</span>}
          hint={[
            it.answer && `${ANSWER_LABEL[it.answer.value] || it.answer.value}${it.answer.note ? ` — ${it.answer.note}` : ''} (${it.answer.by})`,
            it.kind === 'AUTO' && (it.detail ? `${String(it.detail.value)} ${String(it.detail.unit)} · ${String(it.detail.order)} · ${String(it.detail.days)} days ago` : 'No approved Lab creatinine'),
            it.kind === 'FILE' && (it.passed ? 'Uploaded' : 'Upload it under Files as “Contrast consent”'),
            it.kind === 'FORM_F' && (ff ? `${ff.serialNo}${it.passed ? '' : ' · upload the signed copy as “Form F”'}${ff.sonologistDeclaredAt ? ` · signed by ${ff.sonologist}` : ' · sonologist declaration after the scan'}` : 'Not filled'),
            it.override && `Override by ${it.override.by}: ${it.override.reason}`,
          ].filter(Boolean).join(' · ')}
          value={open ? (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {it.kind === 'ANSWER' && it.choices?.map((c, ci) => (
                <HmsButton key={c} size="sm" variant={it.answer?.value === c ? 'primary' : undefined} disabled={busy}
                  onClick={() => (ci === 0 ? void answer(it, c) : setDialog({ kind: 'note', item: it, value: c }))}>{ANSWER_LABEL[c] || c}</HmsButton>
              ))}
              {it.kind === 'FORM_F' && !ff?.sonologistDeclaredAt && <HmsButton size="sm" icon={FileSignature} onClick={() => setDialog({ kind: 'formf' })}>{ff ? 'Edit' : 'Fill'}</HmsButton>}
              {it.kind === 'FORM_F' && ff && !ff.sonologistDeclaredAt && myRole === 'RADIOLOGIST' && <HmsButton size="sm" onClick={() => setDialog({ kind: 'sign', item: it })}>Sign declaration</HmsButton>}
              {!it.ok && it.canOverride && OVERRIDERS.includes(myRole) && <HmsButton size="sm" icon={ShieldAlert} onClick={() => setDialog({ kind: 'override', item: it })}>Override</HmsButton>}
            </div>) : undefined} />
      ))}
      {error && <div role="alert" style={ERR}>{error}</div>}
      {dialog?.kind === 'note' && dialog.item && (
        <TextDialog title={`${dialog.item.label}: ${ANSWER_LABEL[dialog.value || ''] || dialog.value}`} description="Describe what was found. The check stays open until it is resolved or a radiologist overrides it."
          label="What was found" action="Record" busy={busy} error={error} onClose={() => setDialog(null)}
          onSubmit={(t) => run(async () => update(await radiologySafety.act(order.id, { action: 'answer', item: dialog.item?.key, value: dialog.value, note: t }), 'Recorded.'), 'The answer could not be saved.')} />
      )}
      {dialog?.kind === 'override' && dialog.item && (
        <TextDialog title={`Override: ${dialog.item.label}`} description="You take clinical responsibility for going ahead. Your name, time and reason are recorded in the audit trail."
          label="Clinical reason" action="Override" danger busy={busy} error={error} onClose={() => setDialog(null)}
          onSubmit={(t) => run(async () => update(await radiologySafety.act(order.id, { action: 'override', item: dialog.item?.key, reason: t }), 'Override recorded.'), 'The override was refused.')} />
      )}
      {dialog?.kind === 'sign' && (
        <TextDialog title="Sonologist declaration (Form F)" description="Only a PC-PNDT-authorised sonologist can sign. Once signed, Form F cannot change."
          label="Findings summary" action="Sign" busy={busy} error={error} onClose={() => setDialog(null)}
          onSubmit={(t) => run(async () => update(await radiologySafety.act(order.id, { action: 'sign-form-f', findings: t }), 'Form F signed.'), 'Form F could not be signed.')} />
      )}
      {dialog?.kind === 'formf' && <FormFDialog order={order} initial={(formF?.detail as Record<string, unknown>) || null} onClose={() => setDialog(null)} onDone={(x) => update(x, 'Form F saved.')} />}
    </HmsSection>
  );
};

/* ------------------------------------------------------------------ protocol */

export const ProtocolView: React.FC<{ state: RadState; notify?: Notify }> = ({ state, notify }) => {
  const [p, setP] = useState<ProtocolState | null>(null);
  const [edit, setEdit] = useState(false);
  const [approve, setApprove] = useState(false);
  const { busy, error, run } = useBusy();
  const isAdmin = ADMINS.includes(state.myRole);
  useEffect(() => { radiologySafety.protocol().then(setP).catch(() => setP(null)); }, []);
  if (!p) return <HmsEmpty>Loading…</HmsEmpty>;
  const x = p.protocol;
  return (
    <div style={{ ...PANEL, padding: '18px 20px', maxWidth: '760px' }}>
      <HmsSection title="Safety protocol" right={<div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
        <HmsBadge tone={p.approved ? 'green' : 'amber'}>{p.approved ? 'APPROVED' : 'PROVISIONAL'}</HmsBadge>
        {isAdmin && <HmsButton size="sm" icon={Pencil} onClick={() => setEdit(true)}>Change</HmsButton>}
        {isAdmin && !p.approved && <HmsButton size="sm" variant="primary" icon={ShieldCheck} onClick={() => setApprove(true)}>Approve</HmsButton>}</div>}>
        <HmsNotice tone={p.approved ? 'green' : 'amber'}>{p.approved ? `Approved by ${p.approvedBy} on ${when(p.approvedAt || '')}.` : 'These are working defaults, not hospital rules yet. Verify them with the RSO and the compliance owner, then approve. Any change makes the protocol provisional again.'}</HmsNotice>
        <HmsRow label="Pregnancy screen" hint={`Women aged ${x.pregnancy_age_min}–${x.pregnancy_age_max}`} value={x.pregnancy_modalities.map((m) => MODALITY_NAME[m] || m).join(', ') || 'Off'} />
        <HmsRow label="MRI safety screen" hint="Implants, pacemaker, metal" value={x.mri_screen ? 'On' : 'Off'} />
        <HmsRow label="Contrast: creatinine from Lab" hint="On an approved Lab report" value={`Within ${x.creatinine_valid_days} days`} />
        <HmsRow label="Contrast: signed consent uploaded" value={x.contrast_consent ? 'Required' : 'Not required'} />
        <HmsRow label="PC-PNDT Form F" hint="Statutory: cannot be switched off or overridden" value="Required for obstetric USG" />
        <HmsRow label="Staff dose warning" hint="Per calendar year, from TLD readings" value={`${x.dose_limit_msv_year} mSv`} last />
      </HmsSection>
      {edit && <ProtocolDialog p={x} busy={busy} error={error} onClose={() => setEdit(false)}
        onSave={(np) => run(async () => { setP(await radiologySafety.saveProtocol(np)); setEdit(false); notify?.('Protocol changed: it is provisional until approved.'); }, 'The protocol could not be saved.')} />}
      {approve && <TextDialog title="Approve the safety protocol" description="You confirm this protocol is the hospital's approved rule. Say who validated it." label="Validated with" action="Approve"
        busy={busy} error={error} onClose={() => setApprove(false)}
        onSubmit={(t) => run(async () => { setP(await radiologySafety.approveProtocol(t)); notify?.('Protocol approved.'); }, 'The protocol could not be approved.')} />}
    </div>
  );
};

const ProtocolDialog: React.FC<{ p: Protocol; busy: boolean; error: string; onClose: () => void; onSave: (p: Partial<Protocol>) => Promise<boolean> }> = ({ p, busy, error, onClose, onSave }) => {
  const [f, setF] = useState(p);
  const num = (k: keyof Protocol) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: Number(e.target.value) }));
  const toggleMod = (m: string) => setF((x) => ({ ...x, pregnancy_modalities: x.pregnancy_modalities.includes(m) ? x.pregnancy_modalities.filter((y) => y !== m) : [...x.pregnancy_modalities, m] }));
  return (
    <HmsModal title="Change the safety protocol" onClose={onClose} busy={busy} width={620}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" disabled={busy} onClick={() => void onSave(f)}>{busy ? 'Saving…' : 'Save'}</HmsButton></>}>
      <div style={COL}>
        <HmsField label="Pregnancy screen before" htmlFor="pr-mods">
          <div id="pr-mods" style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
            {['XR', 'CT', 'MR'].map((m) => <HmsToggle key={m} checked={f.pregnancy_modalities.includes(m)} onChange={() => toggleMod(m)} label={MODALITY_NAME[m]} showLabel />)}
          </div>
        </HmsField>
        <div style={GRID2}>
          <HmsField label="Women from age" htmlFor="pr-a1"><input id="pr-a1" type="number" style={INPUT} value={f.pregnancy_age_min} onChange={num('pregnancy_age_min')} /></HmsField>
          <HmsField label="to age" htmlFor="pr-a2"><input id="pr-a2" type="number" style={INPUT} value={f.pregnancy_age_max} onChange={num('pregnancy_age_max')} /></HmsField>
          <HmsField label="Creatinine valid for (days)" htmlFor="pr-c"><input id="pr-c" type="number" style={INPUT} value={f.creatinine_valid_days} onChange={num('creatinine_valid_days')} /></HmsField>
          <HmsField label="Staff dose warning (mSv / year)" htmlFor="pr-d"><input id="pr-d" type="number" style={INPUT} value={f.dose_limit_msv_year} onChange={num('dose_limit_msv_year')} /></HmsField>
        </div>
        <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
          <HmsToggle checked={f.mri_screen} onChange={(v) => setF((x) => ({ ...x, mri_screen: v }))} label="MRI safety screen" showLabel />
          <HmsToggle checked={f.contrast_consent} onChange={(v) => setF((x) => ({ ...x, contrast_consent: v }))} label="Contrast consent upload" showLabel />
        </div>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

/* ------------------------------------------------------------------ PC-PNDT register */

export const PndtView: React.FC<{ state: RadState; notify?: Notify }> = ({ notify }) => {
  const [month, setMonth] = useState(thisMonth());
  const [reg, setReg] = useState<{ rows: PndtRow[]; unsigned: number } | null>(null);
  useEffect(() => { radiologySafety.register(month).then(setReg).catch(() => setReg({ rows: [], unsigned: 0 })); }, [month]);
  return (
    <div style={{ ...PANEL, padding: '18px 20px' }}>
      <HmsSection title="PC-PNDT register (Form F)" right={<div style={{ display: 'flex', gap: '8px' }}>
        <input aria-label="Month" type="month" style={{ ...INPUT, height: '32px', width: 'auto' }} value={month} onChange={(e) => setMonth(e.target.value)} />
        <HmsButton size="sm" icon={Download} onClick={() => radiologySafety.registerCsv(month).catch((e) => notify?.(serverMessage(e, 'Export failed.'), 'error'))}>Export CSV</HmsButton></div>}>
        <HmsNotice tone="blue">For the monthly submission to the appropriate authority. Check the required format with the compliance owner; the export is recorded in the audit trail.</HmsNotice>
        {reg === null ? <HmsEmpty>Loading…</HmsEmpty> : reg.rows.length === 0 ? <HmsEmpty>No Form F this month.</HmsEmpty> : (
          <>
            {reg.unsigned > 0 && <HmsNotice tone="amber">{reg.unsigned} Form F not yet signed by the sonologist.</HmsNotice>}
            {reg.rows.map((r, i) => <HmsRow key={r.serialNo} label={`${r.serialNo} · ${r.patient} (${r.uhid})`} last={i === reg.rows.length - 1}
              hint={`${r.date} · ${r.study} · ${r.indication}${r.weeks != null ? ` · ${r.weeks} weeks` : ''} · referred by ${r.referredBy}`}
              value={<HmsBadge tone={r.signed ? 'green' : 'amber'}>{r.signed ? `SIGNED · ${r.sonologist}` : 'UNSIGNED'}</HmsBadge>} />)}
          </>
        )}
      </HmsSection>
    </div>
  );
};

/* ------------------------------------------------------------------ dosimetry and incidents */

export const DosimetryView: React.FC<{ state: RadState; notify?: Notify }> = ({ state, notify }) => {
  const [d, setD] = useState<Dosimetry | null>(null);
  const [inc, setInc] = useState<Incident[] | null>(null);
  const [dialog, setDialog] = useState<'dose' | 'incident' | { close: Incident } | null>(null);
  const { busy, error, run } = useBusy();
  const load = useCallback(() => { radiologySafety.dosimetry().then(setD).catch(() => setD(null)); radiologySafety.incidents().then(setInc).catch(() => setInc([])); }, []);
  useEffect(() => { load(); }, [load]);
  const rsoOrAdmin = ADMINS.includes(state.myRole) || state.settings.rso?.id === state.me;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
      <div style={{ ...PANEL, padding: '18px 20px' }}>
        <HmsSection title={`Staff dose ${d ? d.year : ''}`} right={rsoOrAdmin ? <HmsButton size="sm" icon={Plus} onClick={() => setDialog('dose')}>Record reading</HmsButton> : undefined}>
          {!d ? <HmsEmpty>Loading…</HmsEmpty> : (
            <>
              <HmsNotice tone={d.limitApproved ? 'blue' : 'amber'}>Warning at {d.limitMsv} mSv per year{d.limitApproved ? '' : ' (provisional: verify against AERB with the RSO)'}; amber from 75 %.</HmsNotice>
              {d.staff.length === 0 ? <HmsEmpty>No Radiology staff.</HmsEmpty> : d.staff.map((s, i) => <HmsRow key={s.id} label={s.name} hint={s.role} value={<HmsBadge tone={s.tone}>{`${s.yearMsv} mSv`}</HmsBadge>} last={i === d.staff.length - 1} />)}
            </>
          )}
        </HmsSection>
      </div>
      <div style={{ ...PANEL, padding: '18px 20px' }}>
        <HmsSection title="Radiation incidents" right={<HmsButton size="sm" icon={Plus} onClick={() => setDialog('incident')}>Report</HmsButton>}>
          {inc === null ? <HmsEmpty>Loading…</HmsEmpty> : inc.length === 0 ? <HmsEmpty>No incidents reported.</HmsEmpty> : inc.map((x, i) => (
            <HmsRow key={x.id} last={i === inc.length - 1} label={`${x.number} · ${x.kind}`}
              hint={`${when(x.occurredAt)}${x.machine ? ` · ${x.machine}` : ''}${x.accession ? ` · ${x.accession}` : ''} · ${x.description}${x.closureNote ? ` · closed: ${x.closureNote}` : ''}`}
              value={<div style={{ display: 'flex', gap: '6px' }}><HmsBadge tone={x.severity === 'HIGH' ? 'red' : x.severity === 'MEDIUM' ? 'amber' : 'gray'}>{x.severity}</HmsBadge>
                {x.status === 'OPEN' && rsoOrAdmin ? <HmsButton size="sm" onClick={() => setDialog({ close: x })}>Close</HmsButton> : <HmsBadge tone={x.status === 'OPEN' ? 'red' : 'green'}>{x.status}</HmsBadge>}</div>} />
          ))}
        </HmsSection>
      </div>
      {dialog === 'dose' && <DoseDialog state={state} busy={busy} error={error} onClose={() => setDialog(null)}
        onSave={(b) => run(async () => { await radiologySafety.recordDose(b); setDialog(null); notify?.('Dose reading recorded.'); load(); }, 'The reading could not be recorded.')} />}
      {dialog === 'incident' && <IncidentDialog state={state} busy={busy} error={error} onClose={() => setDialog(null)}
        onSave={(b) => run(async () => { await radiologySafety.reportIncident(b); setDialog(null); notify?.('Incident reported.'); load(); }, 'The incident could not be reported.')} />}
      {dialog && typeof dialog === 'object' && <TextDialog title={`Close ${dialog.close.number}`} description="Record the findings and the actions taken." label="Findings and actions" action="Close incident"
        busy={busy} error={error} onClose={() => setDialog(null)}
        onSubmit={(t) => run(async () => { await radiologySafety.closeIncident(dialog.close.id, t); notify?.('Incident closed.'); load(); }, 'The incident could not be closed.')} />}
    </div>
  );
};

const DoseDialog: React.FC<{ state: RadState; busy: boolean; error: string; onClose: () => void; onSave: (b: Record<string, unknown>) => Promise<boolean> }> = ({ state, busy, error, onClose, onSave }) => {
  const [f, setF] = useState({ userId: '', badgeNo: '', periodStart: '', periodEnd: today(), doseMsv: '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <HmsModal title="Record a TLD reading" onClose={onClose} busy={busy}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" disabled={busy || !f.userId || !f.periodStart || f.doseMsv === ''} onClick={() => void onSave(f)}>{busy ? 'Saving…' : 'Record'}</HmsButton></>}>
      <div style={COL}>
        <HmsField label="Staff member" htmlFor="ds-u" required><select id="ds-u" style={INPUT} value={f.userId} onChange={set('userId')}><option value="">Choose staff</option>{state.staff.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.roleLabel}</option>)}</select></HmsField>
        <div style={GRID2}>
          <HmsField label="Badge no." htmlFor="ds-b"><input id="ds-b" style={INPUT} value={f.badgeNo} onChange={set('badgeNo')} /></HmsField>
          <HmsField label="Dose (mSv)" htmlFor="ds-d" required><input id="ds-d" type="number" step="0.001" min={0} style={INPUT} value={f.doseMsv} onChange={set('doseMsv')} /></HmsField>
          <HmsField label="Period from" htmlFor="ds-f" required><input id="ds-f" type="date" max={today()} style={INPUT} value={f.periodStart} onChange={set('periodStart')} /></HmsField>
          <HmsField label="to" htmlFor="ds-t" required><input id="ds-t" type="date" max={today()} style={INPUT} value={f.periodEnd} onChange={set('periodEnd')} /></HmsField>
        </div>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};

const IncidentDialog: React.FC<{ state: RadState; busy: boolean; error: string; onClose: () => void; onSave: (b: Record<string, unknown>) => Promise<boolean> }> = ({ state, busy, error, onClose, onSave }) => {
  const [f, setF] = useState({ occurredAt: '', kind: '', severity: '', machineId: '', accession: '', description: '', immediateAction: '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <HmsModal title="Report a radiation incident" onClose={onClose} busy={busy} width={640}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton><HmsButton variant="primary" disabled={busy || !f.occurredAt || !f.severity || f.kind.trim().length < 3 || f.description.trim().length < 5} onClick={() => void onSave(f)}>{busy ? 'Saving…' : 'Report'}</HmsButton></>}>
      <div style={COL}>
        <div style={GRID2}>
          <HmsField label="When" htmlFor="in-at" required><input id="in-at" type="datetime-local" style={INPUT} value={f.occurredAt} onChange={set('occurredAt')} /></HmsField>
          <HmsField label="Severity" htmlFor="in-sev" required><select id="in-sev" style={INPUT} value={f.severity} onChange={set('severity')}><option value="">Choose…</option><option>LOW</option><option>MEDIUM</option><option>HIGH</option></select></HmsField>
          <HmsField label="Kind" htmlFor="in-k" required hint="e.g. repeat exposure, wrong patient, contrast reaction"><input id="in-k" style={INPUT} value={f.kind} onChange={set('kind')} /></HmsField>
          <HmsField label="Machine" htmlFor="in-m"><select id="in-m" style={INPUT} value={f.machineId} onChange={set('machineId')}><option value="">—</option>{state.machines.map((m) => <option key={m.id} value={m.id}>{m.code}</option>)}</select></HmsField>
          <HmsField label="Accession (if a patient)" htmlFor="in-acc"><input id="in-acc" style={INPUT} value={f.accession} onChange={set('accession')} /></HmsField>
        </div>
        <HmsField label="What happened" htmlFor="in-d" required><textarea id="in-d" style={TEXTAREA} value={f.description} onChange={set('description')} /></HmsField>
        <HmsField label="Immediate action" htmlFor="in-a"><textarea id="in-a" style={TEXTAREA} value={f.immediateAction} onChange={set('immediateAction')} /></HmsField>
        {error && <div role="alert" style={ERR}>{error}</div>}
      </div>
    </HmsModal>
  );
};
