"""New joiners (option B): the department admin requests, the Hospital Admin approves and the login is created."""
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.organization import access, roster as R
from apps.organization.models import StaffProfile


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role)


@override_settings(SHOW_DEMO_LOGINS=False)
class JoiningRequestTests(TestCase):
    def setUp(self):
        self.ha, self.ha2 = mk('ha', RoleType.HOSPITAL_ADMIN), mk('ha2', RoleType.HOSPITAL_ADMIN)
        self.badmin = mk('badmin', RoleType.BILLING_ADMIN)
        self.cashier = mk('c1', RoleType.CASHIER)
        self.ida = mk('ida', RoleType.DEPARTMENT_ADMIN)
        access.assign(self.ida, 'INVENTORY', self.ha, 'Inventory admin')
        self.c = APIClient()
        self.form = {'first_name': 'Neha', 'last_name': 'Kulkarni', 'email': 'neha.k@northhospital.com', 'phone': '+91 90000 05555',
                     'role': RoleType.CASHIER, 'designation': 'Cashier', 'employee_code': 'BIL-009', 'joining_date': '2026-11-02',
                     'default_shift': 'E', 'work_area': 'Counter 3', 'qualification': 'B.Com', 'emergency_contact': 'Ravi K +91 90000 06666'}

    def test_request_then_approve_creates_the_login_in_the_department(self):
        j = R.raise_joining(self.badmin, 'BILLING', self.form)
        self.assertFalse(User.objects.filter(email='neha.k@northhospital.com').exists())      # nothing until approved
        pending = R.overview('BILLING')['joining']
        self.assertEqual((pending[0]['status'], pending[0]['name']), ('PENDING', 'Neha Kulkarni'))
        with self.assertRaises(PermissionError):
            R.decide_joining(self.badmin, j.id, True)                                         # department admin: no
        j, temp = R.decide_joining(self.ha, j.id, True, 'Offer letter BIL-2026-41')
        u = User.objects.get(email='neha.k@northhospital.com')
        self.assertEqual((u.role, u.must_change_password, bool(temp), j.status), (RoleType.CASHIER, True, True, 'APPROVED'))
        self.assertTrue(u.check_password(temp))
        self.assertIn(u, R.staff_of('BILLING'))
        sp = StaffProfile.objects.get(user=u)
        self.assertEqual((sp.employee_code, sp.default_shift, sp.work_area, str(sp.joining_date)), ('BIL-009', 'E', 'Counter 3', '2026-11-02'))
        self.assertTrue(AuditLog.objects.filter(action='STAFF_JOINING_APPROVED').exists())
        self.assertTrue(AuditLog.objects.filter(action='STAFF_LOGIN_CREATED').exists())

    def test_rules(self):
        with self.assertRaises(PermissionError):
            R.raise_joining(self.cashier, 'BILLING', self.form)                                # not a manager
        with self.assertRaises(ValueError):
            R.raise_joining(self.badmin, 'BILLING', {**self.form, 'role': RoleType.DEPARTMENT_ADMIN})   # never an admin role
        with self.assertRaises(ValueError):
            R.raise_joining(self.ida, 'INVENTORY', {**self.form, 'role': RoleType.CASHIER})    # not Inventory's role
        with self.assertRaises(ValueError):
            R.raise_joining(self.badmin, 'BILLING', {**self.form, 'email': 'c1@t.test'})       # already has a login
        R.raise_joining(self.badmin, 'BILLING', self.form)
        with self.assertRaises(ValueError):
            R.raise_joining(self.badmin, 'BILLING', self.form)                                 # already waiting
        j = R.raise_joining(self.ha, 'BILLING', {**self.form, 'email': 'other@northhospital.com'})
        with self.assertRaises(PermissionError):
            R.decide_joining(self.ha, j.id, True)                                              # raised it yourself
        with self.assertRaises(ValueError):
            R.decide_joining(self.ha2, j.id, False, '')                                        # reject needs a reason
        R.decide_joining(self.ha2, j.id, False, 'Position not sanctioned')
        self.assertFalse(User.objects.filter(email='other@northhospital.com').exists())

    def test_withdraw_and_api(self):
        self.c.force_authenticate(self.ida)
        r = self.c.post('/api/v1/organization/roster/joining', {'department': 'INVENTORY', **self.form, 'role': RoleType.STOREKEEPER,
                                                                 'default_shift': 'M'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(self.c.get('/api/v1/organization/joining-requests').status_code, 403)    # Hospital Admin only
        self.c.force_authenticate(self.ha)
        rows = self.c.get('/api/v1/organization/joining-requests', {'status': 'PENDING'}).data
        self.assertEqual(rows[0]['role_label'], 'Storekeeper')
        r = self.c.post('/api/v1/organization/joining-requests', {'id': rows[0]['id'], 'approve': True}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(r.data['temporary_password'])
        j = R.raise_joining(self.badmin, 'BILLING', {**self.form, 'email': 'w@northhospital.com'})
        R.withdraw_joining(self.badmin, j.id)
        j.refresh_from_db()
        self.assertEqual(j.status, 'WITHDRAWN')
