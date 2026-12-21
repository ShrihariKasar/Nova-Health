// Medication tasks of the IPD patient panel (HMS design, no pop-ups): prescribe, bedside e-MAR, indents & returns.
// Each sends exactly what its old pop-up sent (InpatientPrescriptionModal, EMarAdministrationModal, WardDrugIndentModal).
import React, { useCallback, useEffect, useState } from 'react';
import { Ban, Check, ListPlus, Plus, Send, Trash2, Undo2, X } from 'lucide-react';
import { INPUT, HmsBadge, HmsButton, HmsField, HmsNotice, HmsToggle } from '../../components/hms';
import { ipdService } from '../../services/ipdService';
import type {
  InpatientAdmissionRecord, InpatientDrugReturnRecord, InpatientMedicationOrderRecord, MedicationAdministrationRecord, WardMedicationIndentRecord,
} from '../../services/ipdService';
import { Actions, Body, Choice, Grid, GridButton, Muted, SubHead, Table } from './sectionParts';

type Adm = InpatientAdmissionRecord;
const when = (s?: string | null) => (s ? new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const pretty = (s?: string | null) => (s ? s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '—');
const apiError = (e: unknown, fallback: string) => (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;
const select = (v: string, set: (x: string) => void, opts: [string, string][]) => (
  <select style={INPUT} value={v} onChange={(e) => set(e.target.value)}>{opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
);
/** status line shown under a form: one of error / done */
const Outcome: React.FC<{ error: string; done: string }> = ({ error, done }) => (
  <>{error && <HmsNotice tone="red">{error}</HmsNotice>}{done && <HmsNotice tone="green">{done}</HmsNotice>}</>
);

const ROUTES: [string, string][] = [['ORAL', 'Oral'], ['IV_BOLUS', 'IV bolus'], ['IV_INFUSION', 'IV infusion'], ['IM', 'IM'], ['SC', 'SC'],
  ['INHALATION', 'Inhalation / nebuliser'], ['TOPICAL', 'Topical'], ['SUBLINGUAL', 'Sublingual'], ['RECTAL', 'Rectal'], ['OTHER', 'Other']];
const FREQS: [string, string][] = [['STAT', 'STAT · once now'], ['OD', 'OD · 08:00'], ['BD', 'BD · 08:00, 20:00'], ['TID', 'TID · 08:00, 14:00, 20:00'],
  ['QID', 'QID · 06, 12, 18, 24'], ['Q4H', 'Every 4 hours'], ['Q6H', 'Every 6 hours'], ['Q8H', 'Every 8 hours'], ['HS', 'HS · bedtime 21:00'], ['PRN', 'PRN · as needed']];

/* ------------------------------------------------------------------ prescribe */

// Strict formulary: the medicine is picked from this hospital's pharmacy list (GET /pharmacy/medicines/?q=); a name
// that is not in the list cannot be prescribed (the server refuses it too). The Pharmacy Admin adds missing medicines.
type FormularyItem = {
  id: string; name: string; item_code: string; generic_name?: string | null; strength?: string | null;
  is_narcotic?: boolean; is_high_risk?: boolean; available_stock?: number;
};

// the bedside allergy check the pop-up made (the server checks again and can refuse)
function allergyConflict(medicine: string, allergies: string[]): string {
  const med = medicine.toLowerCase();
  for (const a of allergies) {
    const al = a.toLowerCase().trim();
    if (al && med.includes(al)) return `Matches the recorded allergy: ${a}.`;
    if (al.includes('penicillin') && (med.includes('amox') || med.includes('amp') || med.includes('augmentin'))) return `Penicillin allergy: cross-reacts with ${medicine}.`;
    if ((al.includes('aspirin') || al.includes('nsaid')) && (med.includes('ibuprofen') || med.includes('diclofenac'))) return `NSAID sensitivity: cross-reacts with ${medicine}.`;
  }
  return '';
}

const ORDER_TONE: Record<string, 'green' | 'amber' | 'gray'> = { ACTIVE: 'green', HELD: 'amber', DISCONTINUED: 'gray', COMPLETED: 'gray' };

export const PrescribeSection: React.FC<{ admission: Adm; onChanged: () => void }> = ({ admission, onChanged }) => {
  const [orders, setOrders] = useState<InpatientMedicationOrderRecord[]>([]);
  const [name, setName] = useState('');
  const [med, setMed] = useState<FormularyItem | null>(null);
  const [options, setOptions] = useState<FormularyItem[] | null>(null);   // null = not searched yet
  const [generic, setGeneric] = useState('');
  const [dose, setDose] = useState('1 dose');
  const [route, setRoute] = useState('ORAL');
  const [freq, setFreq] = useState('BD');
  const [instructions, setInstructions] = useState('');
  const [highAlert, setHighAlert] = useState(false);
  const [narcotic, setNarcotic] = useState(false);
  const [serverConflict, setServerConflict] = useState('');
  const [override, setOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [stopping, setStopping] = useState<string | null>(null);
  const [stopReason, setStopReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const load = useCallback(() => { ipdService.getMedicationOrders(admission.id).then(setOrders).catch(() => setOrders([])); }, [admission.id]);
  useEffect(load, [load]);

  const conflict = allergyConflict(name, admission.patientAllergies || []) || serverConflict;
  // typing searches the pharmacy list; only a picked item can be prescribed
  useEffect(() => {
    const q = name.trim();
    if (med || q.length < 2) { setOptions(null); return; }
    let live = true;
    const t = window.setTimeout(() => {
      ipdService.searchFormulary(q)
        .then((rows) => { if (live) setOptions(rows as FormularyItem[]); })
        .catch(() => { if (live) setOptions([]); });
    }, 250);
    return () => { live = false; window.clearTimeout(t); };
  }, [name, med]);
  const pick = (m: FormularyItem) => {
    setMed(m); setName(m.name); setGeneric(m.generic_name || ''); setHighAlert(!!m.is_high_risk); setNarcotic(!!m.is_narcotic);
    setOptions(null); setServerConflict(''); setError('');
  };
  const reset = () => {
    setName(''); setMed(null); setOptions(null); setGeneric(''); setDose('1 dose'); setRoute('ORAL'); setFreq('BD'); setInstructions('');
    setHighAlert(false); setNarcotic(false); setServerConflict(''); setOverride(false); setOverrideReason('');
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setDone('');
    if (!med) { setError('Choose the medicine from the pharmacy list.'); return; }
    if (conflict && (!override || !overrideReason.trim())) { setError('Allergy stop: the consultant must authorise an override and give the reason.'); return; }
    setBusy(true);
    setError('');
    try {
      await ipdService.createMedicationOrder(admission.id, {
        medicineId: med.id, medicineName: med.name, genericName: generic.trim(), dosage: dose.trim(), route, frequency: freq, instructions: instructions.trim(),
        isHighAlert: highAlert, isNarcotic: narcotic, allergyOverrideAuthorized: override, allergyOverrideReason: overrideReason.trim(),
      });
      setDone(`${med.name} prescribed; its doses are now on the e-MAR.`);
      reset();
      load();
      onChanged();
    } catch (err) {
      const data = (err as { response?: { data?: { hasAllergyConflict?: boolean; conflictDetails?: string; error?: string } } })?.response?.data;
      if (data?.hasAllergyConflict) setServerConflict(data.conflictDetails || 'Cross-reactive drug class.');
      setError(data?.error || 'Could not save the prescription.');
    } finally {
      setBusy(false);
    }
  };
  const stop = async (id: string) => {
    if (!stopReason.trim()) { setError('Give the reason for stopping.'); return; }
    setBusy(true);
    setError('');
    try {
      await ipdService.discontinueMedicationOrder(id, stopReason.trim());
      setDone('Order stopped; its remaining doses are held.');
      setStopping(null);
      setStopReason('');
      load();
      onChanged();
    } catch (err) {
      setError(apiError(err, 'Could not stop the order.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Body>
      <Muted>Allergies: {admission.patientAllergies?.length ? admission.patientAllergies.join(', ') : 'none recorded (NKDA)'}</Muted>
      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <Grid min={240}>
          <HmsField label="Medicine" required hint={med ? `${med.item_code}${med.strength ? ` · ${med.strength}` : ''} · in stock ${med.available_stock ?? 0}` : 'Type 2+ letters and pick from the pharmacy list.'}>
            <div style={{ position: 'relative' }}>
              <input style={INPUT} value={name} autoComplete="off" placeholder="Search the pharmacy list, e.g. para"
                onChange={(e) => { setName(e.target.value); setMed(null); setServerConflict(''); }} />
              {options !== null && (
                <div role="listbox" style={{ position: 'absolute', zIndex: 20, left: 0, right: 0, top: 'calc(100% + 4px)', background: '#fff',
                  border: '1px solid #d0d5dd', borderRadius: '8px', boxShadow: '0 8px 24px rgba(16,24,40,0.12)', maxHeight: '260px', overflowY: 'auto' }}>
                  {options.length === 0
                    ? <div style={{ padding: '10px 12px', fontSize: '13px', color: '#b42318' }}>Not in the pharmacy list. The Pharmacy Admin adds it first; then prescribe.</div>
                    : options.map((m) => (
                      <button key={m.id} type="button" role="option" aria-selected={false} onClick={() => pick(m)}
                        style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', border: 0, borderBottom: '1px solid #f2f4f7', background: 'transparent', cursor: 'pointer' }}>
                        <div style={{ fontSize: '13px', fontWeight: 600 }}>{m.name}{m.is_narcotic ? ' · controlled' : ''}{m.is_high_risk ? ' · high-alert' : ''}</div>
                        <div style={{ fontSize: '12px', color: '#667085' }}>{[m.item_code, m.generic_name, m.strength, `in stock ${m.available_stock ?? 0}`].filter(Boolean).join(' · ')}</div>
                      </button>
                    ))}
                </div>
              )}
            </div>
          </HmsField>
          <HmsField label="Generic name"><input style={INPUT} value={generic} readOnly placeholder="From the pharmacy list" /></HmsField>
        </Grid>
        <Grid cols="repeat(4, minmax(0, 1fr))">
          <HmsField label="Dose" required><input style={INPUT} value={dose} onChange={(e) => setDose(e.target.value)} required /></HmsField>
          <HmsField label="Route">{select(route, setRoute, ROUTES)}</HmsField>
          <HmsField label="Frequency">{select(freq, setFreq, FREQS)}</HmsField>
          <HmsField label="Instructions"><input style={INPUT} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="e.g. after food" /></HmsField>
        </Grid>
        <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
          {/* the pharmacy list's flags always apply (the server enforces them too); the doctor may only add one */}
          <HmsToggle checked={highAlert} onChange={(v) => setHighAlert(v || !!med?.is_high_risk)} label="High-alert medicine (a second nurse witnesses each dose)" showLabel />
          <HmsToggle checked={narcotic} onChange={(v) => setNarcotic(v || !!med?.is_narcotic)} label="Controlled drug (Schedule X / narcotic)" showLabel />
        </div>
        {conflict && (
          <>
            <HmsNotice tone="red">Allergy stop: {conflict} Only the consultant can override, with a reason.</HmsNotice>
            <Grid min={240}>
              <HmsField label="Consultant override">
                <div style={{ minHeight: '40px', display: 'flex', alignItems: 'center' }}>
                  <HmsToggle checked={override} onChange={setOverride} label="I authorise this despite the allergy" showLabel />
                </div>
              </HmsField>
              <HmsField label="Reason for the override"><input style={INPUT} value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} disabled={!override} /></HmsField>
            </Grid>
          </>
        )}
        <Outcome error={error} done={done} />
        <Actions><HmsButton variant="primary" icon={Send} submit disabled={busy}>{busy ? 'Saving…' : 'Prescribe'}</HmsButton></Actions>
      </form>

      <SubHead>Prescriptions ({orders.length})</SubHead>
      {orders.length === 0 ? <Muted>No prescriptions yet.</Muted> : (
        <Table head={['Medicine', 'Dose · route · frequency', 'By', 'Status', 'Instructions']} rows={orders.map((o) => [
          <span key="n">{o.medicineName}{o.isHighAlert ? ' · high-alert' : ''}{o.isNarcotic ? ' · controlled' : ''}</span>,
          `${o.dosage} · ${pretty(o.route)} · ${o.frequency}`, o.prescribedByName || '—',
          o.status === 'ACTIVE'
            ? (stopping === o.id
              ? <span key="s" style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <input style={{ ...INPUT, minWidth: '160px' }} value={stopReason} onChange={(e) => setStopReason(e.target.value)} placeholder="Reason" autoFocus />
                  <HmsButton size="sm" variant="danger" onClick={() => void stop(o.id)} disabled={busy}>Stop</HmsButton>
                  <HmsButton size="sm" variant="secondary" icon={X} onClick={() => { setStopping(null); setStopReason(''); }}>Cancel</HmsButton>
                </span>
              : <span key="s" style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <HmsBadge tone="green">ACTIVE</HmsBadge>
                  <HmsButton size="sm" variant="secondary" icon={Ban} onClick={() => setStopping(o.id)}>Stop</HmsButton>
                </span>)
            : <HmsBadge key="s" tone={ORDER_TONE[o.status] || 'gray'}>{o.status}</HmsBadge>,
          o.instructions || '—',
        ])} />
      )}
    </Body>
  );
};

/* ------------------------------------------------------------------ bedside e-MAR */

const MAR_TONE: Record<string, 'blue' | 'green' | 'amber' | 'red' | 'gray'> = { SCHEDULED: 'blue', GIVEN: 'green', PATIENT_REFUSED: 'amber', MISSED: 'red', HELD_BY_DOCTOR: 'gray' };
const defaultSite = (route: string) => (route.includes('IV') ? 'Peripheral IV line cannula' : route === 'IM' ? 'Right Deltoid IM' : route === 'SC' ? 'Abdominal subcutaneous' : 'Oral with water');

export const EmarSection: React.FC<{ admission: Adm; onChanged: () => void }> = ({ admission, onChanged }) => {
  const [rows, setRows] = useState<MedicationAdministrationRecord[]>([]);
  const [filter, setFilter] = useState('SCHEDULED');
  const [doseId, setDoseId] = useState<string | null>(null);
  const [mode, setMode] = useState<'GIVEN' | 'OMIT'>('GIVEN');
  const [site, setSite] = useState('');
  const [remarks, setRemarks] = useState('');
  const [witness, setWitness] = useState('');
  const [wardNurses, setWardNurses] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => { ipdService.getIpdNurses().then(setWardNurses).catch(() => setWardNurses([])); }, []);
  const [omit, setOmit] = useState<'PATIENT_REFUSED' | 'MISSED' | 'HELD_BY_DOCTOR'>('PATIENT_REFUSED');
  const [omitReason, setOmitReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const load = useCallback(() => { ipdService.getMarRecords(admission.id).then(setRows).catch(() => setRows([])); }, [admission.id]);
  useEffect(load, [load]);

  const shown = rows.filter((r) => filter === 'ALL' || (filter === 'OMITTED' ? ['MISSED', 'PATIENT_REFUSED', 'HELD_BY_DOCTOR'].includes(r.status) : r.status === filter));
  const dose = rows.find((r) => r.id === doseId);
  const startDose = (r: MedicationAdministrationRecord, m: 'GIVEN' | 'OMIT') => {
    setDoseId(r.id); setMode(m); setSite(defaultSite(r.route)); setRemarks(''); setWitness(''); setOmit('PATIENT_REFUSED'); setOmitReason(''); setError(''); setDone('');
  };
  const record = async () => {
    if (!dose) return;
    if (mode === 'GIVEN' && (dose.isHighAlert || dose.isNarcotic) && !witness) { setError('High-alert or controlled medicine: choose the second nurse who checked the dose with you.'); return; }
    if (mode === 'OMIT' && !omitReason.trim()) { setError('Give the reason the dose was not given.'); return; }
    setBusy(true);
    setError('');
    try {
      await ipdService.recordMarAction(dose.id, mode === 'GIVEN'
        ? { action: 'GIVEN', siteOfAdministration: site.trim(), ...(dose.isHighAlert || dose.isNarcotic ? { dualWitnessNurseId: witness } : {}), remarks: remarks.trim() }
        : { action: omit, omissionReason: omitReason.trim() });
      setDone(`${dose.medicationName}: ${mode === 'GIVEN' ? 'given' : pretty(omit).toLowerCase()}.`);
      setDoseId(null);
      load();
      onChanged();
    } catch (err) {
      setError(apiError(err, 'Could not record the dose.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Body>
      <Choice options={[['SCHEDULED', `Due (${rows.filter((r) => r.status === 'SCHEDULED').length})`], ['GIVEN', 'Given'], ['OMITTED', 'Not given'], ['ALL', 'All']]}
        value={filter} onChange={setFilter} />
      {shown.length === 0 ? <Muted>No doses here. Doses appear when a medicine is prescribed.</Muted> : (
        <Table head={['Due', 'Medicine', 'Dose · route', 'Status', 'Given / reason']} rows={shown.map((r) => [
          r.scheduledTime || r.scheduledSlot || '—',   // a clock time such as "08:00", not a date
          <span key="m">{r.medicationName}{r.isHighAlert || r.isNarcotic ? ' · witness needed' : ''}</span>,
          `${r.dosage} · ${pretty(r.route)}`,
          r.status === 'SCHEDULED'
            ? <span key="a" style={{ display: 'flex', gap: '6px' }}>
                <HmsButton size="sm" variant={doseId === r.id && mode === 'GIVEN' ? 'primary' : 'secondary'} icon={Check} onClick={() => startDose(r, 'GIVEN')}>Give</HmsButton>
                <HmsButton size="sm" variant={doseId === r.id && mode === 'OMIT' ? 'primary' : 'secondary'} icon={Ban} onClick={() => startDose(r, 'OMIT')}>Not given</HmsButton>
              </span>
            : <HmsBadge key="a" tone={MAR_TONE[r.status] || 'gray'}>{pretty(r.status)}</HmsBadge>,
          r.status === 'GIVEN' ? `${when(r.administeredTime)} · ${r.administeredByName || ''}${r.dualWitnessNurse ? ` · witness ${r.dualWitnessNurse}` : ''}`
            : r.omissionReason || r.remarks || '—',
        ])} />
      )}
      {dose && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <SubHead>{mode === 'GIVEN' ? 'Give' : 'Not given'} · {dose.medicationName} {dose.dosage}</SubHead>
          {mode === 'GIVEN' ? (
            <Grid min={220}>
              <HmsField label="Site"><input style={INPUT} value={site} onChange={(e) => setSite(e.target.value)} /></HmsField>
              {(dose.isHighAlert || dose.isNarcotic) && (
                <HmsField label="Second nurse" required>
                  <select style={INPUT} value={witness} onChange={(e) => setWitness(e.target.value)}>
                    <option value="">{wardNurses.length ? 'Choose the nurse who checked with you' : 'No other IPD nurse found'}</option>
                    {wardNurses.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
                  </select>
                </HmsField>
              )}
              <HmsField label="Remarks"><input style={INPUT} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional" /></HmsField>
            </Grid>
          ) : (
            <Grid min={240}>
              <HmsField label="Why">{select(omit, (v) => setOmit(v as typeof omit), [['PATIENT_REFUSED', 'Patient refused'], ['MISSED', 'Missed (off the ward, e.g. for a test)'], ['HELD_BY_DOCTOR', 'Held by the doctor']])}</HmsField>
              <HmsField label="Reason" required><input style={INPUT} value={omitReason} onChange={(e) => setOmitReason(e.target.value)} /></HmsField>
            </Grid>
          )}
          <Actions>
            <HmsButton variant="secondary" icon={X} onClick={() => setDoseId(null)}>Cancel</HmsButton>
            <HmsButton variant="primary" icon={Check} onClick={() => void record()} disabled={busy}>{busy ? 'Saving…' : mode === 'GIVEN' ? 'Record dose given' : 'Record not given'}</HmsButton>
          </Actions>
        </div>
      )}
      <Outcome error={error} done={done} />
    </Body>
  );
};

/* ------------------------------------------------------------------ ward indents & returns */

type Line = { medicineName: string; medicineId?: string; medicationOrderId?: string; dosage: string; route: string; quantityRequested: number };
const NEW_LINE: Line = { medicineName: '', dosage: '1 dose', route: 'ORAL', quantityRequested: 1 };
const INDENT_TONE: Record<string, 'blue' | 'green' | 'amber' | 'gray'> = { SUBMITTED: 'blue', PARTIALLY_DISPENSED: 'amber', DISPENSED: 'green', CANCELLED: 'gray' };
const RETURN_REASONS: [string, string][] = [['MEDICATION_CHANGED', 'Medicine changed by the doctor'], ['MEDICATION_DISCONTINUED', 'Medicine stopped'],
  ['PATIENT_DISCHARGED', 'Patient discharged'], ['EXCESS_DISPENSED', 'Too much issued'], ['OTHER', 'Other']];

export const IndentSection: React.FC<{ admission: Adm; onChanged: () => void }> = ({ admission, onChanged }) => {
  const [view, setView] = useState('INDENTS');
  const [indents, setIndents] = useState<WardMedicationIndentRecord[]>([]);
  const [returns, setReturns] = useState<InpatientDrugReturnRecord[]>([]);
  const [active, setActive] = useState<InpatientMedicationOrderRecord[]>([]);
  const [priority, setPriority] = useState('ROUTINE');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([{ ...NEW_LINE }]);
  const [formulary, setFormulary] = useState<{ id: string; name: string; item_code: string; unit_price: string }[]>([]);
  const [rName, setRName] = useState('');
  const [rQty, setRQty] = useState(1);
  const [rReason, setRReason] = useState('MEDICATION_CHANGED');
  const [rOk, setROk] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const load = useCallback(() => {
    Promise.all([ipdService.getWardIndents(admission.id), ipdService.getDrugReturns(admission.id), ipdService.getMedicationOrders(admission.id, { status: 'ACTIVE' })])
      .then(([i, r, o]) => { setIndents(i); setReturns(r); setActive(o); }).catch(() => undefined);
  }, [admission.id]);
  useEffect(load, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string | ((x: unknown) => string), fail: string) => {
    setBusy(true); setError(''); setDone('');
    try { const x = await fn(); setDone(typeof ok === 'string' ? ok : ok(x)); load(); onChanged(); return true; }
    catch (e) { setError(apiError(e, fail)); return false; }
    finally { setBusy(false); }
  };
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const typeMedicine = (i: number, value: string) => {
    // picking a formulary suggestion records the medicine; Pharmacy prices it
    const match = formulary.find((m) => m.name === value);
    setLine(i, { medicineName: value, medicineId: match?.id, medicationOrderId: match ? undefined : lines[i].medicationOrderId });
    if (!match && value.trim().length >= 2) ipdService.searchFormulary(value.trim()).then(setFormulary).catch(() => setFormulary([]));
  };
  const fromOrders = () => {
    if (!active.length) { setError('No active prescriptions to copy.'); return; }
    setLines(active.map((o) => ({ medicineName: o.medicineName, medicationOrderId: o.id, dosage: o.dosage, route: o.route,
      quantityRequested: o.frequency === 'STAT' ? 1 : o.frequency === 'TID' ? 3 : o.frequency === 'BD' ? 2 : 1 })));
    setError('');
  };
  const sendIndent = async () => {
    const valid = lines.filter((l) => l.medicineName.trim());
    if (!valid.length) { setError('Add at least one medicine.'); return; }
    const ok = await run(() => ipdService.createWardIndent(admission.id, {
      admissionId: admission.id, priority, notes: notes.trim(),
      // the server prices each line from the formulary
      items: valid.map(({ medicineName, medicineId, medicationOrderId, dosage, route, quantityRequested }) => ({ medicineName, medicineId, medicationOrderId, dosage, route, quantityRequested })),
    }), 'Indent sent to the pharmacy.', 'Could not send the indent.');
    if (ok) { setLines([{ ...NEW_LINE }]); setNotes(''); }
  };
  const sendReturn = async () => {
    if (!rName.trim()) { setError('Choose the medicine to return.'); return; }
    const ok = await run(() => ipdService.createDrugReturn(admission.id, {
      admissionId: admission.id, medicineName: rName.trim(), quantityReturned: Number(rQty), unitPrice: '50.00', returnReason: rReason, conditionVerified: rOk,
    }), 'Return sent to the pharmacy.', 'Could not send the return.');
    if (ok) { setRName(''); setRQty(1); }
  };
  const issued = Array.from(new Set(indents.flatMap((i) => i.items.filter((it) => it.quantityDispensed > 0).map((it) => it.medicineName))));

  return (
    <Body>
      <Choice options={[['INDENTS', `Indents (${indents.length})`], ['RETURNS', `Returns (${returns.length})`]]} value={view} onChange={(v) => { setView(v); setError(''); setDone(''); }} />
      {view === 'INDENTS' ? (
        <>
          <SubHead>New indent to the pharmacy</SubHead>
          <Grid min={240}>
            <HmsField label="Priority"><Choice options={[['ROUTINE', 'Routine'], ['URGENT', 'Urgent'], ['STAT_EMERGENCY', 'STAT']]} value={priority} onChange={setPriority} /></HmsField>
            <HmsField label="Notes"><input style={INPUT} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" /></HmsField>
          </Grid>
          <datalist id="ipd-indent-formulary">{formulary.map((m) => <option key={m.id} value={m.name}>{`${m.item_code} · ₹${m.unit_price}`}</option>)}</datalist>
          {lines.map((l, i) => (
            <Grid key={i} cols="minmax(160px, 2fr) repeat(3, minmax(90px, 1fr)) auto">
              <HmsField label="Medicine"><input style={INPUT} list="ipd-indent-formulary" value={l.medicineName} onChange={(e) => typeMedicine(i, e.target.value)} placeholder="Search the formulary" /></HmsField>
              <HmsField label="Dose"><input style={INPUT} value={l.dosage} onChange={(e) => setLine(i, { dosage: e.target.value })} /></HmsField>
              <HmsField label="Route">{select(l.route, (v) => setLine(i, { route: v }), ROUTES.slice(0, 6))}</HmsField>
              <HmsField label="Quantity"><input type="number" min={1} style={INPUT} value={l.quantityRequested} onChange={(e) => setLine(i, { quantityRequested: Number(e.target.value) })} /></HmsField>
              <GridButton><HmsButton variant="secondary" icon={Trash2} onClick={() => setLines(lines.filter((_, j) => j !== i))} disabled={lines.length === 1}>Remove</HmsButton></GridButton>
            </Grid>
          ))}
          <Actions>
            <HmsButton variant="secondary" icon={ListPlus} onClick={fromOrders}>Copy from prescriptions</HmsButton>
            <HmsButton variant="secondary" icon={Plus} onClick={() => setLines([...lines, { ...NEW_LINE }])}>Add medicine</HmsButton>
            <HmsButton variant="primary" icon={Send} onClick={() => void sendIndent()} disabled={busy}>Send indent</HmsButton>
          </Actions>
          <Outcome error={error} done={done} />
          <SubHead>Indents ({indents.length})</SubHead>
          {indents.length === 0 ? <Muted>No indents yet.</Muted> : (
            <Table head={['Indent', 'Raised', 'Priority', 'Status', 'Medicines (issued / asked)']} rows={indents.map((d) => [
              d.indentNumber, `${when(d.createdAt)} · ${d.requestedByName || ''}`, pretty(d.priority),
              <span key="s" style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <HmsBadge tone={INDENT_TONE[d.status] || 'gray'}>{pretty(d.status)}</HmsBadge>
                {d.status === 'SUBMITTED' && <HmsButton size="sm" variant="secondary" disabled={busy}
                  onClick={() => void run(() => ipdService.dispenseWardIndent(d.id), 'Indent issued by the pharmacy.', 'Could not issue the indent.')}>Issue</HmsButton>}
              </span>,
              d.items.map((it) => `${it.medicineName} ${it.quantityDispensed}/${it.quantityRequested}`).join(' · '),
            ])} />
          )}
        </>
      ) : (
        <>
          <SubHead>Return unused medicine</SubHead>
          <datalist id="ipd-returnable">{issued.map((n) => <option key={n} value={n} />)}</datalist>
          <Grid min={180}>
            <HmsField label="Medicine"><input style={INPUT} list="ipd-returnable" value={rName} onChange={(e) => setRName(e.target.value)} placeholder="Issued to this patient" /></HmsField>
            <HmsField label="Quantity"><input type="number" min={1} style={INPUT} value={rQty} onChange={(e) => setRQty(Number(e.target.value))} /></HmsField>
            <HmsField label="Reason">{select(rReason, setRReason, RETURN_REASONS)}</HmsField>
            <HmsField label="Condition">
              <div style={{ minHeight: '40px', display: 'flex', alignItems: 'center' }}><HmsToggle checked={rOk} onChange={setROk} label="Sealed and fit to reuse" showLabel /></div>
            </HmsField>
          </Grid>
          <Actions><HmsButton variant="primary" icon={Undo2} onClick={() => void sendReturn()} disabled={busy}>Send return</HmsButton></Actions>
          <Outcome error={error} done={done} />
          <SubHead>Returns ({returns.length})</SubHead>
          {returns.length === 0 ? <Muted>No returns yet.</Muted> : (
            <Table head={['Return', 'Medicine', 'Qty', 'Status', 'Credit']} rows={returns.map((r) => [
              r.returnNumber, r.medicineName, r.quantityReturned,
              <span key="s" style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <HmsBadge tone={r.status === 'ACCEPTED_CREDITED' ? 'green' : r.status === 'REJECTED' ? 'red' : 'blue'}>{pretty(r.status)}</HmsBadge>
                {r.status === 'SUBMITTED' && <HmsButton size="sm" variant="secondary" disabled={busy}
                  onClick={() => void run(() => ipdService.acceptDrugReturn(r.id), (x) => `Return accepted and credited (${(x as { creditNoteReference?: string })?.creditNoteReference || 'credit note'}).`, 'Could not accept the return.')}>Accept</HmsButton>}
              </span>,
              r.status === 'ACCEPTED_CREDITED' ? `₹${r.creditAmount} · ${r.creditNoteReference}` : r.rejectionReason || '—',
            ])} />
          )}
        </>
      )}
    </Body>
  );
};
