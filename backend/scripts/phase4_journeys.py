# Phase 4 (hospital-workflow-test-plan §3): M4 emergency (home, and admitted to IPD) and M8 critical result callback,
# through the REAL local server with real logins, checking the database after each step. M5 stock and M6 money run
# with the existing runners (inventory_workflow, dept_workflow). Local SQLite only; leaves its data in place.
#   manage.py shell -c "exec(open(r'scripts/phase4_journeys.py', encoding='utf-8').read())"
import json, time, urllib.error, urllib.request

from django.conf import settings

assert settings.DATABASES['default']['ENGINE'].endswith('sqlite3'), 'local only'
from apps.billing.models import BillableChargeItem
from apps.emergency.models import EdVisit
from apps.ipd.models import AdmissionReferralAdvice
from apps.lab.models import CriticalCallback, LabOrder

BASE, PW = 'http://127.0.0.1:8000/api/v1', 'Password123!'
TOK, RESULTS, C = {}, [], {}
WHO = {'ed_reception': 'reception.ed@northhospital.com', 'ed_triage': 'triage.ed@northhospital.com', 'ed_doctor': 'doctor.ed@northhospital.com',
       'ed_nurse': 'nurse.ed@northhospital.com', 'ed_cashier': 'billing.ed@northhospital.com', 'ward_mgr': 'ipd@northhospital.com',
       'lab_tech': 'lab@northhospital.com', 'pathologist': 'pathologist@northhospital.com', 'admin': 'admin@northhospital.com'}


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


def step(sid, actor, what, fn):
    t = time.time()
    try:
        note = fn()
        RESULTS.append(('PASS', sid))
        print(f'  PASS  {sid:5} {actor:13} {what} — {note}  ({time.time() - t:.1f}s)')
    except Exception as e:
        RESULTS.append(('FAIL', sid))
        print(f'  FAIL  {sid:5} {actor:13} {what} — {e}')


def ok(cond, msg):
    if not cond:
        raise AssertionError(msg)


def visit(key):
    return EdVisit.objects.get(id=C[key])


print('\nPHASE 4 — M4 emergency + M8 critical callback (local server)\n')

# ---------------------------------------------------------------- M4a: walk-in, treated, billed, home
def e1():
    v = call('ed_reception', 'POST', '/emergency/visits/', {})
    C['v1'] = v['id']
    ok(v['state'] == 'ARRIVED' and v['patient']['isTemporary'], f"{v['state']}")
    t = call('ed_triage', 'POST', f"/emergency/visits/{v['id']}/triage/", {'category': 'URGENT', 'pulse': 112, 'spo2': 96})
    ok(t.get('bed'), 'no bay given at triage')
    return f"{v['edNumber']} arrived (temporary patient) → triage URGENT → bay {t['bed']['code'] if isinstance(t.get('bed'), dict) else t.get('bed')}"
step('E1', 'ED front desk', 'arrival in one tap, triage gives a bay', e1)

def e2():
    vid = C['v1']
    call('ed_doctor', 'POST', f'/emergency/visits/{vid}/take/')
    o = call('ed_doctor', 'POST', f'/emergency/visits/{vid}/orders/', {'kind': 'LAB', 'name': 'Complete Blood Count (CBC)'})
    o = o if isinstance(o, list) else o.get('orders', [o])
    lab_link = next((x['link'] for x in o if x.get('link')), None)
    ok(lab_link and lab_link['department'] == 'LAB', f'no Lab order behind the ED order: {o}')
    C['ed_lab'] = lab_link['number']
    lab = LabOrder.objects.get(order_number=lab_link['number'])
    ok(lab.priority == 'STAT', f'lab priority {lab.priority}')
    return f"doctor takes the patient → CBC goes to the Lab as STAT ({lab.order_number})"
step('E2', 'ED doctor', 'take the patient, STAT lab order', e2)

def e3():
    vid = C['v1']
    r = call('ed_doctor', 'POST', f'/emergency/visits/{vid}/disposition/', {'kind': 'DISCHARGED'}, expect=400)   # diagnosis + advice needed
    d = call('ed_doctor', 'POST', f'/emergency/visits/{vid}/disposition/', {'kind': 'DISCHARGED', 'diagnosis': 'Acute gastroenteritis',
                                                                             'advice': 'ORS, bland diet', 'details': {'followUp': 'OPD in 3 days'}})
    ok(d['state'] == 'DISPOSITION_DECIDED', d['state'])
    return 'discharge refused without diagnosis/advice → decided: home'
step('E3', 'ED doctor', 'disposition: home', e3)

def e4():
    vid = C['v1']
    call('ed_cashier', 'POST', '/emergency/bills/shift/', {'openingFloat': '2000'}, expect=(201, 400))   # 400 = already open
    b = call('ed_cashier', 'GET', f'/emergency/visits/{vid}/bill/')
    due = b['totals']['due']
    ok(due is not None and float(due) > 0, f'nothing due on the ED bill: {str(b)[:200]}')
    s = call('ed_cashier', 'POST', f'/emergency/visits/{vid}/bill/settle/', {'payments': [{'tenderMode': 'CASH', 'amount': str(due)}]})
    left = s['totals']['due']
    ok(float(left) == 0, f'still due {left}')
    return f"ED bill (facility charge by triage) {due} settled in cash → status {s['status']}"
step('E4', 'ED cashier', 'ED bill settled', e4)

def e5():
    r = call('ed_nurse', 'POST', f"/emergency/visits/{C['v1']}/close/")
    ok(r['state'] == 'CLOSED', r['state'])
    lab = LabOrder.objects.get(order_number=C['ed_lab'])
    return f"patient leaves → visit CLOSED, bay to cleaning · the undrawn CBC is {lab.status} in the Lab"
step('E5', 'ED nurse', 'patient leaves, visit closed', e5)

# ---------------------------------------------------------------- M4b: ED → IPD admission
def e6():
    v = call('ed_reception', 'POST', '/emergency/visits/', {})
    C['v2'] = v['id']
    call('ed_triage', 'POST', f"/emergency/visits/{v['id']}/triage/", {'category': 'IMMEDIATE', 'pulse': 128, 'spo2': 89})
    call('ed_doctor', 'POST', f"/emergency/visits/{v['id']}/take/")
    d = call('ed_doctor', 'POST', f"/emergency/visits/{v['id']}/disposition/", {'kind': 'ADMITTED', 'diagnosis': 'Community acquired pneumonia, hypoxic',
                                                                                 'advice': 'Admit under medicine, oxygen', 'details': {'wardType': 'Medical Ward', 'priority': 'URGENT'}})
    vis = visit('v2')
    ref = AdmissionReferralAdvice.objects.filter(patient=vis.patient, referral_source='EMERGENCY').order_by('-created_at').first() \
        or AdmissionReferralAdvice.objects.filter(patient=vis.patient).order_by('-created_at').first()
    ok(ref and ref.status == 'PENDING_ADMISSION', 'no IPD referral raised')
    q = call('ward_mgr', 'GET', '/ipd/referrals')
    ok(str(ref.id) in json.dumps(q), 'referral not in the ward queue')
    return f"{v['edNumber']} IMMEDIATE → decided ADMIT → IPD referral ({ref.priority}) is in the ward manager's queue"
step('E6', 'ED doctor', 'ED → IPD admission referral', e6)

def e7():
    c = call('admin', 'GET', '/organization/admin-overview')['emergency']
    ok(c is not None, 'no ED card')
    return f"admin overview ED card: {c.get('open_now')} in ED now, {c.get('arrivals_today')} arrivals today"
step('E7', 'admin', 'Hospital Admin sees the ED', e7)

# ---------------------------------------------------------------- M8: critical lab value → callback → read-back
def k1():
    lab = LabOrder.objects.filter(order_number=C.get('ed_lab')).first()
    # a fresh ED patient so the critical result has a live clinician to call
    v = call('ed_reception', 'POST', '/emergency/visits/', {})
    C['v3'] = v['id']
    call('ed_triage', 'POST', f"/emergency/visits/{v['id']}/triage/", {'category': 'URGENT', 'pulse': 118})
    call('ed_doctor', 'POST', f"/emergency/visits/{v['id']}/take/")
    o = call('ed_doctor', 'POST', f"/emergency/visits/{v['id']}/orders/", {'kind': 'LAB', 'name': 'Complete Blood Count (CBC)'})
    o = o if isinstance(o, list) else o.get('orders', [o])
    num = next(x['link']['number'] for x in o if x.get('link'))
    lab = LabOrder.objects.get(order_number=num)
    C['crit'] = str(lab.id)
    call('lab_tech', 'POST', f'/lab/orders/{lab.id}/collect-sample/', expect=(200, 400))
    call('lab_tech', 'POST', f'/lab/orders/{lab.id}/receive-sample/')
    call('lab_tech', 'POST', f'/lab/orders/{lab.id}/start-analysis/', {'analyzerId': 'an-au680'})
    call('lab_tech', 'POST', f'/lab/orders/{lab.id}/results/', {'submit': True, 'parameters': [
        {'name': 'Hemoglobin', 'paramName': 'Hemoglobin', 'unit': 'g/dL', 'low': 13.5, 'high': 17.5, 'criticalLow': 7.0, 'criticalHigh': 20.0, 'observedValue': '6.1'},
        {'name': 'WBC Count', 'paramName': 'WBC Count', 'unit': '10^3/uL', 'low': 4.0, 'high': 11.0, 'criticalLow': 2.0, 'criticalHigh': 30.0, 'observedValue': '8.0'}]})
    call('pathologist', 'POST', '/lab/reports/approve/', {'orderId': str(lab.id), 'remarks': 'Severe anaemia: transfuse.'})
    cb = CriticalCallback.objects.get(order_id=lab.id)
    ok(cb.status == 'PENDING', cb.status)
    pend = call('lab_tech', 'GET', '/lab/callbacks/?status=PENDING')
    ok(str(lab.id) in json.dumps(pend), 'callback not on the pending list')
    return f'ED CBC Hb 6.1 (critical < 7) → pathologist signs → callback PENDING ({cb.ack_window_minutes}-min window) on the Lab list'
step('K1', 'lab', 'critical result raises a callback', k1)

def k2():
    oid = C['crit']
    call('lab_tech', 'POST', f'/lab/orders/{oid}/log-call/', {'outcome': 'NO_ANSWER', 'note': 'ED line busy'})
    call('lab_tech', 'POST', f'/lab/orders/{oid}/acknowledge-critical/', {'readBack': True}, expect=400)            # who received it?
    call('lab_tech', 'POST', f'/lab/orders/{oid}/acknowledge-critical/', {'receivedByName': 'Dr. Vikram Singh', 'receivedByRole': 'ED doctor',
                                                                           'readBack': True})
    cb = CriticalCallback.objects.get(order_id=oid)
    ok(cb.status == 'ACKNOWLEDGED' and cb.read_back_confirmed and cb.attempts.count() == 1, f'{cb.status} {cb.attempts.count()}')
    return 'first call unanswered (logged) → receiver named + read-back confirmed → ACKNOWLEDGED'
step('K2', 'lab', 'callback with read-back', k2)

f = [r for r in RESULTS if r[0] == 'FAIL']
print(f"\nPHASE 4 (M4, M8) {'PASSED' if not f else 'FAILED'} — {len(RESULTS) - len(f)}/{len(RESULTS)} steps")
