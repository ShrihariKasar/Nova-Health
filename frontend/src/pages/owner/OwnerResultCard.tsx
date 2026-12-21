// The owner's "is set up" result (client onboarding Phase 3a): what to send the new Hospital Admin — the sign-in link,
// the hospital code, their email and the one-time password (shown only now). Moved unchanged out of OwnerOnboardPage so
// the direct form and an approved request (OwnerRequestsPanel; docs/HEALTHRAY_GAP.md section 27) show the same thing.
import React, { useState } from 'react';
import { ArrowRight, Check, Copy } from 'lucide-react';
import { HMS, HmsBadge, HmsButton, HmsNotice } from '../../components/hms';
import { HospitalMark } from '../../components/onboarding/HospitalMark';
import type { OwnerResult } from '../../services/onboardingService';
import { BOX, HEAD } from './ownerStyles';

export const OwnerResultCard: React.FC<{ result: OwnerResult }> = ({ result }) => {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/login`;
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <HospitalMark name={result.hospital.name} size={40} />
        <div>
          <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>{result.hospital.name} is set up</h1>
          <p style={{ fontSize: '13px', color: HMS.textSecondary, margin: '2px 0 0' }}>{result.plan} plan · {result.modules.length} modules on</p>
        </div>
      </div>
      <div style={BOX}>
        <div style={HEAD}>Send this to the Hospital Admin</div>
        <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '14px' }}>
          <div><span style={{ color: HMS.textSecondary }}>Link </span><strong>{link}</strong></div>
          {result.hospitalCode && <div><span style={{ color: HMS.textSecondary }}>Hospital code </span><strong>{result.hospitalCode}</strong></div>}
          <div><span style={{ color: HMS.textSecondary }}>Email </span><strong>{result.admin.email}</strong></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span style={{ color: HMS.textSecondary }}>One-time password</span>
            <code style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '16px', fontWeight: 700, padding: '6px 10px', borderRadius: '8px', background: HMS.subtle, border: `1px solid ${HMS.border}` }}>{result.admin.oneTimePassword}</code>
            <HmsButton size="sm" icon={copied ? Check : Copy} onClick={() => navigator.clipboard?.writeText(`${link}\n${result.hospitalCode ? `Hospital code: ${result.hospitalCode}\n` : ''}${result.admin.email}\n${result.admin.oneTimePassword}`).then(() => setCopied(true)).catch(() => undefined)}>
              {copied ? 'Copied' : 'Copy all'}
            </HmsButton>
          </div>
        </div>
      </div>
      <HmsNotice tone="amber">The password is shown only now. The admin sets their own at first sign-in, then fills in the rest of the hospital's details. (Email verification by code replaces this password in the last phase.)</HmsNotice>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        {result.modules.map((m) => <HmsBadge key={m.key} tone={result.addedForANeed.some((a) => a.key === m.key) ? 'amber' : 'blue'}>{m.name}</HmsBadge>)}
      </div>
      <HmsButton variant="primary" icon={ArrowRight} onClick={() => window.location.assign('/login')}>Go to the sign-in page</HmsButton>
    </>
  );
};

export default OwnerResultCard;
