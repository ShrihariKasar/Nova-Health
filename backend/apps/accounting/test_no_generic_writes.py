"""Security fix AUD-06: accounts approval records change only through their own actions (create, decision, execute,
post ...), never by a generic edit or delete that would skip maker-checker and approval limits."""
import uuid
from decimal import Decimal

from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User

from .models import Refund

ROUTES = ['journals', 'vendor-bills', 'reconciliation/matches', 'receivables', 'write-offs', 'expense-requests',
          'gst/batches', 'refunds', 'consultant-batches']


class NoGenericWritesTests(TestCase):
    def setUp(self):
        self.exec_user = User.objects.create_user(username='aud06_exec', password='x', role=RoleType.ACCOUNTS_EXECUTIVE)
        self.other = User.objects.create_user(username='aud06_other', password='x', role=RoleType.ACCOUNTS_MANAGER)
        self.client = APIClient()
        self.client.force_authenticate(self.exec_user)

    def test_generic_edit_and_delete_refused(self):
        refund = Refund.objects.create(reference_no='RF-AUD06', source_bill_no='INV-1', amount=Decimal('100.00'))
        for route in ROUTES:
            target = str(refund.id) if route == 'refunds' else str(uuid.uuid4())
            for method in ('patch', 'put', 'delete'):
                r = getattr(self.client, method)(f'/api/v1/accounts/{route}/{target}/', {'status': 'approved'}, format='json')
                self.assertEqual(r.status_code, 405, f'{method.upper()} {route}: {r.status_code}')
        refund.refresh_from_db()
        self.assertNotEqual(refund.status, 'approved')
        self.assertTrue(Refund.objects.filter(id=refund.id).exists())

    def test_create_cannot_set_approval_fields(self):
        r = self.client.post('/api/v1/accounts/refunds/', {
            'reference_no': 'RF-AUD06-2', 'source_bill_no': 'INV-2', 'amount': '250.00',
            'status': 'approved', 'approved_by': str(self.other.id), 'maker': str(self.other.id)}, format='json')
        self.assertIn(r.status_code, (200, 201), r.content)
        refund = Refund.objects.get(reference_no='RF-AUD06-2')
        self.assertNotEqual(refund.status, 'approved')
        self.assertIsNone(refund.approved_by_id)
        self.assertEqual(refund.maker_id, self.exec_user.id)

    def test_payment_priority_still_works(self):
        # the app's "payment priority" button is the bill's own action, not a generic edit (plan Review Focus 4)
        from .tests import _f24_bill
        bill = _f24_bill('AUD06-PRIO', '1200.00', self.exec_user)
        manager = APIClient()
        manager.force_authenticate(self.other)
        r = manager.post(f'/api/v1/accounts/vendor-bills/{bill.id}/payment-priority/', {'priority': 'High'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
