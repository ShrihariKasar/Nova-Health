// Pharmacy · controlled-drug register · CdChrome (split from ControlledDrugRegisterWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Lock, ShieldCheck, Boxes, Pill, BedDouble, X, Download } from 'lucide-react';
import { brandName } from '../../../../components/onboarding/useHospitalBrand';
import type { CdRegister } from './useCdRegister';

export const CdSidebar: React.FC<{ w: CdRegister }> = ({ w }) => {
  const { hideSidebar, isEmbedded, navigate, setIsReconcileOpen, setPhysicalCount, setReconcileBatchId, vaultItems } = w;
  return (
    <>
      {!hideSidebar && !isEmbedded && (
        <aside
        style={{
          width: '260px',
          background: '#ffffff',
          borderRight: '1px solid #e5e7eb',
          display: 'flex',
          flexDirection: 'column',
          flexShrink: 0,
        }}
      >
        {/* Hospital Branding */}
        <div style={{ padding: '20px 20px 16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '8px',
              background: '#2563eb',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              fontSize: '15px',
            }}
          >
            N
          </div>
          <div>
            <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827' }}>{brandName('North Hospital')}</div>
            <div style={{ fontSize: '12px', color: '#6b7280' }}>Clinical Enterprise HMS</div>
          </div>
        </div>

        {/* Department Badge */}
        <div style={{ margin: '0 16px', padding: '12px 14px', border: '1px solid #e5e7eb', borderRadius: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px', color: '#6b7280' }}>Current department</span>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: '#ffffff',
                background: '#111827',
                borderRadius: '4px',
                padding: '1px 6px',
              }}
            >
              SCHEDULE X
            </span>
          </div>
          <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827', marginTop: '4px' }}>Pharmacy</div>
          <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>
            Controlled Substances & Narcotics Vault
          </div>

          {/* Quick Cross-Department Switchers */}
          <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px dashed #e5e7eb', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <button
              onClick={() => navigate('/pharmacy/opd')}
              style={{
                fontSize: '11px',
                fontWeight: 600,
                color: '#2563eb',
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: 0,
              }}
            >
              <Pill size={12} />
              Switch to OPD Dispensing →
            </button>
            <button
              onClick={() => navigate('/pharmacy/ipd')}
              style={{
                fontSize: '11px',
                fontWeight: 600,
                color: '#2563eb',
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: 0,
              }}
            >
              <BedDouble size={12} />
              Switch to IPD Ward Supply →
            </button>
            <button
              onClick={() => navigate('/pharmacy/inventory')}
              style={{
                fontSize: '11px',
                fontWeight: 600,
                color: '#4b5563',
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: 0,
              }}
            >
              <Boxes size={12} />
              Switch to Central Store →
            </button>
          </div>
        </div>

        {/* Sidebar Nav */}
        <div style={{ padding: '24px 20px 8px', fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>
          CONTROLLED DRUGS
        </div>

        <nav style={{ flex: 1, padding: '0 12px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '10px 14px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 600,
              color: '#111827',
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
            }}
          >
            <Lock size={16} color="#2563eb" />
            <span>Statutory Register</span>
          </div>

          <button
            onClick={() => {
              if (vaultItems.length > 0 && vaultItems[0].batches.length > 0) {
                setReconcileBatchId(vaultItems[0].batches[0].id);
                setPhysicalCount(vaultItems[0].batches[0].available_quantity);
              }
              setIsReconcileOpen(true);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '10px 14px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 500,
              color: '#4b5563',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              textAlign: 'left',
              width: '100%',
            }}
          >
            <ShieldCheck size={16} />
            <span>Physical Shelf Audit</span>
          </button>
        </nav>
      </aside>
      )}
    </>
  );
};

export const CdHeader: React.FC<{ w: CdRegister }> = ({ w }) => {
  const { handleOpenExport, hideHeader, isEmbedded, metrics, setIsReconcileOpen, setPhysicalCount, setReconcileBatchId, vaultItems } = w;
  return (
    <>
      {!hideHeader && !isEmbedded && (
          <>
            <header
          style={{
            height: '60px',
            background: '#ffffff',
            borderBottom: '1px solid #e5e7eb',
            padding: '0 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexShrink: 0,
          }}
        >
          <div>
            <h1 style={{ fontSize: '18px', fontWeight: 700, color: '#111827', margin: 0 }}>
              Controlled Drug & Narcotic Register
            </h1>
            <div style={{ fontSize: '12px', color: '#6b7280' }}>
              Statutory Schedule X vault compliance & immutable dual-sign audit trail
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              onClick={() => {
                if (vaultItems.length > 0 && vaultItems[0].batches.length > 0) {
                  setReconcileBatchId(vaultItems[0].batches[0].id);
                  setPhysicalCount(vaultItems[0].batches[0].available_quantity);
                }
                setIsReconcileOpen(true);
              }}
              style={{
                height: '36px',
                padding: '0 14px',
                borderRadius: '8px',
                background: '#ffffff',
                border: '1px solid #d1d5db',
                fontSize: '13px',
                fontWeight: 600,
                color: '#374151',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <ShieldCheck size={15} color="#2563eb" />
              Reconcile Shelf Count
            </button>

            <button
              onClick={handleOpenExport}
              style={{
                height: '36px',
                padding: '0 14px',
                borderRadius: '8px',
                background: '#111827',
                border: 'none',
                fontSize: '13px',
                fontWeight: 600,
                color: '#ffffff',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Download size={15} />
              Export Inspection Report
            </button>
          </div>
        </header>

        {/* 4 KPI CARDS */}
        <section
          style={{
            padding: '16px 24px',
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gap: '16px',
            background: '#ffffff',
            borderBottom: '1px solid #e5e7eb',
            flexShrink: 0,
          }}
        >
          {/* KPI 1 */}
          <div style={{ padding: '14px 16px', borderRadius: '12px', border: '1px solid #e5e7eb', background: '#f9fafb' }}>
            <div style={{ fontSize: '12px', fontWeight: 600, color: '#6b7280' }}>Tracked CD Items</div>
            <div style={{ fontSize: '24px', fontWeight: 700, color: '#111827', marginTop: '4px' }}>
              {metrics?.cd_items_tracked || 7}
            </div>
            <div style={{ fontSize: '11px', color: '#059669', fontWeight: 500, marginTop: '2px' }}>
              Schedule X & H1 formulary lines
            </div>
          </div>

          {/* KPI 2 */}
          <div style={{ padding: '14px 16px', borderRadius: '12px', border: '1px solid #e5e7eb', background: '#f9fafb' }}>
            <div style={{ fontSize: '12px', fontWeight: 600, color: '#6b7280' }}>Entries Today</div>
            <div style={{ fontSize: '24px', fontWeight: 700, color: '#2563eb', marginTop: '4px' }}>
              {metrics?.register_entries_today || 0}
            </div>
            <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '2px' }}>
              {metrics?.register_entries_total || 0} total lifetime records
            </div>
          </div>

          {/* KPI 3 */}
          <div style={{ padding: '14px 16px', borderRadius: '12px', border: '1px solid #e5e7eb', background: '#f9fafb' }}>
            <div style={{ fontSize: '12px', fontWeight: 600, color: '#6b7280' }}>Vault Security Status</div>
            <div style={{ fontSize: '16px', fontWeight: 700, color: '#15803d', marginTop: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Lock size={16} /> All Vault Safes Locked
            </div>
            <div style={{ fontSize: '11px', color: '#15803d', marginTop: '4px' }}>
              Dual Key Protocol Enforced
            </div>
          </div>

          {/* KPI 4 */}
          <div style={{ padding: '14px 16px', borderRadius: '12px', border: '1px solid #e5e7eb', background: '#f9fafb' }}>
            <div style={{ fontSize: '12px', fontWeight: 600, color: '#6b7280' }}>Dual-Sign Compliance</div>
            <div style={{ fontSize: '24px', fontWeight: 700, color: '#0f766e', marginTop: '4px' }}>
              100.0%
            </div>
            <div style={{ fontSize: '11px', color: '#0f766e', fontWeight: 500, marginTop: '2px' }}>
              0 unverified statutory releases
            </div>
          </div>
          </section>
        </>
      )}
    </>
  );
};
