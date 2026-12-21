"""Remaining work D9c (13 Dec 2026): a vendor bill entered by hand says what it is for. The category is chosen from the
list, never assumed ("pharmacy supplies" used to be filled in for every bill)."""
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType

from .models import VENDOR_BILL_CATEGORIES, VendorBill, VendorMirror

User = get_user_model()
URL = '/api/v1/accounts/vendor-bills/'


class VendorBillCategoryTests(TestCase):
    def setUp(self):
        self.c = APIClient()
        self.c.force_authenticate(User.objects.create_user(username='ae_cat', email='ae_cat@h.test', password='x',
                                                           role=RoleType.ACCOUNTS_EXECUTIVE))
        v = VendorMirror.objects.create(source_vendor_id='V-CAT', name='Real Supplier', payment_terms_days=30)
        self.body = {'vendor_id': str(v.id), 'invoice_no': 'INV-CAT-1', 'invoice_date': timezone.localdate().isoformat(),
                     'department_id': 'LAB', 'taxable_amount': '1000', 'cgst': '90', 'sgst': '90'}

    def test_the_list(self):
        self.assertEqual([k for k, _ in VENDOR_BILL_CATEGORIES],
                         ['pharmacy_supplies', 'medical_consumables', 'lab_supplies', 'equipment', 'maintenance',
                          'utilities', 'professional_services', 'other'])
        self.assertEqual(dict(VENDOR_BILL_CATEGORIES)['maintenance'], 'Repairs and maintenance')

    def test_missing_category_400(self):
        for body in (self.body, {**self.body, 'category': ''}, {**self.body, 'category': '  '}):
            r = self.c.post(URL, body, format='json')
            self.assertEqual(r.status_code, 400, r.content[:300])
            self.assertIn('Choose the bill category.', r.content.decode())
        self.assertFalse(VendorBill.objects.exists())

    def test_unknown_category_400(self):
        r = self.c.post(URL, {**self.body, 'category': 'snacks'}, format='json')
        self.assertEqual(r.status_code, 400, r.content[:300])
        self.assertIn('Choose the bill category.', r.content.decode())
        self.assertFalse(VendorBill.objects.exists())

    def test_valid_category_saved(self):
        r = self.c.post(URL, {**self.body, 'category': 'lab_supplies'}, format='json')
        self.assertEqual(r.status_code, 201, r.content[:300])
        self.assertEqual(VendorBill.objects.get().category, 'lab_supplies')
