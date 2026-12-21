// Pharmacy · controlled-drug register, new look (docs/HEALTHRAY_GAP.md section 21, phase P6): Register (chips, search, a table
// of entries and a side panel with the whole entry) and Vault balances (CdVaultV2). Count shelf and Inspection report sit on
// the page: inside the pharmacist workspace the old look hides them with its own header. Only what the records hold is shown:
// no made-up compliance rate, safes-locked status, council check or Rx number.
import React from 'react';
import { FileText, Printer, ShieldCheck } from 'lucide-react';
import { HmsButton, HmsChoiceChips, HmsCountChips, HmsNotice, HmsStatusPill, HmsTable } from '../../../../components/hms';
import type { HmsColumn } from '../../../../components/hms';
import { T } from '../../../../styles/tokens';
import { brandName } from '../../../../components/onboarding/useHospitalBrand';
import type { ControlledDrugRegisterEntry } from '../../../../services/pharmacyControlledDrugService';
import { CD_CHIPS, cdChipCount, cdEntryStatus, cdScheduleLabel, expiryLabel } from '../../pharmacist/pharmacyRules';
import { DETAIL, DETAIL_BODY, DETAIL_HEAD, EMPTY, Facts, SECTION, SearchBox } from '../../pharmacist/opd/OpdSalesV2';
import { CdVaultV2 } from './CdVaultV2';
import { CdExportV2, CdReconcileV2 } from './CdModalsV2';
import { printCdEntry } from './cdPrint';
import { CD_MONO, CD_SPLIT, ScheduleBadge, cdWhen, twoLines } from './cdV2Shared';
import type { CdRegister } from './useCdRegister';

/** The page: view switch, Count shelf, Inspection report, the day's figures, then the register or the vault. */
export const CdRegisterV2: React.FC<{ w: CdRegister }> = ({ w }) => {
  const { cdNotice, cdView, handleOpenExport, metrics, openReconcile, setCdNotice, setCdView } = w;
  return (
    <section aria-label="Controlled drugs" style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0, width: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <HmsChoiceChips label="Controlled drugs: view" value={cdView} onChange={(k) => setCdView(k as 'register' | 'vault')} items={[{ key: 'register', label: 'Register' }, { key: 'vault', label: 'Vault balances' }]} />
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <HmsButton icon={ShieldCheck} onClick={() => openReconcile()}>Count shelf</HmsButton>
          <HmsButton icon={FileText} onClick={handleOpenExport}>Inspection report</HmsButton>
        </div>
      </div>
      {metrics && (
        <div style={{ fontSize: '13px', color: T['text-secondary'], display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <span>{metrics.register_entries_today} {metrics.register_entries_today === 1 ? 'entry' : 'entries'} today</span>·
          <span>{metrics.register_entries_total} in the register</span>·
          <span style={metrics.open_discrepancies ? { color: 'var(--st-danger-text)', fontWeight: 600 } : undefined}>{metrics.open_discrepancies} open {metrics.open_discrepancies === 1 ? 'discrepancy' : 'discrepancies'}</span>·
          <span>{metrics.cd_items_tracked} controlled medicines, {metrics.low_stock_count} low on stock</span>
        </div>
      )}
      {cdNotice && <HmsNotice tone="amber" action={<HmsButton size="sm" variant="ghost" onClick={() => setCdNotice(null)}>Dismiss</HmsButton>}>{cdNotice}</HmsNotice>}
      {cdView === 'register' ? <CdEntriesV2 w={w} /> : <CdVaultV2 w={w} />}
      <CdReconcileV2 w={w} />
      <CdExportV2 w={w} />
    </section>
  );
};

/* ---------------- Register: entries + the chosen entry ---------------- */
const CdEntriesV2: React.FC<{ w: CdRegister }> = ({ w }) => {
  const { activePill, entries, loading, searchQuery, selectedEntry, setActivePill, setCdNotice, setSearchQuery, setSelectedEntry } = w;
  // The chosen entry while it is in the list; after a filter or search hides it, the first entry in the list
  const e = selectedEntry && entries.some((x) => x.id === selectedEntry.id) ? selectedEntry : entries[0] || null;
  const firstLoad = loading && entries.length === 0;
  const columns: HmsColumn<ControlledDrugRegisterEntry>[] = [
    { key: 'entry', header: 'Entry', render: (r) => twoLines(<span style={{ fontFamily: CD_MONO, fontWeight: 600, whiteSpace: 'nowrap' }}>{r.entry_number}</span>, <span style={{ whiteSpace: 'nowrap' }}>{cdWhen(r.created_at)}</span>) },
    {
      key: 'medicine', header: 'Medicine',
      render: (r) => <div style={{ maxWidth: '190px', minWidth: 0 }}>{twoLines(<strong>{r.medicine_name}</strong>, <>{cdScheduleLabel(r.medicine_schedule)} · <span style={{ fontFamily: CD_MONO }}>{r.batch_number || 'no batch'}</span></>, r.medicine_name)}</div>,
    },
    { key: 'patient', header: 'Patient', render: (r) => <div style={{ maxWidth: '160px', minWidth: 0 }}>{r.patient_name ? twoLines(r.patient_name, <span style={{ fontFamily: CD_MONO }}>{r.patient_uhid}</span>, r.patient_name) : <span style={{ color: T['text-muted'] }}>No patient</span>}</div> },
    {
      key: 'status', header: 'Status · given',
      render: (r) => {
        const s = cdEntryStatus(r);
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
            <span style={{ whiteSpace: 'nowrap' }}><HmsStatusPill state={s.state} label={s.label} /></span>
            <span title="Quantity given · balance left after it" style={{ fontFamily: CD_MONO, fontSize: '12px', color: T['text-secondary'], whiteSpace: 'nowrap' }}>{r.quantity_dispensed} given · {r.balance_stock_after} left</span>
          </div>
        );
      },
    },
  ];
  const print = () => {
    if (e && !printCdEntry(e, brandName('North Hospital'))) setCdNotice('The browser blocked the print window. Allow pop-ups for this site and press Print entry again.');
  };
  const status = e ? cdEntryStatus(e) : null;
  const facts = (rows: [string, React.ReactNode][]) => <Facts rows={rows.filter(([, v]) => v !== '' && v !== null && v !== undefined)} />;

  return (
    <div style={CD_SPLIT}>
      <section aria-label="Register entries" style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
        <HmsCountChips
          label="Register: filter"
          value={activePill}
          onChange={(k) => setActivePill(k as typeof activePill)}
          items={CD_CHIPS.map((c) => ({ key: c.key, label: c.label, count: firstLoad ? null : cdChipCount(c.key, activePill, entries), state: c.key === 'disc' ? 'danger' as const : 'neutral' as const }))}
        />
        <div style={{ display: 'flex' }}>
          <SearchBox id="cd-register-search" label="Search medicine, patient, UHID, prescriber or entry" value={searchQuery} onChange={setSearchQuery} />
        </div>
        <div style={{ maxHeight: 'calc(100vh - 330px)', overflowY: 'auto', minWidth: 0 }}>
          <HmsTable<ControlledDrugRegisterEntry>
            caption="Controlled-drug register, newest first"
            columns={columns}
            rows={entries}
            rowKey={(r) => r.id}
            loading={firstLoad}
            selectedKey={e?.id ?? null}
            onRowClick={setSelectedEntry}
            empty={activePill !== 'all' || searchQuery ? 'No entry matches this filter.' : 'No controlled-drug entries yet.'}
          />
        </div>
        <div style={{ fontSize: '12px', color: T['text-secondary'] }}>{entries.length} {entries.length === 1 ? 'entry' : 'entries'} · entries cannot be changed once written</div>
      </section>

      <aside aria-label="Register entry" style={DETAIL}>
        {!e || !status ? (
          <div style={EMPTY}>Choose an entry to see the medicine, the patient, who gave it and who witnessed it.</div>
        ) : (
          <>
            <div style={DETAIL_HEAD}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' }}>
                <div style={{ minWidth: 0 }}>
                  <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: T.text, fontFamily: CD_MONO }}>{e.entry_number}</h2>
                  <div style={{ fontSize: '13px', color: T['text-secondary'], marginTop: '2px' }}>Written {cdWhen(e.created_at)}</div>
                </div>
                <HmsButton size="sm" icon={Printer} onClick={print}>Print entry</HmsButton>
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                <ScheduleBadge schedule={e.medicine_schedule} />
                <HmsStatusPill state={status.state} label={status.label} />
              </div>
            </div>
            <div style={DETAIL_BODY}>
              {e.discrepancy_noted && <HmsNotice tone="red">{e.discrepancy_notes || 'A discrepancy was flagged on this entry.'}</HmsNotice>}
              <div style={SECTION}>Medicine</div>
              {facts([
                ['Medicine', `${e.medicine_name}${e.medicine_strength ? ` · ${e.medicine_strength}` : ''}`],
                ['Batch', e.batch_number ? <><span style={{ fontFamily: CD_MONO }}>{e.batch_number}</span>{e.batch_expiry ? ` · exp ${expiryLabel(e.batch_expiry) || e.batch_expiry}` : ''}</> : ''],
                ['Vault', e.vault_location],
                ['Given', <span style={{ fontFamily: CD_MONO }}>{e.quantity_dispensed}</span>],
                ['Balance after', <span style={{ fontFamily: CD_MONO }}>{e.balance_stock_after}</span>],
              ])}
              <div style={SECTION}>Patient and prescriber</div>
              {facts([
                ['Patient', e.patient_name ? <>{e.patient_name}{e.patient_uhid ? <span style={{ fontFamily: CD_MONO, fontWeight: 400, color: T['text-secondary'] }}> · {e.patient_uhid}</span> : null}</> : 'No patient on this entry'],
                ['Rx / order', e.rx_number || e.order_number || ''],
                ['Prescriber', e.prescribing_doctor_name],
                ['Registration no.', e.doctor_license_number || 'Not recorded'],
              ])}
              <div style={SECTION}>Signed by</div>
              {facts([
                ['Pharmacist', e.primary_pharmacist_name],
                ['Witness', e.witness_staff_name || e.witness_role ? `${e.witness_staff_name || e.witness_role}${e.witness_staff_name && e.witness_role ? ` · ${e.witness_role}` : ''}` : 'No witness recorded'],
              ])}
              {e.remarks && (
                <>
                  <div style={SECTION}>Remarks</div>
                  <p style={{ margin: 0, fontSize: '14px', color: T.text, lineHeight: 1.5 }}>{e.remarks}</p>
                </>
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
};
