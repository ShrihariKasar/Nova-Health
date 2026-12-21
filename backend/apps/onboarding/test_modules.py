"""Client onboarding Phase 4: modules that are off stay off (routes, departments, roles); the Hospital Admin adds one."""
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.onboarding import setup
from apps.onboarding.models import HospitalSetup
from apps.organization.models import Department


@override_settings(HMS_INSTANCE='client', SHOW_DEMO_LOGINS=False, HMS_MULTI_HOSPITAL=False)   # one hospital's own copy; the shared server is tested in apps.tenancy
class ModuleGateTests(TestCase):
    def setUp(self):
        setup.create_hospital({'hospitalName': 'Sunrise Hospital', 'adminEmail': 'admin@sunrise.example', 'plan': 'CLINIC'}, via='command')
        self.admin = User.objects.get()
        self.c = APIClient()
        self.c.force_authenticate(self.admin)

    def test_an_off_modules_routes_say_not_in_your_plan_and_an_on_modules_do_not(self):
        r = self.c.get('/api/v1/radiology/orders/')
        self.assertEqual((r.status_code, r.json()['module'], r.json()['notInPlan']), (403, 'RADIOLOGY', True))
        self.assertEqual(self.c.get('/api/v1/emergency/visits/').status_code, 403)
        self.assertNotEqual(self.c.get('/api/v1/inventory/items').status_code, 403)       # Clinic has Central Inventory

    def test_the_admin_adds_a_module_with_what_it_needs_and_its_routes_open(self):
        mods = {m['key']: m for m in self.c.get('/api/v1/onboarding/modules/').json()['modules']}
        self.assertEqual((mods['OT']['on'], mods['LAB']['on']), (False, True))
        r = self.c.post('/api/v1/onboarding/modules/', {'key': 'OT'}, format='json')
        self.assertEqual((r.status_code, r.json()['added']), (200, ['IPD', 'OT']))
        self.assertTrue(Department.objects.get(code='SURGERY').is_active and Department.objects.get(code='IPD_WARD').is_active)
        from django.test import RequestFactory
        from apps.onboarding.gate import ModuleGateMiddleware
        gate = ModuleGateMiddleware(lambda request: 'reached the route')
        self.assertEqual(gate(RequestFactory().get('/api/v1/ipd/admissions/')), 'reached the route')           # IPD now on
        self.assertEqual(gate(RequestFactory().get('/api/v1/radiology/orders/')).status_code, 403)              # still off
        self.assertTrue(AuditLog.objects.filter(action='MODULE_ADDED', details__module='OT').exists())
        self.assertEqual(self.c.post('/api/v1/onboarding/modules/', {'key': 'OT'}, format='json').status_code, 400)   # already on
        self.assertEqual(self.c.post('/api/v1/onboarding/modules/', {'key': 'BILLING'}, format='json').status_code, 400)
        nurse = User.objects.create_user(username='n', email='n@x.test', password='x', role=RoleType.NURSE)
        other = APIClient()
        other.force_authenticate(nurse)
        self.assertEqual(other.post('/api/v1/onboarding/modules/', {'key': 'RADIOLOGY'}, format='json').status_code, 403)

    def test_an_off_modules_department_and_roles_cannot_be_used_by_hand(self):
        from apps.organization import departments_admin, staff_admin
        rad = Department.objects.get(code='RADIOLOGY')
        with self.assertRaisesMessage(ValueError, 'not in your plan'):
            departments_admin.set_active(self.admin, rad.id, True, 'opening radiology')
        with self.assertRaisesMessage(staff_admin.StaffError, 'not in your plan'):
            staff_admin.create({'firstName': 'Ravi', 'email': 'ravi@x.test', 'role': RoleType.RADIOLOGIST}, self.admin)
        made, temp = staff_admin.create({'firstName': 'Lata', 'email': 'lata@x.test', 'role': RoleType.LAB_TECH}, self.admin)   # Lab is on
        lata = User.objects.get(email='lata@x.test')
        self.assertEqual((lata.must_change_password, temp == 'Password123!', lata.check_password(temp)), (True, False, True))

    def test_the_demo_copy_is_never_gated(self):
        HospitalSetup.objects.update(modules=['FRONT_DESK'])
        with override_settings(HMS_INSTANCE='demo'):
            self.assertNotEqual(self.c.get('/api/v1/radiology/orders/').status_code, 403)
