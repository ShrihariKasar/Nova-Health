// Pharmacy · controlled-drug register · Vault balances, new look (docs/HEALTHRAY_GAP.md section 21, phase P6): every controlled
// medicine with its stock in the vault, and its batches with "Count" (opens the shelf count on that batch). The vault list
// is the same server call the old shelf count used; the old look showed it only inside that pop-up. A last-count result is
// shown only when it differed (the server reports "Reconciled" also for a medicine never counted).
import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { HmsBadge, HmsButton, HmsNotice, HmsStatusPill, HmsTable } from '../../../../components/hms';
import type { HmsColumn } from '../../../../components/hms';
import { T } from '../../../../styles/tokens';
import type { ControlledDrugBatch, ControlledDrugVaultItem } from '../../../../services/pharmacyControlledDrugService';
import { vaultLevel } from '../../pharmacist/pharmacyRules';
import { ExpiryPill } from '../../pharmacist/opd/OpdItemsV2';
import { DETAIL, DETAIL_BODY, DETAIL_HEAD, EMPTY, Facts, SECTION } from '../../pharmacist/opd/OpdSalesV2';
import { CD_MONO, CD_SPLIT, ScheduleBadge, twoLines } from './cdV2Shared';
import type { CdRegister } from './useCdRegister';

const TH: React.CSSProperties = { textAlign: 'left', padding: '8px 10px', fontSize: '12px', fontWeight: 700, color: T.label, textTransform: 'uppercase', letterSpacing: '0.04em', borderBottom: `1px solid ${T['border-card']}`, background: T['surface-subtle'], whiteSpace: 'nowrap' };
const TD: React.CSSProperties = { padding: '8px 10px', borderBottom: `1px solid ${T.divider}`, verticalAlign: 'middle' };
const countDiffered = (v: ControlledDrugVaultItem) => v.last_reconciliation_status === 'Discrepancy';

export const CdVaultV2: React.FC<{ w: CdRegister }> = ({ w }) => {
  const { loading, openReconcile, selectedVaultId, setSelectedVaultId, vaultItems } = w;
  const v = vaultItems.find((x) => x.id === selectedVaultId) || vaultItems[0] || null;
  const firstLoad = loading && vaultItems.length === 0;

  const columns: HmsColumn<ControlledDrugVaultItem>[] = [
    {
      key: 'medicine', header: 'Medicine',
      render: (r) => <div style={{ maxWidth: '210px', minWidth: 0 }}>{twoLines(<strong>{r.name}</strong>, <>{r.strength} · <span style={{ fontFamily: CD_MONO }}>{r.item_code}</span></>, r.name)}</div>,
    },
    { key: 'schedule', header: 'Schedule', render: (r) => <ScheduleBadge schedule={r.schedule} /> },
    { key: 'stock', header: 'In vault', align: 'right', mono: true, render: (r) => r.total_stock },
    {
      key: 'level', header: 'Status',
      render: (r) => {
        const s = vaultLevel(r);
        return (
          <span style={{ display: 'inline-flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start', whiteSpace: 'nowrap' }}>
            <HmsStatusPill state={s.state} label={s.label} />
            {countDiffered(r) && <HmsStatusPill state="danger" label="Count differed" />}
          </span>
        );
      },
    },
  ];

  return (
    <div style={CD_SPLIT}>
      <section aria-label="Vault balances" style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
        <div style={{ maxHeight: 'calc(100vh - 290px)', overflowY: 'auto', minWidth: 0 }}>
          <HmsTable<ControlledDrugVaultItem>
            caption="Controlled medicines in the vault, Schedule X first"
            columns={columns}
            rows={vaultItems}
            rowKey={(r) => r.id}
            loading={firstLoad}
            selectedKey={v?.id ?? null}
            onRowClick={(r) => setSelectedVaultId(r.id)}
            empty="No controlled medicines in the formulary."
          />
        </div>
        <div style={{ fontSize: '12px', color: T['text-secondary'] }}>{vaultItems.length} controlled {vaultItems.length === 1 ? 'medicine' : 'medicines'} · low = at or below the reorder level</div>
      </section>

      <aside aria-label="Vault medicine" style={DETAIL}>
        {!v ? (
          <div style={EMPTY}>Choose a medicine to see its batches in the vault.</div>
        ) : (
          <>
            <div style={DETAIL_HEAD}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: T.text }}>{v.name}</h2>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                <ScheduleBadge schedule={v.schedule} />
                {v.is_narcotic && <HmsBadge tone="red">Narcotic</HmsBadge>}
                <HmsStatusPill state={vaultLevel(v).state} label={vaultLevel(v).label} />
              </div>
            </div>
            <div style={DETAIL_BODY}>
              {countDiffered(v) && <HmsNotice tone="red">The last shelf count found {v.last_verified_count}, which did not match the register.</HmsNotice>}
              <Facts rows={([
                ['Generic', v.generic_name],
                ['Strength', v.strength],
                ['Item code', <span style={{ fontFamily: CD_MONO }}>{v.item_code}</span>],
                ['Safe', v.vault_safe],
                ['In vault', <span style={{ fontFamily: CD_MONO }}>{v.total_stock} {v.unit_of_measure}</span>],
                ['Reorder level', <span style={{ fontFamily: CD_MONO }}>{v.reorder_level}</span>],
              ] as [string, React.ReactNode][]).filter(([, x]) => x !== '' && x !== null && x !== undefined)} />
              <div style={SECTION}>Batches in stock</div>
              {v.batches.length === 0 ? (
                <div style={{ fontSize: '14px', color: T['text-secondary'] }}>No batch in stock.</div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px', color: T.text }}>
                  <caption style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Batches of {v.name}, earliest expiry first</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={TH}>Batch · location</th>
                      <th scope="col" style={TH}>Expiry</th>
                      <th scope="col" style={{ ...TH, textAlign: 'right' }}>Quantity</th>
                      <th scope="col" style={TH}><span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Count</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.batches.map((b: ControlledDrugBatch) => (
                      <tr key={b.id}>
                        <td style={TD}>
                          <div style={{ fontFamily: CD_MONO, fontSize: '13px', whiteSpace: 'nowrap' }}>{b.batch_number}</div>
                          <div style={{ fontSize: '12px', color: T['text-secondary'] }}>{b.storage_location || 'No location'}</div>
                        </td>
                        <td style={{ ...TD, whiteSpace: 'nowrap' }}><ExpiryPill expiry={b.expiry_date} /></td>
                        <td style={{ ...TD, textAlign: 'right', fontFamily: CD_MONO }}>{b.available_quantity}</td>
                        <td style={{ ...TD, textAlign: 'right' }}>
                          <HmsButton size="sm" icon={ShieldCheck} aria-label={`Count batch ${b.batch_number}`} onClick={() => openReconcile(b.id)}>Count</HmsButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
};
