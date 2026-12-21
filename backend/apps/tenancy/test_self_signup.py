"""Self sign-up (decided 13 Dec 2026, test copies only): with HMS_SELF_SIGNUP on, "Register your hospital" creates the
hospital and its Hospital Admin login at once, without the owner key, and "Request access" is switched off. With it off
the owner approves every request (test_requests.py). Temp HMS_HOSPITALS_DIR, never real data."""
import os
import shutil
import tempfile
from pathlib import Path
from unittest import mock

from django.db import DEFAULT_DB_ALIAS
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .db import REGISTRY, close_hospital_connections, use_hospital
from .models import Hospital, HospitalRequest, LoginKind, LoginName
from .tests import template_db

REGISTER = '/api/v1/onboarding/register/'
ACCESS = '/api/v1/onboarding/access-request/'


def tearDownModule():
    close_hospital_connections()


class SelfSignUpTests(TestCase):
    databases = {DEFAULT_DB_ALIAS, REGISTRY}

    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix='hms-hospitals-')
        self.override = override_settings(HMS_HOSPITALS_DIR=self.dir, HMS_MULTI_HOSPITAL=True, HMS_SELF_SIGNUP=True)
        self.override.enable()
        # no owner key on this copy: self sign-up must not need one
        self.env = mock.patch.dict(os.environ, {'HMS_ONBOARDING_KEY': ''})
        self.env.start()
        from . import provision
        template_db()
        self.tpl = mock.patch.object(provision, 'ensure_template', template_db)
        self.tpl.start()
        self.client = APIClient()

    def tearDown(self):
        self.tpl.stop()
        self.env.stop()
        close_hospital_connections()
        self.override.disable()
        shutil.rmtree(self.dir, ignore_errors=True)

    def _register(self, **over):
        f = {'hospitalName': 'City Care Hospital', 'city': 'Pune', 'contactName': 'Asha Rao', 'email': 'Asha@CityCare.test',
             'phone': '98765 43210', 'beds': 40, 'note': ''}
        f.update(over)
        return self.client.post(REGISTER, f, format='json')

    def test_register_creates_the_hospital_and_admin_at_once(self):
        res = self._register()
        self.assertEqual(res.status_code, 201, res.content)
        body = res.json()
        # the owner form's own result (the screens reuse its card), marked as created
        self.assertTrue(body['created'])
        self.assertEqual((body['hospital']['name'], body['admin']['email'], body['plan']), ('City Care Hospital', 'asha@citycare.test', 'Full'))
        self.assertTrue(body['admin']['oneTimePassword'])
        self.assertIn('IPD', [m['key'] for m in body['modules']])
        h = Hospital.objects.get(code=body['hospitalCode'])
        self.assertTrue((Path(self.dir) / h.db_name).exists())
        row = HospitalRequest.objects.get()
        self.assertEqual((row.status, row.hospital_code), ('APPROVED', h.code))
        self.assertIsNotNone(row.decided_at)
        from apps.accounts.models import RoleType, User
        from apps.onboarding.models import HospitalSetup
        with use_hospital(h):
            admin = User.objects.get(email='asha@citycare.test')
            self.assertEqual(admin.role, RoleType.HOSPITAL_ADMIN)
            self.assertTrue(admin.must_change_password)
            self.assertTrue(admin.check_password(body['admin']['oneTimePassword']))
            s = HospitalSetup.objects.get()
            self.assertEqual((s.plan, s.created_via), ('FULL', 'self'))
            self.assertIn('IPD', s.modules)

    def test_email_with_a_login_is_refused(self):
        h = Hospital.objects.create(code='OLD-01', name='Old Hospital', db_name='old.sqlite3')
        LoginName.objects.create(hospital=h, user_id='1', kind=LoginKind.EMAIL, name='asha@citycare.test')
        res = self._register()
        self.assertEqual(res.status_code, 400, res.content)
        self.assertIn('email', res.json()['errors'])
        self.assertEqual(Hospital.objects.count(), 1)
        self.assertFalse(HospitalRequest.objects.exists())

    def test_field_errors_create_nothing(self):
        res = self._register(hospitalName='AB', phone='123')
        self.assertEqual(res.status_code, 400, res.content)
        self.assertEqual(set(res.json()['errors']), {'hospitalName', 'phone'})
        self.assertFalse(Hospital.objects.exists())

    def test_trap_field_creates_nothing(self):
        res = self._register(website='http://spam.test')
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.json(), {'received': True})
        self.assertFalse(Hospital.objects.exists())
        self.assertFalse(HospitalRequest.objects.exists())

    def test_request_access_is_switched_off(self):
        res = self.client.post(ACCESS, {'hospitalCode': 'CITY-01', 'firstName': 'Ravi', 'email': 'ravi@citycare.test',
                                        'job': 'NURSE'}, format='json')
        self.assertEqual(res.status_code, 404, res.content)

    def test_switch_off_keeps_owner_approval(self):
        with override_settings(HMS_SELF_SIGNUP=False):
            res = self._register()
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.json(), {'received': True})
        self.assertFalse(Hospital.objects.exists())
        self.assertEqual(HospitalRequest.objects.get().status, 'PENDING')
