// IPD redesign (docs/HEALTHRAY_GAP.md section 18): stay stages, the bed board of bed cards, the chart grid (vitals and
// medication chart) at the top of the patient record, Admit as the main button, the discharge summary print, a short
// rail with sub-tabs. New look only; the old look stays, and the only new server calls are the record's own vitals and
// dose lists, read for the chart grid.
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ PASSED: ${message}`);
  }
}
const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf-8');
const DIR = 'src/pages/ipd';
const BASE = '0b2ad38';

console.log('🧪 IPD REDESIGN\n');

/* ---------- I1: rules in one pure file ---------- */
const R = await import('../src/pages/ipd/ipdRules');
assert(!/^import (?!type)/m.test(read(`${DIR}/ipdRules.ts`)), 'rules file imports types only');
assert(R.STAY_STAGES.map((s) => `${s.label}:${s.state}`).join(',') === 'Admitted:new,In care:engaged,Discharge pending:checkout,Discharged:done', 'stages and colours');

const now = new Date(2026, 11, 4, 14, 0);
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600000).toISOString();
const stay = (status: string, admittedHoursAgo: number, dischargeDate: string | null = null) => ({ status, admissionDate: hoursAgo(admittedHoursAgo), dischargeDate });
assert(R.stayStage(stay('ADMITTED', 3), now) === 'admitted', 'in hospital under 24 hours: Admitted');
assert(R.stayStage(stay('ADMITTED', 30), now) === 'care' && R.stayStage(stay('IN_OT', 2), now) === 'care' && R.stayStage(stay('POST_OP', 50), now) === 'care', 'longer, or in theatre / recovery: In care');
assert(R.stayStage(stay('DISCHARGE_INITIATED', 2), now) === 'pending', 'discharge started: Discharge pending (even on the first day)');
assert(R.stayStage(stay('DISCHARGED', 90, hoursAgo(2)), now) === 'discharged' && R.stayStage(stay('LAMA', 90, hoursAgo(1)), now) === 'discharged', 'left today (any way out): Discharged');
assert(R.stayStage(stay('DISCHARGED', 90, hoursAgo(30)), now) === null, 'left before today: no stage');

// vitals grid: the last 6 readings, oldest first, out-of-range cells marked
const v = (h: number, p: Partial<Record<string, unknown>> = {}) => ({ recordedAt: hoursAgo(h), systolicBp: 120, diastolicBp: 80, pulseBpm: 80, heartRateBpm: 80,
  respiratoryRate: 16, respiratoryRateBpm: 16, temperatureF: '98.6', spo2Percent: 98, painScore: 1, mewsScore: 1, ...p });
const vg = R.vitalsGrid([v(1, { pulseBpm: 120, mewsScore: 4 }), v(2), v(3), v(4), v(5), v(6), v(7, { spo2Percent: 80 })] as never, now);
assert(vg.times.length === 6 && vg.times[5] === '13:00' && vg.times[0] === '08:00', 'vitals grid: the last 6 readings, oldest first');
assert(vg.rows.map((r) => r.label).join(',') === 'BP,Pulse,Resp,Temp °F,SpO₂ %,Pain,MEWS', 'vitals grid rows');
const cell = (label: string, i: number) => vg.rows.find((r) => r.label === label)!.cells[i];
assert(cell('Pulse', 5).text === '120' && cell('Pulse', 5).flag && !cell('Pulse', 4).flag && cell('MEWS', 5).flag, 'a high pulse and a MEWS of 4 are marked');
assert(!vg.rows.find((r) => r.label === 'SpO₂ %')!.cells.some((c) => c.flag), 'the 7th reading back is not shown');
assert(cell('BP', 0).text === '120/80', 'BP shows systolic/diastolic');
assert(R.vitalsGrid([v(30)] as never, now).times[0] === '03 Dec 08:00', 'a reading from another day shows its date');
assert(R.vitalsGrid([], now).times.length === 0, 'no readings: an empty grid');

// medication chart: drugs × today's dose times
const dose = (name: string, h: number, status: string) => ({ medicationOrderId: name, medicationName: name, dosage: '1 g', route: 'IV', scheduledTime: new Date(2026, 11, 4, h, 0).toISOString(), status });
const mc = R.medicationChart([dose('Ceftriaxone', 6, 'GIVEN'), dose('Ceftriaxone', 22, 'SCHEDULED'), dose('Paracetamol', 6, 'GIVEN'), dose('Paracetamol', 12, 'SCHEDULED'),
  dose('Paracetamol', 18, 'HELD_BY_DOCTOR'), dose('Pantoprazole', 6, 'MISSED'), { ...dose('Old', 6, 'GIVEN'), scheduledTime: new Date(2026, 11, 3, 6, 0).toISOString() }] as never, now);
assert(mc.slots.join(',') === '06:00,12:00,18:00,22:00', 'medication chart: today\'s dose times in order');
assert(mc.rows.map((r) => r.label).join(',') === 'Ceftriaxone 1 g,Paracetamol 1 g,Pantoprazole 1 g', 'one row per drug, yesterday\'s doses left out');
const mrow = (n: string) => mc.rows.find((r) => r.label.startsWith(n))!.cells.map((c) => c?.text || '·').join(',');
assert(mrow('Ceftriaxone') === 'Given,·,·,Due', 'given, and a dose still to come is Due');
assert(mrow('Paracetamol') === 'Given,Overdue,Held,·', 'a past dose not given is Overdue; held by the doctor is Held');
assert(mrow('Pantoprazole') === 'Missed,·,·,·', 'missed');

// discharge summary print
const ds = R.dischargeSummaryHtml({ hospital: 'North <H>', number: 'DS-1', patient: 'Asha & Co', uhid: 'U1', admissionNumber: 'IPD-9', ward: 'Ward 2A', consultant: 'Dr. Rao',
  admitted: '01 Dec 2026', discharged: '04 Dec 2026', condition: 'Stable', finalDiagnosis: 'Pneumonia', course: 'Line one\nLine two', procedures: '', investigations: 'CXR clear',
  medicines: [{ name: 'Amoxicillin', dose: '500 mg', frequency: 'TDS', duration: '5 days' }], diet: 'Soft', activity: 'Rest', redFlags: 'Fever', followUpDate: '11 Dec 2026',
  followUp: 'OPD', signedBy: 'Dr. Rao', signedAt: '04 Dec 2026 10:00' });
assert(ds.includes('Discharge summary') && ds.includes('Pneumonia') && ds.includes('Amoxicillin') && ds.includes('11 Dec 2026') && /signature/i.test(ds) && ds.includes('window.print()'), 'discharge summary: diagnosis, medicines, follow-up, signature, prints');
assert(ds.includes('North &lt;H&gt;') && ds.includes('Asha &amp; Co') && !ds.includes('<H>') && ds.includes('Line one<br>Line two'), 'discharge summary escapes text and keeps line breaks');
assert(!ds.includes('Procedures'), 'empty parts are left out');

// record tabs (decision 4 Dec 2026): one area of the record at a time, opening where the role works
assert(R.RECORD_TABS.map((t) => t.label).join(',') === 'Summary,Nursing,Doctor,Medicines,Tests,Bill & papers,Discharge', 'record tabs');
assert(R.recordTabsFor(undefined).length === 7 && R.recordTabsFor(true).join(',') === 'summary,doctor,medicines,tests,nursing,discharge'
  && R.recordTabsFor('assistant').join(',') === 'summary,doctor,nursing', 'a care-team doctor without an IPD posting and an assistant get fewer tabs');
assert(R.firstRecordTab('NURSE', 'care', undefined) === 'nursing' && R.firstRecordTab('WARD_MANAGER', 'care', undefined) === 'nursing', 'a nurse opens on Nursing');
assert(R.firstRecordTab('DOCTOR', 'care', undefined) === 'doctor' && R.firstRecordTab('DOCTOR_ASSISTANT', 'rounds', 'assistant') === 'doctor', 'a doctor opens on Doctor');
assert(R.firstRecordTab('NURSE', 'medication', undefined) === 'medicines' && R.firstRecordTab('NURSE', 'rounds', undefined) === 'doctor', 'Medication and Doctor rounds open their own tab');
assert(R.firstRecordTab('DEPARTMENT_ADMIN', 'care', undefined) === 'summary' && R.firstRecordTab('CASHIER', 'medication', 'assistant') === 'summary', 'anyone else, or a tab they do not have: Summary');

/* ---------- I2: bed board ---------- */
const bb = read(`${DIR}/IpdBedBoard.tsx`);
assert(/stayStage\(/.test(bb) && /aria-label=\{/.test(bb) && /Free/.test(bb) && /onAdmit/.test(bb) && /onOpen\(/.test(bb), 'bed board: bed cards by stage; a free bed admits, an occupied one opens the record');
assert(!/(ipdService|api)\.\w+\(/.test(bb), 'bed board: no server calls of its own');

/* ---------- I3: chart grid ---------- */
const cg = read(`${DIR}/IpdChartGrid.tsx`);
assert(/ipdService\.getVitals\(/.test(cg) && /ipdService\.getMarRecords\(/.test(cg) && /vitalsGrid\(/.test(cg) && /medicationChart\(/.test(cg), 'chart grid: the record\'s vitals and doses as grids');
assert(/<table/.test(cg) && /<th scope="col"/.test(cg) && /<th scope="row"/.test(cg), 'chart grid: real tables with headers');
assert((cg.match(/ipdService\.\w+\(/g) || []).every((c) => /getVitals|getMarRecords/.test(c)), 'chart grid: reads only, nothing written');

/* ---------- I4: workspace ---------- */
const ws = read(`${DIR}/IpdDashboard.tsx`);
assert(/\{!v2 && \(?\s*<HmsKpiRow/.test(ws), 'KPI cards only in the old look');
assert(/navGroups=\{v2 \? v2Nav : navGroups\}/.test(ws) && /activeKey=\{v2 \? parent : activeTab\}/.test(ws), 'short menu in the new look');
assert(/const V2_SECTIONS = \['beds', 'medication', 'rounds', 'discharged', 'bed-requests'\] as const;/.test(ws), 'menu: Ward, Medication, Doctor rounds, Discharged, Bed management');
assert(ws.includes("['Ward sections', [") && ws.includes("['Bed management sections', [") && ws.includes('<HmsSubTabs label={subTabs[0]}'), 'sub-tabs inside Ward and Bed management');
// one chip group on the bed board (beds and stages together, one choice at a time), not a second row over it
assert(!/label="Stay stages"/.test(ws) && /key=\{`board-\$\{stage\}`\}/.test(ws), 'workspace: no separate stage chip row; a stage link resets the board');
assert((bb.match(/<HmsCountChips/g) || []).length === 1 && /label="Bed filter"/.test(bb) && /STAY_STAGES\.map/.test(bb) && /'Discharged today'/.test(bb),
  'bed board: one chip group: All beds, Free, the stages, MEWS >= 4, Discharged today');
assert(/<IpdBedBoard/.test(ws) && /<IpdChartGrid/.test(ws), 'bed board and chart grid in the new look');
assert(/label: v2 \? 'Admit' : 'Admit patient'.*primary: true, shortcutKey: 'N'/.test(ws), 'Admit is the main button');
assert(/Code Blue in progress/.test(ws), 'Code Blue still shows on every ward station');
const lists = (ws.match(/<HmsMasterDetail/g) || []).length;
assert(lists > 0 && (ws.match(/layout=\{v2 \? 'table' : undefined\}/g) || []).length === lists && (ws.match(/tableHeaders=\{/g) || []).length === lists, 'every IPD list is a table in the new look');

const bs = read(`${DIR}/BedStatusBoard.tsx`);
assert(/layout=\{v2 \? 'table' : undefined\}/.test(bs) && /tableHeaders=\{/.test(bs), 'Bed status: a table in the new look');

// the record in the new look: a compact facts line, then tabs; the discharge desk is a tab, not a footer button
assert(/<HmsSubTabs label="Record sections"/.test(ws) && /firstRecordTab\(/.test(ws) && /recordTabsFor\(/.test(ws), 'record: tabs, opening on the tab for the role');
assert(/v2 \? <RecordFacts/.test(ws) && /\{!v2 && limited !== 'assistant' && \(\s*<HmsDetailFooter/.test(ws), 'record: one facts line instead of four tiles; no footer button in the new look');

// the tab row sticks flush to the top of the record (over the body's 20px padding), so nothing shows above it
assert(/position: 'sticky', top: '-20px', paddingTop: '20px'/.test(ws), 'record: the tab row covers the gap above it when stuck');
// Summary in the new look: plain cards with a heading, no collapsible sections
assert(/export const RecordCard/.test(cg) && !/HmsSection/.test(cg), 'chart grid: cards, not a collapsible section');
const summary = ws.slice(ws.indexOf('summary: <><IpdChartGrid'), ws.indexOf('discharge: <DischargeSection admission={a} onChanged={onChanged} />'));
assert(/<RecordCard title="Admission"/.test(ws) && /<RecordCard title="Care team"/.test(ws) && !/admissionSection|careTeam\}/.test(summary), 'Summary: Admission and Care team as cards, not the old sections');
// Nursing (and the other task tabs) in the new look: task cards with a one-line hint; the open task is a RecordCard with a Close button
const taskV2 = ws.slice(ws.indexOf('const TaskSection'), ws.indexOf('/** New look: the record'));
assert(/hint\?: string/.test(ws) && /<RecordCard flush title=\{active\.label\}/.test(taskV2) && /if \(v2\) \{[\s\S]*aria-expanded=\{t\.form \? current === t\.key : undefined\}[\s\S]*<\/RecordCard>/.test(taskV2) && /Close/.test(taskV2), 'task tabs: task cards, the open form in a card with Close');
assert(/hint: 'Record a reading; MEWS is worked out for you'/.test(ws), 'Nursing: each task says what it does');
assert(/<HmsSection title=\{title\}>\{inner\}<\/HmsSection>/.test(taskV2), 'old look: task sections unchanged');
// the record's tab row never shows its own little scrollbar (the tabs' -1px overlap made it scroll by 1px)
assert(/\.ipd-record-tabs \[role="tablist"\] \{ overflow-y: hidden; \}/.test(ws) && /className="ipd-record-tabs"/.test(ws), 'record: no stray scrollbar beside the tabs');

/* ---------- I6: second pass (4 Dec 2026): work boards, ward dropdown, discharged and bed management in the new look ---------- */
// medicine round: every patient's doses today, sorted by time; Overdue / Due now (next hour) / Later today / Done
const rdose = (min: number, status = 'SCHEDULED', name = 'Paracetamol') => ({ medicationOrderId: name, medicationName: name, dosage: '500 mg', route: 'Oral',
  scheduledTime: new Date(now.getTime() + min * 60000).toISOString(), status, administeredTime: null, administeredByName: null, isHighAlert: false, isNarcotic: false });
const pa = { id: 'a1', patientName: 'Asha', bedNumber: 'B1', wardName: 'W1' };
const pb = { id: 'a2', patientName: 'Bala', bedNumber: 'B2', wardName: 'W1' };
const mr = R.medRound([{ a: pa, doses: [rdose(-90), rdose(30), rdose(240), rdose(-30, 'GIVEN')] }, { a: pb, doses: [rdose(-10), rdose(-26 * 60)] }] as never, now);
assert(mr.map((x: { state: string }) => x.state).join(',') === 'overdue,done,overdue,now,later', 'medicine round: today only, by time, Overdue / Done / Due now / Later today');
assert(mr[0].admissionId === 'a1' && mr[0].patient === 'Asha' && mr[0].bed === 'B1' && mr[2].patient === 'Bala', 'medicine round: each dose knows its patient and bed');
assert(R.MED_ROUND_FILTERS.map((f: { key: string }) => f.key).join(',') === 'give,later,done,all', 'medicine round chips: To give now, Later today, Done, All');
assert(R.medRoundMatch('give', 'overdue') && R.medRoundMatch('give', 'now') && !R.medRoundMatch('give', 'later') && R.medRoundMatch('all', 'done'), 'To give now = overdue + due in the next hour');
// doctor round list: seen today or not, the last round and who wrote it
const rd = (h: number, by: string) => ({ roundTimestamp: hoursAgo(h), doctorName: by });
const seen = R.roundStatus([rd(30, 'Dr A'), rd(3, 'Dr B')] as never, now);
assert(seen.seenToday && seen.by === 'Dr B' && seen.last?.getTime() === new Date(hoursAgo(3)).getTime(), 'round list: the latest round, seen today');
assert(!R.roundStatus([rd(30, 'Dr A')] as never, now).seenToday && R.roundStatus([] as never, now).last === null, 'round list: no round today = Not seen today');

const wb = read(`${DIR}/IpdWorkBoards.tsx`);
assert(/export const IpdMedRound/.test(wb) && /export const IpdRoundList/.test(wb), 'work boards: medicine round and doctor round list');
assert((wb.match(/\bipdService\.(\w+)\(/g) || []).map((m) => m).sort().join(' ') === 'ipdService.getCrossConsultations( ipdService.getMarRecords( ipdService.getRounds(',
  'work boards: only the record\'s own reads (doses, rounds) and the consult list');
assert(/renderRecord: \(a: Adm\) => React\.ReactNode/.test(wb) && !/from '\.\/IpdDashboard'/.test(wb), 'work boards: the record comes in from the workspace (no circular import)');
assert(/v2 && activeTab === 'medication'\) view = <IpdMedRound/.test(ws) && /v2 && activeTab === 'rounds'\) view = <IpdRoundList/.test(ws), 'workspace: Medication and Doctor rounds open their own boards (new look)');
assert(/focus="medication"/.test(ws) && /focus="rounds"/.test(ws), 'workspace: the board opens the record on Medicines / Doctor');

// Inpatients: wards in one dropdown (new look); chips keep All, MEWS, High risk, MLC
assert(/aria-label="Ward"/.test(ws) && /All wards/.test(ws) && /\.\.\.\(v2 \? \[\] : wards\.map/.test(ws), 'Inpatients: ward dropdown in the new look, ward chips in the old');

// Discharged patients (shared with Billing and My patients): a table with chips in the new look
const dpv = read('src/components/discharge/DischargedPatientsView.tsx');
assert(/if \(v2\)/.test(dpv) && /<HmsTable/.test(dpv) && /<HmsCountChips/.test(dpv) && /<HmsSection/.test(dpv), 'Discharged: table + chips in the new look, the old section kept');
// Bed management: Bed requests as a table with stage chips, Ward managers as a table
const brv = read(`${DIR}/BedRequestsView.tsx`);
assert(/if \(v2\)/.test(brv) && /<HmsTable/.test(brv) && /label="Bed request stage"/.test(brv) && /Reserve a bed/.test(brv), 'Bed requests: stage chips + table with Reserve on the row (new look)');
const wmv = read(`${DIR}/WardManagersView.tsx`);
assert(/if \(v2\)/.test(wmv) && /<HmsTable/.test(wmv), 'Ward managers: a table (new look)');

/* ---------- I5: discharge summary print ---------- */
const dsec = read(`${DIR}/DischargeSection.tsx`);
assert(/dischargeSummaryHtml\(/.test(dsec) && /v2 && summary\?\.isDigitallySigned &&/.test(dsec) && /Print discharge summary/.test(dsec), 'record: print the discharge summary once it is signed (new look)');
const dsv = read('src/components/discharge/DischargedStayView.tsx');
assert(/dischargeSummaryHtml\(/.test(dsv) && /v2 && d\.summary\?\.signed &&/.test(dsv) && /Print discharge summary/.test(dsv), 'discharged stay: print the signed discharge summary (new look)');

/* ---------- gap §30.6 (9 Dec 2026): no made-up facts, no claims, Other discharge reaches the server ---------- */
const INVENTED = ['Main North Concourse Gate 1', 'Nutritious, high-protein', 'Normal ambulation as tolerated', 'Seek immediate emergency room care',
  'Review in OPD Room 204', "'After food'", 'Attendant opted for alternative', "'Spouse / Sibling'", "'Ward Bedside Locker Area'", '1 travel bag, slippers',
  "'Cardiopulmonary Arrest'", 'Septic Shock with Multi-Organ', 'Severe Community-Acquired', "'Attendant / Mortuary Assistant'", 'Cold Chamber 04',
  'All India Institute of Medical Sciences', 'Paramedic R. S. Rao', "'J18.9'", "'Pneumonia, unspecified organism'", 'DRG-194', 'Rack B, Shelf 4',
  'Severe symptomatic anemia', 'None, patient comfortable', 'Sudden fever spike', 'Transfusion clamped instantly', 'Mid-stay clinical necessity',
  "useState<string>('25000')", 'Clinical condition step-up', "useState('1500.00')", "useState('800.00')", 'Attendant on record', "|| '1 Tab'",
  'Normal findings recorded.', 'Report verified and available.', "useState<string>('1-0-1 (BID)')", "useState<string>('5 Days')",
  // follow-up 9 Dec 2026: vitals start blank, no made-up cross-match, no claim the blood bank was told
  "temp: '98.6'", "'120/80'", "bp: '122/80'", 'useState(120)', 'useState<number>(120)', "useState('98.6')", "useState<string>('98.6')", "|| 'XM-COMPATIBLE'",
  'Blood bank alerted', 'the blood bank has been alerted', 'Unit returned to Blood Bank for coombs', 'will be sent to Blood Bank for hemolytic workup'];
const CLAIMS = ['NABH Statutory 3-Gate', 'NABH / JCI compliance', 'NABH & JCI Standard Accredited', 'Plot 44, Medical Enclave', 'NABH Red Flags'];
const IPD_FILES = ['DischargeSection', 'DischargeDeskModal', 'InvestigationSections', 'BloodTransfusionModal', 'RunningLedgerModal', 'NursingSections',
  'BedTransferModal', 'DoctorSections', 'CrossConsultationModal', 'InpatientInvestigationModal', 'VitalsSection', 'InpatientVitalsModal'].map((f) => read(`${DIR}/${f}.tsx`)).join('\n');
for (const t of INVENTED) assert(!IPD_FILES.includes(t), `forms start blank, no made-up "${t}"`);
for (const t of CLAIMS) assert(!IPD_FILES.includes(t), `no accreditation or address claim "${t}"`);
const desk = read(`${DIR}/DischargeDeskModal.tsx`);
assert(!/useState<boolean>\(true\)/.test(desk), 'old discharge desk: no box starts ticked (staff tick what they did)');
assert(!/signed by \$\{admission\.doctor\}/.test(desk) && !/signed by \$\{admission\.doctor\}/.test(read(`${DIR}/DischargeSection.tsx`)), 'signing a summary does not write a note naming the doctor');
assert(!/PronouncedBy: \w+ \|\| admission\.doctor/.test(desk + read(`${DIR}/DischargeSection.tsx`)), 'death: pronounced by is not filled with the admitting doctor');

const svcSrc = read('src/services/ipdService.ts');
assert(!svcSrc.includes('/non-standard/`') && (svcSrc.match(/\/non-standard-discharge\/`/g) || []).length === 2, 'Other discharge: reads and records at the server address');
const NS = await import('../src/services/ipdNonStandard');
const ns = (p: Record<string, unknown>) => NS.toServerNonStandard(p);
assert(ns({ dischargeType: 'LAMA' }).dischargeType === 'LAMA_DAMA' && ns({ dischargeType: 'DAMA' }).dischargeType === 'LAMA_DAMA'
  && ns({ dischargeType: 'EXPIRED' }).dischargeType === 'DECEASED' && ns({ dischargeType: 'TRANSFERRED_OUT' }).dischargeType === 'TRANSFER_OUT'
  && ns({ dischargeType: 'ABSCONDED' }).dischargeType === 'ABSCONDED', 'Other discharge: types sent as the server names them');
const lama = ns({ dischargeType: 'LAMA', lamaReason: 'r', lamaAttendantName: 'n', lamaAttendantPhone: 'p', lamaAttendantRelationship: 'rel', lamaClinicalRisksExplained: true });
assert(lama.lamaReason === 'r' && lama.attendantName === 'n' && lama.attendantContact === 'p' && lama.attendantRelationship === 'rel' && lama.clinicalRisksExplained === true
  && !('lamaAttendantName' in lama), 'LAMA: fields sent under the server keys');
const abs = ns({ dischargeType: 'ABSCONDED', abscondedLastSeenLocation: 'l', abscondedSecurityInformed: true, abscondedPoliceDdNumber: 'd', abscondedBelongingsInventory: 'b' });
assert(abs.lastSeenLocation === 'l' && abs.securityOfficerNotified === 'Security informed' && abs.policeDdNumber === 'd' && abs.belongingsInventory === 'b', 'Absconded: fields sent under the server keys');
assert(!('securityOfficerNotified' in ns({ dischargeType: 'ABSCONDED', abscondedSecurityInformed: false })), 'Absconded: security not ticked, nothing claimed');
const dead = ns({ dischargeType: 'EXPIRED', expiredImmediateCause: 'i', expiredAntecedentCause: 'a', expiredUnderlyingCause: 'u', expiredMccdNumber: 'm', expiredMortuaryColdRoomNumber: 'c' });
assert(dead.immediateCause === 'i' && dead.antecedentCause === 'a' && dead.underlyingCause === 'u' && dead.mccdFormNumber === 'm' && dead.mortuaryFreezer === 'c', 'Death: fields sent under the server keys');
const tr = ns({ dischargeType: 'TRANSFERRED_OUT', transferReceivingHospital: 'h', transferAcceptingDoctor: 'd', transferAmbulanceTier: 't', transferParamedicHandover: 'p' });
assert(tr.receivingHospital === 'h' && tr.receivingDoctorContact === 'd' && tr.ambulanceType === 't' && tr.paramedicInCharge === 'p', 'Transfer out: fields sent under the server keys');
const back = NS.fromServerNonStandard<{ dischargeType: string; departureTimestamp: string }>({ id: 'x', dischargeType: 'DECEASED', incidentTimestamp: '2026-12-09T10:00:00Z' });
assert(back.dischargeType === 'EXPIRED' && back.departureTimestamp === '2026-12-09T10:00:00Z', 'Other discharge: the server record read back in the screen names');

// follow-up 9 Dec 2026: DAMA kept apart from LAMA; who pronounced death, the MCCD and who took the body are saved
assert(ns({ dischargeType: 'DAMA' }).againstAdvice === 'DAMA' && ns({ dischargeType: 'LAMA' }).againstAdvice === 'LAMA'
  && !('againstAdvice' in ns({ dischargeType: 'EXPIRED' })), 'LAMA / DAMA: which one is sent');
const dead2 = ns({ dischargeType: 'EXPIRED', expiredPronouncedBy: 'Dr R', expiredMccdIssued: true, expiredBodyHandedOverTo: 'Son' });
assert(dead2.pronouncedBy === 'Dr R' && dead2.mccdIssued === true && dead2.bodyHandedOverTo === 'Son', 'Death: pronounced by, MCCD issued and body handed over to are sent');
assert(NS.fromServerNonStandard<{ dischargeType: string }>({ dischargeType: 'LAMA_DAMA', against_advice: 'DAMA' }).dischargeType === 'DAMA'
  && NS.fromServerNonStandard<{ dischargeType: string }>({ dischargeType: 'LAMA_DAMA', against_advice: '' }).dischargeType === 'LAMA', 'LAMA / DAMA: read back as the one recorded');
// transfusion reaction: the two blood-bank boxes are the nurse's ticks, in both looks
const txNew = read(`${DIR}/InvestigationSections.tsx`), txOld = read(`${DIR}/BloodTransfusionModal.tsx`);
assert(/bloodBankNotified: bbNotified, unitReturned/.test(txNew) && /label="Blood bank told about the reaction"/.test(txNew), 'reaction (new look): blood bank boxes ticked by the nurse');
assert(/bloodBankNotified,\s*unitReturned,/.test(txOld) && /setBloodBankNotified\(e\.target\.checked\)/.test(txOld) && /t\.unitReturnedForInvestigation &&/.test(txOld), 'reaction (old look): blood bank boxes ticked by the nurse, shown only when ticked');
// transfusion start: the second nurse is chosen from the IPD ward's nurses and sent by id, in both looks
assert(/nurseWitnessId: witness,/.test(txNew) && /if \(!witness\) \{ setError\(/.test(txNew) && /getIpdNurses\(\)/.test(txNew), 'transfusion (new look): the second nurse is chosen and required');
assert(/nurseWitnessId: witnessNurseId,/.test(txOld) && /if \(!witnessNurseId\) \{/.test(txOld) && /getIpdNurses\(\)/.test(txOld) && !/witnessNurseName/.test(txOld), 'transfusion (old look): the second nurse is chosen and required');
// high-alert / controlled dose: the second nurse is chosen from the IPD nurses and sent by id, in both looks (never a typed name)
const marNew = read(`${DIR}/MedicationSections.tsx`), marOld = read(`${DIR}/EMarAdministrationModal.tsx`);
assert(/dualWitnessNurseId: witness \}/.test(marNew) && /getIpdNurses\(\)/.test(marNew) && !/dualWitnessName/.test(marNew), 'eMAR (new look): the second nurse is chosen, sent by id');
assert(/dualWitnessNurseId: dualWitnessNurseName \}/.test(marOld) && /getIpdNurses\(\)/.test(marOld) && !/dualWitnessName:/.test(marOld) && !/type="text"\s*required\s*placeholder="e\.g\. Staff Nurse/.test(marOld), 'eMAR (old look): the second nurse is chosen, sent by id');
// old cleaning screen: the tick names the server checks
assert(/linenChanged: linenReplaced/.test(desk) && /disinfected: railsWiped/.test(desk) && /uvCycle: uvCycleDone/.test(desk) && !/railsAndSideTablesWiped/.test(desk), 'old cleaning screen sends the checklist names the server checks');

const dash = read(`${DIR}/IpdDashboard.tsx`);
assert(/const SEES_DISCHARGED: string\[\] = \[[^\]]*'DEPARTMENT_ADMIN'/.test(dash), 'Discharged patients: the IPD department admin (MRD) sees the tab');
assert(/requested !== 'discharged' \|\| seesDischarged/.test(dash), 'Discharged patients: typing the tab in the address does not open it for others');

// F12 (14 Dec 2026): the discharge summary's take-home medicine box searches the pharmacy formulary (free text still allowed)
{
  const dis = read(`${DIR}/DischargeSection.tsx`);
  assert(/ipdService\.searchFormulary\(/.test(dis), 'F12: the take-home medicine box searches the pharmacy formulary');
  assert(/<datalist id="discharge-home-formulary">/.test(dis) && /list="discharge-home-formulary"/.test(dis), 'F12: the matches show under the Medicine box');
  assert(/value\.trim\(\)\.length >= 2/.test(dis.slice(dis.indexOf('const typeHomeMed'))), 'F12: the search starts after 2 letters');
  assert(/const line = homeLine\(\);\s*if \(!line\) return;/.test(dis), 'F12: any typed medicine can still be added (not only formulary ones)');
}

// F13 (14 Dec 2026): a take-home medicine typed into the boxes but not added with "+ Add" is saved with the summary, not dropped
{
  const dis = read(`${DIR}/DischargeSection.tsx`);
  const save = dis.slice(dis.indexOf('const saveSummary'), dis.indexOf('const exit = '));
  assert(/const homeLine = \(\)/.test(dis), 'F13: one helper turns the typed boxes into a medicine line');
  assert(/const pending = homeLine\(\)/.test(save) && /dischargeMedications: pending \? \[\.\.\.meds, pending\] : meds/.test(save), 'F13: Save draft and Sign include a typed medicine that was not added');
  assert(/if \(ok && pending\)/.test(save), 'F13: the boxes clear once that medicine is saved');
}

/* ---------- safety net: same server calls ---------- */
const calls = (src: string) => [...new Set([...src.matchAll(/\b(ipdService|cosignService|api)\.(\w+)\(/g)].map((m) => `${m[1]}.${m[2]}`))].sort().join(' ');
const before = (f: string) => execSync(`git show ${BASE}:frontend/${f}`, { encoding: 'utf-8' });
for (const f of [`${DIR}/IpdDashboard.tsx`, `${DIR}/BedStatusBoard.tsx`, `${DIR}/DischargeSection.tsx`, 'src/components/discharge/DischargedStayView.tsx',
  `${DIR}/BedRequestsView.tsx`, `${DIR}/WardManagersView.tsx`, 'src/components/discharge/DischargedPatientsView.tsx']) {
  // F12 (14 Dec 2026): the discharge summary added one deliberate call, the formulary search for take-home medicines
  const added: Record<string, string[]> = { [`${DIR}/DischargeSection.tsx`]: ['ipdService.searchFormulary'] };
  const expected = [...new Set([...calls(before(f)).split(' ').filter(Boolean), ...(added[f] || [])])].sort().join(' ');
  assert(expected === calls(read(f)), `${path.basename(f)} makes the same server calls as before`);
}

console.log('\n✅ ipd redesign OK');
