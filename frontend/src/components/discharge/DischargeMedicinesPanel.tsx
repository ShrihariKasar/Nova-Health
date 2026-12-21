// For the pharmacist clearing a discharge: what the patient was prescribed and given on the ward (e-MAR), what
// Pharmacy issued against ward orders, and what came back. Read-only; loads when opened.
import React, { useEffect, useState } from 'react';
import { HmsBadge, HmsEmpty, HMS } from '../hms';
import { ipdService } from '../../services/ipdService';
import type { DischargeMedicines } from '../../services/ipdService';

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '—');
const at = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const rs = (n: number) => `Rs. ${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const Head: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: HMS.textSecondary, margin: '12px 0 6px' }}>{children}</div>
);
const Line: React.FC<{ left: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode }> = ({ left, sub, right }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', padding: '6px 0', borderBottom: `1px solid ${HMS.divider}` }}>
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: '13px', color: HMS.text }}>{left}</div>
      {sub && <div style={{ fontSize: '12px', color: HMS.textSecondary }}>{sub}</div>}
    </div>
    {right && <div style={{ display: 'inline-flex', gap: '6px', alignItems: 'center', flexShrink: 0, fontSize: '13px' }}>{right}</div>}
  </div>
);

export const DischargeMedicinesPanel: React.FC<{ admissionId: string }> = ({ admissionId }) => {
  const [m, setM] = useState<DischargeMedicines | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    ipdService.getDischargeMedicines(admissionId).then(setM).catch(() => setError('The medicine history could not be loaded.'));
  }, [admissionId]);

  if (error) return <div style={{ color: '#b91c1c', fontSize: '13px' }}>{error}</div>;
  if (!m) return <HmsEmpty>Loading the medicines…</HmsEmpty>;
  const nothing = !m.prescribed.length && !m.orders.length && !m.returns.length;
  return (
    <div style={{ background: HMS.subtle, border: `1px solid ${HMS.border}`, borderRadius: '8px', padding: '4px 14px 12px' }}>
      {nothing && <div style={{ fontSize: '13px', color: HMS.textSecondary, paddingTop: '10px' }}>No medicines were prescribed or issued during this stay.</div>}

      {m.prescribed.length > 0 && <>
        <Head>Prescribed on the ward ({m.prescribed.length})</Head>
        {m.prescribed.map((p, i) => (
          <Line key={i}
            left={<><b>{p.medicine}</b> · {p.dose} · {p.route} · {p.frequency}</>}
            sub={`${day(p.start)}${p.end ? ` – ${day(p.end)}` : ' onwards'}${p.doctor ? ` · Dr. ${p.doctor}` : ''} · ${p.dosesGiven} dose${p.dosesGiven === 1 ? '' : 's'} given${p.dosesNotGiven ? ` · ${p.dosesNotGiven} not given` : ''}${p.lastGiven ? ` · last ${at(p.lastGiven)}` : ''}`}
            right={<>
              {p.narcotic && <HmsBadge tone="red">NARCOTIC</HmsBadge>}
              {p.highAlert && <HmsBadge tone="amber">HIGH ALERT</HmsBadge>}
              <HmsBadge tone={p.active ? 'blue' : 'gray'}>{p.status.toUpperCase()}</HmsBadge>
            </>}
          />
        ))}
      </>}

      {m.orders.length > 0 && <>
        <Head>Issued by Pharmacy ({m.orders.length} order{m.orders.length === 1 ? '' : 's'})</Head>
        {m.orders.map((o) => o.items.map((it, j) => (
          <Line key={`${o.orderNumber}-${j}`}
            left={<><b>{it.medicine}</b>{it.dose ? ` · ${it.dose}` : ''}</>}
            sub={`${o.orderNumber} · ${at(o.at)} · ${it.issued} of ${it.prescribed} issued`}
            right={<>{o.cancelled ? <HmsBadge tone="gray">CANCELLED</HmsBadge> : !o.issued ? <HmsBadge tone="amber">NOT ISSUED</HmsBadge> : null}{rs(it.total)}</>}
          />
        )))}
      </>}

      {m.returns.length > 0 && <>
        <Head>Returned to Pharmacy ({m.returns.length})</Head>
        {m.returns.map((r) => (
          <Line key={r.returnNumber} left={<><b>{r.medicine}</b> · {r.qty}</>} sub={`${r.returnNumber} · ${at(r.at)} · ${r.status}`}
            right={<>{r.pending && <HmsBadge tone="amber">TO ACCEPT</HmsBadge>}{r.credit ? `− ${rs(r.credit)}` : ''}</>} />
        ))}
      </>}

      {m.perMedicine.length > 0 && (
        <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '8px', fontSize: '13px', fontWeight: 600 }}>
          <span>Net issued (after returns)</span><span>{rs(m.totalValue)}</span>
        </div>
      )}
    </div>
  );
};
