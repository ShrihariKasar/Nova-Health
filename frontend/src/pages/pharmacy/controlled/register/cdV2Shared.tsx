// Pharmacy · controlled-drug register · small pieces shared by the new-look files (docs/HEALTHRAY_GAP.md section 21, phase P6).
import React from 'react';
import { HmsBadge } from '../../../../components/hms';
import type { HmsTone } from '../../../../components/hms';
import { T } from '../../../../styles/tokens';
import { cdScheduleLabel } from '../../pharmacist/pharmacyRules';

/** List + panel: the list gets the larger share here (its tables have four columns; the panel is label / value rows). */
export const CD_SPLIT: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1.35fr) minmax(440px, 1fr)', gap: '16px', alignItems: 'start', width: '100%', minWidth: 0 };
export const CD_MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
export const cdWhen = (iso?: string | null) => {
  const d = new Date(iso || '');
  return Number.isNaN(d.getTime()) ? iso || '' : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
/** Schedule X dark, Schedule H1 blue, anything else grey. */
export const ScheduleBadge: React.FC<{ schedule?: string | null }> = ({ schedule }) => {
  const label = cdScheduleLabel(schedule);
  const tone: HmsTone = label === 'Schedule X' ? 'dark' : label === 'Schedule H1' ? 'blue' : 'gray';
  return <HmsBadge tone={tone}>{label}</HmsBadge>;
};
export const twoLines = (top: React.ReactNode, bottom: React.ReactNode, title?: string) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
    <span title={title} style={{ color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{top}</span>
    <span style={{ fontSize: '12px', color: T['text-secondary'], overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{bottom}</span>
  </div>
);
