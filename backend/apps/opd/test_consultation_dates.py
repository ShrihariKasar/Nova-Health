"""Past consultations by From and To dates (dates plan task 1, 17 Dec 2026): GET /opd/consultations/mine takes
from and to (YYYY-MM-DD, both inclusive, by the hospital's day); without them it keeps the last 90 days, as the old
look expects. At most 300 rows, newest first; more=true when the cap cut the list. Wrong dates are refused plainly."""
from datetime import datetime, time, timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.clinical.models import Consultation
from apps.opd.models import OpdVisit
from apps.patients.models import Patient

URL = '/api/v1/opd/consultations/mine/'


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class PastConsultationDatesTests(TestCase):
    def setUp(self):
        self.raj = mk('raj', RoleType.DOCTOR)
        self.rp = DoctorProfile.objects.create(user=self.raj, license_number='R-1')
        self.p = Patient.objects.create(uhid='U-D1', first_name='Nana', last_name='S', date_of_birth='1990-05-06', gender='FEMALE', phone_number='1')
        self.token = 0
        today = timezone.localdate()
        noon = time(12, 0)
        for number, days, at in (('V-D1', -1, noon), ('V-LATE', -1, time(23, 30)), ('V-NEXT', 0, time(0, 10)),
                                 ('V-D3', -3, noon), ('V-D40', -40, noon), ('V-D200', -200, noon)):
            self.consult(number, timezone.make_aware(datetime.combine(today + timedelta(days=days), at)))

    def consult(self, number, when):
        self.token += 1
        v = OpdVisit.objects.create(patient=self.p, doctor=self.rp, visit_date=timezone.localdate(when), token_number=self.token,
                                    visit_number=number, status='COMPLETED')
        c = Consultation.objects.create(patient=self.p, doctor=self.rp, visit=v, chief_complaint='Fever', provisional_diagnosis='Fever')
        Consultation.objects.filter(id=c.id).update(created_at=when)   # created_at is set on save; put it on the day wanted

    def make_consultations(self, n, day):
        when = timezone.make_aware(datetime.combine(timezone.localdate() + timedelta(days=day), time(10, 0)))
        for i in range(n):
            self.consult(f'V-BULK-{i}', when)

    def day(self, n):
        return (timezone.localdate() + timedelta(days=n)).isoformat()

    def api(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def numbers(self, f=None, t=None):
        q = {k: v for k, v in (('from', f), ('to', t)) if v}
        r = self.api(self.raj).get(URL, q)
        self.assertEqual(r.status_code, 200, r.content[:300])
        return [row['visit'] for row in r.json()['consultations']]

    def test_no_dates_keeps_the_last_90_days(self):            # the old look
        self.assertEqual(sorted(self.numbers()), ['V-D1', 'V-D3', 'V-D40', 'V-LATE', 'V-NEXT'])   # V-D200 left out

    def test_from_and_to_are_inclusive_hospital_days(self):
        self.assertEqual(sorted(self.numbers(f=self.day(-3), t=self.day(-1))), ['V-D1', 'V-D3', 'V-LATE'])   # not V-NEXT
        self.assertEqual(self.numbers(f=self.day(0), t=self.day(0)), ['V-NEXT'])
        self.assertEqual(self.numbers(f=self.day(-200), t=self.day(-200)), ['V-D200'])   # older than 90 days, when asked

    def test_newest_first(self):
        self.assertEqual(self.numbers(f=self.day(-3), t=self.day(0)), ['V-NEXT', 'V-LATE', 'V-D1', 'V-D3'])

    def test_bad_dates_are_refused(self):
        for q, msg in (({'from': '17-12-2026', 'to': '2026-12-17'}, 'Dates are YYYY-MM-DD.'),
                       ({'from': '2026-12-17', 'to': '2026-12-01'}, 'From is after To.'),
                       ({'from': '2025-01-01', 'to': '2026-12-17'}, 'At most a year at a time.'),
                       ({'from': '2026-12-01'}, 'Give both From and To.')):
            r = self.api(self.raj).get(URL, q)
            self.assertEqual((r.status_code, r.json()['error']), (400, msg), q)

    def test_more_says_when_the_list_was_cut(self):
        self.make_consultations(301, day=-2)
        body = self.api(self.raj).get(URL, {'from': self.day(-2), 'to': self.day(-2)}).json()
        self.assertEqual((len(body['consultations']), body['more']), (300, True))
        body = self.api(self.raj).get(URL, {'from': self.day(-1), 'to': self.day(-1)}).json()
        self.assertFalse(body['more'])
