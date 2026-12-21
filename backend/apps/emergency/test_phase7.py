"""Emergency phase 7: the in-charge's command view (now, staff on shift, ED stock), the KPIs and the daily register, and
the Hospital Admin card (plan §6 phase 7 gate: the numbers match the underlying records)."""
from datetime import date, timedelta
from decimal import Decimal

from django.utils import timezone

from apps.organization.models import Department

from .command import ensure_locations
from .models import EdVisit
from .test_phase2 import BASE
from .test_phase5 import EdDispositionTestCase


class EdCommandTestCase(EdDispositionTestCase):
    def shift_times(self, visit, arrived_ago, seen_after=None):
        """Put a visit's arrival `arrived_ago` minutes back and its doctor `seen_after` minutes after arrival."""
        now = timezone.now()
        arrived = now - timedelta(minutes=arrived_ago)
        fields = {'arrived_at': arrived, 'triaged_at': arrived + timedelta(minutes=2)}
        fields['seen_at'] = arrived + timedelta(minutes=seen_after) if seen_after is not None else None
        EdVisit.objects.filter(pk=visit['id']).update(**fields)


class KpiTests(EdCommandTestCase):
    def setUp(self):
        super().setUp()
        # A: Orange, seen at 5 min → admitted
        self.decide(self.doctor, 'ADMITTED', diagnosis='ACS', advice='CCU monitoring')
        self.shift_times(self.visit, 200, 5)
        # B: Yellow, seen at 90 min (target 60: a breach) → discharged
        self.b = self.arrive()
        self.triage(self.b['id'], 'URGENT')
        self.as_(self.doctor).post(f"{BASE}/visits/{self.b['id']}/take/")
        self.decide(self.doctor, 'DISCHARGED', visit=self.b, diagnosis='Sprain', advice='Rest and ice')
        self.close(self.nurse, self.b)
        self.shift_times(self.b, 150, 90)
        # C: Green, left before any doctor saw them (LWBS)
        self.c = self.arrive()
        self.triage(self.c['id'], 'STANDARD')
        self.decide(self.nurse, 'ABSCONDED', visit=self.c)
        self.shift_times(self.c, 20)
        # D: brought dead
        self.d = self.arrive(arrivalMode='BROUGHT_DEAD')

    def test_kpis_match_the_visits(self):
        r = self.as_(self.in_charge).get(f'{BASE}/reports/kpis/', {'from': timezone.localdate().isoformat()})
        self.assertEqual(r.status_code, 200, r.data)
        k = r.data
        self.assertEqual((k['arrivals'], k['broughtDead'], k['decided']), (4, 1, 3))
        self.assertEqual(k['doorToDoctor'], 47.5)                     # median of 5 and 90
        self.assertEqual(k['doorToTriage'], 2.0)
        self.assertEqual(k['doctorBreaches'], 1)                      # B only
        self.assertEqual(k['lwbs'], 1)                                # C
        self.assertEqual(k['admissionRate'], 33.3)                    # 1 of 3 decided
        self.assertEqual(k['mortality'], 0.0)
        self.assertEqual(k['byTriage']['VERY_URGENT'], 1)
        self.assertEqual(k['byMode'], {'WALK_IN': 3, 'BROUGHT_DEAD': 1})
        self.assertEqual(k['mlc'], 1)                                 # brought dead is an MLC
        self.assertEqual(k['stillOpen'], 2)                           # A waits for a bed, D is not closed

    def test_register_lists_every_arrival_in_order(self):
        rows = self.as_(self.in_charge).get(f'{BASE}/reports/register/').data
        self.assertEqual([r['edNumber'] for r in rows],
                         [self.visit['edNumber'], self.b['edNumber'], self.c['edNumber'], self.d['edNumber']])
        self.assertEqual(rows[2]['disposition'], 'Absconded')
        self.assertTrue(rows[3]['mlcNumber'].startswith('ED-MLC-'))
        self.assertFalse(rows[3]['policeInformed'])

    def test_only_the_in_charge(self):
        for u in (self.nurse, self.doctor, self.cashier, self.reception):
            self.assertEqual(self.as_(u).get(f'{BASE}/command/').status_code, 403)
        self.assertEqual(self.as_(self.in_charge).get(f'{BASE}/reports/kpis/', {'from': '2026-13-01'}).status_code, 400)

    def test_hospital_admin_card(self):
        from apps.organization.admin_overview import build
        card = build()['emergency']
        self.assertEqual((card['arrivals_today'], card['admitted_today'], card['awaiting_bed']), (4, 1, 1))
        self.assertEqual(card['open_now'], 2)


class CommandViewTests(EdCommandTestCase):
    def test_now_staff_and_stock(self):
        from apps.hr.models import AttendanceRecord, WorkerRecord
        from apps.inventory.models import PharmacyBatch, PharmacyMedicine, PharmacySupplier, ReorderRule, StockBalance
        worker = WorkerRecord.objects.create(worker_code='W-ED-1', user=self.nurse, full_name='ED Nurse', source='BACKFILL')
        AttendanceRecord.objects.create(worker=worker, date=timezone.localdate(), status='PRESENT', check_in=timezone.now())
        ensure_locations(Department.objects.get(code='EMERGENCY'))
        from apps.inventory.models import InventoryLocation
        crash = InventoryLocation.objects.get(code='ED-CRASH')
        med = PharmacyMedicine.objects.create(item_code='ADR', name='Inj. Adrenaline 1mg', unit_price=Decimal('25'))
        sup = PharmacySupplier.objects.create(supplier_code='SUP-ED-7', name='ED Supply 7', phone='+910000000007')
        batch = PharmacyBatch.objects.create(medicine=med, supplier=sup, batch_number='ADR-1', manufacturing_date=date(2025, 1, 1),
                                             expiry_date=date(2028, 1, 1), initial_quantity=3, available_quantity=3,
                                             cost_price=Decimal('20'), mrp_price=Decimal('25'), received_by=self.in_charge)
        StockBalance.objects.create(batch=batch, location=crash, quantity=3, opening_quantity=3)
        ReorderRule.objects.create(item=med, location=crash, min_quantity=5, max_quantity=10, updated_by=self.in_charge)

        r = self.as_(self.in_charge).get(f'{BASE}/command/')
        self.assertEqual(r.status_code, 200, r.data)
        board = self.as_(self.nurse).get(f'{BASE}/board/').data['counts']
        for key in ('open', 'waitingDoctor', 'breaches', 'bedsFree', 'tasks', 'mlcPending'):
            self.assertEqual(r.data['now'][key], board[key], key)     # the same numbers as the board
        self.assertEqual(r.data['now']['beds']['OCCUPIED'], 1)
        staff = {p['name']: p for p in r.data['staff']['staff']}
        self.assertEqual(len(staff), 5)                              # every ED-posted login
        self.assertEqual(r.data['staff']['onDuty'], 1)
        self.assertTrue(next(p for p in staff.values() if p['id'] == str(self.nurse.id))['onDuty'])
        cart = next(s for s in r.data['stock'] if s['code'] == 'ED-CRASH')
        self.assertEqual(cart['items'][0]['onHand'], 3)
        self.assertEqual(cart['belowMinimum'][0]['suggested'], 7)

        top = self.as_(self.in_charge).post(f'{BASE}/stock/top-up/', {'location': 'ED-CRASH', 'reason': 'Crash cart restock after resus',
                                                                     'lines': [{'itemId': str(med.id), 'quantity': 7}]}, format='json')
        self.assertEqual(top.status_code, 201, top.data)
        self.assertTrue(top.data['requisitionNumber'].startswith('REQ-'))
        cart = next(s for s in self.as_(self.in_charge).get(f'{BASE}/command/').data['stock'] if s['code'] == 'ED-CRASH')
        self.assertEqual(cart['openRequisitions'], 1)
        self.assertEqual(self.as_(self.in_charge).post(f'{BASE}/stock/top-up/', {'location': 'PH-STORE', 'lines': []}, format='json').status_code, 400)
