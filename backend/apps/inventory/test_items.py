"""Item master upkeep (12 Nov 2026): brand / manufacturer, merging duplicates, and dispensing a generic prescription."""
from datetime import date, timedelta
from io import StringIO

from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.inventory import items, stock
from apps.inventory.models import PharmacyBatch, PharmacyMedicine, PharmacyStockTransaction


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class ItemMasterTests(TestCase):
    def setUp(self):
        self.im, self.ph = mk('im', RoleType.INVENTORY_MANAGER), mk('ph', RoleType.PHARMACIST)

        def item(code, name, qty, **kw):
            m = PharmacyMedicine.objects.create(item_code=code, name=name, generic_name=kw.pop('generic', 'Paracetamol'),
                                                unit_price=2, cost_price=1, **kw)
            PharmacyBatch.objects.create(medicine=m, batch_number=f'{code}-1', manufacturing_date=date.today() - timedelta(days=9),
                                         expiry_date=date.today() + timedelta(days=300), initial_quantity=qty,
                                         available_quantity=qty, cost_price=1, received_by=self.ph)
            return m
        self.keep = item('PCM650', 'Paracetamol 650 mg tablet', 300)
        self.dup = item('PCT', 'Paracetamol 650 mg tablet', 100)
        self.mor = item('MOR', 'Morphine 10 mg/ml ampoule', 5, generic='Morphine', is_narcotic=True, schedule='X')
        self.mor2 = item('MOR10', 'Morphine 10 mg/ml ampoule', 5, generic='Morphine', is_narcotic=True, schedule='X')
        call_command('inventory_open_balances', stdout=StringIO())

    def test_brand_and_manufacturer_are_edited_by_the_inventory_manager_only(self):
        with self.assertRaises(PermissionError):
            items.edit_item(self.ph, self.keep.id, {'brand': 'Dolo'})
        c = APIClient()
        c.force_authenticate(self.im)
        r = c.post(f'/api/v1/inventory/items/{self.keep.id}/edit', {'brand': 'Dolo 650', 'manufacturer': 'Micro Labs', 'strength': '650 mg'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.keep.refresh_from_db()
        self.assertEqual((self.keep.brand, self.keep.manufacturer, self.keep.strength), ('Dolo 650', 'Micro Labs', '650 mg'))
        self.assertTrue(AuditLog.objects.filter(action='ITEM_DETAILS_EDITED').exists())

    def test_merge_moves_stock_and_history_and_retires_the_duplicate(self):
        stock.take(self.dup.batches.get(), 10, 'SALE_OTC', user=self.ph, reference_type='TEST')
        listed = {i['code']: i for i in self._items()}
        self.assertTrue(listed['PCT']['possible_duplicate'])
        moved = items.merge_items(self.im, self.dup.id, self.keep.id, 'Same medicine entered twice at set-up')
        self.dup.refresh_from_db()
        self.assertEqual((self.dup.is_active, self.dup.merged_into_id), (False, self.keep.id))
        self.assertEqual(self.keep.batches.count(), 2)
        self.assertEqual(PharmacyStockTransaction.all_movements.filter(medicine=self.dup).count(), 0)
        self.assertEqual(sum(b.available_quantity for b in self.keep.batches.all()), 390)
        self.assertIn('pharmacy_batches', moved)
        self.assertEqual(stock.check_balances(), [])                       # the ledger still agrees
        self.assertTrue(AuditLog.objects.filter(action='ITEM_MERGED').exists())
        with self.assertRaisesMessage(ValueError, 'already merged'):
            items.merge_items(self.im, self.dup.id, self.keep.id, 'Same medicine entered twice at set-up')

    def test_merge_refusals(self):
        with self.assertRaises(PermissionError):
            items.merge_items(self.ph, self.dup.id, self.keep.id, 'Same medicine entered twice')
        with self.assertRaisesMessage(ValueError, 'at least 10'):
            items.merge_items(self.im, self.dup.id, self.keep.id, 'dup')
        with self.assertRaisesMessage(ValueError, 'Controlled drugs'):
            items.merge_items(self.im, self.mor2.id, self.mor.id, 'Same medicine entered twice')
        other = PharmacyMedicine.objects.create(item_code='AMX', name='Amoxicillin 500 mg', generic_name='Amoxicillin', unit_price=1, cost_price=1)
        with self.assertRaisesMessage(ValueError, 'same medicine'):
            items.merge_items(self.im, other.id, self.keep.id, 'Same medicine entered twice')

    def test_a_generic_line_is_dispensed_from_the_brand_with_most_stock(self):
        from apps.pharmacy.services import PharmacyClinicalHandoffService as H
        self.assertEqual(H.brand_for_generic('paracetamol').id, self.keep.id)          # 300 > 100
        # a known name is never added again, and a merged one leads to the item kept
        items.merge_items(self.im, self.dup.id, self.keep.id, 'Same medicine entered twice at set-up')
        self.assertEqual(H.match_formulary_medicine('Paracetamol 650 mg tablet').id, self.keep.id)

    def test_a_prescription_by_generic_name_reaches_the_pharmacy_as_a_brand_in_stock(self):
        from apps.clinical.models import Prescription, PrescriptionItem
        from apps.patients.models import Patient
        from apps.pharmacy.services import PharmacyClinicalHandoffService as H
        p = Patient.objects.create(uhid='U-RX1', first_name='Nana', last_name='S', date_of_birth='1990-01-01', gender='FEMALE', phone_number='1')
        rx = Prescription.objects.create(patient=p, prescription_number='RX-T-1')
        PrescriptionItem.objects.create(prescription=rx, medication_name='Paracetamol 650 mg tablet', generic_name='Paracetamol',
                                        dosage='1', frequency='1-0-1', duration_days=3, by_generic=True)
        line = H.create_dispense_order_from_prescription(rx).items.get()
        self.assertEqual(line.medicine_id, self.keep.id)                                # the brand with most stock
        self.assertTrue(line.dosage_instruction.startswith('By generic name'))

    def _items(self):
        c = APIClient()
        c.force_authenticate(self.im)
        return c.get('/api/v1/inventory/items').json()


class NewItemTests(TestCase):
    """13 Nov 2026: the Inventory Manager adds a new medicine (no stock); duplicates and controlled drugs are refused."""
    def setUp(self):
        self.im, self.ph = mk('im', RoleType.INVENTORY_MANAGER), mk('ph', RoleType.PHARMACIST)
        PharmacyMedicine.objects.create(item_code='PCM650', name='Paracetamol 650 mg tablet', generic_name='Paracetamol',
                                        strength='650 mg', category='TABLET', brand='Dolo', unit_price=2)
        self.c = APIClient()
        self.c.force_authenticate(self.im)
        self.body = {'name': 'Calpol 650 tablet', 'generic_name': 'Paracetamol', 'strength': '650 mg', 'category': 'TABLET',
                     'brand': 'Calpol', 'manufacturer': 'GSK', 'mrp': '2.10', 'schedule': 'H'}

    def test_a_new_brand_is_added_with_no_stock_and_audited(self):
        r = self.c.post('/api/v1/inventory/items', self.body, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        m = PharmacyMedicine.all_items.get(id=r.json()['id'])
        self.assertEqual((m.item_code, m.generic_name, m.brand, str(m.unit_price), m.is_narcotic, m.requires_prescription),
                         ('MED-N0001', 'Paracetamol', 'Calpol', '2.10', False, True))
        self.assertFalse(PharmacyBatch.all_batches.filter(medicine=m).exists())
        self.assertTrue(AuditLog.objects.filter(action='ITEM_CREATED', entity_id=str(m.id)).exists())

    def test_form_and_schedule_are_never_assumed(self):
        """10 Dec 2026 (gap §30.8 I3): the form and the legal schedule are chosen by staff, never filled in."""
        for missing in ('category', 'schedule'):
            for body in ({k: v for k, v in self.body.items() if k != missing}, {**self.body, missing: ''}):
                r = self.c.post('/api/v1/inventory/items', body, format='json')
                self.assertEqual(r.status_code, 400, body)
        self.assertFalse(PharmacyMedicine.all_items.filter(name='Calpol 650 tablet').exists())
        r = self.c.post('/api/v1/inventory/items', {**self.body, 'schedule': 'OTC'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)

    def test_use_is_recorded_only_at_a_store_staff_named(self):
        """10 Dec 2026 (gap §30.8): no store sent is refused, never assumed to be the lab store."""
        m = PharmacyMedicine.objects.get(item_code='PCM650')
        r = self.c.post('/api/v1/inventory/use', {'item_id': str(m.id), 'quantity': 1, 'reason': 'Used on ward'}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('choose the store', r.content.decode().lower())

    def test_setting_notes_name_no_future_phase(self):
        """10 Dec 2026 (gap §30.8 I8): the settings page no longer says built parts come in a later phase."""
        from apps.inventory.models import InventorySetting
        notes = list(InventorySetting.objects.values_list('description', flat=True))
        self.assertTrue(notes)
        self.assertFalse([n for n in notes if 'phase' in n.lower()], notes)

    def test_duplicates_controlled_drugs_and_other_roles_are_refused(self):
        same_brand = {**self.body, 'name': 'Dolo 650', 'brand': 'Dolo'}
        same_name = {**self.body, 'name': 'paracetamol 650 MG tablet'}
        before = PharmacyMedicine.all_items.count()
        for body in (same_brand, same_name, {**self.body, 'schedule': 'X'}, {**self.body, 'controlled': True},
                     {**self.body, 'mrp': '0'}, {**self.body, 'generic_name': ''}):
            self.assertEqual(self.c.post('/api/v1/inventory/items', body, format='json').status_code, 400, body)
        ph = APIClient()
        ph.force_authenticate(self.ph)
        self.assertEqual(ph.post('/api/v1/inventory/items', self.body, format='json').status_code, 403)
        self.assertEqual(PharmacyMedicine.all_items.count(), before)
