"""Client onboarding Phase 3b: the Hospital Admin fills the setup page section by section; progress follows."""
import base64

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.onboarding import setup
from apps.onboarding.models import HospitalSetup
from apps.organization.models import Department

PNG = base64.b64encode(b'\x89PNG\r\n\x1a\n' + b'0' * 64).decode()
URL = '/api/v1/onboarding/setup/'


@override_settings(HMS_INSTANCE='client', HMS_MULTI_HOSPITAL=False)   # one hospital's own copy; the shared server is tested in apps.tenancy
class SetupPageTests(TestCase):
    def setUp(self):
        setup.create_hospital({'hospitalName': 'Sunrise Hospital', 'adminEmail': 'admin@sunrise.example', 'plan': 'CLINIC'}, via='command')
        self.admin = User.objects.get()
        self.c = APIClient()
        self.c.force_authenticate(self.admin)

    def save(self, section, body):
        return self.c.post(f'{URL}{section}/', body, format='json')

    def test_progress_starts_with_nothing_of_the_admins_part_done(self):
        p = self.c.get(URL).json()['progress']
        self.assertEqual((p['mineDone'], p['mineTotal'], p['ready']), (0, 5, False))
        self.assertEqual([d['code'] for d in p['departments']], ['RECEPTION', 'OPD', 'BILLING', 'ACCOUNTS', 'HR', 'INVENTORY', 'PHARMACY', 'LAB'])

    def test_each_section_saves_on_its_own_and_the_admins_part_completes(self):
        r = self.save('hospital', {'name': 'Sunrise Multispeciality Hospital', 'type': 'HOSPITAL', 'gstin': '27abcde1234f1z5', 'logo': f'data:image/png;base64,{PNG}'})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.json()['hospital']['name'], r.json()['hospital']['hasLogo'], r.json()['hospital']['gstin']), ('Sunrise Multispeciality Hospital', True, '27ABCDE1234F1Z5'))
        self.assertEqual(self.c.get('/api/v1/onboarding/instance/').json()['hospital']['name'], 'Sunrise Multispeciality Hospital')
        self.assertEqual(self.save('contact', {'address': '12 Lake Road', 'city': 'Pune', 'state': 'Maharashtra', 'phone': '020 4000 1000', 'email': 'info@sunrise.example'}).status_code, 200)
        self.assertEqual(self.save('campuses', {'campuses': [{'name': 'Main'}, {'name': 'City clinic'}]}).status_code, 200)
        self.assertFalse(self.c.get(URL).json()['progress']['mine'][2]['done'])   # campus counts buildings, not names
        from apps.organization.models import Building
        Building.objects.create(code='A', name='Main block')
        self.assertEqual(self.save('modules', {'plan': 'CLINIC', 'extraModules': []}).status_code, 200)
        self.assertEqual(self.save('shifts', {'shifts': setup.DEFAULT_SHIFTS, 'opd': setup.DEFAULT_OPD}).status_code, 200)
        r = self.save('profile', {'name': 'Asha Mehta', 'mobile': '98000 00000', 'designation': 'Administrator'})
        p = r.json()['progress']
        self.assertEqual((p['mineDone'], p['ready']), (5, True))
        self.admin.refresh_from_db()
        self.assertEqual((self.admin.first_name, self.admin.last_name, self.admin.phone_number), ('Asha', 'Mehta', '9800000000'))
        self.assertEqual(AuditLog.objects.filter(action='HOSPITAL_SETUP_SAVED').count(), 6)
        self.assertEqual([c['name'] for c in r.json()['campuses']], ['Main', 'City clinic'])

    def test_errors_come_back_by_field_and_nothing_is_saved(self):
        r = self.save('contact', {'address': 'x', 'city': '', 'state': 'Atlantis', 'phone': '1', 'email': 'nope', 'pin': '12'})
        self.assertEqual((r.status_code, set(r.json()['errors'])), (400, {'address', 'city', 'state', 'phone', 'email', 'pin'}))
        r = self.save('hospital', {'name': 'Sunrise', 'type': 'HOSPITAL', 'logo': 'data:image/gif;base64,AAAA'})
        self.assertEqual(list(r.json()['errors']), ['logo'])
        self.assertEqual(self.c.get(URL).json()['progress']['mineDone'], 0)

    def test_the_admin_adds_modules_but_cannot_switch_any_off(self):
        r = self.save('modules', {'plan': 'CLINIC', 'extraModules': ['OT']})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertTrue({'OT', 'IPD'} <= set(r.json()['modules']['on']))
        self.assertTrue(Department.objects.get(code='SURGERY').is_active)
        r = self.save('modules', {'plan': 'FULL'})
        self.assertEqual((r.status_code, r.json()['modules']['plan']), (200, 'FULL'))
        r = self.save('modules', {'plan': 'CLINIC'})                                  # would drop Radiology, Emergency …
        self.assertEqual((r.status_code, list(r.json()['errors'])), (400, ['plan']))
        self.assertEqual(HospitalSetup.objects.get().plan, 'FULL')

    def test_only_the_hospital_admin(self):
        nurse = User.objects.create_user(username='n', email='n@x.test', password='x', role=RoleType.NURSE)
        c = APIClient()
        c.force_authenticate(nurse)
        self.assertEqual(c.get(URL).status_code, 403)
        self.assertEqual(c.post(f'{URL}profile/', {'name': 'Nobody', 'mobile': '9800000000'}, format='json').status_code, 403)
        self.assertEqual(APIClient().get(URL).status_code, 401)
        self.assertEqual(self.save('nope', {}).status_code, 404)
