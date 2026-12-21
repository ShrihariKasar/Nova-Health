// One completed stay, admission to exit (decision 9 Nov 2026): the outcome at a glance, the signed discharge summary,
// every event day by day (rounds, medicines, tests, surgery, each discharge clearance and the exit), the bill with
// its payments, and the medical-records coding. Read only.
import React, { useEffect, useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { HmsBadge, HmsButton, HmsEmpty, HmsNotice, HmsRow, HmsSection, HmsStatStrip, HMS } from '../hms';
import type { HmsTone } from '../hms';
import { ipdService } from '../../services/ipdService';
import type { DischargedStayDetail } from '../../services/ipdService';
import { PatientBillBreakdown } from '../../pages/billing/shared/PatientBillBreakdown';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { brandName } from '../onboarding/useHospitalBrand';
import { dischargeSummaryHtml } from '../../pages/ipd/ipdRules';

const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const rs = (n: number) => `Rs. ${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const KIND: Record<string, [string, HmsTone]> = {
  EMERGENCY: ['Emergency', 'red'], ADMISSION: ['Admission', 'blue'], TRANSFER: ['Bed move', 'gray'], ROUND: ['Round', 'blue'], MEDICINE: ['Medicine', 'gray'],
  LAB: ['Lab', 'gray'], RESULT: ['Result', 'blue'], OPD: ['OPD', 'blue'], PRESCRIPTION: ['Prescription', 'gray'], BLOOD: ['Blood', 'red'], ALERT: ['Alert', 'red'], SURGERY: ['Surgery', 'amber'], DISCHARGE: ['Discharge', 'green'], EXIT: ['Exit', 'green'],
};

export const DischargedStayView: React.FC<{ admissionId: string; onBack: () => void }> = ({ admissionId, onBack }) => {
  const [d, setD] = useState<DischargedStayDetail | null>(null);
  const [error, setError] = useState('');
  const v2 = useUiPrefs().theme === 'v2';
  useEffect(() => {
    ipdService.getDischargedStay(admissionId).then(setD)
      .catch((e) => setError((e as { response?: { data?: { error?: string } } })?.response?.data?.error || 'The stay could not be loaded.'));
  }, [admissionId]);

  const back = <div><HmsButton size="sm" variant="ghost" icon={ArrowLeft} onClick={onBack}>Back to the list</HmsButton></div>;
  if (error) return <>{back}<HmsNotice tone="red">{error}</HmsNotice></>;
  if (!d) return <>{back}<HmsEmpty>Loading the stay…</HmsEmpty></>;

  // the timeline grouped by day
  const days: [string, DischargedStayDetail['timeline']][] = [];
  for (const e of d.timeline) {
    const k = new Date(e.at).toDateString();
    const last = days[days.length - 1];
    if (last && last[0] === k) last[1].push(e); else days.push([k, [e]]);
  }
  const m = d.money;
  // new look: print the signed summary the patient takes home (docs/HEALTHRAY_GAP.md section 18)
  const printSummary = () => {
    const s = d.summary;
    if (!s) return;
    const w = window.open('', '_blank', 'width=800,height=900');
    if (!w) return setError('Allow pop-ups to print the discharge summary.');
    w.document.write(dischargeSummaryHtml({
      hospital: brandName('North Hospital'), number: d.admissionNumber, patient: d.patient, uhid: d.uhid, admissionNumber: d.admissionNumber, ward: d.ward,
      consultant: d.consultant ? `Dr. ${d.consultant}` : '—', admitted: day(d.admittedAt), discharged: d.inHospital ? 'Still in hospital' : day(d.dischargedAt),
      condition: s.condition, finalDiagnosis: s.finalDiagnosis || d.diagnosis, course: s.course, procedures: s.procedures, investigations: s.investigations,
      medicines: s.medicines.map((x) => ({ name: x.name || x.medicine || '', dose: x.dose, frequency: x.frequency, duration: x.duration })),
      diet: '', activity: '', redFlags: '', followUpDate: s.followUpDate ? day(s.followUpDate) : '', followUp: s.followUp,
      signedBy: s.signedBy, signedAt: s.signedAt ? `${day(s.signedAt)} ${time(s.signedAt)}` : '',
    }));
    w.document.close();
  };
  return (
    <>
      {back}
      <HmsSection title={`${d.patient} · ${d.uhid} · ${d.admissionNumber}`}>
        <HmsStatStrip items={[
          { label: 'Stay', value: `${d.days ?? '—'} day${d.days === 1 ? '' : 's'}`, note: `${day(d.admittedAt)} to ${d.inHospital ? 'now' : day(d.dischargedAt)}` },
          { label: d.inHospital ? 'Status' : 'How they left', value: d.inHospital ? `In hospital · ${d.howLeftLabel}` : d.howLeftLabel, note: d.ward },
          { label: 'Consultant', value: d.consultant ? `Dr. ${d.consultant}` : '—', note: d.diagnosis || 'Diagnosis not recorded' },
          m.state === 'DUE' ? { label: 'Bill', value: `${rs(m.amount)} due`, note: 'Still to collect', tone: 'red' }
            : m.state === 'REFUND' ? { label: 'Bill', value: `${rs(m.amount)} refund`, note: 'Owed to the patient', tone: 'amber' }
              : { label: 'Bill', value: 'Fully paid', note: 'Nothing due', tone: 'green' },
        ]} />
      </HmsSection>

      <HmsNotice tone="blue">Read only: this is the record of what was done for the patient, from OPD to discharge. Nothing can be changed here.</HmsNotice>

      {!!d.precautions?.length && (
        <HmsSection title="Precautions for this patient" defaultOpen>
          {d.precautions.map((p, i) => (
            <HmsRow key={p.label} last={i === d.precautions!.length - 1} label={p.label}
              value={p.tone === 'gray' ? p.value : <HmsBadge tone={p.tone}>{p.value}</HmsBadge>} />
          ))}
        </HmsSection>
      )}

      <HmsSection title="Discharge summary" defaultOpen
        right={v2 && d.summary?.signed && <HmsButton size="sm" icon={Printer} onClick={printSummary}>Print discharge summary</HmsButton>}>
        {!d.summary ? <HmsRow label={d.inHospital ? 'Not written yet: the patient is still in hospital' : 'No discharge summary was written'} last /> : <>
          <HmsRow label="Final diagnosis" hint={d.summary.finalDiagnosis || '—'} value={<HmsBadge tone={d.summary.signed ? 'green' : 'amber'}>{d.summary.signed ? 'SIGNED' : 'NOT SIGNED'}</HmsBadge>} />
          <HmsRow label="Course in hospital" hint={d.summary.course || '—'} />
          {d.summary.procedures && <HmsRow label="Procedures" hint={d.summary.procedures} />}
          {d.summary.investigations && <HmsRow label="Key findings" hint={d.summary.investigations} />}
          <HmsRow label="Condition at discharge" value={d.summary.condition} />
          <HmsRow label="Medicines to take home" hint={d.summary.medicines.length
            ? d.summary.medicines.map((x) => [x.name || x.medicine, x.dose, x.frequency, x.duration].filter(Boolean).join(' ')).join(' · ') : 'None'} />
          <HmsRow label="Follow-up" hint={`${d.summary.followUpDate ? `${day(d.summary.followUpDate)} · ` : ''}${d.summary.followUp || '—'}`} />
          <HmsRow last label="Written and signed"
            hint={`${d.summary.writtenBy ? `Written by ${d.summary.writtenBy}` : ''}${d.summary.signed ? `${d.summary.writtenBy ? ' · ' : ''}signed by ${d.summary.signedBy}${d.summary.signedAt ? `, ${day(d.summary.signedAt)} ${time(d.summary.signedAt)}` : ''}` : ''}` || '—'} />
        </>}
      </HmsSection>

      <HmsSection title={`What happened, OPD to discharge, day by day (${d.timeline.length})`} defaultOpen>
        {days.map(([k, evs]) => (
          <div key={k}>
            <div style={{ padding: '8px 14px', background: HMS.subtle, borderBottom: `1px solid ${HMS.divider}`, fontSize: '12px', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: HMS.label }}>
              {dayLabel(evs[0].at)}
            </div>
            {evs.map((e, i) => (
              <HmsRow key={`${e.at}-${i}`}
                label={<span style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
                  <span style={{ fontSize: '12px', color: HMS.textSecondary, minWidth: '64px' }}>{time(e.at)}</span>
                  <HmsBadge tone={KIND[e.kind]?.[1] || 'gray'}>{(KIND[e.kind]?.[0] || e.kind).toUpperCase()}</HmsBadge>
                  {e.title}
                </span>}
                hint={[e.detail, e.by && `by ${e.by}`].filter(Boolean).join(' · ') || undefined}
              />
            ))}
          </div>
        ))}
      </HmsSection>

      {d.account && <PatientBillBreakdown uhid={d.uhid} patientName={d.patient} money={rs} account={d.account} defaultOpen={false} />}

      <HmsSection title="Medical records" defaultOpen={false}>
        {!d.records ? <HmsRow label="No records dossier" last /> : <>
          <HmsRow label="Dossier" value={d.records.dossierNumber} hint={d.records.status} />
          <HmsRow label="Diagnosis code (ICD-10)" value={d.records.icd10 || '—'} hint={d.records.icd10Description || undefined} />
          <HmsRow last label="DRG" value={d.records.drg || '—'} />
        </>}
      </HmsSection>
    </>
  );
};
