# Demo (LOCAL only): a few of today's patients for each template department's doctor, through the real front desk and
# cashier, so the department screens have something to show. Needs the local server and an open cashier shift.
#   manage.py shell -c "exec(open(r'scripts/demo_clinic_patients.py', encoding='utf-8').read())"
import json, time, urllib.request
from django.conf import settings

assert settings.DATABASES['default']['ENGINE'].endswith('sqlite3'), 'local only'
from apps.accounts.models import DoctorProfile
from apps.billing.models import BillableChargeItem
from apps.opd.models import OpdVisit

BASE = 'http://127.0.0.1:8000/api/v1'
TOK = {}


def call(email, method, path, body=None):
    if email and email not in TOK:
        TOK[email] = call(None, 'POST', '/auth/login/', {'emailOrUsername': email, 'password': 'Password123!'})['accessToken']
    req = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Content-Type': 'application/json', **({'Authorization': f'Bearer {TOK[email]}'} if email else {})})
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read() or b'{}')


PEOPLE = {'ent.doctor@northhospital.com': [('Kiran', 'Bhat', 'FEMALE'), ('Arvind', 'Shetty', 'MALE'), ('Nisha', 'Pillai', 'FEMALE')]}
for doctor_email, people in PEOPLE.items():
    doc = DoctorProfile.objects.get(user__email=doctor_email)
    for i, (first, last, sex) in enumerate(people):
        stamp = str(int(time.time() * 1000))[-7:]
        p = call('reception@northhospital.com', 'POST', '/patients/', {'firstName': first, 'lastName': last, 'dateOfBirth': '1985-06-1%d' % i,
                                                                        'gender': sex, 'phoneNumber': f'96{stamp}{i}'})
        v = call('reception@northhospital.com', 'POST', '/opd/visits/', {'uhid': p['uhid'], 'doctor': str(doc.id), 'visit_type': 'NEW'})
        visit = OpdVisit.objects.get(id=v['id'])
        ch = BillableChargeItem.objects.get(source_reference_id=str(visit.appointment_id))
        call('cashier@northhospital.com', 'POST', '/billing/cashier/bill-and-collect/', {'uhid': p['uhid'], 'charge_ids': [str(ch.id)], 'encounter_type': 'OPD',
             'split_payments': [{'tender_mode': 'UPI', 'amount': str(ch.total_amount)}]})
        print(f'{first} {last}: token {visit.token_number} with {doc.user.get_full_name()} · fee {visit.fee_amount} paid')
