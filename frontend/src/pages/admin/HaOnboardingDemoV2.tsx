// Hospital Admin · new look (docs/HEALTHRAY_GAP.md section 25, phase HA6): the demo copy's onboarding page. The same five
// steps, figures and go-live check as the old screen (OnboardingProgressSection, unchanged for the old look), as one
// table with status pills, in plain words (no "$\rightarrow$", no "Phase 1: Legal Base"). The go-live mark is kept on this
// screen only, as before; nothing is saved to the server. A client copy shows its real setup checklist instead.
import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Sparkles } from 'lucide-react';
import { HmsButton, HmsModal, HmsNotice, HmsProgress, HmsStatusPill, HmsTable, PANEL } from '../../components/hms';
import type { HmsColumn, HmsState } from '../../components/hms';
import { T } from '../../styles/tokens';

type Target = 'profile' | 'infrastructure' | 'departments' | 'staff';
interface Step {
  key: string;
  title: string;
  detail: string;
  done: string[];
  share: string;
  state: HmsState;
  status: string;
  open?: { label: string; tab: Target };
}

const STEPS: Step[] = [
  {
    key: 'identity', title: 'Hospital identity and licences', share: '25 of 25%', state: 'done', status: 'Done',
    detail: 'Legal entity, NABH accreditation, 15 km emergency coverage, branding and the document store.',
    done: ['Identity and code (NH-MAIN-001)', 'Map location and 15 km radius', '6 required licences active', 'Seal and stamp uploaded'],
    open: { label: 'Review profile', tab: 'profile' },
  },
  {
    key: 'campus', title: 'Campus, wards and beds', share: '25 of 25%', state: 'done', status: 'Done',
    detail: '3 buildings → 9 floors → 28 rooms → 10 wards → 240 beds.',
    done: ['Main clinical tower', 'Emergency and trauma block', 'ICU ventilators and deluxe suites', 'Bed charges set'],
    open: { label: 'Open campus', tab: 'infrastructure' },
  },
  {
    key: 'staff', title: 'Staff and shifts', share: '14 of 15%', state: 'waiting', status: 'Almost done',
    detail: 'Staff credentials, shift times, doctor and nursing rosters, department heads.',
    done: ['Staff list active', 'Shift times set', 'Department heads named'],
    open: { label: 'Open staff', tab: 'staff' },
  },
  {
    key: 'departments', title: 'Departments and space', share: '22 of 25%', state: 'waiting', status: 'Almost done',
    detail: '24 departments across clinical, diagnostic, billing, admin and support, each with a head.',
    done: ['24 departments active', 'Department pages active', 'Rooms given to departments', 'Clinical procedures stored'],
    open: { label: 'Open departments', tab: 'departments' },
  },
];

const CHECKS: [string, string][] = [
  ['Legal identity and licences', 'NABH, JCI and Fire NOC active.'],
  ['Campus', '3 buildings, 9 floors, 240 beds checked.'],
  ['Departments', '24 departments, each with a head.'],
  ['Hospital rules', 'Patient numbers (PAT-000001 onwards) and invoicing fixed.'],
  ['Handover', 'Department screens open for live admissions.'],
];

export const HaOnboardingDemoV2: React.FC<{ onNavigateToTab: (tab: Target) => void }> = ({ onNavigateToTab }) => {
  const [live, setLive] = useState(false);
  const [checking, setChecking] = useState(false);
  const pct = live ? 100 : 92;
  const goLive: Step = {
    key: 'golive', title: 'Go-live', share: '10%', state: live ? 'done' : 'new', status: live ? 'Live' : 'Ready to check',
    detail: 'Checks the beds and ambulances, then opens the reception, doctor, lab, OT and IPD screens for live patients.', done: [],
  };
  const rows = [...STEPS, goLive];

  const columns: HmsColumn<Step>[] = [
    { key: 'step', header: 'Step', render: (s) => (
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 700, color: T.text }}>{rows.indexOf(s) + 1}. {s.title}</div>
        <div style={{ fontSize: '13px', color: T['text-secondary'] }}>{s.detail}</div>
        {s.done.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', marginTop: '4px', fontSize: '12px', color: T['text-secondary'] }}>
            {s.done.map((d) => <span key={d} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><CheckCircle2 size={12} aria-hidden="true" color={T['st-done-text']} />{d}</span>)}
          </div>
        )}
      </div>
    ) },
    { key: 'share', header: 'Share of setup', width: '130px', render: (s) => s.share },
    { key: 'status', header: 'Status', width: '140px', render: (s) => <HmsStatusPill state={s.state} label={s.status} /> },
    { key: 'next', header: 'Next step', width: '180px', render: (s) => (s.open
      ? <HmsButton size="sm" icon={ArrowRight} onClick={(e) => { e.stopPropagation(); onNavigateToTab(s.open!.tab); }}>{s.open.label}</HmsButton>
      : <HmsButton size="sm" icon={Sparkles} onClick={(e) => { e.stopPropagation(); setChecking(true); }}>{live ? 'View go-live check' : 'Check and go live'}</HmsButton>) },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <section aria-label="Onboarding progress" style={{ ...PANEL, padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: T.text }}>Onboarding and go-live</h2>
          <HmsStatusPill state={live ? 'done' : 'new'} label={live ? 'Live' : `${pct}% done`} />
          <span style={{ flex: 1 }} />
          <HmsButton icon={Sparkles} onClick={() => setChecking(true)}>{live ? 'View go-live check' : 'Check readiness and go live'}</HmsButton>
        </div>
        <div style={{ fontSize: '13px', color: T['text-secondary'] }}>In order: profile → campus → staff → departments → go-live.</div>
        <HmsProgress pct={pct} label="Onboarding" doneLabel="Onboarding complete" height={8} />
      </section>
      <HmsTable<Step> caption={`Onboarding steps (${rows.length})`} showCaption columns={columns} rows={rows} rowKey={(s) => s.key}
        empty="No steps."
        onRowClick={(s) => (s.open ? onNavigateToTab(s.open.tab) : setChecking(true))} />
      {checking && (
        <HmsModal title="Go-live check" description="What is checked before the hospital takes live patients." onClose={() => setChecking(false)}
          footer={<>
            <HmsButton onClick={() => setChecking(false)}>Close</HmsButton>
            <HmsButton variant="primary" icon={Sparkles} onClick={() => { setLive(true); setChecking(false); }}>{live ? 'Confirm again' : 'Confirm and go live'}</HmsButton>
          </>}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '14px' }}>
            {CHECKS.map(([what, note]) => (
              <div key={what} style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                <CheckCircle2 size={16} aria-hidden="true" color={T['st-done-text']} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span><strong>{what}:</strong> {note}</span>
              </div>
            ))}
            <HmsNotice tone="amber">Demo only: the go-live mark stays on this screen and is not saved to the server.</HmsNotice>
          </div>
        </HmsModal>
      )}
    </div>
  );
};

export default HaOnboardingDemoV2;
