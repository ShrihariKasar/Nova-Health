// Billing desks as named tabs above every billing page in the new look (docs/HEALTHRAY_GAP.md section 17). Switching desk
// is a separate, worded control, so the left rail only ever shows the pages of the desk you are on.
import React from 'react';
import { Banknote, Briefcase, Hospital, UserCheck } from 'lucide-react';
import { moduleOn } from '../../components/onboarding/useHospitalBrand';
import { T } from '../../styles/tokens';
import { desksFor, type BillingDesk } from './billRules';

const ICON = { 'desk:cashier': Banknote, 'desk:supervisor': UserCheck, 'desk:admin': Briefcase, 'desk:ipd': Hospital } as const;

export const BillingDeskTabs: React.FC<{ current: BillingDesk['key']; role: unknown; onOpen: (desk: BillingDesk) => void }> = ({ current, role, onOpen }) => {
  const desks = desksFor(String(role || '')).filter((d) => d.key !== 'desk:ipd' || moduleOn('IPD'));
  if (desks.length < 2) return null;
  return (
    <nav aria-label="Billing desks" style={{ display: 'flex', alignItems: 'center', gap: '4px', alignSelf: 'flex-start', maxWidth: '100%', overflowX: 'auto', padding: '4px', background: T['surface-subtle'], border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'] }}>
      {desks.map((d) => {
        const on = d.key === current;
        const Icon = ICON[d.key];
        return (
          <button key={d.key} type="button" aria-current={on ? 'page' : undefined} onClick={() => !on && onOpen(d)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', height: '36px', padding: '0 14px', whiteSpace: 'nowrap', cursor: on ? 'default' : 'pointer', borderRadius: T['r-md'], fontSize: T['fs-md'], fontWeight: on ? 700 : 600,
              border: `1px solid ${on ? T['border-card'] : 'transparent'}`, background: on ? T.surface : 'transparent', color: on ? T['primary-strong'] : T['text-secondary'], boxShadow: on ? T['sh-1'] : 'none' }}>
            <Icon size={16} aria-hidden="true" />
            {d.label}
          </button>
        );
      })}
    </nav>
  );
};
