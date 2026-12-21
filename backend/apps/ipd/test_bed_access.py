"""Bed-management plan Phase 2 (decisions 10 Nov 2026): who runs which beds, and the Housekeeping department.
IPD Department Admin: every ward, assigns Ward Managers. Ward Manager: own wards only. Hospital Admin: no bed operations.
Housekeeping: its own department; its admin says where each staff member works."""
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.organization.models import Bed, Building, Department, Floor, HousekeepingAssignment, StaffDepartmentAssignment, Ward

from .models import WardManagerAssignment
from .testing import assign_ipd


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


def client(u):
    c = APIClient()
    c.force_authenticate(u)
    return c


class WardManagerTests(TestCase):
    def setUp(self):
        self.ha = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.ipd_admin = mk('ipdadmin', RoleType.DEPARTMENT_ADMIN)
        assign_ipd(self.ipd_admin)
        self.wm, self.wm2 = mk('wm', RoleType.WARD_MANAGER), mk('wm2', RoleType.WARD_MANAGER)
        self.nurse = mk('nurse', RoleType.NURSE)
        assign_ipd(self.nurse)
        f = Floor.objects.create(building=Building.objects.create(code='B1', name='Block One'), code='F1', level=1)
        self.w1 = Ward.objects.create(floor=f, code='W1', name='Ward One', planned_beds=2)
        self.w2 = Ward.objects.create(floor=f, code='W2', name='Ward Two', planned_beds=2)
        self.b1 = Bed.objects.create(bed_number='W1-B01', ward=self.w1)
        self.b2 = Bed.objects.create(bed_number='W2-B01', ward=self.w2)

    def assign(self, by, ward, user, **extra):
        return client(by).post('/api/v1/ipd/ward-managers', {'action': 'assign', 'ward_id': str(ward.id), 'user_id': str(user.id), **extra}, format='json')

    def status(self, by, bed):
        return client(by).post(f'/api/v1/ipd/bed-status/{bed.id}', {'action': 'maintenance-on', 'reason': 'Broken side rail'}, format='json').status_code

    def test_only_the_ipd_admin_assigns_ward_managers(self):
        self.assertEqual(self.assign(self.ha, self.w1, self.wm).status_code, 403)       # Hospital Admin builds, does not run
        self.assertEqual(self.assign(self.wm, self.w1, self.wm).status_code, 403)       # nor assigns themselves
        self.assertEqual(self.assign(self.ipd_admin, self.w1, self.nurse).status_code, 400)   # only Ward Managers
        r = self.assign(self.ipd_admin, self.w1, self.wm)
        self.assertEqual(r.status_code, 200, r.content)
        w1 = next(w for w in r.json()['wards'] if w['code'] == 'W1')
        self.assertEqual([m['email'] for m in w1['managers']], ['wm@t.test'])
        self.assertTrue(r.json()['canAssign'])
        self.assertEqual(self.assign(self.ipd_admin, self.w1, self.wm).status_code, 400)  # already
        self.assertTrue(AuditLog.objects.filter(action='WARD_MANAGER_ASSIGNED').exists())
        a = WardManagerAssignment.objects.get(ward=self.w1, user=self.wm)
        end = client(self.ipd_admin).post('/api/v1/ipd/ward-managers', {'action': 'end', 'assignment_id': str(a.id), 'reason': 'x'}, format='json')
        self.assertEqual(end.status_code, 400)                                            # reason needed
        end = client(self.ipd_admin).post('/api/v1/ipd/ward-managers', {'action': 'end', 'assignment_id': str(a.id), 'reason': 'Moved to ICU'}, format='json')
        self.assertEqual(end.status_code, 200)
        a.refresh_from_db()
        self.assertFalse(a.is_active)                                                    # ended, kept for the record
        self.assertTrue(AuditLog.objects.filter(action='WARD_MANAGER_UNASSIGNED').exists())
        # the ward manager sees the list (read) but cannot assign
        self.assertFalse(client(self.wm).get('/api/v1/ipd/ward-managers').json()['canAssign'])

    def test_a_ward_manager_runs_only_their_own_wards(self):
        self.assign(self.ipd_admin, self.w1, self.wm)
        self.assertEqual(self.status(self.wm, self.b1), 200)          # own ward
        self.assertEqual(self.status(self.wm, self.b2), 403)          # another ward
        self.assertEqual(self.status(self.wm2, self.b1), 403)         # an unassigned Ward Manager
        self.assertEqual(self.status(self.ipd_admin, self.b2), 200)   # IPD admin: every ward
        self.assertEqual(self.status(self.ha, self.b1), 403)          # Hospital Admin: never
        self.assertEqual(self.status(self.nurse, self.b1), 403)       # nurses ask the Ward Manager
        other_admin = mk('labadmin', RoleType.DEPARTMENT_ADMIN)       # a Department Admin of another department
        self.assertEqual(self.status(other_admin, self.b1), 403)
        self.assertEqual(client(self.wm).get('/api/v1/ipd/ward-managers').json()['myWards'], [str(self.w1.id)])


class HousekeepingTests(TestCase):
    def setUp(self):
        self.dept = Department.objects.get(code='HOUSEKEEPING')        # made by migration organization 0019
        self.ha = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.boss = mk('hkboss', RoleType.DEPARTMENT_ADMIN)
        StaffDepartmentAssignment.objects.create(user=self.boss, department=self.dept, assigned_by=self.ha)
        self.cleaner, self.cleaner2 = mk('cleaner', RoleType.HOUSEKEEPING), mk('cleaner2', RoleType.HOUSEKEEPING)
        f = Floor.objects.create(building=Building.objects.create(code='B1', name='Block One'), code='F1', level=1)
        self.ward = Ward.objects.create(floor=f, code='W1', name='Ward One')

    def post(self, by, **data):
        return client(by).post('/api/v1/organization/housekeeping', data, format='json')

    def test_the_housekeeping_admin_says_where_staff_work(self):
        self.assertEqual(self.dept.department_type, 'SUPPORT')
        self.assertEqual(self.post(self.ha, action='assign', user_id=str(self.cleaner.id), area='IPD').status_code, 403)
        self.assertEqual(self.post(self.cleaner, action='assign', user_id=str(self.cleaner.id), area='IPD').status_code, 403)
        self.assertEqual(self.post(self.boss, action='assign', user_id=str(self.boss.id), area='IPD').status_code, 400)        # not housekeeping
        self.assertEqual(self.post(self.boss, action='assign', user_id=str(self.cleaner.id), area='MOON').status_code, 400)
        self.assertEqual(self.post(self.boss, action='assign', user_id=str(self.cleaner.id), area='OT', ward_id=str(self.ward.id)).status_code, 400)
        r = self.post(self.boss, action='assign', user_id=str(self.cleaner.id), area='IPD', ward_id=str(self.ward.id))
        self.assertEqual(r.status_code, 200, r.content)
        self.post(self.boss, action='assign', user_id=str(self.cleaner2.id), area='OT')
        self.assertEqual(self.post(self.boss, action='assign', user_id=str(self.cleaner.id), area='IPD', ward_id=str(self.ward.id)).status_code, 400)
        mine = client(self.cleaner).get('/api/v1/organization/housekeeping').json()
        self.assertEqual([(a['area'], a['ward']) for a in mine['assignments']], [('IPD', 'W1 · Ward One')])   # only their own
        self.assertEqual(mine['staff'], [])
        a = HousekeepingAssignment.objects.get(user=self.cleaner)
        self.assertEqual(self.post(self.boss, action='end', assignment_id=str(a.id), reason='Moved to OT').status_code, 200)
        a.refresh_from_db()
        self.assertFalse(a.is_active)
        self.assertTrue(AuditLog.objects.filter(action='HOUSEKEEPING_UNASSIGNED').exists())
        nurse = mk('nurse', RoleType.NURSE)
        self.assertEqual(client(nurse).get('/api/v1/organization/housekeeping').status_code, 403)

    def test_housekeeping_logins_land_on_their_workspace(self):
        from apps.organization.home import ROLE_ROUTE
        from apps.organization.departments_admin import ROLE_HOME
        self.assertEqual((ROLE_ROUTE[RoleType.HOUSEKEEPING], ROLE_HOME[RoleType.HOUSEKEEPING]), ('/housekeeping', 'HOUSEKEEPING'))
