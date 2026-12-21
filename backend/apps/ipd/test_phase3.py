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
    InpatientVitals,
    InpatientRiskAssessment,
    RiskAssessmentType,
    RiskLevel,
    CodeBlueIncident,
    CodeBlueStatus,
    InpatientFluidBalanceRecord,
    InpatientShiftHandover,
    BedTransferHistory,
    MewsAlertLevel,
)


class IPDPhase3WardOperationsTests(TestCase):
    def setUp(self):
        from apps.ipd.testing import price_bed_types
        price_bed_types()   # a client hospital admits only into beds Billing has priced
        self.client = APIClient()

        # Nurse User
        self.nurse_user = User.objects.create_user(
            username='nurse_sarah',
            first_name='Sarah',
            last_name='Jenkins',
            email='sarah.nurse@northhospital.com',
            password='Password123!',
            role=RoleType.NURSE,
        )

        # Doctor User & Profile
        self.doc_user = User.objects.create_user(
            username='doc_kapoor',
            first_name='Amit',
            last_name='Kapoor',
            email='amit.kapoor@northhospital.com',
            password='Password123!',
            role=RoleType.DOCTOR,
        )
        self.doc_profile = DoctorProfile.objects.create(
            user=self.doc_user,
            license_number='MCI-99887',
            department='Critical Care',
            qualification='MD (Anesthesia & Critical Care)',
            consultation_fee=Decimal('1200.00'),
        )

        # Department, Ward, Beds
        self.dept = Department.objects.create(code='IPD-SURG', name='Surgical & ICU Department')
        self.building = Building.objects.create(code='T-ICU', name='Critical Care Tower')
        self.floor = Floor.objects.create(building=self.building, code='ICU-F2', level=2, label='ICU & High Dependency')

        self.gen_ward = Ward.objects.create(
            floor=self.floor,
            code='WARD-GEN-SURG',
            name='General Surgical Ward',
            ward_type='GENERAL',
            department=self.dept,
            planned_beds=10,
        )
        self.icu_ward = Ward.objects.create(
            floor=self.floor,
            code='WARD-ICU-A',
            name='Intensive Care Unit A',
            ward_type='ICU',
            department=self.dept,
            planned_beds=6,
        )

        self.bed1 = Bed.objects.create(
            ward=self.gen_ward,
            bed_number='GSW-101',
            status=BedStatus.OCCUPIED,
            daily_tariff=Decimal('1500.00'),
        )
        self.bed2_icu = Bed.objects.create(
            ward=self.icu_ward,
            bed_number='ICU-001',
            status=BedStatus.AVAILABLE,
            daily_tariff=Decimal('7500.00'),
        )

        # Patient
        self.patient = Patient.objects.create(
            uhid='UHID-TEST-0001',
            first_name='Ramesh',
            last_name='Gupta',
            gender='MALE',
            date_of_birth='1965-04-12',
            phone_number='9876543210',
            blood_group='O_POSITIVE',
        )

        # Inpatient Admission
        self.admission = InpatientAdmission.objects.create(
            admission_number='IPD-20261031-0001',
            patient=self.patient,
            admitting_doctor=self.doc_profile,
            bed=self.bed1,
            initial_ward=self.gen_ward,
            current_ward=self.gen_ward,
            ward_name='General Surgical Ward',
            admitting_diagnosis='Acute Appendicitis post-op Day 1',
            status='ADMITTED',
            advance_amount_paid=Decimal('15000.00'),
        )
        assign_ipd(self.nurse_user, self.doc_user)  # IPD staff: an active IPD department assignment

    def test_vitals_mews_calculation_and_deterioration(self):
        """Test recording vitals auto-computes MEWS and assigns alert level correctly."""
        self.client.force_authenticate(user=self.nurse_user)

        # 1. Normal vitals: MEWS should be 0-1 (NORMAL)
        payload_normal = {
            'systolicBp': 120,
            'diastolicBp': 80,
            'heartRateBpm': 72,
            'respiratoryRateBpm': 14,
            'temperatureF': '98.4',
            'spo2Percent': 99,
            'avpuResponse': 'ALERT',
            'oxygenSupplement': False,
            'nurseNotes': 'Patient resting comfortably.'
        }
        resp = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/vitals/', payload_normal, format='json')
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data['mewsScore'], 0)
        self.assertEqual(resp.data['alertLevel'], 'NORMAL')

        # 2. Critical vitals: Hypotensive, Tachycardic, Tachypneic, High fever, AVPU Voice
        # Systolic 68 (<=70 -> +3)
        # HR 135 (>=130 -> +3)
        # RR 32 (>=30 -> +3)
        # Temp 102.5 (>=101.3 -> +2)
        # Voice (+1)
        # Total MEWS = 12 -> RED_CRITICAL
        payload_critical = {
            'systolicBp': 68,
            'diastolicBp': 45,
            'heartRateBpm': 135,
            'respiratoryRateBpm': 32,
            'temperatureF': '102.5',
            'spo2Percent': 88,
            'avpuResponse': 'VOICE',
            'oxygenSupplement': True,
            'oxygenFlowLpm': '6.0',
            'nurseNotes': 'Severe sepsis and respiratory distress noted.'
        }
        resp_crit = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/vitals/', payload_critical, format='json')
        self.assertEqual(resp_crit.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp_crit.data['mewsScore'], 12)
        self.assertEqual(resp_crit.data['alertLevel'], 'RED_CRITICAL')

        # 3. Deteriorating patients endpoint returns this admission
        resp_det = self.client.get('/api/v1/ipd/deteriorating-patients/?min_mews=4')
        self.assertEqual(resp_det.status_code, status.HTTP_200_OK)
        admissions = resp_det.data
        self.assertTrue(any(a['id'] == str(self.admission.id) for a in admissions))

    def test_morse_fall_and_braden_assessments(self):
        """Test Morse Fall Scale and Braden Pressure Ulcer risk scoring."""
        self.client.force_authenticate(user=self.nurse_user)

        # 1. Morse Fall Scale: High Risk (Score >= 51)
        fall_payload = {
            'assessmentType': 'MORSE_FALL',
            'score': 65,
            'scoringBreakdownJson': {
                'history_of_falling': 25,
                'secondary_diagnosis': 15,
                'ambulatory_aid': 15,
                'iv_therapy': 20,
                'gait': 10,
                'mental_status': 0
            }
        }
        resp_fall = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/risk-assessments/', fall_payload, format='json')
        self.assertEqual(resp_fall.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp_fall.data['riskLevel'], 'HIGH')
        self.assertIn("Bed side-rails up at all times", resp_fall.data['actionPlanInterventionsJson'])

        # 2. Braden Pressure Ulcer: High Risk (Score <= 12)
        braden_payload = {
            'assessmentType': 'BRADEN_PRESSURE_ULCER',
            'score': 10,
            'scoringBreakdownJson': {
                'sensory_perception': 2,
                'moisture': 1,
                'activity': 1,
                'mobility': 2,
                'nutrition': 2,
                'friction_shear': 2
            }
        }
        resp_braden = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/risk-assessments/', braden_payload, format='json')
        self.assertEqual(resp_braden.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp_braden.data['riskLevel'], 'HIGH')
        self.assertIn("Alpha alternating air mattress requisition", resp_braden.data['actionPlanInterventionsJson'])

    def test_code_blue_incident_lifecycle(self):
        """Test triggering Code Blue siren, recording CPR and ROSC resolution."""
        self.client.force_authenticate(user=self.nurse_user)

        # 1. Trigger Code Blue
        trigger_payload = {
            'wardId': str(self.gen_ward.id),
            'bedId': str(self.bed1.id),
            'admissionId': str(self.admission.id),
            'resuscitationNotes': 'Sudden pulseless electrical activity (PEA) observed on telemetry.'
        }
        resp = self.client.post('/api/v1/ipd/code-blue/', trigger_payload, format='json')
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        incident_id = resp.data['id']
        self.assertTrue(resp.data['incidentNumber'].startswith('CB-'))
        self.assertEqual(resp.data['status'], 'ACTIVE')

        # 2. Update CPR metrics and achieve ROSC
        patch_payload = {
            'status': 'ROSC_ACHIEVED',
            'cprDurationMinutes': 14,
            'defibrillatorShocksCount': 3,
            'leadAnesthetistId': str(self.doc_profile.id),
            'resuscitationNotes': 'Sinus rhythm restored with 1mg Epinephrine & 300mg Amiodarone. Patient intubated.'
        }
        resp_patch = self.client.patch(f'/api/v1/ipd/code-blue/{incident_id}/', patch_payload, format='json')
        self.assertEqual(resp_patch.status_code, status.HTTP_200_OK)
        self.assertEqual(resp_patch.data['status'], 'ROSC_ACHIEVED')
        self.assertEqual(resp_patch.data['cprDurationMinutes'], 14)
        self.assertEqual(resp_patch.data['defibrillatorShocksCount'], 3)
        self.assertIsNotNone(resp_patch.data['resolvedAt'])

    def test_fluid_balance_sheet(self):
        """Test fluid intake/output calculation."""
        self.client.force_authenticate(user=self.nurse_user)

        fluid_payload = {
            'intakeOralMl': '250.00',
            'intakeIvMl': '1000.00',
            'intakeTubeMl': '0.00',
            'intakeBloodMl': '350.00',  # Total Intake = 1600.00
            'outputUrineMl': '800.00',
            'outputDrainMl': '150.00',
            'outputVomitusMl': '50.00',
            'outputStoolMl': '100.00',
            'outputAspirateMl': '0.00',  # Total Output = 1100.00
            'remarks': 'Post-transfusion hydration running.'
        }
        resp = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/fluid-balance/', fluid_payload, format='json')
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Decimal(resp.data['totalIntakeMl']), Decimal('1600.00'))
        self.assertEqual(Decimal(resp.data['totalOutputMl']), Decimal('1100.00'))
        self.assertEqual(Decimal(resp.data['netBalanceMl']), Decimal('500.00'))

    def test_sbar_shift_handover_and_acknowledgment(self):
        """Test SBAR nursing handover and digital receipt signature."""
        self.client.force_authenticate(user=self.nurse_user)

        handover_payload = {
            'admissionId': str(self.admission.id),
            'shiftCode': 'EVENING',
            'situation': 'Patient Ramesh Gupta, Bed GSW-101, Day 1 post appendectomy, pain well managed.',
            'background': 'Hypertension on Telmisartan 40mg. No allergies. C-reactive protein elevated.',
            'assessment': 'Afebrile, surgical dressing dry & intact. MEWS 1. IV Normal Saline running at 75 mL/hr.',
            'recommendation': 'Check evening CBC at 18:00, ensure incentive spirometry 10 breaths every 2 hours.'
        }
        resp = self.client.post('/api/v1/ipd/handovers/', handover_payload, format='json')
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        handover_id = resp.data['id']
        self.assertIsNone(resp.data['acknowledgedAt'])

        # Incoming nurse acknowledges
        incoming_nurse = User.objects.create_user(
            username='nurse_priya',
            first_name='Priya',
            last_name='Nair',
            email='priya.nair@northhospital.com',
            password='Password123!',
            role=RoleType.NURSE,
        )
        assign_ipd(incoming_nurse)  # the incoming ward nurse is IPD staff
        self.client.force_authenticate(user=incoming_nurse)
        resp_ack = self.client.post(f'/api/v1/ipd/handovers/{handover_id}/acknowledge/', format='json')
        self.assertEqual(resp_ack.status_code, status.HTTP_200_OK)
        self.assertIsNotNone(resp_ack.data['acknowledgedAt'])
        self.assertEqual(resp_ack.data['incomingNurseName'], 'Priya Nair')

    def test_bed_transfer_workflow(self):
        """Test bed transfer: old bed flips to DIRTY_CLEANING, target bed OCCUPIED, tariffs snapshotted."""
        self.client.force_authenticate(user=self.nurse_user)

        transfer_payload = {
            'toBedId': str(self.bed2_icu.id),
            'transferReason': 'Patient experienced respiratory decompensation requiring ICU telemetry.'
        }
        resp = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/transfer-bed/', transfer_payload, format='json')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

        # Refresh objects from DB
        self.bed1.refresh_from_db()
        self.bed2_icu.refresh_from_db()
        self.admission.refresh_from_db()

        # Old bed must now be DIRTY_CLEANING
        self.assertEqual(self.bed1.status, BedStatus.DIRTY_CLEANING)
        self.assertIsNone(self.bed1.current_patient_name)

        # Target bed must now be OCCUPIED with patient details
        self.assertEqual(self.bed2_icu.status, BedStatus.OCCUPIED)
        self.assertEqual(self.bed2_icu.current_patient_name, 'Ramesh Gupta')

        # Admission is linked to target bed and ICU ward
        self.assertEqual(self.admission.bed, self.bed2_icu)
        self.assertEqual(self.admission.current_ward, self.icu_ward)

        # Transfer history logged with tariffs
        history = BedTransferHistory.objects.filter(admission=self.admission).first()
        self.assertIsNotNone(history)
        self.assertEqual(history.from_bed, self.bed1)
        self.assertEqual(history.to_bed, self.bed2_icu)
        self.assertEqual(history.from_bed_daily_tariff, Decimal('1500.00'))
        self.assertEqual(history.to_bed_daily_tariff, Decimal('7500.00'))
