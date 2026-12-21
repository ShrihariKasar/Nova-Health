// Pharmacy · OPD counter · OpdChrome (split from OPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Clock, Search, RotateCcw, Plus, BedDouble, Boxes, ArrowLeft, LogOut, Coins, Lock, Pill } from 'lucide-react';
import { brandName } from '../../../../components/onboarding/useHospitalBrand';
import type { OpdWorkspace } from './useOpdWorkspace';
import { formatINR } from './opdShared';

export const OpdSidebar: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { currentTab, designation, displayName, hideSidebar, initials, isEmbedded, logout, navItems, navigate, setIsCreatingOtcSale, setTab } = w;
  return (
    <>
      {!hideSidebar && !isEmbedded && (
      <aside style={{ width: '260px', flexShrink: 0, background: '#fff', borderRight: '1px solid #e5e7eb', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '18px 20px' }}>
          <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#2563eb', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '15px' }}>
            N
          </div>
          <div>
            <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827' }}>{brandName('North Hospital')}</div>
            <div style={{ fontSize: '12px', color: '#6b7280' }}>Clinical Enterprise HMS</div>
          </div>
        </div>

        <div style={{ margin: '0 16px', padding: '12px 14px', border: '1px solid #e5e7eb', borderRadius: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px', color: '#6b7280' }}>Current department</span>
            <span style={{ fontSize: '11px', fontWeight: 700, color: '#2563eb', background: '#eff6ff', borderRadius: '4px', padding: '1px 6px' }}>OPD</span>
          </div>
          <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827', marginTop: '4px' }}>Pharmacy</div>
          <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>OPD Counter 2</div>
          <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px dashed #e5e7eb', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <button
              onClick={() => navigate('/pharmacy/ipd')}
              style={{
                fontSize: '12px',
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
                fontSize: '12px',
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
            <button
              onClick={() => navigate('/pharmacy/controlled-drugs')}
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: '#b45309',
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: 0,
              }}
            >
              <Lock size={12} />
              Controlled Drugs Register →
            </button>
          </div>
        </div>

        <div style={{ padding: '24px 20px 8px', fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280' }}>WORKSPACE</div>

        <nav style={{ flex: 1, padding: '0 12px', display: 'flex', flexDirection: 'column', gap: '2px', overflowY: 'auto' }}>
          {navItems.map((n) => {
            const isActive = currentTab === n.id;
            return (
              <div
                key={n.id}
                onClick={() => {
                  setTab(n.id);
                  if (n.id === 'otc') setIsCreatingOtcSale(false);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  height: '40px',
                  padding: '0 12px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  fontSize: '14px',
                  fontWeight: isActive ? 600 : 500,
                  color: isActive ? '#1d4ed8' : '#374151',
                  background: isActive ? '#eff6ff' : 'transparent',
                }}
              >
                <span style={{ flex: 1 }}>{n.label}</span>
                {n.count !== null && (
                  <span style={{ fontSize: '12px', fontWeight: 600, color: isActive ? '#1d4ed8' : '#6b7280' }}>{n.count}</span>
                )}
                {n.dot && <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#f59e0b' }} />}
              </div>
            );
          })}
        </nav>

        {/* Current User Card */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '16px 20px', borderTop: '1px solid #e5e7eb' }}>
          <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: '#eff6ff', color: '#1d4ed8', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: 600, flexShrink: 0 }}>
            {initials}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '13px', fontWeight: 600, color: '#111827', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayName}</div>
            <div style={{ fontSize: '12px', color: '#6b7280', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {designation}
            </div>
          </div>
          <button
            onClick={() => {
              logout();
              navigate('/login');
            }}
            title="Log Out"
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: '#9ca3af',
              padding: '4px',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <LogOut size={16} />
          </button>
        </div>
      </aside>
      )}
    </>
  );
};

export const OpdTopBar: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { currentTab, hideHeader, isEmbedded, isHospitalAdmin, navigate, setShiftDrawerModalOpen, shiftSummary } = w;
  return (
    <>
      {!hideHeader && !isEmbedded && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '16px',
            height: '52px',
            padding: '0 24px',
            borderBottom: '1px solid #e5e7eb',
            background: '#fff',
            flexShrink: 0,
            position: 'sticky',
            top: 0,
            zIndex: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#6b7280' }}>
            <span>{brandName('North Hospital')}</span>
            <span style={{ color: '#d1d5db' }}>/</span>
            <span>Pharmacy</span>
            <span style={{ color: '#d1d5db' }}>/</span>
            <span style={{ color: '#111827', fontWeight: 600 }}>
              {currentTab === 'queue' && 'Dispensing Queue'}
              {currentTab === 'otc' && 'OTC Sales'}
              {currentTab === 'done' && 'Completed Today'}
              {currentTab === 'returns' && 'Returns & Refunds'}
              {currentTab === 'stock' && 'Stock Lookup'}
            </span>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                marginLeft: '8px',
                fontSize: '12px',
                fontWeight: 600,
                color: '#16a34a',
                background: '#f0fdf4',
                borderRadius: '4px',
                padding: '2px 6px',
              }}
            >
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#16a34a' }} />
              Live
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {/* Station Switcher Pill (Unified Pharmacist Role) */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                background: '#f1f5f9',
                borderRadius: '8px',
                padding: '2px',
                border: '1px solid #e2e8f0',
              }}
            >
              <button
                onClick={() => navigate('/pharmacy/opd')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  height: '32px',
                  padding: '0 10px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#ffffff',
                  color: '#1d4ed8',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                }}
                title="Currently active: OPD Dispense Counter"
              >
                <Pill size={13} />
                <span>OPD Counter</span>
                <span style={{ fontSize: '10px', background: '#dcfce7', color: '#15803d', padding: '0 4px', borderRadius: '4px', fontWeight: 700 }}>
                  ACTIVE
                </span>
              </button>
              <button
                onClick={() => navigate('/pharmacy/ipd')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  height: '32px',
                  padding: '0 10px',
                  borderRadius: '8px',
                  border: 'none',
                  background: 'transparent',
                  color: '#64748b',
                  fontSize: '13px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
                title="Switch station to IPD Ward Supply"
              >
                <BedDouble size={13} />
                <span>IPD Ward Supply</span>
              </button>
            </div>
            {isHospitalAdmin && (
              <button
                onClick={() => navigate('/admin')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  height: '40px',
                  padding: '0 14px',
                  border: '1px solid #e5e7eb',
                  borderRadius: '10px',
                  fontSize: '14px',
                  fontWeight: 600,
                  color: '#4b5563',
                  background: '#fff',
                  cursor: 'pointer',
                }}
              >
                <ArrowLeft size={14} />
                HMS Admin
              </button>
            )}
            <button
              onClick={() => navigate('/pharmacy/inventory')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                height: '40px',
                padding: '0 14px',
                border: '1px solid #e5e7eb',
                borderRadius: '10px',
                fontSize: '14px',
                fontWeight: 600,
                color: '#2563eb',
                background: '#eff6ff',
                cursor: 'pointer',
              }}
            >
              <Boxes size={14} />
              Central Store
            </button>
            <button
              onClick={() => setShiftDrawerModalOpen(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                height: '32px',
                padding: '0 12px',
                border: '1px solid #cbd5e1',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: 600,
                color: '#0f172a',
                background: '#f8fafc',
                cursor: 'pointer',
              }}
              title="Click to view Drawer details and reconciliation"
            >
              <Coins size={14} color="#059669" />
              <span>Drawer: {shiftSummary?.has_active_shift ? formatINR(Number(shiftSummary.expected_cash_in_drawer || 0)) : 'not open'}</span>
              <span style={{ fontSize: '10px', background: shiftSummary?.has_active_shift ? '#dcfce7' : '#fef3c7', color: shiftSummary?.has_active_shift ? '#15803d' : '#92400e', padding: '1px 5px', borderRadius: '4px', fontWeight: 700 }}>
                {shiftSummary?.has_active_shift ? 'OPEN' : 'OPEN SHIFT'}
              </span>
            </button>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                height: '40px',
                padding: '0 14px',
                border: '1px solid #e5e7eb',
                borderRadius: '10px',
                fontSize: '13px',
                color: '#374151',
                whiteSpace: 'nowrap',
              }}
            >
              <Clock size={14} />
              Morning shift · 07:00–15:00
            </div>
          </div>
        </div>
        )}
    </>
  );
};

export const OpdHeaderBanner: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { currentTab, hideHeader, isEmbedded, setIsCreatingOtcSale, setNewReturnOpen, setTab, showNotice } = w;
  return (
    <>
      {!hideHeader && !isEmbedded && (
          <div
            style={{
              background: '#fff',
              border: '1px solid #e5e7eb',
              borderRadius: '12px',
              padding: '24px 28px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '16px',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <h1 style={{ fontSize: '32px', fontWeight: 700, color: '#111827', letterSpacing: '-0.01em' }}>
                OPD Pharmacist Workspace
              </h1>
              <p style={{ fontSize: '14px', color: '#4b5563', marginTop: '6px' }}>
                Verify, collect, counsel and dispense outpatient prescriptions and walk-in sales. Stock and billing post only on dispense.
              </p>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                onClick={() => {
                  setTab('stock');
                  showNotice('Switched to Live Stock Lookup');
                }}
                style={{
                  height: '40px',
                  padding: '0 16px',
                  borderRadius: '10px',
                  whiteSpace: 'nowrap',
                  background: currentTab === 'stock' ? '#eff6ff' : '#fff',
                  color: currentTab === 'stock' ? '#1d4ed8' : '#111827',
                  border: `1px solid ${currentTab === 'stock' ? '#2563eb' : '#d1d5db'}`,
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <Search size={16} /> Search stock
              </button>
              <button
                onClick={() => {
                  setTab('returns');
                  setNewReturnOpen(true);
                  showNotice('Opened Medicine Return Intake');
                }}
                style={{
                  height: '40px',
                  padding: '0 16px',
                  borderRadius: '10px',
                  whiteSpace: 'nowrap',
                  background: currentTab === 'returns' ? '#eff6ff' : '#fff',
                  color: currentTab === 'returns' ? '#1d4ed8' : '#111827',
                  border: `1px solid ${currentTab === 'returns' ? '#2563eb' : '#d1d5db'}`,
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <RotateCcw size={16} /> Return medicine
              </button>
              <button
                onClick={() => {
                  setTab('otc');
                  setIsCreatingOtcSale(true);
                }}
                style={{
                  height: '40px',
                  padding: '0 16px',
                  borderRadius: '10px',
                  whiteSpace: 'nowrap',
                  background: '#2563eb',
                  color: '#fff',
                  border: '1px solid #2563eb',
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <Plus size={16} color="#fff" /> New OTC sale
              </button>
            </div>
          </div>
          )}
    </>
  );
};

export const OpdKpiRow: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { hideHeader, isEmbedded, kpis, setIsCreatingOtcSale, setQueuePill, setReturnPill, setTab } = w;
  return (
    <>
      {!hideHeader && !isEmbedded && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: '16px' }}>
            {/* Card 1: Pending verification */}
            <div
              onClick={() => {
                setTab('queue');
                setQueuePill('pending');
              }}
              style={{
                background: '#fff',
                border: '1px solid #e5e7eb',
                borderRadius: '12px',
                padding: '20px',
                cursor: 'pointer',
                minHeight: '120px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <span style={{ fontSize: '13px', color: '#4b5563' }}>Pending verification</span>
                <span style={{ fontSize: '12px', fontWeight: 600, borderRadius: '4px', padding: '2px 6px', background: '#fef2f2', color: '#dc2626' }}>
                  {kpis.stat_count} STAT
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                <span style={{ fontSize: '28px', fontWeight: 700, color: '#111827' }}>{kpis.pending_verification}</span>
                <span style={{ fontSize: '12px', color: '#6b7280' }}>prescriptions</span>
              </div>
            </div>

            {/* Card 2: OTC sales today */}
            <div
              onClick={() => {
                setTab('otc');
                setIsCreatingOtcSale(false);
              }}
              style={{
                background: '#fff',
                border: '1px solid #e5e7eb',
                borderRadius: '12px',
                padding: '20px',
                cursor: 'pointer',
                minHeight: '120px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <span style={{ fontSize: '13px', color: '#4b5563' }}>OTC sales today</span>
                <span style={{ fontSize: '12px', fontWeight: 600, borderRadius: '4px', padding: '2px 6px', background: '#f0fdf4', color: '#15803d' }}>
                  {formatINR(kpis.otc_revenue_today)}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                <span style={{ fontSize: '28px', fontWeight: 700, color: '#111827' }}>{kpis.otc_sales_today}</span>
                <span style={{ fontSize: '12px', color: '#6b7280' }}>receipts</span>
              </div>
            </div>

            {/* Card 3: Pending returns */}
            <div
              onClick={() => {
                setTab('returns');
                setReturnPill('Requested');
              }}
              style={{
                background: '#fff',
                border: '1px solid #e5e7eb',
                borderRadius: '12px',
                padding: '20px',
                cursor: 'pointer',
                minHeight: '120px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <span style={{ fontSize: '13px', color: '#4b5563' }}>Pending returns</span>
                <span style={{ fontSize: '12px', fontWeight: 600, borderRadius: '4px', padding: '2px 6px', background: '#fffbeb', color: '#b45309' }}>
                  awaiting inspection
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                <span style={{ fontSize: '28px', fontWeight: 700, color: '#111827' }}>{kpis.pending_returns}</span>
                <span style={{ fontSize: '12px', color: '#6b7280' }}>requests</span>
              </div>
            </div>

            {/* Card 4: Refund requests */}
            <div
              onClick={() => {
                setTab('returns');
                setReturnPill('Inspected');
              }}
              style={{
                background: '#fff',
                border: '1px solid #e5e7eb',
                borderRadius: '12px',
                padding: '20px',
                cursor: 'pointer',
                minHeight: '120px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <span style={{ fontSize: '13px', color: '#4b5563' }}>Refund requests</span>
                <span style={{ fontSize: '12px', fontWeight: 600, borderRadius: '4px', padding: '2px 6px', background: '#eff6ff', color: '#1d4ed8' }}>
                  {formatINR(kpis.refund_amount_due)} due
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                <span style={{ fontSize: '28px', fontWeight: 700, color: '#111827' }}>{kpis.refund_requests_due}</span>
                <span style={{ fontSize: '12px', color: '#6b7280' }}>inspected</span>
              </div>
            </div>

            {/* Card 5: Controlled drug entries */}
            <div
              onClick={() => {
                setTab('queue');
                setQueuePill('cd');
              }}
              style={{
                background: '#fff',
                border: '1px solid #dc2626',
                borderRadius: '12px',
                padding: '20px',
                cursor: 'pointer',
                minHeight: '120px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <span style={{ fontSize: '13px', color: '#4b5563' }}>Controlled drug entries</span>
                <span style={{ fontSize: '12px', fontWeight: 600, borderRadius: '4px', padding: '2px 6px', background: '#111827', color: '#ffffff' }}>
                  {kpis.cd_overrides_today} overrides
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                <span style={{ fontSize: '28px', fontWeight: 700, color: '#dc2626' }}>{kpis.cd_entries_today}</span>
                <span style={{ fontSize: '12px', color: '#6b7280' }}>logs today</span>
              </div>
            </div>
          </div>
          )}
    </>
  );
};
