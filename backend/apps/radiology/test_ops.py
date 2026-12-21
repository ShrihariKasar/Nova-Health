"""Radiology phase 7: dashboard totals reconcile to the source records; the Hospital Admin's monthly report and the
limits register include Radiology; the Radiology store is replenished through a Central Inventory requisition."""
import datetime
from decimal import Decimal

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import RoleType, User
from apps.inventory import stock
from apps.inventory.models import InventoryLocation, PharmacyBatch, PharmacyMedicine, Requisition
from apps.organization import access
from apps.patients.models import Patient
from .models import CriticalFinding, Machine, MachineDowntime, RadiologyOrder, RadiologyReport, Scan, Study


def user(email, role):
    return User.objects.create_user(username=email.split('@')[0], email=email, password='x', role=role)


class RadiologyOpsTests(APITestCase):
    def setUp(self):
        self.hadmin = user('admin@h.test', RoleType.HOSPITAL_ADMIN)
        self.radadmin = user('radadmin@h.test', RoleType.DEPARTMENT_ADMIN)
        access.assign(self.radadmin, 'RADIOLOGY', self.hadmin)
        self.rad = user('rad@h.test', RoleType.RADIOLOGIST)
        self.tech = user('tech@h.test', RoleType.RADIOGRAPHER)
        self.p = Patient.objects.create(uhid='NH-OP-1', first_name='Ravi', last_name='K', date_of_birth='1980-01-01', gender='MALE', phone_number='1')
        self.ct = Study.objects.create(code='CT-HEAD', name='CT head', modality_id='CT', price=1, tat_hours=2)
        self.xr = Study.objects.create(code='XR-CH', name='X-ray chest', modality_id='XR', price=1, tat_hours=24)
        self.m = Machine.objects.create(code='CT-01', name='CT', modality_id='CT', serial_no='S1')
        self.now = timezone.now()

    def make(self, study, priority='ROUTINE', scan_after=None, report_after=None, status=None, cancel_reason=''):
        n = RadiologyOrder.objects.count() + 1
        o = RadiologyOrder.objects.create(accession_number=f'RAD-OP-{n}', patient=self.p, study=study, source='OPD', priority=priority,
                                          ordered_by=self.rad, status=status or 'ORDERED', cancel_reason=cancel_reason)
        RadiologyOrder.objects.filter(id=o.id).update(ordered_at=self.now - datetime.timedelta(hours=5))
        o.refresh_from_db()
        if scan_after is not None:
            Scan.objects.create(order=o, machine=self.m, operator=self.tech, status='COMPLETED', exposures=2,
                                repeats=[{'reason': 'moved'}], ended_at=o.ordered_at + datetime.timedelta(minutes=scan_after))
            o.status = 'SCANNED'
        if report_after is not None:
            RadiologyReport.objects.create(order=o, author=self.rad, status='SIGNED', signed_by=self.rad,
                                           signed_at=o.ordered_at + datetime.timedelta(minutes=scan_after + report_after))
            o.status = 'REPORTED'
        o.save()
        return o

    def test_totals_reconcile_to_source_records(self):
        self.make(self.ct, scan_after=30, report_after=60)            # within the 2 h target
        self.make(self.ct, 'STAT', scan_after=10, report_after=180)   # 3 h: over target
        pending = self.make(self.ct, scan_after=20)                    # scanned 4 h 40 ago, 2 h target: overdue
        self.make(self.xr, status='CANCELLED', cancel_reason='Patient left')
        CriticalFinding.objects.create(order=pending, finding='Bleed', raised_by=self.rad, acknowledged_at=self.now, escalations=[{'tier': 1}])
        MachineDowntime.objects.create(machine=self.m, started_at=self.now - datetime.timedelta(minutes=90), ended_at=self.now - datetime.timedelta(minutes=30),
                                       reason='Tube fault', reported_by=self.tech)
        self.client.force_authenticate(self.rad)
        d = self.client.get('/api/v1/radiology/operations/').data
        self.assertEqual(d['volume']['ordered'], RadiologyOrder.objects.count())
        self.assertEqual((d['volume']['scanned'], d['volume']['reported'], d['volume']['cancelled']), (3, 2, 1))
        self.assertEqual(d['volume']['byStatus']['SCANNED'], RadiologyOrder.objects.filter(status='SCANNED').count())
        ct = next(r for r in d['turnaround'] if r['key'] == 'mod:CT')
        self.assertEqual((ct['orderToScan']['count'], ct['orderToScan']['median'], ct['scanToReport']['count'], ct['overTarget']), (3, 20, 2, 1))
        stat = next(r for r in d['turnaround'] if r['key'] == 'pri:STAT')
        self.assertEqual(stat['scanToReport']['median'], 180)
        self.assertEqual(d['pendingReports'], {'count': 1, 'overdue': 1})
        self.assertEqual(d['downtime'], [{'machine': 'CT-01', 'events': 1, 'minutes': 60, 'open': False}])
        self.assertEqual((d['critical']['raised'], d['critical']['escalated'], d['critical']['open']), (1, 1, 0))
        self.assertEqual(d['cancellations'], [{'reason': 'Patient left', 'count': 1}])
        self.assertEqual((d['quality']['scans'], d['quality']['repeats']), (3, 3))
        self.assertEqual(self.client.get('/api/v1/radiology/operations/', {'from': '2025-01-01', 'to': '2026-10-29'}).status_code, 400)

    def test_hospital_admin_monthly_report_and_limits_register_include_radiology(self):
        self.make(self.ct, scan_after=10, report_after=10)
        self.client.force_authenticate(self.hadmin)
        from apps.organization import hospital_reports, limits
        sec = next(s for s in hospital_reports.monthly()['sections'] if s['code'] == 'RADIOLOGY')
        self.assertEqual((sec['available'], sec['rows'][0], sec['rows'][1]['value']), (True, {'label': 'Orders', 'value': 1}, 1))
        rules = [r['label'] for r in limits.register(self.hadmin)['rules_in_code']]
        self.assertTrue(any('emergency exception' in r for r in rules))

    def test_store_is_replenished_through_a_central_requisition(self):
        item = PharmacyMedicine.all_items.create(item_code='RAD-GEL', name='Ultrasound gel 5 l', category='OTHER', unit_of_measure='can',
                                                 item_type='CONSUMABLE', is_billable=False, unit_price=0, cost_price=Decimal('300'))
        batch = PharmacyBatch.all_batches.create(medicine=item, batch_number='G1', manufacturing_date=timezone.localdate(),
                                                 expiry_date=timezone.localdate() + datetime.timedelta(days=400), initial_quantity=20,
                                                 available_quantity=0, cost_price=Decimal('300'), received_by=self.hadmin)
        stock.put(batch, 20, 'OPENING_STOCK', user=user('store@h.test', RoleType.STOREKEEPER), reference_type='TEST', location=InventoryLocation.objects.get(code='CS'))
        self.client.force_authenticate(self.tech)
        s = self.client.get('/api/v1/radiology/store/').data
        self.assertEqual(([c['code'] for c in s['central']], s['onHand'], s['to']), (['RAD-GEL'], [], 'RAD-STORE'))
        r = self.client.post('/api/v1/inventory/requisitions', {'from': 'CS', 'to': 'RAD-STORE', 'reason': 'Gel for ultrasound room',
                                                               'lines': [{'item_id': str(item.id), 'quantity': 4}]}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(Requisition.objects.get().to_location.code, 'RAD-STORE')
        self.assertEqual(self.client.get('/api/v1/radiology/store/').data['requisitions'][0]['lines'], [{'name': 'Ultrasound gel 5 l', 'qty': 4}])
