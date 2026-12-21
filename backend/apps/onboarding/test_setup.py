"""Client onboarding Phase 3a: the owner sets a client hospital up from its name, the admin's email and the plan."""
import os
from io import StringIO
from unittest import mock

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.billing.models import BillingCounter, TariffMaster
from apps.inventory.models import InventoryLocation, OpeningCount, PharmacyMedicine
from apps.lab.models import LabStockItem
from apps.onboarding import modules, setup
from apps.organization.models import Department, HospitalProfile
from apps.patients.models import Patient

KEY = 'owner-key-for-tests-42'


def owner(**over):
    return {'hospitalName': 'Sunrise Multispeciality Hospital', 'adminEmail': 'Admin@Sunrise.Example', 'plan': 'clinic', 'extraModules': [], **over}


class ModuleCatalogueTests(TestCase):
    def test_a_plan_brings_the_always_included_modules_and_what_its_add_ons_need(self):
        on, added = modules.resolve('CLINIC')
        self.assertEqual(on, ['FRONT_DESK', 'OPD', 'BILLING', 'ACCOUNTS', 'HR', 'INVENTORY', 'PHARMACY', 'LAB'])
        self.assertEqual(added, [])
        on, added = modules.resolve('CLINIC', ['OT'])
        self.assertEqual((on[-2:], added), (['IPD', 'OT'], ['IPD']))
        self.assertEqual(modules.resolve('FULL')[0], modules.ORDER)
        for bad in (('NOPE', []), ('CLINIC', ['BILLING']), ('CLINIC', ['SPA'])):
            with self.assertRaises(ValueError):
                modules.resolve(*bad)


@override_settings(HMS_INSTANCE='client', HMS_MULTI_HOSPITAL=False)   # one hospital's own copy; the shared server is tested in apps.tenancy
class CreateHospitalTests(TestCase):
    def test_a_clinic_shell_with_only_its_departments_and_one_admin_login(self):
        self.assertTrue(TariffMaster.objects.filter(department='EMERGENCY', base_price__gt=0).exists())   # what migrations pre-fill
        r = setup.create_hospital(owner(), via='command')
        p = HospitalProfile.objects.get()
        s = p.setup
        self.assertEqual((p.name, p.currency, p.timezone, p.country, p.email, p.address, p.tax_id),
                         ('Sunrise Multispeciality Hospital', 'INR', 'Asia/Kolkata', 'India', '', '', ''))
        self.assertEqual((s.short_name, s.plan, s.purchase_mode, s.shifts, s.opd_days, s.logo_type, s.created_via),
                         ('Sunrise Multispeciality', 'CLINIC', 'simulated', setup.DEFAULT_SHIFTS, setup.DAYS[:6], '', 'command'))
        self.assertEqual(set(Department.objects.filter(is_active=True).values_list('code', flat=True)),
                         {'RECEPTION', 'OPD', 'BILLING', 'ACCOUNTS', 'HR', 'INVENTORY', 'PHARMACY', 'LAB'})
        self.assertEqual(set(Department.objects.filter(is_active=False).values_list('code', flat=True)), {'RADIOLOGY', 'IPD_WARD', 'HOUSEKEEPING', 'SURGERY'})
        self.assertEqual(set(InventoryLocation.objects.filter(is_active=True).values_list('code', flat=True)),
                         {'CS', 'TRANSIT', 'PH-STORE', 'PH-CTR1', 'PH-CTR2', 'PH-VAULT', 'LAB-STORE'})
        self.assertEqual(set(BillingCounter.objects.filter(is_active=True).values_list('code', flat=True)), {'BILL-01', 'PHARM-01', 'PHARM-02'})   # BILL-01: every hospital's main counter (Phase 7)
        self.assertFalse(TariffMaster.objects.filter(department='EMERGENCY').exclude(base_price=0, is_active=False).exists())
        self.assertFalse(LabStockItem.objects.exists() or OpeningCount.objects.exists() or PharmacyMedicine.all_items.exists())
        u = User.objects.get()
        self.assertEqual((u.email, u.username, u.role, u.first_name, u.must_change_password), ('admin@sunrise.example', 'admin', RoleType.HOSPITAL_ADMIN, '', True))
        self.assertTrue(u.check_password(r['admin']['oneTimePassword']))
        self.assertNotEqual(r['admin']['oneTimePassword'], 'Password123!')
        log = AuditLog.objects.get(action='HOSPITAL_ONBOARDED')
        self.assertEqual((log.details['plan'], log.details['admin']), ('CLINIC', 'admin@sunrise.example'))
        self.assertNotIn(r['admin']['oneTimePassword'], str(log.details))

    def test_extras_bring_what_they_need(self):
        r = setup.create_hospital(owner(extraModules=['ot', 'EMERGENCY']), via='command')
        self.assertEqual([m['key'] for m in r['addedForANeed']], ['IPD'])
        on = set(Department.objects.filter(is_active=True).values_list('code', flat=True))
        self.assertTrue({'SURGERY', 'IPD_WARD', 'HOUSEKEEPING', 'EMERGENCY'} <= on and 'RADIOLOGY' not in on)
        self.assertTrue(InventoryLocation.objects.get(code='OT-STORE').is_active and BillingCounter.objects.get(code='ED-COUNTER').is_active)
        self.assertFalse(InventoryLocation.objects.filter(code__in=setup.DEMO_ONLY_LOCATIONS, is_active=True).exists())

    def test_it_runs_once_and_never_on_the_demo_copy_or_over_patients(self):
        with override_settings(HMS_INSTANCE='demo'), self.assertRaises(setup.SetupError) as demo:
            setup.create_hospital(owner(), via='command')
        self.assertEqual(demo.exception.status, 409)
        p = Patient.objects.create(uhid='U-1', first_name='A', last_name='B', date_of_birth='1990-01-01', gender='FEMALE', phone_number='1')
        with self.assertRaises(setup.SetupError):
            setup.create_hospital(owner(), via='command')
        p.delete()
        setup.create_hospital(owner(), via='command')
        with self.assertRaises(setup.SetupError) as again:
            setup.create_hospital(owner(adminEmail='two@sunrise.example'), via='command')
        self.assertEqual((again.exception.status, HospitalProfile.objects.count(), User.objects.count()), (409, 1, 1))

    def test_every_problem_at_once_and_nothing_created(self):
        with self.assertRaises(setup.SetupError) as c:
            setup.create_hospital({'hospitalName': 'S', 'adminEmail': 'nope', 'plan': 'GOLD'}, via='command')
        self.assertEqual(set(c.exception.errors), {'hospitalName', 'adminEmail', 'plan'})
        self.assertFalse(HospitalProfile.objects.exists() or User.objects.exists())
        self.assertTrue(LabStockItem.objects.exists())


@override_settings(HMS_INSTANCE='client', HMS_MULTI_HOSPITAL=False)   # one hospital's own copy; the shared server is tested in apps.tenancy
class OwnerFormTests(TestCase):
    def setUp(self):
        self.c = APIClient()

    def post(self, **over):
        return self.c.post('/api/v1/onboarding/hospital/', {**owner(), **over}, format='json')

    @mock.patch.dict(os.environ, {'HMS_ONBOARDING_KEY': ''})
    def test_closed_without_an_owner_key_on_the_copy(self):
        self.assertFalse(self.c.get('/api/v1/onboarding/options/').json()['ownerFormOpen'])
        r = self.post(ownerKey='anything')
        self.assertEqual((r.status_code, list(r.json()['errors'])), (403, ['ownerKey']))
        self.assertFalse(HospitalProfile.objects.exists())

    def test_owner_key_then_the_admin_signs_in_and_must_change_the_password(self):
        with mock.patch.dict(os.environ, {'HMS_ONBOARDING_KEY': KEY}):
            self.assertTrue(self.c.get('/api/v1/onboarding/options/').json()['ownerFormOpen'])
            for key in ('', 'wrong'):
                self.assertEqual(self.post(ownerKey=key).status_code, 403)
            r = self.post(ownerKey=KEY)
            self.assertEqual(r.status_code, 201, r.content)
            password = r.json()['admin']['oneTimePassword']
            info = self.c.get('/api/v1/onboarding/instance/').json()
            self.assertEqual((info['onboarded'], info['hospital']['name']), (True, 'Sunrise Multispeciality Hospital'))
            s = self.c.post('/api/v1/auth/login/', {'emailOrUsername': 'admin@sunrise.example', 'password': password}, format='json').json()
            self.assertEqual((s['user']['mustChangePassword'], s['user']['homeRoute']), (True, '/admin'))
            self.assertEqual(self.post(ownerKey=KEY).status_code, 409)

    def test_wrong_owner_keys_are_limited(self):
        with mock.patch.dict(os.environ, {'HMS_ONBOARDING_KEY': KEY}):
            codes = [self.post(ownerKey='bad').status_code for _ in range(6)]
            self.assertEqual((codes[:4], codes[-1]), ([403] * 4, 429))
            self.assertEqual(self.post(ownerKey=KEY).status_code, 429)   # locked: even the right key waits


@override_settings(HMS_INSTANCE='client', HMS_MULTI_HOSPITAL=False)   # one hospital's own copy; the shared server is tested in apps.tenancy
class OnboardCommandTests(TestCase):
    def test_the_command_sets_up_and_refuses_a_second_time(self):
        out = StringIO()
        call_command('onboard_hospital', name='Sunrise Hospital', admin='admin@sunrise.example', plan='FULL', stdout=out)
        self.assertIn('Sunrise Hospital is set up (Full plan).', out.getvalue())
        self.assertIn('One-time password', out.getvalue())
        with self.assertRaises(CommandError):
            call_command('onboard_hospital', name='Again', admin='b@sunrise.example', plan='CLINIC', stdout=StringIO())
