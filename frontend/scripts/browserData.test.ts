// All hospital data in the database (integration plan Job A, 7 Dec 2026; docs/superpowers/plans/2026-12-07-all-data-in-
// database.md). Task 5: nurse handovers, outside patient documents and the chamber assistant's contact log are saved on
// the hospital's server, not in this browser. A save that fails says so plainly, keeps what was typed, and a retry of
// the same form sends the same reference so the server never keeps it twice.
import * as fs from 'fs';
import * as path from 'path';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ PASSED: ${message}`);
  }
}
const root = process.cwd();
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf-8').replace(/\r\n/g, '\n');

console.log('🧪 HOSPITAL DATA ON THE SERVER, NOT THE BROWSER\n');

/* ---------- the screens no longer use the browser stores ---------- */
const BROWSER_ONLY = /patientJourneyService\.(addNurseHandover|getNurseHandovers|addPatientDocument|updatePatientDocument|getPatientDocuments|addAssistantLog|getAssistantLog)\(/;
const SCREENS = [
  'src/pages/nurse/NurseModals.tsx',
  'src/pages/nurse/nurseData.ts',
  'src/pages/assistant/AssistantModals.tsx',
  'src/pages/assistant/AstDocumentsView.tsx',
  'src/pages/assistant/AssistantWorkspace.tsx',
  'src/pages/assistant/assistantData.ts',
  'src/pages/doctor/DocConsultView.tsx',
];
for (const f of SCREENS) assert(!BROWSER_ONLY.test(read(f)), `${f} does not read or write handovers, documents or the contact log in the browser`);
assert(/from '\.\.\/\.\.\/services\/opdRecords'/.test(read('src/pages/nurse/nurseData.ts')), 'the nurse station reads handovers from the server');
assert(/from '\.\.\/\.\.\/services\/opdRecords'/.test(read('src/pages/assistant/assistantData.ts')), 'the chamber desk reads documents and the contact log from the server');

/* ---------- one plain message when a save fails ---------- */
const { saveError } = await import('../src/services/patientSyncBody');
assert(saveError({ code: 'ERR_NETWORK' }, 'handover') === 'Could not save the handover: cannot reach the hospital server. Nothing was saved.', 'server down: nothing saved, said plainly');
assert(saveError({ response: { status: 400, data: { situation: ['This field is required.'] } } }, 'handover') === 'Could not save the handover: situation: This field is required.', 'a refused form shows the server reason');
assert(saveError({ response: { status: 400, data: { file: ['Only PDF, JPG or PNG files can be uploaded.'] } } }, 'report') === 'Could not save the report: file: Only PDF, JPG or PNG files can be uploaded.', 'a refused scan shows why');
assert(saveError({ response: { status: 403, data: { detail: 'Only OPD nurses and the OPD admin see and write nurse handovers.' } } }, 'handover') === 'Could not save the handover: Only OPD nurses and the OPD admin see and write nurse handovers.', 'a refused role shows the server reason');
assert(saveError({ response: { status: 500, data: '<html>' } }, 'report') === 'Could not save the report. Nothing was saved.', 'a server fault shows no internals');

/* ---------- each form keeps one reference for its retries, and closes only after the server accepted it ---------- */
const api = read('src/services/opdRecords.ts');
for (const fn of ['saveHandover', 'uploadDocument', 'markDocumentShown', 'logContact', 'handoversSince', 'recentDocuments', 'documentsFor', 'contactsFor', 'documentFile'])
  assert(new RegExp(`\\b${fn}\\b`).test(api), `OpdRecords.${fn} exists`);
assert(!/catch\s*\{\s*\}|catch\s*\([^)]*\)\s*\{\s*\}/.test(api), 'OpdRecords never swallows a failed save');

const handoverForm = read('src/pages/nurse/NurseModals.tsx');
const attachForm = read('src/pages/assistant/AssistantModals.tsx');
for (const [name, src] of [['handover', handoverForm], ['outside report', attachForm]] as const) {
  assert(/useState\(\s*\(\)\s*=>\s*newClientRef\(\)\s*\)/.test(src), `the ${name} form makes its reference once, so a retry is the same save`);
}
const afterAwait = (src: string, call: string, done: string) => {
  const i = src.indexOf(`await OpdRecords.${call}(`);
  const j = src.indexOf(done, i);
  const k = src.indexOf('catch', i);
  return i >= 0 && j > i && k > i && j < k;
};
assert(afterAwait(handoverForm, 'saveHandover', 'onDone('), 'the handover form closes only after the server saved it');
assert(afterAwait(attachForm, 'uploadDocument', 'onDone('), 'the report form closes only after the server saved it');
for (const [name, src] of [['handover', handoverForm], ['outside report', attachForm]] as const) {
  const k = src.indexOf('catch', src.indexOf('await OpdRecords.'));
  const end = src.indexOf('}', k);
  assert(k > 0 && !/onDone\(|onClose\(/.test(src.slice(k, end)), `a failed ${name} save keeps the form open with what was typed`);
}

/* ---------- the contact log: logged on the server first, then "told" ---------- */
const ws = read('src/pages/assistant/AssistantWorkspace.tsx');
assert(/logAction:\s*async/.test(ws) && /await OpdRecords\.logContact\(/.test(ws), 'the chamber desk logs a contact on the server');
for (const f of ['src/pages/assistant/AstLabsView.tsx', 'src/pages/assistant/AstAppointmentsView.tsx', 'src/pages/assistant/AstFollowUpsView.tsx'])
  assert(/if \(await act\.logAction\(/.test(read(f)), `${f}: "told / reminded" is shown only after the server logged it`);
assert(/contactsFor\(/.test(read('src/pages/assistant/assistantData.ts')), 'whether a patient was told is looked up by the order, follow-up or appointment, however old');

/* ==================== Task 6: signed in, screens show the server's records only ==================== */
const pjs = read('src/services/patientJourneyService.ts');
/** The body of one method of patientJourneyService (from its name to the next method at the same indent). */
const method = (name: string) => {
  const i = pjs.search(new RegExp(`\\n  (async )?${name}(<[^>]*>)?\\(`));
  const j = pjs.indexOf('\n  },', i);
  return i >= 0 && j > i ? pjs.slice(i, j) : '';
};
const guardedFirst = (body: string) => {
  const g = body.search(/if \(opdApiMode\(\)\) (return|throw)/);
  const w = body.indexOf('localStorage.setItem');
  return g >= 0 && (w < 0 || g < w);
};

/* ---------- prescriptions and consultation drafts ---------- */
assert(/if \(opdApiMode\(\)\) return OpdApi\.prescriptions\(\);/.test(method('getPrescriptions')), 'signed in, prescriptions are the server\'s only (no demo or browser copies)');
assert(/if \(opdApiMode\(\)\) throw/.test(method('addPrescription')) && guardedFirst(method('addPrescription')), 'signed in, a prescription is never written to the browser');
assert(/if \(opdApiMode\(\)\) return /.test(method('getConsultDraft')) && !/opdApiMode\(\) && OpdApi\.visit/.test(method('getConsultDraft')), 'signed in, a consultation draft is read from the server only');
assert(/if \(opdApiMode\(\)\) throw/.test(method('saveConsultDraft')) && guardedFirst(method('saveConsultDraft')), 'signed in, a consultation draft is never written to the browser');
assert(/saveDraft\(t: SharedQueueToken, draft: unknown \| null, opts: \{ readyForSign\?: boolean \} = \{\}\) \{\s*if \(opdApiMode\(\)\) return OpdApi\.saveDraft\(t, draft, opts\);/.test(read('src/services/opdActions.ts')), 'saving a draft signed in goes to the server, not the browser first');

/* ---------- F18 (15 Dec 2026): the shared draft's writer and "Send to doctor to sign" come from the server ---------- */
const opdSvc = read('src/services/opdService.ts');
const svcDraft = opdSvc.slice(opdSvc.indexOf('saveDraft: async'), opdSvc.indexOf('sendForTests:'));
assert(/draftBy\?: string; draftAt\?: string \| null; readyForSign\?: \{ by: string; at: string \} \| null;/.test(opdSvc), 'F18: the server visit carries who saved the draft, when, and the ready-to-sign flag');
assert(/draftBy: v\.draftBy \|\| undefined,\s*draftAt: v\.draftAt \|\| undefined,\s*readyForSign: v\.readyForSign \|\| undefined,/.test(opdSvc), 'F18: the desk token gets them from the visit');
assert(/opts\.readyForSign \? \{ \.\.\.\(draft as Record<string, unknown> \| null\), readyForSign: true \} : draft \|\| \{\}/.test(svcDraft), 'F18: "Send to doctor to sign" is sent with the draft');
assert(/await api\.get<ApiVisit>\(`\/opd\/visits\/\$\{t\.id\}\/`\)/.test(svcDraft) && !/localStorage/.test(svcDraft), 'F18: after a save the visit is read back from the server (never the browser)');
const tokenType = read('src/services/patientJourneyService.ts');
assert(/draftBy\?: string;\s*draftAt\?: string;\s*readyForSign\?: \{ by: string; at: string \};/.test(tokenType), 'F18: the desk token type has the draft writer and the flag');

const consult = read('src/pages/doctor/DocConsultView.tsx');
const serverBranch = consult.slice(consult.indexOf('if (opdActions.server()) {', consult.indexOf('const complete = async')), consult.indexOf('act.goTo(\'queue\');\n      return;', consult.indexOf('const complete = async')));
assert(serverBranch.length > 0 && !/addPrescription\(|saveConsultDraft\(/.test(serverBranch), 'a completed consultation keeps no browser copy (the server holds the prescription)');
assert(/OpdRecords\.prescriptionHistory\(uhid\)/.test(read('src/services/usePatientPrescriptions.ts')), 'one patient\'s prescriptions come from the server, every day');
assert(/usePatientPrescriptions\(t\.uhid, data\.prescriptions\)/.test(consult), 'the doctor\'s previous prescriptions are the patient\'s history from the server');
const astQueue = read('src/pages/assistant/AstQueueView.tsx');
assert(/usePatientPrescriptions\(/.test(astQueue), 'the chamber desk\'s "last prescription" is the patient\'s history from the server');
assert(/failed/.test(astQueue.split('label="Last prescription"')[1]?.slice(0, 200) ?? ''), 'when the history cannot load, the chamber desk does not call it a first visit');
assert(/OpdRecords\.prescriptionsSince\(/.test(read('src/pages/doctor/doctorData.ts')), 'the doctor\'s patients and reports read older prescriptions from the server');
assert(/if \(!labApiMode\(\)\) patientJourneyService\.appendLabOrderToBilling/.test(consult), 'signed in, a test order never adds a browser invoice');

const { historyToPrescription, mergePrescriptions } = await import('../src/services/rxHistory');
const row = {
  number: 'RX-9', date: '2026-11-01', doctor: 'Dr. Raj T', department: 'Medicine', diagnosis: 'Migraine', advice: 'Rest', chamber: 'CH-1',
  visitId: 'v-1', chiefComplaint: 'Headache', patient: { uhid: 'U-1', name: 'Nana S', gender: 'FEMALE', dob: '1990-05-06' },
  items: [{ line: 1, name: 'Sumatriptan', dose: '1 tab', frequency: '1-0-1', days: 3, route: 'ORAL', timing: '', instructions: 'after food', clinicDose: false }],
  dispenseOrders: [{ number: 'PH-1', status: 'DISPENSED', total: 10, paymentStatus: 'PAID' }],
};
const rx = historyToPrescription(row, new Date('2026-12-07T10:00:00'));
assert(rx.prescriptionNo === 'RX-9' && rx.id === 'rx-RX-9' && rx.uhid === 'U-1' && rx.patientName === 'Nana S' && rx.age === 36 && rx.tokenId === 'v-1', 'a server prescription keeps its number, patient, age and visit');
assert(rx.date === '2026-11-01' && rx.doctorName === 'Dr. Raj T' && rx.diagnosis === 'Migraine' && rx.chiefComplaints === 'Headache' && rx.isDispensed === true, 'its day, doctor, diagnosis and dispensing come from the server');
assert(rx.items.length === 1 && rx.items[0].medicineName === 'Sumatriptan' && rx.items[0].durationDays === 3 && rx.items[0].timing === undefined && rx.items[0].instructions === 'after food', 'its medicines are the server\'s lines');
const today = [{ ...rx, isDispensed: false }];
const merged = mergePrescriptions(today, [rx, historyToPrescription({ ...row, number: 'RX-1', date: '2026-10-01' })]);
assert(merged.length === 2 && merged[0].prescriptionNo === 'RX-9' && merged[0].isDispensed === false, 'today\'s live copy wins over the history copy, one row per prescription');

/* ---------- desk invoices: the server numbers the receipt, nothing is kept in the browser ---------- */
assert(/if \(opdApiMode\(\)\) return \[\]/.test(method('getInvoices')), 'signed in, no demo or browser desk invoices are shown');
for (const m of ['addInvoice', 'updateInvoice']) assert(/if \(opdApiMode\(\)\) throw/.test(method(m)) && guardedFirst(method(m)), `signed in, ${m} never writes a browser invoice`);
const fees = read('src/pages/reception/deskFees.ts');
assert(!/deskInvoiceNo|recordDeskInvoice|addInvoice/.test(fees), 'the desk makes no receipt number of its own and keeps no invoice copy');
assert(/export function printDeskReceipt\(/.test(fees), 'the receipt is printed from the visit');
const modals = read('src/pages/reception/ReceptionModals.tsx');
assert(!/deskInvoiceNo|recordDeskInvoice/.test(modals), 'a new paid token takes the server\'s receipt number');
assert(!/data\.invoices/.test(read('src/pages/reception/RecFeesView.tsx')) && /printDeskReceipt\(/.test(read('src/pages/reception/RecFeesView.tsx')), 'a reprint uses the visit\'s receipt and fee lines');
assert(!/invoices:/.test(read('src/pages/reception/receptionData.ts')), 'the desk data has no browser invoice list');
assert(/invoiceNo: v\.deskPayment\?\.receipt/.test(read('src/services/opdActions.ts')), 'an issued token carries the server\'s receipt number');

const { deskReceiptLines } = await import('../src/pages/reception/deskReceipt');
const money = (n: number) => `Rs ${n}`;
const lines = deskReceiptLines({ patient: 'Nana S', uhid: 'U-1', invoiceNo: 'OPD-R000012', paymentMode: 'CASH', totalFee: 600,
  feeLines: [{ label: 'Consultation', amount: 500 }, { label: 'Triage & vitals', amount: 100 }, { label: 'Registration (first visit)', amount: 0 }] }, money);
assert(JSON.stringify(lines) === JSON.stringify([['Patient', 'Nana S'], ['UHID', 'U-1'], ['Receipt', 'OPD-R000012'], ['Consultation', 'Rs 500'], ['Triage & vitals', 'Rs 100'], ['Total paid', 'Rs 600'], ['Mode', 'CASH']]),
  'the receipt shows the server number and its non-zero fee lines');
const bare = deskReceiptLines({ patient: 'Ravi', uhid: 'U-2', totalFee: 300 }, money);
assert(bare.some(([k, v]) => k === 'Receipt' && v === '—') && bare.some(([k, v]) => k === 'Consultation and desk charges' && v === 'Rs 300'), 'without a server number the receipt says so and never makes one up');

/* ---------- old look: sidebar counts from the server queue, no demo doctor or demo beds ---------- */
const layout = read('src/components/layout/AppLayout.tsx');
assert(!/jenkins|getInpatientRounds|getObservationBeds/.test(layout), 'the old-look sidebar counts no demo doctor, rounds or beds');
const { sidebarCounts } = await import('../src/components/layout/sidebarCounts');
const c = sidebarCounts({
  me: 'Raj T',
  queue: [{ doctor: 'Dr. Raj T', status: 'WAITING' }, { doctor: 'Dr. Raj T', status: 'COMPLETED' }, { doctor: 'Dr. Meena', status: 'IN_TRIAGE' }, { doctor: 'Dr. Meena', status: 'READY_FOR_DOCTOR' }],
  labOrders: [{ stage: 'ORDERED' }, { stage: 'REPORTED' }],
  beds: [{ occupied: true, daycare: true, primaryDoctor: 'Dr. Raj T' }, { occupied: true, daycare: false, primaryDoctor: 'Raj T (Medicine)' }, { occupied: false, daycare: true }],
});
assert(c.queueCount === 2 && c.inpatientCount === 2, 'a doctor counts their own tokens and their own admitted patients');
assert(c.waitingCount === 2 && c.completedCount === 1 && c.labCount === 2, 'the chamber desk counts waiting, done and lab orders from the queue');
assert(c.waitingTriage === 2 && c.activeBeds === 1 && c.pendingSamples === 1, 'the nurse counts triage, occupied day-care beds and samples to collect');
// Step 3 OPD (9 Dec 2026): signed in, the chamber desk counts only the doctors this assistant works with (the server's
// /opd/my-doctors/, as the assistant's own workspace); the demo sign-in (no list) still counts every doctor.
const deskIn = {
  me: 'Asha Assistant',
  queue: [{ doctor: 'Dr. Raj T', status: 'WAITING' }, { doctor: 'Dr. Raj T', status: 'COMPLETED' }, { doctor: 'Dr. Meena', status: 'READY_FOR_DOCTOR' }],
  labOrders: [{ stage: 'ORDERED', doctor: 'Dr. Raj T' }, { stage: 'ORDERED', doctor: 'Dr. Meena' }],
  beds: [],
};
const d1 = sidebarCounts({ ...deskIn, myDoctors: ['Dr. Raj T'] });
assert(d1.waitingCount === 1 && d1.completedCount === 1 && d1.labCount === 1, 'an assistant counts only their own doctors');
const d0 = sidebarCounts({ ...deskIn, myDoctors: [] });
assert(d0.waitingCount === 0 && d0.completedCount === 0 && d0.labCount === 0, 'an assistant with no doctor assigned counts nothing');
const dAll = sidebarCounts({ ...deskIn, myDoctors: null });
assert(dAll.waitingCount === 2 && dAll.labCount === 2, 'no list from the server: every doctor is counted, as before');
assert(/\/opd\/my-doctors\//.test(layout) && /myDoctors/.test(layout), 'the old-look sidebar asks the server which doctors the assistant works with');

/* ---------- patients: signed in, the desk's list is server records only (6b) ---------- */
assert(/if \(opdApiMode\(\)\) return /.test(method('getPatients')) && guardedFirst(method('getPatients')), 'signed in, the patient list holds server patients only (no demo seeds, nothing from browser storage)');
for (const m of ['rememberPatient', 'createPatient']) assert(guardedFirst(method(m)) && /opdApiMode\(\)/.test(method(m)), `signed in, ${m} keeps the patient for this session only, not in browser storage`);
assert(/if \(opdApiMode\(\)\) throw/.test(method('registerPatient')), 'signed in, an edit is never a browser write with a background sync');
assert(/async updatePatient\(/.test(pjs) && /await api\.post/.test(method('updatePatient')) && !/catch/.test(method('updatePatient')), 'an edit is saved on the server and a failure is not swallowed');
const editAt = modals.indexOf('await patientJourneyService.updatePatient(p)');
assert(editAt > 0 && modals.indexOf('onSaved(', editAt) < modals.indexOf('catch', editAt), 'the edit form closes only after the server saved the change');
assert(/saveError\(err, 'patient'\)/.test(modals), 'a refused edit says why and keeps the form open');
assert((modals.match(/useServerPatients\(/g) || []).length >= 3, 'the patient search and both duplicate checks ask the hospital server');
assert(/fetchPatientByUhid\(/.test(modals) && /rememberPatient\(/.test(modals), 'a patient chosen from the server, or preset by a follow-up, is loaded from the server');
assert(!/disabled=\{!data\.patients\.some/.test(read('src/pages/reception/RecFollowUpsView.tsx')), 'a follow-up can be booked although the patient was not opened at this desk yet');
assert(/opdActions\.server\(\) \|\| data\.patients\.some/.test(read('src/pages/assistant/AstFollowUpsView.tsx')), 'the chamber desk books follow-ups for server patients');

const { directoryNote, exactUhid } = await import('../src/pages/reception/serverPatients');
assert(directoryNote({ count: 0, query: '', failed: true }) === 'Could not load patients from the hospital server. Only patients opened at this desk since sign-in are shown.', 'a failed directory load says so plainly');
const rowsU = [{ id: '1', uhid: 'NH-0012', firstName: 'A', lastName: 'B' }, { id: '2', uhid: 'NH-001', firstName: 'C', lastName: 'D' }];
assert(exactUhid(rowsU, 'nh-001')?.id === '2' && exactUhid(rowsU, 'NH-00') === undefined, 'a UHID lookup takes the exact patient, not a longer UHID that contains it');

/* ---------- Task 7: settings and lists from the server ---------- */
// OPD setup: saved on the server first; the browser copy is written only after the server said yes
const docs = await import('../src/services/opdConfigDocs');
const fakeStore = (seed: Record<string, string> = {}) => {
  const m = new Map(Object.entries(seed));
  return { m, getItem: (k: string) => (m.has(k) ? (m.get(k) as string) : null), setItem: (k: string, v: string) => void m.set(k, String(v)) };
};
const seed = { north_hospital_dept_doctors: JSON.stringify([{ id: 'd1', departmentId: '1', fullName: 'Dr A' }, { id: 'x9', departmentId: 'dept-cardiology', fullName: 'Dr Heart' }]) };
const refused = fakeStore(seed);
let threw = false;
try {
  await docs.saveConfigDoc(refused, 'doctors', [{ id: 'd2', departmentId: '1', fullName: 'Dr B' }], async () => { throw Object.assign(new Error('403'), { response: { status: 403, data: { detail: 'Only the OPD admin changes OPD settings.' } } }); });
} catch {
  threw = true;
}
assert(threw && JSON.stringify([...refused.m]) === JSON.stringify([...fakeStore(seed).m]), 'a refused OPD setup save throws and leaves this browser exactly as it was');
const ok = fakeStore(seed);
const v = await docs.saveConfigDoc(ok, 'doctors', [{ id: 'd2', departmentId: '1', fullName: 'Dr B' }], async () => 7);
const cached = JSON.parse(ok.getItem('north_hospital_dept_doctors') || '[]');
assert(v === 7 && cached.some((d: { id: string }) => d.id === 'd2') && !cached.some((d: { id: string }) => d.id === 'd1') && cached.some((d: { id: string }) => d.id === 'x9'), 'a saved OPD document replaces only the OPD part of the copy');
assert(JSON.parse(ok.getItem('nh_opd_config_versions') || '{}').doctors === 7, 'the copy remembers the server version it holds');
const order: string[] = [];
const tracked = { getItem: (k: string) => null as string | null, setItem: (k: string) => void order.push(`set ${k}`) };
await docs.saveConfigDoc(tracked, 'rooms', [], async () => { order.push('put'); return 1; });
assert(order[0] === 'put' && order.length > 1, 'the server is asked before anything is written in this browser');
const demo = fakeStore();
assert((await docs.saveConfigDoc(demo, 'rooms', [{ id: 'r1', departmentId: '1' }], null)) === null && demo.getItem('north_hospital_dept_rooms') !== null && demo.getItem('nh_opd_config_versions') === null, 'the demo sign-in (no server) keeps its settings in this browser as before');
assert(JSON.stringify(docs.upsertById([{ id: 'a', n: 1 }, { id: 'b', n: 1 }], { id: 'b', n: 2 })) === JSON.stringify([{ id: 'a', n: 1 }, { id: 'b', n: 2 }]), 'an edit replaces the item in place');
assert(JSON.stringify(docs.upsertById([{ id: 'a', n: 1 }], { id: 'c', n: 1 })) === JSON.stringify([{ id: 'c', n: 1 }, { id: 'a', n: 1 }]), 'a new item goes first, as the department store did');
const follow = docs.tariffFollowOn(
  { doctorTariffs: [{ doctorId: 'd1', staffId: 's1', standardFee: 500 }], roomTariffs: [{ roomId: 'r1', facilityFee: 50, hourlyProcedureRate: 10 }] },
  [{ id: 'd1', staffId: 's1', consultationFee: 400 }, { id: 'd2', staffId: 's2', consultationFee: 300 }],
  [{ id: 'r1', facilityFee: 50, hourlyProcedureRate: 10 }],
);
assert(follow.doctors?.find((d) => d.id === 'd1')?.consultationFee === 500 && follow.doctors?.find((d) => d.id === 'd2')?.consultationFee === 300 && follow.rooms === null, 'a new fee follows to the doctor list; unchanged rooms are not saved again');

const sync = read('src/services/opdConfigSync.ts');
assert(!/if \(!doc\) \{[\s\S]{0,120}publish\(/.test(sync) && !/seeds the server from its settings/.test(sync), 'an admin browser no longer publishes its own settings when the server has none');
assert(/export async function saveOpdConfig\(/.test(sync) && /saveConfigDoc\(/.test(sync), 'OPD setup has one server-first save');
// Step 3 OPD (9 Dec 2026): a save carries the version this browser was showing, so a second admin's save on an old
// copy is refused by the server (409) instead of undoing the first; then the latest settings are pulled in.
const based: number[] = [];
const vs = fakeStore({ nh_opd_config_versions: JSON.stringify({ rooms: 4 }) });
await docs.saveConfigDoc(vs, 'rooms', [], async (_k, _d, base) => { based.push(base); return 5; });
await docs.saveConfigDoc(vs, 'rooms', [], async (_k, _d, base) => { based.push(base); return 6; });
await docs.saveConfigDoc(vs, 'doctors', [], async (_k, _d, base) => { based.push(base); return 1; });
assert(JSON.stringify(based) === '[4,5,0]', 'a save sends the version this browser holds (0 when it holds none)');
assert(/base_version: base/.test(sync) && /status === 409[\s\S]{0,120}pullOpdConfig\(\)/.test(sync), 'a save refused as an old copy pulls the latest OPD settings in');
assert((sync.match(/base_version/g) || []).length >= 2, 'the background publisher sends the version too');
const OA = ['OaDoctorsView', 'OaRoomsView', 'OaRosterView', 'OaTariffView', 'OaPoliciesView'];
for (const f of OA) {
  const src = read(`src/pages/opd-admin/${f}.tsx`);
  assert(!/\bsaveDepartment(Doctor|Room|Schedule|TariffMaster|Workspace)\(/.test(src), `${f} does not write OPD setup to the browser first`);
  assert(/await (saveOpdConfig|addRosterSlots|removeRosterSlot)\(/.test(src) && /saveError\(/.test(src), `${f} waits for the server and says plainly when a save is refused`);
}
const oaData = read('src/pages/opd-admin/opdAdminData.ts');
const rmSlot = oaData.slice(oaData.indexOf('export const removeRosterSlot'), oaData.indexOf('\n};', oaData.indexOf('export const removeRosterSlot')));
assert(rmSlot.length > 0 && !/localStorage\.setItem/.test(rmSlot) && /saveOpdConfig\(/.test(rmSlot), 'removing someone from the duty roster is saved on the server');

// staff lists: signed in, from the hospital server (Staff & roster), never the browser staff master
const { rosterStaffToMembers } = await import('../src/services/staffRosterMap');
const members = rosterStaffToMembers([
  { id: 'u1', name: 'Asha Rao', email: 'asha@h.in', role: 'DOCTOR', role_label: 'Doctor', employee_code: 'E-1', phone: '98' },
  { id: 'u2', name: 'Bina', email: 'b@h.in', role: 'NURSE', role_label: 'Nurse' },
  { id: 'u3', name: 'Chetan', email: '', role: 'DOCTOR_ASSISTANT', role_label: 'Doctor assistant' },
  { id: 'u4', name: 'Dev', email: '', role: 'PHARMACIST', role_label: 'Pharmacist', on_leave: true },
], { departmentId: '1', departmentName: 'OPD' });
assert(members.length === 4 && members[0].id === 'u1' && members[0].fullName === 'Asha Rao' && members[0].role === 'doctor' && members[0].employeeCode === 'E-1' && members[0].departmentId === '1', 'a server staff row becomes a staff member of this department');
assert(members[1].role === 'nurse' && members[2].role === 'assistant' && members[3].role === 'pharmacist' && members[3].status === 'ON_LEAVE' && members[0].status === 'ACTIVE', 'server roles and leave map to the staff list roles');
assert(members[2].employeeCode === '' && members[2].designation === 'Doctor assistant', 'a row without an employee code shows no code (never the raw database id)');
const oaStaff = read('src/pages/opd-admin/OaStaffView.tsx');
assert(!/\} · \$\{s\.employeeCode\}`/.test(oaStaff), 'the OPD staff list leaves out the code when a person has none (no trailing dot)');
assert(!/\(\{s\.employeeCode\}\)/.test(read('src/pages/opd-admin/OaDoctorsView.tsx')), 'the add-doctor picker leaves out the code when a person has none (no empty brackets)');
assert(/\/organization\/roster/.test(read('src/services/staffRosterService.ts')) && /export async function loadServerStaff\(/.test(read('src/services/staffRosterService.ts')), 'staff come from the hospital server roster');
assert(/const server = opdApiMode\(\);/.test(oaData) && /server \? [^:]+ : getHospitalStaff\(\)/.test(oaData) && /loadServerStaffAndShifts\('OPD'\)/.test(oaData), 'signed in, the OPD admin staff list is the server roster, not the browser staff master');

// Step 3 O1/O2 (9 Dec 2026): a person's shift and chamber live on the server (Staff & roster profile: default_shift,
// work_area); the OPD admin saves them there and picks from the department's own server shifts
const placed = rosterStaffToMembers([
  { id: 'u5', name: 'Esha', role: 'NURSE', default_shift: 'E', work_area: 'CH-102' },
  { id: 'u6', name: 'Farid', role: 'NURSE' },
], { departmentId: '1', departmentName: 'OPD' }, { E: 'Evening' });
assert(placed[0].shiftId === 'E' && placed[0].shiftName === 'Evening' && placed[0].roomName === 'CH-102', 'O1: the server shift and chamber of a person reach the staff list');
assert(placed[1].shiftId === '' && placed[1].shiftName === '' && !placed[1].roomName, 'O1: a person with no shift or chamber on the server shows none');
const { keepServerPlacement, serverShiftChoices } = await import('../src/services/staffRosterMap');
const invented = { id: 'dsa-1-u6', departmentId: '1', staffId: 'u6', fullName: 'Farid', role: 'nurse', designation: 'Nurse', shiftId: 'shift-morn', shiftName: 'Morning Shift', assignedRoomId: 'r1', assignedRoomName: 'Room 1', status: 'ACTIVE' };
const kept = keepServerPlacement([invented as never], placed, [{ id: 'r2', roomNumber: 'CH-102', name: 'Chamber 2' }]);
assert(kept[0].shiftId === '' && kept[0].shiftName === '' && !kept[0].assignedRoomId && !kept[0].assignedRoomName, 'O1: signed in, no shift or chamber is made up for a person who has none on the server');
const kept2 = keepServerPlacement([{ ...invented, staffId: 'u5' } as never], placed, [{ id: 'r2', roomNumber: 'CH-102', name: 'Chamber 2' }]);
assert(kept2[0].shiftId === 'E' && kept2[0].assignedRoomId === 'r2' && kept2[0].assignedRoomName === 'Chamber 2', 'O1: the server chamber is matched to the OPD room');
const choices = serverShiftChoices(['M', 'E', 'G', 'X1'], { M: 'Morning', E: 'Evening', G: 'General', X1: 'Long day' }, '1');
assert(choices.map((c) => `${c.id}:${c.name}`).join(',') === 'M:Morning,E:Evening,G:General,X1:Long day' && choices.every((c) => c.departmentId === '1'), "O2: the OPD shifts are the server's shifts for the department, with their names");
assert(/staffRosterService\.updateProfile\('OPD'/.test(oaStaff) && /if \(opdApiMode\(\)\)/.test(oaStaff), 'O1: signed in, the OPD admin saves shift and chamber on the hospital server');
assert(/serverMode \? \[\] : getHospitalStaff\(\)/.test(read('src/pages/lab/admin/LabAdminStaffView.tsx')), 'signed in, the lab staff form does not offer the browser staff master');
const phForm = read('src/pages/pharmacy/admin/staff/useStaffForm.tsx');
assert(/serverMode \? \[\] : getHospitalStaff\(\)/.test(phForm), 'signed in, the pharmacy staff form does not offer the browser staff master');
const phSave = phForm.slice(phForm.indexOf('const handleSave'));
const phGuard = phSave.indexOf('if (serverMode)');
assert(phGuard > 0 && phGuard < phSave.indexOf('setIsSubmitting(true)') && /STAFF_ON_SERVER/.test(phSave.slice(phGuard, phGuard + 200)), 'signed in, the pharmacy staff form refuses to add or change staff and says who does');
assert(/STAFF_ON_SERVER = '[^']*HR[^']*Hospital Admin[^']*'/.test(phForm), 'the refusal names HR and the Hospital Admin');

// currency: the server's hospital profile decides; the browser value is only a copy of it
const { currencyOf } = await import('../src/config/currencyFromServer');
assert(currencyOf({ currency: 'INR' }) === 'INR' && currencyOf({ currency: 'USD' }) === 'USD' && currencyOf({ currency: 'INR (Rs.)' }) === 'INR', 'the server currency is read as INR or USD');
assert(currencyOf({}) === null && currencyOf({ currency: 'EUR' }) === null && currencyOf(null) === null, 'an unknown or missing currency changes nothing');
const cur = read('src/config/ServerCurrencySync.tsx');
assert(/api\.get[^(]*\('\/organization\/profile'\)/.test(cur) && /currencyOf\(/.test(cur) && /opdApiMode\(\)/.test(cur) && /<ServerCurrencySync \/>/.test(read('src/App.tsx')), 'signed in, the currency comes from the hospital profile on the server');
assert(!/from '\.\.\/services\/api'/.test(read('src/config/currency.tsx')), 'money formatting stays free of the server client (the tests and every screen import it)');
const prof = read('src/pages/admin/setup/organization/ProfileSection.tsx');
assert(/currencyOf\(data\)/.test(prof) && /currency: activeCode/.test(prof), 'the hospital profile page loads and saves the real currency field');
assert(/await api\.put\('\/organization\/profile'/.test(prof) && !/api\.put\('\/organization\/profile', payload\)\.catch\(\(\) => \{ \}\)/.test(prof), 'the profile save waits for the server and does not hide a failure');
const profSave = prof.slice(prof.indexOf('const handleSave'), prof.indexOf('\n  };', prof.indexOf('const handleSave')));
assert(profSave.indexOf('setCurrency(') > profSave.indexOf('await api.put') && profSave.indexOf('setSaveAlert(true)') > profSave.indexOf('await api.put'), 'the currency changes and "Saved" shows only after the server saved it');

// review (8 Dec 2026): a fee saved but its doctor/chamber follow-on refused must not end with a plain "fee updated"
const tariffView = read('src/pages/opd-admin/OaTariffView.tsx');
const followCatch = tariffView.slice(tariffView.indexOf('the doctor or chamber list was not updated'));
assert(/^[^}]*\}[\s\S]{0,120}?if \(!followFailed\)|^[^}]*return;/.test(followCatch) || /followFailed \? /.test(tariffView), 'when the fee saves but the doctor or chamber list does not, the admin is not told "fee updated"');
// review (8 Dec 2026): the server finds a UHID whatever its case, so the picker must too, or it waits forever
const recModals = read('src/pages/reception/ReceptionModals.tsx');
assert(/const chosen = patients\.find\(\(p\) => sameUhid\(p\.uhid, value\)\)/.test(recModals) && /const sameUhid = \(a: string, b: string\) => a\.trim\(\)\.toUpperCase\(\) === b\.trim\(\)\.toUpperCase\(\)/.test(recModals),
  'the patient picker matches a UHID whatever its upper/lower case (as the server does)');
// campus: signed in, never the browser campus
const campusSrc = read('src/pages/admin/setup/organization/campusData.ts');
const getCampus = campusSrc.slice(campusSrc.indexOf('export const getCampusBuildings'), campusSrc.indexOf('let buildings', campusSrc.indexOf('export const getCampusBuildings')));
// Ruling (8 Dec 2026, Task 9 review): signed-in desks lay server stays over this bed layout (bed ids from the browser
// campus), so the layout must still be read; an empty campus emptied every desk's day-care beds. Known gap until the
// server's Campus & beds gives the bed list. Writing it is still refused when signed in (below).
assert(!/signedInToServer\(\)/.test(getCampus), 'signed in, the bed layout is still read (desks need it for their day-care beds)');
const saveCampus = campusSrc.slice(campusSrc.indexOf('export const saveCampusBuildings'), campusSrc.indexOf('localStorage.setItem', campusSrc.indexOf('export const saveCampusBuildings')));
assert(/if \(signedInToServer\(\)\) throw/.test(saveCampus), 'signed in, the old campus editor cannot write the campus into this browser');

// a department without its own screen: signed in, a plain notice instead of browser data
const cont = read('src/pages/department/DepartmentWorkspaceContainer.tsx');
const lastReturn = cont.lastIndexOf('<DepartmentWorkspaceLayout');
const notice = cont.indexOf('This department has no workspace yet. Ask the Hospital Admin.');
assert(notice > 0 && notice < lastReturn && /opdApiMode\(\)/.test(cont.slice(cont.indexOf('isOpdWorkspace'), lastReturn)), 'signed in, a department with no workspace of its own shows a notice, not browser data');

/* ---------- Task 9 (8 Dec 2026): the browser keeps preferences only ---------- */
// Every place that saves to this browser (localStorage / sessionStorage) is listed here with its reason. A new one
// fails this test (save it on the server instead, or add it here with a reason the reviewer can check); a listed one
// that no longer exists fails too, so the list stays true.
const BROWSER_WRITES: Record<string, string> = {
  'src/config/BrowserDataMove.tsx :: sessionStorage DONE':
    'PREFERENCE: this tab ran the one-time move for this person (Task 8)',
  'src/config/currency.tsx :: localStorage STORAGE_KEY_CURRENCY':
    'SERVER COPY: the hospital currency, set from /organization/profile when signed in (Task 7)',
  'src/context/AuthContext.tsx :: localStorage \'token\'':
    'PREFERENCE: sign-in token',
  'src/context/AuthContext.tsx :: localStorage \'user\'':
    'PREFERENCE: signed-in person',
  'src/pages/admin/setup/organization/campusData.ts :: localStorage \'north_hospital_campus_buildings\'':
    'DEMO ONLY: saveCampusBuildings throws when signed in (Task 7)',
  'src/pages/admin/setup/organization/DepartmentsSection.tsx :: localStorage \'north_hospital_departments_master\'':
    'KNOWN GAP: old Departments screen (not routed); the department master is not on the server from this screen',
  'src/pages/admin/setup/organization/hospitalStaffStore.ts :: localStorage DEPARTMENTS_STORAGE_KEY':
    'KNOWN GAP: browser staff master; signed-in lists read the server roster (Task 7), the old Staff Master screen still writes it',
  'src/pages/admin/setup/organization/hospitalStaffStore.ts :: localStorage SHIFTS_STORAGE_KEY':
    'KNOWN GAP: department shifts are browser-only (no server table yet)',
  'src/pages/admin/setup/organization/hospitalStaffStore.ts :: localStorage STAFF_STORAGE_KEY':
    'KNOWN GAP: browser staff master; signed-in lists read the server roster (Task 7), the old Staff Master screen still writes it',
  'src/pages/admin/views/AdminCampusView.tsx :: localStorage COPIED_KEY':
    'PREFERENCE: remembers that this browser already copied its old campus to the server',
  'src/pages/assistant/assistantData.ts :: localStorage keyFor(userId':
    'PREFERENCE: the chamber assistant\'s chosen doctor',
  'src/pages/department/departmentWorkspaceStore.ts :: localStorage DOCTORS_STORAGE_KEY':
    'KNOWN GAP: OPD copy filled from /opd/config, but old settings screens (DepartmentSettings, reception room status) still write it (Task 7 gap)',
  'src/pages/department/departmentWorkspaceStore.ts :: localStorage QUEUE_STORAGE_KEY':
    'KNOWN GAP: department queue for template clinics; signed in the generic workspace shows a notice instead (Task 7)',
  'src/pages/department/departmentWorkspaceStore.ts :: localStorage ROOMS_STORAGE_KEY':
    'KNOWN GAP: OPD copy filled from /opd/config, but old settings screens still write it (Task 7 gap)',
  'src/pages/department/departmentWorkspaceStore.ts :: localStorage SCHEDULES_STORAGE_KEY':
    'KNOWN GAP: OPD copy filled from /opd/config, but old settings screens still write it (Task 7 gap)',
  'src/pages/department/departmentWorkspaceStore.ts :: localStorage SHIFTS_STORAGE_KEY':
    'KNOWN GAP: department shifts are browser-only (no server table yet)',
  'src/pages/department/departmentWorkspaceStore.ts :: localStorage TARIFF_STORAGE_KEY':
    'KNOWN GAP: OPD copy filled from /opd/config, but old settings screens still write it (Task 7 gap)',
  'src/pages/department/departmentWorkspaceStore.ts :: localStorage WARDS_STORAGE_KEY':
    'KNOWN GAP: department wards for template clinics (no server source)',
  'src/pages/department/departmentWorkspaceStore.ts :: localStorage WORKSPACES_STORAGE_KEY':
    'KNOWN GAP: OPD copy filled from /opd/config, but old settings screens still write it (Task 7 gap)',
  'src/pages/department/departmentWorkspaceStore.ts :: localStorage key':
    'DEMO ONLY: clears old demo rooms/doctors out of the browser copy',
  'src/pages/inventory/storekeeper/StorekeeperWorkspace.tsx :: localStorage STORE_KEY':
    'PREFERENCE: the storekeeper\'s chosen store',
  'src/pages/lab/data/labAdminStore.ts :: localStorage STORAGE_KEY':
    'DEMO ONLY: lab admin store; signed in, load() reads LabApi and every change returns to LabApi before the browser write',
  'src/pages/lab/data/labDataStore.ts :: localStorage STORAGE_KEY_ACTIVITY':
    'DEMO ONLY: lab activity log; every addActivity caller returns first when labApiMode(), and getActivity is empty signed in',
  'src/pages/lab/data/labDataStore.ts :: localStorage STORAGE_KEY_ANALYZERS':
    'DEMO ONLY: saveAnalyzers refuses when labApiMode()',
  'src/pages/lab/data/labDataStore.ts :: localStorage STORAGE_KEY_CATALOG':
    'DEMO ONLY: saveCatalog is called only on paths that return first when labApiMode(); readers use LabApi',
  'src/pages/lab/data/labDataStore.ts :: localStorage STORAGE_KEY_ORDERS':
    'DEMO ONLY: lab orders read and change through LabApi when labApiMode()',
  'src/pages/lab/data/labDataStore.ts :: localStorage STORAGE_KEY_REPORTS':
    'DEMO ONLY: saveSignedReports is called only on paths that return first when labApiMode(); readers use LabApi',
  'src/pages/ot/OtCalendar.tsx :: localStorage key':
    'PREFERENCE: OT calendar view preferences',
  'src/pages/setup/AdminSetupGate.tsx :: sessionStorage LANDED':
    'PREFERENCE: setup page already shown in this tab',
  'src/services/adminProvisioningService.ts :: localStorage DEPARTMENTS_STORAGE_KEY':
    'KNOWN GAP: admin provisioning writes the browser department master',
  'src/services/authResetService.ts :: localStorage CREDENTIALS_KEY':
    'KNOWN GAP: browser password reset (B1; needs the server reset flow)',
  'src/services/authResetService.ts :: localStorage PENDING_RESETS_KEY':
    'KNOWN GAP: browser password reset (B1; needs the server reset flow)',
  'src/services/authResetService.ts :: localStorage SECURITY_AUDIT_KEY':
    'KNOWN GAP: browser password reset audit (B1)',
  'src/services/billingService.ts :: sessionStorage ASSIST_KEY':
    'PREFERENCE: counter-assist mode in this tab',
  'src/services/hospitalCode.ts :: localStorage KEY':
    'PREFERENCE: chosen hospital code',
  'src/services/hospitalCode.ts :: localStorage LAST':
    'PREFERENCE: last hospital code (a switch clears the browser)',
  'src/services/patientJourneyService.ts :: localStorage \'nh_appointments\'':
    'DEMO ONLY: opdActions.book/cancel/no-show/checkIn write it only when !opdApiMode()',
  'src/services/patientJourneyService.ts :: localStorage \'nh_assistant_log\'':
    'DEMO ONLY: no screen writes it since Task 5; moved to the server once (Task 8)',
  'src/services/patientJourneyService.ts :: localStorage \'nh_client_demo_cleared_v1\'':
    'PREFERENCE: one-time flag: old demo records cleared',
  'src/services/patientJourneyService.ts :: localStorage \'nh_consult_drafts\'':
    'DEMO ONLY: saveConsultDraft: server when opdApiMode() (Task 6)',
  'src/services/patientJourneyService.ts :: localStorage \'nh_counter_session\'':
    'DEMO ONLY: no callers (old cash counter)',
  'src/services/patientJourneyService.ts :: localStorage \'nh_doctor_blocks\'':
    'DEMO ONLY: add/removeDoctorBlock: server when opdApiMode()',
  'src/services/patientJourneyService.ts :: localStorage \'nh_doctor_followups\'':
    'DEMO ONLY: follow-ups: server when opdApiMode()',
  'src/services/patientJourneyService.ts :: localStorage \'nh_doctor_sessions\'':
    'DEMO ONLY: setDoctorSession: server when opdApiMode()',
  'src/services/patientJourneyService.ts :: localStorage \'nh_emergency_alerts\'':
    'DEMO ONLY: opdActions.raiseAlert/attendAlert: server when opdApiMode()',
  'src/services/patientJourneyService.ts :: localStorage \'nh_inpatient_rounds\'':
    'DEMO ONLY: no callers',
  'src/services/patientJourneyService.ts :: localStorage \'nh_invoices\'':
    'DEMO ONLY: invoices: server when opdApiMode() (Task 6)',
  'src/services/patientJourneyService.ts :: localStorage \'nh_lab_orders\'':
    'DEMO ONLY: lab orders: LabApi when labApiMode(); demo copies otherwise',
  'src/services/patientJourneyService.ts :: localStorage \'nh_lab_tariffs\'':
    'DEMO ONLY: lab tariffs: Billing approval through LabApi when labApiMode()',
  'src/services/patientJourneyService.ts :: localStorage \'nh_nurse_chart\'':
    'DEMO ONLY: opdActions.chartEntry / discharge note: server when opdApiMode()',
  'src/services/patientJourneyService.ts :: localStorage \'nh_nurse_handovers\'':
    'DEMO ONLY: no screen writes it since Task 5; moved to the server once (Task 8)',
  'src/services/patientJourneyService.ts :: localStorage \'nh_nurse_obs_beds\'':
    'DEMO ONLY: no callers',
  'src/services/patientJourneyService.ts :: localStorage \'nh_nurse_procedures\'':
    'DEMO ONLY: opdActions.recordProcedure: server when opdApiMode()',
  'src/services/patientJourneyService.ts :: localStorage \'nh_nurse_shift\'':
    'DEMO ONLY: no callers',
  'src/services/patientJourneyService.ts :: localStorage \'nh_nurse_tasks\'':
    'DEMO ONLY: no callers',
  'src/services/patientJourneyService.ts :: localStorage \'nh_opd_admin_log\'':
    'DEMO ONLY: addOpdAdminLog: not written when opdApiMode() (the OPD admin log is not kept when signed in; no server table yet)',
  'src/services/patientJourneyService.ts :: localStorage \'nh_patient_documents\'':
    'DEMO ONLY: no screen writes it since Task 5; moved to the server once (Task 8)',
  'src/services/patientJourneyService.ts :: localStorage \'nh_patients\'':
    'SERVER COPY: signed in: patients opened since sign-in come from the server (Task 6); otherwise the demo list',
  'src/services/patientJourneyService.ts :: localStorage \'nh_prescriptions\'':
    'DEMO ONLY: prescriptions: server when opdApiMode() (Task 6)',
  'src/services/patientJourneyService.ts :: localStorage \'nh_queue\'':
    'DEMO ONLY: queue: server when opdApiMode()',
  'src/services/patientJourneyService.ts :: localStorage \'nh_round_notes\'':
    'DEMO ONLY: opdActions.roundNote: server when opdApiMode()',
  'src/services/patientJourneyService.ts :: localStorage key':
    'DEMO ONLY: strips old demo seed records from browser lists',
  'src/utils/workspaceMemory.ts :: localStorage key(user.id)':
    'PREFERENCE: the last screen each person used (hms.lastWorkspace.*)',
};
const walk = (dir: string): string[] => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
  const rel = `${dir}/${e.name}`;
  return e.isDirectory() ? walk(rel) : /\.(ts|tsx)$/.test(e.name) ? [rel] : [];
});
const writesNow = new Set<string>();
for (const file of walk('src')) {
  for (const m of read(file).matchAll(/\b(localStorage|sessionStorage)\.setItem\(\s*([^,]+?)\s*,/g)) writesNow.add(`${file} :: ${m[1]} ${m[2].replace(/\s+/g, ' ')}`);
}
const unlisted = [...writesNow].filter((w) => !(w in BROWSER_WRITES)).sort();
const gone = Object.keys(BROWSER_WRITES).filter((w) => !writesNow.has(w)).sort();
assert(unlisted.length === 0, `every browser save is a listed preference, server cache or known item${unlisted.length ? `; not listed:\n  ${unlisted.join('\n  ')}` : ''}`);
assert(gone.length === 0, `every listed browser save still exists${gone.length ? `; remove from the list:\n  ${gone.join('\n  ')}` : ''}`);
assert(Object.values(BROWSER_WRITES).every((why) => /^(PREFERENCE|SERVER COPY|DEMO ONLY|KNOWN GAP): \S/.test(why)), 'every listed browser save says why: a preference, a server copy, demo only, or a known gap');
const gaps = Object.entries(BROWSER_WRITES).filter(([, why]) => why.startsWith('KNOWN GAP'));
console.log(`  (${gaps.length} known gaps still save hospital data in this browser; see BROWSER_WRITES)`);

console.log('\n✅ Hospital data stays on the server');
