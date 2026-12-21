"""Hospital Admin · Departments on the server (hospital-admin plan, phase 3)."""
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.organization import access
from apps.organization.models import Department

URL = '/api/v1/organization/departments/admin'


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title())


class DepartmentsAdminTests(TestCase):
    def setUp(self):
        self.ha = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.da = mk('rita', RoleType.DEPARTMENT_ADMIN)
        self.cashier = mk('cash', RoleType.CASHIER)
        self.c = APIClient()
        self.c.force_authenticate(self.ha)

    def post(self, **data):
        return self.c.post(URL, data, format='json')

    def test_only_a_hospital_admin(self):
        for u in (self.da, self.cashier):
            self.c.force_authenticate(u)
            self.assertEqual(self.c.get(URL).status_code, 403)
            self.assertEqual(self.post(action='create', code='X', name='Xray').status_code, 403)

    def test_create_edit_name_admin_and_deactivate(self):
        r = self.post(action='create', code='cardiology', name='Cardiology', floor=1)
        self.assertEqual(r.status_code, 200, r.content)
        dept = r.json()   # every department created on screen is a template (OPD-style) clinical department
        self.assertEqual((dept['code'], dept['type'], dept['active'], dept['staff_count'], dept['workspace']),
                         ('CARDIOLOGY', 'CLINICAL', True, 0, '/clinic/CARDIOLOGY'))
        self.assertEqual(self.post(action='create', code='CARDIOLOGY', name='Again').status_code, 400)       # unique code
        r = self.post(action='update', id=dept['id'], head='Dr. Anil Rao', room='G-12')
        self.assertEqual((r.json()['head'], r.json()['room']), ('', 'G-12'))   # 11 Nov 2026: a typed head is ignored
        self.assertEqual(self.post(action='set-admin', id=dept['id'], user_id=str(self.cashier.id)).status_code, 400)  # not a Dept Admin
        r = self.post(action='set-admin', id=dept['id'], user_id=str(self.da.id))
        self.assertEqual([a['name'] for a in r.json()['admins']], ['Rita'])
        self.assertTrue(access.is_assigned(self.da, 'CARDIOLOGY'))
        r = self.post(action='update', id=dept['id'], head_id=str(self.da.id))          # the head is picked from its staff
        self.assertEqual((r.json()['head'], r.json()['head_linked']), ('Rita', True))
        self.assertEqual(self.post(action='deactivate', id=dept['id'], reason='Moved to the new block').status_code, 400)  # staff posted
        self.assertEqual(self.post(action='end-admin', id=dept['id'], user_id=str(self.da.id), reason='').status_code, 400)
        self.assertEqual(self.post(action='end-admin', id=dept['id'], user_id=str(self.da.id), reason='Handing over').status_code, 200)
        self.assertFalse(access.is_assigned(self.da, 'CARDIOLOGY'))
        r = self.post(action='deactivate', id=dept['id'], reason='Moved to the new block')
        self.assertFalse(r.json()['active'])
        for a in ('DEPARTMENT_CREATED', 'DEPARTMENT_UPDATED', 'DEPARTMENT_DEACTIVATED', 'DEPARTMENT_ASSIGNED'):
            self.assertTrue(AuditLog.objects.filter(action=a).exists(), a)

    def test_working_departments_and_listing(self):
        billing, _ = Department.objects.get_or_create(code='BILLING', defaults={'name': 'Billing', 'department_type': 'SUPPORT'})
        mk('badmin', RoleType.BILLING_ADMIN)
        self.assertEqual(self.post(action='deactivate', id=str(billing.id), reason='Testing it').status_code, 400)
        d = self.c.get(URL).json()
        row = next(x for x in d['departments'] if x['code'] == 'BILLING')
        self.assertEqual(row['staff_count'], 2)                       # the cashier and the Billing Admin
        self.assertEqual(row['admins'][0]['kind'], 'Billing Admin')
        self.assertIn('Rita', [c['name'] for c in d['admin_candidates']])
