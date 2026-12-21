// Kit gallery (UI redesign Phase 2): every shared part in its real-world states, in the old and new look.
// Development only (/ui-gallery is not routed in a production build). Demo data below is made up for display.
import React, { useEffect, useState } from 'react';
import { Printer, Plus, Save } from 'lucide-react';
import {
  HmsBadge, HmsButton, HmsField, HmsModal, HmsNotice, HmsPageHeader, HmsRow, HmsSection, HmsToggle, INPUT,
  HmsStatusPill, HmsPatientStrip, HmsCountChips, HmsTable, HmsSummaryCard, HmsSteps, HmsBand, HmsBedCard, HmsSkeleton,
} from '../../components/hms';
import type { HmsState } from '../../components/hms';
import { T } from '../../styles/tokens';
import { readUiPrefs, setUiPref } from '../../styles/theme';
import type { UiPrefs } from '../../styles/theme';

type Bill = { id: string; patient: string; uhid: string; amount: string; state: HmsState; label: string };
const BILLS: Bill[] = [
  { id: '1', patient: 'Sunita Verma', uhid: 'UHID-000123', amount: '₹12,400', state: 'danger', label: 'To pay' },
  { id: '2', patient: 'Dr. Venkata Subramanyam Ramachandran Iyer (long name)', uhid: 'UHID-004871', amount: '₹1,92,400', state: 'waiting', label: 'Waiting' },
  { id: '3', patient: 'Mohan Lal', uhid: 'UHID-000981', amount: '₹860', state: 'done', label: 'Paid' },
  { id: '4', patient: 'Asha Kumari', uhid: 'UHID-001002', amount: '₹3,150', state: 'new', label: 'New' },
];

const Block: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section style={{ background: T.surface, border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], boxShadow: T['sh-1'], padding: T['sp-5'], display: 'flex', flexDirection: 'column', gap: T['sp-4'] }}>
    <h2 style={{ margin: 0, fontSize: T['fs-lg'], color: T.text }}>{title}</h2>
    {children}
  </section>
);

export const KitGallery: React.FC = () => {
  const [prefs, setPrefs] = useState<UiPrefs>(() => readUiPrefs(window.localStorage));
  useEffect(() => {
    const sync = (e: Event) => setPrefs((e as CustomEvent<UiPrefs>).detail);
    window.addEventListener('hms-ui-prefs', sync);
    return () => window.removeEventListener('hms-ui-prefs', sync);
  }, []);
  // ?theme=v2&density=compact opens the gallery in that look (for screenshots and links)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const theme = q.get('theme');
    const density = q.get('density');
    if (theme === 'v1' || theme === 'v2') setUiPref({ theme });
    if (density === 'compact' || density === 'comfortable') setUiPref({ density });
  }, []);
  const [chip, setChip] = useState('all');
  const [sel, setSel] = useState<string | null>('2');
  const [bed, setBed] = useState('GW-02');
  const [toggle, setToggle] = useState(true);
  const [modal, setModal] = useState(false);
  const rows = chip === 'all' ? BILLS : BILLS.filter((b) => b.state === chip);

  return (
    <div className="hms-root hms-motion" style={{ minHeight: '100vh', background: T.page, fontFamily: T['font-ui'], color: T.text, fontSize: T['fs-md'] }}>
      <div style={{ maxWidth: '1180px', margin: '0 auto', padding: T['sp-6'], display: 'flex', flexDirection: 'column', gap: T['sp-5'] }}>
        <HmsPageHeader title="Kit gallery" description="Every shared part, in the states real screens meet. Development only." />

        <div style={{ display: 'flex', gap: T['sp-4'], flexWrap: 'wrap', alignItems: 'center' }}>
          <HmsToggle showLabel label="New look (v2)" checked={prefs.theme === 'v2'} onChange={(v) => setUiPref({ theme: v ? 'v2' : 'v1' })} />
          <HmsToggle showLabel label="Compact rows" checked={prefs.density === 'compact'} onChange={(v) => setUiPref({ density: v ? 'compact' : 'comfortable' })} />
          <span style={{ color: T['text-secondary'] }}>Try it at 1366 × 768 too.</span>
        </div>

        <Block title="Patient strip">
          <div style={{ border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], overflow: 'hidden' }}>
            <HmsPatientStrip name="Sunita Verma" chips={['UHID-000123', '42 F', 'Token 7', 'OPD-20261128-0007']} status={{ state: 'waiting', label: 'Waiting for doctor' }} meta="Dr. Rao · General Medicine"
              actions={<HmsButton variant="primary" icon={Plus}>Start consultation</HmsButton>} />
          </div>
          <div style={{ border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], overflow: 'hidden' }}>
            <HmsPatientStrip name="Venkata Subramanyam Ramachandran Iyer Kuppuswamy" chips={['UHID-004871', '78 M', 'IPD-20261121-0001', 'Bed GW-04']} status={{ state: 'danger', label: 'Balance due' }} />
          </div>
        </Block>

        <Block title="Count chips + table">
          <HmsCountChips label="Filter bills" value={chip} onChange={setChip} items={[
            { key: 'all', label: 'All', count: BILLS.length },
            { key: 'danger', label: 'To pay', count: 1, state: 'danger' },
            { key: 'waiting', label: 'Waiting', count: 1, state: 'waiting' },
            { key: 'done', label: 'Paid', count: 1, state: 'done' },
            { key: 'blocked', label: 'On hold', count: 0, state: 'blocked' },
          ]} />
          <HmsTable<Bill>
            caption="Bills today" showCaption columns={[
              { key: 'patient', header: 'Patient', render: (b) => <strong style={{ fontWeight: 600 }}>{b.patient}</strong> },
              { key: 'uhid', header: 'UHID', mono: true, width: '140px' },
              { key: 'amount', header: 'Amount', mono: true, align: 'right', width: '120px' },
              { key: 'state', header: 'Status', width: '140px', render: (b) => <HmsStatusPill state={b.state} label={b.label} /> },
              { key: 'go', header: '', width: '110px', align: 'right', render: () => <HmsButton size="sm" variant="primary">Collect</HmsButton> },
            ]}
            rows={rows} rowKey={(b) => b.id} selectedKey={sel} onRowClick={(b) => setSel(b.id)} empty="No bills match this filter."
          />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: T['sp-4'] }}>
            <HmsTable<Bill> caption="Loading" showCaption columns={[{ key: 'patient', header: 'Patient' }, { key: 'amount', header: 'Amount', mono: true, align: 'right' }]} rows={[]} rowKey={(b) => b.id} empty="—" loading />
            <HmsTable<Bill> caption="Empty" showCaption columns={[{ key: 'patient', header: 'Patient' }, { key: 'amount', header: 'Amount', mono: true, align: 'right' }]} rows={[]} rowKey={(b) => b.id} empty="No bills yet today." />
          </div>
        </Block>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: T['sp-5'] }}>
          <Block title="Summary card">
            <HmsSummaryCard title="Bill summary" lines={[
              { label: 'Bed charges', value: '₹16,000', hint: '4 days · General ward' },
              { label: 'Pharmacy', value: '₹3,240' },
              { label: 'Lab', value: '₹1,800' },
              { label: 'Deposit', value: '− ₹10,000' },
            ]} total={{ label: 'To pay', value: '₹11,040', state: 'danger' }}
              footer={<HmsButton variant="primary" block icon={Printer}>Collect &amp; print receipt</HmsButton>} />
            <HmsSummaryCard title="Settlement" lines={[{ label: 'Deposit held', value: '₹20,000' }, { label: 'Final bill', value: '₹13,300' }]} total={{ label: 'Refund', value: '₹6,700', state: 'done' }} />
          </Block>
          <Block title="Steps">
            <HmsSteps steps={[
              { label: 'Ordered', done: true, by: 'Dr. Rao', at: '09:10' },
              { label: 'Sample collected', done: true, by: 'Rajesh', at: '10:42' },
              { label: 'Result entered', current: true },
              { label: 'Report signed' },
            ]} />
          </Block>
        </div>

        <Block title="Bands">
          <HmsBand label="Vitals" state="done"><span style={{ fontFamily: T['font-mono'] }}>BP 120/80 · Pulse 78 · SpO₂ 98% · Temp 98.6°F</span></HmsBand>
          <HmsBand label="Complaints" state="new">Fever for 3 days, dry cough, body ache.</HmsBand>
          <HmsBand label="Allergy" state="danger">Penicillin — rash</HmsBand>
        </Block>

        <Block title="Bed cards">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: T['sp-3'] }}>
            {([['GW-01', 'occupied', 'Mohan Lal', 'Day 3'], ['GW-02', 'vacant'], ['GW-03', 'cleaning', undefined, 'Since 10:20'], ['GW-04', 'occupied', 'Venkata Subramanyam Iyer', 'Day 7'], ['GW-05', 'reserved', 'From ED'], ['GW-06', 'blocked', undefined, 'Oxygen point faulty']] as const).map(([id, s, p, m]) => (
              <HmsBedCard key={id} bed={id} state={s} patient={p} meta={m} selected={bed === id} onClick={() => setBed(id)} />
            ))}
          </div>
        </Block>

        <Block title="Status pills and badges">
          <div style={{ display: 'flex', gap: T['sp-2'], flexWrap: 'wrap' }}>
            {([['new', 'New'], ['waiting', 'Waiting'], ['done', 'Report ready'], ['danger', 'Abnormal'], ['blocked', 'On hold'], ['occupied', 'Occupied'], ['neutral', 'Other']] as const).map(([s, l]) => <HmsStatusPill key={s} state={s} label={l} />)}
          </div>
          <div style={{ display: 'flex', gap: T['sp-2'], flexWrap: 'wrap' }}>
            {(['gray', 'blue', 'amber', 'green', 'red', 'orange', 'dark'] as const).map((t) => <HmsBadge key={t} tone={t}>{t} badge</HmsBadge>)}
          </div>
        </Block>

        <Block title="Buttons, fields, notices">
          <div style={{ display: 'flex', gap: T['sp-2'], flexWrap: 'wrap' }}>
            <HmsButton variant="primary" icon={Save} shortcut="Alt+S">Save</HmsButton>
            <HmsButton>Secondary</HmsButton>
            <HmsButton variant="danger">Cancel bill</HmsButton>
            <HmsButton variant="ghost">Ghost</HmsButton>
            <HmsButton variant="primary" disabled>Disabled</HmsButton>
            <HmsButton size="sm">Small</HmsButton>
            <HmsButton onClick={() => setModal(true)}>Open pop-up</HmsButton>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: T['sp-4'] }}>
            <HmsField label="Patient name" required hint="As on the ID card"><input style={INPUT} defaultValue="Sunita Verma" /></HmsField>
            <HmsField label="Mobile" required><input style={INPUT} className="hms-invalid" defaultValue="98765" aria-invalid="true" /></HmsField>
            <HmsField label="Disabled"><input style={{ ...INPUT, background: T['surface-subtle'], color: T['text-muted'] }} disabled defaultValue="Read only" /></HmsField>
          </div>
          <HmsToggle showLabel label="Send SMS on discharge" checked={toggle} onChange={setToggle} />
          <HmsNotice tone="amber">Deposit is below the ward's minimum.</HmsNotice>
          <HmsNotice tone="red">The server refused: this bill is already settled.</HmsNotice>
          <HmsNotice tone="blue">Lab report is ready to view.</HmsNotice>
          <HmsNotice tone="green">Discharge summary signed.</HmsNotice>
        </Block>

        <Block title="Section and rows">
          <HmsSection title="Excess deposit">
            <HmsRow label="Deposit still held" value="₹20,000" hint="DEP-0012 · cash" />
            <HmsRow label="Final bill" value="₹13,300" />
            <HmsRow label={<strong>Can go back now</strong>} value={<strong>₹6,700</strong>} last />
          </HmsSection>
          <div style={{ display: 'flex', gap: T['sp-3'], alignItems: 'center' }}><HmsSkeleton width={160} height={14} /><HmsSkeleton width={90} height={14} /></div>
        </Block>
      </div>

      {modal && (
        <HmsModal title="Refund ₹6,700 to Sunita Verma" description="UHID-000123 · IPD-20261121-0001" onClose={() => setModal(false)}
          footer={<><HmsButton onClick={() => setModal(false)} data-autofocus>Cancel</HmsButton><HmsButton variant="primary" icon={Printer}>Pay &amp; print voucher</HmsButton></>}>
          <HmsField label="Amount" required><input style={INPUT} defaultValue="6700" /></HmsField>
          <HmsNotice tone="amber">The cash comes from your drawer.</HmsNotice>
        </HmsModal>
      )}
    </div>
  );
};

export default KitGallery;
