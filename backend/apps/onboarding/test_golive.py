"""Client onboarding Phase 5: the go-live checklist counts real masters; Go live waits until everything required is done."""
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.onboarding import checklist, setup
from apps.onboarding.models import HospitalSetup


@override_settings(HMS_INSTANCE='client')
class GoLiveTests(TestCase):
    def setUp(self):
        setup.create_hospital({'hospitalName': 'Sunrise Hospital', 'adminEmail': 'admin@sunrise.example', 'plan': 'CLINIC'}, via='command')
        self.admin = User.objects.get()
        self.c = APIClient()
        self.c.force_authenticate(self.admin)

    def test_the_checklist_covers_only_switched_on_modules_with_counts(self):
        d = self.c.get('/api/v1/onboarding/golive/').json()
        mods = [g['module'] for g in d['groups']]
        self.assertIn('LAB', mods)
        self.assertNotIn('RADIOLOGY', mods)          # not in the Clinic plan
        self.assertNotIn('OT', mods)
        self.assertFalse(d['ready'])
        self.assertFalse(d['live'])
        line = next(r for g in d['groups'] for r in g['lines'] if r['key'] == 'BILLING.tariffs')
        self.assertEqual((line['count'], line['done'], line['who']), (0, False, 'Billing Manager'))

    def test_go_live_is_refused_until_ready_and_then_recorded(self):
        r = self.c.post('/api/v1/onboarding/golive/')
        self.assertEqual(r.status_code, 400)
        self.assertIn('your own setup', r.json()['error'])
        self.assertIsNone(HospitalSetup.objects.get().live_at)
        with self.settings():
            from unittest import mock
            with mock.patch.object(checklist, 'build', return_value={'groups': [], 'requiredDone': 0, 'requiredTotal': 0, 'ready': True}):
                s = checklist.go_live(self.admin, mine_ready=True)
        self.assertIsNotNone(s.live_at)
        self.assertTrue(AuditLog.objects.filter(action='HOSPITAL_WENT_LIVE').exists())
        self.assertTrue(self.c.get('/api/v1/onboarding/instance/').json()['live'])
        with self.assertRaisesMessage(ValueError, 'already live'):
            checklist.go_live(self.admin, mine_ready=True)

    def test_missing_lines_are_named_when_refused(self):
        with self.assertRaisesMessage(ValueError, 'Billing: Price list'):
            checklist.go_live(self.admin, mine_ready=True)

    def test_ipd_prices_are_done_only_when_every_line_the_beds_use_is_decided(self):
        """14 Dec 2026: Billing prices (or marks not charged) every IPD line the hospital's beds use before go-live."""
        from decimal import Decimal
        from types import SimpleNamespace
        from apps.billing.models import TariffMaster
        from apps.organization.models import Bed
        TariffMaster.objects.filter(code__regex=r'^(BED-|NUR-CARE-|DOC-RND-)').delete()

        def line():
            g = checklist.build(SimpleNamespace(modules=['IPD']))['groups']
            return next(r for x in g for r in x['lines'] if r['key'] == 'IPD.prices')
        got = line()
        self.assertEqual((got['count'], got['done'], got['required'], got['who'], got['unit']),
                         (0, False, True, 'Billing Manager', 'still to decide'))       # no beds yet: not done
        Bed.objects.create(bed_number='GL-1', bed_type='STANDARD', daily_tariff=Decimal('0'))
        self.assertEqual((line()['count'], line()['done']), (3, False))                # bed, nursing, rounds
        for code, amount in (('BED-GEN-01', '2000'), ('NUR-CARE-GEN', '500')):
            TariffMaster.objects.create(code=code, name=code, department='IPD', base_price=Decimal(amount), is_active=True)
        self.assertEqual((line()['count'], line()['done']), (1, False))
        TariffMaster.objects.create(code='DOC-RND-DAILY', name='Rounds', department='IPD', base_price=Decimal('0'), is_active=True)
        self.assertEqual((line()['count'], line()['done']), (0, True))                 # not charged counts as decided

    def test_only_the_hospital_admin_sees_it(self):
        nurse = User.objects.create_user(username='n', email='n@x.test', password='x', role='NURSE')
        other = APIClient()
        other.force_authenticate(nurse)
        self.assertEqual(other.get('/api/v1/onboarding/golive/').status_code, 403)
        self.assertEqual(other.post('/api/v1/onboarding/golive/').status_code, 403)
