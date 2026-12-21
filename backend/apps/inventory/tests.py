from decimal import Decimal
from io import StringIO

from django.utils import timezone

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.organization import access as org_access
from apps.organization.models import Department, StaffDepartmentAssignment

from . import access
from .models import InventoryLocation, InventoryProfile, InventoryProfileAssignment, InventorySetting, StockBalance


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.local', password='x', role=role)


class Phase1SetupTests(TestCase):
    """The set-up records the migration adds, and nothing more."""

    def test_department_and_locations(self):
        self.assertTrue(Department.objects.filter(code='INVENTORY', is_active=True).exists())
        locs = {l.code: l for l in InventoryLocation.objects.select_related('department')}
        self.assertEqual(set(locs), {'CS', 'PH-STORE', 'PH-VAULT', 'LAB-STORE', 'TRANSIT',  # + phase 2 destinations
                                     'PH-CTR1', 'PH-CTR2', 'WARD-4B', 'ICU-SAT', 'ER-DISP', 'RAD-STORE',  # + radiology phase 4
                                     'OT-STORE'})  # + OT phase 7
        self.assertTrue(all(l.provisional for c, l in locs.items() if c != 'TRANSIT'))  # Q6: still a proposal
        self.assertEqual([c for c, l in locs.items() if l.is_restricted], ['PH-VAULT'])
        self.assertEqual(locs['CS'].department.code, 'INVENTORY')
        self.assertEqual(locs['PH-VAULT'].department.code, 'PHARMACY')
        self.assertEqual(locs['LAB-STORE'].department.code, 'LAB')

    def test_settings_provisional_postings_off_cost_centre_blank(self):
        s = {x.key: x for x in InventorySetting.objects.all()}
        for key in ('approval_levels', 'split_check_days', 'reservation_hours', 'valuation_method', 'postings_enabled',
                    'cost_centre_code'):
            self.assertTrue(s[key].provisional, key)
        self.assertEqual(s['approval_levels'].value['requisition'],  # plan §11 (phase 2 shape)
                         {'levels': [['DEPARTMENT_APPROVER', 5000], ['INVENTORY_MANAGER', 25000],
                                     ['INVENTORY_DEPARTMENT_ADMIN', 100000]], 'above': 'FINANCE_AUTHORITY'})
        self.assertEqual(s['split_check_days'].value, 7)
        self.assertEqual(s['reservation_hours'].value, 24)
        self.assertIs(s['postings_enabled'].value, False)
        self.assertEqual(s['cost_centre_code'].value, '')
        self.assertIs(s['stock_service_live'].value, True)  # switched on by migration 0006 (phase 1, M2)

    def test_nobody_assigned_and_no_balances(self):
        self.assertEqual(InventoryProfileAssignment.objects.count(), 0)
        self.assertFalse(StaffDepartmentAssignment.objects.filter(department__code='INVENTORY').exists())
        self.assertEqual(StockBalance.objects.count(), 0)


class LocationAccessTests(TestCase):
    def setUp(self):
        self.admin = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.pharmacist = mk('ph', RoleType.PHARMACIST)
        self.im = mk('im', RoleType.INVENTORY_MANAGER)
        self.nurse = mk('nu', RoleType.NURSE)
        self.lab = mk('lt', RoleType.LAB_TECH)
        self.vault = InventoryLocation.objects.get(code='PH-VAULT')

    def give(self, user, profile, dept=None):
        return access.assign_profile(user, profile, self.admin, 'Store duty roster', dept)

    def refused(self, user, code, action='move'):
        with self.assertRaises(PermissionError):
            access.check_location_access(user, code, action)

    def test_vault_admits_only_named_roles_and_profiles(self):
        self.assertTrue(access.check_location_access(self.pharmacist, 'PH-VAULT'))
        self.refused(self.im, 'PH-VAULT')                     # decision 3: not the Inventory Manager either
        for u in (self.nurse, self.lab, self.admin):
            self.refused(u, 'PH-VAULT')
        keeper = mk('sk', RoleType.NURSE)
        self.give(keeper, InventoryProfile.STOREKEEPER)
        self.refused(keeper, 'PH-VAULT')                      # a Storekeeper never moves vault stock
        self.assertTrue(access.check_location_access(keeper, 'CS'))
        gov = mk('ida', RoleType.NURSE)
        self.give(gov, InventoryProfile.DEPARTMENT_ADMIN)
        self.refused(gov, 'PH-VAULT')                         # governance only
        mgr = mk('mg', RoleType.NURSE)
        self.give(mgr, InventoryProfile.MANAGER)
        self.refused(mgr, 'PH-VAULT')                         # plan §12: no Inventory profile moves vault stock
        self.assertTrue(access.check_location_access(mgr, 'CS'))

    def test_department_admin_only_where_assigned(self):
        da = mk('da', RoleType.DEPARTMENT_ADMIN)
        self.refused(da, 'PH-VAULT')
        self.refused(da, 'PH-STORE')
        org_access.assign(da, 'PHARMACY', self.admin, 'Pharmacy Admin')
        self.assertTrue(access.check_location_access(da, 'PH-VAULT'))
        self.refused(da, 'LAB-STORE')

    def test_stock_controller_counts_but_does_not_move(self):
        sc = mk('sc', RoleType.NURSE)
        self.give(sc, InventoryProfile.STOCK_CONTROLLER)
        self.refused(sc, 'PH-VAULT', 'count')                 # decision 3: the vault is Pharmacy staff only
        self.assertTrue(access.check_location_access(sc, 'CS', 'count'))
        self.refused(sc, 'PH-VAULT')
        self.refused(sc, 'CS')

    def test_department_stores(self):
        self.assertTrue(access.check_location_access(self.lab, 'LAB-STORE'))
        self.refused(self.lab, 'PH-STORE')
        self.refused(self.pharmacist, 'LAB-STORE')
        req = mk('rq', RoleType.NURSE)
        self.give(req, InventoryProfile.REQUESTER, 'LAB')
        self.assertTrue(access.check_location_access(req, 'LAB-STORE', 'request'))   # asks for stock
        self.assertTrue(access.check_location_access(req, 'LAB-STORE', 'receive'))   # confirms what arrives
        self.refused(req, 'LAB-STORE')                                                  # never moves it
        self.refused(req, 'PH-STORE')

    def test_signed_out_inactive_and_closed(self):
        from django.contrib.auth.models import AnonymousUser
        self.refused(AnonymousUser(), 'PH-STORE')
        self.refused(None, 'PH-STORE')
        self.pharmacist.is_active = False
        self.refused(self.pharmacist, 'PH-STORE')
        self.pharmacist.is_active = True
        InventoryLocation.objects.filter(code='PH-STORE').update(is_active=False)
        self.refused(self.pharmacist, 'PH-STORE')


class ProfileTests(TestCase):
    def setUp(self):
        self.admin = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.person = mk('p1', RoleType.PHARMACIST)

    def test_only_hospital_admin_with_reason_and_audited(self):
        for actor in (self.person, mk('im', RoleType.INVENTORY_MANAGER), mk('da', RoleType.DEPARTMENT_ADMIN)):
            with self.assertRaises(PermissionError):
                access.assign_profile(self.person, InventoryProfile.STOREKEEPER, actor, 'Store duty roster')
        with self.assertRaises(ValueError):
            access.assign_profile(self.person, InventoryProfile.STOREKEEPER, self.admin, '')
        with self.assertRaises(PermissionError):
            access.assign_profile(self.admin, InventoryProfile.MANAGER, self.admin, 'Covering the store')
        with self.assertRaises(ValueError):
            access.assign_profile(self.person, InventoryProfile.REQUESTER, self.admin, 'Pharmacy indents')
        a = access.assign_profile(self.person, InventoryProfile.REQUESTER, self.admin, 'Pharmacy indents', 'PHARMACY')
        self.assertEqual(access.assign_profile(self.person, InventoryProfile.REQUESTER, self.admin, 'Again please', 'PHARMACY'), a)
        log = AuditLog.objects.get(action='INVENTORY_PROFILE_GIVEN', entity_id=str(a.id))
        self.assertEqual(log.performed_by, self.admin)
        self.assertEqual(log.details['reason'], 'Pharmacy indents')
        with self.assertRaises(ValueError):
            access.end_profile(a.id, self.admin, 'no')
        access.end_profile(a.id, self.admin, 'Moved to the ward')
        a.refresh_from_db()
        self.assertFalse(a.is_active)
        self.assertTrue(AuditLog.objects.filter(action='INVENTORY_PROFILE_ENDED', entity_id=str(a.id)).exists())

    def test_api(self):
        c = APIClient()
        c.force_authenticate(self.person)
        body = {'user_id': str(self.person.id), 'profile': 'STOREKEEPER', 'reason': 'Store duty roster'}
        self.assertEqual(c.post('/api/v1/inventory/profiles', body, format='json').status_code, 403)
        self.assertEqual(c.get('/api/v1/inventory/locations').status_code, 200)
        c.force_authenticate(self.admin)
        r = c.post('/api/v1/inventory/profiles', body, format='json')
        self.assertEqual(r.status_code, 201)
        self.assertEqual(c.post(f"/api/v1/inventory/profiles/{r.data['id']}/end", {'reason': ''}, format='json').status_code, 400)
        self.assertEqual(c.post(f"/api/v1/inventory/profiles/{r.data['id']}/end", {'reason': 'Roster ended'}, format='json').status_code, 200)
        self.assertEqual(APIClient().get('/api/v1/inventory/settings').status_code, 401)
        patient = mk('pt', RoleType.PATIENT)  # F28: a patient login sees no hospital records
        c.force_authenticate(patient)
        for url in ('/api/v1/inventory/locations', '/api/v1/inventory/settings', '/api/v1/inventory/profiles'):
            self.assertEqual(c.get(url).status_code, 403, url)
        self.assertEqual(c.post('/api/v1/inventory/profiles', body, format='json').status_code, 403)


class OpeningBalanceCommandTests(TestCase):
    def test_refused_until_stock_service_is_live(self):
        InventorySetting.objects.filter(key='stock_service_live').update(value=False)
        with self.assertRaises(CommandError):
            call_command('inventory_open_balances', stdout=StringIO())
        call_command('inventory_open_balances', '--dry-run', stdout=StringIO())
        self.assertEqual(StockBalance.objects.count(), 0)


class StockServiceTests(TestCase):
    """Phase 1 (M2): one authoritative balance; every change updates balance, batch total, movement and (controlled)
    register together, or nothing."""

    def setUp(self):
        from datetime import date, timedelta
        from apps.inventory.models import PharmacyBatch, PharmacyMedicine
        self.ph = mk('ph', RoleType.PHARMACIST)
        self.nurse = mk('nu', RoleType.NURSE)

        def batch(code, narcotic, qty):
            m = PharmacyMedicine.objects.create(item_code=code, name=f'{code} tab', unit_price=10, cost_price=5,
                                                is_narcotic=narcotic, schedule='X' if narcotic else 'H')
            return PharmacyBatch.objects.create(medicine=m, batch_number=f'{code}-1', manufacturing_date=date.today() - timedelta(days=9),
                                                expiry_date=date.today() + timedelta(days=300), initial_quantity=qty,
                                                available_quantity=qty, cost_price=5, received_by=self.ph)
        self.plain, self.cd = batch('PLN', False, 10), batch('MOR', True, 5)
        call_command('inventory_open_balances', stdout=StringIO())  # set-up data: open their balances, as at go-live

    def test_one_balance_and_movement_together(self):
        from apps.inventory import stock
        mv = stock.take(self.plain, 3, 'SALE_OTC', user=self.ph, reference_type='TEST')
        self.plain.refresh_from_db()
        bal = self.plain.balances.get()
        self.assertEqual((bal.location.code, bal.opening_quantity, bal.quantity, self.plain.available_quantity), ('PH-STORE', 10, 7, 7))
        self.assertEqual((mv.location_id, mv.location_balance_after, mv.quantity_delta), (bal.location_id, 7, -3))
        self.assertIsNone(mv.register_entry)
        self.assertEqual(stock.check_balances(), [])

    def test_not_enough_is_refused_never_clamped(self):
        from apps.inventory import stock
        with self.assertRaises(stock.StockError):
            stock.move(self.plain, -11, 'AUDIT_ADJUSTMENT', user=self.ph, reference_type='TEST')
        self.plain.refresh_from_db()
        self.assertEqual(self.plain.available_quantity, 10)
        self.assertEqual(self.plain.stock_transactions.count(), 0)

    def test_controlled_register_written_with_the_same_balance(self):
        from apps.inventory import stock
        mv = stock.take(self.cd, 2, 'DISPENSE_OPD', user=self.ph, reference_type='TEST')
        self.assertEqual(self.cd.balances.get().location.code, 'PH-VAULT')
        self.assertEqual((mv.register_entry.balance_stock_after, mv.register_entry.quantity_dispensed), (3, 2))
        self.assertEqual(mv.location_balance_after, 3)

    def test_all_or_nothing_when_the_register_fails(self):
        from unittest import mock
        from apps.inventory import stock
        with mock.patch('apps.inventory.stock._register', side_effect=RuntimeError('register down')):
            with self.assertRaises(RuntimeError):
                stock.take(self.cd, 2, 'DISPENSE_OPD', user=self.ph, reference_type='TEST')
        self.cd.refresh_from_db()
        self.assertEqual(self.cd.available_quantity, 5)
        self.assertEqual(self.cd.stock_transactions.count(), 0)
        self.assertFalse(StockBalance.objects.filter(batch=self.cd, quantity__lt=5).exists())

    def test_vault_and_sign_in_enforced(self):
        from apps.inventory import stock
        with self.assertRaises(PermissionError):
            stock.take(self.cd, 1, 'DISPENSE_OPD', user=self.nurse, reference_type='TEST')
        with self.assertRaises(PermissionError):
            stock.take(self.plain, 1, 'SALE_OTC', user=None, reference_type='TEST')
        self.cd.refresh_from_db()
        self.assertEqual(self.cd.available_quantity, 5)

    def test_count_sets_the_balance(self):
        from apps.inventory import stock
        mv = stock.count_to(self.plain, 6, 'AUDIT_ADJUSTMENT', user=self.ph, reference_type='TEST')
        self.assertEqual((mv.quantity_delta, mv.location_balance_after), (-4, 6))
        self.assertEqual(stock.check_balances(), [])

    def test_receipt_is_the_first_movement(self):
        from datetime import date, timedelta
        from apps.inventory import stock
        b, mv = stock.receive_new_batch(user=self.ph, quantity=40, tx_type='RECEIVE_PO', reference_type='TEST',
                                        medicine=self.plain.medicine, batch_number='PLN-2', cost_price=5, received_by=self.ph,
                                        manufacturing_date=date.today(), expiry_date=date.today() + timedelta(days=400))
        bal = b.balances.get()
        self.assertEqual((bal.opening_quantity, bal.quantity, b.available_quantity, mv.quantity_delta), (0, 40, 40, 40))

    def test_check_catches_a_write_outside_the_service(self):
        from apps.inventory import stock
        from apps.inventory.models import PharmacyBatch
        stock.take(self.plain, 1, 'SALE_OTC', user=self.ph, reference_type='TEST')
        PharmacyBatch.objects.filter(pk=self.plain.pk).update(available_quantity=50)
        self.assertTrue(any('changed outside the stock service' in p for p in stock.check_balances()))
        out = StringIO()
        with self.assertRaises(SystemExit):
            call_command('inventory_balance_check', stdout=out)


class Phase2aTests(TestCase):
    """Requisitions, real transfers through "in transit", approval levels, split check, differences, reorder rules."""

    def setUp(self):
        from datetime import date, timedelta
        from apps.inventory import stock
        from apps.inventory.models import PharmacyMedicine
        self.admin = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.ph = mk('ph', RoleType.PHARMACIST)
        self.ph2 = mk('ph2', RoleType.PHARMACIST)
        self.im = mk('im', RoleType.INVENTORY_MANAGER)
        self.nurse = mk('nu', RoleType.NURSE)
        self.pda = mk('pda', RoleType.DEPARTMENT_ADMIN)
        org_access.assign(self.pda, 'PHARMACY', self.admin, 'Pharmacy Admin')
        self.ida = mk('ida', RoleType.NURSE)
        access.assign_profile(self.ida, InventoryProfile.DEPARTMENT_ADMIN, self.admin, 'Head of materials')
        self.mgr = mk('mgr', RoleType.NURSE)
        access.assign_profile(self.mgr, InventoryProfile.MANAGER, self.admin, 'Store in-charge')
        self.item = PharmacyMedicine.objects.create(item_code='ORS', name='ORS sachet', unit_price=20, cost_price=10)
        self.cd = PharmacyMedicine.objects.create(item_code='MOR', name='Morphine', unit_price=20, cost_price=10, is_narcotic=True)

        def receive(code, qty, days, loc='CS'):
            b, _ = stock.receive_new_batch(user=self.im, quantity=qty, tx_type='RECEIVE_PO', reference_type='TEST', location=loc,
                                           medicine=self.item, batch_number=code, cost_price=10, received_by=self.im,
                                           manufacturing_date=date.today() - timedelta(days=5), expiry_date=date.today() + timedelta(days=days))
            return b
        self.receive = receive
        self.late, self.early = receive('ORS-LATE', 5000, 400), receive('ORS-EARLY', 30, 100)

    def total(self):
        from apps.inventory.models import StockBalance
        return sum(StockBalance.objects.filter(batch__medicine=self.item).values_list('quantity', flat=True))

    def at(self, code):
        from apps.inventory.models import StockBalance
        return sum(StockBalance.objects.filter(batch__medicine=self.item, location__code=code).values_list('quantity', flat=True))

    def raise_(self, qty, user=None, item=None):
        from apps.inventory import requisitions as R
        return R.raise_requisition(user or self.ph, 'CS', 'PH-STORE', [{'item_id': (item or self.item).id, 'quantity': qty}],
                                   'Top up the counter')

    def test_requisition_golden_path_and_totals(self):
        from apps.inventory import requisitions as R, stock
        before = self.total()
        req = self.raise_(40)                                  # 40 × 10 = 400 → Department Approver
        self.assertEqual((req.required_level, req.split_suspected), ('DEPARTMENT_APPROVER', False))
        with self.assertRaises(PermissionError):
            R.approve(req.id, self.ph)                         # maker can't approve
        with self.assertRaises(PermissionError):
            R.approve(req.id, self.nurse)                      # holds no level
        R.approve(req.id, self.pda)                            # the Pharmacy Admin approves its department's request
        tr = R.send_requisition(req.id, self.im)
        self.assertEqual([(l.batch.batch_number, l.quantity_sent) for l in tr.lines.all()],
                         [('ORS-EARLY', 30), ('ORS-LATE', 10)])  # FEFO
        self.assertEqual((self.at('CS'), self.at('TRANSIT'), self.total()), (4990, 40, before))
        with self.assertRaises(PermissionError):
            R.receive_transfer(tr.id, self.im)                 # the sender can't confirm their own delivery
        R.receive_transfer(tr.id, self.ph2)
        req.refresh_from_db()
        self.assertEqual((req.status, self.at('PH-STORE'), self.at('TRANSIT'), self.total()), ('RECEIVED', 40, 0, before))
        self.assertEqual(stock.check_balances(), [])
        from apps.pharmacy.services import PharmacyStockService
        self.assertEqual(PharmacyStockService.get_medicine_stock(self.item.id), 40)  # Central Store stock isn't sellable

    def test_levels_and_boundary(self):
        from apps.inventory import requisitions as R
        self.assertEqual(self.raise_(500).required_level, 'DEPARTMENT_APPROVER')   # exactly ₹5,000: within it
        big = self.raise_(3000, user=self.ph2)                                    # ₹30,000 (+ the 5,000 above)
        self.assertEqual(big.required_level, 'INVENTORY_DEPARTMENT_ADMIN')
        with self.assertRaises(PermissionError):
            R.approve(big.id, self.im)                         # Inventory Manager: up to ₹25,000
        R.approve(big.id, self.ida)
        self.assertEqual(R.required_level(100001), 'FINANCE_AUTHORITY')

    def test_split_requests_are_added_together(self):
        first = self.raise_(300)                               # ₹3,000
        second = self.raise_(300)                              # another ₹3,000 for the same item inside 7 days
        self.assertEqual((second.level_value, second.required_level, second.split_suspected, second.split_with),
                         (6000, 'INVENTORY_MANAGER', True, [first.requisition_number]))

    def test_short_receipt_stays_in_transit_until_resolved(self):
        from apps.inventory import requisitions as R, stock
        req = self.raise_(20)
        R.approve(req.id, self.pda)
        tr = R.send_requisition(req.id, self.im)
        line = tr.lines.get()
        R.receive_transfer(tr.id, self.ph2, {line.id: 15})
        tr.refresh_from_db()
        self.assertEqual((tr.status, self.at('TRANSIT'), self.at('PH-STORE')), ('RECEIVED_SHORT', 5, 15))
        with self.assertRaises(PermissionError):
            R.resolve_difference(line.id, self.im, 'WRITTEN_OFF', 'Lost on the way')   # the sender
        with self.assertRaises(PermissionError):
            R.resolve_difference(line.id, self.nurse, 'WRITTEN_OFF', 'Lost on the way')  # not a manager
        R.resolve_difference(line.id, self.mgr, 'WRITTEN_OFF', 'Lost on the way')
        tr.refresh_from_db()
        self.assertEqual((tr.status, self.at('TRANSIT')), ('CLOSED', 0))
        self.assertEqual(stock.check_balances(), [])

    def test_difference_found_goes_back_to_the_sender(self):
        from apps.inventory import requisitions as R
        req = self.raise_(20)
        R.approve(req.id, self.pda)
        tr = R.send_requisition(req.id, self.im)
        R.receive_transfer(tr.id, self.ph2, {tr.lines.get().id: 18})
        cs = self.at('CS')
        R.resolve_difference(tr.lines.get().id, self.mgr, 'RETURNED', 'Found in the van')
        self.assertEqual((self.at('CS'), self.at('TRANSIT')), (cs + 2, 0))

    def test_controlled_drugs_never_requisitioned(self):
        with self.assertRaises(ValueError):
            self.raise_(1, item=self.cd)

    def test_pharmacy_transfer_goes_to_a_real_place(self):
        from apps.inventory import requisitions as R, stock
        from apps.pharmacy.services import PharmacyInventoryActionService as S
        b = self.receive('ORS-PH', 50, 200, loc='PH-STORE')
        with self.assertRaises(ValueError):
            S.create_transfer_request(self.item.id, 10, 'Ward 3B', self.im)  # not a stock location
        tr = S.create_transfer_request(self.item.id, 10, 'IPD Ward 4B', self.im)
        self.assertEqual(tr.destination_location.code, 'WARD-4B')
        S.dispatch_transfer(tr.id, self.im)
        tr.refresh_from_db()
        self.assertEqual((self.at('PH-STORE'), self.at('TRANSIT')), (40, 10))
        with self.assertRaises(PermissionError):
            S.receive_transfer(tr.id, self.im)
        R.receive_transfer(tr.stock_transfer_id, self.nurse)    # ward staff confirm at the ward
        self.assertEqual((self.at('WARD-4B'), self.at('TRANSIT')), (10, 0))
        from apps.pharmacy.services import PharmacyStockService
        self.assertEqual(PharmacyStockService.get_medicine_stock(self.item.id), 40)  # ward stock isn't the Pharmacy's
        self.assertEqual(stock.check_balances(), [])

    def test_pharmacy_sells_from_store_and_counter(self):
        from apps.inventory import requisitions as R, stock
        b = self.receive('ORS-PH', 10, 200, loc='PH-STORE')
        R.receive_transfer(R.send_transfer(self.ph, 'PH-STORE', 'PH-CTR1', [(b, 6)]).id, self.ph2)
        from apps.pharmacy.services import PharmacyStockService
        self.assertEqual(PharmacyStockService.get_medicine_stock(self.item.id), 10)
        stock.take(b, 9, 'SALE_OTC', user=self.ph, reference_type='TEST')  # 4 from the store, 5 from the counter
        self.assertEqual((self.at('PH-STORE'), self.at('PH-CTR1')), (0, 1))
        self.assertEqual(stock.check_balances(), [])

    def test_reorder_rules(self):
        from apps.inventory import requisitions as R
        with self.assertRaises(PermissionError):
            R.set_reorder_rule(self.ph, self.item.id, 'PH-STORE', 50, 100)
        R.set_reorder_rule(self.im, self.item.id, 'PH-STORE', 50, 100)
        self.assertEqual([(a['on_hand'], a['in_transit'], a['suggested']) for a in R.reorder_alerts('PH-STORE')], [(0, 0, 100)])
        req = self.raise_(60)
        R.approve(req.id, self.pda)
        R.send_requisition(req.id, self.im)
        self.assertEqual(R.reorder_alerts('PH-STORE'), [])     # 60 on its way covers the minimum

    def test_api_staff_only_and_errors_are_real(self):
        c = APIClient()
        c.force_authenticate(self.ph)
        r = c.post('/api/v1/inventory/requisitions', {'from': 'CS', 'to': 'PH-STORE', 'reason': 'x',
                                                       'lines': [{'item_id': str(self.item.id), 'quantity': 5}]}, format='json')
        self.assertEqual(r.status_code, 400)                   # reason too short: refused, not faked
        r = c.post('/api/v1/inventory/requisitions', {'from': 'CS', 'to': 'PH-STORE', 'reason': 'Counter top-up',
                                                       'lines': [{'item_id': str(self.item.id), 'quantity': 5}]}, format='json')
        self.assertEqual(r.status_code, 201)
        self.assertEqual(c.post(f"/api/v1/inventory/requisitions/{r.data['id']}/approve", {}, format='json').status_code, 403)
        self.assertEqual(c.get('/api/v1/inventory/stock?location=CS').status_code, 200)
        c.force_authenticate(mk('pt', RoleType.PATIENT))
        for url in ('/api/v1/inventory/stock', '/api/v1/inventory/requisitions', '/api/v1/inventory/transfers'):
            self.assertEqual(c.get(url).status_code, 403, url)


class Phase2aControlsTests(TestCase):
    """Phase 2a review: no path around the stock service or the vault rule; every controlled movement audited."""

    def setUp(self):
        from datetime import date, timedelta
        from apps.inventory import stock
        from apps.inventory.models import PharmacyMedicine, PharmacySupplier, PharmacyGoodsReceipt, PharmacyGoodsReceiptItem
        self.ph, self.ph2 = mk('ph', RoleType.PHARMACIST), mk('ph2', RoleType.PHARMACIST)
        self.im = mk('im', RoleType.INVENTORY_MANAGER)
        self.mor = PharmacyMedicine.objects.create(item_code='MOR', name='Morphine', unit_price=20, cost_price=10, is_narcotic=True, schedule='X')
        self.ors = PharmacyMedicine.objects.create(item_code='ORS', name='ORS', unit_price=20, cost_price=10)
        mkb = lambda m, n: stock.receive_new_batch(user=self.ph, quantity=20, tx_type='RECEIVE_PO', reference_type='TEST', medicine=m,
                                                   batch_number=n, cost_price=10, received_by=self.ph, manufacturing_date=date.today(),
                                                   expiry_date=date.today() + timedelta(days=300))[0]
        self.vb, self.sb = mkb(self.mor, 'MOR-V'), mkb(self.ors, 'ORS-S')
        sup = PharmacySupplier.objects.create(supplier_code='S1', name='Acme', phone='1', drug_license_number='DL')
        self.grn = PharmacyGoodsReceipt.objects.create(grn_number='GRN-T1', supplier=sup, invoice_number='INV1', received_by=self.im)
        PharmacyGoodsReceiptItem.objects.create(goods_receipt=self.grn, medicine=self.mor, batch_number='MOR-NEW',
                                                expiry_date=date.today() + timedelta(days=300), received_quantity=10, unit_cost=10)
        self.c = APIClient()

    def as_(self, u):
        self.c.force_authenticate(u)
        return self.c

    def test_no_generic_writes_to_stock_or_register(self):
        from apps.pharmacy.models import PharmacyControlledDrugRegister
        c = self.as_(self.ph)
        b = f'/api/v1/pharmacy/batches/{self.vb.id}/'
        self.assertEqual(c.patch(b, {'available_quantity': 999}, format='json').status_code, 405)
        self.assertEqual(c.put(b, {'available_quantity': 999}, format='json').status_code, 405)
        self.assertEqual(c.delete(b).status_code, 405)
        reg = PharmacyControlledDrugRegister.objects.filter(batch=self.vb).first()
        self.assertEqual(c.post('/api/v1/pharmacy/controlled-drugs/', {'medicine': str(self.mor.id), 'batch': str(self.vb.id),
                                                                        'quantity_dispensed': 1, 'balance_stock_after': 1}, format='json').status_code, 405)
        self.assertEqual(c.patch(f'/api/v1/pharmacy/controlled-drugs/{reg.id}/', {'balance_stock_after': 1}, format='json').status_code, 405)
        self.assertEqual(c.delete(f'/api/v1/pharmacy/controlled-drugs/{reg.id}/').status_code, 405)
        self.vb.refresh_from_db()
        reg.refresh_from_db()
        self.assertEqual((self.vb.available_quantity, reg.balance_stock_after), (20, 20))

    def test_controlled_flag_cannot_change_while_stocked(self):
        r = self.as_(mk('pda', RoleType.HOSPITAL_ADMIN)).patch(f'/api/v1/pharmacy/medicines/{self.mor.id}/', {'is_narcotic': False}, format='json')
        self.assertEqual(r.status_code, 400)

    def test_inventory_manager_never_moves_vault_stock(self):
        from apps.audit.models import AuditLog
        c = self.as_(self.im)
        checks = {'checks': {'quantity': True, 'expiry': True}}
        self.assertEqual(c.post(f'/api/v1/pharmacy/goods-receipts/{self.grn.id}/post/', checks, format='json').status_code, 403)
        self.grn.refresh_from_db()
        self.assertNotEqual(self.grn.status, 'POSTED')  # nothing half-done
        self.assertEqual(c.post(f'/api/v1/pharmacy/batches/{self.vb.id}/action/', {'action': 'Write off', 'reason': 'Broken'},
                                format='json').status_code, 403)
        self.assertEqual(c.post(f'/api/v1/pharmacy/batches/{self.vb.id}/action/', {'action': 'Quarantine', 'reason': 'Recall'},
                                format='json').status_code, 403)
        self.assertEqual(c.post(f'/api/v1/pharmacy/batches/{self.vb.id}/quarantine/', {'reason': 'Recall'},
                                format='json').status_code, 403)
        self.vb.refresh_from_db()
        self.assertEqual((self.vb.available_quantity, self.vb.is_quarantined), (20, False))
        self.assertEqual(c.post(f'/api/v1/pharmacy/batches/{self.sb.id}/action/', {'action': 'Quarantine', 'reason': 'Recall'},
                                format='json').status_code, 200)  # ordinary stock: still the Inventory Manager's job
        # the pharmacist receives it; the stock service audits the controlled receipt with the vault balance
        self.assertEqual(self.as_(self.ph).post(f'/api/v1/pharmacy/goods-receipts/{self.grn.id}/post/', {}, format='json').status_code, 400)  # no inspection
        self.assertEqual(self.as_(self.ph).post(f'/api/v1/pharmacy/goods-receipts/{self.grn.id}/post/', checks, format='json').status_code, 200)
        self.assertEqual(self.as_(self.ph).delete(f'/api/v1/pharmacy/goods-receipts/{self.grn.id}/').status_code, 409)  # posted: kept
        log = AuditLog.objects.filter(action='CONTROLLED_STOCK_MOVED', details__batch='MOR-NEW').get()
        self.assertEqual((log.performed_by_id, log.details['location'], log.details['quantity'], log.details['balance_after']),
                         (self.ph.id, 'PH-VAULT', 10, 10))

    def test_every_controlled_movement_has_register_and_audit(self):
        from apps.audit.models import AuditLog
        from apps.inventory import stock
        from apps.inventory.models import PharmacyStockTransaction
        from apps.pharmacy.models import PharmacyControlledDrugRegister
        stock.take(self.vb, 3, 'DISPENSE_OPD', user=self.ph, reference_type='TEST')
        stock.count_to(self.vb, 16, 'AUDIT_ADJUSTMENT', user=self.ph, reference_type='TEST')
        for mv in PharmacyStockTransaction.objects.filter(batch=self.vb):
            self.assertTrue(AuditLog.objects.filter(action='CONTROLLED_STOCK_MOVED', entity_id=str(mv.id)).exists(), mv.transaction_type)
        last = PharmacyControlledDrugRegister.objects.filter(batch=self.vb).order_by('-created_at').first()
        self.vb.refresh_from_db()
        self.assertEqual((last.balance_stock_after, self.vb.available_quantity), (16, 16))
        self.assertEqual(stock.check_balances(), [])

    def test_pre_location_transfer_is_never_closed_automatically(self):
        """Decision 2 (TR-0086): a transfer sent before stock had locations can't be received, written off or edited
        into "Received"; it needs a physical check and an authorised, documented reconciliation."""
        from datetime import date, timedelta
        from apps.inventory.models import PharmacyBatch, PharmacyMedicine, PharmacyTransferRequest
        from apps.pharmacy.services import PharmacyInventoryActionService as S
        m = PharmacyMedicine.objects.create(item_code='OLD', name='Old transfer item', unit_price=1, cost_price=1)
        tr = PharmacyTransferRequest.objects.create(transfer_number='TR-OLD', medicine=m, quantity=5, destination='IPD store',
                                                    requested_by=self.ph, status='Dispatched')
        with self.assertRaises(ValueError):
            S.receive_transfer(tr.id, self.ph2)
        c = APIClient()
        c.force_authenticate(self.ph2)
        self.assertEqual(c.post(f'/api/v1/pharmacy/transfers/{tr.id}/receive/', {}, format='json').status_code, 400)
        self.assertEqual(c.patch(f'/api/v1/pharmacy/transfers/{tr.id}/', {'status': 'Received'}, format='json').status_code, 405)
        tr.refresh_from_db()
        self.assertEqual((tr.status, tr.destination_location_id), ('Dispatched', None))


class Phase2bTests(TestCase):
    """Central purchasing, maker-checker on receipt, inspection, direct delivery, budgets, emergency purchases, timer."""

    def setUp(self):
        from datetime import date, timedelta
        from apps.inventory.models import PharmacyMedicine, PharmacySupplier
        self.admin = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.ph, self.ph2 = mk('ph', RoleType.PHARMACIST), mk('ph2', RoleType.PHARMACIST)
        self.im = mk('im', RoleType.INVENTORY_MANAGER)
        self.lab, self.lab2 = mk('lt', RoleType.LAB_TECH), mk('lt2', RoleType.LAB_TECH)
        self.proc = mk('proc', RoleType.NURSE)
        access.assign_profile(self.proc, InventoryProfile.PROCUREMENT, self.admin, 'Purchasing desk')
        self.pda = mk('pda', RoleType.DEPARTMENT_ADMIN)
        org_access.assign(self.pda, 'PHARMACY', self.admin, 'Pharmacy Admin')
        self.lda = mk('lda', RoleType.DEPARTMENT_ADMIN)
        org_access.assign(self.lda, 'LAB', self.admin, 'Lab Admin')
        self.sup = PharmacySupplier.objects.create(supplier_code='S1', name='Acme', phone='1', drug_license_number='DL')
        self.item = PharmacyMedicine.objects.create(item_code='KIT', name='Reagent kit', unit_price=200, cost_price=100,
                                                    default_supplier=self.sup)
        self.exp = (date.today() + timedelta(days=300)).isoformat()
        self.c = APIClient()

    def call(self, who, method, url, body=None):
        self.c.force_authenticate(who)
        return getattr(self.c, method)(url, body or {}, format='json')

    def pr_approved(self, qty=10):
        from apps.pharmacy.services import PharmacyProcurementService as P
        pr = P.create_purchase_request(self.item.id, qty, self.sup.id, self.im)
        P.transition_pr(pr.id, 'submit', self.im)
        P.transition_pr(pr.id, 'approve', self.pda)
        return pr

    def test_only_procurement_issues_and_issuer_never_receives(self):
        from apps.inventory import stock
        from apps.pharmacy.services import PharmacyProcurementService as P
        pr = self.pr_approved()
        for u in (self.im, self.ph, self.admin, self.pda):
            with self.assertRaises(PermissionError):
                P.transition_pr(pr.id, 'issue_po', u)
        P.transition_pr(pr.id, 'issue_po', self.proc)
        self.assertEqual(self.call(self.ph, 'post', '/api/v1/pharmacy/purchase-orders/', {'po_number': 'X'}).status_code, 405)
        P.transition_pr(pr.id, 'record_delivery', self.im)
        grn = pr.goods_receipts.get()
        with self.assertRaises(ValueError):
            P.post_goods_receipt(grn.id, self.im, {})                                   # no inspection recorded
        with self.assertRaises(ValueError):
            P.post_goods_receipt(grn.id, self.im, {'quantity': True, 'seal': False})    # inspection failed
        with self.assertRaises(PermissionError):
            P.post_goods_receipt(grn.id, self.proc, {'quantity': True})                 # the issuer of the order
        P.post_goods_receipt(grn.id, self.im, {'quantity': True, 'expiry': True})
        self.assertEqual(stock.check_balances(), [])

    def test_direct_delivery_to_the_lab_store(self):
        from apps.inventory import stock
        from apps.inventory.models import InventoryLocation, StockBalance
        from apps.pharmacy.services import PharmacyProcurementService as P
        pr = self.pr_approved()
        P.transition_pr(pr.id, 'issue_po', self.proc)
        P.transition_pr(pr.id, 'record_delivery', self.im)
        grn = pr.goods_receipts.get()
        grn.receive_location = InventoryLocation.objects.get(code='LAB-STORE')
        grn.save(update_fields=['receive_location'])
        with self.assertRaises(PermissionError):
            P.post_goods_receipt(grn.id, self.ph, {'quantity': True})                   # no rights at the Lab Store
        P.post_goods_receipt(grn.id, self.lab, {'quantity': True})
        line = grn.lines.get()
        self.assertEqual(list(StockBalance.objects.filter(batch__batch_number=line.batch_number)
                              .values_list('location__code', 'quantity')), [('LAB-STORE', 10)])
        self.assertEqual(stock.check_balances(), [])

    def test_budget_raises_the_level(self):
        from apps.inventory import purchasing as B
        from apps.pharmacy.services import PharmacyProcurementService as P
        with self.assertRaises(PermissionError):
            B.set_budget(self.im, 'PHARMACY', B.period_of(), 1000, 'Monthly limit')
        B.set_budget(self.admin, 'PHARMACY', B.period_of(), 1000, 'Monthly limit')
        pr = P.create_purchase_request(self.item.id, 20, self.sup.id, self.im)          # 2,000: over the 1,000 left
        P.transition_pr(pr.id, 'submit', self.im)
        with self.assertRaises(PermissionError):
            P.transition_pr(pr.id, 'approve', self.pda)    # Department Approver level is not enough over budget
        P.transition_pr(pr.id, 'approve', self.admin)      # Hospital Admin (provisional: up to the Inventory Dept Admin level)
        self.assertEqual(B.committed('PHARMACY'), 2000)
        self.assertEqual(B.budget_level(1, 'PHARMACY', 'requisition')[0], 'INVENTORY_MANAGER')  # nothing left

    def test_emergency_purchase_after_the_event(self):
        from apps.inventory import purchasing as B
        from apps.pharmacy.services import PharmacyProcurementService as P
        line = [{'item_id': self.item.id, 'quantity': 5, 'unit_cost': 100, 'batch_number': 'EMG-1', 'expiry_date': self.exp}]
        with self.assertRaises(ValueError):
            B.raise_exception_purchase(self.lab, 'LAB-STORE', self.sup.id, 'INV-77', line, 'urgent')   # reason too short
        with self.assertRaises(PermissionError):
            B.raise_exception_purchase(self.ph, 'LAB-STORE', self.sup.id, 'INV-77', line, 'Analyser reagent ran out at night')
        exc = B.raise_exception_purchase(self.lab, 'LAB-STORE', self.sup.id, 'INV-77', line, 'Analyser reagent ran out at night')
        self.assertEqual((exc.required_level, exc.value), ('DEPARTMENT_APPROVER', 500))
        grn = exc.goods_receipt
        with self.assertRaises(PermissionError):
            P.post_goods_receipt(grn.id, self.lab, {'quantity': True})                  # the buyer can't inspect their own
        P.post_goods_receipt(grn.id, self.lab2, {'quantity': True})
        self.assertEqual([r['number'] for r in B.review_list()], [exc.number])          # listed until approved
        with self.assertRaises(PermissionError):
            B.decide_exception_purchase(exc.id, self.lab, True)                         # not the buyer
        with self.assertRaises(PermissionError):
            B.decide_exception_purchase(exc.id, self.pda, True)                         # Pharmacy Admin: not the Lab's approver
        exc = B.decide_exception_purchase(exc.id, self.lda, True, 'Night emergency confirmed')
        self.assertEqual((exc.status, exc.approved_late), ('APPROVED', False))
        self.assertEqual(B.review_list(), [])

    def test_late_approval_is_recorded_as_late(self):
        from datetime import timedelta
        from django.utils import timezone
        from apps.inventory import purchasing as B
        line = [{'item_id': self.item.id, 'quantity': 1, 'unit_cost': 100, 'batch_number': 'EMG-2', 'expiry_date': self.exp}]
        exc = B.raise_exception_purchase(self.lab, 'LAB-STORE', self.sup.id, 'INV-78', line, 'Analyser reagent ran out at night')
        type(exc).objects.filter(pk=exc.pk).update(approve_by=timezone.now() - timedelta(hours=1))
        self.assertTrue(B.review_list()[0]['overdue'])
        self.assertTrue(B.decide_exception_purchase(exc.id, self.lda, True, 'Confirmed').approved_late)

    def test_timer_moves_overdue_approvals_up_and_flags_the_top(self):
        from datetime import timedelta
        from django.utils import timezone
        from apps.audit.models import AuditLog
        from apps.inventory import purchasing as B, requisitions as R, stock
        from apps.inventory.models import Requisition
        stock.receive_new_batch(user=self.im, quantity=100, tx_type='RECEIVE_PO', reference_type='TEST', location='CS',
                                medicine=self.item, batch_number='KIT-CS', cost_price=100, received_by=self.im,
                                manufacturing_date=timezone.localdate(), expiry_date=timezone.localdate() + timedelta(days=300))
        req = R.raise_requisition(self.ph, 'CS', 'PH-STORE', [{'item_id': self.item.id, 'quantity': 10}], 'Counter top-up')
        self.assertEqual(req.required_level, 'DEPARTMENT_APPROVER')
        self.assertEqual(B.escalate_overdue(), [])                                       # not due yet
        later = timezone.now() + timedelta(hours=25)
        self.assertEqual(B.escalate_overdue(later), [(req.requisition_number, 'DEPARTMENT_APPROVER', 'INVENTORY_MANAGER')])
        self.assertEqual(B.escalate_overdue(later), [])                                  # a second run does nothing
        with self.assertRaises(PermissionError):
            R.approve(req.id, self.pda)                                                  # the lower level can't decide it now
        Requisition.objects.filter(pk=req.pk).update(required_level='FINANCE_AUTHORITY', due_at=later)
        top = later + timedelta(seconds=1)
        self.assertEqual(B.escalate_overdue(top), [(req.requisition_number, 'FINANCE_AUTHORITY', 'FINANCE_AUTHORITY')])
        self.assertEqual(B.escalate_overdue(top + timedelta(days=9)), [])                # flagged once at the top
        self.assertEqual(AuditLog.objects.filter(action='INVENTORY_APPROVAL_ESCALATED', entity_id=str(req.id)).count(), 2)

    def test_api(self):
        r = self.call(self.lab, 'post', '/api/v1/inventory/exception-purchases', {
            'location': 'LAB-STORE', 'supplier_id': str(self.sup.id), 'invoice_number': 'INV-90', 'reason': 'Analyser reagent ran out',
            'lines': [{'item_id': str(self.item.id), 'quantity': 2, 'unit_cost': 100, 'batch_number': 'EMG-3', 'expiry_date': self.exp}]})
        self.assertEqual(r.status_code, 201)
        self.assertEqual(self.call(self.lab, 'post', f"/api/v1/inventory/exception-purchases/{r.data['id']}/approve").status_code, 403)
        self.assertEqual(self.call(self.lda, 'post', f"/api/v1/inventory/exception-purchases/{r.data['id']}/approve").status_code, 200)
        body = {'department': 'LAB', 'period': '2026-10', 'amount': 5000, 'reason': 'Monthly'}
        self.assertEqual(self.call(self.im, 'post', '/api/v1/inventory/budgets', body).status_code, 403)
        self.assertEqual(self.call(self.admin, 'post', '/api/v1/inventory/budgets', body).status_code, 201)
        c = APIClient()
        c.force_authenticate(mk('pt', RoleType.PATIENT))
        self.assertEqual(c.get('/api/v1/inventory/exception-purchases').status_code, 403)


class Phase3LabTests(TestCase):
    """Lab joins: one item list (Pharmacy unchanged), opening counts approved by the Lab Admin, Lab buying through
    central purchasing with real goods receipts, reagent use, one supplier list."""

    def setUp(self):
        from datetime import date, timedelta
        from apps.inventory.models import PharmacySupplier
        self.admin = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.lab, self.lab2 = mk('lt', RoleType.LAB_TECH), mk('lt2', RoleType.LAB_TECH)
        self.ph, self.im = mk('ph', RoleType.PHARMACIST), mk('im', RoleType.INVENTORY_MANAGER)
        self.lda = mk('lda', RoleType.DEPARTMENT_ADMIN)
        org_access.assign(self.lda, 'LAB', self.admin, 'Lab Admin')
        self.pda = mk('pda', RoleType.DEPARTMENT_ADMIN)
        org_access.assign(self.pda, 'PHARMACY', self.admin, 'Pharmacy Admin')
        self.proc = mk('proc', RoleType.INVENTORY_MANAGER)
        access.assign_profile(self.proc, InventoryProfile.PROCUREMENT, self.admin, 'Purchasing desk')
        self.sup = PharmacySupplier.objects.create(supplier_code='S-ROCHE', name='Roche Diagnostics', phone='1', drug_license_number='DL')
        self.exp = date.today() + timedelta(days=200)
        self.c = APIClient()

    def call(self, who, method, url, body=None):
        self.c.force_authenticate(who)
        return getattr(self.c, method)(url, body or {}, format='json')

    def old_lab_item(self, name='Troponin kit', on_hand=11, supplier='Roche Diagnostics'):
        """A Lab item as the M5 move leaves it: joined, with its old number as a pending opening count."""
        from apps.inventory import labstock
        from apps.inventory.models import OpeningCount
        from apps.lab.models import LabStockItem
        li = labstock.create_lab_item(self.lda, name, 'Reagent', 'tests', 3, 20, supplier)
        LabStockItem.objects.filter(pk=li.pk).update(on_hand=on_hand, lot='RC-1', expiry=self.exp)
        oc = OpeningCount.objects.create(item=li.inventory_item, location=labstock.lab_store(), proposed_quantity=on_hand,
                                         lot='RC-1', expiry_date=self.exp, source='Lab stock list (test)')
        li.refresh_from_db()
        return li, oc

    def test_lab_items_never_appear_in_pharmacy(self):
        from apps.inventory.models import PharmacyMedicine
        li, _ = self.old_lab_item()
        self.assertFalse(PharmacyMedicine.objects.filter(id=li.inventory_item_id).exists())    # Pharmacy view
        self.assertTrue(PharmacyMedicine.all_items.filter(id=li.inventory_item_id).exists())
        self.assertEqual(li.inventory_item.is_billable, False)
        from apps.billing.models import TariffMaster
        self.assertFalse(TariffMaster.objects.filter(code=li.inventory_item.item_code).exists())  # never priced
        self.assertNotIn(li.inventory_item.item_code, [m['item_code'] for m in self.call(self.ph, 'get', '/api/v1/pharmacy/medicines/').data])

    def test_opening_count_needs_the_lab_admin_and_a_real_count(self):
        from apps.inventory import labstock, stock
        li, oc = self.old_lab_item()
        self.assertEqual(labstock.quantity_at(li.inventory_item, labstock.lab_store()), 0)  # not silently copied
        for u in (self.lab, self.pda, self.im):
            with self.assertRaises(PermissionError):
                labstock.decide_opening_count(oc.id, u, True, 11)
        with self.assertRaises(ValueError):
            labstock.decide_opening_count(oc.id, self.lda, True, None)        # the admin must enter what they counted
        labstock.decide_opening_count(oc.id, self.lda, True, 10, note='One kit opened and used')
        oc.refresh_from_db()
        self.assertEqual((oc.status, oc.counted_quantity), ('APPROVED', 10))
        self.assertEqual(labstock.quantity_at(li.inventory_item, labstock.lab_store()), 10)
        self.assertEqual(stock.check_balances(), [])
        with self.assertRaises(ValueError):
            labstock.decide_opening_count(oc.id, self.lda, True, 10)          # decided once

    def test_opening_count_without_expiry_asks_for_it(self):
        from apps.inventory import labstock
        from apps.inventory.models import OpeningCount
        li, oc = self.old_lab_item()
        OpeningCount.objects.filter(pk=oc.pk).update(expiry_date=None)
        with self.assertRaises(ValueError):
            labstock.decide_opening_count(oc.id, self.lda, True, 11)
        labstock.decide_opening_count(oc.id, self.lda, True, 11, expiry_date=self.exp.isoformat())

    def test_reagent_use_takes_the_earliest_expiry_and_never_goes_below_zero(self):
        from apps.inventory import labstock, stock
        li, oc = self.old_lab_item()
        labstock.decide_opening_count(oc.id, self.lda, True, 11)
        with self.assertRaises(PermissionError):
            labstock.record_use(self.ph, li.inventory_item_id, 1, 'Troponin run')  # not Lab staff
        labstock.record_use(self.lab, li.inventory_item_id, 4, 'Troponin run, 4 patients')
        self.assertEqual(labstock.quantity_at(li.inventory_item, labstock.lab_store()), 7)
        with self.assertRaises(ValueError):
            labstock.record_use(self.lab, li.inventory_item_id, 8, 'Too many')
        self.assertEqual(stock.check_balances(), [])

    def test_lab_buys_through_procurement_and_receives_a_real_goods_receipt(self):
        from apps.inventory import labstock, stock
        from apps.lab.models import LabPurchaseRequest
        from apps.pharmacy.services import PharmacyProcurementService as P
        li, oc = self.old_lab_item()
        labstock.decide_opening_count(oc.id, self.lda, True, 11)
        r = self.call(self.lda, 'post', '/api/v1/lab/admin/purchases/', {'stockId': str(li.id), 'qty': 5, 'estCost': 18000})
        url = f"/api/v1/lab/admin/purchases/{r.data['id']}/status/"
        self.assertEqual(self.call(self.lda, 'post', url, {'status': 'Ordered'}).status_code, 200)
        lp = LabPurchaseRequest.objects.get(id=r.data['id'])
        pr = lp.purchase_request
        self.assertEqual((pr.department.code, pr.status, pr.supplier_id), ('LAB', 'Approved', self.sup.id))
        self.assertEqual(self.call(self.lda, 'post', url, {'status': 'Delivered'}).status_code, 409)  # nothing delivered yet
        with self.assertRaises(PermissionError):
            P.transition_pr(pr.id, 'issue_po', self.lda)                       # only Procurement orders
        P.transition_pr(pr.id, 'issue_po', self.proc)
        P.transition_pr(pr.id, 'record_delivery', self.im)
        grn = pr.goods_receipts.get()
        self.assertEqual(grn.receive_location.code, 'LAB-STORE')
        self.assertEqual(self.call(self.lda, 'post', url, {'status': 'Delivered'}).status_code, 400)  # no inspection
        self.assertEqual(self.call(self.lda, 'post', url, {'status': 'Delivered', 'checks': {'quantity': True, 'cold_chain': True}}).status_code, 200)
        lp.refresh_from_db()
        self.assertEqual(lp.status, 'Delivered')
        self.assertEqual(labstock.quantity_at(li.inventory_item, labstock.lab_store()), 16)       # 11 + 5, in the ledger
        self.assertEqual(stock.check_balances(), [])

    def test_unmatched_supplier_blocks_ordering_until_resolved(self):
        from apps.inventory import labstock
        li, oc = self.old_lab_item(name='HbA1c calibrator', supplier='Bio-Rad')
        self.assertIn('Bio-Rad', [x['name'] for x in labstock.unmatched_suppliers()['lab_supplier_names']])
        r = self.call(self.lda, 'post', '/api/v1/lab/admin/purchases/', {'stockId': str(li.id), 'qty': 1, 'estCost': 900})
        url = f"/api/v1/lab/admin/purchases/{r.data['id']}/status/"
        self.assertEqual(self.call(self.lda, 'post', url, {'status': 'Ordered'}).status_code, 409)
        from apps.lab.models import LabPurchaseRequest
        self.assertEqual(LabPurchaseRequest.objects.get(id=r.data['id']).status, 'Awaiting approval')  # nothing half-done
        with self.assertRaises(PermissionError):
            labstock.resolve_lab_supplier(self.lab, 'Bio-Rad', self.sup.id)
        labstock.resolve_lab_supplier(self.proc, 'Bio-Rad', self.sup.id)
        self.assertNotIn('Bio-Rad', [x['name'] for x in labstock.unmatched_suppliers()['lab_supplier_names']])
        self.assertEqual(self.call(self.lda, 'post', url, {'status': 'Ordered'}).status_code, 200)

    def test_new_lab_item_starts_with_no_stock(self):
        r = self.call(self.lda, 'post', '/api/v1/lab/admin/stock/', {'name': 'CBC lyse', 'unit': 'L', 'onHand': 2, 'reorderAt': 4, 'maxLevel': 20})
        self.assertEqual(r.status_code, 400)
        r = self.call(self.lda, 'post', '/api/v1/lab/admin/stock/', {'name': 'CBC lyse', 'unit': 'L', 'onHand': 0, 'reorderAt': 4, 'maxLevel': 20})
        self.assertEqual(r.status_code, 201)
        row = next(x for x in self.call(self.lda, 'get', '/api/v1/lab/admin/state/').data['stock'] if x['id'] == r.data['id'])
        self.assertEqual((row['onHand'], row['openingPending']), (0, None))

    def test_vendor_link(self):
        from apps.accounting.models import VendorMirror
        from apps.inventory import labstock
        v = VendorMirror.objects.create(source_vendor_id='VEND-ROCHE', name='Roche Diagnostics India')
        self.assertIn('Roche Diagnostics', [s['name'] for s in labstock.unmatched_suppliers()['suppliers_without_vendor']])
        self.assertEqual(self.call(self.lab, 'post', f'/api/v1/inventory/suppliers/{self.sup.id}/vendor', {'vendor_id': str(v.id)}).status_code, 403)
        self.assertEqual(self.call(self.admin, 'post', f'/api/v1/inventory/suppliers/{self.sup.id}/vendor', {'vendor_id': str(v.id)}).status_code, 200)


class Phase4WorkspaceApiTests(TestCase):
    """The Inventory workspace's endpoints: staff only, figures from the ledger, actions keep every rule."""

    def setUp(self):
        from datetime import date, timedelta
        from apps.inventory import stock
        from apps.inventory.models import PharmacyMedicine, PharmacySupplier
        self.admin, self.im = mk('ha', RoleType.HOSPITAL_ADMIN), mk('im', RoleType.INVENTORY_MANAGER)
        self.ph = mk('ph', RoleType.PHARMACIST)
        self.sup = PharmacySupplier.objects.create(supplier_code='S1', name='Acme', phone='1', drug_license_number='DL')
        self.item = PharmacyMedicine.objects.create(item_code='ORS', name='ORS', unit_price=20, cost_price=10, reorder_level=50,
                                                    default_supplier=self.sup)
        stock.receive_new_batch(user=self.im, quantity=8, tx_type='RECEIVE_PO', reference_type='TEST', medicine=self.item,
                                batch_number='ORS-1', cost_price=10, received_by=self.im, manufacturing_date=date.today(),
                                expiry_date=date.today() + timedelta(days=20))
        self.c = APIClient()

    def get(self, who, url):
        self.c.force_authenticate(who)
        return self.c.get(url)

    def test_staff_only(self):
        self.c.force_authenticate(mk('pt', RoleType.PATIENT))
        for url in ('kpis', 'items', 'batches', 'movements', 'opening-counts', 'purchase-requests', 'purchase-orders',
                    'goods-receipts', 'reports'):
            self.assertEqual(self.c.get(f'/api/v1/inventory/{url}').status_code, 403, url)

    def test_figures_come_from_the_ledger(self):
        from apps.inventory.workspace_api import below_reorder
        k = self.get(self.im, '/api/v1/inventory/kpis').data
        self.assertEqual((k['expiring_30']['batches'], k['expiring_30']['units']), (1, 8))
        low = {r['code']: r for r in below_reorder()}
        self.assertEqual((low['ORS']['on_hand'], low['ORS']['reorder_level']), (8, 50))      # 8 usable < reorder 50
        self.assertEqual(k['below_reorder']['count'], len(low))
        item = next(i for i in self.get(self.im, '/api/v1/inventory/items').data if i['code'] == 'ORS')
        self.assertEqual((item['total'], item['by_location'], item['value']), (8, {'PH-STORE': 8}, '80.00'))
        mv = self.get(self.im, '/api/v1/inventory/movements').data[0]
        self.assertEqual((mv['quantity'], mv['location'], mv['location_balance_after']), (8, 'PH-STORE', 8))
        r = self.get(self.im, '/api/v1/inventory/reports').data
        self.assertTrue(r['ledger_agreement']['ok'])

    def test_purchase_actions_keep_their_rules(self):
        from apps.pharmacy.services import PharmacyProcurementService as P
        pr = P.create_purchase_request(self.item.id, 10, self.sup.id, self.im)
        self.c.force_authenticate(self.im)
        url = f'/api/v1/inventory/purchase-requests/{pr.id}/action'
        self.assertEqual(self.c.post(url, {'action': 'submit'}, format='json').status_code, 200)
        self.assertEqual(self.c.post(url, {'action': 'approve'}, format='json').status_code, 403)   # maker can't approve
        self.c.force_authenticate(self.admin)
        self.assertEqual(self.c.post(url, {'action': 'approve'}, format='json').status_code, 200)
        self.assertEqual(self.c.post(url, {'action': 'issue_po'}, format='json').status_code, 403)  # only Procurement
        self.assertEqual(self.c.post(url, {'action': 'bogus'}, format='json').status_code, 400)


class Phase4bTests(TestCase):
    """Department stock sections: record use through the API, rights at the location, never below zero."""

    def test_record_use_endpoint(self):
        from datetime import date, timedelta
        from apps.inventory import stock
        from apps.inventory.models import PharmacyMedicine
        lab, ph = mk('lt', RoleType.LAB_TECH), mk('ph', RoleType.PHARMACIST)
        item = PharmacyMedicine.all_items.create(item_code='LAB-T1', name='Test reagent', item_type='REAGENT', is_billable=False,
                                                 unit_price=0, cost_price=5)
        stock.receive_new_batch(user=lab, quantity=10, tx_type='RECEIVE_PO', reference_type='TEST', medicine=item, batch_number='R-1',
                                cost_price=5, received_by=lab, manufacturing_date=date.today(), expiry_date=date.today() + timedelta(days=90))
        c = APIClient()
        body = {'item_id': str(item.id), 'quantity': 3, 'reason': 'Analyser run', 'location': 'LAB-STORE'}
        c.force_authenticate(ph)
        self.assertEqual(c.post('/api/v1/inventory/use', body, format='json').status_code, 403)   # not Lab staff
        c.force_authenticate(lab)
        self.assertEqual(c.post('/api/v1/inventory/use', body, format='json').status_code, 201)
        self.assertEqual(c.post('/api/v1/inventory/use', {**body, 'quantity': 8}, format='json').status_code, 400)  # only 7 left
        self.assertEqual(stock.quantity_at(item.batches.get(), 'LAB-STORE'), 7)
        self.assertEqual(stock.check_balances(), [])


class Phase6FixesTests(TestCase):
    """Bugs the inventory runner found: whole-batch actions outside the Pharmacy, returns from the right store,
    a part returned leaves the rest usable, no transfer of expired / quarantined stock, Inventory buys into the
    Central Store."""

    def setUp(self):
        from datetime import date, timedelta
        from apps.inventory import requisitions as R, stock
        from apps.inventory.models import PharmacyMedicine, PharmacySupplier
        self.im, self.ph = mk('im', RoleType.INVENTORY_MANAGER), mk('ph', RoleType.PHARMACIST)
        self.sup = PharmacySupplier.objects.create(supplier_code='S1', name='Acme', phone='1', drug_license_number='DL')
        self.item = PharmacyMedicine.objects.create(item_code='ORS', name='ORS', unit_price=20, cost_price=10)
        self.b, _ = stock.receive_new_batch(user=self.im, quantity=100, tx_type='RECEIVE_PO', reference_type='TEST', location='CS',
                                            medicine=self.item, batch_number='ORS-1', cost_price=10, received_by=self.im,
                                            manufacturing_date=date.today(), expiry_date=date.today() + timedelta(days=200))
        R.receive_transfer(R.send_transfer(self.im, 'CS', 'PH-STORE', [(self.b, 20)]).id, self.ph)  # 80 at CS, 20 at Pharmacy

    def test_partial_return_from_the_named_store_leaves_the_rest_usable(self):
        from apps.inventory import stock
        from apps.pharmacy.inventory_services import PharmacyInventoryService as S
        S.return_batch_to_vendor(self.b.id, 'Acme', 'DN-1', 30, 'Short expiry on delivery', user=self.im, location='CS')
        self.b.refresh_from_db()
        self.assertEqual((stock.quantity_at(self.b, 'CS'), stock.quantity_at(self.b, 'PH-STORE'), self.b.status), (50, 20, 'Active'))
        S.return_batch_to_vendor(self.b.id, 'Acme', 'DN-2', 70, 'Recall notice', user=self.im)  # the rest, largest holding first
        self.b.refresh_from_db()
        self.assertEqual((self.b.available_quantity, self.b.status), (0, 'Return'))   # emptied: now "Returned"
        self.assertEqual(stock.check_balances(), [])

    def test_whole_batch_write_off_takes_every_store(self):
        from apps.inventory import stock
        from apps.pharmacy.services import PharmacyInventoryActionService as S
        S.execute_batch_action(self.b.id, 'Write off', self.im, 'Damaged')
        self.assertEqual((stock.quantity_at(self.b, 'CS'), stock.quantity_at(self.b, 'PH-STORE')), (0, 0))
        self.assertEqual(stock.check_balances(), [])

    def test_no_transfer_of_quarantined_or_expired_stock(self):
        from apps.inventory import requisitions as R
        from apps.inventory.models import PharmacyBatch
        PharmacyBatch.all_batches.filter(pk=self.b.pk).update(is_quarantined=True)
        self.b.refresh_from_db()
        with self.assertRaises(ValueError):
            R.send_transfer(self.im, 'CS', 'PH-STORE', [(self.b, 1)])

    def test_inventory_purchases_arrive_at_the_central_store(self):
        from apps.pharmacy.services import _department_store
        from apps.organization.models import Department
        self.assertEqual(_department_store(Department.objects.get(code='INVENTORY')).code, 'CS')
        self.assertEqual(_department_store(Department.objects.get(code='LAB')).code, 'LAB-STORE')
        self.assertIsNone(_department_store(None))


class LocationCountTests(TestCase):
    """Counts at any location (L3.3): one count path, the location's balance becomes the count, approval above the limit."""

    def setUp(self):
        from datetime import date, timedelta
        from apps.inventory import stock
        from apps.inventory.models import PharmacyMedicine
        self.admin, self.im = mk('ha', RoleType.HOSPITAL_ADMIN), mk('im', RoleType.INVENTORY_MANAGER)
        self.sc = mk('sc', RoleType.NURSE)
        access.assign_profile(self.sc, InventoryProfile.STOCK_CONTROLLER, self.admin, 'Cycle counts')
        self.item = PharmacyMedicine.objects.create(item_code='ORS', name='ORS', unit_price=20, cost_price=10)
        self.b, _ = stock.receive_new_batch(user=self.im, quantity=100, tx_type='RECEIVE_PO', reference_type='TEST', location='CS',
                                            medicine=self.item, batch_number='ORS-1', cost_price=10, received_by=self.im,
                                            manufacturing_date=date.today(), expiry_date=date.today() + timedelta(days=200))

    def test_small_difference_posts_at_once(self):
        from apps.inventory import counts, stock
        a = counts.raise_count(self.sc, self.b.id, 'CS', 97, 'Cycle count')
        self.assertEqual((a.status, a.quantity_delta, stock.quantity_at(self.b, 'CS')), ('Posted', -3, 97))
        self.assertEqual(stock.check_balances(), [])

    def test_large_difference_waits_for_the_right_approver(self):
        from apps.inventory import counts, stock
        a = counts.raise_count(self.sc, self.b.id, 'CS', 1000, 'Found a pallet')   # +900 × ₹10 = ₹9,000 > ₹5,000 limit
        self.assertEqual((a.status, a.required_level, stock.quantity_at(self.b, 'CS')), ('Pending approval', 'INVENTORY_MANAGER', 100))
        with self.assertRaises(PermissionError):
            counts.decide_count(a.id, self.sc, True)            # the counter
        counts.decide_count(a.id, self.im, True, 'Pallet confirmed')
        self.assertEqual(stock.quantity_at(self.b, 'CS'), 1000)
        self.assertEqual(stock.check_balances(), [])

    def test_rights_and_controlled(self):
        from apps.inventory import counts
        with self.assertRaises(PermissionError):
            counts.raise_count(mk('ph', RoleType.PHARMACIST), self.b.id, 'CS', 99, 'Spot check')
        with self.assertRaises((ValueError, PermissionError)):
            counts.raise_count(self.sc, self.b.id, 'PH-VAULT', 1, 'Spot check')

    def test_api(self):
        c = APIClient()
        c.force_authenticate(self.sc)
        r = c.post('/api/v1/inventory/counts', {'batch_id': str(self.b.id), 'location': 'CS', 'counted': 99, 'reason': 'Spot check'}, format='json')
        self.assertEqual((r.status_code, r.data['status']), (201, 'Posted'))


class Phase5PreparedTests(TestCase):
    """Phase 5 prepared, switched off: the daily summary to the accounts ledger, posted only to TEST-INV- accounts here."""

    def setUp(self):
        from datetime import date, timedelta
        from apps.accounting.models import ChartOfAccount
        from apps.inventory import stock
        from apps.inventory.models import InventoryPostingMap, PharmacyMedicine, PharmacyStockTransaction
        self.im, self.ph, self.lab = mk('im', RoleType.INVENTORY_MANAGER), mk('ph', RoleType.PHARMACIST), mk('lt', RoleType.LAB_TECH)
        self.day = date.today() - timedelta(days=1)
        kinds = {'STOCK': 'asset', 'GRNI': 'liability', 'COST_OF_ISSUES': 'expense', 'CONSUMPTION_EXPENSE': 'expense',
                 'WRITE_OFF_EXPENSE': 'expense', 'STOCK_ADJUSTMENT': 'expense', 'PURCHASE_RETURNS': 'liability', 'OPENING_BALANCE': 'equity'}
        self.accounts = {}
        for role, kind in kinds.items():
            acc = ChartOfAccount.objects.create(code=f'TEST-INV-{role}', name=f'TEST {role}', type=kind)
            self.accounts[role] = acc
        self.item = PharmacyMedicine.objects.create(item_code='ORS', name='ORS', unit_price=20, cost_price=10)
        b, _ = stock.receive_new_batch(user=self.im, quantity=100, tx_type='RECEIVE_PO', reference_type='TEST', medicine=self.item,
                                       batch_number='ORS-1', cost_price=10, received_by=self.im, manufacturing_date=self.day - timedelta(days=9),
                                       expiry_date=self.day + timedelta(days=300))
        stock.take(b, 4, 'SALE_OTC', user=self.ph, reference_type='TEST')           # 40 to cost of issues
        self.batch = b
        # the movements and the balance happened "yesterday"
        PharmacyStockTransaction.all_movements.update(created_at=timezone.now() - timedelta(days=1))
        StockBalance.objects.update(opened_at=timezone.now() - timedelta(days=1))

    def switch(self, on=True):
        InventorySetting.objects.filter(key='postings_enabled').update(value=on)

    def map_all(self):
        from apps.inventory.models import InventoryPostingMap
        for role, acc in self.accounts.items():
            InventoryPostingMap.objects.filter(role=role).update(account=acc)

    def test_switched_off_by_default_and_enforced(self):
        from apps.inventory import postings
        self.assertIs(InventorySetting.objects.get(key='postings_enabled').value, False)
        self.assertIs(InventorySetting.objects.get(key='postings_production_approved').value, False)
        with self.assertRaises(postings.PostingBlocked):
            postings.post_day(self.day, self.im)
        from apps.inventory.models import DailyStockPosting
        self.assertEqual(DailyStockPosting.objects.count(), 0)

    def test_missing_mappings_block_with_a_clear_error(self):
        from apps.inventory import postings
        from apps.inventory.models import DailyStockPosting
        self.switch()
        with self.assertRaisesRegex(postings.PostingBlocked, 'No account mapped for'):
            postings.post_day(self.day, self.im)
        self.assertEqual(DailyStockPosting.objects.get().status, 'BLOCKED')   # the attempt is kept, nothing posted

    def test_production_accounts_refused_until_approved(self):
        from apps.accounting.models import ChartOfAccount
        from apps.inventory import postings
        from apps.inventory.models import InventoryPostingMap
        self.switch()
        self.map_all()
        real = ChartOfAccount.objects.create(code='1200', name='Inventory', type='asset')
        InventoryPostingMap.objects.filter(role='STOCK').update(account=real)
        with self.assertRaisesRegex(postings.PostingBlocked, 'Production accounts are not approved'):
            postings.post_day(self.day, self.im)

    def test_posts_once_balanced_and_reconciles(self):
        from apps.accounting.models import GLEntry
        from apps.inventory import postings
        self.switch()
        self.map_all()
        rec = postings.post_day(self.day, self.im)
        self.assertEqual((rec.status, rec.total_debit, rec.total_credit, rec.is_test), ('POSTED', 1000, 1000, True))  # netted: Dr stock 960 + cost 40 = Cr GRNI 1000
        lines = {l['role']: (Decimal(l['debit']), Decimal(l['credit'])) for l in rec.lines}
        self.assertEqual(lines['STOCK'], (Decimal('1000.00'), Decimal('40.00')))       # receipt in, sale out
        self.assertEqual(lines['COST_OF_ISSUES'], (Decimal('40.00'), Decimal('0.00')))
        self.assertTrue(postings.reconcile(self.day)['ok'])
        self.assertEqual(postings.gl_stock_value(self.day), Decimal('960.00'))         # = 96 units × ₹10
        n = GLEntry.objects.count()
        again = postings.post_day(self.day, self.im)                                   # duplicate run
        self.assertEqual((again.id, GLEntry.objects.count()), (rec.id, n))

    def test_unbalanced_summary_is_refused(self):
        from unittest import mock
        from apps.inventory import postings
        self.switch()
        self.map_all()
        bad = {'lines': [{'role': 'STOCK', 'debit': '100.00', 'credit': '0.00'}, {'role': 'GRNI', 'debit': '0.00', 'credit': '90.00'}],
               'counts': {}, 'transfer_net': '0.00', 'openings': []}
        with mock.patch('apps.inventory.postings.summarize', return_value=bad):
            with self.assertRaisesRegex(postings.PostingBlocked, 'does not balance'):
                postings.post_day(self.day, self.im)

    def test_retry_after_a_failure_part_way_posts_once(self):
        from unittest import mock
        from apps.accounting.models import GLEntry, Journal
        from apps.inventory import postings
        from apps.inventory.models import DailyStockPosting
        self.switch()
        self.map_all()
        with mock.patch('apps.accounting.services.JournalService.post_journal', side_effect=RuntimeError('ledger down')):
            with self.assertRaises(RuntimeError):
                postings.post_day(self.day, self.im)
        self.assertEqual((GLEntry.objects.count(), Journal.objects.count(), DailyStockPosting.objects.filter(status='POSTED').count()), (0, 0, 0))
        postings.post_day(self.day, self.im)
        self.assertEqual(DailyStockPosting.objects.filter(status='POSTED').count(), 1)

    def test_correction_is_a_reversing_journal(self):
        from apps.accounting.models import Journal
        from apps.inventory import postings
        self.switch()
        self.map_all()
        rec = postings.post_day(self.day, self.im)
        with self.assertRaises(ValueError):
            postings.reverse_day(self.day, self.im, 'no')
        postings.reverse_day(self.day, self.im, 'Wrong cost on a receipt')
        rec.refresh_from_db()
        original = Journal.objects.get(id=rec.journal_id)
        self.assertEqual((rec.status, original.status), ('REVERSED', 'posted'))       # the original stays, never deleted
        self.assertEqual(rec.reversal_journal.reversal_of_journal_id, original.id)
        self.assertEqual(postings.gl_stock_value(self.day), Decimal('0.00'))          # nets to zero
        again = postings.post_day(self.day, self.im)                                   # re-post after the correction
        self.assertEqual(again.status, 'POSTED')
        self.assertNotEqual(again.id, rec.id)
        self.assertTrue(postings.reconcile(self.day)['ok'])

    def test_reconciliation_failure_blocks_the_next_posting(self):
        from datetime import timedelta
        from unittest import mock
        from apps.accounting.models import GLEntry
        from apps.inventory import postings, stock
        self.switch()
        self.map_all()
        postings.post_day(self.day, self.im)
        e = GLEntry.objects.filter(account=self.accounts['STOCK']).first()   # something else hits the stock account
        GLEntry.objects.create(journal=e.journal, account=e.account, posting_date=self.day, period=e.period, debit=Decimal('5.00'), credit=0)
        self.assertFalse(postings.reconcile(self.day)['ok'])
        stock.take(self.batch, 1, 'SALE_OTC', user=self.ph, reference_type='TEST')   # today
        today = timezone.localdate()
        with mock.patch('apps.inventory.postings.timezone.localdate', return_value=today + timedelta(days=1)):
            with self.assertRaisesRegex(postings.PostingBlocked, 'Reconciliation failed before posting'):
                postings.post_day(today, self.im)

    def test_transfers_post_nothing_and_charge_nobody(self):
        from apps.billing.models import BillableChargeItem
        from apps.inventory import postings, requisitions as R
        from apps.inventory.models import PharmacyStockTransaction
        tr = R.send_transfer(self.im, 'PH-STORE', 'PH-CTR1', [(self.batch, 5)])
        R.receive_transfer(tr.id, self.ph)
        PharmacyStockTransaction.all_movements.filter(reference_type='STOCK_TRANSFER').update(created_at=timezone.now() - timedelta_days(1))
        s = postings.summarize(self.day)
        self.assertEqual(s['transfer_net'], '0.00')
        self.assertNotIn('TRANSFER_OUT', s['counts'])
        self.assertFalse(BillableChargeItem.objects.filter(source_reference_id=str(tr.id)).exists())


def timedelta_days(n):
    from datetime import timedelta
    return timedelta(days=n)


class Phase5CompleteTests(TestCase):
    """Phase 5 completed, still switched off: Accounts configures and approves the mapping (audited), department cost
    centres, explicit blocking, every transaction type, and the reconciliation report. TEST-INV- accounts only."""

    setUp = Phase5PreparedTests.setUp
    switch = Phase5PreparedTests.switch
    map_all = Phase5PreparedTests.map_all

    def people(self):
        self.am, self.fc = mk('am', RoleType.ACCOUNTS_MANAGER), mk('fc', RoleType.FINANCE_CONTROLLER)
        self.ae, self.aud = mk('ae', RoleType.ACCOUNTS_EXECUTIVE), mk('aud', RoleType.AUDITOR)

    def dept_cc(self, code='PHARMACY', cc_code='TEST-INV-CC-PH'):
        from apps.accounting.models import CostCenter
        from apps.inventory.models import DepartmentCostCenterMap
        cc = CostCenter.objects.create(code=cc_code, name='TEST cost centre')
        DepartmentCostCenterMap.objects.update_or_create(department=Department.objects.get(code=code), defaults={'cost_center': cc})
        return cc

    def yesterday(self):
        from apps.inventory.models import PharmacyStockTransaction
        PharmacyStockTransaction.all_movements.update(created_at=timezone.now() - timedelta_days(1))

    # ------------------------------------------------ configuration, permissions, audit

    def test_mapping_is_set_by_accounts_manager_with_history_and_audit(self):
        from apps.inventory import posting_config as C
        from apps.inventory.models import InventoryPostingMap, PostingConfigChange
        self.people()
        C.set_role_mapping(self.am, 'STOCK', self.accounts['STOCK'].id, reason='Test mapping for the trial')
        m = InventoryPostingMap.objects.get(role='STOCK')
        self.assertEqual((m.account_id, m.set_by_id, m.approval_status), (self.accounts['STOCK'].id, self.am.id, 'PENDING_APPROVAL'))
        h = PostingConfigChange.objects.get()
        self.assertEqual((h.kind, h.key, h.action, h.previous['account'], h.new['account'], h.changed_by_id),
                         ('ROLE_MAP', 'STOCK', 'SET', None, 'TEST-INV-STOCK', self.am.id))
        self.assertTrue(AuditLog.objects.filter(action='INVENTORY_POSTING_CONFIG_SET', entity_id='STOCK').exists())
        C.set_role_mapping(self.am, 'STOCK', None, reason='Clearing the test mapping')
        self.assertEqual(PostingConfigChange.objects.filter(action='CLEAR').get().previous['account'], 'TEST-INV-STOCK')

    def test_unauthorised_users_cannot_change_or_approve(self):
        from apps.inventory import posting_config as C
        self.people()
        for u in (self.ae, self.aud, self.ph, self.im):
            with self.assertRaises(PermissionError):
                C.set_role_mapping(u, 'STOCK', self.accounts['STOCK'].id, reason='Should be refused')
        C.set_role_mapping(self.am, 'STOCK', self.accounts['STOCK'].id, reason='Test mapping for the trial')
        with self.assertRaises(PermissionError):
            C.approve(self.am, 'ROLE_MAP', 'STOCK', reason='Manager is not a checker')
        with self.assertRaises(ValueError):
            C.set_role_mapping(self.am, 'GRNI', self.accounts['GRNI'].id, reason='')   # a reason is required

    def test_maker_cannot_approve_own_mapping_and_a_change_resets_approval(self):
        from apps.inventory import posting_config as C
        from apps.inventory.models import InventoryPostingMap
        self.people()
        C.set_role_mapping(self.fc, 'STOCK', self.accounts['STOCK'].id, reason='Controller sets it')
        with self.assertRaisesRegex(PermissionError, 'maker-checker'):
            C.approve(self.fc, 'ROLE_MAP', 'STOCK', reason='Approving my own')
        C.set_role_mapping(self.am, 'STOCK', self.accounts['STOCK'].id, reason='Manager sets it')
        C.approve(self.fc, 'ROLE_MAP', 'STOCK', reason='Checked against the decision')
        self.assertEqual(InventoryPostingMap.objects.get(role='STOCK').approval_status, 'APPROVED')
        C.set_role_mapping(self.am, 'STOCK', self.accounts['STOCK'].id, reason='Changed again')
        self.assertEqual(InventoryPostingMap.objects.get(role='STOCK').approval_status, 'PENDING_APPROVAL')

    def test_incompatible_inactive_header_and_duplicate_accounts_are_refused(self):
        from apps.accounting.models import ChartOfAccount
        from apps.inventory import posting_config as C
        self.people()
        with self.assertRaisesRegex(ValueError, 'needs asset'):
            C.set_role_mapping(self.am, 'STOCK', self.accounts['COST_OF_ISSUES'].id, reason='Expense to stock')
        closed = ChartOfAccount.objects.create(code='TEST-INV-CLOSED', name='closed', type='asset', active=False)
        with self.assertRaisesRegex(ValueError, 'inactive'):
            C.set_role_mapping(self.am, 'STOCK', closed.id, reason='Closed account')
        header = ChartOfAccount.objects.create(code='TEST-INV-HDR', name='header', type='asset', is_postable=False)
        with self.assertRaisesRegex(ValueError, 'not postable'):
            C.set_role_mapping(self.am, 'STOCK', header.id, reason='Header account')
        C.set_role_mapping(self.am, 'COST_OF_ISSUES', self.accounts['COST_OF_ISSUES'].id, reason='Cost of issues')
        with self.assertRaisesRegex(ValueError, 'already mapped'):
            C.set_role_mapping(self.am, 'WRITE_OFF_EXPENSE', self.accounts['COST_OF_ISSUES'].id, reason='Same account twice')

    def test_validation_lists_missing_inactive_and_pending(self):
        from apps.accounting.models import ChartOfAccount
        from apps.inventory import posting_config as C
        issues = C.validate_config()
        self.assertTrue(any(i['key'] == 'STOCK' and i['severity'] == 'error' and 'no account' in i['message'] for i in issues))
        self.assertTrue(any(i['key'] == 'TAX_INPUT' and i['severity'] == 'pending' for i in issues))
        self.assertTrue(any(i['kind'] == 'DEPT_COST_CENTER' and i['key'] == 'PHARMACY' for i in issues))
        self.map_all()
        ChartOfAccount.objects.filter(code='TEST-INV-STOCK').update(active=False)     # closed after mapping
        self.assertTrue(any(i['key'] == 'STOCK' and 'inactive' in i['message'] for i in C.validate_config()))
        real = ChartOfAccount.objects.create(code='9999', name='Real', type='expense')
        from apps.inventory.models import InventoryPostingMap
        InventoryPostingMap.objects.filter(role='TAX_INPUT').update(account=real)       # wrong type, and mixed with test
        msgs = ' | '.join(i['message'] for i in C.validate_config())
        self.assertIn('needs asset', msgs)
        self.assertIn('mixed', msgs)

    def test_api_permissions_and_payload(self):
        self.people()
        c = APIClient()
        c.force_authenticate(self.ph)
        self.assertEqual(c.get('/api/v1/inventory/accounts-link').status_code, 403)
        c.force_authenticate(self.aud)
        r = c.get('/api/v1/inventory/accounts-link')
        self.assertEqual(r.status_code, 200)
        self.assertEqual((r.data['canConfigure'], r.data['canApprove']), (False, False))
        self.assertEqual(r.data['switches'], {'postingsEnabled': False, 'productionApproved': False})
        self.assertEqual(len(r.data['roles']), 9)
        self.assertEqual(c.post('/api/v1/inventory/accounts-link/mappings', {'role': 'STOCK', 'accountId': str(self.accounts['STOCK'].id),
                                                                         'reason': 'auditor tries'}, format='json').status_code, 403)
        c.force_authenticate(self.am)
        r = c.post('/api/v1/inventory/accounts-link/mappings', {'role': 'STOCK', 'accountId': str(self.accounts['STOCK'].id),
                                                            'reason': 'Test mapping'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        r = c.post('/api/v1/inventory/accounts-link/mappings', {'role': 'STOCK', 'accountId': str(self.accounts['GRNI'].id),
                                                            'reason': 'Wrong type'}, format='json')
        self.assertEqual(r.status_code, 400)
        dept = Department.objects.get(code='LAB')
        cc = self.dept_cc('PHARMACY')
        r = c.post('/api/v1/inventory/accounts-link/cost-centres', {'departmentId': str(dept.id), 'costCenterId': str(cc.id),
                                                                'reason': 'Lab cost centre'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        c.force_authenticate(self.fc)
        self.assertEqual(c.post('/api/v1/inventory/accounts-link/approve', {'kind': 'DEPT_COST_CENTER', 'key': 'LAB', 'reason': 'Checked'},
                                format='json').status_code, 200)
        r = c.get('/api/v1/inventory/accounts-link')
        self.assertEqual(len(r.data['history']), 3)
        self.assertEqual(r.data['switches'], {'postingsEnabled': False, 'productionApproved': False})   # untouched by any of it

    # ------------------------------------------------ posting

    def test_consumption_needs_a_department_cost_centre_and_carries_it(self):
        from apps.accounting.models import GLEntry
        from apps.inventory import postings, stock
        stock.take(self.batch, 3, 'CONSUMPTION', user=self.im, reference_type='TEST')
        self.yesterday()
        self.switch()
        self.map_all()
        with self.assertRaisesRegex(postings.PostingBlocked, 'No cost centre mapped for department PHARMACY'):
            postings.post_day(self.day, self.im)
        cc = self.dept_cc()
        rec = postings.post_day(self.day, self.im)
        line = next(l for l in rec.lines if l['role'] == 'CONSUMPTION_EXPENSE')
        self.assertEqual((line['department'], line['debit']), ('PHARMACY', '30.00'))
        self.assertTrue(GLEntry.objects.filter(account=self.accounts['CONSUMPTION_EXPENSE'], cost_center=cc, debit=Decimal('30.00')).exists())

    def test_every_transaction_type_posts_to_its_role(self):
        from apps.inventory import postings, stock
        stock.put(self.batch, 2, 'RETURN_RESTOCK', user=self.ph, reference_type='TEST')                # +20 back
        stock.take(self.batch, 1, 'DISPENSE_OPD', user=self.ph, reference_type='TEST')                 # 10 issued
        stock.take(self.batch, 1, 'ISSUE_IPD', user=self.ph, reference_type='TEST')                    # 10 issued
        stock.take(self.batch, 3, 'CONSUMPTION', user=self.im, reference_type='TEST')                  # 30 used
        stock.take(self.batch, 5, 'EXPIRED_DISPOSAL', user=self.im, reference_type='TEST')             # 50 written off
        stock.take(self.batch, 6, 'RETURN_QUARANTINE', user=self.im, reference_type='TEST')            # 60 to supplier
        stock.count_to(self.batch, 80, 'AUDIT_ADJUSTMENT', user=self.im, reference_type='TEST')        # 96+2-16=82 → 80: loss 20
        self.yesterday()
        self.switch()
        self.map_all()
        self.dept_cc()
        rec = postings.post_day(self.day, self.im)
        net = {}
        for l in rec.lines:
            net[l['role']] = net.get(l['role'], Decimal('0')) + Decimal(l['debit']) - Decimal(l['credit'])
        self.assertEqual(net['GRNI'], Decimal('-1000.00'))
        self.assertEqual(net['COST_OF_ISSUES'], Decimal('40.00') + Decimal('20.00') - Decimal('20.00'))
        self.assertEqual(net['CONSUMPTION_EXPENSE'], Decimal('30.00'))
        self.assertEqual(net['WRITE_OFF_EXPENSE'], Decimal('50.00'))
        self.assertEqual(net['PURCHASE_RETURNS'], Decimal('60.00'))
        self.assertEqual(net['STOCK_ADJUSTMENT'], Decimal('20.00'))
        self.assertEqual(net['STOCK'], Decimal('800.00'))                              # 80 units × ₹10
        self.assertEqual(sum(net.values()), 0)
        self.assertTrue(postings.reconcile(self.day)['ok'])

    def test_opening_stock_posts_to_opening_balance_once(self):
        from apps.inventory import postings
        from apps.inventory.models import PharmacyBatch
        # 7 units held before the ledger began (taken over at go-live): opening 7 + movements 96 = balance 103
        StockBalance.objects.filter(batch=self.batch).update(opening_quantity=7, quantity=103)
        PharmacyBatch.all_batches.filter(id=self.batch.id).update(available_quantity=103)
        self.switch()
        self.map_all()
        rec = postings.post_day(self.day, self.im)
        ob = next(l for l in rec.lines if l['role'] == 'OPENING_BALANCE')
        self.assertEqual(ob['credit'], '70.00')
        self.assertTrue(StockBalance.objects.get(batch=self.batch).opening_posted_on)

    def test_unsupported_movement_type_is_blocked_explicitly(self):
        from unittest import mock
        from apps.inventory import postings
        from apps.inventory.models import DailyStockPosting
        self.switch()
        self.map_all()
        rules = {k: v for k, v in postings.RULES.items() if k != 'SALE_OTC'}
        with mock.patch.object(postings, 'RULES', rules):
            with self.assertRaisesRegex(postings.PostingBlocked, 'no posting rule.*SALE_OTC'):
                postings.post_day(self.day, self.im)
        self.assertIn('SALE_OTC', DailyStockPosting.objects.get(status='BLOCKED').error)

    def test_account_closed_after_mapping_blocks_posting(self):
        from apps.accounting.models import ChartOfAccount
        from apps.inventory import postings
        self.switch()
        self.map_all()
        ChartOfAccount.objects.filter(code='TEST-INV-GRNI').update(active=False)
        with self.assertRaisesRegex(postings.PostingBlocked, 'closed or not postable'):
            postings.post_day(self.day, self.im)

    def test_approved_real_mapping_still_blocked_while_production_is_off(self):
        from apps.accounting.models import ChartOfAccount
        from apps.inventory import posting_config as C, postings
        from apps.inventory.models import InventoryPostingMap
        self.people()
        self.switch()
        for role, kind in [('STOCK', 'asset'), ('GRNI', 'liability'), ('COST_OF_ISSUES', 'expense')]:
            acc = ChartOfAccount.objects.create(code=f'LOCAL-{role}', name=f'local {role}', type=kind)
            C.set_role_mapping(self.am, role, acc.id, reason='Simulated real account (local only)')
            C.approve(self.fc, 'ROLE_MAP', role, reason='Simulated approval')
        self.assertEqual(InventoryPostingMap.objects.filter(approval_status='APPROVED').count(), 3)
        with self.assertRaisesRegex(postings.PostingBlocked, 'Production accounts are not approved'):
            postings.post_day(self.day, self.im)
        self.assertIs(InventorySetting.objects.get(key='postings_production_approved').value, False)

    def test_failed_ledger_check_rolls_back(self):
        from unittest import mock
        from apps.accounting.models import GLEntry, Journal
        from apps.inventory import postings
        from apps.inventory.models import DailyStockPosting
        self.switch()
        self.map_all()
        with mock.patch('apps.inventory.postings._check_journal', side_effect=postings.PostingBlocked('ledger mismatch')):
            with self.assertRaises(postings.PostingBlocked):
                postings.post_day(self.day, self.im)
        self.assertEqual((GLEntry.objects.count(), Journal.objects.count()), (0, 0))
        self.assertEqual(DailyStockPosting.objects.get().status, 'BLOCKED')
        self.assertEqual(postings.post_day(self.day, self.im).status, 'POSTED')       # safe retry

    # ------------------------------------------------ reconciliation report

    def test_reconciliation_report_success_then_discrepancy_with_cause(self):
        from apps.accounting.models import GLEntry
        from apps.inventory import postings
        r = postings.reconciliation_report(self.day, self.day)
        self.assertEqual(r['status'], 'NOT_STARTED')
        self.switch()
        self.map_all()
        postings.post_day(self.day, self.im)
        r = postings.reconciliation_report(self.day, self.day)
        self.assertEqual((r['status'], r['difference'], r['ledger']['closing']), ('RECONCILED', '0.00', '960.00'))
        self.assertEqual((r['ledger']['movements']['receipts'], r['ledger']['movements']['issues']), ('1000.00', '-40.00'))
        self.assertEqual((r['unposted_days'], r['duplicates'], r['invalid_journals']), ([], [], []))
        e = GLEntry.objects.filter(account=self.accounts['STOCK']).first()
        GLEntry.objects.create(journal=e.journal, account=e.account, posting_date=self.day, period=e.period, debit=Decimal('5.00'), credit=0)
        r = postings.reconciliation_report(self.day, self.day)
        self.assertEqual((r['status'], r['difference']), ('DISCREPANCY', '-5.00'))
        self.assertTrue(r['invalid_journals'])                                         # that journal no longer balances
        self.assertTrue(any('not explained by unposted days' in c for c in r['causes']))
        self.assertEqual(GLEntry.objects.filter(debit=Decimal('5.00')).count(), 1)    # reported, never corrected

    def test_reconciliation_report_lists_unposted_and_blocked_days(self):
        from apps.inventory import postings
        self.switch()
        with self.assertRaises(postings.PostingBlocked):
            postings.post_day(self.day, self.im)                                       # nothing mapped
        r = postings.reconciliation_report(self.day, self.day)
        self.assertEqual(r['unposted_days'], [str(self.day)])
        self.assertIn('No account mapped', r['blocked'][0]['error'])
        self.assertTrue(r['configuration_errors'])
        with self.assertRaises(ValueError):
            postings.reconciliation_report(self.day, self.day - timedelta_days(1))


class StorekeeperTests(TestCase):
    """The Storekeeper login: works the central stores (receive deliveries, issue requisitions, receive transfers,
    count), never the vault, never approves, never orders, and never receives what they ordered."""

    def setUp(self):
        from datetime import date, timedelta
        from apps.inventory.models import PharmacyMedicine, PharmacySupplier
        self.admin = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.im = mk('im', RoleType.INVENTORY_MANAGER)
        self.sk = mk('sk', RoleType.STOREKEEPER)
        self.ph = mk('ph', RoleType.PHARMACIST)
        self.proc = mk('proc', RoleType.NURSE)
        access.assign_profile(self.proc, InventoryProfile.PROCUREMENT, self.admin, 'Purchasing desk')
        self.sup = PharmacySupplier.objects.create(supplier_code='S1', name='Acme', phone='1', drug_license_number='DL')
        self.item = PharmacyMedicine.objects.create(item_code='GLV', name='Gloves', unit_price=20, cost_price=10, default_supplier=self.sup)
        self.exp = (date.today() + timedelta(days=400)).isoformat()
        self.c = APIClient()

    def order(self, qty=100):
        """An issued order for the Central Store (an Inventory purchase)."""
        from apps.pharmacy.services import PharmacyProcurementService as P
        pr = P.create_purchase_request(self.item.id, qty, self.sup.id, self.im, department_code='INVENTORY')
        P.transition_pr(pr.id, 'submit', self.im)
        P.transition_pr(pr.id, 'approve', self.admin)
        P.transition_pr(pr.id, 'issue_po', self.proc)
        return pr.purchase_orders.get()

    def deliver(self, po, qty, who=None, batch='GLV-A'):
        from apps.inventory.purchasing import record_po_delivery
        line = po.items.get()
        return record_po_delivery(who or self.sk, po.id, 'INV-7781', [{'po_item_id': str(line.id), 'quantity': qty,
                                                                      'batch_number': batch, 'expiry_date': self.exp}])

    def test_storekeeper_role_works_central_store_only(self):
        from apps.inventory.models import InventoryLocation
        access.check_location_access(self.sk, InventoryLocation.objects.get(code='CS'))
        access.check_location_access(self.sk, InventoryLocation.objects.get(code='CS'), 'count')
        for code in ('PH-VAULT', 'PH-STORE', 'LAB-STORE'):
            with self.assertRaises(PermissionError):
                access.check_location_access(self.sk, InventoryLocation.objects.get(code=code))

    def test_records_a_partial_delivery_then_the_rest(self):
        from apps.inventory import stock
        from apps.inventory.purchasing import po_outstanding
        from apps.pharmacy.services import PharmacyProcurementService as P
        po = self.order(100)
        g1 = self.deliver(po, 60)
        self.assertEqual((g1.status, g1.receive_location.code, g1.lines.get().batch_number), ('Pending QC', 'CS', 'GLV-A'))
        self.assertEqual(list(po_outstanding(po).values()), [40])
        with self.assertRaisesRegex(ValueError, 'only 40 still on order'):
            self.deliver(po, 41)
        P.post_goods_receipt(g1.id, self.im, {'quantity': True, 'expiry': True})      # inspected by someone else
        po.refresh_from_db()
        self.assertEqual((po.status, po.items.get().received_quantity), ('PARTIALLY_RECEIVED', 60))
        g2 = self.deliver(po, 40, batch='GLV-B')
        P.post_goods_receipt(g2.id, self.sk, {'quantity': True, 'expiry': True})
        po.refresh_from_db()
        self.assertEqual((po.status, po.items.get().received_quantity), ('COMPLETED', 100))
        from django.db.models import Sum
        self.assertEqual(StockBalance.objects.filter(location__code='CS', batch__medicine=self.item).aggregate(q=Sum('quantity'))['q'], 100)
        self.assertEqual(stock.check_balances(), [])

    def test_delivery_rules(self):
        from datetime import date
        from apps.inventory.purchasing import record_po_delivery
        po = self.order(10)
        line = po.items.get()
        with self.assertRaises(PermissionError):
            self.deliver(po, 5, who=self.proc)                     # the issuer of the order never receives it
        with self.assertRaises(PermissionError):
            self.deliver(po, 5, who=self.ph)                       # no rights at the Central Store
        bad = [({'batch_number': '', 'expiry_date': self.exp}, 'batch number'),
               ({'batch_number': 'X', 'expiry_date': str(date.today())}, 'already expired'),
               ({'batch_number': 'X', 'expiry_date': 'soon'}, 'expiry date')]
        for extra, msg in bad:
            with self.assertRaisesRegex(ValueError, msg):
                record_po_delivery(self.sk, po.id, 'INV-1', [{'po_item_id': str(line.id), 'quantity': 5, **extra}])
        with self.assertRaisesRegex(ValueError, 'invoice'):
            record_po_delivery(self.sk, po.id, '', [{'po_item_id': str(line.id), 'quantity': 5, 'batch_number': 'X', 'expiry_date': self.exp}])

    def test_storekeeper_issues_and_receives_but_never_approves(self):
        from apps.inventory import requisitions as R, stock
        from apps.pharmacy.services import PharmacyProcurementService as P
        po = self.order(50)
        P.post_goods_receipt(self.deliver(po, 50).id, self.im, {'quantity': True})
        req = R.raise_requisition(self.ph, 'CS', 'PH-STORE', [{'item_id': str(self.item.id), 'quantity': 20}], 'Ward restock')
        with self.assertRaises(PermissionError):
            R.approve(req.id, self.sk)                              # a storekeeper holds no approval level
        R.approve(req.id, self.im)
        tr = R.send_requisition(req.id, self.sk)                    # picks FEFO at the store and sends
        self.assertEqual(tr.from_location.code, 'CS')
        R.receive_transfer(tr.id, self.ph)
        back = R.send_transfer(self.ph, 'PH-STORE', 'CS', [(tr.lines.get().batch, 5)])
        R.receive_transfer(back.id, self.sk)                        # receives what comes back to the store
        self.assertEqual(stock.check_balances(), [])

    def test_storekeeper_counts_at_the_store(self):
        from apps.inventory.counts import raise_count
        from apps.inventory.models import PharmacyBatch
        from apps.pharmacy.services import PharmacyProcurementService as P
        po = self.order(30)
        P.post_goods_receipt(self.deliver(po, 30).id, self.im, {'quantity': True})
        b = PharmacyBatch.all_batches.get(batch_number='GLV-A')
        a = raise_count(self.sk, b.id, 'CS', 29, 'Cycle count', '')
        self.assertEqual(a.quantity_delta, -1)
        self.c.force_authenticate(self.sk)
        r = self.c.get('/api/v1/inventory/counts', {'location': 'CS'})
        self.assertEqual((r.status_code, r.data[0]['number'], r.data[0]['difference']), (200, a.adjustment_number, -1))

    def test_delivery_api(self):
        po = self.order(10)
        line = po.items.get()
        self.c.force_authenticate(self.sk)
        r = self.c.get('/api/v1/inventory/purchase-orders')
        row = next(o for o in r.data if o['id'] == str(po.id))
        self.assertEqual((row['receive_location'], row['lines'][0]['outstanding'], row['lines'][0]['id']), ('CS', 10, str(line.id)))
        r = self.c.post(f'/api/v1/inventory/purchase-orders/{po.id}/deliveries',
                        {'invoice_number': 'INV-9', 'lines': [{'po_item_id': str(line.id), 'quantity': 10, 'batch_number': 'B1',
                                                               'expiry_date': self.exp}]}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['status'], r.data['location'], r.data['lines'][0]['batch']), ('Pending QC', 'CS', 'B1'))
        self.c.force_authenticate(self.proc)
        r = self.c.post(f'/api/v1/inventory/purchase-orders/{po.id}/deliveries', {'invoice_number': 'INV-9', 'lines': []}, format='json')
        self.assertEqual(r.status_code, 403)


class ProcurementOfficerTests(TestCase):
    """The Procurement Officer login: orders approved requests on agreed terms (supplier, promised date, prices within
    the tolerance), follows up and reschedules, cancels an order nothing arrived on, and reads supplier performance.
    Never approves, never receives what they ordered, never moves stock."""

    def setUp(self):
        from datetime import date, timedelta
        from apps.inventory.models import PharmacyMedicine, PharmacySupplier
        self.admin = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.im = mk('im', RoleType.INVENTORY_MANAGER)
        self.po_officer = mk('po', RoleType.PROCUREMENT_OFFICER)
        self.sk = mk('sk', RoleType.STOREKEEPER)
        self.sup = PharmacySupplier.objects.create(supplier_code='S1', name='Acme', phone='1', drug_license_number='DL', lead_time_days=5)
        self.sup2 = PharmacySupplier.objects.create(supplier_code='S2', name='Beta', phone='2', drug_license_number='DL2')
        self.item = PharmacyMedicine.objects.create(item_code='GLV', name='Gloves', unit_price=20, cost_price=10, default_supplier=self.sup)
        self.soon = (date.today() + timedelta(days=4)).isoformat()
        self.c = APIClient()

    def approved(self, qty=100, cost=10):
        from apps.pharmacy.services import PharmacyProcurementService as P
        pr = P.create_purchase_request(self.item.id, qty, self.sup.id, self.im, department_code='INVENTORY')
        pr.items.update(estimated_unit_cost=cost)
        P.transition_pr(pr.id, 'submit', self.im)
        P.transition_pr(pr.id, 'approve', self.admin)
        return pr

    def issue(self, pr, **terms):
        from apps.pharmacy.services import PharmacyProcurementService as P
        return P.transition_pr(pr.id, 'issue_po', self.po_officer, '', terms)

    def test_officer_role_issues_on_agreed_terms(self):
        pr = self.approved()
        line = pr.items.get()
        self.issue(pr, supplier_id=str(self.sup2.id), expected_date=self.soon, prices={str(line.id): '10.50'})
        po = pr.purchase_orders.get()
        self.assertEqual((po.supplier_id, str(po.expected_delivery_date), str(po.items.get().agreed_unit_price), str(po.total_order_amount)),
                         (self.sup2.id, self.soon, '10.50', '1050.00'))
        self.assertEqual(po.approved_by_id, self.po_officer.id)

    def test_terms_are_checked(self):
        from datetime import date, timedelta
        pr = self.approved()
        line = pr.items.get()
        with self.assertRaisesRegex(ValueError, 'more than 10% above'):
            self.issue(pr, prices={str(line.id): '11.01'})                     # 1,101 > 1,000 + 10%
        with self.assertRaisesRegex(ValueError, 'in the past'):
            self.issue(pr, expected_date=(date.today() - timedelta(days=1)).isoformat())
        with self.assertRaisesRegex(ValueError, 'negative'):
            self.issue(pr, prices={str(line.id): '-1'})
        self.sup2.is_active = False
        self.sup2.save()
        with self.assertRaisesRegex(ValueError, 'not an active supplier'):
            self.issue(pr, supplier_id=str(self.sup2.id))
        self.issue(pr, prices={str(line.id): '11.00'})                         # exactly +10% is allowed
        self.assertEqual(str(pr.purchase_orders.get().total_order_amount), '1100.00')

    def test_no_date_sent_records_no_promise(self):
        """10 Dec 2026 (gap §30.8 I2): with no promised date the order keeps none; the server never invents one."""
        pr = self.approved()
        self.issue(pr)
        self.assertIsNone(pr.purchase_orders.get().expected_delivery_date)

    def test_officer_never_approves_receives_or_moves_stock(self):
        from apps.inventory.models import InventoryLocation
        from apps.inventory.purchasing import record_po_delivery
        from apps.pharmacy.services import PharmacyProcurementService as P
        pr = P.create_purchase_request(self.item.id, 10, self.sup.id, self.im, department_code='INVENTORY')
        P.transition_pr(pr.id, 'submit', self.im)
        with self.assertRaises(PermissionError):
            P.transition_pr(pr.id, 'approve', self.po_officer)
        P.transition_pr(pr.id, 'approve', self.admin)
        self.issue(pr)
        po = pr.purchase_orders.get()
        with self.assertRaises(PermissionError):
            record_po_delivery(self.po_officer, po.id, 'INV-1', [{'po_item_id': str(po.items.get().id), 'quantity': 1,
                                                                  'batch_number': 'B', 'expiry_date': self.soon}])
        with self.assertRaises(PermissionError):
            access.check_location_access(self.po_officer, InventoryLocation.objects.get(code='CS'))
        with self.assertRaises(PermissionError):                               # only a Procurement Officer orders
            P.transition_pr(self.approved().id, 'issue_po', self.sk)

    def test_reschedule_and_cancel(self):
        from datetime import date, timedelta
        from apps.inventory import purchasing as PU
        from apps.inventory.purchasing import record_po_delivery
        pr = self.approved()
        self.issue(pr)
        po = pr.purchase_orders.get()
        later = (date.today() + timedelta(days=12)).isoformat()
        with self.assertRaises(PermissionError):
            PU.reschedule_po(self.im, po.id, later, 'Supplier delayed')
        with self.assertRaisesRegex(ValueError, 'Say why'):
            PU.reschedule_po(self.po_officer, po.id, later, '')
        PU.reschedule_po(self.po_officer, po.id, later, 'Supplier: stock arrives next week')
        po.refresh_from_db()
        self.assertEqual(str(po.expected_delivery_date), later)
        self.assertIn('Supplier: stock arrives next week', po.notes)
        self.assertTrue(AuditLog.objects.filter(action='PO_RESCHEDULED').exists())
        PU.cancel_po(self.po_officer, po.id, 'Supplier cannot supply')
        po.refresh_from_db()
        pr.refresh_from_db()
        self.assertEqual((po.status, pr.status), ('CANCELLED', 'Approved'))   # can be ordered again
        self.issue(pr, supplier_id=str(self.sup2.id))
        po2 = pr.purchase_orders.exclude(id=po.id).get()
        record_po_delivery(self.sk, po2.id, 'INV-1', [{'po_item_id': str(po2.items.get().id), 'quantity': 5,
                                                       'batch_number': 'B', 'expiry_date': self.soon}])
        with self.assertRaisesRegex(ValueError, 'already been received'):
            PU.cancel_po(self.po_officer, po2.id, 'Too late to cancel')

    def test_supplier_performance_and_last_paid(self):
        from apps.inventory.purchasing import record_po_delivery
        from apps.pharmacy.services import PharmacyProcurementService as P
        pr = self.approved(qty=10, cost=10)
        self.issue(pr, expected_date=self.soon, prices={str(pr.items.get().id): '9.50'})
        po = pr.purchase_orders.get()
        g = record_po_delivery(self.sk, po.id, 'INV-1', [{'po_item_id': str(po.items.get().id), 'quantity': 10,
                                                          'batch_number': 'B', 'expiry_date': self.soon}])
        P.post_goods_receipt(g.id, self.im, {'quantity': True})
        self.c.force_authenticate(self.po_officer)
        r = self.c.get('/api/v1/inventory/suppliers/performance')
        acme = next(s for s in r.data if s['code'] == 'S1')
        self.assertEqual((acme['deliveries'], acme['on_time_pct'], acme['orders_open'], acme['spend_90d']), (1, 100, 0, '95.00'))
        self.assertEqual(acme['last_prices'][0]['price'], '9.50')
        pr2 = self.approved()
        r = self.c.get('/api/v1/inventory/purchase-requests')
        row = next(p for p in r.data if p['id'] == str(pr2.id))
        self.assertEqual(row['lines'][0]['last_paid']['price'], '9.50')

    def test_issue_api(self):
        pr = self.approved()
        line = pr.items.get()
        self.c.force_authenticate(self.im)
        r = self.c.post(f'/api/v1/inventory/purchase-requests/{pr.id}/issue-po', {'prices': {str(line.id): '10'}}, format='json')
        self.assertEqual(r.status_code, 403)
        self.c.force_authenticate(self.po_officer)
        r = self.c.post(f'/api/v1/inventory/purchase-requests/{pr.id}/issue-po',
                        {'supplier_id': str(self.sup.id), 'expected_date': self.soon, 'prices': {str(line.id): '10'}, 'note': 'Rate agreed by phone'},
                        format='json')
        self.assertEqual((r.status_code, r.data['status']), (200, 'PO issued'))
        po = pr.purchase_orders.get()
        r = self.c.post(f'/api/v1/inventory/purchase-orders/{po.id}/cancel', {'reason': 'Duplicate order'}, format='json')
        self.assertEqual(r.status_code, 200)


class StockControllerTests(TestCase):
    """The Stock Controller login: counts any store (never the vault, never moves stock, never approves a count — their
    own or anyone's), and reads the count plan, stock health and the ledger check."""

    def setUp(self):
        from datetime import date, timedelta
        from apps.inventory import stock
        from apps.inventory.models import PharmacyMedicine
        self.im = mk('im', RoleType.INVENTORY_MANAGER)
        self.sc = mk('sc', RoleType.STOCK_CONTROLLER)
        self.big = PharmacyMedicine.objects.create(item_code='BIG', name='Implant', unit_price=900, cost_price=500)
        self.small = PharmacyMedicine.objects.create(item_code='SML', name='Swab', unit_price=2, cost_price=1)
        exp = date.today() + timedelta(days=200)
        self.b_big, _ = stock.receive_new_batch(user=self.im, quantity=100, tx_type='RECEIVE_PO', reference_type='TEST', medicine=self.big,
                                                batch_number='IMP-1', cost_price=500, received_by=self.im, location='CS',
                                                manufacturing_date=date.today(), expiry_date=exp)
        self.b_small, _ = stock.receive_new_batch(user=self.im, quantity=100, tx_type='RECEIVE_PO', reference_type='TEST', medicine=self.small,
                                                  batch_number='SWB-1', cost_price=1, received_by=self.im, location='PH-STORE',
                                                  manufacturing_date=date.today(), expiry_date=date.today() + timedelta(days=20))
        self.c = APIClient()

    def test_counts_any_store_but_never_moves_or_enters_the_vault(self):
        from apps.inventory import stock
        from apps.inventory.models import InventoryLocation
        for code in ('CS', 'PH-STORE', 'LAB-STORE'):
            access.check_location_access(self.sc, InventoryLocation.objects.get(code=code), 'count')
        with self.assertRaises(PermissionError):
            access.check_location_access(self.sc, InventoryLocation.objects.get(code='PH-VAULT'), 'count')
        with self.assertRaises(PermissionError):
            access.check_location_access(self.sc, InventoryLocation.objects.get(code='CS'))      # moving stock
        with self.assertRaises(PermissionError):
            stock.take(self.b_big, 1, 'CONSUMPTION', user=self.sc, reference_type='TEST', location='CS')

    def test_counts_post_or_wait_and_the_controller_never_approves(self):
        from apps.inventory.counts import decide_count, raise_count
        small = raise_count(self.sc, self.b_small.id, 'PH-STORE', 98, 'Cycle count')        # ₹2 difference: posts at once
        self.assertEqual((small.status, small.quantity_delta), ('Posted', -2))
        big = raise_count(self.sc, self.b_big.id, 'CS', 80, 'Cycle count')                 # ₹10,000: waits
        self.assertEqual(big.status, 'Pending approval')
        with self.assertRaises(PermissionError):
            decide_count(big.id, self.sc, True)                                             # their own
        other = mk('sc2', RoleType.STOCK_CONTROLLER)
        with self.assertRaises(PermissionError):
            decide_count(big.id, other, True)                                               # no approval level
        decide_count(big.id, self.im, True)
        big.refresh_from_db()
        self.assertEqual(big.status, 'Posted')

    def test_stock_control_plan(self):
        from apps.inventory.counts import raise_count
        self.c.force_authenticate(self.sc)
        r = self.c.get('/api/v1/inventory/stock-control')
        self.assertEqual(r.status_code, 200)
        rows = {x['batch']: x for x in r.data['balances']}
        self.assertEqual((rows['IMP-1']['class'], rows['SWB-1']['class']), ('A', 'C'))
        self.assertEqual((rows['IMP-1']['value'], rows['IMP-1']['location'], rows['IMP-1']['last_counted']), ('50000.00', 'CS', None))
        self.assertTrue(r.data['ledger']['ok'])
        raise_count(self.sc, self.b_small.id, 'PH-STORE', 100, 'Cycle count')
        r = self.c.get('/api/v1/inventory/stock-control')
        row = next(x for x in r.data['balances'] if x['batch'] == 'SWB-1')
        self.assertTrue(row['last_count_number'].startswith('CNT-'))
        r = self.c.get('/api/v1/inventory/counts')
        self.assertEqual((r.data[0]['code'], r.data[0]['value']), ('SML', '0.00'))


class InventoryDeptAdminTests(TestCase):
    """The Inventory Department Admin (a Department Admin assigned to INVENTORY): approves up to ₹1,00,000 — requisitions,
    counts, emergency purchases and now non-Pharmacy purchase requests — sets budgets and reorder rules, and reads the team
    and the audit trail. Never approves their own; never Pharmacy's purchases."""

    def setUp(self):
        from datetime import date, timedelta
        from apps.inventory import stock
        from apps.inventory.models import PharmacyMedicine, PharmacySupplier
        self.admin = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.ida = mk('ida', RoleType.DEPARTMENT_ADMIN)
        org_access.assign(self.ida, 'INVENTORY', self.admin, 'Inventory Department Admin')
        self.im = mk('im', RoleType.INVENTORY_MANAGER)
        self.sk = mk('sk', RoleType.STOREKEEPER)
        self.sc = mk('sc', RoleType.STOCK_CONTROLLER)
        self.ph = mk('ph', RoleType.PHARMACIST)
        self.sup = PharmacySupplier.objects.create(supplier_code='S1', name='Acme', phone='1', drug_license_number='DL')
        self.item = PharmacyMedicine.objects.create(item_code='GLV', name='Gloves', unit_price=20, cost_price=400, default_supplier=self.sup)
        self.batch, _ = stock.receive_new_batch(user=self.im, quantity=200, tx_type='RECEIVE_PO', reference_type='TEST', medicine=self.item,
                                                batch_number='GLV-1', cost_price=400, received_by=self.im, location='CS',
                                                manufacturing_date=date.today(), expiry_date=date.today() + timedelta(days=300))
        self.c = APIClient()

    def pr(self, dept, qty=10):
        from apps.pharmacy.services import PharmacyProcurementService as P
        pr = P.create_purchase_request(self.item.id, qty, self.sup.id, self.im, department_code=dept)
        pr.items.update(estimated_unit_cost=400)
        P.transition_pr(pr.id, 'submit', self.im)
        return pr

    def test_approves_inventory_purchases_but_not_pharmacys(self):
        from apps.pharmacy.services import PharmacyProcurementService as P
        inv = self.pr('INVENTORY', 50)                       # ₹20,000
        for u in (self.sk, self.sc, self.ph):
            with self.assertRaises(PermissionError):
                P.transition_pr(inv.id, 'approve', u)
        P.transition_pr(inv.id, 'approve', self.ida)
        inv.refresh_from_db()
        self.assertEqual(inv.status, 'Approved')
        pharm = self.pr(None, 5)
        with self.assertRaises(PermissionError):
            P.transition_pr(pharm.id, 'approve', self.ida)  # Pharmacy's purchases stay with the Pharmacy Admin
        big = self.pr('INVENTORY', 300)                      # ₹1,20,000: above the department admin's level
        with self.assertRaises(PermissionError):
            P.transition_pr(big.id, 'approve', self.ida)

    def test_never_approves_own_request(self):
        from apps.pharmacy.services import PharmacyProcurementService as P
        pr = P.create_purchase_request(self.item.id, 5, self.sup.id, self.ida, department_code='INVENTORY')
        P.transition_pr(pr.id, 'submit', self.ida)
        with self.assertRaises(PermissionError):
            P.transition_pr(pr.id, 'approve', self.ida)

    def test_approves_counts_and_requisitions_at_level(self):
        from apps.inventory import requisitions as R
        from apps.inventory.counts import decide_count, raise_count
        c = raise_count(self.sc, self.batch.id, 'CS', 170, 'Cycle count')       # 30 × ₹400 = ₹12,000: waits
        self.assertEqual(c.status, 'Pending approval')
        decide_count(c.id, self.ida, True, 'Recount confirmed')
        c.refresh_from_db()
        self.assertEqual(c.status, 'Posted')
        req = R.raise_requisition(self.ph, 'CS', 'PH-STORE', [{'item_id': str(self.item.id), 'quantity': 100}], 'Ward demand')  # ₹40,000
        R.approve(req.id, self.ida)
        req.refresh_from_db()
        self.assertEqual(req.status, 'APPROVED')

    def test_sets_budgets_and_reorder_rules(self):
        from apps.inventory import purchasing as PU, requisitions as R
        PU.set_budget(self.ida, 'INVENTORY', PU.period_of(), 500000, 'Monthly consumables budget')
        R.set_reorder_rule(self.ida, self.item.id, 'CS', 50, 300)
        with self.assertRaises(PermissionError):
            R.set_reorder_rule(self.sk, self.item.id, 'CS', 10, 20)

    def test_team_and_audit(self):
        from apps.inventory.counts import raise_count
        raise_count(self.sc, self.batch.id, 'CS', 199, 'Spot check')
        self.c.force_authenticate(self.ida)
        r = self.c.get('/api/v1/inventory/team')
        self.assertEqual(r.status_code, 200)
        team = {x['email']: x for x in r.data}
        self.assertEqual(team[self.ida.email]['role_label'], 'Inventory Department Admin')
        self.assertIn(self.sk.email, team)
        self.assertGreaterEqual(team[self.sc.email]['actions_30d'], 1)
        r = self.c.get('/api/v1/inventory/audit')
        self.assertTrue(any(a['action'] == 'STOCK_COUNTED' for a in r.data))
        self.c.force_authenticate(self.sk)
        self.assertEqual(self.c.get('/api/v1/inventory/team').status_code, 403)
        self.assertEqual(self.c.get('/api/v1/inventory/audit').status_code, 403)


class DepartmentRequesterApproverTests(TestCase):
    """Pharmacy and Lab requesters and approvers (Inventory profiles a Hospital Admin gives, per department): a
    requester only asks for stock; an approver decides that department's requisitions up to the Department Approver
    level; neither moves stock through the profile, and nobody decides their own."""

    def setUp(self):
        from datetime import date, timedelta
        from apps.inventory import stock
        from apps.inventory.models import PharmacyMedicine
        self.admin = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.im = mk('im', RoleType.INVENTORY_MANAGER)
        self.nurse = mk('nurse', RoleType.NURSE)                 # asks the central store for Pharmacy stock
        self.chief = mk('chief', RoleType.PHARMACIST)            # Pharmacy approver
        self.labsup = mk('labsup', RoleType.LAB_TECH)            # Lab approver
        self.tech = mk('tech', RoleType.LAB_TECH)
        access.assign_profile(self.nurse, InventoryProfile.REQUESTER, self.admin, 'Ward stock requests', 'PHARMACY')
        access.assign_profile(self.chief, InventoryProfile.APPROVER, self.admin, 'Chief pharmacist', 'PHARMACY')
        access.assign_profile(self.labsup, InventoryProfile.APPROVER, self.admin, 'Lab supervisor', 'LAB')
        self.item = PharmacyMedicine.objects.create(item_code='GLV', name='Gloves', unit_price=20, cost_price=10)
        self.batch, _ = stock.receive_new_batch(user=self.im, quantity=500, tx_type='RECEIVE_PO', reference_type='TEST', medicine=self.item,
                                                batch_number='GLV-1', cost_price=10, received_by=self.im, location='CS',
                                                manufacturing_date=date.today(), expiry_date=date.today() + timedelta(days=300))
        self.c = APIClient()

    def raise_(self, who, to, qty=20):
        from apps.inventory import requisitions as R
        return R.raise_requisition(who, 'CS', to, [{'item_id': str(self.item.id), 'quantity': qty}], 'Weekly restock')

    def test_requester_only_requests(self):
        from apps.inventory import stock
        from apps.inventory.models import InventoryLocation
        req = self.raise_(self.nurse, 'PH-STORE')
        self.assertEqual(req.status, 'SUBMITTED')
        with self.assertRaises(PermissionError):
            access.check_location_access(self.nurse, InventoryLocation.objects.get(code='PH-STORE'))          # never moves stock
        with self.assertRaises(PermissionError):
            self.raise_(self.nurse, 'LAB-STORE')                                                              # only its department
        with self.assertRaises(PermissionError):
            stock.take(self.batch, 1, 'CONSUMPTION', user=self.nurse, reference_type='TEST', location='CS')

    def test_department_approvers_decide_their_own_department_only(self):
        from apps.inventory import requisitions as R
        ph = self.raise_(self.nurse, 'PH-STORE')                 # ₹200: Department Approver level
        lab = self.raise_(self.tech, 'LAB-STORE')
        with self.assertRaises(PermissionError):
            R.approve(ph.id, self.labsup)                        # Lab's approver, Pharmacy's request
        R.approve(ph.id, self.chief)
        R.approve(lab.id, self.labsup)
        own = self.raise_(self.labsup, 'LAB-STORE')
        with self.assertRaises(PermissionError):
            R.approve(own.id, self.labsup)
        big = self.raise_(self.nurse, 'PH-STORE', qty=450)       # ₹4,500 still within; ₹6,000 is above the approver
        R.reject(big.id, self.chief, 'Too much for one week')
        bigger = self.raise_(self.tech, 'LAB-STORE', qty=480)    # ₹4,800 + the earlier ₹400 for the same item: a likely split
        with self.assertRaises(PermissionError):
            R.approve(bigger.id, self.labsup)                    # goes up to the Inventory Manager
        R.approve(bigger.id, self.im)

    def test_requisitions_api_flags_and_candidates(self):
        req = self.raise_(self.nurse, 'PH-STORE')
        self.c.force_authenticate(self.chief)
        r = self.c.get('/api/v1/inventory/requisitions', {'department': 'PHARMACY'})
        row = next(x for x in r.data if x['id'] == str(req.id))
        self.assertEqual((row['can_decide'], row['can_cancel'], row['department']), (True, False, 'PHARMACY'))
        self.c.force_authenticate(self.nurse)
        row = next(x for x in self.c.get('/api/v1/inventory/requisitions').data if x['id'] == str(req.id))
        self.assertEqual((row['can_decide'], row['can_cancel']), (False, True))
        self.c.force_authenticate(self.admin)
        r = self.c.get('/api/v1/inventory/profiles/candidates', {'department': 'LAB'})
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data[0]['in_department'])
        self.c.force_authenticate(self.tech)
        self.assertEqual(self.c.post('/api/v1/inventory/profiles', {'user_id': str(self.nurse.id), 'profile': 'APPROVER',
                                                                    'department': 'PHARMACY', 'reason': 'self service'}, format='json').status_code, 403)
