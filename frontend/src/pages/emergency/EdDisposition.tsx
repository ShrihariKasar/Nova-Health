// Emergency phase 5, inside the visit panel (emergency plan §3, rule E9): how the visit ends — one choice and a short
// form. Admission goes to the IPD referral queue and the patient leaves the board when IPD admits; discharge, referral
// and OT end when the nurse marks the patient gone; LAMA / DAMA / absconded / died end at once. Plus the printable ED
// summary. The server enforces every rule (who decides, required fields, MLC police); this only follows it.
import React, { useEffect, useState } from 'react';
import { BedDouble, DoorOpen, Eye, FileText, Printer } from 'lucide-react';
import { HMS, INPUT, SECTION_LABEL, TEXTAREA, HmsBadge, HmsButton, HmsEmpty, HmsField, HmsModal, HmsNotice } from '../../components/hms';
import { RoleType } from '../../types';
import { edError, emergencyService } from '../../services/emergencyService';
import type { DispositionKind, EdSummary, EdVisitDetail } from '../../services/emergencyService';
import { otService } from '../../services/otService';
import { EdEmergencyAdmit } from './EdEmergencyAdmit';
import { brandName } from '../../components/onboarding/useHospitalBrand';

type Run = (fn: () => Promise<unknown>, msg: string) => Promise<void>;
type Field = { key: string; label: string; required?: boolean; type?: 'datetime-local' | 'select'; options?: string[]; labels?: Record<string, string> };
// OT Phase 6: Category 1 / 2 / 3 — how soon the patient must reach theatre
const OT_CATEGORIES: Record<string, string> = { '': 'Choose…', CAT_1: 'Cat 1 — within 30 min', CAT_2: 'Cat 2 — within 2 h', CAT_3: 'Cat 3 — within 24 h' };

const CONSENT: Field[] = [
  { key: 'signedBy', label: 'Signed by', required: true }, { key: 'relation', label: 'Relation to patient', required: true },
  { key: 'witness', label: 'Witness', required: true },
];
// mirrors apps/emergency/disposition.FORMS
const KINDS: { kind: DispositionKind; label: string; diagnosis: boolean; advice?: string; fields: Field[] }[] = [
  { kind: 'DISCHARGED', label: 'Discharge home', diagnosis: true, advice: 'Discharge advice',
    fields: [{ key: 'followUp', label: 'Follow-up' }, { key: 'medicines', label: 'Medicines to continue' }] },
  { kind: 'ADMITTED', label: 'Admit to IPD', diagnosis: true, advice: 'Reason for admission',
    fields: [{ key: 'wardType', label: 'Ward type', type: 'select', options: ['General Ward', 'ICU', 'CCU', 'HDU', 'Surgical Ward', 'Paediatric Ward', 'Isolation'] },
      { key: 'priority', label: 'Priority', type: 'select', options: ['', 'STAT_EMERGENCY', 'URGENT', 'ROUTINE'] }] },
  { kind: 'TO_OT', label: 'Send to OT', diagnosis: true,
    fields: [{ key: 'procedureId', label: 'Procedure', required: true, type: 'select', options: [] },
      { key: 'category', label: 'Category', required: true, type: 'select', options: Object.keys(OT_CATEGORIES), labels: OT_CATEGORIES },
      { key: 'surgeonId', label: 'Surgeon (OT can assign)', type: 'select', options: [] }] },
  { kind: 'REFERRED', label: 'Refer out', diagnosis: true, advice: 'Reason for referral',
    fields: [{ key: 'referredTo', label: 'Hospital referred to', required: true }, { key: 'transport', label: 'Transport' },
      { key: 'conditionAtTransfer', label: 'Condition at transfer' }] },
  { kind: 'LAMA', label: 'LAMA', diagnosis: true, fields: CONSENT },
  { kind: 'DAMA', label: 'DAMA', diagnosis: true, fields: CONSENT },
  { kind: 'ABSCONDED', label: 'Absconded', diagnosis: false,
    fields: [{ key: 'lastSeenAt', label: 'Last seen' }, { key: 'informed', label: 'Who was informed' }] },
  { kind: 'DIED', label: 'Died', diagnosis: false,
    fields: [{ key: 'timeOfDeath', label: 'Time of death', required: true, type: 'datetime-local' },
      { key: 'causeOfDeath', label: 'Cause of death', required: true }, { key: 'bodyHandedTo', label: 'Body handed to (mortuary or relative)', required: true }] },
];
const POLICE_KINDS: DispositionKind[] = ['LAMA', 'DAMA', 'ABSCONDED', 'DIED'];
const isInCharge = (r: RoleType) => [RoleType.DEPARTMENT_ADMIN, RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN].includes(r);
const localNow = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const BOX: React.CSSProperties = { border: `1px solid ${HMS.border}`, borderRadius: '10px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' };

export const DispositionSection: React.FC<{ v: EdVisitDetail; role: RoleType; busy: boolean; run: Run }> = ({ v, role, busy, run }) => {
  const doctor = role === RoleType.DOCTOR;
  const nurse = role === RoleType.NURSE;
  const d = v.disposition;
  const open = v.state !== 'CLOSED';
  const [kind, setKind] = useState<DispositionKind | ''>('');
  const [diagnosis, setDiagnosis] = useState(d?.diagnosis || '');
  const [advice, setAdvice] = useState(d?.advice || '');
  const [details, setDetails] = useState<Record<string, string | boolean>>({});
  const [summary, setSummary] = useState(false);
  const [emergencyAdmit, setEmergencyAdmit] = useState(false);   // bed-management D8
  // the OT catalogue and surgeons, loaded when To OT is picked
  const [ot, setOt] = useState<{ procedures: Record<string, string>; surgeons: Record<string, string> } | null>(null);
  useEffect(() => {
    if (kind !== 'TO_OT' || ot) return;
    Promise.all([otService.procedures(), otService.staff()]).then(([p, s]) => setOt({
      procedures: { '': 'Choose…', ...Object.fromEntries(p.map((x) => [x.id, x.name])) },
      surgeons: { '': 'Not chosen', ...Object.fromEntries(s.surgeons.map((x) => [x.id, x.name])) },
    })).catch(() => setOt({ procedures: { '': 'Catalogue not available' }, surgeons: { '': 'Not chosen' } }));
  }, [kind, ot]);
  const optionsOf = (f: Field): [string[], Record<string, string> | undefined] =>
    f.key === 'procedureId' ? [Object.keys(ot?.procedures || { '': '' }), ot?.procedures || { '': 'Loading…' }]
      : f.key === 'surgeonId' ? [Object.keys(ot?.surgeons || { '': '' }), ot?.surgeons || { '': 'Loading…' }] : [f.options!, f.labels];

  // a patient brought dead can only be recorded as died; a nurse records only an absconded patient
  const choices = KINDS.filter((k) => (v.state === 'BROUGHT_DEAD' ? k.kind === 'DIED' : true))
    .filter((k) => doctor || isInCharge(role) || (nurse && k.kind === 'ABSCONDED'));
  const form = KINDS.find((k) => k.kind === kind);
  const pick = (k: DispositionKind) => {
    setKind(k);
    setDetails(k === 'DIED' ? { timeOfDeath: localNow(), bodyHandedTo: 'Mortuary' } : d?.kind === k ? { ...d.details } : {});
  };
  const save = () => {
    if (!form) return;
    const body = { ...details };
    if (typeof body.timeOfDeath === 'string' && body.timeOfDeath) body.timeOfDeath = new Date(body.timeOfDeath).toISOString();
    void run(() => emergencyService.disposition(v.id, { kind: form.kind, diagnosis, advice, details: body }), `${form.label} recorded`)
      .then(() => setKind(''));
  };
  const set = (key: string, value: string | boolean) => setDetails((s) => ({ ...s, [key]: value }));

  return (
    <section style={BOX}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <div style={SECTION_LABEL}>Disposition — how the patient leaves ED</div>
        <div style={{ display: 'flex', gap: '8px' }}>
          {doctor && v.state === 'UNDER_TREATMENT' && (
            <HmsButton size="sm" variant="secondary" icon={Eye} disabled={busy} onClick={() => void run(() => emergencyService.observe(v.id), 'Moved to observation')}>Hold for observation</HmsButton>
          )}
          <HmsButton size="sm" variant="secondary" icon={FileText} onClick={() => setSummary(true)}>ED summary</HmsButton>
        </div>
      </div>

      {d && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px' }}>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <HmsBadge tone={d.kind === 'DIED' || d.kind === 'ABSCONDED' || d.kind === 'LAMA' || d.kind === 'DAMA' ? 'red' : 'blue'}>{d.label.toUpperCase()}</HmsBadge>
            {d.diagnosis && <b>{d.diagnosis}</b>}
            <span style={{ color: HMS.textSecondary }}>by {d.decidedBy} · {new Date(d.decidedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
          {d.advice && <div style={{ color: HMS.textSecondary, whiteSpace: 'pre-wrap' }}>{d.advice}</div>}
          {d.admission && (
            <HmsNotice tone={d.admission.admissionNumber ? 'green' : 'amber'}
              action={!d.admission.admissionNumber && d.admission.adviceStatus === 'PENDING_ADMISSION' && (doctor || nurse || role === RoleType.DEPARTMENT_ADMIN)
                ? <HmsButton size="sm" variant="danger" icon={BedDouble} onClick={() => setEmergencyAdmit(true)}>Admit now (emergency)</HmsButton> : undefined}>
              {d.admission.admissionNumber
                ? `Admitted ${d.admission.admissionNumber} · ${d.admission.ward || ''}${d.admission.bed ? ` bed ${d.admission.bed}` : ''}`
                : d.admission.adviceStatus === 'PENDING_ADMISSION'
                  ? `Waiting for an IPD bed (${d.admission.wardType}, ${d.admission.priority.replace('_', ' ').toLowerCase()}): the Ward Manager reserves one. The patient leaves the board when IPD admits.`
                  : `IPD request ${d.admission.adviceStatus.toLowerCase()}.`}
            </HmsNotice>
          )}
          {d.surgery && (
            <HmsNotice tone={d.surgery.overdue ? 'red' : d.surgery.status === 'REQUESTED' ? 'amber' : 'green'}>
              OT {d.surgery.bookingNumber} · {d.surgery.procedure} · {d.surgery.category.replace('CAT_', 'Cat ')} · <b>{d.surgery.statusLabel}</b>
              {d.surgery.status === 'REQUESTED'
                ? (d.surgery.overdue ? ' — past its deadline; call the OT Manager.' : ' — waiting for the OT Manager to accept.')
                : d.surgery.theatre ? ` — ${d.surgery.theatre}${d.surgery.start ? ` at ${new Date(d.surgery.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}${d.surgery.acceptedBy ? `, accepted by ${d.surgery.acceptedBy}` : ''}.` : '.'}
            </HmsNotice>
          )}
          {emergencyAdmit && d?.admission && (
        <EdEmergencyAdmit patientId={v.patient.id} patientName={v.patient.name} adviceId={d.admission.adviceId} wardType={d.admission.wardType}
          diagnosis={d.diagnosis || ''} onClose={() => setEmergencyAdmit(false)} onDone={(m) => void run(() => Promise.resolve(), m)} />
      )}
      {open && d.closesOnLeave && v.state === 'DISPOSITION_DECIDED' && (
            <div>
              <HmsButton icon={DoorOpen} disabled={busy} onClick={() => void run(() => emergencyService.leave(v.id), `${v.edNumber} has left ED`)}>Patient has left ED</HmsButton>
            </div>
          )}
        </div>
      )}

      {open && choices.length > 0 && (
        <>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {choices.map((k) => (
              <HmsButton key={k.kind} size="sm" variant={kind === k.kind ? 'primary' : 'secondary'} icon={k.kind === 'ADMITTED' ? BedDouble : undefined}
                disabled={busy} onClick={() => pick(k.kind)}>{d ? (d.kind === k.kind ? `Edit: ${k.label}` : k.label) : k.label}</HmsButton>
            ))}
          </div>
          {form && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: '10px' }}>
              {form.diagnosis && (
                <HmsField label="Diagnosis (provisional is fine)" required>
                  <input aria-label="Diagnosis" style={INPUT} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />
                </HmsField>
              )}
              {form.fields.map((f) => (
                <HmsField key={f.key} label={f.label} required={f.required}>
                  {f.type === 'select' ? (
                    <select aria-label={f.label} style={INPUT} value={String(details[f.key] ?? '')} onChange={(e) => set(f.key, e.target.value)}>
                      {optionsOf(f)[0].map((o) => <option key={o} value={o}>{optionsOf(f)[1]?.[o] ?? (o ? o.replace('_', ' ') : 'By triage')}</option>)}
                    </select>
                  ) : (
                    <input aria-label={f.label} type={f.type || 'text'} style={INPUT} value={String(details[f.key] ?? '')} onChange={(e) => set(f.key, e.target.value)} />
                  )}
                </HmsField>
              ))}
              {v.isMlc && POLICE_KINDS.includes(form.kind) && (
                <HmsField label="Police station informed (MLC)" required>
                  <input aria-label="Police station" style={INPUT} value={String(details.policeStation ?? '')} onChange={(e) => set('policeStation', e.target.value)} />
                </HmsField>
              )}
              {form.advice && (
                <div style={{ gridColumn: '1 / -1' }}>
                  <HmsField label={form.advice} required>
                    <textarea aria-label={form.advice} rows={3} style={TEXTAREA} value={advice} onChange={(e) => setAdvice(e.target.value)} />
                  </HmsField>
                </div>
              )}
              {(form.kind === 'LAMA' || form.kind === 'DAMA') && (
                <label style={{ gridColumn: '1 / -1', display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13px' }}>
                  <input type="checkbox" checked={!!details.risksExplained} onChange={(e) => set('risksExplained', e.target.checked)} />
                  The risks of leaving were explained to the patient or relative, who signed the form.
                </label>
              )}
              <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '8px' }}>
                <HmsButton disabled={busy} onClick={save}>Save: {form.label}</HmsButton>
                <HmsButton variant="secondary" disabled={busy} onClick={() => setKind('')}>Cancel</HmsButton>
              </div>
            </div>
          )}
        </>
      )}
      {summary && <SummaryDialog visitId={v.id} onClose={() => setSummary(false)} />}
    </section>
  );
};

// ---------------------------------------------------------------- the ED summary (discharge / referral / transfer)

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const VITAL_LABEL: Record<string, string> = { pulse: 'Pulse', bpSystolic: 'BP sys', bpDiastolic: 'BP dia', respRate: 'RR', spo2: 'SpO₂', temperature: 'Temp', gcs: 'GCS', painScore: 'Pain', bloodSugar: 'RBS' };

const summaryHtml = (s: EdSummary) => {
  const d = s.disposition;
  const vit = s.vitals ? Object.entries(s.vitals).filter(([, x]) => x !== null).map(([k, x]) => `${VITAL_LABEL[k] || k} ${x}`).join(' · ') : '';
  const rows = (items: string[]) => items.length ? `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>` : '<p>None</p>';
  return `<h2 style="margin:0">Emergency summary — ${esc(d?.label || 'in progress')}</h2>
    <p><b>${esc(s.patient.name)}</b> · ${esc(s.patient.uhid)} · ${esc(s.patient.gender)} · ${esc(s.edNumber)}${s.isMlc ? ' · <b>MLC</b>' : ''}<br>
    Arrived ${esc(when(s.arrivedAt))} (${esc(s.arrivalMode)})${s.closedAt ? ` · left ${esc(when(s.closedAt))}` : ''} · Triage ${esc(s.triage || '—')} · Doctor ${esc(s.doctor || '—')}<br>
    Allergies: ${esc(s.patient.allergies.join(', ') || 'none recorded')}</p>
    <h3>Complaint</h3><p>${esc(s.chiefComplaint || '—')}</p>
    ${vit ? `<h3>Vitals</h3><p>${esc(vit)}</p>` : ''}
    <h3>Notes</h3>${rows(s.notes.map((n) => `${esc(when(n.at))} · ${esc(n.kind.toLowerCase())} · ${esc(n.text)} — ${esc(n.by)}`))}
    <h3>Treatment given</h3>${rows(s.treatment.map((t) => `${esc(t.name)}${t.instructions ? ` (${esc(t.instructions)})` : ''} — ${esc(when(t.at))}`))}
    <h3>Investigations</h3>${rows(s.investigations.map((i) => `${esc(i.name)}: ${i.results.length ? i.results.map((r) => `${esc(r.name)} ${esc(r.value)} ${esc(r.unit)}${r.flag && r.flag !== 'NORMAL' ? ` [${esc(r.flag)}]` : ''}`).join(', ') : esc(i.status)}`))}
    ${d ? `<h3>Diagnosis</h3><p>${esc(d.diagnosis || '—')}</p>
      ${d.advice ? `<h3>Advice</h3><p style="white-space:pre-wrap">${esc(d.advice)}</p>` : ''}
      ${Object.keys(d.details).length ? `<h3>Details</h3>${rows(Object.entries(d.details).map(([k, x]) => `${esc(k)}: ${esc(String(x))}`))}` : ''}
      <p>Decided by ${esc(d.decidedBy)} · ${esc(when(d.decidedAt))}</p>` : ''}
    <p style="color:#555">ED charges: ${s.charges.items} items, ₹${esc(s.charges.total)} · ${brandName('North Hospital')} Emergency</p>`;
};

const SummaryDialog: React.FC<{ visitId: string; onClose: () => void }> = ({ visitId, onClose }) => {
  const [s, setS] = useState<EdSummary | null>(null);
  const [error, setError] = useState('');
  React.useEffect(() => { emergencyService.summary(visitId).then(setS).catch((e) => setError(edError(e, 'Could not build the summary.'))); }, [visitId]);
  const print = () => {
    const w = window.open('', '_blank', 'width=800,height=900');
    if (!w || !s) return;
    w.document.write(`<!doctype html><title>${esc(s.edNumber)} summary</title><body style="font-family:Inter,Arial,sans-serif;margin:24px;font-size:14px">${summaryHtml(s)}<script>window.print()</script></body>`);
    w.document.close();
  };
  return (
    <HmsModal title="ED summary" description={s ? `${s.patient.name} · ${s.edNumber}` : ''} onClose={onClose} width={760}
      footer={<><HmsButton variant="secondary" icon={Printer} disabled={!s} onClick={print}>Print</HmsButton><HmsButton variant="secondary" onClick={onClose}>Close</HmsButton></>}>
      {error ? <HmsNotice tone="red">{error}</HmsNotice> : !s ? <HmsEmpty>Loading…</HmsEmpty> : (
        <div style={{ fontSize: '14px', lineHeight: 1.5 }} dangerouslySetInnerHTML={{ __html: summaryHtml(s) }} />
      )}
    </HmsModal>
  );
};
