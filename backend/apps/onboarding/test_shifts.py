"""Shifts (17 Nov 2026): one shift table (HR's), who may change it, approval of HR's hospital-wide changes, and the roster
using added department shifts."""
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.hr.models import ShiftTiming
from apps.onboarding import setup, shifts
from apps.onboarding.models import ShiftChange

URL = '/api/v1/onboarding/shifts/'
ICU = {'name': 'ICU 12-hour', 'start': '08:00', 'end': '20:00', 'grace': 10, 'halfDay': 6, 'fullDay': 11, 'departments': ['LAB']}


@override_settings(HMS_INSTANCE='client', SHOW_DEMO_LOGINS=False)
class ShiftTests(TestCase):
    def setUp(self):
        setup.create_hospital({'hospitalName': 'Sunrise Hospital', 'adminEmail': 'admin@sunrise.example', 'plan': 'CLINIC'}, via='command')
        self.admin = User.objects.get()
        self.hr = User.objects.create_user(username='hr', email='hr@x.test', password='x', role=RoleType.HR_ADMIN)
        self.a, self.h = APIClient(), APIClient()
        self.a.force_authenticate(self.admin)
        self.h.force_authenticate(self.hr)

    def test_the_list_is_hrs_shift_table_with_the_four_built_ins(self):
        d = self.a.get(URL).json()
        self.assertEqual(sorted(s['code'] for s in d['shifts']), ['E', 'G', 'M', 'N'])
        night = next(s for s in d['shifts'] if s['code'] == 'N')
        self.assertTrue(night['crossesMidnight'] and night['builtIn'] and night['hospitalWide'])
        nurse = User.objects.create_user(username='n', email='n@x.test', password='x', role=RoleType.NURSE)
        c = APIClient()
        c.force_authenticate(nurse)
        self.assertEqual(c.get(URL).status_code, 403)

    def test_hr_adds_a_department_shift_at_once_and_the_roster_can_use_it(self):
        r = self.h.post(URL, {'action': 'ADD', 'data': ICU}, format='json')
        code = r.json()['done']
        self.assertEqual(ShiftTiming.objects.get(code=code).name, 'ICU 12-hour')
        self.assertIn(code, shifts.added_for_department('LAB'))
        self.assertNotIn(code, shifts.added_for_department('BILLING'))
        from apps.organization.roster import _shifts
        self.assertEqual(_shifts('LAB'), ['M', 'E', 'N', code])
        self.assertEqual(_shifts('BILLING'), ['M', 'E', 'N'])

    def test_hrs_hospital_wide_change_waits_for_the_hospital_admin(self):
        r = self.h.post(URL, {'action': 'EDIT', 'code': 'M', 'data': {**ICU, 'name': 'Morning', 'departments': []}, 'reason': 'earlier start'}, format='json')
        self.assertIn('requested', r.json())
        self.assertEqual(ShiftTiming.objects.get(code='M').name, 'Morning Shift')          # not changed yet
        self.assertEqual(self.h.post(f'{URL}decide/', {'id': r.json()['requested'], 'approve': True}, format='json').status_code, 403)
        ok = self.a.post(f'{URL}decide/', {'id': r.json()['requested'], 'approve': True}, format='json')
        self.assertEqual(ok.json()['status'], 'APPROVED')
        self.assertEqual(ShiftTiming.objects.get(code='M').start_time.strftime('%H:%M'), '08:00')
        self.assertEqual(ShiftTiming.objects.get(code='M').end_time.strftime('%H:%M'), '20:00')
        self.assertTrue(AuditLog.objects.filter(action='SHIFT_CHANGE_APPROVED').exists())

    def test_the_hospital_admin_changes_at_once_and_built_ins_cannot_be_removed(self):
        code = self.a.post(URL, {'action': 'ADD', 'data': {**ICU, 'departments': []}}, format='json').json()['done']
        self.assertIn(code, shifts.added_for_department('BILLING'))          # hospital-wide
        self.assertEqual(self.a.post(URL, {'action': 'REMOVE', 'code': 'N'}, format='json').status_code, 400)
        self.a.post(URL, {'action': 'REMOVE', 'code': code}, format='json')
        self.assertFalse(ShiftTiming.objects.get(code=code).is_active)
        self.assertEqual(ShiftChange.objects.count(), 0)

    def test_bad_shifts_are_refused(self):
        bad = self.a.post(URL, {'action': 'ADD', 'data': {**ICU, 'end': '08:00', 'halfDay': 12, 'fullDay': 8}}, format='json')
        self.assertEqual(set(bad.json()['errors']), {'end', 'halfDay'})
        self.assertEqual(self.a.post(URL, {'action': 'EDIT', 'code': 'G', 'data': ICU}, format='json').status_code, 400)   # built-ins are hospital-wide
