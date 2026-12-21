// Pages a signed-in person can land on outside any department (old look task 3, 18 Dec 2026). They used to sit inside
// the old-look frame and its sidebar; now each is a plain full page in the new look, so they carry their own way
// out: back to the person's workspace, or sign out.
import React from 'react';
import { Link } from 'react-router-dom';
import { LogOut, ShieldAlert, Smartphone } from 'lucide-react';
import { T } from '../../styles/tokens';
import { HMS } from '../../components/hms';

const LINK: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', height: T['control-h'],
  padding: `0 ${T['sp-4']}`, borderRadius: T['r-control'], fontWeight: 600, textDecoration: 'none', fontSize: T['fs-md'],
};

const NoticeFrame: React.FC<{ icon: React.ReactNode; title: string; children: React.ReactNode; actions: React.ReactNode }> = ({ icon, title, children, actions }) => (
  <main className="hms-root" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: T['sp-6'], background: T.page, fontFamily: T['font-ui'], color: T.text }}>
    <section aria-labelledby="notice-title" style={{ width: '100%', maxWidth: '480px', background: T.surface, border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], boxShadow: T['sh-1'], padding: T['sp-6'], textAlign: 'center' }}>
      <div aria-hidden="true" style={{ display: 'inline-flex', marginBottom: T['sp-3'] }}>{icon}</div>
      <h1 id="notice-title" style={{ margin: 0, fontSize: T['fs-xl'], fontWeight: 700, color: T['text-strong'] }}>{title}</h1>
      <p style={{ margin: `${T['sp-2']} 0 ${T['sp-5']}`, color: T['text-secondary'], lineHeight: 1.5 }}>{children}</p>
      <div style={{ display: 'flex', gap: T['sp-3'], justifyContent: 'center', flexWrap: 'wrap' }}>{actions}</div>
    </section>
  </main>
);

const actions = (
  <>
    {/* a link, never an automatic redirect: if home is refused too, a redirect here would loop forever */}
    <Link to="/" style={{ ...LINK, background: HMS.primary, color: T['on-primary'] }}>Back to my workspace</Link>
    <Link to="/logout" style={{ ...LINK, background: T.surface, color: T.text, border: `1px solid ${T['border-field']}` }}>
      <LogOut size={16} aria-hidden="true" />Sign out
    </Link>
  </>
);

/** /unauthorized: the person's role may not open the page they asked for. */
export const AccessRestrictedPage: React.FC = () => (
  <NoticeFrame icon={<ShieldAlert size={40} color={T['st-blocked-text']} />} title="Access restricted" actions={actions}>
    Your role does not have permission to open this page.
  </NoticeFrame>
);

/** /patient on a real hospital: there is no patient portal yet. */
export const PatientPortalNotice: React.FC = () => (
  <NoticeFrame icon={<Smartphone size={40} color={T['text-muted']} />} title="Patient portal" actions={actions}>
    The patient portal is not available yet for this hospital.
  </NoticeFrame>
);

export default AccessRestrictedPage;
