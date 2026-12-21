// Discharged patients (decision 9 Nov 2026): every completed stay, who left, how and when, and whether the bill is
// paid. Opening a stay shows it from admission to exit (step 2). The server decides who sees which stays
// (ipd/discharged.py): admins, the Ward Manager and the Billing Supervisor see all; a doctor the stays they cared for.
import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { HmsBadge, HmsButton, HmsCountChips, HmsEmpty, HmsNotice, HmsRow, HmsSection, HmsTable, HMS, INPUT, PANEL } from '../hms';
import type { HmsColumn, HmsTone } from '../hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { T } from '../../styles/tokens';
import { ipdService } from '../../services/ipdService';
import type { DischargedStay } from '../../services/ipdService';

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const rs = (n: number) => `Rs. ${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const HOW_TONE: Record<string, HmsTone> = { DISCHARGED: 'green', LAMA: 'amber', ABSCONDED: 'red', TRANSFERRED_OUT: 'blue', DECEASED: 'gray' };
const PERIODS: [string, string][] = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['', 'All']];

export const DischargedPatientsView: React.FC<{
  /** open one stay (step 2); without it the rows are a list only */
  onOpen?: (admissionId: string) => void;
  title?: string;
  compact?: boolean;
}> = ({ onOpen, title = 'Discharged patients', compact }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [rows, setRows] = useState<DischargedStay[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [days, setDays] = useState('30');
  const [money, setMoney] = useState<'all' | 'due'>('all');
  // 20 Nov 2026: the Ward Manager also follows patients still in hospital (read only); the server allows it for SEE_ALL roles
  const [scope, setScope] = useState<'closed' | 'current'>('closed');
  const [seesAll, setSeesAll] = useState(false);

  const load = useCallback(() => ipdService.getDischarged({ search: search.trim() || undefined, days: scope === 'current' ? undefined : days || undefined, scope: scope === 'current' ? 'current' : undefined })
    .then((r) => { setRows(r.rows); setSeesAll(r.seesAll); setError(''); })
    .catch((e) => setError((e as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'The discharged list could not be loaded.')), [search, days, scope]);
  useEffect(() => {
    const t = window.setTimeout(() => { void load(); }, 250);   // wait for typing to pause
    return () => window.clearTimeout(t);
  }, [load]);

  const shown = (rows || []).filter((r) => money === 'all' || r.money.state === 'DUE');
  const due = (rows || []).filter((r) => r.money.state === 'DUE');
  const bill = (r: DischargedStay) => (r.money.state === 'DUE' ? <HmsBadge tone="red">{rs(r.money.amount)} DUE</HmsBadge>
    : r.money.state === 'REFUND' ? <HmsBadge tone="amber">{rs(r.money.amount)} REFUND OWED</HmsBadge>
      : r.money.state === 'PAID' ? <HmsBadge tone="green">FULLY PAID</HmsBadge> : <HmsBadge tone="gray">BILL UNKNOWN</HmsBadge>);

  // new look: one panel with filter chips and a table (IPD, Billing supervisor and My patients share it)
  if (v2) {
    const cols: HmsColumn<DischargedStay>[] = [
      { key: 'patient', header: 'Patient', render: (r) => (
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, color: T.text }}>{r.patient}</div>
          <div style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>{r.uhid} · {r.admissionNumber}</div>
        </div>
      ) },
      { key: 'ward', header: 'Ward · consultant', render: (r) => <span style={{ color: T['text-secondary'] }}>{r.ward}{r.consultant ? ` · Dr. ${r.consultant}` : ''}</span> },
      { key: 'stay', header: 'Stay', render: (r) => (
        <div>
          <div style={{ whiteSpace: 'nowrap' }}>{day(r.admittedAt)} to {r.dischargedAt ? day(r.dischargedAt) : 'now'}</div>
          {r.days ? <div style={{ fontSize: T['fs-xs'], color: T['text-muted'] }}>{r.days} day{r.days === 1 ? '' : 's'}</div> : null}
        </div>
      ) },
      { key: 'how', header: 'How left', width: '140px', render: (r) => <HmsBadge tone={HOW_TONE[r.howLeft] || 'gray'}>{r.howLeftLabel.toUpperCase()}</HmsBadge> },
      { key: 'bill', header: 'Bill', width: '170px', render: bill },
    ];
    return (
      <section aria-label={title} style={{ ...PANEL, padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <h2 style={{ fontSize: '16px', fontWeight: 700, color: T.text, margin: 0 }}>{title}</h2>
          <span style={{ fontSize: '12px', fontWeight: 700, padding: '0 8px', borderRadius: T['r-pill'], background: T['primary-tint'], color: T['primary-strong'] }}>{rows ? shown.length : '—'}</span>
          <span style={{ flex: 1 }} />
          <label style={{ position: 'relative', flex: '0 1 300px', minWidth: '200px' }}>
            <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: T['text-muted'] }} />
            <input aria-label="Search discharged patients" placeholder="Name, UHID or IP number" value={search} onChange={(e) => setSearch(e.target.value)}
              style={{ width: '100%', height: T['control-h'], padding: '0 12px 0 36px', border: `1px solid ${T['border-field']}`, borderRadius: T['r-control'], fontSize: '14px', boxSizing: 'border-box' }} />
          </label>
          {scope === 'closed' && <select aria-label="Period" value={days} onChange={(e) => setDays(e.target.value)}
            style={{ height: T['control-h'], padding: '0 10px', border: `1px solid ${T['border-field']}`, borderRadius: T['r-control'], fontSize: '14px', background: T.surface, color: T.text }}>
            {PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>}
          <select aria-label="Payment" value={money} onChange={(e) => setMoney(e.target.value as 'all' | 'due')}
            style={{ height: T['control-h'], padding: '0 10px', border: `1px solid ${T['border-field']}`, borderRadius: T['r-control'], fontSize: '14px', background: T.surface, color: T.text }}>
            <option value="all">All payments</option>
            <option value="due">Money still due ({due.length})</option>
          </select>
          <HmsButton size="sm" variant="ghost" icon={RefreshCw} onClick={() => void load()}>Refresh</HmsButton>
        </div>
        {/* one chip group only (which patients); payment sits in a dropdown beside the period so it does not read as a second selected chip */}
        {seesAll && <HmsCountChips label="Which patients" value={scope} onChange={(k) => setScope(k as 'closed' | 'current')}
          items={[{ key: 'closed', label: 'Discharged' }, { key: 'current', label: 'In hospital now' }]} />}
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        <HmsTable<DischargedStay> caption={title} columns={cols} rows={shown} rowKey={(r) => r.admissionId} loading={!rows && !error}
          onRowClick={onOpen ? (r) => onOpen(r.admissionId) : undefined}
          empty={scope === 'current' ? 'No patients in hospital for this search.' : 'No discharged patients for this search.'} />
      </section>
    );
  }
  return (
    <HmsSection
      title={`${title} (${rows ? shown.length : '—'})`}
      defaultOpen={!compact}
      right={<HmsButton size="sm" variant="ghost" icon={RefreshCw} onClick={() => void load()}>Refresh</HmsButton>}
    >
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', padding: '12px 14px', borderBottom: `1px solid ${HMS.divider}` }}>
        {seesAll && (
          <div role="radiogroup" aria-label="Which patients" style={{ display: 'flex', gap: '6px' }}>
            <HmsButton size="sm" role="radio" aria-checked={scope === 'current'} variant={scope === 'current' ? 'primary' : 'secondary'} onClick={() => setScope('current')}>In hospital now</HmsButton>
            <HmsButton size="sm" role="radio" aria-checked={scope === 'closed'} variant={scope === 'closed' ? 'primary' : 'secondary'} onClick={() => setScope('closed')}>Discharged</HmsButton>
          </div>
        )}
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Search size={16} color={HMS.textMuted} style={{ position: 'absolute', left: 10, top: 11 }} aria-hidden />
          <input aria-label="Search discharged patients" placeholder="Name, UHID or IP number" value={search}
            onChange={(e) => setSearch(e.target.value)} style={{ ...INPUT, paddingLeft: '32px' }} />
        </div>
        {scope === 'closed' && <select aria-label="Period" value={days} onChange={(e) => setDays(e.target.value)} style={{ ...INPUT, width: 'auto' }}>
          {PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>}
        <select aria-label="Payment" value={money} onChange={(e) => setMoney(e.target.value as 'all' | 'due')} style={{ ...INPUT, width: 'auto' }}>
          <option value="all">All payments</option>
          <option value="due">Money still due ({due.length})</option>
        </select>
      </div>
      {error && <div style={{ padding: '12px 14px' }}><HmsNotice tone="red">{error}</HmsNotice></div>}
      {!rows && !error && <HmsEmpty>Loading…</HmsEmpty>}
      {rows && !shown.length && <HmsEmpty>{scope === 'current' ? 'No patients in hospital for this search.' : 'No discharged patients for this search.'}</HmsEmpty>}
      {shown.map((r, i) => (
        <button key={r.admissionId} type="button" onClick={onOpen ? () => onOpen(r.admissionId) : undefined} disabled={!onOpen}
          style={{ display: 'block', width: '100%', padding: 0, border: 'none', background: 'none', textAlign: 'left', cursor: onOpen ? 'pointer' : 'default', font: 'inherit', color: 'inherit' }}>
          <HmsRow
            last={i === shown.length - 1}
            label={<><b>{r.patient}</b> · {r.uhid} · {r.admissionNumber}</>}
            hint={`${r.ward}${r.consultant ? ` · Dr. ${r.consultant}` : ''} · ${day(r.admittedAt)} to ${r.dischargedAt ? day(r.dischargedAt) : 'now'}${r.days ? ` · ${r.days} day${r.days === 1 ? '' : 's'}` : ''}`}
            value={
              <span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <HmsBadge tone={HOW_TONE[r.howLeft] || 'gray'}>{r.howLeftLabel.toUpperCase()}</HmsBadge>
                {r.money.state === 'DUE' ? <HmsBadge tone="red">{rs(r.money.amount)} DUE</HmsBadge>
                  : r.money.state === 'REFUND' ? <HmsBadge tone="amber">{rs(r.money.amount)} REFUND OWED</HmsBadge>
                    : r.money.state === 'PAID' ? <HmsBadge tone="green">FULLY PAID</HmsBadge> : <HmsBadge tone="gray">BILL UNKNOWN</HmsBadge>}
              </span>
            }
          />
        </button>
      ))}
    </HmsSection>
  );
};
