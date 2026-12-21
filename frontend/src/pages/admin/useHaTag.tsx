// Hospital Admin · new look (docs/HEALTHRAY_GAP.md section 25, phase HA3): a status word on the Hospital Admin pages.
// Old look: the old capital-letter badge, unchanged. New look: a sentence-case pill ("FOR YOU" → "For you"), words from
// haTag (./haRules.ts).
import React from 'react';
import { HmsBadge, HmsStatusPill } from '../../components/hms';
import type { HmsTone } from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { haTag } from './haRules';

export const useHaTag = () => {
  const v2 = useUiPrefs().theme === 'v2';
  const tag = (tone: HmsTone, text: string): React.ReactNode =>
    v2 ? <HmsStatusPill {...haTag(tone, text)} /> : <HmsBadge tone={tone}>{text}</HmsBadge>;
  return { v2, tag };
};
