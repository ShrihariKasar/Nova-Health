"""IPD → Radiology (apps/ipd/radiology_link.py): ward imaging is a Radiology order (source IPD) with its charge, billed
to the running bill; Radiology reports and signs; the report, any critical finding and a cancellation reach the ward."""
import shutil
import tempfile

from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import RoleType, User
from apps.billing.models import BillableChargeItem
from apps.ipd.models import InpatientInvestigationOrder
from apps.ipd import test_phase6  # the ward setup only (importing the class would run its tests again)
from apps.radiology import orders as rad_orders
from apps.radiology.models import CriticalFinding, RadiologyOrder, Study

MEDIA = tempfile.mkdtemp()


@override_settings(MEDIA_ROOT=MEDIA)
class IpdRadiologyLinkTests(APITestCase):
    setUp = test_phase6.IPDPhase6InvestigationAndBloodTransfusionTests.setUp

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def extra(self):
        self.ct = Study.objects.create(code='CT-ABD', name='CT abdomen', modality_id='CT', price=4500, tat_hours=4)
        self.rad = User.objects.create_user(username='ipd_rad', email='ipd_rad@h.test', password='x', role=RoleType.RADIOLOGIST)
        self.desk = User.objects.create_user(username='ipd_rdesk', email='ipd_rdesk@h.test', password='x', role=RoleType.RADIOLOGY_FRONT_DESK)

    def order(self, **extra):
        self.extra()
        self.client.force_authenticate(user=self.doc_user)
        body = {'orderType': 'RADIOLOGY', 'priority': 'URGENT', 'studyCode': 'CT-ABD', 'isBedsidePortable': False,
                'clinicalIndication': 'Suspected bowel perforation', **extra}
        return self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/investigations', body, format='json')

    def sign(self, rad_id, critical=False):
        self.client.force_authenticate(user=self.rad)
        body = {'action': 'sign', 'sections': [{'key': 'findings', 'text': 'Free air under the right hemidiaphragm.'},
                                               {'key': 'impression', 'text': 'Hollow viscus perforation.'}]}
        if critical:
            body.update(critical=True, criticalFinding='Pneumoperitoneum: surgical emergency')
        return self.client.post(f'/api/v1/radiology/orders/{rad_id}/report/', body, format='json')

    def test_ward_imaging_becomes_a_radiology_order_billed_to_the_running_bill(self):
        res = self.order()
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        inv = InpatientInvestigationOrder.objects.get(id=res.data['id'])
        rad = inv.radiology_order
        self.assertIsNotNone(rad)
        self.assertEqual((rad.source, rad.priority, rad.study_id, rad.patient_id), ('IPD', 'URGENT', self.ct.id, self.patient.id))
        self.assertIn(self.admission.admission_number, rad.indication)
        self.assertEqual(inv.test_name, 'CT abdomen')
        self.assertTrue(BillableChargeItem.objects.filter(department='RADIOLOGY', source_reference_id=str(rad.id)).exists())
        self.assertEqual(rad_orders.payment(rad)['state'], 'IPD')          # check-in not held for payment
        # it is on Radiology's worklist, and the same open study is not ordered twice
        self.client.force_authenticate(user=self.desk)
        self.assertEqual(self.client.get(f'/api/v1/radiology/orders/{rad.id}/').status_code, 200)
        self.client.force_authenticate(user=self.doc_user)
        again = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/investigations',
                                 {'orderType': 'RADIOLOGY', 'studyCode': 'CT-ABD'}, format='json')
        self.assertEqual(again.status_code, 400)

    def test_unknown_study_is_refused(self):
        self.extra()
        self.client.force_authenticate(user=self.doc_user)
        res = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/investigations',
                               {'orderType': 'RADIOLOGY', 'testName': 'Imaginary full-body scan'}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('not in the catalogue', res.data['error'])
        self.assertFalse(RadiologyOrder.objects.exists())

    def test_radiology_reports_and_the_ward_gets_it_with_the_critical_finding(self):
        inv_id = self.order().data['id']
        rad = InpatientInvestigationOrder.objects.get(id=inv_id).radiology_order
        # the ward cannot report, flag or "collect" a Radiology study
        self.client.force_authenticate(user=self.doc_user)
        for step in ('complete', 'critical-alert', 'collect-sample'):
            self.assertEqual(self.client.post(f'/api/v1/ipd/investigations/{inv_id}/{step}', {}, format='json').status_code, 409, step)

        rad.status = 'SCANNED'          # the technologist's scan (its own safety workflow is tested in Radiology)
        rad.save(update_fields=['status'])
        self.assertEqual(InpatientInvestigationOrder.objects.get(id=inv_id).status, 'IN_ANALYSIS')

        r = self.sign(rad.id, critical=True)
        self.assertEqual(r.status_code, 200, r.data)
        inv = InpatientInvestigationOrder.objects.get(id=inv_id)
        self.assertEqual(inv.status, 'COMPLETED')
        self.assertEqual(inv.report_signed_by, self.rad)
        self.assertIn('perforation', inv.results_summary)
        self.assertEqual(inv.findings_json['accession'], rad.accession_number)
        self.assertTrue(inv.is_critical)
        self.assertIn('Pneumoperitoneum', inv.critical_alert_details)
        # the call-back goes to the ward's doctor (there is no OPD visit)
        from apps.radiology.reporting import _ordering_doctor
        self.assertEqual(_ordering_doctor(rad), self.doc_user)
        self.assertTrue(CriticalFinding.objects.filter(order=rad).exists())

    def test_cancellation_in_radiology_shows_on_the_ward(self):
        inv_id = self.order().data['id']
        rad = InpatientInvestigationOrder.objects.get(id=inv_id).radiology_order
        self.client.force_authenticate(user=self.desk)
        r = self.client.post(f'/api/v1/radiology/orders/{rad.id}/cancel/', {'reason': 'Patient shifted to ICU, CT deferred'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(InpatientInvestigationOrder.objects.get(id=inv_id).status, 'CANCELLED')

    def test_radiology_discharge_clearance_waits_for_the_report(self):
        from apps.ipd.services import InpatientDischargeService
        inv_id = self.order().data['id']
        rad = InpatientInvestigationOrder.objects.get(id=inv_id).radiology_order
        with self.assertRaisesMessage(ValueError, 'not yet reported'):
            InpatientDischargeService.update_department_noc(self.admission.id, 'RADIOLOGY', user=self.rad, cleared=True)
        rad.status = 'SCANNED'
        rad.save(update_fields=['status'])
        self.assertEqual(self.sign(rad.id).status_code, 200)
        self.assertTrue(InpatientDischargeService.update_department_noc(self.admission.id, 'RADIOLOGY', user=self.rad, cleared=True).radiology_cleared)
