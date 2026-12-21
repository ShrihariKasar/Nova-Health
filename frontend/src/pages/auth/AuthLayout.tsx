// The frame of the pages people see before signing in (docs/HEALTHRAY_GAP.md section 27, plan Task 2): a brand panel on
// the left and the form card on the right. Shown to everyone, not behind the new-look switch. The brand panel uses our
// own words (BRAND in ./authRules.ts) and decorative icons; no third-party wording, art or badges. Under 960px wide the
// panel becomes a thin strip with the name only, and the card takes the full width. Colours from the design tokens only.
import React from 'react';
import { BedDouble, FlaskConical, Receipt, Stethoscope } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { HospitalMark } from '../../components/onboarding/HospitalMark';
import { BRAND } from './authRules';
import './auth.css';

const ICONS: LucideIcon[] = [Stethoscope, BedDouble, FlaskConical, Receipt];
const FOOT = 'For hospital staff only. Every sign-in is recorded in the audit trail.';

export const AuthLayout: React.FC<{ hospitalName?: string; logoUrl?: string; children: React.ReactNode }> = ({ hospitalName, logoUrl, children }) => (
  <div className="hms-root hms-motion hms-signin hms-auth">
    <section className="hms-auth-brand" aria-label="About this system">
      <div className="hms-auth-name">
        <span className="hms-auth-mark"><HospitalMark name={hospitalName} logoUrl={logoUrl} size={32} /></span>
        <span style={{ minWidth: 0 }}>
          <span className="hms-auth-title">{hospitalName || BRAND.title}</span>
          {hospitalName && <span className="hms-auth-sub">{BRAND.title}</span>}
        </span>
      </div>
      <div className="hms-auth-pitch">
        <p className="hms-auth-promise">{BRAND.promise}</p>
        <ul className="hms-auth-points">
          {BRAND.points.map((point, i) => {
            const Icon = ICONS[i % ICONS.length];
            return (
              <li key={point}>
                <span className="hms-auth-icon" aria-hidden="true"><Icon size={18} /></span>
                {point}
              </li>
            );
          })}
        </ul>
      </div>
      <p className="hms-auth-foot">{FOOT}</p>
    </section>
    <main className="hms-auth-main">
      {children}
      <p className="hms-auth-foot-narrow">{FOOT}</p>
    </main>
  </div>
);

export default AuthLayout;
