from apps.ipd.testing import assign_ipd
from decimal import Decimal
from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework import status
from django.utils import timezone

from apps.accounts.models import User, RoleType, DoctorProfile
from apps.patients.models import Patient
from apps.organization.models import Building, Floor, Ward, Bed, BedStatus, Department
from apps.ipd.models import (
    InpatientAdmission,
    InvestigationType,
    InvestigationPriority,
    InvestigationStatus,
    InpatientInvestigationOrder,
    BloodComponent,
    TransfusionStatus,
    TransfusionReactionType,
    InpatientBloodTransfusion,
)


class IPDPhase6InvestigationAndBloodTransfusionTests(TestCase):
    def setUp(self):
        self.client = APIClient()

        # Attending Doctor
        self.doc_user = User.objects.create_user(
            username='doc_kapoor_p6',
            first_name='Ananya',
            last_name='Kapoor',
            email='ananya.kapoor.p6@northhospital.com',
            password='Password123!',
            role=RoleType.DOCTOR,
        )
        self.doc_profile = DoctorProfile.objects.create(
            user=self.doc_user,
            license_number='MCI-99881-P6',
            department='General Medicine',
            qualification='MD (Internal Medicine)',
            consultation_fee=Decimal('1200.00'),
        )

        # Primary Ward Nurse
        self.nurse_user = User.objects.create_user(
            username='nurse_anjali_p6',
            first_name='Anjali',
            last_name='Menon',
            email='anjali.menon.p6@northhospital.com',
            password='Password123!',
            role=RoleType.NURSE,
        )

        # Witness Nurse for Blood Transfusion Bedside Verification
        self.witness_nurse = User.objects.create_user(
            username='nurse_priya_p6',
            first_name='Priya',
            last_name='Sharma',
            email='priya.sharma.p6@northhospital.com',
            password='Password123!',
            role=RoleType.NURSE,
        )

        # Phlebotomist / Lab Technician
        self.lab_tech = User.objects.create_user(
            username='tech_rajesh_p6',
            first_name='Rajesh',
            last_name='Kumar',
            email='rajesh.lab.p6@northhospital.com',
            password='Password123!',
            role=RoleType.LAB_TECH,
        )

        # Patient & Ward Setup
        self.patient = Patient.objects.create(
            uhid='UHID-IPD-P6-001',
            first_name='Rohan',
            last_name='Deshmukh',
            date_of_birth='1980-05-14',
            gender='MALE',
            blood_group='O_POSITIVE',
            phone_number='9876543210',
        )

        self.dept = Department.objects.create(name='Medicine Department P6', code='MED-P6')
        self.building = Building.objects.create(name='Main Tower P6', code='MT-P6')
        self.floor = Floor.objects.create(building=self.building, code='MT-F3', level=3, label='Floor 3')
        self.ward = Ward.objects.create(
            floor=self.floor,
            code='WARD-3A-P6',
            department=self.dept,
            name='Medical Ward 3A P6',
            ward_type='GENERAL',
            planned_beds=10,
        )
        self.bed = Bed.objects.create(
            ward=self.ward,
            bed_number='MW-301-P6',
            status=BedStatus.OCCUPIED,
            daily_tariff=Decimal('2500.00'),
        )

        self.admission = InpatientAdmission.objects.create(
            admission_number='IPD-202610-P6001',
            patient=self.patient,
            bed=self.bed,
            initial_ward=self.ward,
            current_ward=self.ward,
            admitting_doctor=self.doc_profile,
            admission_date=timezone.now(),
            status='ADMITTED',
            admitting_diagnosis='Acute Lower GI Bleed with Severe Anemia',
        )
        assign_ipd(self.doc_user, self.nurse_user, self.witness_nurse)  # IPD staff: an active IPD department assignment

    def test_01_create_bedside_portable_investigation_order(self):
        """Doctor places an urgent bedside portable laboratory investigation order."""
        from apps.lab.models import LabTest
        LabTest.objects.create(test_code='HEM-CBC-P6', name='Complete Blood Count', category='Hematology', price=Decimal('350.00'))
        self.client.force_authenticate(user=self.doc_user)
        payload = {
            'admissionId': str(self.admission.id),
            'orderType': 'LAB',
            'priority': 'STAT_EMERGENCY',
            'isBedsidePortable': True,
            'testName': 'Complete Blood Count',   # a Lab catalog test (free text is refused: apps/ipd/lab_link.py)
            'clinicalIndication': 'Severe tachycardia, suspected acute drop in hemoglobin',
        }
        response = self.client.post('/api/v1/ipd/investigations', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.json()

        self.assertTrue(data['orderNumber'].startswith('INV-'))
        self.assertEqual(data['orderType'], 'LAB')
        self.assertEqual(data['priority'], 'STAT_EMERGENCY')
        self.assertTrue(data['isBedsidePortable'])
        self.assertTrue(len(data['sampleBarcode']) > 5)
        self.assertEqual(data['status'], 'ORDERED')

    def test_02_bedside_phlebotomy_with_wristband_scan_verification(self):
        """Phlebotomist collects blood sample at bedside verifying patient UHID wristband."""
        order = InpatientInvestigationOrder.objects.create(
            admission=self.admission,
            ward=self.ward,
            order_type=InvestigationType.LAB,
            priority=InvestigationPriority.URGENT,
            is_bedside_portable=True,
            test_name='Coagulation Profile (PT/INR, aPTT)',
            clinical_indication='Pre-transfusion baseline',
            ordered_doctor=self.doc_profile,
            sample_barcode='SMP-20261031-COAG-01',
        )

        self.client.force_authenticate(user=self.lab_tech)
        payload = {
            'wristbandScannedVerified': True,
            'sampleBarcode': 'SMP-20261031-COAG-01',
        }
        url = f'/api/v1/ipd/investigations/{order.id}/collect-sample'
        response = self.client.post(url, payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()

        self.assertEqual(data['status'], 'SAMPLE_COLLECTED')
        self.assertTrue(data['wristbandScannedVerified'])
        self.assertIsNotNone(data['sampleCollectedAt'])

    def test_03_critical_value_alert_and_mandatory_telephone_readback(self):
        """Lab flags critical value alert; ward nurse must confirm verbal telephone read-back under NABH/JCI."""
        order = InpatientInvestigationOrder.objects.create(
            admission=self.admission,
            ward=self.ward,
            order_type=InvestigationType.LAB,
            priority=InvestigationPriority.STAT_EMERGENCY,
            is_bedside_portable=False,
            test_name='Serum Potassium & Hemoglobin',
            ordered_doctor=self.doc_profile,
            status=InvestigationStatus.SAMPLE_COLLECTED,
        )

        # 1. Lab Tech flags Critical Value Alert
        self.client.force_authenticate(user=self.lab_tech)
        alert_payload = {
            'criticalAlertDetails': 'CRITICAL PANIC VALUE: Potassium 6.8 mEq/L (Cardiac arrest risk), Hb 5.2 g/dL',
        }
        alert_url = f'/api/v1/ipd/investigations/{order.id}/critical-alert'
        alert_res = self.client.post(alert_url, alert_payload, format='json')
        self.assertEqual(alert_res.status_code, status.HTTP_200_OK)
        self.assertTrue(alert_res.json()['isCritical'])

        # 2. Ward Nurse attempts acknowledgment without verbal read-back confirmation -> rejected
        self.client.force_authenticate(user=self.nurse_user)
        ack_url = f'/api/v1/ipd/investigations/{order.id}/acknowledge-critical'
        failed_ack = self.client.post(ack_url, {'criticalReadBackConfirmed': False}, format='json')
        self.assertEqual(failed_ack.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('Verbal read-back confirmation is mandatory', failed_ack.json()['error'])

        # 3. Ward Nurse performs telephone read-back and logs physician notified
        success_ack = self.client.post(ack_url, {
            'criticalReadBackConfirmed': True,
            'criticalDoctorNotified': 'Dr. Ananya Kapoor (Notified at 14:05 via Ward Intercom)',
        }, format='json')
        self.assertEqual(success_ack.status_code, status.HTTP_200_OK)
        ack_data = success_ack.json()
        self.assertTrue(ack_data['criticalReadBackConfirmed'])
        self.assertIn('Dr. Ananya Kapoor', ack_data['criticalDoctorNotified'])
        self.assertIsNotNone(ack_data['criticalAcknowledgedAt'])

    def test_04_investigation_completion_and_report_attachment(self):
        """Radiologist completes portable ultrasound and signs off report."""
        order = InpatientInvestigationOrder.objects.create(
            admission=self.admission,
            ward=self.ward,
            order_type=InvestigationType.RADIOLOGY,
            priority=InvestigationPriority.URGENT,
            is_bedside_portable=True,
            test_name='Bedside Portable Abdominal Sonography (FAST Scan)',
            ordered_doctor=self.doc_profile,
        )

        self.client.force_authenticate(user=self.doc_user)
        payload = {
            'resultsSummary': 'No free intraperitoneal fluid in Morrison pouch or pelvis. Normal aortic caliber.',
            'findingsJson': {
                'splenicBed': 'Clear',
                'hepatoRenalSpace': 'Clear',
                'bladderDistension': 'Moderate',
                'conclusion': 'FAST negative for acute hemoperitoneum.',
            },
            'radiologistPathologistRemarks': 'Signed by Dr. Kapoor (Attending)',
        }
        comp_url = f'/api/v1/ipd/investigations/{order.id}/complete'
        res = self.client.post(comp_url, payload, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        data = res.json()
        self.assertEqual(data['status'], 'COMPLETED')
        self.assertEqual(data['findingsJson']['splenicBed'], 'Clear')
        self.assertIsNotNone(data['reportSignedAt'])

    def test_05_blood_component_requisition(self):
        """Clinician requisitions 2 units of Packed Red Blood Cells (PRBC)."""
        self.client.force_authenticate(user=self.doc_user)
        payload = {
            'admissionId': str(self.admission.id),
            'bloodComponent': 'PRBC',
            'unitsRequested': 2,
            'clinicalIndication': 'Symptomatic acute blood loss anemia, Hb 5.2 g/dL',
        }
        res = self.client.post('/api/v1/ipd/transfusions', payload, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        data = res.json()

        self.assertTrue(data['transfusionNumber'].startswith('BT-'))
        self.assertEqual(data['bloodComponent'], 'PRBC')
        self.assertEqual(data['unitsRequested'], 2)
        self.assertEqual(data['status'], 'ORDERED')
        self.assertEqual(data['patientBloodGroup'], 'O_POSITIVE')

    def test_06_two_nurse_bedside_verification_and_start(self):
        """Dual-nurse bedside verification checklist before spiking blood bag (NABH COP.6)."""
        transfusion = InpatientBloodTransfusion.objects.create(
            admission=self.admission,
            ward=self.ward,
            prescribed_by=self.doc_profile,
            blood_component=BloodComponent.PRBC,
            units_requested=1,
            patient_blood_group='O_POSITIVE',
            clinical_indication='Acute blood loss',
            status=TransfusionStatus.ORDERED,
        )

        self.client.force_authenticate(user=self.nurse_user)
        start_url = f'/api/v1/ipd/transfusions/{transfusion.id}/verify-and-start'

        # Attempt start without dual verification -> 400
        invalid_payload = {
            'bagSerialNumber': 'BB-PRBC-2026-90412',
            'dualVerificationConfirmed': False,
        }
        err_res = self.client.post(start_url, invalid_payload, format='json')
        self.assertEqual(err_res.status_code, status.HTTP_400_BAD_REQUEST)

        # Successful dual verification
        valid_payload = {
            'bagSerialNumber': 'BB-PRBC-2026-90412',
            'donorBloodGroup': 'O_POSITIVE',
            'patientBloodGroup': 'O_POSITIVE',
            'crossMatchReference': 'XM-NEG-COMPATIBLE-8821',
            'nurseWitnessId': str(self.witness_nurse.id),
            'dualVerificationConfirmed': True,
            'baselineVitalsJson': {
                'temp': 98.6,
                'pulse': 82,
                'bp': '118/76',
                'rr': 16,
                'spo2': 99,
                'time': '14:30',
            },
        }
        success_res = self.client.post(start_url, valid_payload, format='json')
        self.assertEqual(success_res.status_code, status.HTTP_200_OK)
        data = success_res.json()

        self.assertEqual(data['status'], 'IN_TRANSFUSION')
        self.assertTrue(data['dualVerificationConfirmed'])
        self.assertEqual(data['bagSerialNumber'], 'BB-PRBC-2026-90412')
        self.assertEqual(data['baselineVitalsJson']['bp'], '118/76')
        self.assertIsNotNone(data['startedAt'])

    def test_07_log_transfusion_vitals(self):
        """Record 15-minute high-risk window vitals and hourly vitals."""
        transfusion = InpatientBloodTransfusion.objects.create(
            admission=self.admission,
            ward=self.ward,
            prescribed_by=self.doc_profile,
            blood_component=BloodComponent.PRBC,
            units_requested=1,
            status=TransfusionStatus.IN_TRANSFUSION,
            bag_serial_number='BB-PRBC-2026-90412',
            started_at=timezone.now(),
        )

        self.client.force_authenticate(user=self.nurse_user)
        log_url = f'/api/v1/ipd/transfusions/{transfusion.id}/log-vitals'

        # 15-minute vitals
        res15 = self.client.post(log_url, {
            'vitalsType': '15MIN',
            'vitals': {
                'temp': 98.8,
                'pulse': 80,
                'bp': '120/78',
                'rr': 16,
                'spo2': 99,
                'reactionSigns': 'None, patient comfortable',
            }
        }, format='json')
        self.assertEqual(res15.status_code, status.HTTP_200_OK)
        self.assertEqual(res15.json()['vitals15minJson']['temp'], 98.8)

        # Hourly vitals
        res_hr = self.client.post(log_url, {
            'vitalsType': 'HOURLY',
            'vitals': {
                'temp': 98.6,
                'pulse': 78,
                'bp': '122/80',
                'rr': 16,
                'spo2': 99,
            }
        }, format='json')
        self.assertEqual(res_hr.status_code, status.HTTP_200_OK)
        self.assertEqual(res_hr.json()['vitalsHourlyJson']['pulse'], 78)

    def test_08_emergency_stop_adverse_transfusion_reaction(self):
        """Adverse transfusion reaction triggers instant stop protocol and blood bank notification."""
        transfusion = InpatientBloodTransfusion.objects.create(
            admission=self.admission,
            ward=self.ward,
            prescribed_by=self.doc_profile,
            blood_component=BloodComponent.PRBC,
            units_requested=1,
            status=TransfusionStatus.IN_TRANSFUSION,
            bag_serial_number='BB-PRBC-2026-90412',
            started_at=timezone.now(),
        )

        self.client.force_authenticate(user=self.nurse_user)
        stop_url = f'/api/v1/ipd/transfusions/{transfusion.id}/stop-reaction'
        payload = {
            'reactionType': 'FEBRILE_NON_HEMOLYTIC',
            'reactionSymptoms': 'Sudden onset fever spike (102.2 F), rigors, facial flushing within 20 mins of infusion',
            'emergencyInterventions': 'Transfusion clamped instantly; IV Normal Saline started at keep-vein-open; Doctor Kapoor informed; IV Paracetamol 1g given',
            # 9 Dec 2026 (gap §30.6 I2): recorded because the nurse says so; the server does not tick them itself
            'bloodBankNotified': True,
            'unitReturned': True,
        }
        res = self.client.post(stop_url, payload, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        data = res.json()

        self.assertEqual(data['status'], 'STOPPED_REACTION')
        self.assertTrue(data['reactionObserved'])
        self.assertEqual(data['reactionType'], 'FEBRILE_NON_HEMOLYTIC')
        self.assertTrue(data['bloodBankNotified'])
        self.assertTrue(data['unitReturnedForInvestigation'])
        self.assertIsNotNone(data['reactionStoppedAt'])

    def test_09_complete_transfusion_successfully(self):
        """Transfusion completes uneventfully with post-transfusion vitals documented."""
        transfusion = InpatientBloodTransfusion.objects.create(
            admission=self.admission,
            ward=self.ward,
            prescribed_by=self.doc_profile,
            blood_component=BloodComponent.PRBC,
            units_requested=1,
            status=TransfusionStatus.IN_TRANSFUSION,
            bag_serial_number='BB-PRBC-2026-90412',
            started_at=timezone.now(),
        )

        self.client.force_authenticate(user=self.nurse_user)
        comp_url = f'/api/v1/ipd/transfusions/{transfusion.id}/complete'
        payload = {
            'postVitals': {
                'temp': 98.6,
                'pulse': 76,
                'bp': '124/80',
                'rr': 16,
                'spo2': 100,
                'time': '16:45',
            }
        }
        res = self.client.post(comp_url, payload, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        data = res.json()

        self.assertEqual(data['status'], 'COMPLETED')
        self.assertEqual(data['postTransfusionVitalsJson']['spo2'], 100)
        self.assertIsNotNone(data['completedAt'])

    def _start(self, transfusion):
        self.client.force_authenticate(user=self.nurse_user)
        return self.client.post(f'/api/v1/ipd/transfusions/{transfusion.id}/verify-and-start', {
            'bagSerialNumber': 'BB-PRBC-2026-90999', 'nurseWitnessId': str(self.witness_nurse.id),
            'dualVerificationConfirmed': True,
            'baselineVitalsJson': {'temp': 98.4, 'pulse': 80, 'bp': '118/76', 'rr': 16, 'spo2': 99},
        }, format='json')

    def _transfusion(self, units=2):
        return InpatientBloodTransfusion.objects.create(
            admission=self.admission, ward=self.ward, prescribed_by=self.doc_profile, blood_component=BloodComponent.PRBC,
            units_requested=units, patient_blood_group='O_POSITIVE', status=TransfusionStatus.ORDERED)

    def test_10_starting_a_transfusion_bills_it_once_from_tariff(self):
        """The bag hung is charged to the running bill, per unit at tariff BB-PRBC, and only once."""
        from apps.billing.models import IPDRunningLedger, TariffMaster
        TariffMaster.objects.create(code='BB-PRBC', name='PRBC unit', department='BLOOD_BANK', base_price=Decimal('1550.00'))
        t = self._transfusion(units=2)
        self.assertEqual(self._start(t).status_code, status.HTTP_200_OK)
        self.assertEqual(self._start(t).status_code, status.HTTP_200_OK)  # a repeat start does not charge again
        lines = IPDRunningLedger.objects.filter(admission=self.admission, item_type='BLOOD_TRANSFUSION')
        self.assertEqual(lines.count(), 1)
        self.assertEqual((lines[0].quantity, lines[0].amount), (2, Decimal('3100.00')))

    def test_11_transfusion_without_tariff_goes_on_unpriced(self):
        from apps.billing.models import IPDRunningLedger
        self._start(self._transfusion(units=1))
        line = IPDRunningLedger.objects.get(admission=self.admission, item_type='BLOOD_TRANSFUSION')
        self.assertEqual(line.amount, Decimal('0.00'))
        self.assertIn('price to be set by Billing', line.description)
