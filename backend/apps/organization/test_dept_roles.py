"""Department roles and head (decided 11 Nov 2026): the department form no longer takes people. Template roles can be
switched off (never the admin or the doctor), a switched-off role takes no posting by any route, a role is switched off
only when nobody holds it, the head is picked from the department's staff, and a login can be posted on creation."""
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.organization import access
from apps.organization.models import Department, StaffDepartmentAssignment

ADMIN = '/api/v1/organization/departments/admin'


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class DeptRolesTests(TestCase):
    def setUp(self):
        self.ha = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.c = APIClient()
        self.c.force_authenticate(self.ha)

    def create(self, **extra):
        return self.c.post(ADMIN, {'action': 'create', 'code': 'GYNC', 'name': 'Gynaecology', **extra}, format='json')

    def test_roles_switched_off_take_no_posting(self):
        r = self.create(rolesOff=['DOCTOR'])
        self.assertEqual(r.status_code, 400)
        self.assertIn('always part', r.json()['error'])
        r = self.create(head='Rudra', rolesOff=['DOCTOR_ASSISTANT'])
        self.assertEqual(r.status_code, 200, r.content)
        d = Department.objects.get(code='GYNC')
        self.assertEqual((d.roles_off, d.head_of_department), (['DOCTOR_ASSISTANT'], None))     # the head is never typed
        listed = {x['role'] for x in r.json()['clinic']['roles']}
        self.assertNotIn('DOCTOR_ASSISTANT', listed)
        asst = mk('asst', RoleType.DOCTOR_ASSISTANT)
        with self.assertRaisesMessage(ValueError, 'does not use the Doctor Assistant role'):
            access.assign(asst, 'GYNC', self.ha, 'test')
        # the Staff & logins route says the same, and nothing is half-made
        r = self.c.post('/api/v1/organization/staff', {'firstName': 'New', 'email': 'new@t.test', 'role': 'DOCTOR_ASSISTANT',
                                                       'department': 'GYNC'}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertFalse(User.objects.filter(email='new@t.test').exists())

    def test_a_role_held_by_someone_is_not_switched_off(self):
        self.create()
        nurse = mk('anita', RoleType.NURSE)
        access.assign(nurse, 'GYNC', self.ha, 'test')
        r = self.c.patch('/api/v1/organization/clinics/GYNC', {'rolesOff': ['NURSE']}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('Anita T', r.json()['error'])
        access.end(nurse, 'GYNC', self.ha, 'moved to OPD')
        r = self.c.patch('/api/v1/organization/clinics/GYNC', {'rolesOff': ['NURSE']}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertTrue(nurse.is_active)                                                         # the login stays
        self.assertTrue(StaffDepartmentAssignment.objects.filter(user=nurse, is_active=False).exists())   # history stays
        # switched on again: postings are open again
        self.assertEqual(self.c.patch('/api/v1/organization/clinics/GYNC', {'rolesOff': []}, format='json').status_code, 200)
        access.assign(nurse, 'GYNC', self.ha, 'back')

    def test_head_is_picked_from_the_departments_staff(self):
        self.create()
        d = Department.objects.get(code='GYNC')
        outsider = mk('outsider', RoleType.DOCTOR)
        r = self.c.post(ADMIN, {'action': 'update', 'id': str(d.id), 'head_id': str(outsider.id)}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('Post them to the department first', r.json()['error'])
        # created and posted in one step from Staff & logins
        r = self.c.post('/api/v1/organization/staff', {'firstName': 'Rudra', 'lastName': 'Rao', 'email': 'rudra@t.test',
                                                       'role': 'DOCTOR', 'licenseNumber': 'GY-1', 'department': 'GYNC'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        rudra = User.objects.get(email='rudra@t.test')
        self.assertTrue(StaffDepartmentAssignment.objects.filter(user=rudra, department=d, is_active=True).exists())
        from apps.hr.models import WorkerRecord
        self.assertEqual(WorkerRecord.objects.get(user=rudra).primary_department_id, d.id)   # HR sees the posting, not OPD
        r = self.c.post(ADMIN, {'action': 'update', 'id': str(d.id), 'head_id': str(rudra.id)}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        row = next(x for x in self.c.get(ADMIN).json()['departments'] if x['code'] == 'GYNC')
        self.assertEqual((row['head'], row['head_id'], row['head_linked']), ('Rudra Rao', str(rudra.id), True))
        self.assertIn('Rudra Rao', [p['name'] for p in row['people']])
        self.assertTrue(AuditLog.objects.filter(action='DEPARTMENT_HEAD_SET').exists())
        # their posting ends: the department has no head
        access.end(rudra, 'GYNC', self.ha, 'left the department')
        d.refresh_from_db()
        self.assertEqual((d.head_user_id, d.head_of_department), (None, None))

    def test_an_old_typed_head_shows_as_not_linked(self):
        self.create()
        Department.objects.filter(code='GYNC').update(head_of_department='Dr. Old Name')
        row = next(x for x in self.c.get(ADMIN).json()['departments'] if x['code'] == 'GYNC')
        self.assertEqual((row['head'], row['head_linked']), ('Dr. Old Name', False))
