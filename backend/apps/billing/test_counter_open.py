"""Remaining work Task 4 (D2.4, 11 Dec 2026): a cashier opens only a counter the Billing Admin set up; opening a shift
never creates a counter."""
from rest_framework.test import APITestCase

from apps.accounts.models import RoleType, User
from apps.billing.models import BillingCounter, CounterShift

OPEN = '/api/v1/billing/shifts/open/'


class CounterOpenTests(APITestCase):
    def setUp(self):
        self.cashier = User.objects.create_user(username='cash-t4', password='x', role=RoleType.CASHIER)
        self.client.force_authenticate(self.cashier)

    def test_unknown_counter_refused(self):
        r = self.client.post(OPEN, {'counter_code': 'NEW-9', 'opening_float': 1000}, format='json')
        self.assertEqual(r.status_code, 400, r.content)
        self.assertIn('No counter NEW-9. Ask the Billing Admin to set it up.', r.json()['error'])
        self.assertFalse(BillingCounter.objects.filter(code='NEW-9').exists())
        self.assertFalse(CounterShift.objects.filter(cashier=self.cashier).exists())

    def test_existing_counter_opens(self):
        BillingCounter.objects.create(code='CNT-T4', name='Main', station_location='OPD_LOBBY', is_active=True)
        r = self.client.post(OPEN, {'counter_code': 'CNT-T4', 'opening_float': 1000}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
