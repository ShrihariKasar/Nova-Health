"""Security item 2, task 2: cross-hospital reach — only the cases apps/tenancy/tests.py and test_requests.py do not
already cover (token at another hospital, records by id, owner key wrong, unknown/suspended code at sign-in are there).

Two temporary hospitals (never the real backend/hospitals files), signed in through the real API.
"""
import os
import shutil
import tempfile
from pathlib import Path
from unittest import mock

from django.db import DEFAULT_DB_ALIAS
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .db import REGISTRY, close_hospital_connections, use_hospital
from .models import Hospital, HospitalStatus
from .tests import LOGIN, template_db

ME = '/api/v1/auth/me/'
LOGOUT = '/api/v1/auth/logout/'
PATIENTS = '/api/v1/patients/'
OWNER_LIST = '/api/v1/onboarding/requests/'


class CrossHospitalAuditTests(TestCase):
    databases = {DEFAULT_DB_ALIAS, REGISTRY}

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        from apps.accounts.models import RoleType, User
        from .provision import _copy
        cls.dir = tempfile.mkdtemp(prefix='hms-hospitals-')
        cls.addClassCleanup(shutil.rmtree, cls.dir, ignore_errors=True)
        cls.override = override_settings(HMS_HOSPITALS_DIR=cls.dir, HMS_MULTI_HOSPITAL=True)
        cls.override.enable()
        # final review: undo the settings even if the set-up below fails (tearDownClass would not run)
        cls.addClassCleanup(cls.override.disable)
        cls.addClassCleanup(close_hospital_connections)
        cls.h = {code: Hospital(code=code, name=code, db_name=f'{code.lower()}.sqlite3') for code in ('AAA-01', 'BBB-01')}
        for code, hospital in cls.h.items():
            _copy(template_db(), Path(cls.dir) / hospital.db_name)
            with use_hospital(hospital):   # the same username at both hospitals, each with its own password
                User.objects.create_user(username='audit1', email=f'audit1@{code.lower()}.test', password=f'Audit-{code}!',
                                         role=RoleType.RECEPTIONIST)

    def setUp(self):
        from apps.accounts.models import User
        for hospital in self.h.values():
            Hospital.objects.create(code=hospital.code, name=hospital.name, db_name=hospital.db_name)
            with use_hospital(hospital):   # hospital files are outside the per-test rollback: undo earlier sign-outs
                User.objects.filter(username='audit1').update(signed_out_at=None)
        self.client = APIClient()

    def _auth(self, code):
        res = self.client.post(LOGIN, {'hospitalCode': code, 'emailOrUsername': 'audit1', 'password': f'Audit-{code}!'}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        return {'HTTP_AUTHORIZATION': f"Bearer {res.json()['accessToken']}"}

    def test_a_hospital_suspended_mid_shift_refuses_its_signed_in_staff(self):
        a = self._auth('AAA-01')
        self.assertEqual(self.client.get(ME, **a).status_code, 200)
        Hospital.objects.filter(code='AAA-01').update(status=HospitalStatus.SUSPENDED)
        res = self.client.get(PATIENTS, **a)
        self.assertIn(res.status_code, (401, 403), res.content)

    def test_signing_out_at_one_hospital_leaves_the_other_alone(self):
        a, b = self._auth('AAA-01'), self._auth('BBB-01')
        self.assertEqual(self.client.post(LOGOUT, **a).status_code, 204)
        self.assertEqual(self.client.get(ME, **a).status_code, 401)   # signed out at A
        self.assertEqual(self.client.get(ME, **b).status_code, 200)   # the same username at B is a different login

    def test_owner_screens_need_the_owner_key_at_all(self):
        with mock.patch.dict(os.environ, {'HMS_ONBOARDING_KEY': 'owner-key-audit'}):
            before = Hospital.objects.count()
            self.assertEqual(self.client.post(OWNER_LIST, {}, format='json').status_code, 403)
            res = self.client.post(f'{OWNER_LIST}0b1e5c3a-7d2f-4c88-9a41-5e6f7a8b9c0d/approve/',
                                   {'plan': 'CLINIC', 'extraModules': [], 'hospitalName': 'Sneaky'}, format='json')
            self.assertIn(res.status_code, (403, 404), res.content)
            self.assertEqual(Hospital.objects.count(), before)

    def test_a_staff_token_does_not_open_the_owner_screens(self):
        a = self._auth('AAA-01')
        with mock.patch.dict(os.environ, {'HMS_ONBOARDING_KEY': 'owner-key-audit'}):
            res = self.client.post(OWNER_LIST, {}, format='json', **a)
            # from inside a hospital the owner screens answer 409 "handled on the owner page": refused, no list
            self.assertIn(res.status_code, (403, 409), res.content)
            self.assertNotIn('requests', res.json())
