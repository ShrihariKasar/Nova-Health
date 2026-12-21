"""Client onboarding Phase 2: sign-in safety (wrong-password limit, audit trail) and the public instance answer."""
from datetime import timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.onboarding import signin
from apps.onboarding.models import SignInThrottle
from apps.organization.models import HospitalProfile

URL = '/api/v1/auth/login/'


@override_settings(HMS_MULTI_HOSPITAL=False)   # one hospital's own copy; the shared server is tested in apps.tenancy
class SignInSafetyTests(TestCase):
    def setUp(self):
        self.u = User.objects.create_user(username='asha', email='asha@sunrise.test', password='Right-Pass-9', role=RoleType.NURSE,
                                          first_name='Asha', last_name='N')
        self.c = APIClient()

    def go(self, who='asha@sunrise.test', password='wrong'):
        return self.c.post(URL, {'emailOrUsername': who, 'password': password}, format='json')

    def test_five_wrong_passwords_lock_the_login_whichever_id_was_typed(self):
        for left, who in zip((4, 3, 2, 1), ('asha@sunrise.test', 'asha', 'ASHA@sunrise.test', 'asha')):
            r = self.go(who)
            self.assertEqual((r.status_code, r.json()['triesLeft']), (400, left))
        r = self.go()
        self.assertEqual(r.status_code, 429)
        self.assertEqual(r.json()['lockedSeconds'], signin.LOCK_MINUTES * 60)
        self.assertEqual(self.go(password='Right-Pass-9').status_code, 429)          # locked: even the right password waits
        self.assertEqual((AuditLog.objects.filter(action='LOGIN_FAILED').count(), AuditLog.objects.filter(action='LOGIN_LOCKED').count()), (4, 1))

    def test_the_lock_runs_out_and_a_good_sign_in_clears_the_count(self):
        for _ in range(signin.MAX_TRIES):
            self.go()
        SignInThrottle.objects.update(locked_until=timezone.now() - timedelta(seconds=1))
        r = self.go(password='Right-Pass-9')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertFalse(SignInThrottle.objects.exists())
        log = AuditLog.objects.get(action='SIGNED_IN')
        self.assertEqual((log.performed_by, log.details['role']), (self.u, RoleType.NURSE))
        self.assertEqual(self.go().json()['triesLeft'], signin.MAX_TRIES - 1)        # counting starts again

    def test_a_new_password_lifts_the_lock(self):
        for _ in range(signin.MAX_TRIES):
            self.go()
        self.u.set_password('New-Pass-77')
        self.u.save(update_fields=['password'])                                       # as the Hospital Admin's reset does
        self.assertEqual(self.go(password='New-Pass-77').status_code, 200)

    def test_an_unknown_id_is_limited_the_same_way_and_a_blank_form_is_not_counted(self):
        for _ in range(signin.MAX_TRIES - 1):
            self.assertEqual(self.go('nobody@x.test').status_code, 400)
        self.assertEqual(self.go('nobody@x.test').status_code, 429)
        self.assertEqual(self.c.post(URL, {'emailOrUsername': '', 'password': ''}, format='json').status_code, 400)
        self.assertEqual(SignInThrottle.objects.count(), 1)
        self.assertEqual(self.go(password='Right-Pass-9').status_code, 200)           # another login is not affected


class InstanceTests(TestCase):
    def test_public_answer_before_and_after_a_hospital_is_set_up(self):
        c = APIClient()
        with override_settings(HMS_INSTANCE='client', HMS_MULTI_HOSPITAL=False):
            r = c.get('/api/v1/onboarding/instance/')
            self.assertEqual((r.status_code, r.json()), (200, {'instance': 'client', 'onboarded': False, 'live': False, 'modules': None, 'hospital': None,
                                                          'multiHospital': False}))
            HospitalProfile.objects.create(name='Sunrise Multispeciality Hospital')
            self.assertEqual({k: v for k, v in c.get('/api/v1/onboarding/instance/').json().items() if k != 'modules'},
                             {'instance': 'client', 'onboarded': True, 'live': False, 'multiHospital': False,
                              'hospital': {'name': 'Sunrise Multispeciality Hospital', 'shortName': '', 'logoUrl': ''}})
