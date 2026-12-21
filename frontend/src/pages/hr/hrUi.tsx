// HR · new look (docs/HEALTHRAY_GAP.md section 24, phase H3): one status tag for both looks. Old look: the same
// HmsBadge as before (same words). New look: a sentence-case status pill (rules in ./hrRules.ts hrTag).
import React from 'react';
import { HmsBadge, HmsStatusPill } from '../../components/hms';
import type { HmsTone } from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { hrTag } from './hrRules';

export const HrTag: React.FC<{ tone: HmsTone; children: string }> = ({ tone, children }) => {
  const v2 = useUiPrefs().theme === 'v2';
  if (!v2) return <HmsBadge tone={tone}>{children}</HmsBadge>;
  const p = hrTag(tone, children);
  return <HmsStatusPill state={p.state} label={p.label} />;
};
