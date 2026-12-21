// The 5-level triage scale's colours (shared by the board and the mass-casualty list).
import type { TriageCategory } from '../../services/emergencyService';

export const TRIAGE: Record<TriageCategory, { label: string; short: string; color: string; bg: string }> = {
  IMMEDIATE: { label: 'Immediate', short: 'RED', color: '#dc2626', bg: '#fef2f2' },
  VERY_URGENT: { label: 'Very urgent', short: 'ORANGE', color: '#ea580c', bg: '#fff7ed' },
  URGENT: { label: 'Urgent', short: 'YELLOW', color: '#ca8a04', bg: '#fefce8' },
  STANDARD: { label: 'Standard', short: 'GREEN', color: '#16a34a', bg: '#f0fdf4' },
  NON_URGENT: { label: 'Non-urgent', short: 'BLUE', color: '#2563eb', bg: '#eff6ff' },
};
export const TRIAGE_ORDER: TriageCategory[] = ['IMMEDIATE', 'VERY_URGENT', 'URGENT', 'STANDARD', 'NON_URGENT'];
