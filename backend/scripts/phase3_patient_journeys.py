# Phase 3 (hospital-workflow-test-plan §3): M2 admission → discharge and M3 planned surgery, as ONE patient's story, through
# the REAL local server with real logins, checking the database after each step. M1 (OPD visit) is covered by
# `manage.py opd_workflow --case wf1/wf2`. Local SQLite only; leaves its data in place (demo data). Needs an open cashier
# shift (scripts/open_cashier_shift.py) and the Phase 2 departments (scripts/phase2_admin_journey.py).
#   manage.py shell -c "exec(open(r'scripts/phase3_patient_journeys.py', encoding='utf-8').read())"
import json, time, urllib.error, urllib.request
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.utils import timezone

assert settings.DATABASES['default']['ENGINE'].endswith('sqlite3'), 'local only'
from apps.accounts.models import DoctorProfile, User
from apps.billing.models import BillableChargeItem
from apps.billing.services import IPDRunningLedgerService
from apps.ipd.models import AdmissionReferralAdvice, InpatientAdmission, InpatientInvestigationOrder, WardMedicationIndent
from apps.lab.models import LabOrder
from apps.opd.models import OpdVisit
from apps.organization.models import Bed
from apps.ot.models import SurgeryBooking, Theatre

BASE, PW = 'http://127.0.0.1:8000/api/v1', 'Password123!'
TOK, RESULTS, C = {}, [], {}
WHO = {
    'reception': 'reception@northhospital.com', 'cashier': 'cashier@northhospital.com', 'opd_nurse': 'nurse@northhospital.com',
    'ortho': 'ortho.surgeon@northhospital.com', 'ward_mgr': 'ipd@northhospital.com', 'ward_nurse': 'nurse.ipd@northhospital.com',
    'ward_doc': 'doctor.ipd@northhospital.com', 'pharmacist': 'pharmacy@northhospital.com', 'lab_tech': 'lab@northhospital.com',
    'pathologist': 'pathologist@northhospital.com', 'ot_mgr': 'ot.manager@northhospital.com', 'anaes': 'anaesthetist@northhospital.com',
    'ot_nurse': 'ot.nurse@northhospital.com', 'recovery': 'recovery@northhospital.com', 'admin': 'admin@northhospital.com',
    'discharge': 'discharge.ipd@northhospital.com', 'ipd_cashier': 'billing.ipd@northhospital.com',
}


def login(who):
    email = WHO[who]
    if email not in TOK:
        TOK[email] = call(None, 'POST', '/auth/login/', {'emailOrUsername': email, 'password': PW})['accessToken']
    return TOK[email]


def call(who, method, path, body=None, expect=None):
    req = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Content-Type': 'application/json', **({'Authorization': f'Bearer {login(who)}'} if who else {})})
    try:
        with urllib.request.urlopen(req) as r:
            code, data = r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        code, raw = e.code, e.read()
        try:
            data = json.loads(raw)
        except Exception:
            data = {'raw': raw[:200].decode(errors='replace')}
    if (expect is None and code >= 400) or (expect is not None and code not in (expect if isinstance(expect, tuple) else (expect,))):
        raise AssertionError(f'{who} {method} {path} -> {code}{"" if expect is None else f" (expected {expect})"}: {str(data)[:260]}')
    return data


# START = 'M3.4' resumes the latest Phase 3 patient from that step (set it before exec-ing this file)
START = globals().get('START')
# STOP = 'M3.2' leaves the patient at that step (demo data: patients at different stages); NAME = ('Ramesh', 'Patil')
STOP = globals().get('STOP')
FIRST, LAST = globals().get('NAME') or ('Ramesh', 'Patil')
ORDER = ['O1', 'O2', 'O3', 'M2.1', 'M2.2', 'M2.3', 'M2.4', 'M2.5', 'M2.6', 'M3.1', 'M3.2', 'M3.3', 'M3.4', 'M3.5', 'M3.6', 'D1', 'D2', 'D3', 'D4']
if START:
    _s = SurgeryBooking.objects.filter(procedure__code='OT-ORIF-FEM', admission__isnull=False).order_by('-created_at').first()
    _a = _s.admission
    C.update({'sid': str(_s.id), 'adm': str(_a.id), 'pid': str(_a.patient_id), 'uhid': _a.patient.uhid})


def step(sid, actor, what, fn):
    if START and ORDER.index(sid) < ORDER.index(START):
        return
    t = time.time()
    try:
        note = fn()
        RESULTS.append(('PASS', sid))
        print(f'  PASS  {sid:5} {actor:13} {what} — {note}  ({time.time() - t:.1f}s)')
    except Exception as e:
        RESULTS.append(('FAIL', sid))
        print(f'  FAIL  {sid:5} {actor:13} {what} — {e}')
        raise SystemExit   # a journey cannot continue past a broken step
    if sid == STOP:
        raise SystemExit


def ok(cond, msg):
    if not cond:
        raise AssertionError(msg)


def adm():
    return InpatientAdmission.objects.get(id=C['adm'])


def bill():
    return IPDRunningLedgerService.get_running_bill_summary(C['adm'])


print('\nPHASE 3 — M2 admission to discharge + M3 planned surgery (one patient, local server)\n')
try:
    # ------------------------------------------------------------ OPD: the Orthopaedics consult advises admission
    def o1():
        stamp = str(int(time.time()))[-6:]
        p = call('reception', 'POST', '/patients/', {'firstName': FIRST, 'lastName': LAST, 'dateOfBirth': '1968-02-20', 'gender': 'MALE',
                                                     'phoneNumber': f'97{stamp}22'})
        C['uhid'], C['pid'] = p['uhid'], p['id']
        doc = DoctorProfile.objects.get(user__email=WHO['ortho'])
        v = call('reception', 'POST', '/opd/visits/', {'uhid': p['uhid'], 'doctor': str(doc.id), 'visit_type': 'NEW'})
        C['visit'] = v['id']
        visit = OpdVisit.objects.get(id=v['id'])
        ch = BillableChargeItem.objects.get(source_reference_id=str(visit.appointment_id))
        call('cashier', 'POST', '/billing/cashier/bill-and-collect/', {'uhid': p['uhid'], 'charge_ids': [str(ch.id)], 'encounter_type': 'OPD',
                                                                       'split_payments': [{'tender_mode': 'CASH', 'amount': str(ch.total_amount)}]})
        return f'{p["uhid"]} token {visit.token_number} with the Orthopaedic Surgeon · fee {visit.fee_amount} paid'
    step('O1', 'reception', 'register, token, fee (Orthopaedics OPD)', o1)

    def o2():
        vid = C['visit']
        call('opd_nurse', 'POST', f'/opd/visits/{vid}/transition/', {'action': 'call_triage'})
        call('opd_nurse', 'POST', f'/opd/visits/{vid}/transition/', {'action': 'start_triage'})
        call('opd_nurse', 'POST', f'/opd/visits/{vid}/triage/submit/', {
            'chief_complaint': 'Fall from two-wheeler, pain and swelling right thigh', 'pain_score': 8, 'triage_category': 'URGENT',
            'allergies': ['NKDA'], 'conditions': ['Hypertension'],
            'vitals': {'bpSys': 142, 'bpDia': 88, 'pulse': 104, 'temp': 98.8, 'spo2': 97, 'rr': 20, 'height': 170, 'weight': 72}})
        ok(OpdVisit.objects.get(id=vid).status == 'READY_FOR_DOCTOR', 'not ready for the doctor')
        return 'vitals recorded → ready for doctor'
    step('O2', 'OPD nurse', 'triage and vitals', o2)

    def o3():
        vid = C['visit']
        call('ortho', 'POST', f'/opd/visits/{vid}/transition/', {'action': 'call_in'})
        call('ortho', 'POST', f'/opd/visits/{vid}/transition/', {'action': 'seat'})
        call('ortho', 'POST', f'/opd/visits/{vid}/complete/', {
            'diagnosis': 'Closed fracture shaft of right femur', 'chief_complaint': 'Pain and deformity right thigh after a fall',
            'admission': {'wardType': 'Orthopaedic Ward', 'priority': 'URGENT', 'notes': 'Needs ORIF; skin traction until surgery'}})
        ref = AdmissionReferralAdvice.objects.get(opd_visit_id=str(vid))
        C['ref'] = str(ref.id)
        call('ortho', 'POST', f'/opd/visits/{vid}/checkout/', {'routes': ['ADMISSION']})
        return f'consult done, admission advised ({ref.priority}) → in the IPD referral queue'
    step('O3', 'ortho surgeon', 'consult, advise admission', o3)

    # ------------------------------------------------------------ M2: admit to the Orthopaedic Ward (built in Phase 2)
    def m1():
        q = call('ward_mgr', 'GET', '/ipd/referrals')
        ok(C['ref'] in json.dumps(q), 'advice not in the ward referral queue')
        free = Bed.objects.filter(status='AVAILABLE', bed_type='STANDARD', ward__isnull=False).order_by('bed_number')
        bed = (free.filter(ward__code='SB-ORTHO-W').first() or free.first()   # another ward when Orthopaedics is full
               or Bed.objects.filter(status='AVAILABLE', ward__isnull=False).exclude(bed_type='ICU').order_by('bed_number').first())
        ok(bed, 'no free ward bed')
        doc = DoctorProfile.objects.get(user__email=WHO['ortho'])
        a = call('ward_mgr', 'POST', '/ipd/admissions', {'patientId': C['pid'], 'bedId': str(bed.id), 'admittingDoctorId': str(doc.id),
                                                         'admittingDiagnosis': 'Closed fracture shaft of right femur', 'advanceAmountPaid': 0,
                                                         'referralAdviceId': C['ref']})
        C['adm'] = a['id']
        bed.refresh_from_db()
        ok(adm().status == 'ADMITTED' and bed.status == 'OCCUPIED', f'admission {adm().status}, bed {bed.status}')
        ok(AdmissionReferralAdvice.objects.get(id=C['ref']).status == 'ADMITTED', 'referral not closed')
        return f'{adm().admission_number} in {bed.bed_number} · referral closed · bed occupied'
    step('M2.1', 'ward manager', 'admit from the referral to a bed', m1)

    def m2():
        r = call('cashier', 'POST', '/billing/deposits', {'patientId': C['pid'], 'amount': '20000', 'tender_mode': 'UPI', 'notes': 'Admission advance'})
        return f"advance deposit 20,000 ({r.get('deposit_number') or r.get('id')})"
    step('M2.2', 'cashier', 'admission advance deposit', m2)

    def m3():
        r = call('ward_nurse', 'POST', f"/ipd/admissions/{C['adm']}/vitals/", {'systolicBp': 136, 'diastolicBp': 84, 'heartRateBpm': 96,
              'respiratoryRateBpm': 18, 'temperatureF': '99.0', 'spo2Percent': 97, 'avpuResponse': 'ALERT', 'oxygenSupplement': False,
              'nurseNotes': 'Skin traction applied, distal pulses present'})
        return f"vitals charted · MEWS {r.get('mewsScore')} ({r.get('alertLevel')})"
    step('M2.3', 'ward nurse', 'chart vitals', m3)

    def m4():
        r = call('ward_doc', 'POST', f"/ipd/admissions/{C['adm']}/investigations", {'orderType': 'LAB', 'priority': 'ROUTINE',
              'testCode': 'HEM-CBC-01', 'testName': 'Complete Blood Count (CBC)', 'clinicalIndication': 'Pre-operative work-up'})
        inv = InpatientInvestigationOrder.objects.get(id=r['id'])
        ok(inv.lab_order_id, 'no Lab order behind the ward test')
        C['inv'], C['lab'] = str(inv.id), str(inv.lab_order_id)
        ok(BillableChargeItem.objects.filter(department='LAB', source_reference_id=C['lab']).exists(), 'lab charge missing')
        call('ward_nurse', 'POST', f"/ipd/investigations/{inv.id}/collect-sample", {'wristbandScannedVerified': True})
        return f'CBC ordered → Lab order {inv.lab_order.barcode} with its charge · sample collected on the ward'
    step('M2.4', 'ward doctor', 'order pre-op blood test', m4)

    def m5():
        lab = C['lab']
        call('lab_tech', 'POST', f'/lab/orders/{lab}/receive-sample/')
        call('lab_tech', 'POST', f'/lab/orders/{lab}/start-analysis/', {'analyzerId': 'an-au680'})
        call('lab_tech', 'POST', f'/lab/orders/{lab}/results/', {'submit': True, 'parameters': [
            {'name': 'Hemoglobin', 'paramName': 'Hemoglobin', 'unit': 'g/dL', 'low': 13.5, 'high': 17.5, 'criticalLow': 7.0, 'criticalHigh': 20.0, 'observedValue': '12.1'},
            {'name': 'WBC Count', 'paramName': 'WBC Count', 'unit': '10^3/uL', 'low': 4.0, 'high': 11.0, 'criticalLow': 2.0, 'criticalHigh': 30.0, 'observedValue': '9.8'}]})
        call('pathologist', 'POST', '/lab/reports/approve/', {'orderId': lab, 'remarks': 'Mild anaemia; fit for surgery from a haematology view.'})
        inv = InpatientInvestigationOrder.objects.get(id=C['inv'])
        return f'Lab received → analysed → pathologist signed · ward order now {inv.status}'
    step('M2.5', 'lab', 'lab reports the test back to the ward', m5)

    def m6():
        from apps.pharmacy.services import PharmacyStockService
        meds = call('ward_nurse', 'GET', '/pharmacy/medicines/?q=Paracetamol')
        meds = meds.get('results', meds) if isinstance(meds, dict) else meds
        meds = [m for m in meds if sum(b.here for b in PharmacyStockService.get_active_batches(m['id'])) >= 6]   # in stock
        ok(meds, 'no Paracetamol in stock in the formulary')
        r = call('ward_nurse', 'POST', f"/ipd/admissions/{C['adm']}/indents/", {'priority': 'ROUTINE', 'notes': 'Analgesia',
              'items': [{'medicineId': meds[0]['id'], 'dosage': '650mg', 'route': 'ORAL', 'quantityRequested': 6}]})
        ind = WardMedicationIndent.objects.get(id=r['id'])
        ok(ind.pharmacy_order_id, 'indent did not reach Pharmacy')
        d = call('pharmacist', 'POST', f"/ipd/indents/{ind.id}/dispense/", {})
        ok(d.get('status') == 'DISPENSED', f"indent {d.get('status')}")
        return f"ward indent for 6 × {meds[0]['name']} → Pharmacy order → issued from stock ({d.get('status')})"
    step('M2.6', 'ward nurse', 'ward medicine indent → Pharmacy issues', m6)

    # ------------------------------------------------------------ M3: planned surgery by the Orthopaedics surgeon
    def s1():
        proc = call('ortho', 'GET', '/ot/procedures?active=1')
        orif = next(p for p in proc if p['code'] == 'OT-ORIF-FEM')
        r = call('ortho', 'POST', '/ot/surgeries', {'admissionId': C['adm'], 'procedureId': orif['id'], 'urgency': 'URGENT',
                                                    'bloodRequired': False, 'preOpDiagnosis': 'Closed fracture shaft right femur'})
        C['sid'] = r['id']
        ok(r['status'] == 'REQUESTED', r['status'])
        return f"{r['bookingNumber'] if 'bookingNumber' in r else r['id'][:8]} ORIF femur requested by the Orthopaedic Surgeon"
    step('M3.1', 'ortho surgeon', 'request surgery from the admission', s1)

    def s2():
        anaes = User.objects.get(email=WHO['anaes'])
        theatre = Theatre.objects.get(code='OT-2')
        base = (timezone.localtime() + timedelta(days=1)).replace(minute=0, second=0, microsecond=0)
        for h in range(8, 19):
            start = base.replace(hour=h)
            try:
                r = call('ot_mgr', 'POST', f"/ot/surgeries/{C['sid']}/schedule", {'theatreId': str(theatre.id), 'start': start.isoformat(),
                                                                                  'anaesthetistId': str(anaes.id)})
                return f"scheduled in OT-2 tomorrow {start:%H:%M} with Dr. Vivek Rao (anaesthesia) · {r['status']}"
            except AssertionError as e:
                if 'already' not in str(e).lower() and 'clash' not in str(e).lower() and 'busy' not in str(e).lower() and 'booked' not in str(e).lower():
                    raise
        raise AssertionError('no free slot tomorrow in OT-2')
    step('M3.2', 'OT manager', 'schedule (no double booking)', s2)

    def s3():
        sid = C['sid']
        items = [('SURGICAL_CONSENT', 'ortho', {'basis': 'PATIENT', 'signedBy': f'{FIRST} {LAST}'}),
                 ('ANAESTHESIA_CONSENT', 'anaes', {'basis': 'PATIENT', 'signedBy': f'{FIRST} {LAST}'}),
                 ('NIL_BY_MOUTH', 'ward_nurse', {'since': (timezone.now() - timedelta(hours=8)).isoformat()}),
                 ('INVESTIGATIONS', 'anaes', {'notes': 'Hb 12.1, WBC 9.8 (signed CBC)'}),
                 ('BLOOD', 'ward_nurse', {}),
                 ('SITE_MARKED', 'ortho', {'site': 'Right thigh', 'side': 'RIGHT'}),
                 ('FITNESS', 'anaes', {'fitness': 'FIT', 'asa': 2})]
        for item, who, body in items:
            call(who, 'POST', f'/ot/surgeries/{sid}/preop/{item}', body)
        chk = call('ot_nurse', 'GET', f'/ot/surgeries/{sid}/preop')
        ok(chk['ready'], f"checklist not ready: {chk.get('missing')}")
        return '7 pre-op items, each by its own role (consents, NBM, investigations, blood, site, ASA 2) → READY'
    step('M3.3', 'ward + OT', 'pre-op checklist', s3)

    def s4():
        sid = C['sid']
        call('ot_nurse', 'POST', f'/ot/surgeries/{sid}/receive', {'identityConfirmed': True, 'siteConfirmed': True})
        ok(adm().status in ('PRE_OP', 'IN_OT'), f'admission {adm().status}')
        log = lambda kind, who, **b: call(who, 'POST', f'/ot/surgeries/{sid}/intraop/{kind}', b)
        log('SIGN_IN', 'ot_nurse', identityConfirmed=True, siteConfirmed=True, procedureConfirmed=True, consentConfirmed=True, siteMarked=True,
            machineChecked=True, oximeterOn=True, allergy='NO', difficultAirway='NO', bloodLoss500='NO')
        call('anaes', 'POST', f'/ot/surgeries/{sid}/start', {})
        log('COUNT', 'ot_nurse', stage='INITIAL', swabs=20, needles=5, instruments=40)
        log('TIME_OUT', 'ot_nurse', teamIntroduced=True, patientSiteProcedureConfirmed=True, criticalEventsReviewed=True, antibiotic='YES', imaging='YES')
        log('TIME', 'ortho', mark='INCISION')
        log('TIME', 'ot_nurse', mark='CLOSURE')
        log('COUNT', 'ot_nurse', stage='CLOSING', swabs=20, needles=5, instruments=40)
        log('SIGN_OUT', 'ot_nurse', procedureRecorded=True, equipmentChecked=True, specimen='NOT_APPLICABLE')
        call('anaes', 'POST', f'/ot/surgeries/{sid}/recovery', {})
        return f'received (admission {adm().status}) → WHO sign-in, time-out, counts match, sign-out → recovery'
    step('M3.4', 'OT team', 'theatre: WHO checklist, counts, recovery', s4)

    def s5():
        sid = C['sid']
        call('recovery', 'POST', f'/ot/surgeries/{sid}/intraop/ALDRETE', {'activity': 2, 'respiration': 2, 'circulation': 2, 'consciousness': 2, 'spo2': 1})
        call('anaes', 'POST', f'/ot/surgeries/{sid}/intraop/FIT_FOR_WARD', {'destination': 'WARD'})
        call('recovery', 'POST', f'/ot/surgeries/{sid}/handover', {'situation': 'Post ORIF right femur, stable', 'background': 'ASA 2, spinal',
             'assessment': 'Aldrete 9, pain 4', 'recommendation': 'Neurovascular checks 1-hourly, limb elevation', 'receivedBy': 'Sr. Kavita Verma (Ortho ward)'})
        ok(adm().status == 'POST_OP', f'admission {adm().status} (expected POST_OP)')
        return 'Aldrete 9 → fit for ward → SBAR handover → admission POST_OP'
    step('M3.5', 'recovery', 'recovery and handover to the ward', s5)

    def s6():
        sid = C['sid']
        before = bill()['total_charges'] if 'total_charges' in bill() else None
        call('ortho', 'POST', f'/ot/surgeries/{sid}/intraop/OP_NOTE', {'procedurePerformed': 'ORIF right femur with intramedullary nail',
             'findings': 'Transverse mid-shaft fracture', 'complications': 'None', 'bloodLossMl': 300, 'postOpOrders': 'IV antibiotics 24 h, DVT prophylaxis'})
        call('anaes', 'POST', f'/ot/surgeries/{sid}/intraop/ANAES_NOTE', {'technique': 'Spinal anaesthesia', 'complications': 'None'})
        r = call('ortho', 'POST', f'/ot/surgeries/{sid}/close', {})
        ok(r['status'] == 'CLOSED', r['status'])
        s = SurgeryBooking.objects.get(id=sid)
        ok(s.charges_posted_at, 'OT charges not posted')
        return f"operation + anaesthesia notes signed → CLOSED by the operating surgeon · OT charges posted to the running bill"
    step('M3.6', 'ortho surgeon', 'notes and close; charges to the bill', s6)

    # ------------------------------------------------------------ M2: discharge through every gate
    def d1():
        a = C['adm']
        call('ward_doc', 'POST', f'/ipd/admissions/{a}/discharge-clearance/', {'dischargeType': 'STANDARD', 'initialNotes': 'Wound healthy, mobilising with walker'})
        call('ortho', 'POST', f'/ipd/admissions/{a}/discharge-clearance/clinical/', {'dischargeType': 'STANDARD', 'dischargeCondition': 'STABLE',
             'finalDiagnosis': 'Closed fracture shaft right femur, ORIF done', 'hospitalCourse': 'Admitted, ORIF with IM nail, uneventful recovery.',
             'icd10Codes': ['S72.3'], 'followUpInstructions': 'Review in Orthopaedics OPD in 2 weeks, suture removal', 'signNow': True})
        ok(adm().status == 'DISCHARGE_INITIATED', adm().status)
        return 'discharge started (missing bed-days charged, D2) → clinical gate signed by the treating Orthopaedic Surgeon'
    step('D1', 'ortho surgeon', 'start discharge; treating consultant signs (D1)', d1)

    def d2():
        a = C['adm']
        call('pharmacist', 'POST', f'/ipd/admissions/{a}/discharge-clearance/department-noc/', {'department': 'PHARMACY', 'cleared': True})
        call('lab_tech', 'POST', f'/ipd/admissions/{a}/discharge-clearance/department-noc/', {'department': 'LAB', 'cleared': True})
        call('ward_nurse', 'POST', f'/ipd/admissions/{a}/discharge-clearance/department-noc/', {'department': 'NURSING', 'cleared': True,
             'checklist': {'cannulaRemoved': True, 'linenAndBadgesCollected': True}})
        return 'Pharmacy, Lab and Nursing clearances (NOCs) given'
    step('D2', 'departments', 'department clearances', d2)

    def d3():
        a = C['adm']
        b = bill()
        due = Decimal(str(b['net_balance']))
        r = call('ipd_cashier', 'POST', f'/ipd/admissions/{a}/discharge-clearance/financial/', {'notes': 'Checking balance'}, expect=(200, 400))
        paid_now = '0'
        if due > 0:
            ok('error' in r, 'financial gate cleared while money was owed')
            call('cashier', 'POST', '/billing/deposits', {'patientId': C['pid'], 'amount': str(due), 'tender_mode': 'CARD', 'notes': 'Final settlement'})
            paid_now = str(due)
            call('ipd_cashier', 'POST', f'/ipd/admissions/{a}/discharge-clearance/financial/', {'notes': 'Settled at the billing counter'})
        b2 = bill()
        ok(Decimal(str(b2['net_balance'])) <= 0, f"still owed {b2['net_balance']}")
        from apps.billing.models import IPDRunningLedger
        kinds = sorted(set(IPDRunningLedger.objects.filter(admission_id=C['adm']).values_list('item_type', flat=True)))
        return f"bill {b['bill_total']} (running ledger: {', '.join(kinds)}; departments {b['department_total']}) · due {due} → paid {paid_now} → financial gate cleared"
    step('D3', 'IPD cashier', 'final bill, settlement, financial gate', d3)

    def d4():
        a = C['adm']
        gp = call('discharge', 'POST', f'/ipd/admissions/{a}/discharge-clearance/gate-pass/', {})
        ex = call('ward_mgr', 'POST', f'/ipd/admissions/{a}/discharge-clearance/physical-exit/', {'guardName': 'Officer Baldev Singh', 'exitGate': 'Main Gate 1'})
        ok(adm().status == 'DISCHARGED', adm().status)
        bed = Bed.objects.get(id=adm().bed_id) if adm().bed_id else None
        return f"gate pass {gp.get('gate_pass_number')} → exit · DISCHARGED · bed {bed.bed_number if bed else '?'} {bed.status if bed else ''} · MRD {ex.get('mrd_dossier_number')}"
    step('D4', 'discharge desk', 'gate pass and exit', d4)
except SystemExit:
    pass

f = [r for r in RESULTS if r[0] == 'FAIL']
print(f"\nPHASE 3 {'PASSED' if not f and len(RESULTS) else 'STOPPED'} — {len(RESULTS) - len(f)}/{len(RESULTS)} steps")
