// Pharmacy · pharmacist workspace (OPD counter + IPD ward supply) · UnifiedSidebar (split from UnifiedPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { LogOut, ChevronDown, ChevronRight, ShieldCheck, Building2 } from 'lucide-react';
import { brandName, moduleOn } from '../../../../components/onboarding/useHospitalBrand';
import type { UnifiedWorkspace } from './useUnifiedWorkspace';
import { SIDEBAR_TOKENS, NAV_GROUPS } from './unifiedShared';

export const UnifiedSidebar: React.FC<{ w: UnifiedWorkspace }> = ({ w }) => {
  const { activeModule, badgeId, collapsedGroups, designation, displayName, initials, ipdEmergencyCount, ipdKpis, logout, navigate, opdKpis, opdQueueCount, opdStatCount, selectModule, setIsMyProfileOpen, toggleGroup } = w;
  return (
    <>
      <aside
        style={{
          width: '260px',
          flexShrink: 0,
          background: '#ffffff',
          borderRight: '1px solid #e5e7eb',
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
        }}
      >
        {/* Brand */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '16px 18px', borderBottom: '1px solid #f1f5f9' }}>
          <div
            style={{
              width: '32px',
              height: '32px',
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
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#111827', letterSpacing: '-0.01em' }}>
              {brandName('North Hospital')}
            </div>
            <div style={{ fontSize: '11px', color: '#64748b' }}>Clinical Enterprise HMS</div>
          </div>
        </div>

        {/* Operating Station & Role Card */}
        <div
          style={{
            margin: '12px 14px 8px',
            padding: '10px 12px',
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '10px', fontWeight: 700, color: '#64748b', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                Working Station
              </span>
              <span
                style={{
                  fontSize: '9px',
                  fontWeight: 700,
                  color: '#2563eb',
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  borderRadius: '4px',
                  padding: '1px 5px',
                }}
              >
                CENTRAL STORE
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px' }}>
              <Building2 size={13} style={{ color: '#2563eb', flexShrink: 0 }} />
              <span style={{ fontSize: '12px', fontWeight: 600, color: '#0f172a' }}>
                Pharmacy & Ward Supply
              </span>
            </div>
            <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>
              Main OPD Counter 2 & IPD Satellite
            </div>
          </div>

          <div style={{ paddingTop: '8px', borderTop: '1px dashed #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
              <span style={{ fontSize: '10px', fontWeight: 700, color: '#64748b', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                Operating Role
              </span>
              <span
                style={{
                  fontSize: '9px',
                  fontWeight: 700,
                  color: '#16a34a',
                  background: '#f0fdf4',
                  border: '1px solid #bbf7d0',
                  borderRadius: '4px',
                  padding: '1px 5px',
                }}
              >
                ACTIVE
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <ShieldCheck size={13} style={{ color: '#16a34a', flexShrink: 0 }} />
              <span style={{ fontSize: '12px', fontWeight: 600, color: '#0f172a' }}>
                Clinical Pharmacist
              </span>
            </div>
            <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>
              ID: {badgeId} · Dispensing & Ward
            </div>
          </div>
        </div>

        {/* Grouped / Nested Navigation */}
        <nav
          style={{
            flex: 1,
            padding: '4px 10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '3px',
            overflowY: 'auto',
            scrollbarWidth: 'thin',
          }}
        >
          {NAV_GROUPS.filter((g) => g.label !== 'IPD WARD MEDICATION SUPPLY' || moduleOn('IPD')).map((group, gIdx) => {
            const isCollapsed = !!collapsedGroups[group.label];
            const hasActiveItem = group.items.some((i) => i.key === activeModule);

            return (
              <div key={group.label} style={{ marginTop: gIdx > 0 ? '6px' : '2px' }}>
                {/* Group Header */}
                <div
                  onClick={() => toggleGroup(group.label)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 8px 4px',
                    cursor: 'pointer',
                    userSelect: 'none',
                    borderRadius: '6px',
                    borderTop: gIdx > 0 ? '1px solid #f1f5f9' : 'none',
                    paddingTop: gIdx > 0 ? '10px' : '6px',
                  }}
                  title={`Click to ${isCollapsed ? 'expand' : 'collapse'} ${group.label}`}
                >
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      letterSpacing: '0.05em',
                      textTransform: 'uppercase',
                      color: hasActiveItem ? '#1d4ed8' : '#64748b',
                    }}
                  >
                    {group.label}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: 600,
                        color: hasActiveItem ? '#2563eb' : '#94a3b8',
                        background: hasActiveItem ? '#eff6ff' : '#f8fafc',
                        padding: '1px 5px',
                        borderRadius: '4px',
                        border: hasActiveItem ? '1px solid #bfdbfe' : '1px solid #f1f5f9',
                      }}
                    >
                      {group.items.length}
                    </span>
                    {isCollapsed ? <ChevronRight size={13} color="#94a3b8" /> : <ChevronDown size={13} color="#94a3b8" />}
                  </div>
                </div>

                {/* Group Sub-Items */}
                {!isCollapsed && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '2px' }}>
                    {group.items.map((item) => {
                      const isActive = activeModule === item.key;
                      const IconComponent = item.icon;

                      // Live Count resolution
                      let countDisplay: number | string | null = null;
                      let isHot = false;

                      if (item.key === 'opd-queue') {
                        countDisplay = opdQueueCount;
                        if (opdStatCount > 0) isHot = true;
                      } else if (item.key === 'opd-otc') {
                        countDisplay = opdKpis?.otc_sales_today ?? 0;
                      } else if (item.key === 'opd-done') {
                        countDisplay = opdKpis ? opdKpis.dispensed_today : null;
                      } else if (item.key === 'opd-returns') {
                        countDisplay = opdKpis?.pending_returns ?? null;
                      } else if (item.key === 'ipd-requests') {
                        countDisplay = ipdKpis?.open_requests ?? null;
                      } else if (item.key === 'ipd-pending') {
                        countDisplay = ipdKpis?.pending_issues ?? null;
                      } else if (item.key === 'ipd-issued') {
                        countDisplay = ipdKpis?.issued_today ?? null;
                      } else if (item.key === 'ipd-emergency') {
                        countDisplay = ipdEmergencyCount;
                        if (ipdEmergencyCount > 0) isHot = true;
                      } else if (item.key === 'ipd-returns') {
                        countDisplay = ipdKpis?.ward_returns_count ?? null;
                      } else if (item.badge) {
                        countDisplay = item.badge;
                      }

                      return (
                        <div
                          key={item.key}
                          onClick={() => selectModule(item.key)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            height: '36px',
                            padding: '0 10px',
                            borderRadius: '8px',
                            cursor: 'pointer',
                            fontSize: '13px',
                            fontWeight: isActive ? 600 : 500,
                            color: isActive ? SIDEBAR_TOKENS.activeColor : '#334155',
                            background: isActive ? SIDEBAR_TOKENS.activeBg : 'transparent',
                            border: `1px solid ${isActive ? SIDEBAR_TOKENS.activeBorder : 'transparent'}`,
                            boxShadow: isActive ? SIDEBAR_TOKENS.activeShadow : 'none',
                            transition: 'all 0.12s ease',
                          }}
                        >
                          <IconComponent
                            size={16}
                            style={{
                              color: item.isEmergency
                                ? '#dc2626'
                                : isActive
                                ? SIDEBAR_TOKENS.activeIconColor
                                : '#64748b',
                              flexShrink: 0,
                            }}
                          />
                          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.label}
                          </span>

                          {countDisplay !== null && (
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 700,
                                padding: '1px 6px',
                                borderRadius: '10px',
                                background: item.isEmergency && ipdEmergencyCount > 0
                                  ? '#fef2f2'
                                  : isHot
                                  ? '#fffbeb'
                                  : isActive
                                  ? '#dbeafe'
                                  : '#f1f5f9',
                                color: item.isEmergency && ipdEmergencyCount > 0
                                  ? '#dc2626'
                                  : isHot
                                  ? '#b45309'
                                  : isActive
                                  ? '#1e40af'
                                  : '#64748b',
                                border: item.isEmergency && ipdEmergencyCount > 0 ? '1px solid #fecaca' : 'none',
                              }}
                            >
                              {countDisplay}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* User Card / Footer */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '14px 16px',
            borderTop: '1px solid #e5e7eb',
            background: '#ffffff',
            flexShrink: 0,
          }}
        >
          <div
            onClick={() => setIsMyProfileOpen(true)}
            title="View My Profile"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              flex: 1,
              minWidth: 0,
              cursor: 'pointer',
              borderRadius: '8px',
              padding: '2px 4px',
              margin: '-2px -4px',
              transition: 'background 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = '#f8fafc';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
            }}
          >
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                background: '#eff6ff',
                color: '#1d4ed8',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '12px',
                fontWeight: 700,
                flexShrink: 0,
                border: '1.5px solid #bfdbfe',
              }}
            >
              {initials}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '13px', fontWeight: 600, color: '#111827', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {displayName}
              </div>
              <div style={{ fontSize: '11px', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {designation}
              </div>
            </div>
          </div>
          <button
            onClick={() => {
              if (logout) logout();
              navigate('/login');
            }}
            title="Log Out"
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: '#94a3b8',
              padding: '6px',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              transition: 'all 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = '#fef2f2';
              e.currentTarget.style.color = '#dc2626';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.color = '#94a3b8';
            }}
          >
            <LogOut size={16} />
          </button>
        </div>
      </aside>
    </>
  );
};
