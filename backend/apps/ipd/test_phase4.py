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
    InpatientClinicalRound,
    InpatientCpoeDirective,
    InpatientCrossConsultation,
    RoundType,
    ResuscitationCodeStatus,
    CpoeOrderType,
    CpoeOxygenDevice,
    CpoeActivityLimit,
    ConsultationPriority,
    CrossConsultationStatus,
    DietCategory,
)


class IPDPhase4ClinicalRoundsCpoeTests(TestCase):
    def setUp(self):
        self.client = APIClient()

        # Attending Doctor
        self.doc_user = User.objects.create_user(
            username='doc_sharma',
            first_name='Rohan',
            last_name='Sharma',
            email='rohan.sharma@northhospital.com',
            password='Password123!',
            role=RoleType.DOCTOR,
        )
        self.doc_profile = DoctorProfile.objects.create(
            user=self.doc_user,
            license_number='MCI-77881',
            department='Internal Medicine',
            qualification='MD (General Medicine)',
            consultation_fee=Decimal('1500.00'),
        )

        # Specialist Doctor (Cardiology)
        self.specialist_user = User.objects.create_user(
            username='doc_verma',
            first_name='Priya',
            last_name='Verma',
            email='priya.verma@northhospital.com',
            password='Password123!',
            role=RoleType.DOCTOR,
        )
        self.specialist_profile = DoctorProfile.objects.create(
            user=self.specialist_user,
            license_number='MCI-88992',
            department='Cardiology',
            qualification='DM (Cardiology)',
            consultation_fee=Decimal('2500.00'),
        )

        # Nurse User
        self.nurse_user = User.objects.create_user(
            username='nurse_neha',
            first_name='Neha',
            last_name='Singh',
            email='neha.nurse@northhospital.com',
            password='Password123!',
            role=RoleType.NURSE,
        )

        # Org hierarchy
        self.dept = Department.objects.create(code='IPD-MED', name='Internal Medicine Department')
        self.building = Building.objects.create(code='T-MED', name='Medical Ward Block')
        self.floor = Floor.objects.create(building=self.building, code='MED-F3', level=3, label='Medical Ward Floor')
        self.ward = Ward.objects.create(
            floor=self.floor,
            code='WARD-MED-3A',
            name='Internal Medicine Ward 3A',
            ward_type='GENERAL',
            department=self.dept,
            planned_beds=10,
        )
        self.bed = Bed.objects.create(
            ward=self.ward,
            bed_number='MED-301',
            status=BedStatus.OCCUPIED,
            daily_tariff=Decimal('1200.00'),
        )

        # Patient
        self.patient = Patient.objects.create(
            first_name='Rajesh',
            last_name='Kumar',
            uhid='UHID-IPD-4001',
            gender='MALE',
            date_of_birth='1965-04-12',
            phone_number='9876543210',
            blood_group='O_POSITIVE',
        )

        # Admission
        self.admission = InpatientAdmission.objects.create(
            patient=self.patient,
            admission_number='IPD-2026-0099',
            admitting_doctor=self.doc_profile,
            current_ward=self.ward,
            bed=self.bed,
            status='ADMITTED',
            diet_category=DietCategory.REGULAR,
        )
        assign_ipd(self.doc_user, self.specialist_user, self.nurse_user)  # IPD staff: an active IPD department assignment

    def test_create_clinical_round_with_soap_and_fee(self):
        """Test logging a structured SOAP progress note with auto-resolved visit fee."""
        self.client.force_authenticate(user=self.doc_user)
        payload = {
            'doctorId': str(self.doc_profile.id),
            'roundType': RoundType.CHIEF_CONSULTANT,
            'subjectiveNotes': 'Patient reports mild dyspnea improving on bronchodilators.',
            'objectiveFindings': 'Chest clear bilaterally on auscultation. BP 124/78, HR 72, SpO2 97% on room air.',
            'assessment': 'Acute exacerbation of COPD resolving well.',
            'planOfCare': 'Wean nebulization to PRN, step down to oral inhaler.',
            'codeStatus': ResuscitationCodeStatus.FULL_CODE,
            'isBillable': True,
        }

        response = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/rounds/', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.data
        self.assertEqual(data['roundType'], RoundType.CHIEF_CONSULTANT)
        self.assertEqual(data['codeStatus'], ResuscitationCodeStatus.FULL_CODE)
        self.assertEqual(data['assessment'], 'Acute exacerbation of COPD resolving well.')
        # Fee auto-resolved from doctor's consultation_fee
        self.assertEqual(Decimal(str(data['visitFee'])), Decimal('1500.00'))

        # Verify retrieved via detail endpoint
        round_id = data['id']
        detail_res = self.client.get(f'/api/v1/ipd/rounds/{round_id}/')
        self.assertEqual(detail_res.status_code, status.HTTP_200_OK)
        self.assertEqual(detail_res.data['id'], round_id)

    def test_clinical_round_embedded_directives_and_diet_sync(self):
        """Test clinical round with embedded CPOE directives syncing diet to InpatientAdmission."""
        self.client.force_authenticate(user=self.doc_user)
        payload = {
            'doctorId': str(self.doc_profile.id),
            'roundType': RoundType.REGULAR_VISIT,
            'subjectiveNotes': 'Post-op day 1: complaining of mild nausea.',
            'objectiveFindings': 'Abdomen soft, non-tender, bowel sounds sluggish.',
            'assessment': 'Post-cholecystectomy Day 1, recovering steadily.',
            'planOfCare': 'Start sips of clear liquids, elevate head of bed 30 degrees.',
            'codeStatus': ResuscitationCodeStatus.FULL_CODE,
            'directives': [
                {
                    'orderType': CpoeOrderType.DIET,
                    'dietCategory': DietCategory.CLEAR_LIQUID,
                    'directiveText': 'Clear liquids only, 50ml per hour as tolerated.',
                },
                {
                    'orderType': CpoeOrderType.ACTIVITY,
                    'activityLimit': CpoeActivityLimit.UP_IN_CHAIR,
                    'directiveText': 'Assist patient up to chair for 30 minutes twice daily.',
                }
            ]
        }

        response = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/rounds/', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(len(response.data['directives']), 2)

        # Check that InpatientAdmission diet_category got synchronized to CLEAR_LIQUID
        self.admission.refresh_from_db()
        self.assertEqual(self.admission.diet_category, DietCategory.CLEAR_LIQUID)

    def test_resuscitation_code_status_dnr(self):
        """Test recording Do-Not-Resuscitate (DNR) with discussion notes & family confirmation."""
        self.client.force_authenticate(user=self.doc_user)
        payload = {
            'doctorId': str(self.doc_profile.id),
            'roundType': RoundType.REGULAR_VISIT,
            'subjectiveNotes': 'Patient resting comfortably.',
            'objectiveFindings': 'End-stage condition, palliative comfort care indicated.',
            'assessment': 'Advanced metastatic disease, palliative management.',
            'planOfCare': 'Comfort measures only, continuous morphine drip as prescribed.',
            'codeStatus': ResuscitationCodeStatus.DNR,
            'codeStatusDiscussionNotes': 'Detailed goals of care discussed with patient and primary caregiver.',
            'codeStatusConfirmedWith': 'Wife: Sunita Kumar and Son: Rohit Kumar',
            'isBillable': True,
        }

        response = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/rounds/', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['codeStatus'], ResuscitationCodeStatus.DNR)
        self.assertEqual(response.data['codeStatusConfirmedWith'], 'Wife: Sunita Kumar and Son: Rohit Kumar')

    def test_cpoe_directive_oxygen_and_discontinuation(self):
        """Test creating an oxygen flow CPOE directive and discontinuing it."""
        self.client.force_authenticate(user=self.doc_user)
        cpoe_payload = {
            'orderType': CpoeOrderType.OXYGEN_THERAPY,
            'oxygenDevice': CpoeOxygenDevice.VENTURI_MASK,
            'oxygenFlowLpm': '6.0',
            'targetSpo2Percent': 94,
            'directiveText': 'Venturi mask 35% FiO2 at 6 LPM to maintain SpO2 >= 94%.',
        }

        response = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/cpoe/', cpoe_payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        directive_id = response.data['id']
        self.assertTrue(response.data['isActive'])
        self.assertEqual(response.data['oxygenDevice'], CpoeOxygenDevice.VENTURI_MASK)
        self.assertEqual(Decimal(str(response.data['oxygenFlowLpm'])), Decimal('6.0'))

        # Nurse views active CPOE directives
        self.client.force_authenticate(user=self.nurse_user)
        list_res = self.client.get(f'/api/v1/ipd/admissions/{self.admission.id}/cpoe/?active_only=true')
        self.assertEqual(list_res.status_code, status.HTTP_200_OK)
        self.assertTrue(any(d['id'] == directive_id for d in list_res.data))

        # Clinician discontinues the directive
        discontinue_res = self.client.post(
            f'/api/v1/ipd/cpoe/{directive_id}/discontinue/',
            {'reason': 'Patient SpO2 stable on room air at 98%.'},
            format='json'
        )
        self.assertEqual(discontinue_res.status_code, status.HTTP_200_OK)
        self.assertFalse(discontinue_res.data['isActive'])
        self.assertEqual(discontinue_res.data['discontinuationReason'], 'Patient SpO2 stable on room air at 98%.')

    def test_cross_consultation_lifecycle(self):
        """Test specialist cross-consultation request, triage priority, and completion of recommendations."""
        # Requesting doctor calls Cardiology consult
        self.client.force_authenticate(user=self.doc_user)
        consult_payload = {
            'admissionId': str(self.admission.id),
            'targetSpecialty': 'Cardiology',
            'targetDoctorId': str(self.specialist_profile.id),
            'priority': ConsultationPriority.STAT_EMERGENCY,
            'clinicalQuestion': 'Patient experiencing new retrosternal chest pain with ST depression in lead II, III, aVF.',
            'consultationFee': '2500.00',
        }

        create_res = self.client.post('/api/v1/ipd/cross-consults/', consult_payload, format='json')
        self.assertEqual(create_res.status_code, status.HTTP_201_CREATED)
        consult_id = create_res.data['id']
        self.assertEqual(create_res.data['status'], CrossConsultationStatus.REQUESTED)
        self.assertEqual(create_res.data['priority'], ConsultationPriority.STAT_EMERGENCY)

        # Specialist doc checks consultations queue
        self.client.force_authenticate(user=self.specialist_user)
        queue_res = self.client.get('/api/v1/ipd/cross-consults/?specialty=Cardiology')
        self.assertEqual(queue_res.status_code, status.HTTP_200_OK)
        self.assertTrue(any(c['id'] == consult_id for c in queue_res.data))

        # Specialist acknowledges and marks seen with findings & recommendations
        action_payload = {
            'status': CrossConsultationStatus.SEEN_COMPLETED,
            'specialistFindings': '12-lead ECG reveals acute inferior wall ischemia. Echo shows hypokinesis of basal-mid inferior segment.',
            'specialistRecommendations': 'Load with Aspirin 300mg + Ticagrelor 180mg, urgent Coronary Angiography.',
        }
        patch_res = self.client.patch(f'/api/v1/ipd/cross-consults/{consult_id}/', action_payload, format='json')
        self.assertEqual(patch_res.status_code, status.HTTP_200_OK)
        self.assertEqual(patch_res.data['status'], CrossConsultationStatus.SEEN_COMPLETED)
        self.assertIsNotNone(patch_res.data['seenAt'])
        self.assertEqual(patch_res.data['specialistFindings'], action_payload['specialistFindings'])
