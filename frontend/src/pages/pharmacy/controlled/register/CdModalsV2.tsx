// Pharmacy · controlled-drug register · shelf count and inspection report pop-ups, new look (docs/HEALTHRAY_GAP.md section 21,
// phase P6). Shelf count: the same steps and server calls as the old pop-up (choose the batch, enter the count, the difference
// shows, a witness verifies with their PIN, save); a reason is asked for when the count differs, as the old label said.
// Inspection report: the server's report as a table; Print register prints its own sheet (the old button printed the screen).
import React from 'react';
import { Printer, ShieldCheck } from 'lucide-react';
import { HmsButton, HmsField, HmsModal, HmsNotice, HmsStatusPill, HmsTable, INPUT, TEXTAREA } from '../../../../components/hms';
import type { HmsColumn } from '../../../../components/hms';
import { T } from '../../../../styles/tokens';
import { brandName } from '../../../../components/onboarding/useHospitalBrand';
import type { InspectionReportEntry } from '../../../../services/pharmacyControlledDrugService';
import { cdScheduleLabel } from '../../pharmacist/pharmacyRules';
import { EMPTY, Facts } from '../../pharmacist/opd/OpdSalesV2';
import { printCdRegister } from './cdPrint';
import { CD_MONO, cdWhen, twoLines } from './cdV2Shared';
import type { CdRegister } from './useCdRegister';

/* ---------------- Shelf count ---------------- */
export const CdReconcileV2: React.FC<{ w: CdRegister }> = ({ w }) => {
  const {
    eligibleWitnesses, handleSubmitReconciliation, handleVerifyReconcileWitness, isReconcileOpen, physicalCount, reconcileBatchId,
    reconcileDiscrepancyNotes, reconcileError, reconcileWitnessId, reconcileWitnessPin, reconcileWitnessVerified, setIsReconcileOpen,
    setPhysicalCount, setReconcileBatchId, setReconcileDiscrepancyNotes, setReconcileError, setReconcileWitnessId, setReconcileWitnessPin,
    setReconcileWitnessVerified, variance, vaultItems,
  } = w;
  if (!isReconcileOpen) return null;
  const batches = vaultItems.flatMap((v) => v.batches.map((b) => ({ v, b })));
  const witness = eligibleWitnesses.find((x) => x.id === reconcileWitnessId);
  const close = () => setIsReconcileOpen(false);
  const verify = () => {
    if (!reconcileWitnessId || !reconcileWitnessPin) {
      setReconcileError('Choose the witness and ask them to enter their PIN.');
      return;
    }
    handleVerifyReconcileWitness();
  };
  const save = () => {
    if (variance !== 0 && !reconcileDiscrepancyNotes.trim()) {
      setReconcileError('Write why the count differs from the register.');
      return;
    }
    handleSubmitReconciliation();
  };

  return (
    <HmsModal
      title="Count the shelf"
      description="Count one batch in the vault. A witness confirms the count with their PIN."
      onClose={close}
      width={580}
      footer={<>
        <HmsButton onClick={close}>Cancel</HmsButton>
        <HmsButton variant="primary" icon={ShieldCheck} onClick={save} disabled={batches.length === 0}>Save the count</HmsButton>
      </>}
    >
      {batches.length === 0 ? (
        <HmsNotice tone="amber">No controlled-drug batch is in stock, so there is nothing to count.</HmsNotice>
      ) : (
        <>
          <HmsField label="Medicine and batch" htmlFor="cd-count-batch" required>
            <select
              id="cd-count-batch"
              value={reconcileBatchId}
              onChange={(e) => {
                setReconcileBatchId(e.target.value);
                const b = vaultItems.flatMap((v) => v.batches).find((x) => x.id === e.target.value);
                if (b) setPhysicalCount(b.available_quantity);
              }}
              style={{ ...INPUT, cursor: 'pointer' }}
            >
              {batches.map(({ v, b }) => <option key={b.id} value={b.id}>{v.name} · {b.batch_number} · register balance {b.available_quantity}</option>)}
            </select>
          </HmsField>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <HmsField label="Counted on the shelf" htmlFor="cd-count-physical" required>
              <input id="cd-count-physical" type="number" min={0} inputMode="numeric" value={physicalCount} onChange={(e) => setPhysicalCount(Number(e.target.value))} style={{ ...INPUT, fontFamily: CD_MONO, fontWeight: 700 }} />
            </HmsField>
            <HmsField label="Difference">
              <div aria-live="polite" style={{ minHeight: '40px', display: 'flex', alignItems: 'center' }}>
                <HmsStatusPill state={variance === 0 ? 'done' : 'danger'} label={variance === 0 ? 'Matches the register' : `${variance > 0 ? '+' : ''}${variance} against the register`} />
              </div>
            </HmsField>
          </div>
          {variance !== 0 && (
            <HmsField label="Why the count differs" htmlFor="cd-count-reason" required hint="Saved with the count and written to the register as a discrepancy.">
              <textarea id="cd-count-reason" rows={2} value={reconcileDiscrepancyNotes} onChange={(e) => setReconcileDiscrepancyNotes(e.target.value)} placeholder="For example: one ampoule broken during the count, kept aside for write-off" style={{ ...TEXTAREA, minHeight: '64px' }} />
            </HmsField>
          )}
          <fieldset style={{ border: `1px solid ${T['border-card']}`, borderRadius: T['r-md'], padding: '12px 14px', margin: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <legend style={{ fontSize: '13px', fontWeight: 600, color: T['text-strong'], padding: '0 4px' }}>Witness</legend>
            {eligibleWitnesses.length === 0 ? (
              <div style={{ fontSize: '13px', color: T['text-secondary'] }}>No witness is available. A second pharmacist or a nurse must witness the count.</div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr) auto', gap: '8px', alignItems: 'end' }}>
                <HmsField label="Witness" htmlFor="cd-count-witness">
                  <select id="cd-count-witness" value={reconcileWitnessId} onChange={(e) => { setReconcileWitnessId(e.target.value); setReconcileWitnessVerified(false); }} style={{ ...INPUT, cursor: 'pointer' }}>
                    {eligibleWitnesses.map((x) => <option key={x.id} value={x.id}>{x.name}{x.badge ? ` (${x.badge})` : ''}</option>)}
                  </select>
                </HmsField>
                <HmsField label="Their PIN" htmlFor="cd-count-pin">
                  <input id="cd-count-pin" type="password" autoComplete="off" value={reconcileWitnessPin} onChange={(e) => { setReconcileWitnessPin(e.target.value); setReconcileWitnessVerified(false); }} style={INPUT} />
                </HmsField>
                <HmsButton onClick={verify}>Verify</HmsButton>
              </div>
            )}
            {reconcileWitnessVerified && <span><HmsStatusPill state="done" label={`Witness verified${witness ? `: ${witness.name}` : ''}`} /></span>}
          </fieldset>
        </>
      )}
      {reconcileError && <div role="alert" style={{ fontSize: '13px', color: 'var(--st-danger-text)', fontWeight: 600 }}>{reconcileError}</div>}
    </HmsModal>
  );
};

/* ---------------- Inspection report ---------------- */
export const CdExportV2: React.FC<{ w: CdRegister }> = ({ w }) => {
  const { cdNotice, exportLoading, inspectionData: r, isExportOpen, setCdNotice, setIsExportOpen } = w;
  if (!isExportOpen) return null;
  const hospital = brandName('North Hospital');
  const close = () => setIsExportOpen(false);
  const print = () => {
    if (r && !printCdRegister(r, hospital)) setCdNotice('The browser blocked the print window. Allow pop-ups for this site and press Print register again.');
  };
  const columns: HmsColumn<InspectionReportEntry>[] = [
    {
      key: 'entry', header: 'Entry',
      render: (e) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
          {twoLines(<span style={{ fontFamily: CD_MONO, fontWeight: 600, whiteSpace: 'nowrap' }}>{e.entry_number}</span>, <span style={{ whiteSpace: 'nowrap' }}>{e.timestamp}</span>)}
          {e.discrepancy_noted && <span style={{ whiteSpace: 'nowrap' }}><HmsStatusPill state="danger" label="Discrepancy" /></span>}
        </div>
      ),
    },
    { key: 'medicine', header: 'Medicine', render: (e) => <div style={{ maxWidth: '180px', minWidth: 0 }}>{twoLines(<strong>{e.medicine_name}</strong>, <>{cdScheduleLabel(e.schedule)} · <span style={{ fontFamily: CD_MONO }}>{e.batch_number || 'no batch'}</span></>, e.medicine_name)}</div> },
    { key: 'patient', header: 'Patient', render: (e) => <div style={{ maxWidth: '160px', minWidth: 0 }}>{e.patient_name ? twoLines(e.patient_name, <span style={{ fontFamily: CD_MONO }}>{e.patient_uhid}</span>, e.patient_name) : <span style={{ color: T['text-muted'] }}>No patient</span>}</div> },
    { key: 'prescriber', header: 'Prescriber', render: (e) => <div style={{ maxWidth: '160px', minWidth: 0 }}>{twoLines(e.prescribing_doctor || '—', e.doctor_license ? `reg. ${e.doctor_license}` : '', e.prescribing_doctor)}</div> },
    { key: 'qty', header: 'Given · left', align: 'right', render: (e) => <span style={{ fontFamily: CD_MONO, whiteSpace: 'nowrap' }}><strong>{e.quantity_dispensed}</strong> · {e.balance_stock_after}</span> },
    { key: 'signed', header: 'Signed by', render: (e) => <div style={{ maxWidth: '170px', minWidth: 0 }}>{twoLines(e.primary_pharmacist || '—', `Witness: ${e.witness_staff || e.witness_role || '—'}`)}</div> },
  ];

  return (
    <HmsModal
      title="Inspection report"
      description="Every controlled-drug register entry, for the drug inspector."
      onClose={close}
      width={1080}
      footer={<>
        <HmsButton onClick={close}>Close</HmsButton>
        <HmsButton variant="primary" icon={Printer} onClick={print} disabled={exportLoading || !r}>Print register</HmsButton>
      </>}
    >
      {cdNotice && <HmsNotice tone="amber">{cdNotice}</HmsNotice>}
      {exportLoading ? (
        <div style={EMPTY}>Putting the register together…</div>
      ) : !r ? (
        <HmsNotice tone="red">The report could not be loaded. Close this and press Inspection report again.</HmsNotice>
      ) : (
        <>
          <Facts rows={[
            ['Hospital', hospital],
            ['Facility code', r.facility_code || '—'],
            ['Drug licence', r.drug_license_number || '—'],
            ['NDPS permit', r.ndps_possession_permit || '—'],
            ['Period', `${r.period_start || 'From the first entry'} to ${r.period_end || '—'}`],
            ['Prepared', cdWhen(r.generated_at)],
          ]} />
          <HmsTable<InspectionReportEntry>
            caption={`Inspection register, ${r.entries.length} entries`}
            columns={columns}
            rows={r.entries}
            rowKey={(e) => e.entry_number}
            empty="No entries in the register."
          />
        </>
      )}
    </HmsModal>
  );
};
