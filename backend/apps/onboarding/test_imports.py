"""Phase 5b: bulk import (preview first, all-or-nothing) and starter lists without prices."""
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.inventory.models import PharmacyMedicine
from apps.lab.models import LabTest
from apps.onboarding import setup

URL = '/api/v1/onboarding/import/'


@override_settings(HMS_INSTANCE='client', SHOW_DEMO_LOGINS=False)
class ImportTests(TestCase):
    def setUp(self):
        setup.create_hospital({'hospitalName': 'Sunrise Hospital', 'adminEmail': 'admin@sunrise.example', 'plan': 'CLINIC'}, via='command')
        self.c = APIClient()
        self.c.force_authenticate(User.objects.get())

    def test_the_overview_and_template(self):
        kinds = {k['kind']: k for k in self.c.get(URL).json()['kinds']}
        self.assertTrue(kinds['LAB_TESTS']['moduleOn'])
        self.assertFalse(kinds['RADIOLOGY_STUDIES']['moduleOn'])        # not in the Clinic plan
        r = self.c.get(f'{URL}medicines/template/')
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.content.decode().startswith('code,name,generic_name'))

    def test_a_csv_is_previewed_with_errors_and_nothing_saved_until_clean(self):
        csv = 'code,name,schedule,form,mrp\nPARA500,Paracetamol 500 mg,OTC,tablet,2.10\nX1,,H,TABLET,\nAZI,Azithromycin,Q,TABLET,\nPARA500,Again,H,TABLET,\n'
        d = self.c.post(f'{URL}medicines/', {'csv': csv, 'dryRun': True}, format='json').json()
        self.assertEqual(d['summary'], {'NEW': 1, 'UPDATE': 0, 'UNCHANGED': 0, 'ERROR': 3})
        self.assertEqual([r['message'] for r in d['rows'] if r['action'] == 'ERROR'],
                         ['The name is empty.', 'Schedule must be H, H1, X, OTC or NA.', 'The same code appears twice in the file.'])
        r = self.c.post(f'{URL}medicines/', {'csv': csv, 'dryRun': False}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertEqual(PharmacyMedicine.objects.count(), 0)
        ok = self.c.post(f'{URL}medicines/', {'csv': csv.split('\nX1')[0] + '\n', 'dryRun': False}, format='json')
        self.assertEqual(ok.status_code, 200)
        m = PharmacyMedicine.objects.get(item_code='PARA500')
        self.assertEqual((str(m.unit_price), m.category, m.requires_prescription), ('2.10', 'TABLET', False))
        again = self.c.post(f'{URL}medicines/', {'csv': 'code,name,schedule,form,mrp\nPARA500,Paracetamol 500 mg,H,TABLET,2.10\n'}, format='json').json()
        self.assertEqual(again['summary']['UPDATE'], 1)
        self.assertTrue(AuditLog.objects.filter(action='MASTER_LIST_IMPORTED').exists())

    def test_a_missing_required_column_is_named(self):
        r = self.c.post(f'{URL}lab_tests/', {'csv': 'code,category\nCBC,Hematology\n'}, format='json')
        self.assertIn('missing: name', r.json()['error'])

    def test_the_starter_list_loads_without_prices_and_keeps_existing_rows(self):
        LabTest.objects.create(test_code='CBC', name='My own CBC', price=350)
        d = self.c.post(f'{URL}lab_tests/', {'starter': True, 'dryRun': False}, format='json').json()
        self.assertEqual(d['summary']['UNCHANGED'], 1)
        self.assertEqual(LabTest.objects.get(test_code='CBC').name, 'My own CBC')      # the hospital's own row is kept
        self.assertGreater(LabTest.objects.count(), 30)
        self.assertEqual(LabTest.objects.exclude(test_code='CBC').filter(price__gt=0).count(), 0)   # no prices

    def test_off_modules_and_other_roles_are_refused(self):
        self.assertEqual(self.c.post(f'{URL}radiology_studies/', {'starter': True}, format='json').status_code, 400)
        nurse = User.objects.create_user(username='n', email='n@x.test', password='x', role=RoleType.NURSE)
        o = APIClient()
        o.force_authenticate(nurse)
        self.assertEqual(o.post(f'{URL}lab_tests/', {'starter': True}, format='json').status_code, 403)
        self.assertEqual(o.get(URL).status_code, 403)
