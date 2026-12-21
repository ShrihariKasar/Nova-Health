// The hospital's logo, or the default mark when it has none (client onboarding): a medical cross on the standard blue,
// with the hospital's initials once it has a name. Never North Hospital's name or logo.
import React, { useState } from 'react';
import { HMS } from '../hms/HmsPrimitives';

const initials = (name: string) =>
  name.split(/\s+/).filter((w) => /^[A-Za-z0-9]/.test(w) && !/^(the|of|and|&)$/i.test(w)).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

export const HospitalMark: React.FC<{ name?: string; logoUrl?: string; size?: number }> = ({ name = '', logoUrl = '', size = 36 }) => {
  const [broken, setBroken] = useState(false);
  const label = name ? `${name} logo` : 'Hospital';
  if (logoUrl && !broken) {
    return <img src={logoUrl} alt={label} onError={() => setBroken(true)} style={{ height: `${size}px`, maxWidth: `${size * 4}px`, objectFit: 'contain', flexShrink: 0 }} />;
  }
  const ini = initials(name);
  return (
    <svg role="img" aria-label={label} width={size} height={size} viewBox="0 0 40 40" style={{ flexShrink: 0 }}>
      <rect width="40" height="40" rx="9" fill={HMS.primary} />
      {ini ? (
        <>
          <path d="M18 6h4v4h4v4h-4v4h-4v-4h-4v-4h4z" fill="#ffffff" />
          <text x="20" y="33" textAnchor="middle" fontFamily="Inter, sans-serif" fontSize="12" fontWeight="700" fill="#ffffff">{ini}</text>
        </>
      ) : (
        <path d="M16 9h8v7h7v8h-7v7h-8v-7H9v-8h7z" fill="#ffffff" />
      )}
    </svg>
  );
};

export default HospitalMark;
