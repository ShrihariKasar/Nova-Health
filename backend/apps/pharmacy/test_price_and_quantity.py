"""Security fixes AUD-10 and AUD-11: medicine prices change only on the pricing screen (admin, audited), and a sale
line can never have a quantity below 1."""
from decimal import Decimal

from rest_framework.test import APITestCase

from apps.accounts.models import RoleType, User

from .models import PharmacyMedicine
from .services import PharmacyOPDDispensingService


class PriceAndQuantityTests(APITestCase):
    def setUp(self):
        self.pharmacist = User.objects.create_user(username='aud10_ph', password='x', role=RoleType.PHARMACIST)
        self.medicine = PharmacyMedicine.objects.create(item_code='MED-AUD10', name='Audit tablet', unit_price=Decimal('40.00'),
                                                        cost_price=Decimal('25.00'))
        self.client.force_authenticate(self.pharmacist)

    def test_edit_cannot_change_prices(self):
        for method in ('patch', 'put'):
            body = {'unit_price': '1.00', 'cost_price': '0.00'}
            if method == 'put':
                body.update({'item_code': 'MED-AUD10', 'name': 'Audit tablet'})
            getattr(self.client, method)(f'/api/v1/pharmacy/medicines/{self.medicine.id}/', body, format='json')
            self.medicine.refresh_from_db()
            self.assertEqual((self.medicine.unit_price, self.medicine.cost_price), (Decimal('40.00'), Decimal('25.00')), method)

    def test_edit_still_changes_other_details(self):
        r = self.client.patch(f'/api/v1/pharmacy/medicines/{self.medicine.id}/', {'name': 'Audit tablet 500'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.medicine.refresh_from_db()
        self.assertEqual(self.medicine.name, 'Audit tablet 500')

    def test_create_still_sets_prices(self):
        r = self.client.post('/api/v1/pharmacy/medicines/', {'item_code': 'MED-AUD10-NEW', 'name': 'New tablet',
                                                            'unit_price': '12.50', 'cost_price': '8.00'}, format='json')
        self.assertIn(r.status_code, (200, 201), r.content)
        m = PharmacyMedicine.objects.get(item_code='MED-AUD10-NEW')
        self.assertEqual((m.unit_price, m.cost_price), (Decimal('12.50'), Decimal('8.00')))

    def test_otc_refuses_zero_or_negative_quantity(self):
        for qty in (-9, 0):
            with self.assertRaisesMessage(ValueError, 'Enter a quantity of 1 or more.'):
                PharmacyOPDDispensingService.create_otc_sale(self.pharmacist, {'items': [
                    {'medicine_id': str(self.medicine.id), 'quantity': 10},
                    {'medicine_id': str(self.medicine.id), 'quantity': qty}]})
