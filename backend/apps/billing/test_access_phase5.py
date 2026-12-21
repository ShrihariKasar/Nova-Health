"""Phase 5 access review (5 Nov 2026): a priced charge without a department order, and cancelling a pending charge by
reference, are Billing's steps only. Before, any staff login (a ward nurse) could create a charge at a price it chose or
cancel another department's charge."""
from decimal import Decimal

from rest_framework.test import APITestCase

from apps.accounts.models import RoleType, User
from apps.billing.models import BillableChargeItem
from apps.patients.models import Patient


class BillingWritesAreBillingsTests(APITestCase):
    def setUp(self):
        self.nurse = User.objects.create_user(username='n5', email='n5@h.test', password='x', role=RoleType.NURSE)
        self.cashier = User.objects.create_user(username='c5', email='c5@h.test', password='x', role=RoleType.CASHIER)
        self.patient = Patient.objects.create(uhid='NH-P5-1', first_name='Asha', last_name='K', date_of_birth='1990-01-01', gender='FEMALE', phone_number='1')
        self.charge = BillableChargeItem.objects.create(patient=self.patient, department='LAB', service_code='LAB-X', service_name='Test',
                                                        unit_price=Decimal('300'), quantity=1, total_amount=Decimal('300'),
                                                        source_reference_id='LAB-REF-1', status='PENDING')

    def test_a_nurse_cannot_price_a_charge_or_cancel_one(self):
        self.client.force_authenticate(self.nurse)
        r = self.client.post('/api/v1/billing/charges/emit/', {'department': 'WARD', 'patient_id': str(self.patient.id), 'encounter_id': 'X-1',
                                                               'items': [{'service_code': 'ANY', 'unit_price': '1'}]}, format='json')
        self.assertEqual(r.status_code, 403)
        r = self.client.post('/api/v1/billing/charges/cancel-event/', {'source_reference_id': 'LAB-REF-1', 'department': 'LAB',
                                                                       'reason': 'not needed'}, format='json')
        self.assertEqual(r.status_code, 403)
        self.charge.refresh_from_db()
        self.assertEqual(self.charge.status, 'PENDING')

    def test_billing_still_cancels(self):
        self.client.force_authenticate(self.cashier)
        r = self.client.post('/api/v1/billing/charges/cancel-event/', {'source_reference_id': 'LAB-REF-1', 'department': 'LAB',
                                                                       'reason': 'Duplicate order'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.charge.refresh_from_db()
        self.assertEqual(self.charge.status, 'CANCELLED')
