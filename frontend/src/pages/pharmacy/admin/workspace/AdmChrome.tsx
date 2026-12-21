// Pharmacy · admin · AdmChrome (split from PharmacyAdminWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { FileText, Calendar, ShieldCheck, ChevronDown, LogOut, User as UserIcon, KeyRound, Building2 } from 'lucide-react';
import { brandName } from '../../../../components/onboarding/useHospitalBrand';
import type { PharmacyAdmin } from './usePharmacyAdmin';
import { SIDEBAR_TOKENS, KPI_CARD, kpiBadge, navShortcut } from './adminShared';

export const AdmSidebar: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { activeTab, collapsedGroups, designation, displayName, handleNav, handleSignOut, initials, navGroups, setCollapsedGroups, setIsMyProfileOpen, user } = w;
  return (
    <>
      <aside style={{ width: '260px', flexShrink: 0, background: '#ffffff', borderRight: '1px solid #e5e7eb', display: 'flex', flexDirection: 'column', height: '100%' }}>
        {/* Brand */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '16px 18px', borderBottom: '1px solid #f1f5f9' }}>
          <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#2563eb', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '15px' }}>
            N
          </div>
          <div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#111827', letterSpacing: '-0.01em' }}>{brandName('North Hospital')}</div>
            <div style={{ fontSize: '11px', color: '#64748b' }}>Clinical Enterprise HMS</div>
          </div>
        </div>

        {/* Department & Role Card */}
        <div style={{ margin: '12px 14px 8px', padding: '10px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '10px', fontWeight: 700, color: '#64748b', letterSpacing: '0.05em', textTransform: 'uppercase' }}>Current Department</span>
              <span style={{ fontSize: '9px', fontWeight: 700, color: '#2563eb', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '4px', padding: '1px 5px' }}>ADMIN</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px' }}>
              <Building2 size={13} style={{ color: '#2563eb', flexShrink: 0 }} />
              <span style={{ fontSize: '12px', fontWeight: 600, color: '#0f172a' }}>Pharmacy</span>
            </div>
            <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>OPD · IPD · Central store</div>
          </div>
          <div style={{ paddingTop: '8px', borderTop: '1px dashed #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
              <span style={{ fontSize: '10px', fontWeight: 700, color: '#64748b', letterSpacing: '0.05em', textTransform: 'uppercase' }}>Operating Role</span>
              <span style={{ fontSize: '9px', fontWeight: 700, color: '#16a34a', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '4px', padding: '1px 5px' }}>ACTIVE</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <ShieldCheck size={13} style={{ color: '#16a34a', flexShrink: 0 }} />
              <span style={{ fontSize: '12px', fontWeight: 600, color: '#0f172a' }}>Pharmacy Admin</span>
            </div>
            <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>
              {user?.employeeId ? `ID: ${user.employeeId} · ` : ''}Oversight & governance
            </div>
          </div>
        </div>

        {/* Grouped Navigation (collapsible groups) */}
        <nav aria-label="Pharmacy admin navigation" style={{ flex: 1, padding: '4px 10px 12px', display: 'flex', flexDirection: 'column', gap: '3px', overflowY: 'auto', scrollbarWidth: 'thin' }}>
          {navGroups.map((group, gIdx) => {
            const isCollapsed = !!collapsedGroups[group.label];
            const hasActiveItem = group.items.some(i => i.key === activeTab);
            return (
              <div key={group.label} style={{ marginTop: gIdx > 0 ? '6px' : '2px' }}>
                <button
                  type="button"
                  className="pa-focus pharmacy-group-header"
                  onClick={() => setCollapsedGroups(prev => ({ ...prev, [group.label]: !prev[group.label] }))}
                  aria-expanded={!isCollapsed}
                  title={`${isCollapsed ? 'Expand' : 'Collapse'} ${group.label.toLowerCase()}`}
                  style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: gIdx > 0 ? '10px 8px 4px' : '6px 8px 4px', cursor: 'pointer', userSelect: 'none', borderRadius: '6px', border: 'none', borderTop: gIdx > 0 ? '1px solid #f1f5f9' : 'none', background: 'transparent', fontFamily: 'inherit' }}
                >
                  <span style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: hasActiveItem ? '#1d4ed8' : '#64748b' }}>
                    {group.label}
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <span style={{ fontSize: '10px', fontWeight: 600, color: hasActiveItem ? '#2563eb' : '#94a3b8', background: hasActiveItem ? '#eff6ff' : '#f8fafc', padding: '1px 5px', borderRadius: '4px', border: hasActiveItem ? '1px solid #bfdbfe' : '1px solid #f1f5f9' }}>
                      {group.items.length}
                    </span>
                    <ChevronDown size={13} color="#94a3b8" className="pa-chev" style={{ transform: isCollapsed ? 'rotate(-90deg)' : 'none' }} />
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="pa-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '2px' }}>
                    {group.items.map(item => {
                      const isActive = activeTab === item.key;
                      const IconComponent = item.icon;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          className="pa-focus pharmacy-nav-item"
                          onClick={() => handleNav(item.key)}
                          aria-current={isActive ? 'page' : undefined}
                          aria-keyshortcuts={navShortcut(item.key).replace('+', '+') || undefined}
                          title={`${item.label} (${navShortcut(item.key)})`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            width: '100%',
                            height: '40px',
                            padding: '0 10px',
                            borderRadius: '8px',
                            cursor: 'pointer',
                            fontFamily: 'inherit',
                            fontSize: '14px',
                            fontWeight: isActive ? 600 : 500,
                            textAlign: 'left',
                            color: isActive ? SIDEBAR_TOKENS.activeColor : '#334155',
                            background: isActive ? SIDEBAR_TOKENS.activeBg : 'transparent',
                            border: `1px solid ${isActive ? SIDEBAR_TOKENS.activeBorder : 'transparent'}`,
                            boxShadow: isActive ? SIDEBAR_TOKENS.activeShadow : 'none',
                            transition: 'all 0.12s ease',
                          }}
                          onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = '#f8fafc'; }}
                          onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = 'transparent'; }}
                        >
                          <IconComponent size={18} style={{ color: isActive ? SIDEBAR_TOKENS.activeIconColor : '#64748b', flexShrink: 0 }} />
                          <span style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>
                          {item.count && (
                            <span style={{ fontSize: '12px', fontWeight: 600, padding: '1px 7px', borderRadius: '10px', whiteSpace: 'nowrap', flexShrink: 0, background: item.isRed ? '#fef2f2' : isActive ? '#dbeafe' : '#f1f5f9', color: item.isRed ? '#dc2626' : isActive ? '#1e40af' : '#64748b', border: item.isRed ? '1px solid #fecaca' : 'none' }}>
                              {item.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* User Card / Footer */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '14px 16px', borderTop: '1px solid #e5e7eb', background: '#ffffff', flexShrink: 0 }}>
          <button
            type="button"
            className="pa-focus"
            onClick={() => setIsMyProfileOpen(true)}
            title="View my profile"
            style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0, cursor: 'pointer', borderRadius: '8px', padding: '2px 4px', margin: '-2px -4px', border: 'none', background: 'transparent', textAlign: 'left', fontFamily: 'inherit' }}
            onMouseEnter={e => { e.currentTarget.style.background = '#f8fafc'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
          >
            <span style={{ width: '36px', height: '36px', borderRadius: '50%', background: '#eff6ff', color: '#1d4ed8', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: 700, flexShrink: 0, border: '1.5px solid #bfdbfe' }}>
              {initials}
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: '14px', fontWeight: 600, color: '#111827', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayName}</span>
              <span style={{ display: 'block', fontSize: '12px', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{designation}</span>
            </span>
          </button>
          <button
            type="button"
            className="pa-focus"
            onClick={handleSignOut}
            title="Log out"
            aria-label="Log out"
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94a3b8', padding: '6px', borderRadius: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, transition: 'all 0.15s ease' }}
            onMouseEnter={e => { e.currentTarget.style.background = '#fef2f2'; e.currentTarget.style.color = '#dc2626'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#94a3b8'; }}
          >
            <LogOut size={16} />
          </button>
        </div>
      </aside>
    </>
  );
};

export const AdmTopBar: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { crumbTitle, designation, displayName, handleSignOut, initials, isProfileOpen, now, profileButtonRef, profileMenuRef, setIsChangePasswordOpen, setIsMyProfileOpen, setIsProfileOpen, setIsShortcutsOpen, user } = w;
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', height: '52px', padding: '0 24px', borderBottom: '1px solid #e5e7eb', background: '#ffffff', flexShrink: 0, position: 'sticky', top: 0, zIndex: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#64748b', minWidth: 0 }}>
            <span>{brandName('North Hospital')}</span>
            <span style={{ color: '#d1d5db' }}>/</span>
            <span>Pharmacy · Admin</span>
            <span style={{ color: '#d1d5db' }}>/</span>
            <span style={{ color: '#111827', fontWeight: 600 }}>{crumbTitle}</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', marginLeft: '8px', fontSize: '11px', fontWeight: 600, color: '#374151', background: '#f3f4f6', borderRadius: '4px', padding: '2px 6px' }}>
              Read-only
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', height: '40px', padding: '0 12px', border: '1px solid #e5e7eb', borderRadius: '10px', fontSize: '13px', color: '#374151', whiteSpace: 'nowrap' }}>
              <Calendar size={16} color="#6b7280" />
              Today · {now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })} · {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
            </div>

            <button
              type="button"
              onClick={() => setIsShortcutsOpen(true)}
              aria-keyshortcuts="?"
              title="Keyboard shortcuts (?)"
              style={{ display: 'flex', alignItems: 'center', gap: '8px', height: '40px', padding: '0 12px', border: '1px solid #e5e7eb', borderRadius: '10px', background: '#ffffff', fontSize: '13px', fontWeight: 500, color: '#374151', cursor: 'pointer', whiteSpace: 'nowrap' }}
            >
              <span className="pa-kbd">?</span>
              Shortcuts
            </button>

            <div style={{ width: '1px', height: '20px', background: '#e5e7eb', margin: '0 2px' }} />

            {/* Profile Dropdown */}
            <div style={{ position: 'relative' }} ref={profileMenuRef}>
              <button
                ref={profileButtonRef}
                type="button"
                className="pa-focus"
                onClick={() => setIsProfileOpen(prev => !prev)}
                aria-haspopup="menu"
                aria-expanded={isProfileOpen}
                aria-keyshortcuts="Alt+P"
                title="Account (Alt+P)"
                style={{ display: 'flex', alignItems: 'center', gap: '10px', height: '44px', padding: '0 12px 0 6px', background: isProfileOpen ? '#f1f5f9' : '#ffffff', border: '1px solid #e2e8f0', borderRadius: '10px', cursor: 'pointer' }}
              >
                <span style={{ width: '32px', height: '32px', borderRadius: '50%', background: '#eff6ff', color: '#2563eb', border: '1.5px solid #bfdbfe', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', fontWeight: 700, flexShrink: 0 }}>
                  {initials}
                </span>
                <span style={{ display: 'flex', flexDirection: 'column', textAlign: 'left', lineHeight: 1.25 }}>
                  <span style={{ fontSize: '14px', fontWeight: 600, color: '#0f172a', maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayName}</span>
                  <span style={{ fontSize: '12px', color: '#64748b', whiteSpace: 'nowrap' }}>Pharmacy Admin</span>
                </span>
                <ChevronDown size={16} style={{ color: '#64748b', transform: isProfileOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s ease' }} />
              </button>

              {isProfileOpen && (
                <div
                  className="pa-pop"
                  role="menu"
                  aria-label="Account"
                  onKeyDown={e => {
                    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
                    e.preventDefault();
                    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
                    const i = items.indexOf(document.activeElement as HTMLElement);
                    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
                    items[next]?.focus();
                  }}
                  style={{ position: 'absolute', top: 'calc(100% + 6px)', right: 0, width: '285px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', boxShadow: '0 10px 25px -5px rgba(0,0,0,0.1), 0 8px 10px -6px rgba(0,0,0,0.1)', zIndex: 100, overflow: 'hidden' }}>
                  <div style={{ padding: '16px 18px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <span style={{ width: '40px', height: '40px', borderRadius: '50%', background: '#eff6ff', color: '#2563eb', border: '2px solid #bfdbfe', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', fontWeight: 700, flexShrink: 0 }}>
                      {initials}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayName}</div>
                      {user?.email && <div style={{ fontSize: '12px', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: '1px' }}>{user.email}</div>}
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', marginTop: '6px', fontSize: '10px', fontWeight: 600, color: '#16a34a', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '4px', padding: '1px 7px' }}>
                        <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: '#16a34a' }} />
                        {designation}
                      </div>
                    </div>
                  </div>
                  <div style={{ padding: '8px 6px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <button
                      type="button"
                      role="menuitem"
                      className="pa-focus"
                      onClick={() => { setIsProfileOpen(false); setIsMyProfileOpen(true); }}
                      style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', fontSize: '14px', fontWeight: 500, color: '#334155', background: 'transparent', border: 'none', borderRadius: '6px', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit' }}
                      onMouseEnter={e => (e.currentTarget.style.background = '#f1f5f9')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    >
                      <UserIcon size={16} style={{ color: '#64748b' }} />
                      <span>My Profile</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="pa-focus"
                      onClick={() => { setIsProfileOpen(false); setIsChangePasswordOpen(true); }}
                      style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', fontSize: '14px', fontWeight: 500, color: '#334155', background: 'transparent', border: 'none', borderRadius: '6px', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit' }}
                      onMouseEnter={e => (e.currentTarget.style.background = '#f1f5f9')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    >
                      <KeyRound size={16} style={{ color: '#64748b' }} />
                      <span>Change Password</span>
                    </button>
                  </div>
                  <div style={{ borderTop: '1px solid #e2e8f0', padding: '6px' }}>
                    <button
                      type="button"
                      role="menuitem"
                      className="pa-focus"
                      onClick={handleSignOut}
                      style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', fontSize: '14px', fontWeight: 500, color: '#dc2626', background: 'transparent', border: 'none', borderRadius: '6px', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit' }}
                      onMouseEnter={e => (e.currentTarget.style.background = '#fef2f2')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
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

export const AdmBanner: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { activeTab, handleNav } = w;
  return (
    <>
      <div style={{ background: '#ffffff', border: '1px solid #e5e7eb', borderRadius: '12px', padding: '22px 26px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
            <div>
              <h1 style={{ fontSize: '32px', fontWeight: 700, color: '#111827', letterSpacing: '-0.01em', margin: 0 }}>Pharmacy Admin Workspace</h1>
              <p style={{ fontSize: '14px', color: '#4b5563', marginTop: '6px', marginBottom: 0 }}>
                Department oversight across OPD, IPD and the central store · staff, reports, audit trail and controlled drugs.
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="pa-focus"
                onClick={() => handleNav('audit')}
                aria-keyshortcuts="Alt+L"
                style={{ height: '40px', padding: '0 16px', borderRadius: '10px', whiteSpace: 'nowrap', background: activeTab === 'audit' ? '#eff6ff' : '#ffffff', color: activeTab === 'audit' ? '#1d4ed8' : '#111827', border: `1px solid ${activeTab === 'audit' ? '#2563eb' : '#d1d5db'}`, fontSize: '14px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}
              >
                <FileText size={18} />
                <span>Audit logs</span>
                <span className="pa-kbd">Alt+L</span>
              </button>
            </div>
          </div>
    </>
  );
};

export const AdmKpiRow: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { handleNav, invhList, isLoading, metrics, onDutyCount, shiftGaps, stockoutCount } = w;
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '16px' }}>
            {/* KPI 1: Prescription volume */}
            <div role="button" tabIndex={0} className="pa-focus pa-kpi" onClick={() => handleNav('overview')} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleNav('overview'); } }} style={KPI_CARD} title="Open overview">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <span style={{ fontSize: '14px', fontWeight: 600, color: '#4b5563' }}>Prescription volume</span>
                <span style={kpiBadge('gray')}>TODAY</span>
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                  <span style={{ fontSize: '28px', fontWeight: 700, color: '#111827' }}>{metrics ? metrics.kpis.rx_volume : isLoading ? <span className="pa-skel" aria-label="Loading" style={{ width: '72px', height: '28px' }} /> : '—'}</span>
                  <span style={{ fontSize: '12px', color: '#6b7280' }}>received</span>
                </div>
                <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
                  {metrics ? `OPD ${metrics.kpis.rx_breakdown.opd} · IPD ${metrics.kpis.rx_breakdown.ipd} · OTC ${metrics.kpis.rx_breakdown.otc}` : isLoading ? 'Loading…' : 'Metrics unavailable'}
                </div>
              </div>
            </div>

            {/* KPI 2: Dispensed today */}
            <div role="button" tabIndex={0} className="pa-focus pa-kpi" onClick={() => handleNav('ops')} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleNav('ops'); } }} style={KPI_CARD} title="Open pharmacy operations">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <span style={{ fontSize: '14px', fontWeight: 600, color: '#4b5563' }}>Dispensed today</span>
                {metrics && (
                  <span style={kpiBadge(metrics.kpis.dispensed_pct_received < 70 ? 'amber' : 'green')}>{metrics.kpis.dispensed_pct_received}% OF RECEIVED</span>
                )}
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                  <span style={{ fontSize: '28px', fontWeight: 700, color: '#111827' }}>{metrics ? metrics.kpis.dispensed_today : isLoading ? <span className="pa-skel" aria-label="Loading" style={{ width: '72px', height: '28px' }} /> : '—'}</span>
                  <span style={{ fontSize: '12px', color: '#6b7280' }}>fulfilled</span>
                </div>
                <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>Across OPD, IPD and OTC counters</div>
              </div>
            </div>

            {/* KPI 3: Inventory health */}
            <div role="button" tabIndex={0} className="pa-focus pa-kpi" onClick={() => handleNav('inv', 'out')} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleNav('inv', 'out'); } }} style={{ ...KPI_CARD, border: stockoutCount > 0 ? '1.5px solid #fecaca' : KPI_CARD.border, boxShadow: stockoutCount > 0 ? '0 2px 4px rgba(220, 38, 38, 0.05)' : 'none' }} title="Open inventory health">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <span style={{ fontSize: '14px', fontWeight: 600, color: stockoutCount > 0 ? '#b91c1c' : '#4b5563' }}>Inventory health</span>
                <span style={kpiBadge(stockoutCount > 0 ? 'red' : 'green')}>{stockoutCount > 0 ? `${stockoutCount} OUT OF STOCK` : 'CLEAR'}</span>
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                  <span style={{ fontSize: '28px', fontWeight: 700, color: '#111827' }}>{metrics ? `${metrics.kpis.inventory_health_pct}%` : isLoading ? <span className="pa-skel" aria-label="Loading" style={{ width: '72px', height: '28px' }} /> : '—'}</span>
                  <span style={{ fontSize: '12px', color: '#6b7280' }}>SKUs healthy</span>
                </div>
                <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>{invhList.length} exceptions tracked by the Inventory Manager</div>
              </div>
            </div>

            {/* KPI 4: Staff productivity */}
            <div role="button" tabIndex={0} className="pa-focus pa-kpi" onClick={() => handleNav('staff')} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleNav('staff'); } }} style={KPI_CARD} title="Open staff & roster">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <span style={{ fontSize: '14px', fontWeight: 600, color: '#4b5563' }}>Staff productivity</span>
                <span style={kpiBadge('blue')}>{onDutyCount} ON DUTY</span>
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                  <span style={{ fontSize: '28px', fontWeight: 700, color: '#111827' }}>{metrics ? metrics.kpis.avg_turnaround_mins : isLoading ? <span className="pa-skel" aria-label="Loading" style={{ width: '72px', height: '28px' }} /> : '—'}</span>
                  <span style={{ fontSize: '12px', color: '#6b7280' }}>min avg OPD turnaround</span>
                </div>
                <div style={{ fontSize: '12px', marginTop: '2px', color: shiftGaps > 0 ? '#b45309' : '#94a3b8' }}>
                  {shiftGaps > 0 ? `${shiftGaps} shift ${shiftGaps === 1 ? 'gap' : 'gaps'} to cover` : 'All shifts covered'}
                </div>
              </div>
            </div>
          </div>
    </>
  );
};
