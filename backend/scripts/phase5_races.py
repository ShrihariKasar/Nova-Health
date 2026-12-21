# Phase 5 (hospital-workflow-test-plan): two people at once on the newer departments, against the REAL local server.
#   R1 two ward staff admit two patients into the same free bed at the same instant: one admission, one bed occupant.
#   R2 the OT Manager's double click schedules two requests into the same theatre slot: one booking holds the slot.
#   manage.py shell -c "exec(open(r'scripts/phase5_races.py', encoding='utf-8').read())"     (local SQLite only)
import json, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from django.conf import settings
from django.utils import timezone

assert settings.DATABASES['default']['ENGINE'].endswith('sqlite3'), 'local only'
from apps.accounts.models import DoctorProfile, User
from apps.ipd.models import InpatientAdmission
from apps.organization.models import Bed
from apps.ot.models import Procedure, SurgeryBooking, Theatre
from apps.patients.models import Patient

BASE, PW, TOK = 'http://127.0.0.1:8000/api/v1', 'Password123!', {}


def token(email):
    if email not in TOK:
        req = urllib.request.Request(BASE + '/auth/login/', method='POST', data=json.dumps({'emailOrUsername': email, 'password': PW}).encode(),
                                     headers={'Content-Type': 'application/json'})
        TOK[email] = json.loads(urllib.request.urlopen(req).read())['accessToken']
    return TOK[email]


def post(email, path, body):
    req = urllib.request.Request(BASE + path, method='POST', data=json.dumps(body).encode(),
                                 headers={'Content-Type': 'application/json', 'Authorization': f'Bearer {token(email)}'})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b'{}')


def together(calls):
    for email, _, _ in calls:
        token(email)
    with ThreadPoolExecutor(len(calls)) as pool:
        return list(pool.map(lambda c: post(*c), calls))


def patient(name):
    stamp = str(time.time_ns())[-7:]
    return Patient.objects.create(uhid=f'NH-RACE-{stamp}', first_name=name, last_name='Race', date_of_birth='1980-01-01', gender='MALE',
                                  phone_number=f'96{stamp}')


print('\nPHASE 5 — races on the newer departments (local server)\n')
ok_all = True

# R1 same bed
bed = Bed.objects.filter(ward__code='SB-ORTHO-W', status='AVAILABLE').order_by('bed_number').first()
doc = DoctorProfile.objects.get(user__email='ortho.surgeon@northhospital.com')
p1, p2 = patient('Bedone'), patient('Bedtwo')
res = together([(e, '/ipd/admissions', {'patientId': str(p.id), 'bedId': str(bed.id), 'admittingDoctorId': str(doc.id),
                                         'admittingDiagnosis': 'Race test', 'advanceAmountPaid': 0})
                for e, p in (('ipd@northhospital.com', p1), ('discharge.ipd@northhospital.com', p2))])
codes = sorted(c for c, _ in res)
held = InpatientAdmission.objects.filter(bed=bed, status__in=['ADMITTED', 'OBSERVATION']).count()
bed.refresh_from_db()
good = codes[0] == 201 and codes[1] in (400, 409) and held == 1 and bed.status == 'OCCUPIED'
ok_all &= good
print(f"  {'PASS' if good else 'FAIL'}  R1  two admissions into bed {bed.bed_number} at once — codes {codes} · {held} admission(s) in the bed · bed {bed.status}")

# R2 same theatre slot
proc = Procedure.objects.get(code='OT-HERNIA')
theatre = Theatre.objects.get(code='OT-1')
anaes = User.objects.get(email='anaesthetist@northhospital.com')
sids = []
for p in (patient('Slotone'), patient('Slottwo')):
    a = InpatientAdmission.objects.create(admission_number=f'IPD-RACE-{str(time.time_ns())[-8:]}', patient=p, ward_name='Orthopaedic Ward',
                                          status='ADMITTED', admitting_diagnosis='Inguinal hernia', admitting_doctor=doc)
    c, r = post('ortho.surgeon@northhospital.com', '/ot/surgeries', {'admissionId': str(a.id), 'procedureId': str(proc.id)})
    sids.append(r['id'])
start = (timezone.localtime() + timedelta(days=3)).replace(hour=15, minute=0, second=0, microsecond=0)
while SurgeryBooking.objects.filter(theatre=theatre, scheduled_start__date=start.date(), status='SCHEDULED',
                                    scheduled_start__lt=start + timedelta(hours=2), scheduled_end__gt=start).exists():
    start += timedelta(days=1)
res = together([('ot.manager@northhospital.com', f'/ot/surgeries/{sid}/schedule', {'theatreId': str(theatre.id), 'start': start.isoformat(),
                                                                                    'anaesthetistId': str(anaes.id)}) for sid in sids])
codes = sorted(c for c, _ in res)
booked = SurgeryBooking.objects.filter(id__in=sids, status='SCHEDULED').count()
good = codes == [200, 400] and booked == 1
ok_all &= good
print(f"  {'PASS' if good else 'FAIL'}  R2  two bookings for OT-1 {start:%d %b %H:%M} at once — codes {codes} · {booked} booking holds the slot"
      + ('' if good else f" · replies {[str(r)[:120] for _, r in res]}"))

print(f"\nPHASE 5 RACES {'PASSED' if ok_all else 'FAILED'}")
