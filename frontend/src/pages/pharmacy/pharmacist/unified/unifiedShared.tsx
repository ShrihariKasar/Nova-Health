// Pharmacy · pharmacist workspace (OPD counter + IPD ward supply) · shared helpers (split from UnifiedPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Pill, BedDouble, Receipt, CheckCircle2, RotateCcw, Search, Layers, Siren, Lock, Package } from 'lucide-react';
// Reusable Pharmacy Sidebar Tokens (HMS Design Bible aligned)
export const SIDEBAR_TOKENS = {
  activeBg: '#eff6ff',
  activeBorder: '#bfdbfe',
  activeColor: '#1d4ed8',
  activeIconColor: '#2563eb',
  activeShadow: '0 1px 3px rgba(37, 99, 235, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04)',
};

export interface NavItem {
  key: string;
  label: string;
  icon: React.ComponentType<{ size?: number; color?: string; style?: React.CSSProperties }>;
  subTab: string;
  badge?: string;
  isEmergency?: boolean;
}

export interface NavGroup {
  label: string;
  icon: React.ComponentType<{ size?: number; color?: string; style?: React.CSSProperties }>;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'OPD COUNTER DISPENSING',
    icon: Pill,
    items: [
      { key: 'opd-queue', label: 'Prescription Queue', icon: Pill, subTab: 'queue' },
      { key: 'opd-otc', label: 'OTC Direct Sales', icon: Receipt, subTab: 'otc' },
      { key: 'opd-done', label: 'Completed Today', icon: CheckCircle2, subTab: 'done' },
      { key: 'opd-returns', label: 'Returns & Refunds', icon: RotateCcw, subTab: 'returns' },
      { key: 'opd-stock', label: 'Counter Stock Lookup', icon: Search, subTab: 'stock' },
    ],
  },
  {
    label: 'IPD WARD MEDICATION SUPPLY',
    icon: BedDouble,
    items: [
      { key: 'ipd-requests', label: 'Ward Indent Requests', icon: BedDouble, subTab: 'requests' },
      { key: 'ipd-pending', label: 'Pending Allocation / Issues', icon: Layers, subTab: 'pending' },
      { key: 'ipd-issued', label: 'Issued to Wards Today', icon: CheckCircle2, subTab: 'issued' },
      { key: 'ipd-emergency', label: 'Emergency / STAT Requests', icon: Siren, subTab: 'emergency', isEmergency: true },
      { key: 'ipd-returns', label: 'Ward Returns', icon: RotateCcw, subTab: 'returns' },
      // 24 Nov 2026: no Discharge Clearance here (Pharmacy does not approve discharges; pending returns are warnings)
    ],
  },
  {
    label: 'PHARMACY STOCK',
    icon: Package,
    items: [
      { key: 'stock-dept', label: 'Pharmacy stock & requests', icon: Package, subTab: 'stock' },
      { key: 'dept-requisitions', label: 'Requisitions', icon: Package, subTab: 'requisitions' },
    ],
  },
  {
    label: 'COMPLIANCE & DRUGS',
    icon: Lock,
    items: [
      { key: 'controlled-drugs', label: 'Controlled Drugs Vault & Register', icon: Lock, subTab: 'cd', badge: 'Sch. X' },
    ],
  },
];

export interface UnifiedPharmacistWorkspaceProps {
  defaultModule?: string;
}
