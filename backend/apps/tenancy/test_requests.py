"""Hospital registration requests (gap doc 27.1 S1-S4, S8): "Register your hospital" makes a request, the owner lists,
approves (which creates the hospital and its Hospital Admin login) or declines it. Temp HMS_HOSPITALS_DIR, never real data."""
import os
import shutil
import tempfile
from pathlib import Path
from unittest import mock

from django.db import DEFAULT_DB_ALIAS
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .db import REGISTRY, close_hospital_connections
from .models import Hospital, HospitalRequest, LoginKind, LoginName
from .tests import template_db

REGISTER = '/api/v1/onboarding/register/'
LIST = '/api/v1/onboarding/requests/'
KEY = 'owner-key-1'


def tearDownModule():
    close_hospital_connections()


class HospitalRequestTests(TestCase):
    databases = {DEFAULT_DB_ALIAS, REGISTRY}

    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix='hms-hospitals-')
        self.override = override_settings(HMS_HOSPITALS_DIR=self.dir, HMS_MULTI_HOSPITAL=True)
        self.override.enable()
        self.env = mock.patch.dict(os.environ, {'HMS_ONBOARDING_KEY': KEY})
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

    def _form(self, **over):
        f = {'hospitalName': 'City Care Hospital', 'city': 'Pune', 'contactName': 'Asha Rao', 'email': 'Asha@CityCare.test',
             'phone': '98765 43210', 'beds': 40, 'note': 'Two wards and an OT.'}
        f.update(over)
        return f

    def _register(self, **over):
        return self.client.post(REGISTER, self._form(**over), format='json')

    def _list(self, key=KEY):
        return self.client.post(LIST, {'ownerKey': key}, format='json')

    def _approve(self, pk, name='City Care Hospital', key=KEY):
        return self.client.post(f'{LIST}{pk}/approve/', {'ownerKey': key, 'plan': 'CLINIC', 'extraModules': [],
                                                          'hospitalName': name}, format='json')

    def test_register_creates_pending_row(self):
        res = self._register()
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.json(), {'received': True})
        row = HospitalRequest.objects.get()
        self.assertEqual((row.status, row.email, row.hospital_name, row.beds), ('PENDING', 'asha@citycare.test', 'City Care Hospital', 40))
        self.assertFalse(row.email_has_login)
        listed = self._list()
        self.assertEqual(listed.status_code, 200, listed.content)
        r = listed.json()['requests'][0]
        self.assertEqual(set(r), {'id', 'hospitalName', 'city', 'contactName', 'email', 'phone', 'beds', 'note', 'status',
                                  'receivedAt', 'decidedAt', 'hospitalCode', 'declineReason', 'emailHasLogin'})
        self.assertEqual((r['id'], r['status'], r['beds'], r['decidedAt']), (str(row.id), 'PENDING', 40, None))

    def test_register_field_errors_400(self):
        res = self._register(hospitalName='AB', city=' ', email='not-an-email', phone='12345', beds='many', note='x' * 501)
        self.assertEqual(res.status_code, 400, res.content)
        self.assertEqual(set(res.json()['errors']), {'hospitalName', 'city', 'email', 'phone', 'beds', 'note'})
        self.assertFalse(HospitalRequest.objects.exists())

    def test_register_duplicate_pending_one_row(self):
        self.assertEqual(self._register().status_code, 201)
        again = self._register(email='asha@citycare.test ')
        self.assertEqual(again.status_code, 201, again.content)
        self.assertEqual(again.json(), {'received': True})
        self.assertEqual(HospitalRequest.objects.count(), 1)

    def test_register_existing_email_same_reply(self):
        h = Hospital.objects.create(code='OLD-01', name='Old Hospital', db_name='old.sqlite3')
        LoginName.objects.create(hospital=h, user_id='1', kind=LoginKind.EMAIL, name='asha@citycare.test')
        res = self._register()
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.json(), {'received': True})
        self.assertTrue(HospitalRequest.objects.get().email_has_login)

    def test_register_trap_field_no_row(self):
        res = self._register(website='http://spam.test')
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.json(), {'received': True})
        self.assertFalse(HospitalRequest.objects.exists())

    def test_register_rate_limited_429(self):
        # Step 19 B3: a time window per address (FORM_LIMIT sends an hour), not the wrong-password lock; no sign-in audit
        from apps.audit.models import AuditLog
        from apps.onboarding.form_limit import FORM_LIMIT
        from apps.onboarding.models import SignInThrottle
        from .provision import owner_desk
        self.assertEqual(FORM_LIMIT, 20)
        for i in range(FORM_LIMIT):
            self.assertEqual(self._register(email=f'a{i}@citycare.test').status_code, 201)
        res = self._register(email='late@citycare.test')
        self.assertEqual(res.status_code, 429, res.content)
        self.assertIn('minute', res.json()['errors'][''])
        with owner_desk():
            self.assertFalse(AuditLog.objects.filter(action__in=['LOGIN_FAILED', 'LOGIN_LOCKED']).exists())
            from django.utils import timezone
            from datetime import timedelta
            SignInThrottle.objects.filter(key__startswith='form:').update(locked_until=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self._register(email='next.hour@citycare.test').status_code, 201)   # a new window starts
        self.assertEqual(HospitalRequest.objects.count(), FORM_LIMIT + 1)   # the refused send made nothing

    def test_requests_wrong_key_403(self):
        self._register()
        res = self._list(key='wrong')
        self.assertEqual(res.status_code, 403, res.content)
        self.assertIn('ownerKey', res.json()['errors'])
        row = HospitalRequest.objects.get()
        self.assertEqual(self._approve(row.id, key='wrong').status_code, 403)
        self.assertEqual(self.client.post(f'{LIST}{row.id}/decline/', {'ownerKey': 'wrong', 'reason': 'No.'},
                                          format='json').status_code, 403)
        self.assertEqual(HospitalRequest.objects.get().status, 'PENDING')
        self.assertFalse(Hospital.objects.exists())

    def test_approve_creates_hospital_and_marks_row(self):
        self._register()
        row = HospitalRequest.objects.get()
        res = self._approve(row.id)
        self.assertEqual(res.status_code, 201, res.content)
        body = res.json()
        self.assertTrue(body['hospitalCode'])
        self.assertTrue(body['admin']['oneTimePassword'])
        self.assertEqual(body['admin']['email'], 'asha@citycare.test')
        h = Hospital.objects.get(code=body['hospitalCode'])
        self.assertTrue((Path(self.dir) / h.db_name).exists())
        row.refresh_from_db()
        self.assertEqual((row.status, row.hospital_code), ('APPROVED', h.code))
        self.assertIsNotNone(row.decided_at)

    def test_approve_twice_409(self):
        self._register()
        row = HospitalRequest.objects.get()
        self.assertEqual(self._approve(row.id).status_code, 201)
        again = self._approve(row.id)
        self.assertEqual(again.status_code, 409, again.content)
        self.assertEqual(Hospital.objects.count(), 1)
        missing = self._approve('00000000-0000-0000-0000-000000000000')
        self.assertEqual(missing.status_code, 404, missing.content)

    def test_decline_while_approving_is_refused(self):
        # Step 19 B6: approving claims the request before the hospital is made, so a decline at that moment is refused
        from . import provision, requests as RQ
        self._register()
        row = HospitalRequest.objects.get()
        real, seen = provision.create_hospital, {}

        def during(*a, **k):
            try:
                RQ.decline(row.id, 'Changed our minds')
            except RQ.RequestError as e:
                seen['status'] = e.status
            return real(*a, **k)
        with mock.patch.object(provision, 'create_hospital', during):
            res = self._approve(row.id)
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(seen.get('status'), 409)
        row.refresh_from_db()
        self.assertEqual((row.status, row.decline_reason, row.hospital_code), ('APPROVED', '', res.json()['hospitalCode']))

    def test_failed_approve_leaves_the_request_waiting(self):
        from apps.onboarding.setup import SetupError
        from . import provision, requests as RQ
        self._register()
        row = HospitalRequest.objects.get()
        with mock.patch.object(provision, 'create_hospital', side_effect=SetupError('Choose a plan.')):
            self.assertNotEqual(self._approve(row.id).status_code, 201)
        row.refresh_from_db()
        self.assertEqual((row.status, row.decided_at), ('PENDING', None))
        RQ.decline(row.id, 'Not this year')
        row.refresh_from_db()
        self.assertEqual(row.status, 'DECLINED')

    def test_decline_needs_reason(self):
        self._register()
        row = HospitalRequest.objects.get()
        url = f'{LIST}{row.id}/decline/'
        res = self.client.post(url, {'ownerKey': KEY, 'reason': '  '}, format='json')
        self.assertEqual(res.status_code, 400, res.content)
        self.assertIn('reason', res.json()['errors'])
        res = self.client.post(url, {'ownerKey': KEY, 'reason': 'We only take hospitals in Maharashtra for now.'}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json(), {'status': 'DECLINED'})
        row.refresh_from_db()
        self.assertEqual((row.status, row.decline_reason), ('DECLINED', 'We only take hospitals in Maharashtra for now.'))
        self.assertEqual(self.client.post(url, {'ownerKey': KEY, 'reason': 'Again.'}, format='json').status_code, 409)
        self.assertEqual(self._approve(row.id).status_code, 409)
        self.assertFalse(Hospital.objects.exists())
