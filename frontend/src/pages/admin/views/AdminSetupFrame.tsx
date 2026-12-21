// Wraps an existing Hospital setup section and says plainly where its data is kept (HMS bible 19.9: never let
// browser-only or demo data look like live server data).
import React from 'react';
import { HmsNotice } from '../../../components/hms';

const NOTE: Record<'browser' | 'mixed' | 'demo', string> = {
  browser: 'Kept in this browser only, not on the server yet: other computers and staff logins do not see these changes.',
  mixed: 'Beds are saved on the server. Buildings, floors, wards and rooms are kept in this browser only for now.',
  demo: 'Demo settings: shown for planning, not saved to the server, and they reset when the page reloads.',
};

export const AdminSetupFrame: React.FC<{ storage: 'server' | 'browser' | 'mixed' | 'demo'; staff?: boolean; children: React.ReactNode }> = ({
  storage,
  staff,
  children,
}) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
    {storage !== 'server' && (
      <HmsNotice tone="amber">
        {NOTE[storage]}
        {staff && ' Staff added here are not login accounts; real logins are managed in Staff & logins.'}
      </HmsNotice>
    )}
    {children}
  </div>
);
