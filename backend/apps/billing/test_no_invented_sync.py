"""D8 (12 Dec 2026): the Billing Admin overview lists only integration links that are really set up. None are set up in
this product, so the list is empty: no made-up ONLINE status, sync times, latency or backlog."""
from django.test import TestCase

from apps.billing.services import BillingAdminGovernanceService


class NoInventedSyncTests(TestCase):
    def test_overview_has_no_made_up_links(self):
        d = BillingAdminGovernanceService.get_revenue_command_overview()
        self.assertEqual(d['sync_center'], [])
