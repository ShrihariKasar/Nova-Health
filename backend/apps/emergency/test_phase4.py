"""Emergency phase 4: ED orders go STAT to the Lab and the main Pharmacy on their own queues, never blocked by payment,
with the Lab's and Pharmacy's own checks intact; results and critical values come back to the ED tile; OPD sends a
patient to ED in one call (plan §6 phase 4 gate: ER-WF-2/3/4, no ED order blocked by payment)."""
from datetime import date
from decimal import Decimal

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.billing.models import BillableChargeItem
from apps.billing.services import DepartmentChargeIntegrationService
from apps.lab.models import LabOrder, LabResult, LabTest

from .models import EdOrder
from .test_phase2 import BASE
from .test_phase3 import EdOrdersTestCase
from .tests import real_patient


class EdLinkTestCase(EdOrdersTestCase):
    def setUp(self):
        super().setUp()
        self.trop = LabTest.objects.create(test_code='CARD-TROP-ED', name='Troponin I', category='Cardiac', price=Decimal('900.00'))
        self.cbc = LabTest.objects.create(test_code='HEM-CBC-ED', name='CBC', category='Hematology', price=Decimal('350.00'))
        self.pharmacist = User.objects.create_user(username='ph', email='ph@h.test', password='x', role=RoleType.PHARMACIST)
        from apps.inventory.models import PharmacyMedicine
        from apps.pharmacy.models import PharmacyBatch, PharmacySupplier
        sup = PharmacySupplier.objects.create(supplier_code='SUP-ED-T', name='ED Supply', phone='+910000000001')
        self.asp = PharmacyMedicine.objects.create(item_code='ASP', name='Tab. Aspirin 300mg', unit_price=Decimal('2.00'))
        PharmacyBatch.objects.create(medicine=self.asp, supplier=sup, batch_number='ASP-B1', manufacturing_date=date(2025, 1, 1),
                                     expiry_date=date(2028, 1, 1), initial_quantity=50, available_quantity=50,
                                     cost_price=Decimal('1.00'), mrp_price=Decimal('2.00'), received_by=self.pharmacist)


class LabStatTests(EdLinkTestCase):
    def test_chest_pain_sends_stat_lab_orders(self):
        orders = self.order(self.doctor, orderSetId=str(self.chest.id)).data
        trop = next(o for o in orders if o['name'] == 'Troponin I')
        self.assertEqual(trop['link']['department'], 'LAB')
        lab = LabOrder.objects.get(order_number=trop['link']['number'])
        self.assertEqual(lab.priority, 'STAT')
        self.assertEqual(lab.encounter_id, self.visit['id'])
        self.assertTrue(lab.ordering_location.startswith('Emergency'))
        self.assertTrue(BillableChargeItem.objects.filter(department='LAB', source_reference_id=str(lab.id)).exists())
        electrolytes = next(o for o in orders if o['name'] == 'Serum electrolytes')   # not in this catalog
        self.assertEqual(electrolytes['link']['status'], 'NEEDS_REVIEW')                    # 9 Nov 2026: waits for Lab review, not silent
        self.assertIn('catalog', electrolytes['linkNote'])
        xray = next(o for o in orders if o['kind'] == 'IMAGING')
        self.assertIn('Radiology', xray['linkNote'])
        self.assertTrue(AuditLog.objects.filter(action='ED_LAB_STAT', details__payment_gate='skipped').exists())

    def test_payment_never_blocks_sample(self):
        o = self.order(self.doctor, kind='LAB', name='CBC').data[0]
        lab = LabOrder.objects.get(order_number=o['link']['number'])
        gate = DepartmentChargeIntegrationService.is_lab_sample_collection_allowed(lab.id)
        self.assertTrue(gate['allowed'] and gate.get('is_ed'), gate)               # unpaid, still allowed
        r = self.as_(self.nurse).post(f"{BASE}/orders/{o['id']}/done/", {'note': 'sample sent'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        lab.refresh_from_db()
        self.assertEqual(lab.status, 'SAMPLE_COLLECTED')
        self.assertEqual(r.data['link']['status'], 'SAMPLE_COLLECTED')

    def test_outside_ed_payment_gate_still_applies(self):
        o = self.order(self.doctor, kind='LAB', name='CBC').data[0]
        lab = LabOrder.objects.get(order_number=o['link']['number'])
        other = real_patient('UHID-OTHER-1')
        lab.patient = other                                                        # encounter no longer this patient's
        lab.save(update_fields=['patient'])
        self.assertFalse(DepartmentChargeIntegrationService.is_lab_sample_collection_allowed(lab.id).get('is_ed'))

    def test_critical_result_pushes_to_tile_and_doctor_acks(self):
        o = self.order(self.doctor, kind='LAB', name='Troponin I').data[0]
        lab = LabOrder.objects.get(order_number=o['link']['number'])
        LabResult.objects.create(lab_order=lab, parameter_name='Troponin I', observed_value='2.4', reference_range='<0.04',
                                 unit='ng/mL', flag='CRITICAL_HIGH')
        lab.status, lab.is_flagged_critical = 'REPORT_APPROVED', True
        lab.save(update_fields=['status', 'is_flagged_critical'])
        board = self.as_(self.nurse).get(f'{BASE}/board/').data
        self.assertEqual(board['counts']['critical'], 1)
        tile = next(b['visit'] for b in board['beds'] if b['visit'])
        self.assertEqual(tile['critical'], 1)
        detail = self.as_(self.doctor).get(f"{BASE}/visits/{self.visit['id']}/").data
        link = detail['orders'][0]['link']
        self.assertTrue(link['critical'])
        self.assertEqual(link['results'][0]['value'], '2.4')
        self.assertEqual(self.as_(self.nurse).post(f"{BASE}/orders/{o['id']}/ack-critical/").status_code, 403)
        r = self.as_(self.doctor).post(f"{BASE}/orders/{o['id']}/ack-critical/")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(self.as_(self.nurse).get(f'{BASE}/board/').data['counts']['critical'], 0)
        self.assertEqual(self.as_(self.doctor).post(f"{BASE}/orders/{o['id']}/ack-critical/").status_code, 400)

    def test_cancel_drops_undrawn_lab_order(self):
        o = self.order(self.doctor, kind='LAB', name='CBC').data[0]
        self.as_(self.doctor).post(f"{BASE}/orders/{o['id']}/cancel/", {'reason': 'Not needed'}, format='json')
        self.assertEqual(LabOrder.objects.get(order_number=o['link']['number']).status, 'CANCELLED')

    def test_temporary_patient_lab_order_follows_identification(self):
        o = self.order(self.doctor, kind='LAB', name='CBC').data[0]
        real = real_patient()
        r = self.as_(self.reception).post(f"{BASE}/visits/{self.visit['id']}/identify/", {'uhid': real.uhid}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(LabOrder.objects.get(order_number=o['link']['number']).patient, real)


class PharmacyStatTests(EdLinkTestCase):
    def test_drug_goes_to_pharmacy_and_issues_without_payment(self):
        from apps.pharmacy.models import PharmacyBatch, PharmacyDispenseOrder
        orders = self.order(self.doctor, orderSetId=str(self.chest.id)).data
        aspirin = next(o for o in orders if o['name'].startswith('Aspirin'))
        gtn = next(o for o in orders if o['name'].startswith('GTN'))
        self.assertEqual(aspirin['link']['department'], 'PHARMACY')
        self.assertIsNone(gtn['link'])                                            # not in the formulary
        self.assertIn('formulary', gtn['linkNote'])
        d = PharmacyDispenseOrder.objects.get(order_number=aspirin['link']['number'])
        self.assertEqual((d.encounter_type, d.priority, d.settlement_mode, d.is_emergency), ('EMERGENCY', 'STAT', 'ED_ENCOUNTER_BILL', True))
        queue = self.as_(self.pharmacist).get('/api/v1/pharmacy/ipd/queue/', {'tab': 'emergency'})
        self.assertEqual(queue.status_code, 200)
        rows = queue.data if isinstance(queue.data, list) else queue.data.get('results', queue.data.get('orders', []))
        self.assertIn(d.order_number, str(rows))                                  # on the pharmacist's STAT queue
        r = self.as_(self.pharmacist).post(f'/api/v1/pharmacy/ipd/issue/{d.id}/', {'received_by': 'ED nurse'}, format='json')
        self.assertIn(r.status_code, (200, 201), getattr(r, 'data', r))
        d.refresh_from_db()
        self.assertEqual(d.status, 'DISPENSED')
        self.assertEqual(d.payment_status, 'UNPAID')                              # issued first, billed to ED
        self.assertEqual(PharmacyBatch.objects.get(batch_number='ASP-B1').available_quantity, 49)
        charge = BillableChargeItem.objects.get(department='PHARMACY', source_reference_id=str(d.id))
        self.assertEqual(charge.status, 'PENDING')
        tile = self.as_(self.nurse).get(f"{BASE}/visits/{self.visit['id']}/").data
        self.assertEqual(next(o for o in tile['orders'] if o['id'] == aspirin['id'])['link']['statusLabel'], 'Issued')

    def test_allergy_is_still_flagged(self):
        from apps.pharmacy.models import PharmacyDispenseOrder
        p = self.visit['patient']
        from apps.patients.models import Patient
        Patient.objects.filter(pk=p['id']).update(allergies=['Aspirin'])
        o = self.order(self.doctor, kind='DRUG', name='Aspirin 300 mg').data[0]
        d = PharmacyDispenseOrder.objects.get(order_number=o['link']['number'])
        self.assertTrue(d.has_allergy_warning)


class OpdTransferTests(EdLinkTestCase):
    def test_opd_doctor_sends_patient_to_ed(self):
        real = real_patient('UHID-OPD-9')
        opd_doc = User.objects.create_user(username='opd_doc2', email='od2@h.test', password='x', role=RoleType.DOCTOR)
        r = self.as_(opd_doc).post(f'{BASE}/transfers/opd/', {'uhid': real.uhid, 'reason': 'Chest pain, ECG changes', 'token': 12}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['arrivalMode'], 'OPD_TRANSFER')
        self.assertFalse(r.data['patient']['isTemporary'])
        self.assertEqual(r.data['chiefComplaint'], 'Chest pain, ECG changes')
        self.assertIn('OPD', r.data['referredFrom'])
        again = self.as_(opd_doc).post(f'{BASE}/transfers/opd/', {'uhid': real.uhid, 'reason': 'x'}, format='json')
        self.assertEqual(again.status_code, 400)                                  # already in ED
        self.assertEqual(self.as_(self.opd_reception).post(f'{BASE}/transfers/opd/', {'uhid': real.uhid, 'reason': 'x'}).status_code, 403)
        self.assertEqual(self.as_(opd_doc).post(f'{BASE}/transfers/opd/', {'uhid': real.uhid}).status_code, 400)
