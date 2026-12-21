# Phase 2 (test plan §12 M0): admin journey through the REAL local server with real logins, DB checks after each step.
# Run: manage.py shell -c "exec(open(r'...phase2.py').read())"   (local SQLite only). Leaves its data in place (demo data).
import json, urllib.request, urllib.error, time
from decimal import Decimal
from django.conf import settings
assert settings.DATABASES['default']['ENGINE'].endswith('sqlite3'), 'local only'
from apps.accounts.models import User, DoctorProfile
from apps.organization.models import Building, Floor, Ward, Bed, Department, DepartmentService, StaffDepartmentAssignment
from apps.billing.models import TariffMaster, BillableChargeItem
from apps.opd.models import OpdVisit
from apps.audit.models import AuditLog

BASE = 'http://127.0.0.1:8000/api/v1'
PW = 'Password123!'
TOK = {}
RESULTS = []


def login(email):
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
            data = {'raw': raw[:300].decode(errors='replace')}
    if expect is None and code >= 400:
        raise AssertionError(f'{who} {method} {path} -> {code} {str(data)[:300]}')
    if expect is not None and code not in (expect if isinstance(expect, tuple) else (expect,)):
        raise AssertionError(f'{who} {method} {path} -> {code}, expected {expect}: {str(data)[:300]}')
    return data


def step(sid, actor, what, fn):
    t = time.time()
    try:
        note = fn()
        RESULTS.append(('PASS', sid, actor, what, note))
        print(f'  PASS  {sid:6} {actor:14} {what} — {note}  ({time.time() - t:.1f}s)')
    except Exception as e:
        RESULTS.append(('FAIL', sid, actor, what, str(e)))
        print(f'  FAIL  {sid:6} {actor:14} {what} — {e}')


def ok(cond, msg):
    if not cond:
        raise AssertionError(msg)


ADMIN, BILLING, CASHIER, RECEPTION = 'admin@northhospital.com', 'billing.admin@northhospital.com', 'cashier@northhospital.com', 'reception@northhospital.com'
C = {}
print('\nPHASE 2 — M0 admin journey (local server)\n')

# ---------------------------------------------------------------- M0-A build the hospital
def a2():
    b = Building.objects.filter(code='SURG-BLK').first()
    if not b:
        call(ADMIN, 'POST', '/organization/campus', {'action': 'building', 'code': 'SURG-BLK', 'name': 'Surgical Block', 'type': 'Surgical & Inpatient Block',
                                                     'total_floors': 3, 'basements': 0, 'fire_noc_status': 'APPROVED'})
        b = Building.objects.get(code='SURG-BLK')
    C['building'] = b
    ok(AuditLog.objects.filter(entity_id=str(b.id)).exists(), 'building not audited')
    return f'{b.code} {b.name}'
step('A2', 'admin', 'add a building', a2)

def a3():
    for lvl in (0, 1):
        if not Floor.objects.filter(building=C['building'], level=lvl).exists():
            call(ADMIN, 'POST', '/organization/campus', {'action': 'floor', 'building_id': str(C['building'].id), 'code': f'SB-{lvl}', 'level': lvl,
                                                         'label': 'Ground' if lvl == 0 else 'First'})
    fl = list(Floor.objects.filter(building=C['building']).order_by('level'))
    ok([f.level for f in fl][:2] == [0, 1], f'floors {[f.level for f in fl]}')
    C['floor'] = fl[1]
    return f'{len(fl)} floors, levels {[f.level for f in fl]}'
step('A3', 'admin', 'add floors', a3)

def a4():
    w = Ward.objects.filter(code='SB-ORTHO-W').first()
    if not w:
        call(ADMIN, 'POST', '/organization/campus', {'action': 'ward', 'floor_id': str(C['floor'].id), 'code': 'SB-ORTHO-W', 'name': 'Orthopaedic Ward',
                                                     'type': 'General Ward', 'planned_beds': 6})
        w = Ward.objects.get(code='SB-ORTHO-W')
    C['ward'] = w
    tree = call(ADMIN, 'GET', '/organization/campus')
    ok('SB-ORTHO-W' in json.dumps(tree), 'ward not in the campus tree')
    return f'{w.code} on {C["floor"].code}'
step('A4', 'admin', 'add a ward', a4)

def a6():
    if not Bed.objects.filter(ward=C['ward']).exists():
        call(ADMIN, 'POST', '/organization/campus', {'action': 'add-beds', 'ward_id': str(C['ward'].id), 'count': 4, 'bed_type': 'STANDARD'})
        call(ADMIN, 'POST', '/organization/campus', {'action': 'add-beds', 'ward_id': str(C['ward'].id), 'count': 2, 'bed_type': 'ICU'})
    beds = Bed.objects.filter(ward=C['ward'])
    ok(beds.count() == 6 and beds.filter(bed_type='ICU').count() == 2, f'{beds.count()} beds')
    ok(all(b.status == 'AVAILABLE' for b in beds), 'new beds not AVAILABLE')
    return f'{beds.count()} beds (4 standard, 2 ICU), all available'
step('A6', 'admin', 'add beds with bed types', a6)

def a6b():
    beds = call('ipd@northhospital.com', 'GET', '/organization/beds')
    nums = json.dumps(beds)
    ok(Bed.objects.filter(ward=C['ward']).first().bed_number in nums, 'new beds not visible to the ward manager')
    return 'IPD ward manager sees the new beds'
step('A6b', 'ward mgr', 'new beds reach IPD', a6b)

# ---------------------------------------------------------------- M0-B departments from the template
def b1():
    if not Department.objects.filter(code='ENT').exists():
        call(ADMIN, 'POST', '/organization/departments/admin', {'action': 'create', 'code': 'ENT', 'name': 'ENT Clinic', 'floor': 0, 'room': 'G-14',
              'head': 'Dr. Kavya Rao', 'consultationFee': '500',
              'roleLabels': {'DOCTOR': 'ENT Specialist', 'NURSE': 'ENT Nurse', 'DEPARTMENT_ADMIN': 'ENT Clinic Manager'},
              'services': [{'code': 'ENT-AUDIO', 'name': 'Pure-tone audiometry', 'price': '800'},
                           {'code': 'ENT-ENDO', 'name': 'Diagnostic nasal endoscopy', 'price': '1500'}]})
    d = Department.objects.get(code='ENT')
    ok(d.template == 'CLINIC' and not d.is_surgical, 'ENT not a non-surgical template department')
    ok(DepartmentService.objects.filter(department=d).count() == 3, 'services missing')
    ok(not TariffMaster.objects.filter(code='ENT-ENDO').exists() or DepartmentService.objects.get(code='ENT-ENDO').status == 'APPROVED',
       'a tariff exists before Billing approved it')
    return 'ENT Clinic (non-surgical) · 3 prices waiting for Billing'
step('B1', 'admin', 'create non-surgical department', b1)

def b2():
    if not Department.objects.filter(code='ORTHO').exists():
        call(ADMIN, 'POST', '/organization/departments/admin', {'action': 'create', 'code': 'ORTHO', 'name': 'Orthopaedics', 'floor': 1, 'surgical': True,
              'consultationFee': '700', 'roleLabels': {'SURGEON': 'Orthopaedic Surgeon', 'DOCTOR': 'Orthopaedic Physician'},
              'services': [{'code': 'ORTHO-POP', 'name': 'Plaster cast application', 'price': '1200'}]})
    d = Department.objects.get(code='ORTHO')
    ok(d.is_surgical, 'not surgical')
    return 'Orthopaedics (surgical) · 2 prices waiting'
step('B2', 'admin', 'create surgical department', b2)

def b7():
    r = call(ADMIN, 'POST', '/organization/departments/admin', {'action': 'create', 'code': 'LAB', 'name': 'Second Lab'}, expect=400)
    r2 = call('surgeon@northhospital.com', 'POST', '/organization/departments/admin', {'action': 'create', 'code': 'DERM', 'name': 'Dermatology'}, expect=403)
    ok(not Department.objects.filter(code='DERM').exists(), 'non-admin created a department')
    return f"built-in refused: {r['error'][:60]}… · non-admin 403"
step('B7', 'admin', 'built-in kind and non-admin refused', b7)

def b4():
    pend = call(BILLING, 'GET', '/organization/clinic-services?status=PENDING')['services']
    mine = [s for s in pend if s['department'] in ('ENT', 'ORTHO')]
    any_svc = DepartmentService.objects.filter(department__code='ENT').first()
    call(ADMIN, 'POST', f"/organization/clinic-services/{any_svc.id}/decide", {'approve': True}, expect=(400, 403))   # admin never approves prices
    for s in mine:
        price = '750' if s['code'] == 'ENT-AUDIO' else None
        call(BILLING, 'POST', f"/organization/clinic-services/{s['id']}/decide", {'approve': True, **({'price': price, 'note': 'Market rate'} if price else {})})
    ok(TariffMaster.objects.get(code='ENT-AUDIO').base_price == Decimal('750.00'), 'corrected price not applied')
    ok(TariffMaster.objects.filter(code__in=['ENT-CONSULT', 'ENT-ENDO', 'ORTHO-CONSULT', 'ORTHO-POP']).count() == 4, 'tariffs missing')
    ok(DepartmentService.objects.filter(department__code__in=['ENT', 'ORTHO'], status='APPROVED').count() == 5, 'not all 5 prices approved')
    return f'{len(mine)} prices approved now, 5 approved in total (audiometry corrected 800 → 750) · Hospital Admin refused'
step('B4', 'billing admin', 'approve department prices', b4)

STAFF = [  # email, first, last, role, department
    ('ent.manager@northhospital.com', 'Ritu', 'Malhotra', 'DEPARTMENT_ADMIN', 'ENT'),
    ('ent.doctor@northhospital.com', 'Kavya', 'Rao', 'DOCTOR', 'ENT'),
    ('ent.nurse@northhospital.com', 'Sonia', 'Dsouza', 'NURSE', 'ENT'),
    ('ortho.surgeon@northhospital.com', 'Rohit', 'Bhatia', 'SURGEON', 'ORTHO'),
    ('ortho.manager@northhospital.com', 'Imran', 'Shaikh', 'DEPARTMENT_ADMIN', 'ORTHO'),
]

def b5():
    made = 0
    for email, first, last, role, dept in STAFF:
        u = User.objects.filter(email=email).first()
        if not u:
            body = {'firstName': first, 'lastName': last, 'email': email, 'role': role, 'licenseNumber': f'MCI-{last.upper()}-1'}
            call(ADMIN, 'POST', '/organization/staff', body)
            u = User.objects.get(email=email)
            u.set_password(PW)          # local demo logins share the demo password (testing phase)
            u.save(update_fields=['password'])
            made += 1
        if not StaffDepartmentAssignment.objects.filter(user=u, department__code=dept, is_active=True).exists():
            call(ADMIN, 'POST', f'/organization/staff/{u.id}/assign', {'department': dept, 'reason': 'Phase 2 department set-up'})
    pharm = User.objects.get(email='pharmacy@northhospital.com')
    r = call(ADMIN, 'POST', f'/organization/staff/{pharm.id}/assign', {'department': 'ENT', 'reason': 'Checking the template rule'}, expect=400)
    ok('template roles' in r['error'], f"pharmacist refused for the wrong reason: {r['error']}")
    doc = DoctorProfile.objects.get(user__email='ent.doctor@northhospital.com')
    ok(doc.department == 'ENT Clinic' and doc.consultation_fee == Decimal('500.00'), f'doctor profile {doc.department} {doc.consultation_fee}')
    return f'{made} new logins, 5 posted · ENT doctor on the OPD desk at fee 500 · pharmacist refused ({r["error"][:40]}…)'
step('B5', 'admin', 'post staff (template roles only)', b5)

def b6():
    cards = call(None, 'GET', '/organization/login-departments')['departments']
    ent = next(c for c in cards if c['code'] == 'ENT')
    ok({'role': 'DOCTOR', 'label': 'ENT Specialist'} in ent['roles'], 'role name missing on the login card')
    ok('ent.doctor@northhospital.com' in [s['email'] for s in ent.get('staff', [])], 'staff missing on the login card')
    homes = {e: call(None, 'POST', '/auth/login/', {'emailOrUsername': e, 'password': PW})['user']['homeRoute'] for e, *_ in STAFF}
    ok(homes['ent.manager@northhospital.com'] == '/clinic/ENT' and homes['ent.doctor@northhospital.com'] == '/doctor'
       and homes['ent.nurse@northhospital.com'] == '/nurse', f'routes {homes}')
    return f"{len(cards)} departments on the login screen · ENT manager → /clinic/ENT, doctor → /doctor, nurse → /nurse"
step('B6', 'anyone', 'new departments on the login screen', b6)

# ---------------------------------------------------------------- an ENT patient, token to bill
def p1():
    stamp = str(int(time.time()))[-6:]
    p = call(RECEPTION, 'POST', '/patients/', {'firstName': 'Neha', 'lastName': f'Kulkarni', 'dateOfBirth': '1990-04-12', 'gender': 'FEMALE',
                                               'phoneNumber': f'98{stamp}11'})
    C['uhid'] = p['uhid']
    doc = DoctorProfile.objects.get(user__email='ent.doctor@northhospital.com')
    v = call(RECEPTION, 'POST', '/opd/visits/', {'uhid': p['uhid'], 'doctor': str(doc.id), 'visit_type': 'NEW'})
    visit = OpdVisit.objects.get(id=v['id'])
    C['visit'] = visit
    from apps.opd.services import config, _fee
    t = config('tariff') or {}
    extras = (_fee(t.get('triageVitalsFee')) or 0) + (_fee(t.get('intakeRegistrationFee')) or 0)
    ok(visit.fee_amount == Decimal('500.00') + extras, f'fee {visit.fee_amount} != approved ENT fee 500 + OPD triage/registration {extras}')
    C['extras'] = extras
    charge = BillableChargeItem.objects.get(source_reference_id=str(visit.appointment_id))
    pay = call(CASHIER, 'POST', '/billing/cashier/bill-and-collect/', {'uhid': p['uhid'], 'charge_ids': [str(charge.id)], 'encounter_type': 'OPD',
                                                                       'split_payments': [{'tender_mode': 'CASH', 'amount': str(charge.total_amount)}]})
    charge.refresh_from_db()
    ok(charge.invoice and charge.invoice.status == 'PAID', 'consultation not paid')
    return f'{p["uhid"]} token {visit.token_number} with Dr. Kavya Rao (ENT) · fee {visit.fee_amount} (500 ENT + {C["extras"]} OPD triage/registration) PAID {charge.invoice.invoice_number}'
step('P1', 'reception', 'ENT patient: token + fee', p1)

def p2():
    st = call('ent.manager@northhospital.com', 'GET', '/organization/clinics/ENT')
    ok(any(v['id'] == str(C['visit'].id) for v in st['visits']), 'visit not in the ENT workspace')
    q = call('ent.doctor@northhospital.com', 'GET', f"/opd/visits/?doctor={DoctorProfile.objects.get(user__email='ent.doctor@northhospital.com').id}")
    ok(str(C['visit'].id) in json.dumps(q), "visit not in the ENT doctor's queue")
    return f"ENT workspace: {st['today']['visits']} patient(s) today · in Dr. Rao's queue"
step('P2', 'ENT manager', 'patient visible in ENT workspace and doctor queue', p2)

def p3():
    audio = DepartmentService.objects.get(code='ENT-AUDIO')
    r = call('ent.nurse@northhospital.com', 'POST', '/organization/clinics/ENT/charge', {'visitId': str(C['visit'].id), 'serviceId': str(audio.id)})
    ch = BillableChargeItem.objects.get(id=r['chargeId'])
    ok(ch.total_amount == Decimal('750.00') and ch.status == 'PENDING', f'charge {ch.total_amount} {ch.status}')
    call(CASHIER, 'POST', '/billing/cashier/bill-and-collect/', {'uhid': C['uhid'], 'charge_ids': [str(ch.id)], 'encounter_type': 'OPD',
                                                                 'split_payments': [{'tender_mode': 'UPI', 'amount': str(ch.total_amount)}]})
    ch.refresh_from_db()
    ok(ch.invoice and ch.invoice.status == 'PAID', 'service not paid')
    return f'audiometry 750 charged by the ENT nurse → cashier collected ({ch.invoice.invoice_number})'
step('P3', 'ENT nurse', 'charge an approved service; cashier collects', p3)

# ---------------------------------------------------------------- surgical department and supervision
def s1():
    st = call('ortho.surgeon@northhospital.com', 'GET', '/ot/staff')
    ok('Bhatia' in json.dumps(st['surgeons']), 'ortho surgeon not listed in OT')
    return 'Orthopaedic surgeon listed as an OT surgeon'
step('S1', 'ortho surgeon', 'surgical department reaches OT', s1)

def c1():
    o = call(ADMIN, 'GET', '/organization/admin-overview')
    for k in ('ot', 'hr', 'radiology', 'ipd', 'emergency', 'auditors', 'clinics'):
        ok(k in o and o[k] is not None, f'{k} missing from the overview')
    ent = next(c for c in o['clinics'] if c['code'] == 'ENT')
    ok(ent['visits_today'] >= 1 and ent['prices_waiting'] == 0, f'ENT card {ent}')
    ok('salary' not in json.dumps(o['hr']).lower(), 'salary data in the admin overview')
    beds = o['beds']
    return f"overview: ENT {ent['visits_today']} today · OT {o['ot']['on_list_today']} on list · beds {beds['occupied']}/{beds['total']} · {len(o['auditors'])} auditor(s) with access"
step('C1', 'admin', 'admin overview covers every department', c1)

def c2():
    rows = call(ADMIN, 'GET', '/organization/departments/admin')['departments']
    ent = next(r for r in rows if r['code'] == 'ENT')
    ok(ent['workspace'] == '/clinic/ENT' and ent['clinic']['services'].get('APPROVED') == 3, f"ENT row {ent['workspace']} {ent['clinic']}")
    ok(ent['staff_count'] >= 3, 'ENT staff not counted')
    acts = set(AuditLog.objects.filter(action__startswith='DEPARTMENT_').values_list('action', flat=True))
    ok({'DEPARTMENT_CREATED', 'DEPARTMENT_SERVICE_APPROVED', 'DEPARTMENT_SERVICE_CHARGED', 'DEPARTMENT_ASSIGNED'} <= acts, f'audit {acts}')
    return f"Departments list: ENT {ent['staff_count']} staff, 3 prices approved · every step in the audit trail"
step('C2', 'admin', 'department supervision and audit', c2)

def c8():
    call(ADMIN, 'GET', '/hr/payroll/runs/', expect=(403, 404))
    return 'Hospital Admin has no payroll access'
step('C8', 'admin', 'no salary access', c8)

f = [r for r in RESULTS if r[0] == 'FAIL']
print(f"\nPHASE 2 {'PASSED' if not f else 'FAILED'} — {len(RESULTS) - len(f)}/{len(RESULTS)} steps")
