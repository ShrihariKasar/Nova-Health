"""Billing tariff auto-sync signals are loaded and work (they were silently off from inventory phase 1 until 2026-10-29
because of a syntax error that apps.py swallowed)."""
from decimal import Decimal

from django.test import TestCase

from apps.billing.models import TariffMaster


class TariffAutoSyncTests(TestCase):
    def test_the_signals_module_loads(self):
        import apps.billing.signals as s
        self.assertTrue(callable(s.sync_pharmacy_medicine_tariff_signal))

    def test_medicine_price_follows_but_reagents_never_get_a_tariff(self):
        from apps.inventory.models import PharmacyMedicine
        m = PharmacyMedicine.objects.create(item_code='PCM-650', name='Paracetamol', strength='650 mg', unit_price=Decimal('2.50'), cost_price=1)
        t = TariffMaster.objects.get(code='PCM-650')
        self.assertEqual((t.department, t.base_price, t.name), ('PHARMACY', Decimal('2.50'), 'Paracetamol (650 mg)'))
        m.unit_price = Decimal('3.00')
        m.save()
        self.assertEqual(TariffMaster.objects.get(code='PCM-650').base_price, Decimal('3.00'))
        fields = {f.name for f in PharmacyMedicine._meta.get_fields()}
        if 'item_type' in fields:
            PharmacyMedicine.objects.create(item_code='RGT-1', name='CBC reagent', unit_price=Decimal('900'), cost_price=1, item_type='REAGENT')
            self.assertFalse(TariffMaster.objects.filter(code='RGT-1').exists())

    def test_lab_price_stays_with_billing_after_creation(self):
        from apps.lab.models import LabTest
        fields = {f.name for f in LabTest._meta.get_fields()}
        data = {'test_code': 'LT-HB', 'name': 'Haemoglobin', 'price': Decimal('150')}
        data.update({k: v for k, v in (('category', 'Haematology'), ('sample_type', 'Blood')) if k in fields})
        t = LabTest.objects.create(**data)
        self.assertEqual(TariffMaster.objects.get(code='LT-HB').base_price, Decimal('150.00'))
        t.price = Decimal('999')
        t.save()
        self.assertEqual(TariffMaster.objects.get(code='LT-HB').base_price, Decimal('150.00'))   # Billing is the price authority
