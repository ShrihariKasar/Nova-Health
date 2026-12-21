// Emergency · a pop-up that can also draw as a page (docs/HEALTHRAY_GAP.md section 19). The old look opens co-signs, the
// command view, the MLC register, ED bills and order sets as pop-ups from header buttons; the new look opens them as rail
// pages. With `page` the same content sits in a panel under the page title, and the footer buttons move to the panel's top.
import React from 'react';
import { HmsModal, PANEL } from '../../components/hms';
import { T } from '../../styles/tokens';

export const EdFrame: React.FC<{
  page?: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  footer?: React.ReactNode;
  width?: number;
  busy?: boolean;
  children: React.ReactNode;
}> = ({ page, title, description, onClose, footer, width, busy, children }) => (page ? (
  <section aria-label={title} aria-busy={busy || undefined} style={{ ...PANEL, padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
      {/* the page header already shows the title; the panel keeps it for screen readers only */}
      <div style={{ flex: 1, minWidth: '200px', fontSize: '13px', color: T['text-secondary'] }}>{description}</div>
      {footer && <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>{footer}</div>}
    </div>
    {children}
  </section>
) : (
  <HmsModal title={title} description={description} onClose={onClose} footer={footer} width={width} busy={busy}>{children}</HmsModal>
));
