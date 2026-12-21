// Emergency phase 7: the ED in-charge's command view (emergency plan §2, in-charge row). One dialog with four tabs —
// Now (the board's counts, bays, states), Staff (ED postings with today's HR attendance and roster shift), Stock (the
// ED store and crash cart from the Inventory ledger; a top-up is an Inventory requisition) and Reports (KPIs over a
// date range and the printable daily register). Every number is counted by the server from the records it names.
import React, { useCallback, useEffect, useState } from 'react';
import { PackagePlus, Printer, RefreshCw } from 'lucide-react';
import { HMS, INPUT, SECTION_LABEL, HmsBadge, HmsButton, HmsEmpty, HmsNotice, HmsSubTabs } from '../../components/hms';
import { EdFrame } from './EdFrame';
import { edError, emergencyService } from '../../services/emergencyService';
import type { EdCommand, EdKpis, EdRegisterRow, EdStockLocation } from '../../services/emergencyService';
import { brandName } from '../../components/onboarding/useHospitalBrand';

type Tab = 'now' | 'staff' | 'stock' | 'reports';
const TABS: [Tab, string][] = [['now', 'Now'], ['staff', 'Staff on shift'], ['stock', 'Stock'], ['reports', 'Reports']];
const iso = (d: Date) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const hm = (s: string | null) => (s ? new Date(s).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—');
const mins = (n: number | null) => (n == null ? '—' : `${n} min`);
const pct = (n: number | null) => (n == null ? '—' : `${n}%`);
const GRID: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: '8px' };
const ROW: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '13px', padding: '6px 0', borderBottom: `1px solid ${HMS.border}` };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

const Tile: React.FC<{ label: string; value: React.ReactNode; tone?: 'red' | 'amber' }> = ({ label, value, tone }) => (
  <div style={{ border: `1px solid ${tone === 'red' ? '#fca5a5' : tone === 'amber' ? '#fcd34d' : HMS.border}`, borderRadius: '8px', padding: '10px 12px' }}>
    <div style={{ fontSize: '12px', color: HMS.textSecondary }}>{label}</div>
    <div style={{ fontSize: '18px', fontWeight: 700 }}>{value}</div>
  </div>
);

const KpiGrid: React.FC<{ k: EdKpis }> = ({ k }) => (
  <div style={GRID}>
    <Tile label="Arrivals" value={k.arrivals} />
    <Tile label="Door to triage (median)" value={mins(k.doorToTriage)} />
    <Tile label="Door to doctor (median)" value={mins(k.doorToDoctor)} />
    <Tile label="Door to decision (median)" value={mins(k.doorToDecision)} />
    <Tile label="Seen late (past target)" value={k.doctorBreaches} tone={k.doctorBreaches ? 'red' : undefined} />
    <Tile label="Left before seen (LWBS)" value={k.lwbs} tone={k.lwbs ? 'amber' : undefined} />
    <Tile label="Admission rate" value={pct(k.admissionRate)} />
    <Tile label="Mortality in ED" value={pct(k.mortality)} />
    <Tile label="Brought dead" value={k.broughtDead} />
    <Tile label="MLC cases" value={k.mlc} />
    <Tile label="Dispositions" value={k.decided} />
    <Tile label="Still in ED" value={k.stillOpen} />
  </div>
);

const printRegister = (day: string, rows: EdRegisterRow[]) => {
  const w = window.open('', '_blank', 'width=1100,height=800');
  if (!w) return;
  const cells = rows.map((r) => `<tr><td>${hm(r.arrivedAt)}</td><td>${esc(r.edNumber)}</td><td>${esc(r.patient)}<br><small>${esc(r.uhid)}</small></td>
    <td>${esc(r.arrivalMode)}</td><td>${esc(r.triage || '—')}</td><td>${esc(r.complaint)}</td><td>${esc(r.doctor || '—')}</td>
    <td>${esc(r.disposition || 'In ED')}${r.diagnosis ? `<br><small>${esc(r.diagnosis)}</small>` : ''}</td>
    <td>${r.mlcNumber ? `${esc(r.mlcNumber)}${r.policeInformed ? '' : ' (police not informed)'}` : ''}</td><td>${hm(r.leftAt)}</td></tr>`).join('');
  w.document.write(`<!doctype html><title>ED register ${day}</title><body style="font-family:Inter,Arial,sans-serif;margin:20px;font-size:12px">
    <h2 style="margin:0 0 8px">Emergency register — ${day}</h2><p>${rows.length} arrivals · ${brandName('North Hospital')} Emergency</p>
    <table border="1" cellspacing="0" cellpadding="4" style="border-collapse:collapse;width:100%">
    <tr><th>Arrived</th><th>ED no.</th><th>Patient</th><th>Mode</th><th>Triage</th><th>Complaint</th><th>Doctor</th><th>Outcome</th><th>MLC</th><th>Left</th></tr>
    ${cells}</table><script>window.print()</script></body>`);
  w.document.close();
};

const StockCard: React.FC<{ loc: EdStockLocation; onTopUp: (loc: EdStockLocation) => void }> = ({ loc, onTopUp }) => (
  <section style={{ border: `1px solid ${HMS.border}`, borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
      <div style={SECTION_LABEL}>{loc.name} · {loc.code}</div>
      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
        {loc.provisional && <HmsBadge tone="gray">PROVISIONAL</HmsBadge>}
        {loc.inTransit > 0 && <HmsBadge tone="blue">{loc.inTransit} IN TRANSIT</HmsBadge>}
        {loc.openRequisitions > 0 && <HmsBadge tone="amber">{loc.openRequisitions} REQUESTED</HmsBadge>}
        {loc.belowMinimum.length > 0 && <HmsButton size="sm" icon={PackagePlus} onClick={() => onTopUp(loc)}>Request top-up</HmsButton>}
      </div>
    </div>
    {loc.belowMinimum.map((a) => (
      <div key={a.itemId} style={{ ...ROW, color: '#b91c1c' }}><span>{a.name} below minimum</span><span>{a.onHand} on hand · min {a.min} · suggest {a.suggested}</span></div>
    ))}
    {loc.items.length === 0 ? <div style={{ fontSize: '13px', color: HMS.textSecondary }}>No stock recorded here yet.</div> : loc.items.map((i) => (
      <div key={i.itemId} style={ROW}><span>{i.name}{i.expiresSoon && <> <HmsBadge tone="amber">EXPIRES ≤ 30 D</HmsBadge></>}</span><b>{i.onHand}</b></div>
    ))}
  </section>
);

export const CommandDialog: React.FC<{ onClose: () => void; onOpen: (visitId: string) => void; onChanged: (msg: string) => void; page?: boolean }> = ({ onClose, onOpen, onChanged, page }) => {
  const [tab, setTab] = useState<Tab>('now');
  const [c, setC] = useState<EdCommand | null>(null);
  const [error, setError] = useState('');
  const today = iso(new Date());
  const [range, setRange] = useState(() => { const d = new Date(); d.setDate(d.getDate() - 6); return { from: iso(d), to: iso(new Date()) }; });
  const [k, setK] = useState<EdKpis | null>(null);
  const [day, setDay] = useState(today);
  const [rows, setRows] = useState<EdRegisterRow[] | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { emergencyService.command().then(setC).catch((e) => setError(edError(e, 'Could not load the command view.'))); }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (tab !== 'reports') return;
    emergencyService.kpis(range.from, range.to).then(setK).catch((e) => setError(edError(e)));
  }, [tab, range]);
  useEffect(() => {
    if (tab !== 'reports') return;
    emergencyService.register(day).then(setRows).catch((e) => setError(edError(e)));
  }, [tab, day]);

  const topUp = (loc: EdStockLocation) => {
    const reason = window.prompt(`Top up ${loc.name} from the central store — reason:`, 'Restock to maximum');
    if (!reason) return;
    setBusy(true); setError('');
    emergencyService.topUp({ location: loc.code, reason, lines: loc.belowMinimum.map((a) => ({ itemId: a.itemId, quantity: a.suggested })) })
      .then((r) => { onChanged(`Requisition ${r.requisitionNumber} raised`); load(); })
      .catch((e) => setError(edError(e)))
      .finally(() => setBusy(false));
  };

  const n = c?.now;
  return (
    <EdFrame page={page} title="ED command view" description="Live picture, staff, stock and reports" onClose={onClose} width={900} busy={busy}
      footer={<><HmsButton variant="secondary" icon={RefreshCw} onClick={load}>Refresh</HmsButton>{!page && <HmsButton variant="secondary" onClick={onClose}>Close</HmsButton>}</>}>
      {page ? <HmsSubTabs label="Command view sections" value={tab} onChange={(k) => setTab(k as Tab)} items={TABS.map(([t, l]) => ({ key: t, label: l }))} /> : (
        <div style={{ display: 'flex', gap: '6px', marginBottom: '12px', flexWrap: 'wrap' }}>
          {TABS.map(([t, l]) => <HmsButton key={t} size="sm" variant={tab === t ? 'primary' : 'secondary'} onClick={() => setTab(t)}>{l}</HmsButton>)}
        </div>
      )}
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      {!c ? <HmsEmpty>Loading…</HmsEmpty> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {tab === 'now' && n && (
            <>
              <div style={GRID}>
                <Tile label="Patients in ED" value={n.open} />
                <Tile label="Bay occupancy" value={pct(n.occupancy)} />
                <Tile label="Waiting for triage" value={n.waitingTriage} tone={n.waitingTriage ? 'amber' : undefined} />
                <Tile label="Waiting for doctor" value={n.waitingDoctor} tone={n.waitingDoctor ? 'amber' : undefined} />
                <Tile label="Past time target now" value={n.breaches} tone={n.breaches ? 'red' : undefined} />
                <Tile label="Awaiting IPD bed" value={n.awaitingBed} />
                <Tile label="Open nurse tasks" value={n.tasks} />
                <Tile label="Overdue co-signs" value={n.cosignOverdue} tone={n.cosignOverdue ? 'red' : undefined} />
                <Tile label="Critical results unseen" value={n.critical} tone={n.critical ? 'red' : undefined} />
                <Tile label="MLC, police not told" value={n.mlcPending} tone={n.mlcPending ? 'red' : undefined} />
                <Tile label="Bays free" value={`${n.bedsFree}/${n.bedsTotal}`} />
                <Tile label="On duty now" value={c.staff.onDuty} />
              </div>
              <div style={{ fontSize: '13px', color: HMS.textSecondary }}>
                Bays: {Object.entries(n.beds).map(([s, x]) => `${s.toLowerCase().replace('_', ' ')} ${x}`).join(' · ') || 'none'}
              </div>
              <div style={SECTION_LABEL}>Today so far</div>
              <KpiGrid k={c.today} />
            </>
          )}
          {tab === 'staff' && (
            c.staff.staff.length === 0 ? <HmsEmpty>No one is posted to Emergency.</HmsEmpty> : (
              <div>
                <div style={{ fontSize: '13px', color: HMS.textSecondary, marginBottom: '6px' }}>
                  {c.staff.onDuty} on duty now (checked in, not out) · attendance from HR, shifts from the department roster
                </div>
                {c.staff.staff.map((p) => (
                  <div key={p.id} style={ROW}>
                    <span><b>{p.name}</b> · {p.role.replace('_', ' ').toLowerCase()}{p.shift ? ` · ${p.shift} shift` : ''}</span>
                    <span style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      {p.attendance ? `${p.attendance} · in ${hm(p.checkIn)}${p.checkOut ? ` · out ${hm(p.checkOut)}` : ''}` : 'No attendance today'}
                      <HmsBadge tone={p.onDuty ? 'green' : 'gray'}>{p.onDuty ? 'ON DUTY' : 'OFF'}</HmsBadge>
                    </span>
                  </div>
                ))}
              </div>
            )
          )}
          {tab === 'stock' && (
            c.stock.length === 0 ? <HmsEmpty>No ED stock locations yet.</HmsEmpty> : c.stock.map((loc) => <StockCard key={loc.code} loc={loc} onTopUp={topUp} />)
          )}
          {tab === 'reports' && (
            <>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', fontSize: '13px' }}>
                KPIs for arrivals from
                <input type="date" aria-label="From" style={{ ...INPUT, width: 'auto', height: '34px' }} value={range.from} max={range.to} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} />
                to
                <input type="date" aria-label="To" style={{ ...INPUT, width: 'auto', height: '34px' }} value={range.to} max={today} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} />
              </div>
              {k ? <KpiGrid k={k} /> : <HmsEmpty>Loading…</HmsEmpty>}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <div style={SECTION_LABEL}>Daily ED register</div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input type="date" aria-label="Register day" style={{ ...INPUT, width: 'auto', height: '34px' }} value={day} max={today} onChange={(e) => setDay(e.target.value)} />
                  <HmsButton size="sm" variant="secondary" icon={Printer} disabled={!rows} onClick={() => rows && printRegister(day, rows)}>Print</HmsButton>
                </div>
              </div>
              {!rows ? <HmsEmpty>Loading…</HmsEmpty> : rows.length === 0 ? <HmsEmpty>No arrivals that day.</HmsEmpty> : rows.map((r) => (
                <button key={r.visitId} type="button" onClick={() => onOpen(r.visitId)}
                  style={{ ...ROW, background: 'none', border: 'none', borderBottom: `1px solid ${HMS.border}`, cursor: 'pointer', textAlign: 'left', width: '100%' }}>
                  <span>{hm(r.arrivedAt)} · <b>{r.patient}</b> · {r.edNumber} · {r.triage || 'not triaged'} · {r.complaint || r.arrivalMode}</span>
                  <span style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    {r.mlcNumber && <HmsBadge tone={r.policeInformed ? 'gray' : 'red'}>MLC</HmsBadge>}
                    {r.disposition || 'In ED'}
                  </span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </EdFrame>
  );
};
