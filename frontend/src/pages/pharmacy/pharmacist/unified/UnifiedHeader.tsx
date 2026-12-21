// Pharmacy · pharmacist workspace (OPD counter + IPD ward supply) · UnifiedHeader (split from UnifiedPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Search, LogOut, ChevronDown, Coins, Clock, Plus, PhoneCall, User as UserIcon, KeyRound, ExternalLink } from 'lucide-react';
import { brandName, isClientCopy } from '../../../../components/onboarding/useHospitalBrand';
import type { UnifiedWorkspace } from './useUnifiedWorkspace';
import { NAV_GROUPS } from './unifiedShared';

export const UnifiedTopBar: React.FC<{ w: UnifiedWorkspace }> = ({ w }) => {
  const { activeModule, designation, displayName, drawer, initials, isIpdModule, isOpdModule, isProfileOpen, logout, navigate, profileMenuRef, setDrawerSignal, setIsChangePasswordOpen, setIsMyProfileOpen, setIsProfileOpen, user } = w;
  return (
    <>
      <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '16px',
            height: '52px',
            padding: '0 24px',
            borderBottom: '1px solid #e5e7eb',
            background: '#ffffff',
            flexShrink: 0,
            position: 'sticky',
            top: 0,
            zIndex: 10,
          }}
        >
          {/* Breadcrumb Path */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#64748b' }}>
            <span>{brandName('North Hospital')}</span>
            <span style={{ color: '#d1d5db' }}>/</span>
            <span>Pharmacy</span>
            <span style={{ color: '#d1d5db' }}>/</span>
            <span style={{ color: '#64748b' }}>
              {isOpdModule ? 'OPD Dispense Desk' : isIpdModule ? 'IPD Ward Supply' : 'Compliance'}
            </span>
            <span style={{ color: '#d1d5db' }}>/</span>
            <span style={{ color: '#111827', fontWeight: 600 }}>
              {NAV_GROUPS.flatMap((g) => g.items).find((i) => i.key === activeModule)?.label || 'Active Station'}
            </span>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                marginLeft: '8px',
                fontSize: '11px',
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

          {/* Quick Context & Shift Actions */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {/* Shift & Cash Drawer Widgets */}
            {isOpdModule && (
              <div
                role="button"
                tabIndex={0}
                title={drawer?.has_active_shift ? 'Close your counter shift' : 'Open your counter shift'}
                onClick={() => setDrawerSignal((n) => n + 1)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDrawerSignal((n) => n + 1); } }}
                style={{
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  height: '40px',
                  padding: '0 14px',
                  border: '1px solid #cbd5e1',
                  borderRadius: '10px',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: '#0f172a',
                  background: '#f8fafc',
                }}
              >
                <Coins size={16} color="#059669" />
                <span>Drawer: {isClientCopy() ? (drawer?.has_active_shift ? `₹${Number(drawer.expected_cash_in_drawer || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'not open') : '₹2,000.00'}</span>
              </div>
            )}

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
              <Clock size={16} color="#6b7280" />
              Morning shift · 07:00–15:00
            </div>

            <div style={{ width: '1px', height: '20px', background: '#e5e7eb', margin: '0 2px' }} />

            {/* Profile Dropdown Trigger (Standard HMS Design) */}
            <div style={{ position: 'relative' }} ref={profileMenuRef}>
              <button
                type="button"
                onClick={() => setIsProfileOpen((prev) => !prev)}
                aria-expanded={isProfileOpen}
                title="Account Profile & Settings"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  height: '44px',
                  padding: '0 12px 0 6px',
                  background: isProfileOpen ? '#f1f5f9' : '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  boxShadow: isProfileOpen ? '0 1px 2px rgba(0,0,0,0.05)' : 'none',
                }}
                onMouseEnter={(e) => {
                  if (!isProfileOpen) e.currentTarget.style.background = '#f8fafc';
                }}
                onMouseLeave={(e) => {
                  if (!isProfileOpen) e.currentTarget.style.background = isProfileOpen ? '#f1f5f9' : '#ffffff';
                }}
              >
                {/* Initials Avatar */}
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '50%',
                    background: '#eff6ff',
                    color: '#2563eb',
                    border: '1.5px solid #bfdbfe',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '13px',
                    fontWeight: 700,
                    flexShrink: 0,
                  }}
                >
                  {initials}
                </div>

                {/* Name & Role */}
                <div style={{ display: 'flex', flexDirection: 'column', textAlign: 'left', lineHeight: 1.25 }}>
                  <span
                    style={{
                      fontSize: '14px',
                      fontWeight: 600,
                      color: '#0f172a',
                      maxWidth: '200px',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {displayName}
                  </span>
                  <span
                    style={{
                      fontSize: '12px',
                      color: '#64748b',
                      maxWidth: '200px',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Clinical Pharmacist
                  </span>
                </div>

                <ChevronDown
                  size={16}
                  style={{
                    color: '#64748b',
                    marginLeft: '2px',
                    transform: isProfileOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                    transition: 'transform 0.2s ease',
                  }}
                />
              </button>

              {/* Profile Dropdown Popover */}
              {isProfileOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 6px)',
                    right: 0,
                    width: '285px',
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '12px',
                    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
                    zIndex: 100,
                    overflow: 'hidden',
                  }}
                >
                  {/* Top Header Card */}
                  <div style={{ padding: '16px 18px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div
                        style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '50%',
                          background: '#eff6ff',
                          color: '#2563eb',
                          border: '2px solid #bfdbfe',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '14px',
                          fontWeight: 700,
                          flexShrink: 0,
                        }}
                      >
                        {initials}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: '14px',
                            fontWeight: 700,
                            color: '#0f172a',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {displayName}
                        </div>
                        <div
                          style={{
                            fontSize: '12px',
                            color: '#64748b',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            marginTop: '1px',
                          }}
                        >
                          {user?.email || ''}
                        </div>
                        <div
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            marginTop: '6px',
                            fontSize: '10px',
                            fontWeight: 600,
                            color: '#16a34a',
                            background: '#f0fdf4',
                            border: '1px solid #bbf7d0',
                            borderRadius: '4px',
                            padding: '1px 7px',
                          }}
                        >
                          <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: '#16a34a' }}></span>
                          {designation}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Menu Items */}
                  <div style={{ padding: '8px 6px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileOpen(false);
                        setIsMyProfileOpen(true);
                      }}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '9px 12px',
                        fontSize: '13px',
                        fontWeight: 500,
                        color: '#334155',
                        background: 'transparent',
                        border: 'none',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'background 0.15s ease',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = '#f1f5f9')}
                      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                    >
                      <UserIcon size={16} style={{ color: '#64748b' }} />
                      <span>My Profile (Quick Card)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileOpen(false);
                        navigate('/profile');
                      }}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '9px 12px',
                        fontSize: '13px',
                        fontWeight: 500,
                        color: '#2563eb',
                        background: 'transparent',
                        border: 'none',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'background 0.15s ease',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = '#eff6ff')}
                      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                    >
                      <ExternalLink size={16} style={{ color: '#2563eb' }} />
                      <span style={{ fontWeight: 600 }}>Dedicated Profile Page</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileOpen(false);
                        setIsChangePasswordOpen(true);
                      }}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '9px 12px',
                        fontSize: '13px',
                        fontWeight: 500,
                        color: '#334155',
                        background: 'transparent',
                        border: 'none',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'background 0.15s ease',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = '#f1f5f9')}
                      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                    >
                      <KeyRound size={16} style={{ color: '#64748b' }} />
                      <span>Change Password</span>
                    </button>
                  </div>

                  {/* Sign Out Option */}
                  <div style={{ borderTop: '1px solid #e2e8f0', padding: '6px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileOpen(false);
                        if (logout) logout();
                        navigate('/login');
                      }}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '9px 12px',
                        fontSize: '13px',
                        fontWeight: 500,
                        color: '#dc2626',
                        background: 'transparent',
                        border: 'none',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'background 0.15s ease',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = '#fef2f2')}
                      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                    >
                      <LogOut size={16} style={{ color: '#dc2626' }} />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
    </>
  );
};

export const UnifiedHeaderBanner: React.FC<{ w: UnifiedWorkspace }> = ({ w }) => {
  const { activeModule, handleGlobalCallNext, handleOpenNewOtcSale, handleOpenStockSearch } = w;
  return (
    <>
      <div
            style={{
              background: '#ffffff',
              border: '1px solid #e5e7eb',
              borderRadius: '12px',
              padding: '22px 26px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '16px',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <h1 style={{ fontSize: '28px', fontWeight: 700, color: '#111827', letterSpacing: '-0.01em', margin: 0 }}>
                Clinical Pharmacist Workspace
              </h1>
              <p style={{ fontSize: '13px', color: '#4b5563', marginTop: '4px', marginBottom: 0 }}>
                Unified outpatient dispensing counter & inpatient ward supply hub. Process prescriptions, OTC sales, and ward indents against admission MARs.
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <button
                onClick={() => handleOpenStockSearch()}
                title="Search stock directory (Alt+S)"
                style={{
                  height: '40px',
                  padding: '0 16px',
                  borderRadius: '10px',
                  whiteSpace: 'nowrap',
                  background: activeModule === 'opd-stock' ? '#eff6ff' : '#ffffff',
                  color: activeModule === 'opd-stock' ? '#1d4ed8' : '#334155',
                  border: `1.5px solid ${activeModule === 'opd-stock' ? '#2563eb' : '#d1d5db'}`,
                  fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  transition: 'all 0.15s ease',
                  boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
                }}
              >
                <Search size={16} />
                <span>Search stock</span>
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 700,
                    color: '#64748b',
                    background: '#f1f5f9',
                    border: '1px solid #e2e8f0',
                    borderRadius: '4px',
                    padding: '2px 5px',
                    marginLeft: '2px',
                    fontFamily: "'Inter', sans-serif",
                  }}
                >
                  Alt+S
                </span>
              </button>

              <button
                onClick={handleOpenNewOtcSale}
                title="New OTC Direct Sale (Alt+O)"
                style={{
                  height: '40px',
                  padding: '0 16px',
                  borderRadius: '10px',
                  whiteSpace: 'nowrap',
                  background: activeModule === 'opd-otc' ? '#eff6ff' : '#ffffff',
                  color: '#2563eb',
                  border: `1.5px solid ${activeModule === 'opd-otc' ? '#2563eb' : '#bfdbfe'}`,
                  fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  transition: 'all 0.15s ease',
                  boxShadow: '0 1px 2px rgba(37,99,235,0.06)',
                }}
              >
                <Plus size={16} />
                <span>New OTC sale</span>
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 700,
                    color: '#2563eb',
                    background: '#eff6ff',
                    border: '1px solid #bfdbfe',
                    borderRadius: '4px',
                    padding: '2px 5px',
                    marginLeft: '2px',
                    fontFamily: "'Inter', sans-serif",
                  }}
                >
                  Alt+O
                </span>
              </button>

              <button
                onClick={handleGlobalCallNext}
                title="Call next order in queue (Alt+N or F2)"
                style={{
                  height: '40px',
                  padding: '0 20px',
                  borderRadius: '10px',
                  whiteSpace: 'nowrap',
                  background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                  color: '#ffffff',
                  border: 'none',
                  fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
                  fontSize: '14px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '9px',
                  boxShadow: '0 2px 6px rgba(37,99,235,0.3), 0 1px 2px rgba(37,99,235,0.2)',
                  transition: 'all 0.15s ease',
                }}
              >
                <PhoneCall size={17} />
                <span>Call next order</span>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    color: '#ffffff',
                    background: 'rgba(255,255,255,0.22)',
                    border: '1px solid rgba(255,255,255,0.3)',
                    borderRadius: '4px',
                    padding: '2px 6px',
                    marginLeft: '4px',
                  }}
                >
                  Alt+N
                </span>
              </button>
            </div>
          </div>
    </>
  );
};

export const UnifiedKpiRow: React.FC<{ w: UnifiedWorkspace }> = ({ w }) => {
  const { activeModule, dash, handleOpdQueueCardClick, handleStatCardClick, ipdEmergencyCount, ipdInprogressCount, ipdKpis, isIpdModule, opdKpis, opdQueueCount, opdStatCount, selectModule, totalFulfilledToday, totalStatCount } = w;
  return (
    <>
      <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: '16px',
            }}
          >
            {/* KPI 1: 🚨 STAT & Emergency Orders */}
            <div
              role="button"
              tabIndex={0}
              className="hms-kpi"
              onClick={handleStatCardClick}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleStatCardClick(); } }}
              style={{
                background: '#ffffff',
                border: totalStatCount > 0 ? '1.5px solid #fecaca' : '1px solid #e5e7eb',
                borderRadius: '12px',
                padding: '18px 20px',
                cursor: 'pointer',
                minHeight: '120px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                                boxShadow: totalStatCount > 0 ? '0 2px 4px rgba(220, 38, 38, 0.05)' : 'none',
              }}
              title="Click to jump directly to Emergency STAT queue"
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <span style={{ fontSize: '14px', fontWeight: 600, color: totalStatCount > 0 ? '#b91c1c' : '#4b5563' }}>
                  🚨 Urgent / STAT Orders
                </span>
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    borderRadius: '4px',
                    padding: '2px 6px',
                    background: totalStatCount > 0 ? '#fef2f2' : '#f0fdf4',
                    color: totalStatCount > 0 ? '#dc2626' : '#16a34a',
                    border: totalStatCount > 0 ? '1px solid #fecaca' : '1px solid #bbf7d0',
                  }}
                >
                  {totalStatCount > 0 ? 'IMMEDIATE ACTION' : 'CLEAR'}
                </span>
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                  <span style={{ fontSize: '28px', fontWeight: 700, color: totalStatCount > 0 ? '#dc2626' : '#111827' }}>
                    {totalStatCount}
                  </span>
                  <span style={{ fontSize: '12px', color: '#6b7280' }}>active urgent</span>
                </div>
                <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
                  {opdStatCount} OPD STAT · {ipdEmergencyCount} Ward STAT
                </div>
              </div>
            </div>

            {/* KPI 2: 💊 OPD Counter Queue */}
            <div
              role="button"
              tabIndex={0}
              className="hms-kpi"
              onClick={handleOpdQueueCardClick}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleOpdQueueCardClick(); } }}
              style={{
                background: '#ffffff',
                border: activeModule === 'opd-queue' ? '1.5px solid #bfdbfe' : '1px solid #e5e7eb',
                borderRadius: '12px',
                padding: '18px 20px',
                cursor: 'pointer',
                minHeight: '120px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                              }}
              title="Click to view OPD Prescription Queue"
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <span style={{ fontSize: '14px', fontWeight: 600, color: '#4b5563' }}>
                  💊 OPD Counter Queue
                </span>
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    borderRadius: '4px',
                    padding: '2px 6px',
                    background: '#eff6ff',
                    color: '#1d4ed8',
                    border: '1px solid #bfdbfe',
                  }}
                >
                  COUNTER 2
                </span>
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                  <span style={{ fontSize: '28px', fontWeight: 700, color: '#111827' }}>
                    {opdQueueCount}
                  </span>
                  <span style={{ fontSize: '12px', color: '#6b7280' }}>prescriptions</span>
                </div>
                <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
                  {dash(opdKpis?.pending_verification)} to verify · walk-in & appointments
                </div>
              </div>
            </div>

            {/* KPI 3: 🛏️ IPD Ward Indents */}
            <div
              role="button"
              tabIndex={0}
              className="hms-kpi"
              onClick={() => selectModule('ipd-requests')}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectModule('ipd-requests'); } }}
              style={{
                background: '#ffffff',
                border: isIpdModule ? '1.5px solid #bfdbfe' : '1px solid #e5e7eb',
                borderRadius: '12px',
                padding: '18px 20px',
                cursor: 'pointer',
                minHeight: '120px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                              }}
              title="Click to view Inpatient Ward Requests"
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <span style={{ fontSize: '14px', fontWeight: 600, color: '#4b5563' }}>
                  🛏️ IPD Ward Indents
                </span>
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    borderRadius: '4px',
                    padding: '2px 6px',
                    background: '#fffbeb',
                    color: '#b45309',
                    border: '1px solid #fde68a',
                  }}
                >
                  {dash(ipdKpis?.wards_count)} WARDS
                </span>
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                  <span style={{ fontSize: '28px', fontWeight: 700, color: '#111827' }}>
                    {ipdInprogressCount}
                  </span>
                  <span style={{ fontSize: '12px', color: '#6b7280' }}>in progress</span>
                </div>
                <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
                  {dash(ipdKpis?.open_requests)} new review · {dash(ipdKpis?.pending_issues)} allocating
                </div>
              </div>
            </div>

            {/* KPI 4: ✅ Dispensed Today */}
            <div
              role="button"
              tabIndex={0}
              className="hms-kpi"
              onClick={() => selectModule('opd-done')}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectModule('opd-done'); } }}
              style={{
                background: '#ffffff',
                border: '1px solid #e5e7eb',
                borderRadius: '12px',
                padding: '18px 20px',
                cursor: 'pointer',
                minHeight: '120px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                              }}
              title="Click to view Fulfilled Orders"
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <span style={{ fontSize: '14px', fontWeight: 600, color: '#4b5563' }}>
                  ✅ Dispensed Today
                </span>
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    borderRadius: '4px',
                    padding: '2px 6px',
                    background: '#f0fdf4',
                    color: '#16a34a',
                    border: '1px solid #bbf7d0',
                  }}
                >
                  HOSPITAL TOTAL
                </span>
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                  <span style={{ fontSize: '28px', fontWeight: 700, color: '#111827' }}>
                    {totalFulfilledToday}
                  </span>
                  <span style={{ fontSize: '12px', color: '#6b7280' }}>fulfilled</span>
                </div>
                <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
                  {dash(opdKpis?.dispensed_today)} Outpatient · {dash(ipdKpis?.issued_today)} Ward handovers
                </div>
              </div>
            </div>
          </div>
    </>
  );
};
