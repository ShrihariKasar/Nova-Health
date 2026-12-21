// Status badge for the Accounts Executive views.
import React from 'react';
import { HmsBadge, HmsStatusPill } from '../../../components/hms';
import type { HmsTone } from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { accTag, accValue, voucherPill } from '../accRules';
import type { VoucherKind } from '../accRules';
import { statusLabel, statusTone } from './executiveHelpers';

export const StatusBadge: React.FC<{ status?: string }> = ({ status }) => <HmsBadge tone={statusTone(status)}>{statusLabel(status)}</HmsBadge>;

/** Executive pages (section 23, A3): the old badge in the old look; in the new look a sentence-case pill (a voucher's own
 *  pill for journals, vendor bills and expenses). */
export const AccStatus: React.FC<{ status?: string; kind?: VoucherKind }> = ({ status, kind }) => {
  const v2 = useUiPrefs().theme === 'v2';
  if (!v2) return <StatusBadge status={status} />;
  const p = kind && status ? voucherPill(kind, status) : accTag(statusTone(status), statusLabel(status));
  return <HmsStatusPill state={p.state} label={p.label} />;
};

/** A word badge (90+ DAYS, VALIDATED, 2 RISK FLAGS …): unchanged in the old look, a sentence-case pill in the new look.
 *  `value`: the badge holds an amount, a period or a name ("₹ 288 Cr revenue", "Nov vs Oct"), kept as sent. */
export const AccTag: React.FC<{ tone: HmsTone; value?: boolean; children: string }> = ({ tone, value, children }) => {
  const v2 = useUiPrefs().theme === 'v2';
  if (!v2) return <HmsBadge tone={tone}>{children}</HmsBadge>;
  const p = value ? accValue(tone, children) : accTag(tone, children);
  return <HmsStatusPill state={p.state} label={p.label} />;
};
