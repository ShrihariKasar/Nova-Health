"""Job 3 step 3.2: the registry, the per-request hospital database switch and the middleware."""
import json
import shutil
import tempfile

from django.db import DEFAULT_DB_ALIAS, connection, connections, transaction
from django.http import JsonResponse
from django.test import RequestFactory, TestCase, override_settings

from .db import REGISTRY, close_hospital_connections, current_hospital, use_hospital
from .middleware import HospitalMiddleware
from .models import Hospital, HospitalStatus
from .router import HospitalRouter


class HospitalSwitchTests(TestCase):
    databases = {DEFAULT_DB_ALIAS, REGISTRY}

    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix='hms-hospitals-')
        self.override = override_settings(HMS_HOSPITALS_DIR=self.dir)
        self.override.enable()
        self.a = Hospital.objects.create(code='AAA-01', name='Hospital A', db_name='aaa.sqlite3')
        self.b = Hospital.objects.create(code='BBB-01', name='Hospital B', db_name='bbb.sqlite3')

    def tearDown(self):
        close_hospital_connections()
        self.override.disable()
        shutil.rmtree(self.dir, ignore_errors=True)

    def _rows(self):
        with connection.cursor() as c:
            c.execute('CREATE TABLE IF NOT EXISTS t_probe (v TEXT)')
            c.execute('SELECT v FROM t_probe ORDER BY v')
            return [r[0] for r in c.fetchall()]

    def _add(self, v):
        with connection.cursor() as c:
            c.execute('CREATE TABLE IF NOT EXISTS t_probe (v TEXT)')
            c.execute('INSERT INTO t_probe (v) VALUES (%s)', [v])

    def test_hospital_list_lives_in_the_registry(self):
        r = HospitalRouter()
        self.assertEqual(r.db_for_read(Hospital), REGISTRY)
        self.assertEqual(r.db_for_write(Hospital), REGISTRY)
        from apps.accounts.models import User
        self.assertIsNone(r.db_for_read(User))                     # everything else: "default" (the request's hospital)
        self.assertTrue(r.allow_migrate(REGISTRY, 'tenancy'))
        self.assertFalse(r.allow_migrate(DEFAULT_DB_ALIAS, 'tenancy'))
        self.assertFalse(r.allow_migrate(REGISTRY, 'accounts'))     # no hospital tables in the registry

    def test_default_is_the_hospital_database_inside_and_restored_after(self):
        before = connections[DEFAULT_DB_ALIAS].settings_dict['NAME']
        with use_hospital(self.a):
            self.assertTrue(str(connection.settings_dict['NAME']).endswith('aaa.sqlite3'))
            self.assertEqual(current_hospital(), self.a)
        self.assertEqual(connections[DEFAULT_DB_ALIAS].settings_dict['NAME'], before)
        self.assertIsNone(current_hospital())

    def test_two_hospitals_never_see_each_others_data(self):
        with use_hospital(self.a):
            self._add('a-1')
        with use_hospital(self.b):
            self._add('b-1')
            self.assertEqual(self._rows(), ['b-1'])
        with use_hospital(self.a):
            self.assertEqual(self._rows(), ['a-1'])

    def test_transactions_roll_back_inside_the_hospital(self):
        with use_hospital(self.a):
            self._add('kept')
            with self.assertRaises(RuntimeError):
                with transaction.atomic():          # no `using`: like the 438 atomic() calls in the code
                    self._add('rolled-back')
                    raise RuntimeError('fail')
            self.assertEqual(self._rows(), ['kept'])


def _view(request):
    return JsonResponse({'db': str(connection.settings_dict['NAME']), 'hospital': getattr(current_hospital(), 'code', None)})


class HospitalMiddlewareTests(TestCase):
    databases = {DEFAULT_DB_ALIAS, REGISTRY}

    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix='hms-hospitals-')
        self.override = override_settings(HMS_HOSPITALS_DIR=self.dir, HMS_MULTI_HOSPITAL=True)
        self.override.enable()
        Hospital.objects.create(code='AAA-01', name='Hospital A', db_name='aaa.sqlite3')
        Hospital.objects.create(code='OFF-01', name='Closed', db_name='off.sqlite3', status=HospitalStatus.SUSPENDED)
        self.mw = HospitalMiddleware(_view)
        self.rf = RequestFactory()

    def tearDown(self):
        close_hospital_connections()
        self.override.disable()
        shutil.rmtree(self.dir, ignore_errors=True)

    def _call(self, code=None):
        req = self.rf.get('/x', HTTP_X_HOSPITAL=code) if code else self.rf.get('/x')
        return self.mw(req)

    def test_known_hospital_runs_on_its_database(self):
        res = self._call('aaa-01')                          # code is case-insensitive
        self.assertEqual(res.status_code, 200)
        self.assertTrue(json.loads(res.content)['db'].endswith('aaa.sqlite3'))
        self.assertEqual(json.loads(res.content)['hospital'], 'AAA-01')
        self.assertIsNone(current_hospital())               # nothing left over after the request

    def test_unknown_and_inactive_hospitals_are_refused(self):
        self.assertEqual(self._call('NOPE-99').status_code, 404)
        self.assertEqual(self._call('OFF-01').status_code, 403)

    def test_no_hospital_named_keeps_the_default_database(self):
        res = self._call()
        self.assertIsNone(json.loads(res.content)['hospital'])
        self.assertFalse(json.loads(res.content)['db'].endswith('aaa.sqlite3'))

    def test_switched_off_ignores_the_header(self):
        with override_settings(HMS_MULTI_HOSPITAL=False):
            res = self._call('AAA-01')
        self.assertIsNone(json.loads(res.content)['hospital'])


# ---------------------------------------------------------------- step 3.3: login with a hospital code

from django.core.management import call_command  # noqa: F811
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

LOGIN = '/api/v1/auth/login/'
ME = '/api/v1/auth/me/'
OWNER = '/api/v1/onboarding/hospital/'

_TEMPLATE = {}   # one migrated empty hospital database for the whole test file (migrating is the slow part)


def template_db():
    """The template hospital database for tests. Kept between runs in its own folder (like `test --keepdb`): a later run
    only applies newer migrations (seconds) instead of building it from scratch (minutes). Tests only copy it."""
    if 'path' not in _TEMPLATE:
        from django.conf import settings as dj_settings
        from .provision import ensure_template
        d = Path(dj_settings.BASE_DIR) / '.test_hms_template'
        d.mkdir(exist_ok=True)
        with override_settings(HMS_HOSPITALS_DIR=d):
            try:
                _TEMPLATE['path'] = ensure_template()
            except Exception:   # a kept template that no longer fits the migrations (e.g. another branch): start again
                close_hospital_connections()
                shutil.rmtree(d, ignore_errors=True)
                d.mkdir(exist_ok=True)
                _TEMPLATE['path'] = ensure_template()
    return _TEMPLATE['path']


def tearDownModule():
    close_hospital_connections()


class HospitalLoginTests(TestCase):
    """Two real hospital databases (migrated once): the login, the token's hospital and refusing tokens elsewhere."""
    databases = {DEFAULT_DB_ALIAS, REGISTRY}

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.dir = tempfile.mkdtemp(prefix='hms-hospitals-')
        cls.override = override_settings(HMS_HOSPITALS_DIR=cls.dir, HMS_MULTI_HOSPITAL=True)
        cls.override.enable()
        from apps.accounts.models import RoleType, User
        from pathlib import Path
        from .provision import _copy
        cls.h = {code: Hospital(code=code, name=f'Hospital {code}', db_name=f'{code.lower()}.sqlite3') for code in ('AAA-01', 'BBB-01')}
        for code, hospital in cls.h.items():
            _copy(template_db(), Path(cls.dir) / hospital.db_name)   # a ready-made empty hospital database
            with use_hospital(hospital):
                # the same username in both hospitals, each with its own password
                User.objects.create_user(username='nurse1', email=f'nurse1@{code.lower()}.test', password=f'Pass-{code}!',
                                         role=RoleType.NURSE, first_name='Nurse', last_name=code)

    @classmethod
    def tearDownClass(cls):
        close_hospital_connections()
        cls.override.disable()
        shutil.rmtree(cls.dir, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        for hospital in self.h.values():
            Hospital.objects.create(code=hospital.code, name=hospital.name, db_name=hospital.db_name)
        Hospital.objects.create(code='OFF-01', name='Closed', db_name='off.sqlite3', status=HospitalStatus.SUSPENDED)
        self.client = APIClient()

    def _login(self, code, password, **extra):
        body = {'emailOrUsername': 'nurse1', 'password': password}
        if code is not None:
            body['hospitalCode'] = code
        return self.client.post(LOGIN, body, format='json', **extra)

    def test_login_with_a_code_gives_a_token_for_that_hospital(self):
        res = self._login('aaa-01', 'Pass-AAA-01!')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()['hospital'], {'code': 'AAA-01', 'name': 'Hospital AAA-01'})
        self.assertEqual(AccessToken(res.json()['accessToken'])['hospital'], 'AAA-01')
        me = self.client.get(ME, HTTP_AUTHORIZATION=f"Bearer {res.json()['accessToken']}")
        self.assertEqual(me.status_code, 200, me.content)
        self.assertEqual(me.json()['lastName'], 'AAA-01')            # the user row from hospital A's database

    def test_each_password_only_works_at_its_own_hospital(self):
        self.assertEqual(self._login('BBB-01', 'Pass-BBB-01!').status_code, 200)
        self.assertEqual(self._login('BBB-01', 'Pass-AAA-01!').status_code, 400)   # A's password at B
        self.assertEqual(self._login('AAA-01', 'Pass-BBB-01!').status_code, 400)

    def test_a_token_never_works_at_another_hospital(self):
        token = self._login('AAA-01', 'Pass-AAA-01!').json()['accessToken']
        res = self.client.get(ME, HTTP_AUTHORIZATION=f'Bearer {token}', HTTP_X_HOSPITAL='BBB-01')
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.json()['code'], 'hospital_mismatch')

    def test_a_token_without_a_hospital_is_refused_at_a_hospital(self):
        from apps.accounts.models import User
        with use_hospital(self.h['AAA-01']):
            plain = str(AccessToken.for_user(User.objects.get(username='nurse1')))   # an old-style token, no hospital
        res = self.client.get(ME, HTTP_AUTHORIZATION=f'Bearer {plain}', HTTP_X_HOSPITAL='AAA-01')
        self.assertEqual(res.status_code, 403)

    def test_missing_unknown_or_suspended_code_is_refused(self):
        self.assertIn('Invalid email/username or password', str(self._login(None, 'x').json()))   # no code: directory lookup
        self.assertIn('Unknown hospital code', str(self._login('NOPE-99', 'x').json()))
        self.assertIn('Unknown hospital code', str(self._login('OFF-01', 'x').json()))
        self.assertEqual(self._login('BBB-01', 'Pass-BBB-01!', HTTP_X_HOSPITAL='AAA-01').status_code, 400)  # code vs header

    def test_switched_off_login_is_as_before(self):
        from apps.accounts.models import RoleType, User
        User.objects.create_user(username='plain', password='Plain-Pass1!', role=RoleType.NURSE)   # the test's default database
        with override_settings(HMS_MULTI_HOSPITAL=False):
            res = self.client.post(LOGIN, {'emailOrUsername': 'plain', 'password': 'Plain-Pass1!'}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertNotIn('hospital', res.json())
        self.assertIsNone(AccessToken(res.json()['accessToken']).get('hospital'))


# ---------------------------------------------------------------- step 3.4: creating a hospital

import os
from pathlib import Path
from unittest import mock


class HospitalProvisionTests(TestCase):
    """The owner form on the shared backend: registry entry + own database + the existing onboarding inside it."""
    databases = {DEFAULT_DB_ALIAS, REGISTRY}

    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix='hms-hospitals-')
        self.override = override_settings(HMS_HOSPITALS_DIR=self.dir, HMS_MULTI_HOSPITAL=True)
        self.override.enable()
        self.env = mock.patch.dict(os.environ, {'HMS_ONBOARDING_KEY': 'owner-key-1'})
        self.env.start()
        from . import provision
        template_db()   # built before ensure_template is swapped for it (alone, this class would otherwise call itself)
        self.tpl = mock.patch.object(provision, 'ensure_template', template_db)   # the shared, already migrated template
        self.tpl.start()
        self.client = APIClient()

    def tearDown(self):
        self.tpl.stop()
        self.env.stop()
        close_hospital_connections()
        self.override.disable()
        shutil.rmtree(self.dir, ignore_errors=True)

    def _create(self, name='City Care Hospital', email='admin@citycare.test', key='owner-key-1'):
        return self.client.post(OWNER, {'ownerKey': key, 'hospitalName': name, 'adminEmail': email, 'plan': 'CLINIC',
                                        'extraModules': []}, format='json')

    def _files(self):
        # hospital databases only: '_owner' (the owner page's own records) and '_template' are not hospitals
        return sorted(p.name for p in Path(self.dir).glob('*.sqlite3') if not p.name.startswith('_'))

    def test_owner_creates_a_hospital_with_its_own_database_and_admin(self):
        res = self._create()
        self.assertEqual(res.status_code, 201, res.content)
        code = res.json()['hospitalCode']
        h = Hospital.objects.get(code=code)
        self.assertTrue((Path(self.dir) / h.db_name).exists())
        login = self.client.post(LOGIN, {'hospitalCode': code, 'emailOrUsername': 'admin@citycare.test',
                                         'password': res.json()['admin']['oneTimePassword']}, format='json')
        self.assertEqual(login.status_code, 200, login.content)
        self.assertEqual(login.json()['user']['role'], 'HOSPITAL_ADMIN')
        with use_hospital(h):
            from apps.onboarding.models import HospitalSetup
            self.assertEqual(HospitalSetup.objects.get().hospital_code, code)   # profile code = registry code

    def test_same_name_gets_the_next_code_but_an_email_stays_with_one_hospital(self):
        first = self._create().json()['hospitalCode']
        again = self._create()                              # same admin email at a second hospital: refused, nothing made
        self.assertEqual(again.status_code, 400, again.content)
        self.assertIn('already used at another hospital', again.json()['errors']['adminEmail'])
        self.assertEqual(len(self._files()), 1)
        res = self._create(email='admin2@citycare.test')    # same name, another email: the next code
        self.assertEqual(res.status_code, 201, res.content)
        second = res.json()['hospitalCode']
        self.assertNotEqual(first, second)
        self.assertTrue(second.endswith('-02'))
        self.assertEqual(len(self._files()), 2)

    def test_a_clash_found_while_filling_the_directory_undoes_the_hospital(self):
        """Two owner forms with one admin email at the same moment: both pass the early check, the second must fail
        and leave nothing (review fix, 8 Dec 2026)."""
        self.assertEqual(self._create().status_code, 201)
        from . import directory
        with mock.patch.object(directory, 'email_taken_elsewhere', return_value=False):   # the race: check passed
            res = self._create(name='Other Care Hospital')
        self.assertEqual(res.status_code, 400, res.content)
        self.assertIn('already used at another hospital', res.json()['errors']['adminEmail'])
        self.assertEqual(Hospital.objects.count(), 1)
        self.assertEqual(len(self._files()), 1)

    def test_the_owner_desk_is_a_copy_of_the_template(self):
        """The owner page's own small database is a copy of the template (seconds); the desk itself is not migrated
        (minutes). The owner-key lock still counts in it (8 Dec 2026)."""
        from . import provision
        with mock.patch.object(provision, 'call_command', side_effect=AssertionError('no migrate for the owner desk')):
            res = self._create(key='wrong')
        self.assertEqual(res.status_code, 403, res.content)
        self.assertTrue((Path(self.dir) / provision.OWNER_DB).exists())
        with provision.owner_desk():
            from apps.onboarding.models import SignInThrottle
            self.assertTrue(SignInThrottle.objects.exists())             # the wrong key was counted there

    def test_wrong_owner_key_creates_nothing(self):
        res = self._create(key='wrong')
        self.assertEqual(res.status_code, 403)
        self.assertFalse(Hospital.objects.exists())
        self.assertEqual(self._files(), [])

    def test_a_refused_form_leaves_no_database_behind(self):
        res = self._create(email='not-an-email')
        self.assertEqual(res.status_code, 400, res.content)
        self.assertIn('adminEmail', res.json()['errors'])
        self.assertFalse(Hospital.objects.exists())
        self.assertEqual(self._files(), [])


# ---------------------------------------------------------------- step 3.5: per-hospital memory, uploads, commands

import contextlib
import io


class PerHospitalTests(TestCase):
    """Things kept between requests, uploads and the per-hospital commands never mix two hospitals."""
    databases = {DEFAULT_DB_ALIAS, REGISTRY}

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        from .provision import _copy
        cls.dir = tempfile.mkdtemp(prefix='hms-hospitals-')
        cls.override = override_settings(HMS_HOSPITALS_DIR=cls.dir, HMS_MULTI_HOSPITAL=True)
        cls.override.enable()
        cls.h = {code: Hospital(code=code, name=code, db_name=f'{code.lower()}.sqlite3') for code in ('AAA-01', 'BBB-01')}
        for hospital in cls.h.values():
            _copy(template_db(), Path(cls.dir) / hospital.db_name)

    @classmethod
    def tearDownClass(cls):
        close_hospital_connections()
        cls.override.disable()
        shutil.rmtree(cls.dir, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        for hospital in self.h.values():
            Hospital.objects.create(code=hospital.code, name=hospital.name, db_name=hospital.db_name)

    def test_hospital_key(self):
        from .db import hospital_key
        self.assertEqual(hospital_key(), '')
        with use_hospital(self.h['AAA-01']):
            self.assertEqual(hospital_key(), 'AAA-01')

    def test_cfo_cache_is_per_hospital(self):
        from apps.accounting import cfo_ledger
        cfo_ledger._cache.clear()
        for h in self.h.values():
            with use_hospital(h):
                cfo_ledger.get()
        self.assertEqual(set(cfo_ledger._cache), {'AAA-01', 'BBB-01'})   # one slot each, never one shared result

    def test_uploads_go_to_the_hospitals_own_folder(self):
        import uuid as _uuid
        from apps.documents.models import StoredFile, _path
        f = StoredFile(id=_uuid.uuid4(), owner_type='MACHINE', owner_id='m1')
        self.assertTrue(_path(f, 'scan.pdf').startswith('hms/MACHINE/m1/'))          # outside a hospital: as before
        with use_hospital(self.h['AAA-01']):
            self.assertTrue(_path(f, 'scan.pdf').startswith('AAA-01/hms/MACHINE/m1/'))

    def test_for_each_hospital_runs_inside_each_database(self):
        code = "from django.db import connection; print('DB=' + str(connection.settings_dict['NAME']))"
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            call_command('for_each_hospital', 'shell', '-c', code, stdout=out)
        text = out.getvalue()
        self.assertIn('aaa-01.sqlite3', text)
        self.assertIn('bbb-01.sqlite3', text)
        with self.assertRaises(Exception):
            call_command('for_each_hospital', 'migrate')

    def test_migrate_one_hospital(self):
        out = io.StringIO()
        call_command('migrate_hospitals', '--hospital', 'AAA-01', stdout=out)
        self.assertIn('AAA-01: up to date', out.getvalue())


# ---------------------------------------------------------------- step 3.6: demo vs real per hospital; registering

class DemoPerHospitalTests(TestCase):
    """The demo/client switch per hospital, the sign-in page reply, seed commands, and register_hospital."""
    databases = {DEFAULT_DB_ALIAS, REGISTRY}

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        from .provision import _copy
        cls.dir = tempfile.mkdtemp(prefix='hms-hospitals-')
        cls.override = override_settings(HMS_HOSPITALS_DIR=cls.dir, HMS_MULTI_HOSPITAL=True)
        cls.override.enable()
        cls.demo = Hospital(code='DEMO-01', name='Demo', db_name='demo-01.sqlite3', demo_data=True)
        cls.real = Hospital(code='REAL-01', name='Real', db_name='real-01.sqlite3', demo_data=False)
        for hospital in (cls.demo, cls.real):
            _copy(template_db(), Path(cls.dir) / hospital.db_name)

    @classmethod
    def tearDownClass(cls):
        close_hospital_connections()
        cls.override.disable()
        shutil.rmtree(cls.dir, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        for h in (self.demo, self.real):
            Hospital.objects.create(code=h.code, name=h.name, db_name=h.db_name, demo_data=h.demo_data)

    def test_is_client_follows_the_hospital(self):
        from apps.onboarding.brand import is_client, show_demo_logins
        with use_hospital(self.demo):
            self.assertFalse(is_client())
            self.assertTrue(show_demo_logins())
        with use_hospital(self.real):
            self.assertTrue(is_client())
            self.assertFalse(show_demo_logins())          # never the demo logins list at a real hospital

    def test_outside_a_hospital_or_switched_off_it_is_as_before(self):
        from apps.onboarding.brand import is_client
        for value, expected in (('client', True), ('demo', False)):
            with override_settings(HMS_INSTANCE=value):
                self.assertEqual(is_client(), expected)                   # no hospital chosen
                with override_settings(HMS_MULTI_HOSPITAL=False), use_hospital(self.demo):
                    self.assertEqual(is_client(), expected)               # switched off: the hospital is ignored

    def test_sign_in_page_reply_per_hospital(self):
        c = APIClient()
        self.assertEqual(c.get('/api/v1/onboarding/instance/', HTTP_X_HOSPITAL='DEMO-01').json()['instance'], 'demo')
        self.assertEqual(c.get('/api/v1/onboarding/instance/', HTTP_X_HOSPITAL='REAL-01').json()['instance'], 'client')

    def test_seed_commands_skip_real_hospitals(self):
        out = io.StringIO()
        with override_settings(HMS_MULTI_HOSPITAL=True):
            Hospital.objects.filter(code='DEMO-01').update(status=HospitalStatus.SUSPENDED)   # only the real one is active
            call_command('for_each_hospital', 'seed_anything', stdout=out)                      # would fail if it ran
        self.assertIn('REAL-01: skipped', out.getvalue())

    def test_register_hospital_from_a_copy(self):
        source = Path(self.dir) / 'source.sqlite3'
        from .provision import _copy
        _copy(template_db(), source)
        before = (source.stat().st_size, source.stat().st_mtime)
        out = io.StringIO()
        call_command('register_hospital', '--code', 'harsh-01', '--name', 'Harsh Hospital', '--from', str(source), stdout=out)
        h = Hospital.objects.get(code='HARSH-01')
        self.assertFalse(h.demo_data)
        self.assertTrue((Path(self.dir) / h.db_name).exists())
        self.assertEqual((source.stat().st_size, source.stat().st_mtime), before)    # the original is untouched
        with self.assertRaises(Exception):
            call_command('register_hospital', '--code', 'HARSH-01', '--name', 'Again', '--from', str(source))


# ---------------------------------------------------------------- step 3.7: two hospitals never mix, end to end

PATIENTS = '/api/v1/patients/'


class HospitalIsolationTests(TestCase):
    """Through the real API: sign in at a hospital, write, read; the other hospital never sees or changes it."""
    databases = {DEFAULT_DB_ALIAS, REGISTRY}

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        from .provision import _copy
        cls.dir = tempfile.mkdtemp(prefix='hms-hospitals-')
        cls.override = override_settings(HMS_HOSPITALS_DIR=cls.dir, HMS_MULTI_HOSPITAL=True)
        cls.override.enable()
        from apps.accounts.models import RoleType, User
        cls.h = {code: Hospital(code=code, name=code, db_name=f'{code.lower()}.sqlite3') for code in ('AAA-01', 'BBB-01')}
        for code, hospital in cls.h.items():
            _copy(template_db(), Path(cls.dir) / hospital.db_name)
            with use_hospital(hospital):   # the same desk login in both hospitals, each with its own password
                User.objects.create_user(username='desk1', email=f'desk1@{code.lower()}.test', password=f'Desk-{code}!', role=RoleType.RECEPTIONIST)

    @classmethod
    def tearDownClass(cls):
        close_hospital_connections()
        cls.override.disable()
        shutil.rmtree(cls.dir, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        from apps.patients.models import Patient
        for hospital in self.h.values():
            Hospital.objects.create(code=hospital.code, name=hospital.name, db_name=hospital.db_name)
            # hospital databases are outside Django's per-test rollback: start every test without earlier tests' patients
            with use_hospital(hospital):
                Patient.objects.filter(last_name='Isolation').delete()
        self.client = APIClient()

    def _auth(self, code):
        res = self.client.post(LOGIN, {'hospitalCode': code, 'emailOrUsername': 'desk1', 'password': f'Desk-{code}!'}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        return {'HTTP_AUTHORIZATION': f"Bearer {res.json()['accessToken']}"}

    def _new_patient(self, auth, first, **extra):
        body = {'firstName': first, 'lastName': 'Isolation', 'dateOfBirth': '1990-01-01', 'gender': 'FEMALE',
                'phoneNumber': '9000003701', **extra}
        return self.client.post(PATIENTS, body, format='json', **auth)

    def _names(self, auth):
        res = self.client.get(PATIENTS, {'q': 'Isolation'}, **auth)
        self.assertEqual(res.status_code, 200, res.content)
        return sorted(p['firstName'] for p in res.json())

    def test_a_patient_written_at_one_hospital_is_never_seen_at_the_other(self):
        a, b = self._auth('AAA-01'), self._auth('BBB-01')
        created = self._new_patient(a, 'OnlyInA')
        self.assertEqual(created.status_code, 201, created.content)
        self.assertEqual(self._names(a), ['OnlyInA'])
        self.assertEqual(self._names(b), [])                                     # not in B's list
        detail = self.client.get(f"{PATIENTS}{created.json()['id']}/", **b)
        self.assertEqual(detail.status_code, 404)                                # not even by its id

    def test_the_same_uhid_at_the_other_hospital_is_a_new_patient(self):
        a, b = self._auth('AAA-01'), self._auth('BBB-01')
        first = self._new_patient(a, 'Asha', uhid='UH-SAME-1')
        self.assertEqual(first.status_code, 201, first.content)
        second = self._new_patient(b, 'Bina', uhid='UH-SAME-1')                   # same UHID, other hospital
        self.assertEqual(second.status_code, 201, second.content)                 # created, not "updated A's"
        self.assertEqual(self._names(a), ['Asha'])                                 # A's patient is unchanged
        self.assertEqual(self._names(b), ['Bina'])

    def test_each_database_holds_only_its_own_rows(self):
        a, b = self._auth('AAA-01'), self._auth('BBB-01')
        self._new_patient(a, 'A1')
        self._new_patient(a, 'A2')
        self._new_patient(b, 'B1')
        from apps.patients.models import Patient
        with use_hospital(self.h['AAA-01']):
            self.assertEqual(sorted(Patient.objects.filter(last_name='Isolation').values_list('first_name', flat=True)), ['A1', 'A2'])
        with use_hospital(self.h['BBB-01']):
            self.assertEqual(sorted(Patient.objects.filter(last_name='Isolation').values_list('first_name', flat=True)), ['B1'])
        self.assertFalse(Patient.objects.filter(last_name='Isolation').exists())  # nothing landed in the default database

    def test_a_token_cannot_be_pointed_at_the_other_hospital(self):
        a = self._auth('AAA-01')
        res = self.client.get(PATIENTS, {'q': 'Isolation'}, HTTP_X_HOSPITAL='BBB-01', **a)
        self.assertEqual(res.status_code, 403)
        self.assertEqual(self._new_patient({**a, 'HTTP_X_HOSPITAL': 'BBB-01'}, 'Sneaky').status_code, 403)


# ---------------------------------------------------------------- step 3.8: nothing touches the default database

class NoHospitalChosenTests(TestCase):
    """Found on the real server (3.8): with one backend for every hospital the default database is not a hospital's,
    so requests made before a hospital is chosen (the login page, a login without a code) must not read it."""
    databases = {DEFAULT_DB_ALIAS, REGISTRY}

    def setUp(self):
        # a temporary hospitals folder: a sign-in for an unknown login runs on the owner desk database, which must be a
        # throw-away copy here (this test used to leave failed sign-ins and a lock in the real backend/hospitals desk)
        self.dir = tempfile.mkdtemp(prefix='hms-hospitals-')
        self.override = override_settings(HMS_HOSPITALS_DIR=self.dir, HMS_MULTI_HOSPITAL=True)
        self.override.enable()
        from . import provision
        template_db()
        self.tpl = mock.patch.object(provision, 'ensure_template', template_db)   # the shared, already migrated template
        self.tpl.start()
        self.client = APIClient()

    def tearDown(self):
        self.tpl.stop()
        close_hospital_connections()
        self.override.disable()
        shutil.rmtree(self.dir, ignore_errors=True)

    def test_login_page_reply_asks_for_the_code_without_reading_the_default_database(self):
        with self.assertNumQueries(0, using=DEFAULT_DB_ALIAS):
            res = self.client.get('/api/v1/onboarding/instance/')
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()['multiHospital'])
        self.assertIsNone(res.json()['hospital'])

    def test_login_without_a_code_never_reads_the_default_database(self):
        with self.assertNumQueries(0, using=DEFAULT_DB_ALIAS):     # the module gate must not look there either
            res = self.client.post(LOGIN, {'emailOrUsername': 'x', 'password': 'y'}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('Invalid email/username or password', str(res.json()))   # unknown login: no hospital, no default database
        self.assertTrue((Path(self.dir) / '_owner.sqlite3').exists())   # the failed sign-in went to the temporary desk


# ---------------------------------------------------------------- sign-in directory: email + password only

class LoginDirectoryTests(TestCase):
    """The one sign-in page asks only email + password: the directory finds the hospital; one email = one hospital."""
    databases = {DEFAULT_DB_ALIAS, REGISTRY}

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        from .provision import _copy
        cls.dir = tempfile.mkdtemp(prefix='hms-hospitals-')
        cls.override = override_settings(HMS_HOSPITALS_DIR=cls.dir, HMS_MULTI_HOSPITAL=True)
        cls.override.enable()
        cls.files = {'AAA-01': 'aaa-01.sqlite3', 'BBB-01': 'bbb-01.sqlite3'}
        for db in cls.files.values():
            _copy(template_db(), Path(cls.dir) / db)

    @classmethod
    def tearDownClass(cls):
        close_hospital_connections()
        cls.override.disable()
        shutil.rmtree(cls.dir, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        from apps.accounts.models import User
        self.h = {code: Hospital.objects.create(code=code, name=code, db_name=db) for code, db in self.files.items()}
        for h in self.h.values():   # hospital databases are outside the per-test rollback: start clean
            with use_hospital(h):
                User.objects.filter(email__endswith='.dir.test').delete()
        self.client = APIClient()

    def _user(self, code, username, email, password='Pass-Dir-1!'):
        from apps.accounts.models import RoleType, User
        with use_hospital(self.h[code]):
            return User.objects.create_user(username=username, email=email, password=password, role=RoleType.NURSE)

    def _login(self, who, password='Pass-Dir-1!'):
        return self.client.post(LOGIN, {'emailOrUsername': who, 'password': password}, format='json')

    def test_email_and_password_sign_in_at_the_right_hospital(self):
        self._user('BBB-01', 'mira', 'mira@b.dir.test')
        res = self._login('MIRA@b.dir.test')                      # no hospital code; email in any case
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()['hospital']['code'], 'BBB-01')
        self.assertEqual(AccessToken(res.json()['accessToken'])['hospital'], 'BBB-01')

    def test_unknown_login_and_wrong_password_look_the_same(self):
        self._user('AAA-01', 'ravi', 'ravi@a.dir.test')
        unknown, wrong = self._login('nobody@x.dir.test'), self._login('ravi@a.dir.test', 'wrong-pass')
        self.assertEqual(unknown.status_code, 400)
        self.assertEqual(wrong.status_code, 400)
        self.assertIn('Invalid email/username or password', str(unknown.json()))
        self.assertIn('Invalid email/username or password', str(wrong.json()))

    def test_an_email_belongs_to_one_hospital(self):
        from django.core.exceptions import ValidationError
        self._user('AAA-01', 'asha', 'asha@a.dir.test')
        with self.assertRaises(ValidationError):
            self._user('BBB-01', 'asha2', 'asha@a.dir.test')       # same email at another hospital: refused

    def test_directory_follows_email_changes_and_deletes(self):
        from apps.accounts.models import User
        u = self._user('AAA-01', 'kiran', 'kiran@a.dir.test')
        with use_hospital(self.h['AAA-01']):
            u = User.objects.get(pk=u.pk)
            u.email = 'kiran.new@a.dir.test'
            u.save()
        self.assertEqual(self._login('kiran.new@a.dir.test').status_code, 200)
        self.assertEqual(self._login('kiran@a.dir.test').status_code, 400)    # the old email no longer signs in
        with use_hospital(self.h['AAA-01']):
            User.objects.filter(pk=u.pk).delete()
        self.assertEqual(self._login('kiran.new@a.dir.test').status_code, 400)

    def test_a_username_at_two_hospitals_asks_for_the_email(self):
        self._user('AAA-01', 'sam', 'sam@a.dir.test')
        self._user('BBB-01', 'sam', 'sam@b.dir.test')
        self.assertIn('Sign in with your email', str(self._login('sam').json()))
        self.assertEqual(self._login('sam@b.dir.test').json()['hospital']['code'], 'BBB-01')

    def test_rebuild_fills_the_directory_and_reports_conflicts(self):
        from .directory import rebuild
        from .models import LoginName
        self._user('AAA-01', 'neha', 'neha@a.dir.test')
        with override_settings(HMS_MULTI_HOSPITAL=False):            # a login made before the directory existed
            from apps.accounts.models import RoleType, User
            with use_hospital(self.h['BBB-01']):
                User.objects.create_user(username='neha-b', email='neha@a.dir.test', password='x-Pass-1!', role=RoleType.NURSE)
        LoginName.objects.filter(hospital=self.h['BBB-01']).delete()
        self.assertEqual(rebuild(self.h['BBB-01']), ['neha@a.dir.test'])   # left out and reported, never moved
        self.assertEqual(self._login('neha@a.dir.test').json()['hospital']['code'], 'AAA-01')

    # ---- review fixes (8 Dec 2026)

    def test_a_left_out_email_still_signs_in_and_saves(self):
        """A login whose email was left out by rebuild (an old clash) must still sign in by username and save; only
        an email change is checked against other hospitals."""
        from apps.accounts.models import User
        from .directory import find_hospital
        self._user('AAA-01', 'neha', 'neha@a.dir.test')
        u = self._user('BBB-01', 'neha.b', 'neha.b@b.dir.test')
        with use_hospital(self.h['BBB-01']):
            User.objects.filter(pk=u.pk).update(email='neha@a.dir.test')   # an old clash, as rebuild leaves it
        res = self._login('neha.b')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()['hospital']['code'], 'BBB-01')
        with use_hospital(self.h['BBB-01']):
            u = User.objects.get(pk=u.pk)
            u.set_password('New-Pass-2!')
            u.save()                                                            # no ValidationError
        self.assertEqual(find_hospital('neha@a.dir.test').code, 'AAA-01')     # the email stays with its hospital

    def test_unknown_login_counts_and_locks_like_a_wrong_password(self):
        self._user('AAA-01', 'ravi2', 'ravi2@a.dir.test')
        unknown, wrong = self._login('ghost2@x.dir.test'), self._login('ravi2@a.dir.test', 'wrong-pass')
        self.assertEqual(unknown.json(), wrong.json())                         # same body, triesLeft included
        for _ in range(4):
            last = self._login('ghost2@x.dir.test')
        self.assertEqual(last.status_code, 429)                                # locked, like a real login

    def test_an_email_wins_over_another_hospitals_username(self):
        self._user('BBB-01', 'vic', 'vic@b.dir.test')
        self._user('AAA-01', 'vic@b.dir.test', 'other@a.dir.test')              # a username equal to B's email
        res = self._login('vic@b.dir.test')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()['hospital']['code'], 'BBB-01')

    def test_the_registry_refuses_one_email_at_two_hospitals(self):
        from django.db import IntegrityError
        from .models import LoginKind, LoginName
        LoginName.objects.create(hospital=self.h['AAA-01'], user_id='1', kind=LoginKind.EMAIL, name='dup@x.dir.test')
        with self.assertRaises(IntegrityError), transaction.atomic(using=REGISTRY):
            LoginName.objects.create(hospital=self.h['BBB-01'], user_id='2', kind=LoginKind.EMAIL, name='dup@x.dir.test')

    def test_a_login_rolled_back_leaves_no_directory_entry(self):
        from apps.accounts.models import RoleType, User
        from .models import LoginName
        with use_hospital(self.h['AAA-01']):
            with contextlib.suppress(RuntimeError), transaction.atomic():
                User.objects.create_user(username='gone', email='gone@a.dir.test', password='x-Pass-1!', role=RoleType.NURSE)
                raise RuntimeError('the rest of the save failed')
        self.assertFalse(LoginName.objects.filter(name__in=['gone', 'gone@a.dir.test']).exists())
