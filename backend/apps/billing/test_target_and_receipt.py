"""Step 3 Billing (9 Dec 2026).
BL3: the daily revenue target is the hospital's own (a billing policy rule the Billing Admin sets), not 15,50,000 fixed
in code for every hospital. Until it is set (0) or while the rule is off, there is no target: 0 and 0%.
BL4: a receipt's QR text carries this hospital's code, not NORTH_HOSPITAL; a bill with no counter prints no made-up
counter."""
from decimal import Decimal

from rest_framework.test import APITestCase

from apps.accounts.models import RoleType, User
from apps.billing.models import BillingPolicyRule, Invoice
from apps.billing.services import BillingCoreService
from apps.patients.models import Patient

OVERVIEW = '/api/v1/billing/admin/overview/'
RULE = 'RULE_DAILY_REVENUE_TARGET'


class DailyTargetTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username='bl3-admin', email='bl3@h.test', password='x', role=RoleType.BILLING_ADMIN)
        self.client.force_authenticate(self.admin)

    def overview(self):
        r = self.client.get(OVERVIEW)
        self.assertEqual(r.status_code, 200, r.content)
        return r.json()

    def set_rule(self, **data):
        r = self.client.put(f'/api/v1/billing/admin/policies/{RULE}/', data, format='json')
        self.assertEqual(r.status_code, 200, r.content)

    def test_no_target_until_the_hospital_sets_one(self):
        d = self.overview()
        self.assertEqual((d['daily_budget'], d['budget_achievement_pct'], d['mtd_budget'], d['mtd_achievement_pct']), (0.0, 0.0, 0.0, 0.0))
        self.assertTrue(all(t['budget'] == 0.0 for t in d['trend_30_days']))
        rule = BillingPolicyRule.objects.get(rule_code=RULE)
        self.assertEqual(rule.parameter_value, {'daily_target': 0.0})

    def test_the_target_set_in_policies_is_used(self):
        self.overview()
        self.set_rule(parameter_value={'daily_target': 25000})
        d = self.overview()
        self.assertEqual(d['daily_budget'], 25000.0)
        self.assertEqual(d['trend_30_days'][-1]['budget'], 25000.0)
        self.assertGreater(d['mtd_budget'], 0.0)

    def test_a_rule_turned_off_means_no_target(self):
        self.overview()
        self.set_rule(parameter_value={'daily_target': 25000})
        self.set_rule(is_active=False)
        self.assertEqual(self.overview()['daily_budget'], 0.0)

    def test_a_bad_value_means_no_target(self):
        self.overview()
        for bad in ('abc', -500, None, ''):
            self.set_rule(parameter_value={'daily_target': bad})
            self.assertEqual(self.overview()['daily_budget'], 0.0, bad)


class ReceiptTextTests(APITestCase):
    def setUp(self):
        self.patient = Patient.objects.create(uhid='UHID-BL4', first_name='Mira', last_name='K', date_of_birth='1990-01-01', gender='FEMALE', phone_number='9')
        self.invoice = Invoice.objects.create(invoice_number='INV-BL4-1', date='2026-12-09', patient=self.patient, subtotal=Decimal('100'), total=Decimal('100'),
                                              balance=Decimal('100'))

    def test_qr_text_does_not_name_north(self):
        d = BillingCoreService.get_receipt_details(str(self.invoice.id))
        self.assertFalse(d['verification_qr'].startswith('NORTH_HOSPITAL|'), d['verification_qr'])
        self.assertIn('|INV-BL4-1|UHID-BL4|', d['verification_qr'])
        receipt = BillingCoreService.generate_billing_receipt(self.invoice)
        self.assertFalse(receipt.qr_verification_token.startswith('NORTH_HOSPITAL|'), receipt.qr_verification_token)

    def test_a_bill_with_no_counter_prints_no_counter(self):
        d = BillingCoreService.get_receipt_details(str(self.invoice.id))
        self.assertEqual((d['cashier']['counter_code'], d['cashier']['counter_name']), ('', ''))
