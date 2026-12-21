// Pharmacy · IPD ward supply · shared helpers (split from IPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import { ClipboardList, PackageOpen, CheckCircle2, Siren, RotateCcw, Clock, Pill } from 'lucide-react';
// Priority Colors
export const PRIO_STYLES: Record<string, { bg: string; fg: string; bd: string }> = {
  STAT: { bg: '#fef2f2', fg: '#dc2626', bd: '#fecaca' },
  URGENT: { bg: '#fffbeb', fg: '#b45309', bd: '#fde68a' },
  ROUTINE: { bg: '#f9fafb', fg: '#374151', bd: '#e5e7eb' },
  DISCHARGE: { bg: '#f9fafb', fg: '#374151', bd: '#e5e7eb' },
};

// Status Colors
export const BADGE_STYLES: Record<string, { bg: string; fg: string; bd: string }> = {
  gray: { bg: '#f9fafb', fg: '#374151', bd: '#e5e7eb' },
  blue: { bg: '#eff6ff', fg: '#1d4ed8', bd: '#bfdbfe' },
  amber: { bg: '#fffbeb', fg: '#b45309', bd: '#fde68a' },
  red: { bg: '#fef2f2', fg: '#dc2626', bd: '#fecaca' },
  green: { bg: '#f0fdf4', fg: '#15803d', bd: '#bbf7d0' },
  sky: { bg: '#f0f9ff', fg: '#0369a1', bd: '#bae6fd' },
  dark: { bg: '#111827', fg: '#ffffff', bd: '#111827' },
};

// 5 Operational Workflow Steps (Requirement 2)
export const OPERATIONAL_STEPS = [
  { step: 1, key: 'REVIEW', label: 'Review', desc: 'Clinical & MAR checks' },
  { step: 2, key: 'ALLOCATE', label: 'Allocate Stock', desc: 'FEFO stock & quantities' },
  { step: 3, key: 'ISSUE', label: 'Issue Medicines', desc: 'Pick, label & pack' },
  { step: 4, key: 'HANDOVER', label: 'Ward Handover', desc: 'Nurse sign-off & custody' },
  { step: 5, key: 'COMPLETE', label: 'Complete', desc: 'Ledger charge & bedside MAR' },
];

// Pending Issue Statuses (Requirement 6)
export const PENDING_STATUS_FILTERS = [
  'All Pending',
  'Reviewing',
  'Allocated',
  'Awaiting Pickup',
  'Issued',
  'Partially Issued',
] as const;

export const PENDING_STATUS_STYLES: Record<string, { bg: string; fg: string; bd: string }> = {
  Reviewing: { bg: '#eff6ff', fg: '#1d4ed8', bd: '#bfdbfe' },
  Allocated: { bg: '#f5f3ff', fg: '#6d28d9', bd: '#ddd6fe' },
  'Awaiting Pickup': { bg: '#fffbeb', fg: '#b45309', bd: '#fde68a' },
  'Partially Issued': { bg: '#fff7ed', fg: '#c2410c', bd: '#fed7aa' },
  Issued: { bg: '#f0fdf4', fg: '#15803d', bd: '#bbf7d0' },
};

// Ward Return Classifications (Requirement 7)
export const WARD_RETURN_CLASSIFICATIONS = [
  'All returns',
  'Patient Discharged',
  'Medication Stopped',
  'Unused',
  'Expired',
  'Damaged',
] as const;

export const RETURN_CLASS_STYLES: Record<string, { bg: string; fg: string; bd: string }> = {
  'Patient Discharged': { bg: '#eff6ff', fg: '#1d4ed8', bd: '#bfdbfe' },
  'Medication Stopped': { bg: '#fffbeb', fg: '#b45309', bd: '#fde68a' },
  Unused: { bg: '#f0fdf4', fg: '#15803d', bd: '#bbf7d0' },
  Expired: { bg: '#fef2f2', fg: '#dc2626', bd: '#fecaca' },
  Damaged: { bg: '#fdf2f8', fg: '#be185d', bd: '#fbcfe8' },
};

export const getPillStyle = (active: boolean) => ({
  height: '32px',
  padding: '0 12px',
  borderRadius: '9999px',
  fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  fontSize: '13px',
  fontWeight: (active ? 600 : 500) as number,
  letterSpacing: '-0.01em',
  cursor: 'pointer',
  whiteSpace: 'nowrap' as const,
  background: active ? '#2563eb' : '#ffffff',
  color: active ? '#ffffff' : '#4b5563',
  border: active ? '1px solid #2563eb' : '1px solid #e5e7eb',
  boxShadow: active ? '0 1px 2px rgba(37,99,235,0.2)' : 'none',
  outline: 'none',
  transition: 'all 0.15s ease',
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  flexShrink: 0,
});

// MAR Badges (Requirement 5)
export const MAR_STATUS_STYLES: Record<string, { bg: string; fg: string; bd: string; icon: any }> = {
  'Awaiting Supply': { bg: '#fffbeb', fg: '#b45309', bd: '#fde68a', icon: Clock },
  'Ready To Administer': { bg: '#f0f9ff', fg: '#0369a1', bd: '#bae6fd', icon: Pill },
  Administered: { bg: '#f0fdf4', fg: '#15803d', bd: '#bbf7d0', icon: CheckCircle2 },
};

export const TABS: Record<string, { title: string; subtitle: string; icon: any }> = {
  requests: {
    title: 'Ward requests',
    subtitle: 'New and in-review medication requests from wards',
    icon: ClipboardList,
  },
  pending: {
    title: 'Pending issues',
    subtitle: 'Allocated, being issued or awaiting stock',
    icon: PackageOpen,
  },
  issued: {
    title: 'Issued today',
    subtitle: 'Handed over to wards · MAR shows Issued',
    icon: CheckCircle2,
  },
  emergency: {
    title: 'Emergency requests',
    subtitle: 'STAT requests · target issue within 15 minutes',
    icon: Siren,
  },
  returns: {
    title: 'Ward returns',
    subtitle: 'Unused and discharge returns · credit back to the admission ledger',
    icon: RotateCcw,
  },
};

export interface IPDPharmacistWorkspaceProps {
  isEmbedded?: boolean;
  activeSubTab?: 'requests' | 'pending' | 'issued' | 'emergency' | 'returns';
  onSubTabChange?: (tab: string) => void;
  hideSidebar?: boolean;
  hideHeader?: boolean;
  triggerCallNext?: number;
}
