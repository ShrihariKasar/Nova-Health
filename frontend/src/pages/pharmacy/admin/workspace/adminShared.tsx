// Pharmacy · admin · shared helpers (split from PharmacyAdminWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Store, X } from 'lucide-react';
import { adminTabOn } from './adminRules';
import { PharmacyStaffMember, PharmacyDutyShift, PharmacyThroughputPoint, PharmacyInventoryHealthException, PharmacyControlledDrugMonitorItem, PharmacySupplierPerformance, PharmacyGovernanceAuditEntry, PharmacyGovernancePolicy, PharmacyAdminReport } from '../../../../services/pharmacyAdminService';
// Default static fallback data faithfully reflecting the mockup specifications
export const DEFAULT_STAFF: PharmacyStaffMember[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

export const DEFAULT_SHIFTS: PharmacyDutyShift[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

export const DEFAULT_POINTS: PharmacyThroughputPoint[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

export const DEFAULT_INVH: PharmacyInventoryHealthException[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

export const DEFAULT_CDM: PharmacyControlledDrugMonitorItem[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

export const DEFAULT_SUPS: PharmacySupplierPerformance[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

export const DEFAULT_AUDIT: PharmacyGovernanceAuditEntry[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

export const DEFAULT_SETTINGS: PharmacyGovernancePolicy[] = [
  { key: 'ovReason', name: 'Allergy override requires reason', scope: 'OPD · IPD', value: true, by: '—', description: 'Pharmacist must log a detailed clinical justification; prescriber is alerted' },
  { key: 'fullPay', name: 'Full payment before OPD dispense', scope: 'OPD', value: false, by: '—', description: 'When off, partial balances are linked to patient running account' },
  { key: 'cdWit', name: 'Controlled drug witness required', scope: 'OPD · IPD · Store', value: true, by: '—', description: 'Eligible peer pharmacist countersigns every Schedule X / H1 movement' },
  { key: 'wardSig', name: 'Ward handover signature', scope: 'IPD', value: true, by: '—', description: 'Receiving staff nurse verifies and signs the ward dispatch slip' },
  { key: 'otcDisc', name: 'OTC discount limit', scope: 'OTC', value: '10%', by: '—', description: 'Maximum discretionary line discount allowable at the counter' },
  { key: 'expWin', name: 'Expiry alert window', scope: 'Store', value: '90 days', by: '—', description: 'Batches with expiry inside this window are flagged for priority issue' }
];

export const DEFAULT_REPORTS: PharmacyAdminReport[] = [];   // client branch: North Hospital demo data removed (a client starts empty)

// Sidebar active state shared with the Clinical Pharmacist and Inventory Manager workspaces
export const SIDEBAR_TOKENS = {
  activeBg: '#eff6ff',
  activeBorder: '#bfdbfe',
  activeColor: '#1d4ed8',
  activeIconColor: '#2563eb',
  activeShadow: '0 1px 3px rgba(37, 99, 235, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04)',
};

export const PANEL: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid #e5e7eb',
  borderRadius: '12px',
  boxShadow: '0 1px 2px rgba(0,0,0,0.02)',
  minWidth: 0,
};

export const KPI_CARD: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid #e5e7eb',
  borderRadius: '12px',
  padding: '18px 20px',
  cursor: 'pointer',
  minHeight: '120px',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
  transition: 'all 0.15s ease',
  minWidth: 0,
};

export const kpiBadge = (tone: 'gray' | 'green' | 'amber' | 'red' | 'blue'): React.CSSProperties => {
  const c = {
    gray: ['#f3f4f6', '#374151', '#e5e7eb'],
    green: ['#f0fdf4', '#16a34a', '#bbf7d0'],
    amber: ['#fffbeb', '#b45309', '#fde68a'],
    red: ['#fef2f2', '#dc2626', '#fecaca'],
    blue: ['#eff6ff', '#1d4ed8', '#bfdbfe'],
  }[tone];
  return { fontSize: '12px', fontWeight: 600, borderRadius: '6px', padding: '2px 8px', background: c[0], color: c[1], border: `1px solid ${c[2]}`, whiteSpace: 'nowrap' };
};

// Design bible: Inter everywhere (buttons and inputs do not inherit it by default), visible keyboard focus
export const FOCUS_CSS = `
.pa-root, .pa-root button, .pa-root input, .pa-root select, .pa-root textarea { font-family: 'Inter', sans-serif; }
.pa-focus:focus-visible, .pa-root button:focus-visible, .pa-root [role="button"]:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
.pa-row:focus-visible { outline: 2px solid #2563eb; outline-offset: -2px; }
.pa-kbd { font-size: 11px; font-weight: 600; line-height: 1; padding: 3px 5px; border-radius: 4px; border: 1px solid #e2e8f0; background: #f8fafc; color: #64748b; white-space: nowrap; }
@keyframes pa-fade-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
@keyframes pa-pop { from { opacity: 0; transform: scale(0.98) translateY(-2px); } to { opacity: 1; transform: none; } }
@keyframes pa-backdrop { from { opacity: 0; } to { opacity: 1; } }
@keyframes pa-grow { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes pa-shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
.pa-fade-in { animation: pa-fade-in 160ms ease-out both; }
.pa-pop { animation: pa-pop 150ms ease-out both; transform-origin: top right; }
.pa-backdrop { animation: pa-backdrop 150ms ease-out both; }
.pa-bar { transform-origin: left center; animation: pa-grow 500ms ease-out both; transition: width 300ms ease-out; }
.pa-kpi { transition: transform 150ms ease-out, box-shadow 150ms ease-out, border-color 150ms ease-out; }
.pa-kpi:hover, .pa-kpi:focus-visible { transform: translateY(-1px); box-shadow: 0 6px 16px -6px rgba(15, 23, 42, 0.14); border-color: #bfdbfe; }
.pa-chev { transition: transform 150ms ease-out; }
.pa-row { transition: background-color 120ms ease-out, border-left-color 120ms ease-out; }
.pa-skel { display: inline-block; border-radius: 6px; background: linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 37%, #f1f5f9 63%); background-size: 400% 100%; animation: pa-shimmer 1.4s ease infinite; }
@media (prefers-reduced-motion: reduce) {
  .pa-root *, .pa-root *::before, .pa-root *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; }
  .pa-kpi:hover, .pa-kpi:focus-visible { transform: none; }
}
`;

// Alt+1 … Alt+0 open the sidebar sections in this order (pages with no server list yet are left out, P4)
export const NAV_ORDER = ['overview', 'staff', 'schedule', 'ops', 'inv', 'cd', 'supp', 'audit', 'settings', 'reports'].filter(adminTabOn);
export const navShortcut = (key: string) => {
  const i = NAV_ORDER.indexOf(key);
  return i < 0 ? '' : `Alt+${i === 9 ? 0 : i + 1}`;
};
export const domId = (key: string) => `pa-row-${key.replace(/[^A-Za-z0-9_-]/g, '_')}`;
export const invKey = (item: { id?: string }, idx: number) => item.id || `inv-${idx}`;

export type MDRow = {
  key: string;
  title: string;
  badge: React.ReactNode;
  sub: React.ReactNode;
  metaLeft?: React.ReactNode;
  metaRight?: React.ReactNode;
  // Completion bar; hidden once the target is reached
  progress?: { pct: number; doneLabel: string };
};
