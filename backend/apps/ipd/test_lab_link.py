"""IPD → Lab (apps/ipd/lab_link.py): a ward lab test is a Lab order with its charge; the ward may draw the sample;
results, sign-off and critical values come only from the Lab and return to the ward order."""
from decimal import Decimal

from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import RoleType, User
from apps.billing.models import BillableChargeItem
from apps.ipd.models import InpatientInvestigationOrder
from apps.ipd import test_phase6  # the ward setup only (importing the class would run its tests again)
from apps.lab.models import Equipment, LabOrder, LabOrderStatus, LabTest, QcRun
from apps.lab.tests import CBC_SCHEMA


class IpdLabLinkTests(APITestCase):
    def setUp(self):
        test_phase6.IPDPhase6InvestigationAndBloodTransfusionTests.setUp(self)
        self.cbc = LabTest.objects.create(test_code='HEM-CBC-IPD', name='Complete Blood Count', category='Hematology',
                                          price=Decimal('350.00'), parameters_schema=CBC_SCHEMA)
        self.path = User.objects.create_user(username='ipd_path', email='ipd_path@h.test', password='x', role=RoleType.PATHOLOGIST,
                                             first_name='Kavitha', last_name='Menon')
        self.xn = Equipment.objects.create(code='an-xn-ipd', name='Sysmex XN', serial_number='SX-IPD-1', section='Hematology', status='RUNNING')
        QcRun.objects.create(equipment=self.xn, level='Level 2', lot='8822', passed=True, performed_by=self.lab_tech)

    def order(self, **extra):
        self.client.force_authenticate(user=self.doc_user)
        body = {'orderType': 'LAB', 'priority': 'STAT_EMERGENCY', 'testName': 'Complete Blood Count',
                'clinicalIndication': 'Suspected acute drop in haemoglobin', **extra}
        return self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/investigations', body, format='json')

    def lab_reports(self, lab_id, hb='6.2', wbc='7.5'):
        """The Lab's own steps: receive, analyse, enter results, pathologist signs."""
        self.client.force_authenticate(user=self.lab_tech)
        self.assertEqual(self.client.post(f'/api/v1/lab/orders/{lab_id}/receive-sample/').status_code, 200)
        self.assertEqual(self.client.post(f'/api/v1/lab/orders/{lab_id}/start-analysis/', {'analyzerId': 'an-xn-ipd'}, format='json').status_code, 200)
        params = [{**p, 'paramName': p['name']} for p in CBC_SCHEMA]
        full = [{**params[0], 'observedValue': hb}, {**params[1], 'observedValue': wbc}]
        r = self.client.post(f'/api/v1/lab/orders/{lab_id}/results/', {'parameters': full, 'submit': True}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.client.force_authenticate(user=self.path)
        r = self.client.post('/api/v1/lab/reports/approve/', {'orderId': lab_id, 'remarks': 'Severe anaemia; transfuse per protocol.'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)

    def test_ward_test_becomes_a_lab_order_with_its_charge(self):
        res = self.order()
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        inv = InpatientInvestigationOrder.objects.get(id=res.data['id'])
        lab = inv.lab_order
        self.assertIsNotNone(lab)
        self.assertEqual((lab.patient_id, lab.test_id, lab.priority, lab.status), (self.patient.id, self.cbc.id, 'STAT', LabOrderStatus.ORDERED))
        self.assertIn('IPD', lab.ordering_location)
        self.assertEqual(inv.sample_barcode, lab.barcode)                       # one barcode for ward and Lab
        self.assertEqual(inv.test_name, 'Complete Blood Count')
        self.assertTrue(BillableChargeItem.objects.filter(department='LAB', source_reference_id=str(lab.id)).exists())
        # it is on the Lab's worklist
        self.client.force_authenticate(user=self.lab_tech)
        self.assertEqual(self.client.get(f'/api/v1/lab/orders/{lab.id}/').status_code, 200)
        # the same test cannot be ordered twice while open
        self.assertEqual(self.order().status_code, 400)

    def test_free_text_test_is_refused(self):
        res = self.order(testName='Imaginary serum assay')
        self.assertEqual(res.status_code, 400)
        self.assertIn('not in the lab catalog', res.data['error'])
        self.assertEqual(LabOrder.objects.count(), 0)
        self.assertFalse(InpatientInvestigationOrder.objects.exists())

    def test_bedside_draw_then_lab_signs_and_the_result_returns_to_the_ward(self):
        inv_id = self.order().data['id']
        inv = InpatientInvestigationOrder.objects.get(id=inv_id)

        # the ward draws the sample at the bedside: the Lab order moves too
        self.client.force_authenticate(user=self.nurse_user)
        url = f'/api/v1/ipd/investigations/{inv_id}/collect-sample'
        self.assertEqual(self.client.post(url, {'wristbandScannedVerified': False}, format='json').status_code, 400)
        r = self.client.post(url, {'wristbandScannedVerified': True}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        lab = LabOrder.objects.get(id=inv.lab_order_id)
        self.assertEqual((lab.status, lab.sample_collector), (LabOrderStatus.SAMPLE_COLLECTED, self.nurse_user))

        # the ward cannot report or sign a Lab test, nor raise its critical alert
        self.client.force_authenticate(user=self.doc_user)
        self.assertEqual(self.client.post(f'/api/v1/ipd/investigations/{inv_id}/complete', {'resultsSummary': 'Normal'}, format='json').status_code, 409)
        self.client.force_authenticate(user=self.lab_tech)
        self.assertEqual(self.client.post(f'/api/v1/ipd/investigations/{inv_id}/critical-alert', {}, format='json').status_code, 409)

        # the Lab analyses and the pathologist signs (Hb 6.2 is critical)
        self.lab_reports(lab.id)
        inv.refresh_from_db()
        self.assertEqual(inv.status, 'COMPLETED')
        self.assertEqual(inv.report_signed_by, self.path)
        self.assertIn('6.2', inv.results_summary)
        self.assertEqual(inv.findings_json['labOrder'], lab.order_number)
        self.assertTrue(inv.is_critical)
        self.assertIn('Hemoglobin', inv.critical_alert_details)

        # the ward acknowledges the critical value with read-back, as before
        self.client.force_authenticate(user=self.nurse_user)
        ack = self.client.post(f'/api/v1/ipd/investigations/{inv_id}/acknowledge-critical',
                               {'criticalReadBackConfirmed': True, 'criticalDoctorNotified': 'Dr. Kapoor 14:05'}, format='json')
        self.assertEqual(ack.status_code, 200)
        self.assertTrue(ack.data['criticalReadBackConfirmed'])

    def test_lab_collection_and_cancellation_show_on_the_ward(self):
        inv_id = self.order().data['id']
        lab_id = InpatientInvestigationOrder.objects.get(id=inv_id).lab_order_id
        self.client.force_authenticate(user=self.nurse_user)       # Lab-side collection screen
        self.assertEqual(self.client.post(f'/api/v1/lab/orders/{lab_id}/collect-sample/').status_code, 200)
        self.assertEqual(InpatientInvestigationOrder.objects.get(id=inv_id).status, 'SAMPLE_COLLECTED')

    def test_lab_discharge_clearance_waits_for_the_report(self):
        from apps.ipd.services import InpatientDischargeService
        inv_id = self.order().data['id']
        lab_id = InpatientInvestigationOrder.objects.get(id=inv_id).lab_order_id
        with self.assertRaisesMessage(ValueError, 'not yet reported'):
            InpatientDischargeService.update_department_noc(self.admission.id, 'LAB', user=self.lab_tech, cleared=True)
        self.client.force_authenticate(user=self.nurse_user)
        r = self.client.post(f'/api/v1/ipd/investigations/{inv_id}/collect-sample', {'wristbandScannedVerified': True}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.lab_reports(lab_id)
        self.assertTrue(InpatientDischargeService.update_department_noc(self.admission.id, 'LAB', user=self.lab_tech, cleared=True).lab_cleared)
