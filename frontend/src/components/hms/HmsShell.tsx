// HMS workspace standard — page shell (HMS design bible, Sections 19.2, 19.3 and 19.8).
// Sidebar, sticky top bar with the large profile control, keyboard shortcuts dialog and
// the global keyboard layer. Department workspaces pass their own navigation and content.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Building2, Calendar, Check, ChevronDown, Rows3, Sparkles, KeyRound, LogOut, ShieldCheck, User as UserIcon, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { T } from '../../styles/tokens';
import { readUiPrefs, setUiPref } from '../../styles/theme';
import { HmsShellSlotsContext } from './hmsSlots';
import type { UiPrefs } from '../../styles/theme';
import { useAuth } from '../../context/AuthContext';
import { RoleType } from '../../types';
import { MyProfileModal } from '../../pages/pharmacy/inventory/modals/MyProfileModal';
import { ChangePasswordModal } from '../../pages/pharmacy/inventory/modals/ChangePasswordModal';
import { HMS, initialsOf } from './HmsPrimitives';
import { HmsServerNotice } from './HmsServerNotice';
import { rememberWorkspace, workspaceFor } from '../../utils/workspaceMemory';
import { HospitalMark } from '../onboarding/HospitalMark';
import { moduleOn, useHospitalBrand } from '../onboarding/useHospitalBrand';
import './hms.css';

export interface HmsNavItem {
  key: string;
  label: string;
  icon: LucideIcon;
  /** Live count from real data only; omitted when there is nothing to count. */
  count?: number;
  /** Red pill when the count signals a problem (gaps, offline, overdue). */
  alert?: boolean;
  /** The module this section belongs to (e.g. 'IPD'): hidden when the hospital's plan does not include it. */
  module?: string;
}

export interface HmsNavGroup {
  label: string;
  items: HmsNavItem[];
}

export interface HmsShellProps {
  navLabel: string;
  navGroups: HmsNavGroup[];
  activeKey: string;
  onNavigate: (key: string) => void;
  department: { name: string; scope: string; roleBadge: string; roleName: string; responsibility: string };
  /** Short role label under the user's name, e.g. "Lab Admin". */
  roleLabel: string;
  /** Middle breadcrumb, e.g. "Laboratory · Admin". */
  crumb: string;
  crumbChip?: React.ReactNode;
  statusChips?: React.ReactNode;
  /** Department Alt+letter shortcuts keyed by KeyboardEvent.code, e.g. { KeyR: openReports }. */
  altShortcuts?: Record<string, () => void>;
  /** Extra rows for the "?" dialog: [keys, description]. */
  shortcutHelp?: [string, string][];
  children: React.ReactNode;
}

/** True while any dialog is open — global shortcuts stay out of the way. */
export const hmsDialogOpen = () => !!document.querySelector('[aria-modal="true"]');

/** Focus the current list search box (rendered by HmsMasterDetail). */
export const focusHmsSearch = () => {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('[data-hms-search]')?.focus())
  );
};

const navShortcut = (index: number) => (index < 9 ? `Alt+${index + 1}` : index === 9 ? 'Alt+0' : '');

/** v2 side menu: one compact card for the department and role (the long responsibility text moves to the tooltip). */
const CompactDepartment: React.FC<{ department: HmsShellProps['department']; employeeId?: string; children?: React.ReactNode }> = ({ department, employeeId, children }) => (
  <div title={`${department.roleName}${employeeId ? ` · ID ${employeeId}` : ''} — ${department.responsibility}`} style={{ margin: '12px 14px 8px', padding: '10px 12px', background: T['surface-subtle'], borderRadius: T['r-md'], display: 'flex', flexDirection: 'column', gap: '4px' }}>
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', minWidth: 0 }}>
      <Building2 size={15} style={{ color: T.primary, flexShrink: 0 }} />
      <span style={{ flex: 1, minWidth: 0, fontSize: '13px', fontWeight: 700, color: T.text, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{department.name}</span>
      <span style={{ fontSize: '11px', fontWeight: 700, color: T['primary-strong'], background: T['primary-tint'], borderRadius: T['r-pill'], padding: '1px 8px', flexShrink: 0 }}>{department.roleBadge}</span>
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: T['text-secondary'], minWidth: 0 }}>
      <ShieldCheck size={13} style={{ color: T['st-done-text'], flexShrink: 0 }} />
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{department.roleName}</span>
    </div>
    {children}
  </div>
);

export const HmsShell: React.FC<HmsShellProps> = ({
  navLabel,
  navGroups: allNavGroups,
  activeKey,
  onNavigate,
  department,
  roleLabel,
  crumb,
  crumbChip,
  statusChips,
  altShortcuts = {},
  shortcutHelp = [],
  children,
}) => {
  const { user, role, logout } = useAuth();
  const brand = useHospitalBrand();
  // client onboarding: sections of a module that is not in the plan are not shown
  const navGroups = useMemo(() => allNavGroups.map((g) => ({ ...g, items: g.items.filter((i) => !i.module || moduleOn(i.module)) }))
    .filter((g) => g.items.length), [allNavGroups, brand]);   // client onboarding: a client copy shows its own hospital name and logo
  // doctor-access Phase 4: the department switcher. The server lists the person's workspaces (user.workspaces); with
  // more than one, the Current Department card switches between them, and the one opened is remembered for sign-in.
  const location = useLocation();
  const spaces = user?.workspaces || [];
  const here = workspaceFor(user, location.pathname);
  useEffect(() => { if (here) rememberWorkspace(user, here.route); }, [here, user]);
  const navigate = useNavigate();

  const displayName = user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username : roleLabel;
  const initials = initialsOf(displayName);
  const designation = user?.designation || roleLabel;

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isMyProfileOpen, setIsMyProfileOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);

  const navOrder = useMemo(() => navGroups.flatMap((g) => g.items.map((i) => i.key)), [navGroups]);
  const currentLabel = navGroups.flatMap((g) => g.items).find((i) => i.key === activeKey)?.label || '';

  useEffect(() => {
    const tick = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(tick);
  }, []);

  // Profile menu: focus first item, Esc returns focus, outside click closes
  useEffect(() => {
    if (!isProfileOpen) return;
    const onClick = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) setIsProfileOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsProfileOpen(false);
        profileButtonRef.current?.focus();
      }
    };
    requestAnimationFrame(() => profileMenuRef.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus());
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [isProfileOpen]);

  const handleSignOut = () => {
    setIsProfileOpen(false);
    if (logout) logout();
    navigate('/login');
  };

  const goTo = (key: string) => {
    onNavigate(key);
    focusHmsSearch();
  };

  // Global keyboard layer (19.8)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (hmsDialogOpen() || isMyProfileOpen || isChangePasswordOpen) return;
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const digit = /^Digit(\d)$/.exec(e.code);
        if (digit) {
          const n = Number(digit[1]);
          const key = navOrder[n === 0 ? 9 : n - 1];
          if (key) {
            e.preventDefault();
            goTo(key);
          }
          return;
        }
        if (e.code === 'KeyP') {
          e.preventDefault();
          setIsProfileOpen((v) => !v);
          return;
        }
        const action = altShortcuts[e.code];
        if (action) {
          e.preventDefault();
          action();
        }
        return;
      }
      if (typing || e.ctrlKey || e.metaKey) return;
      if (e.key === '/') {
        const search = document.querySelector<HTMLInputElement>('[data-hms-search]');
        if (search) {
          e.preventDefault();
          search.focus();
        }
      } else if (e.key === '?') {
        e.preventDefault();
        setIsShortcutsOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // New look (v2) and compact rows: per-user display choices, kept in this browser
  const [prefs, setPrefs] = useState<UiPrefs>(() => readUiPrefs(window.localStorage));
  const v2 = prefs.theme === 'v2';
  useEffect(() => {
    const sync = (e: Event) => setPrefs((e as CustomEvent<UiPrefs>).detail);
    window.addEventListener('hms-ui-prefs', sync);
    return () => window.removeEventListener('hms-ui-prefs', sync);
  }, []);

  const menuItemStyle: React.CSSProperties = {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '10px 12px',
    fontSize: '14px',
    fontWeight: 500,
    color: T['text-strong'],
    background: 'transparent',
    border: 'none',
    borderRadius: T['r-sm'],
    cursor: 'pointer',
    textAlign: 'left',
  };

  // v2 with a short menu (10 items or fewer): an icon rail and no top bar (docs/HEALTHRAY_GAP.md, rules 1 and 10)
  const rail = v2 && navOrder.length <= 10;
  const profilePanel = (pos: React.CSSProperties) => (
                <div
                  role="menu"
                  aria-label="Account"
                  onKeyDown={(e) => {
                    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
                    e.preventDefault();
                    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]'));
                    const i = items.indexOf(document.activeElement as HTMLElement);
                    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
                    items[next]?.focus();
                  }}
                  style={{ position: 'absolute', ...pos, width: '285px', background: T.surface, border: '1px solid var(--border-card)', borderRadius: T['r-lg'], boxShadow: T['sh-menu'], zIndex: 100, overflow: 'hidden' }}
                >
                  <div style={{ padding: '16px 18px', background: HMS.subtle, borderBottom: '1px solid var(--border-card)', display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <span style={{ width: '40px', height: '40px', borderRadius: '50%', background: HMS.primaryTint, color: HMS.primary, border: `2px solid ${HMS.primaryBorder}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', fontWeight: 700, flexShrink: 0 }}>{initials}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayName}</div>
                      {user?.email && <div style={{ fontSize: '12px', color: T['text-muted'], whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: '1px' }}>{user.email}</div>}
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', marginTop: '6px', fontSize: '12px', fontWeight: 600, color: T['st-done-text'], background: T['st-done-bg'], border: '1px solid var(--st-done-border)', borderRadius: T['r-xs'], padding: '0 7px' }}>
                        <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: T['st-done-text'] }} />
                        {designation}
                      </div>
                    </div>
                  </div>
                  {rail && (
                    <div style={{ padding: '10px 18px', borderBottom: '1px solid var(--border-card)', fontSize: '12px', color: T['text-secondary'], display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <span><strong style={{ color: T.text }}>{department.name}</strong> · {department.roleName}</span>
                      {spaces.length > 1 && (
                        <select aria-label="Switch department" value={here?.route || ''}
                          onChange={(e) => { const w = spaces.find((x) => x.route === e.target.value); if (w) { rememberWorkspace(user, w.route); navigate(w.route); } }}
                          style={{ width: '100%', height: '32px', padding: '0 8px', fontSize: '12px', fontWeight: 600, color: HMS.text, background: T.surface, border: `1px solid ${HMS.primaryBorder}`, borderRadius: T['r-sm'], cursor: 'pointer' }}>
                          {!here && <option value="" disabled>Switch department…</option>}
                          {spaces.map((w) => <option key={w.route} value={w.route}>{w.name}</option>)}
                        </select>
                      )}
                    </div>
                  )}
                  <div style={{ padding: '8px 6px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <button type="button" role="menuitem" className="hms-menu-item" onClick={() => { setIsProfileOpen(false); setIsMyProfileOpen(true); }} style={menuItemStyle}>
                      <UserIcon size={16} style={{ color: T['text-muted'] }} />
                      <span>My Profile</span>
                    </button>
                    <button type="button" role="menuitem" className="hms-menu-item" onClick={() => { setIsProfileOpen(false); setIsChangePasswordOpen(true); }} style={menuItemStyle}>
                      <KeyRound size={16} style={{ color: T['text-muted'] }} />
                      <span>Change Password</span>
                    </button>
                  </div>
                  <div style={{ borderTop: '1px solid var(--border-card)', padding: '6px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <button type="button" role="menuitemcheckbox" className="hms-menu-item" aria-checked={prefs.theme === 'v2'}
                      title="Preview the redesigned look on every screen. Only you see it."
                      onClick={() => setUiPref({ theme: prefs.theme === 'v2' ? 'v1' : 'v2' })} style={menuItemStyle}>
                      <Sparkles size={16} style={{ color: T['text-muted'] }} />
                      <span style={{ flex: 1 }}>New look (preview)</span>
                      {prefs.theme === 'v2' && <Check size={16} style={{ color: T.primary }} />}
                    </button>
                    <button type="button" role="menuitemcheckbox" className="hms-menu-item" aria-checked={prefs.density === 'compact'}
                      title="Shorter rows and controls for long lists"
                      onClick={() => setUiPref({ density: prefs.density === 'compact' ? 'comfortable' : 'compact' })} style={menuItemStyle}>
                      <Rows3 size={16} style={{ color: T['text-muted'] }} />
                      <span style={{ flex: 1 }}>Compact rows</span>
                      {prefs.density === 'compact' && <Check size={16} style={{ color: T.primary }} />}
                    </button>
                  </div>
                  <div style={{ borderTop: '1px solid var(--border-card)', padding: '6px' }}>
                    <button type="button" role="menuitem" className="hms-menu-item hms-danger" onClick={handleSignOut} style={{ ...menuItemStyle, color: T['st-danger-text'] }}>
                      <LogOut size={16} style={{ color: T['st-danger-text'] }} />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
  );

  return (
    <div
      className="hms-root hms-motion"
      style={{ display: 'flex', height: '100vh', width: '100vw', overflow: 'hidden', background: HMS.page, fontFamily: T['font-ui'], fontSize: '14px', color: HMS.text }}
    >
      {/* Sidebar (19.2) */}
      {rail ? (
        <aside aria-label={navLabel} style={{ width: '72px', flexShrink: 0, background: T.surface, borderRight: `1px solid ${HMS.border}`, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', padding: '14px 0' }}>
          <div title={brand ? brand.name : undefined} style={{ marginBottom: '14px' }}>
            {brand?.client
              ? <HospitalMark name={brand.name} logoUrl={brand.logoUrl} size={36} />
              : <div style={{ width: '36px', height: '36px', borderRadius: T['r-control-sm'], background: HMS.primary, color: T['on-primary'], display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>N</div>}
          </div>
          <nav aria-label={navLabel} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', overflowY: 'auto', width: '100%' }}>
            {navGroups.flatMap((g) => g.items).map((item) => {
              const isActive = activeKey === item.key;
              const Icon = item.icon;
              const shortcut = navShortcut(navOrder.indexOf(item.key));
              const label = `${item.label}${item.count ? ` (${item.count})` : ''}${shortcut ? ` · ${shortcut}` : ''}`;
              return (
                <button key={item.key} type="button" className="hms-nav-item" onClick={() => goTo(item.key)} aria-current={isActive ? 'page' : undefined}
                  aria-label={label} title={label} aria-keyshortcuts={shortcut || undefined}
                  style={{ position: 'relative', width: '48px', height: '48px', borderRadius: T['r-md'], border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: isActive ? T['primary-tint'] : 'transparent', color: isActive ? T.primary : T['text-secondary'] }}>
                  <Icon size={22} />
                  {item.count !== undefined && item.count > 0 && (
                    <span aria-hidden="true" style={{ position: 'absolute', top: '4px', right: '3px', minWidth: '18px', height: '18px', padding: '0 5px', borderRadius: T['r-full'], fontSize: '11px', fontWeight: 700, lineHeight: '18px',
                      background: item.alert ? T['st-danger-text'] : T['selected-strong'], color: T['on-primary'] }}>{item.count > 99 ? '99+' : item.count}</span>
                  )}
                </button>
              );
            })}
          </nav>
          <button type="button" onClick={() => setIsShortcutsOpen(true)} aria-keyshortcuts="?" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts (?)"
            style={{ width: '40px', height: '40px', border: 'none', background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '6px' }}>
            <span className="hms-kbd">?</span>
          </button>
          <div style={{ position: 'relative' }} ref={profileMenuRef}>
            <button ref={profileButtonRef} type="button" onClick={() => setIsProfileOpen((v) => !v)} aria-haspopup="menu" aria-expanded={isProfileOpen} aria-keyshortcuts="Alt+P"
              aria-label={`Account: ${displayName}, ${roleLabel} (Alt+P)`} title={`${displayName} · ${roleLabel} (Alt+P)`}
              style={{ width: '40px', height: '40px', borderRadius: T['r-full'], background: HMS.primaryTint, color: HMS.primary, border: `1.5px solid ${HMS.primaryBorder}`, fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
              {initials}
            </button>
            {isProfileOpen && profilePanel({ left: 'calc(100% + 10px)', bottom: 0 })}
          </div>
        </aside>
      ) : (
      <aside style={{ width: '260px', flexShrink: 0, background: T.surface, borderRight: `1px solid ${HMS.border}`, display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '16px 18px', borderBottom: `1px solid ${HMS.divider}` }}>
          {brand?.client
            ? <HospitalMark name={brand.name} logoUrl={brand.logoUrl} size={32} />
            : <div style={{ width: '32px', height: '32px', borderRadius: T['r-control-sm'], background: HMS.primary, color: T['on-primary'], display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '15px' }}>N</div>}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '14px', fontWeight: 700, color: HMS.text, letterSpacing: '-0.01em', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{brand ? brand.name : ' '}</div>
            <div style={{ fontSize: '12px', color: T['text-muted'] }}>{brand ? brand.tagline : ' '}</div>
          </div>
        </div>

        {v2 ? (
          <CompactDepartment department={department} employeeId={user?.employeeId}>
            {spaces.length > 1 && (
              <select
                aria-label="Switch department"
                value={here?.route || ''}
                onChange={(e) => { const w = spaces.find((x) => x.route === e.target.value); if (w) { rememberWorkspace(user, w.route); navigate(w.route); } }}
                style={{ marginTop: '8px', width: '100%', height: '32px', padding: '0 8px', fontSize: '12px', fontWeight: 600, color: HMS.text,
                  background: T.surface, border: `1px solid ${HMS.primaryBorder}`, borderRadius: T['r-sm'], cursor: 'pointer' }}
              >
                {!here && <option value="" disabled>Switch department…</option>}
                {spaces.map((w) => <option key={w.route} value={w.route}>{w.name}</option>)}
              </select>
            )}
          </CompactDepartment>
        ) : (
          <div style={{ margin: '12px 14px 8px', padding: '10px 12px', background: HMS.subtle, border: '1px solid var(--border-card)', borderRadius: T['r-md'], display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '10px', fontWeight: 700, color: T['text-muted'], letterSpacing: '0.05em', textTransform: 'uppercase' }}>Current Department</span>
                <span style={{ fontSize: '10px', fontWeight: 700, color: HMS.primary, background: HMS.primaryTint, border: `1px solid ${HMS.primaryBorder}`, borderRadius: T['r-xs'], padding: '1px 5px' }}>{department.roleBadge}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px' }}>
                <Building2 size={13} style={{ color: HMS.primary, flexShrink: 0 }} />
                <span style={{ fontSize: '12px', fontWeight: 600, color: T.text }}>{department.name}</span>
              </div>
              <div style={{ fontSize: '11px', color: T['text-muted'], marginTop: '1px' }}>{department.scope}</div>
              {spaces.length > 1 && (
                <select
                  aria-label="Switch department"
                  value={here?.route || ''}
                  onChange={(e) => { const w = spaces.find((x) => x.route === e.target.value); if (w) { rememberWorkspace(user, w.route); navigate(w.route); } }}
                  style={{ marginTop: '8px', width: '100%', height: '32px', padding: '0 8px', fontSize: '12px', fontWeight: 600, color: HMS.text,
                    background: T.surface, border: `1px solid ${HMS.primaryBorder}`, borderRadius: T['r-sm'], cursor: 'pointer' }}
                >
                  {!here && <option value="" disabled>Switch department…</option>}
                  {spaces.map((w) => <option key={w.route} value={w.route}>{w.name}</option>)}
                </select>
              )}
            </div>
            <div style={{ paddingTop: '8px', borderTop: '1px dashed var(--border-card)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                <span style={{ fontSize: '10px', fontWeight: 700, color: T['text-muted'], letterSpacing: '0.05em', textTransform: 'uppercase' }}>Operating Role</span>
                <span style={{ fontSize: '10px', fontWeight: 700, color: T['st-done-text'], background: T['st-done-bg'], border: '1px solid var(--st-done-border)', borderRadius: T['r-xs'], padding: '1px 5px' }}>ACTIVE</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <ShieldCheck size={13} style={{ color: T['st-done-text'], flexShrink: 0 }} />
                <span style={{ fontSize: '12px', fontWeight: 600, color: T.text }}>{department.roleName}</span>
              </div>
              <div style={{ fontSize: '11px', color: T['text-muted'], marginTop: '1px' }}>
                {user?.employeeId ? `ID: ${user.employeeId} · ` : ''}
                {department.responsibility}
              </div>
            </div>
          </div>
        )}

        <nav aria-label={navLabel} style={{ flex: 1, padding: '4px 10px 12px', display: 'flex', flexDirection: 'column', gap: '3px', overflowY: 'auto', scrollbarWidth: 'thin' }}>
          {navGroups.map((group, gIdx) => {
            const isCollapsed = !!collapsed[group.label];
            const hasActive = group.items.some((i) => i.key === activeKey);
            return (
              <div key={group.label} style={{ marginTop: gIdx > 0 ? '6px' : '2px' }}>
                <button
                  type="button"
                  className="hms-group-header"
                  onClick={() => setCollapsed((prev) => ({ ...prev, [group.label]: !prev[group.label] }))}
                  aria-expanded={!isCollapsed}
                  title={`${isCollapsed ? 'Expand' : 'Collapse'} ${group.label.toLowerCase()}`}
                  style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: gIdx > 0 ? '10px 8px 4px' : '6px 8px 4px', cursor: 'pointer', userSelect: 'none', borderRadius: T['r-sm'], border: 'none', borderTop: gIdx > 0 && !v2 ? `1px solid ${HMS.divider}` : 'none', background: 'transparent' }}
                >
                  <span style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: hasActive ? HMS.primaryStrong : T['text-muted'] }}>{group.label}</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    {!v2 && <span style={{ fontSize: '12px', fontWeight: 600, color: hasActive ? HMS.primary : HMS.textMuted, background: hasActive ? HMS.primaryTint : HMS.subtle, padding: '0 6px', borderRadius: T['r-xs'], border: `1px solid ${hasActive ? HMS.primaryBorder : HMS.divider}` }}>{group.items.length}</span>}
                    <ChevronDown size={14} color={HMS.textMuted} className="hms-chev" style={{ transform: isCollapsed ? 'rotate(-90deg)' : 'none' }} />
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="hms-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '2px' }}>
                    {group.items.map((item) => {
                      const isActive = activeKey === item.key;
                      const Icon = item.icon;
                      const shortcut = navShortcut(navOrder.indexOf(item.key));
                      return (
                        <button
                          key={item.key}
                          type="button"
                          className="hms-nav-item"
                          onClick={() => goTo(item.key)}
                          aria-current={isActive ? 'page' : undefined}
                          aria-keyshortcuts={shortcut || undefined}
                          title={shortcut ? `${item.label} (${shortcut})` : item.label}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            width: '100%',
                            height: T['control-h'],
                            padding: '0 10px',
                            borderRadius: T['r-control-sm'],
                            cursor: 'pointer',
                            fontSize: '14px',
                            fontWeight: isActive ? 600 : 500,
                            textAlign: 'left',
                            color: isActive ? HMS.primaryStrong : T['text-strong'],
                            background: isActive ? HMS.primaryTint : 'transparent',
                            border: `1px solid ${isActive && !v2 ? HMS.primaryBorder : 'transparent'}`,
                            boxShadow: isActive ? (v2 ? `inset 3px 0 0 ${T.primary}` : T['sh-nav-active']) : 'none',
                          }}
                        >
                          <Icon size={18} style={{ color: isActive ? HMS.primary : T['text-muted'], flexShrink: 0 }} />
                          <span style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>
                          {item.count !== undefined && item.count > 0 && (
                            <span
                              style={{
                                fontSize: '12px',
                                fontWeight: 600,
                                padding: '0 7px',
                                borderRadius: T['r-md'],
                                whiteSpace: 'nowrap',
                                flexShrink: 0,
                                background: item.alert ? T['st-danger-bg'] : isActive ? T['primary-tint-strong'] : T.divider,
                                color: item.alert ? T['st-danger-text'] : isActive ? T['primary-strong'] : T['text-muted'],
                                border: item.alert ? '1px solid var(--st-danger-border)' : '1px solid transparent',
                              }}
                            >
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

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '14px 16px', borderTop: `1px solid ${HMS.border}`, background: T.surface, flexShrink: 0 }}>
          <button
            type="button"
            className="hms-nav-item"
            onClick={() => setIsMyProfileOpen(true)}
            title="View my profile"
            style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0, cursor: 'pointer', borderRadius: T['r-control-sm'], padding: '2px 4px', margin: '-2px -4px', border: 'none', background: 'transparent', textAlign: 'left' }}
          >
            <span style={{ width: '36px', height: '36px', borderRadius: '50%', background: HMS.primaryTint, color: HMS.primaryStrong, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: 700, flexShrink: 0, border: `1.5px solid ${HMS.primaryBorder}` }}>{initials}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: '14px', fontWeight: 600, color: HMS.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayName}</span>
              <span style={{ display: 'block', fontSize: '12px', color: T['text-muted'], whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{roleLabel}</span>
            </span>
          </button>
          <button
            type="button"
            className="hms-logout"
            onClick={handleSignOut}
            title="Log out"
            aria-label="Log out"
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: HMS.textMuted, padding: '6px', borderRadius: T['r-sm'], display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
          >
            <LogOut size={16} />
          </button>
        </div>
      </aside>
      )}

      <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
        {/* Top bar (19.3) */}
        {!rail && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', height: '52px', padding: '0 24px', borderBottom: `1px solid ${HMS.border}`, background: T.surface, flexShrink: 0, position: 'sticky', top: 0, zIndex: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: T['text-muted'], minWidth: 0, whiteSpace: 'nowrap' }}>
            <span>{brand?.name || ''}</span>
            <span style={{ color: T['text-disabled'] }}>/</span>
            <span>{crumb}</span>
            <span style={{ color: T['text-disabled'] }}>/</span>
            <span style={{ color: HMS.text, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{currentLabel}</span>
            {crumbChip}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
            <div className="hms-topchips" style={{ display: 'flex', alignItems: 'center', gap: v2 ? '6px' : '10px' }}>{statusChips}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', height: T['control-h'], padding: '0 12px', border: `1px solid ${HMS.border}`, borderRadius: T['r-md'], fontSize: '13px', color: T['text-strong'], whiteSpace: 'nowrap' }}>
              <Calendar size={16} color={HMS.textSecondary} />
              {v2 ? '' : 'Today · '}{now.toLocaleDateString('en-GB', v2 ? { day: '2-digit', month: 'short' } : { day: '2-digit', month: 'short', year: 'numeric' })} · {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
            </div>
            <button
              type="button"
              onClick={() => setIsShortcutsOpen(true)}
              aria-keyshortcuts="?"
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts (?)"
              style={{ display: 'flex', alignItems: 'center', gap: '8px', height: T['control-h'], padding: '0 12px', border: `1px solid ${HMS.border}`, borderRadius: T['r-md'], background: T.surface, fontSize: '13px', fontWeight: 500, color: T['text-strong'], cursor: 'pointer', whiteSpace: 'nowrap' }}
            >
              <span className="hms-kbd">?</span>
              {!v2 && 'Shortcuts'}
            </button>

            <div style={{ width: '1px', height: '20px', background: HMS.border, margin: '0 2px' }} />

            <div style={{ position: 'relative' }} ref={profileMenuRef}>
              <button
                ref={profileButtonRef}
                type="button"
                onClick={() => setIsProfileOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={isProfileOpen}
                aria-keyshortcuts="Alt+P"
                title="Account (Alt+P)"
                style={{ display: 'flex', alignItems: 'center', gap: '10px', height: '44px', padding: '0 12px 0 6px', background: isProfileOpen ? T['surface-hover'] : T.surface, border: '1px solid var(--border-card)', borderRadius: T['r-md'], cursor: 'pointer' }}
              >
                <span style={{ width: '32px', height: '32px', borderRadius: '50%', background: HMS.primaryTint, color: HMS.primary, border: `1.5px solid ${HMS.primaryBorder}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', fontWeight: 700, flexShrink: 0 }}>{initials}</span>
                <span style={{ display: 'flex', flexDirection: 'column', textAlign: 'left', lineHeight: 1.25 }}>
                  <span style={{ fontSize: '14px', fontWeight: 600, color: T.text, maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayName}</span>
                  <span style={{ fontSize: '12px', color: T['text-muted'], whiteSpace: 'nowrap' }}>{roleLabel}</span>
                </span>
                <ChevronDown size={16} className="hms-chev" style={{ color: T['text-muted'], transform: isProfileOpen ? 'rotate(180deg)' : 'none' }} />
              </button>

              {isProfileOpen && profilePanel({ top: 'calc(100% + 6px)', right: 0 })}
            </div>
          </div>
        </div>
        )}

        {brand?.setupMode && (
          <div role="status" style={{ padding: v2 ? '6px 24px' : '8px 24px', background: T['st-waiting-bg'], borderBottom: '1px solid var(--st-waiting-border)', color: T['st-waiting-text'], fontSize: v2 ? '12px' : '13px', fontWeight: 600 }}>
            Setup mode: not for real patients. The Hospital Admin goes live from Onboarding progress once the checklist is complete.
          </div>
        )}

        <HmsServerNotice />

        <HmsShellSlotsContext.Provider value={{ statusChips: rail ? statusChips : null }}>
          <div style={{ padding: rail ? '20px 24px' : '24px', display: 'flex', flexDirection: 'column', gap: rail ? '16px' : '24px' }}>{children}</div>
        </HmsShellSlotsContext.Provider>
      </main>

      {isShortcutsOpen && (
        <div
          className="hms-backdrop"
          onClick={() => setIsShortcutsOpen(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setIsShortcutsOpen(false);
          }}
          style={{ position: 'fixed', inset: 0, background: T.overlay, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}
        >
          <div role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={(e) => e.stopPropagation()} style={{ background: T.surface, borderRadius: T['r-lg'], width: '540px', maxWidth: '92%', maxHeight: '86vh', overflowY: 'auto', padding: '24px', boxShadow: T['sh-dialog'] }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '20px', fontWeight: 600, color: HMS.text, margin: 0 }}>Keyboard shortcuts</h3>
              <button type="button" autoFocus onClick={() => setIsShortcutsOpen(false)} aria-label="Close (Esc)" style={{ background: 'none', border: 'none', cursor: 'pointer', color: HMS.textSecondary, padding: '4px', display: 'flex' }}>
                <X size={20} />
              </button>
            </div>
            {(
              [
                [`Alt+1 … ${navShortcut(Math.min(navOrder.length, 10) - 1)}`, `Open a sidebar section (${navGroups[0]?.items[0]?.label || 'first'} … ${navGroups.flatMap((g) => g.items).slice(0, 10).slice(-1)[0]?.label || 'last'})`],
                ['/', 'Search the current list'],
                ['↑ ↓  ·  PageUp PageDown  ·  Home End', 'Move through the list'],
                ['Enter', 'Run the main action for the selected row, or open its details'],
                ['Esc', 'Clear search · close dialogs and menus'],
                ...shortcutHelp,
                ['Alt+P', 'Account menu'],
                ['?', 'Show this list'],
              ] as [string, string][]
            ).map(([k, d]) => (
              <div key={k + d} style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', padding: '10px 0', borderBottom: '1px solid var(--st-neutral-bg)', fontSize: '14px' }}>
                <span style={{ color: T['text-strong'] }}>{d}</span>
                <span className="hms-kbd" style={{ fontSize: '12px', alignSelf: 'center' }}>{k}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <MyProfileModal
        isOpen={isMyProfileOpen}
        onClose={() => setIsMyProfileOpen(false)}
        user={user}
        role={(role || RoleType.DEPARTMENT_ADMIN) as RoleType}
        displayName={displayName}
        designation={designation}
        initials={initials}
        onChangePasswordClick={() => {
          setIsMyProfileOpen(false);
          setIsChangePasswordOpen(true);
        }}
      />
      <ChangePasswordModal isOpen={isChangePasswordOpen} onClose={() => setIsChangePasswordOpen(false)} />
    </div>
  );
};
