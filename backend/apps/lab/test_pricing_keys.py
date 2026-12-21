"""D7 (12 Dec 2026): Lab price lists and price drafts are keyed by test code, so two tests with the same name (e.g. two
CBC panels) each keep their own price instead of one hiding the other."""
import datetime
from decimal import Decimal

from django.test import TestCase

from apps.billing.models import TariffChangeRequest, TariffChangeStatus, TariffMaster
from apps.lab.admin_views import build_state, pricing_snapshot
from apps.lab.models import LabPriceDraft, LabTest


class PricingKeysTests(TestCase):
    def setUp(self):
        self.a = LabTest.objects.create(test_code='CBC01', name='CBC')
        self.b = LabTest.objects.create(test_code='CBC02', name='CBC')
        TariffMaster.objects.update_or_create(code='CBC01', defaults={'name': 'CBC', 'department': 'LAB', 'base_price': Decimal('300')})
        TariffMaster.objects.update_or_create(code='CBC02', defaults={'name': 'CBC', 'department': 'LAB', 'base_price': Decimal('350')})

    def test_two_tests_same_name_two_entries(self):
        tariffs = pricing_snapshot()['tariffs']
        self.assertEqual(set(tariffs), {'CBC01', 'CBC02'})
        self.assertEqual((tariffs['CBC01']['basePrice'], tariffs['CBC02']['basePrice']), (300.0, 350.0))
        self.assertEqual((tariffs['CBC01']['testName'], tariffs['CBC02']['code']), ('CBC', 'CBC02'))

    def test_pending_changes_keyed_by_code(self):
        for n, (code, price) in enumerate((('CBC01', '320'), ('CBC02', '380'))):
            TariffChangeRequest.objects.create(request_number=f'TCR-K-{n}', service_code=code, service_name='CBC', department='LAB',
                                               current_price=Decimal('300'), proposed_price=Decimal(price),
                                               effective_from=datetime.date(2027, 1, 1), justification='x',
                                               status=TariffChangeStatus.PENDING)
        pending = pricing_snapshot()['pending']
        self.assertEqual({k: v['proposedPrice'] for k, v in pending.items()}, {'CBC01': 320.0, 'CBC02': 380.0})

    def test_drafts_keyed_by_code(self):
        for t, price in ((self.a, '310'), (self.b, '360')):
            LabPriceDraft.objects.create(test=t, base_price=Decimal(price), tpa_price=Decimal('200'),
                                         effective_date=datetime.date(2027, 1, 1))
        drafts = build_state()['priceDrafts']
        self.assertEqual({k: (v['testName'], v['basePrice']) for k, v in drafts.items()},
                         {'CBC01': ('CBC', 310.0), 'CBC02': ('CBC', 360.0)})
