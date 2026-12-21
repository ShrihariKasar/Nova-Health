"""Duty types (17 Nov 2026): on call staff are not marked absent or late; general duty works the General shift; no duty
type set = shift duty, exactly as before."""
import datetime

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.hr import services as hr
from apps.hr.models import AttendanceStatus, WorkerRecord
from apps.onboarding import duty


@override_settings(HMS_INSTANCE='client', SHOW_DEMO_LOGINS=False)
class DutyTests(TestCase):
    def setUp(self):
        self.hr = User.objects.create_user(username='hr', email='hr@x.test', password='x', role=RoleType.HR_ADMIN)
        self.doc = User.objects.create_user(username='d', email='d@x.test', password='x', role=RoleType.DOCTOR)
        self.w = WorkerRecord.objects.create(worker_code='W1', full_name='Dr Visiting', user=self.doc, source='HR_CREATED', record_status='ACTIVE')
        self.c = APIClient()
        self.c.force_authenticate(self.hr)
        self.day = timezone.localdate() - datetime.timedelta(days=1)

    def test_no_duty_type_is_shift_duty_and_absent_as_before(self):
        self.assertEqual(duty.duty_of(self.w), 'SHIFT')
        self.assertEqual(hr.get_or_create_daily_attendance(self.w, self.day).status, AttendanceStatus.ABSENT)

    def test_on_call_staff_are_not_absent_when_not_rostered(self):
        r = self.c.post('/api/v1/onboarding/duty/', {'worker': str(self.w.id), 'duty': 'on_call'}, format='json')
        self.assertEqual(r.json()['duty'], 'ON_CALL')
        rec = hr.get_or_create_daily_attendance(self.w, self.day)
        self.assertEqual((rec.status, rec.shift_code), (AttendanceStatus.OFF, 'O'))

    def test_general_duty_uses_the_general_shift(self):
        duty.set_duty(self.hr, self.w.id, 'GENERAL')
        self.assertEqual(hr.get_or_create_daily_attendance(self.w, self.day).shift_code, 'G')

    def test_only_hr_sets_it_and_bad_values_are_refused(self):
        other = APIClient()
        other.force_authenticate(self.doc)
        self.assertEqual(other.post('/api/v1/onboarding/duty/', {'worker': str(self.w.id), 'duty': 'ON_CALL'}, format='json').status_code, 403)
        self.assertEqual(self.c.post('/api/v1/onboarding/duty/', {'worker': str(self.w.id), 'duty': 'NIGHTS'}, format='json').status_code, 400)
