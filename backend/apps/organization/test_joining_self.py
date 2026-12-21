"""Staff ask a hospital for access with its code (gap doc 27.1 S5-S8): a self-asked joining request in that hospital,
approved by the Hospital Admin with the department and role they choose. Temp HMS_HOSPITALS_DIR, never real data."""
import shutil
import tempfile
from pathlib import Path

from django.db import DEFAULT_DB_ALIAS
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.organization import roster as R
from apps.organization.models import StaffJoiningRequest
from apps.tenancy.db import REGISTRY, close_hospital_connections, use_hospital
from apps.tenancy.models import Hospital, LoginKind, LoginName
from apps.tenancy.provision import _copy
from apps.tenancy.tests import template_db

ACCESS = '/api/v1/onboarding/access-request/'


def tearDownModule():
    close_hospital_connections()


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role)


class AccessRequestTests(TestCase):
    databases = {DEFAULT_DB_ALIAS, REGISTRY}

    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix='hms-hospitals-')
        self.override = override_settings(HMS_HOSPITALS_DIR=self.dir, HMS_MULTI_HOSPITAL=True)
        self.override.enable()
        _copy(template_db(), Path(self.dir) / 'city-01.sqlite3')
        self.h = Hospital.objects.create(code='CITY-01', name='City Care', db_name='city-01.sqlite3')
        self.client = APIClient()

    def tearDown(self):
        close_hospital_connections()
        self.override.disable()
        shutil.rmtree(self.dir, ignore_errors=True)

    def _ask(self, **over):
        f = {'hospitalCode': 'CITY-01', 'firstName': 'Ravi', 'lastName': 'Shah', 'email': 'Ravi.Shah@mail.test',
             'phone': '98765 43210', 'job': 'NURSE', 'note': 'Joining the ward team next month.'}
        f.update(over)
        return self.client.post(ACCESS, f, format='json')

    def _rows(self):
        with use_hospital(self.h):
            return list(StaffJoiningRequest.objects.values('source', 'email', 'first_name', 'last_name', 'phone',
                                                           'designation', 'note', 'role', 'department_id', 'raised_by_id'))

    def test_access_creates_self_request(self):
        res = self._ask()
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.json(), {'received': True})
        rows = self._rows()
        self.assertEqual(len(rows), 1)
        r = rows[0]
        self.assertEqual((r['source'], r['email'], r['first_name'], r['last_name'], r['designation'], r['role']),
                         ('SELF', 'ravi.shah@mail.test', 'Ravi', 'Shah', 'Nurse', ''))
        self.assertEqual(r['phone'], '9876543210')
        self.assertEqual(r['note'], 'Joining the ward team next month.')
        self.assertIsNone(r['department_id'])
        self.assertIsNone(r['raised_by_id'])
        with use_hospital(self.h):
            self.assertTrue(AuditLog.objects.filter(action='ACCESS_REQUESTED').exists())

    def test_access_unknown_code_400(self):
        res = self._ask(hospitalCode='NOPE-01')
        self.assertEqual(res.status_code, 400, res.content)
        self.assertEqual(res.json()['errors']['hospitalCode'], 'No hospital has this code. Check it with your hospital.')
        self.h.status = 'SUSPENDED'
        self.h.save()
        res = self._ask()
        self.assertEqual(res.status_code, 400, res.content)
        self.assertIn('hospitalCode', res.json()['errors'])
        self.assertEqual(self._rows(), [])

    def test_access_field_errors_400(self):
        res = self._ask(firstName=' ', email='nope', phone='123', job='PILOT', note='x' * 501)
        self.assertEqual(res.status_code, 400, res.content)
        self.assertEqual(set(res.json()['errors']), {'firstName', 'email', 'phone', 'job', 'note'})
        self.assertEqual(self._rows(), [])

    def test_access_code_case_insensitive(self):
        res = self._ask(hospitalCode=' city-01 ')
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(len(self._rows()), 1)

    def test_access_existing_login_creates_nothing(self):
        other = Hospital.objects.create(code='OLD-01', name='Old', db_name='old.sqlite3')
        LoginName.objects.create(hospital=other, user_id='1', kind=LoginKind.EMAIL, name='ravi.shah@mail.test')
        res = self._ask()
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.json(), {'received': True})
        self.assertEqual(self._rows(), [])

    def test_access_duplicate_pending_one_row(self):
        self.assertEqual(self._ask().status_code, 201)
        again = self._ask(email='ravi.shah@mail.test ')
        self.assertEqual(again.status_code, 201, again.content)
        self.assertEqual(len(self._rows()), 1)

    def test_access_trap_field_no_row(self):
        res = self._ask(website='http://spam.test')
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(self._rows(), [])

    def test_access_rate_limited_429(self):
        from apps.onboarding.form_limit import FORM_LIMIT
        for i in range(FORM_LIMIT):
            self.assertEqual(self._ask(email=f'r{i}@mail.test').status_code, 201)
        res = self._ask(email='late@mail.test')
        self.assertEqual(res.status_code, 429, res.content)
        self.assertIn('minute', res.json()['errors'][''])
        self.assertEqual(len(self._rows()), FORM_LIMIT)


@override_settings(SHOW_DEMO_LOGINS=False)
class SelfJoiningDecideTests(TestCase):
    def setUp(self):
        self.ha = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.badmin = mk('badmin', RoleType.BILLING_ADMIN)
        R._dept('BILLING')   # the department the Hospital Admin chooses exists (roster makes its departments on first use)
        self.j =StaffJoiningRequest.objects.create(source='SELF', first_name='Ravi', last_name='Shah', email='ravi@mail.test',
                                                    phone='9876543210', designation='Billing', note='Asked myself.')

    def test_self_request_row_and_inbox(self):
        row = R.joining_row(self.j)
        self.assertEqual((row['source'], row['department'], row['department_name'], row['raised_by']),
                         ('SELF', None, None, 'Asked by themselves'))
        from apps.organization.approvals import inbox
        box = inbox(self.ha)
        self.assertNotIn('joining', box['unavailable'])
        rows = [r for r in box['rows'] if r['kind'] == 'joining']
        self.assertEqual((rows[0]['department_name'], rows[0]['requested_by']), ('Not chosen yet', 'Asked by themselves'))
        self.assertTrue(rows[0]['can_decide'])
        # Step 19 S1/B1: the picker offers only what the server accepts, per department
        roles = {d['department']: [r['role'] for r in d['roles']] for d in row['self_roles']}
        self.assertEqual(roles['BILLING'], [RoleType.CASHIER, RoleType.BILLING_SUPERVISOR, RoleType.INSURANCE_COORDINATOR])
        self.assertNotIn(RoleType.CFO, sum(roles.values(), []))
        self.assertEqual(R.joining_row(R.raise_joining(self.badmin, 'BILLING', {'first_name': 'N', 'email': 'n@mail.test', 'role': RoleType.CASHIER}))['self_roles'], [])

    def test_self_request_needs_department_and_role(self):
        for kwargs in ({}, {'department_code': 'BILLING'}, {'role': RoleType.CASHIER}):
            with self.assertRaisesRegex(ValueError, 'Choose the department and role first.'):
                R.decide_joining(self.ha, self.j.id, True, **kwargs)
        for role in (RoleType.PATIENT, RoleType.SUPER_ADMIN, RoleType.HOSPITAL_ADMIN, 'PILOT'):
            with self.assertRaises(ValueError):
                R.decide_joining(self.ha, self.j.id, True, department_code='BILLING', role=role)
        with self.assertRaises(ValueError):
            R.decide_joining(self.ha, self.j.id, True, department_code='NOPE', role=RoleType.CASHIER)
        self.j.refresh_from_db()
        self.assertEqual((self.j.status, self.j.department_id, self.j.role), ('PENDING', None, ''))
        self.assertFalse(User.objects.filter(email='ravi@mail.test').exists())

    def test_self_request_approve_creates_login(self):
        j, temp = R.decide_joining(self.ha, self.j.id, True, 'Interviewed', department_code='BILLING', role=RoleType.CASHIER)
        u = User.objects.get(email='ravi@mail.test')
        self.assertEqual((u.role, u.must_change_password, j.status, j.department.code), (RoleType.CASHIER, True, 'APPROVED', 'BILLING'))
        self.assertTrue(temp and u.check_password(temp))
        self.assertIn(u, R.staff_of('BILLING'))

    def test_self_request_reject_needs_no_department(self):
        j, temp = R.decide_joining(self.ha, self.j.id, False, 'Not hiring now')
        self.assertEqual((j.status, temp), ('REJECTED', None))

    def test_self_request_approve_through_the_api(self):
        c = APIClient()
        c.force_authenticate(self.ha)
        res = c.post('/api/v1/organization/joining-requests', {'id': str(self.j.id), 'approve': True, 'note': 'ok'}, format='json')
        self.assertEqual(res.status_code, 400, res.content)
        res = c.post('/api/v1/organization/joining-requests', {'id': str(self.j.id), 'approve': True, 'note': 'ok',
                                                               'department_code': 'BILLING', 'role': RoleType.CASHIER}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.json()['temporary_password'])
        self.assertEqual((res.json()['source'], res.json()['department']), ('SELF', 'BILLING'))

    def test_self_request_role_only_from_the_departments_own_list(self):
        # Step 19 S1: a self-asked request never becomes a role no department may ask for (finance, HR or admin roles)
        hr = mk('hradmin', RoleType.HR_ADMIN)
        R._dept('ACCOUNTS')
        for actor in (self.ha, hr):
            for code, role in (('BILLING', RoleType.FINANCE_CONTROLLER), ('BILLING', RoleType.CFO), ('BILLING', RoleType.HR_ADMIN),
                               ('BILLING', RoleType.DEPARTMENT_ADMIN), ('BILLING', RoleType.BILLING_ADMIN),
                               ('BILLING', RoleType.ACCOUNTS_MANAGER), ('ACCOUNTS', RoleType.CFO)):
                with self.assertRaisesRegex(ValueError, 'Choose a role this department takes.'):
                    R.decide_joining(actor, self.j.id, True, department_code=code, role=role)
        self.j.refresh_from_db()
        self.assertEqual(self.j.status, 'PENDING')
        self.assertFalse(User.objects.filter(email='ravi@mail.test').exists())

    def test_self_request_doctor_needs_the_licence_number(self):
        # Step 19 B2: the approver gives the licence number a doctor's login needs
        R._dept('OPD')
        for blank in ({}, {'license_number': '  '}):
            with self.assertRaisesRegex(ValueError, 'A doctor needs a medical licence number.'):
                R.decide_joining(self.ha, self.j.id, True, department_code='OPD', role=RoleType.DOCTOR, **blank)
        j, temp = R.decide_joining(self.ha, self.j.id, True, department_code='OPD', role=RoleType.DOCTOR, license_number=' MCI-4471 ')
        u = User.objects.get(email='ravi@mail.test')
        self.assertEqual((u.role, j.license_number, u.doctor_profile.license_number), (RoleType.DOCTOR, 'MCI-4471', 'MCI-4471'))

    def test_self_request_licence_through_the_api(self):
        R._dept('OPD')
        c = APIClient()
        c.force_authenticate(self.ha)
        res = c.post('/api/v1/organization/joining-requests', {'id': str(self.j.id), 'approve': True, 'department_code': 'OPD',
                                                               'role': RoleType.DOCTOR, 'license_number': 'MCI-9'}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(User.objects.get(email='ravi@mail.test').doctor_profile.license_number, 'MCI-9')

    def test_self_request_approved_by_hr_with_department_and_role(self):
        # Step 19 B1: HR's own joining screen approves a self-asked request with the department and role it chooses
        hr = mk('hradmin2', RoleType.HR_ADMIN)
        c = APIClient()
        c.force_authenticate(hr)
        res = c.post('/api/v1/hr/joining-requests/', {'id': str(self.j.id), 'approve': True, 'initiateOnboarding': False}, format='json')
        self.assertEqual(res.status_code, 400, res.content)
        res = c.post('/api/v1/hr/joining-requests/', {'id': str(self.j.id), 'approve': True, 'initiateOnboarding': False,
                                                      'departmentCode': 'BILLING', 'role': RoleType.CASHIER}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual((res.json()['status'], User.objects.get(email='ravi@mail.test').role), ('APPROVED', RoleType.CASHIER))

    def test_dept_request_unchanged(self):
        j = R.raise_joining(self.badmin, 'BILLING', {'first_name': 'Neha', 'email': 'neha@mail.test', 'role': RoleType.CASHIER})
        self.assertEqual(j.source, 'DEPT')
        j, temp = R.decide_joining(self.ha, j.id, True)
        self.assertEqual((j.status, bool(temp)), ('APPROVED', True))
        self.assertEqual(R.joining_row(j)['raised_by'], 'badmin')
