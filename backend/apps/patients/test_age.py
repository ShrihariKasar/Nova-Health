"""D6 / D8 (12 Dec 2026): an age is shown only when it is real. A blank, unreadable, future or over-120 birth date
(an unidentified patient's placeholder 1900-01-01) gives no age, never "126 y"; the receipt no longer says 35 for all."""
from datetime import date, timedelta
from decimal import Decimal
from unittest import mock

from django.test import TestCase

from apps.billing.models import Invoice
from apps.billing.services import BillingCoreService
from apps.patients.age import age_from_dob
from apps.patients.models import Patient

TODAY = date(2026, 12, 11)


class AgeFromDobTests(TestCase):
    def test_impossible_or_missing_is_none(self):
        for dob in ('1900-01-01', '', None, 'abc', '2026-02-30', (TODAY + timedelta(days=1)).isoformat()):
            self.assertIsNone(age_from_dob(dob, today=TODAY), dob)

    def test_real_age(self):
        self.assertEqual(age_from_dob('1996-12-11', today=TODAY), 30)
        self.assertEqual(age_from_dob('1996-12-12', today=TODAY), 29)
        self.assertEqual(age_from_dob(date(1990, 6, 1), today=TODAY), 36)
        self.assertEqual(age_from_dob('2026-12-11', today=TODAY), 0)
        self.assertEqual(age_from_dob('1906-12-11', today=TODAY), 120)
        self.assertIsNone(age_from_dob('1905-12-10', today=TODAY))   # 121


class ReceiptAgeTests(TestCase):
    def _receipt(self, dob, n):
        p = Patient.objects.create(uhid=f'UHID-AGE-{n}', first_name='Age', last_name=str(n), date_of_birth=dob,
                                   gender='FEMALE', phone_number='9')
        inv = Invoice.objects.create(invoice_number=f'INV-AGE-{n}', date='2026-12-11', patient=p, subtotal=Decimal('10'),
                                     total=Decimal('10'), balance=Decimal('10'))
        with mock.patch('django.utils.timezone.localdate', return_value=TODAY):
            return BillingCoreService.get_receipt_details(str(inv.id))['patient']

    def test_receipt_age_from_birth_date(self):
        p = self._receipt('1990-06-01', 1)
        self.assertEqual(p['age'], 36)
        self.assertEqual(p['address'], '')

    def test_unidentified_patient_has_no_age(self):
        self.assertIsNone(self._receipt('1900-01-01', 2)['age'])
