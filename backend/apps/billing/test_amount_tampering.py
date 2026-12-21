"""Security fixes AUD-07, AUD-08, AUD-09: invoices, department charges and the inpatient running bill use amounts the
server works out, not totals, prices, advances or negative lines sent by the browser."""
from decimal import Decimal

from rest_framework.test import APITestCase

from apps.accounts.models import RoleType, User
from apps.billing.models import BillableChargeItem, BillingCounter, Invoice
from apps.ipd.models import InpatientAdmission
from apps.patients.models import Patient


class AmountTamperingTests(APITestCase):
    def setUp(self):
        from apps.billing.services import CounterShiftControlService
        self.cashier = User.objects.create_user(username='aud07_cash', password='x', role=RoleType.CASHIER)
        self.patient = Patient.objects.create(first_name='Asha', last_name='Tamper', gender='FEMALE', date_of_birth='1990-01-01',
                                              uhid='NH-AUD07-1', phone_number='9000007001')
        BillingCounter.objects.get_or_create(code='COUNTER-AUD', defaults={'name': 'Audit desk'})
        CounterShiftControlService.open_shift(self.cashier, 'COUNTER-AUD', Decimal('1000.00'))
        self.client.force_authenticate(self.cashier)

    def _charge(self, price='500.00'):
        return BillableChargeItem.objects.create(patient=self.patient, department='OPD', service_code='OPD-X', service_name='Consult',
                                                 unit_price=Decimal(price), quantity=1, total_amount=Decimal(price), status='PENDING')

    # AUD-07 -----------------------------------------------------------------------------------------------------
    def test_invoice_needs_charges(self):
        before = Invoice.objects.count()
        r = self.client.post('/api/v1/billing/invoices/', {'patientId': str(self.patient.id), 'subtotal': 5000, 'discount': 5000,
                                                         'total': 0, 'paid': 0, 'items': [{'unit_price': 5000}]}, format='json')
        self.assertEqual(r.status_code, 400, r.content)
        self.assertIn("Create the invoice from the patient's charges.", r.json()['error'])
        self.assertEqual(Invoice.objects.count(), before)

    def test_invoice_needs_a_patient(self):
        r = self.client.post('/api/v1/billing/invoices/', {'charge_ids': [str(self._charge().id)]}, format='json')
        self.assertEqual(r.status_code, 400, r.content)

    def test_advance_comes_from_deposits_not_the_browser(self):
        c = self._charge('500.00')
        r = self.client.post('/api/v1/billing/invoices/', {'patientId': str(self.patient.id), 'charge_ids': [str(c.id)],
                                                         'advanceDeducted': '500.00'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        inv = Invoice.objects.get(id=r.json()['id'])
        self.assertNotEqual(inv.status, 'PAID')
        self.assertEqual(inv.advance_deducted, Decimal('0.00'))
        self.assertEqual(inv.total, Decimal('500.00'))

    def test_invoice_from_charges_still_works(self):
        c = self._charge('300.00')
        r = self.client.post('/api/v1/billing/invoices/', {'patientId': str(self.patient.id), 'charge_ids': [str(c.id)]}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(Invoice.objects.get(id=r.json()['id']).total, Decimal('300.00'))

    # AUD-08 -----------------------------------------------------------------------------------------------------
    def _emit(self, **item):
        body = {'patient_id': str(self.patient.id), 'department': item.pop('department', 'MISC'), 'encounter_id': 'ANY-REF-1',
                'items': [{'service_code': 'X-1', 'service_name': 'X', 'unit_price': '100', 'quantity': 1, **item}]}
        return self.client.post('/api/v1/billing/charges/emit/', body, format='json')

    def test_emit_refuses_unknown_department(self):
        r = self._emit()
        self.assertEqual(r.status_code, 400, r.content)
        self.assertFalse(BillableChargeItem.objects.filter(source_reference_id='ANY-REF-1').exists())

    def test_emit_refuses_zero_or_negative_and_charge_discounts(self):
        from apps.ipd.models import InpatientAdmission as Adm
        adm = Adm.objects.create(admission_number='IPD-AUD08-1', patient=self.patient)
        for bad in ({'quantity': 0}, {'unit_price': '-1'}, {'unit_price': '0'}, {'discount_amount': '50'}):
            body = {'patient_id': str(self.patient.id), 'department': 'IPD', 'encounter_id': adm.admission_number,
                    'items': [{'service_code': f'X-{list(bad)[0]}', 'service_name': 'X', 'unit_price': '100', 'quantity': 1, **bad}]}
            r = self.client.post('/api/v1/billing/charges/emit/', body, format='json')
            self.assertEqual(r.status_code, 400, f'{bad}: {r.content}')
        self.assertFalse(BillableChargeItem.objects.filter(source_reference_id=adm.admission_number).exists())

    # AUD-09 -----------------------------------------------------------------------------------------------------
    def test_running_charge_must_be_positive(self):
        adm = InpatientAdmission.objects.create(admission_number='IPD-AUD09-1', patient=self.patient)
        for amount in ('-50000', '0'):
            r = self.client.post(f'/api/v1/billing/ipd/admissions/{adm.id}/ledger/add/', {'amount': amount, 'description': 'Credit'},
                                 format='json')
            self.assertEqual(r.status_code, 400, r.content)
            self.assertIn('Enter an amount above zero. Credits go through a refund or credit note.', r.json()['error'])
        self.assertFalse(adm.running_ledger.exists() if hasattr(adm, 'running_ledger') else False)

    def test_positive_running_charge_still_works(self):
        adm = InpatientAdmission.objects.create(admission_number='IPD-AUD09-2', patient=self.patient)
        r = self.client.post(f'/api/v1/billing/ipd/admissions/{adm.id}/ledger/add/',
                             {'item_type': 'PROCEDURE', 'description': 'Dressing', 'quantity': 2, 'unit_price': 150, 'amount': 300},
                             format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(Decimal(str(r.json()['amount'])), Decimal('300'))

    # AUD-08, cashier's own route (final review of Batch A) -----------------------------------------------------
    def _lab_order(self, n):
        from apps.lab.models import LabOrder, LabTest
        return LabOrder.objects.create(order_number=f'LAB-AUD08-{n}', patient=self.patient,
                                       test=LabTest.objects.create(test_code=f'AUD08-T{n}', name=f'Audit test {n}'))

    def test_charge_route_refuses_bad_amounts_and_discounts(self):
        cases = [{'quantity': -1}, {'quantity': 0}, {'unit_price': '-100'}, {'unit_price': '0'}, {'discount_amount': '50'}]
        for n, bad in enumerate(cases):
            order = self._lab_order(n)
            body = {'patient': str(self.patient.id), 'department': 'LAB', 'service_code': f'AUD08-T{n}', 'service_name': 'Test',
                    'unit_price': '200', 'quantity': 1, 'source_reference_id': str(order.id), **bad}
            r = self.client.post('/api/v1/billing/charges/', body, format='json')
            self.assertEqual(r.status_code, 400, f'{bad}: {r.content}')
            self.assertFalse(BillableChargeItem.objects.filter(source_reference_id=str(order.id)).exists())

    def test_charge_route_works_out_the_total_itself(self):
        order = self._lab_order(99)
        r = self.client.post('/api/v1/billing/charges/', {'patient': str(self.patient.id), 'department': 'LAB', 'service_code': 'AUD08-T99',
                                                         'service_name': 'Test', 'unit_price': '200', 'quantity': 2,
                                                         'total_amount': '1.00', 'source_reference_id': str(order.id)}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(BillableChargeItem.objects.get(source_reference_id=str(order.id)).total_amount, Decimal('400.00'))
