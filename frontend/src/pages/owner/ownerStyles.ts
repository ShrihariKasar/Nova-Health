// Boxes on the owner page (moved unchanged from OwnerOnboardPage): a bordered box and its section heading.
import type React from 'react';
import { HMS, SECTION_LABEL } from '../../components/hms';

export const BOX: React.CSSProperties = { border: `1px solid ${HMS.border}`, borderRadius: '10px', overflow: 'hidden' };
export const HEAD: React.CSSProperties = { ...SECTION_LABEL, padding: '10px 14px', background: HMS.subtle, borderBottom: `1px solid ${HMS.border}` };
