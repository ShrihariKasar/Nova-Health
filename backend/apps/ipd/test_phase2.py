from apps.ipd.testing import assign_ipd, reserve_bed
from decimal import Decimal
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework.test import APIClient
from rest_framework import status

from apps.accounts.models import User, RoleType, DoctorProfile
from apps.patients.models import Patient
from apps.organization.models import Building, Floor, Ward, Bed, BedStatus, Department
from apps.ipd.models import (
    InpatientAdmission,
    AttendantPassRecord,
    InpatientMLCRecord,
    AdmissionReferralAdvice,
)


class IPDPhase2AdmissionPipelineTests(TestCase):
    def setUp(self):
        from apps.ipd.testing import price_bed_types
        price_bed_types()   # a client hospital admits only into beds Billing has priced
        self.client = APIClient()

        # Receptionist user
        self.receptionist = User.objects.create_user(
            username='reception_test',
            email='reception@northhospital.com',
            password='Password123!',
            role=RoleType.RECEPTIONIST,
        )

        # Doctor user & profile
        self.doctor_user = User.objects.create_user(
            username='doc_rajesh',
            first_name='Rajesh',
            last_name='Sharma',
            email='rajesh@northhospital.com',
            password='Password123!',
            role=RoleType.DOCTOR,
        )
        self.doctor_profile = DoctorProfile.objects.create(
            user=self.doctor_user,
            license_number='MCI-12345',
            department='General Medicine',
            qualification='MD (Internal Medicine)',
            consultation_fee=Decimal('800.00'),
        )

        # Department & Ward Setup
        self.dept = Department.objects.create(code='IPD', name='Inpatient Department')
        self.building = Building.objects.create(code='T-A', name='Tower A')
        self.floor = Floor.objects.create(building=self.building, code='F3', level=3, label='Medical Wards')
        self.ward = Ward.objects.create(
            floor=self.floor,
            code='WARD-GEN-MED',
            name='Male Medical Ward',
            ward_type='GENERAL',
            department=self.dept,
            planned_beds=10,
        )

        # Available Bed
        self.bed1 = Bed.objects.create(
            bed_number='MED-101',
            ward=self.ward,
            bed_type='STANDARD',
            status=BedStatus.AVAILABLE,
            daily_tariff=Decimal('2200.00'),
        )

        # Patient
        self.patient = Patient.objects.create(
            first_name='Amit',
            last_name='Kumar',
            gender='MALE',
            date_of_birth='1985-06-15',
            uhid='UHID-202610-0901',
            blood_group='B_POSITIVE',
            phone_number='9876543210',
            allergies=['Penicillin', 'Sulfa'],
        )
        assign_ipd(self.doctor_user)  # IPD staff: an active IPD department assignment

    def test_inpatient_admission_creates_record_and_locks_bed(self):
        """Standard admission intake creates IPD number, locks bed to OCCUPIED, issues attendant passes & receipt."""
        self.client.force_authenticate(user=self.receptionist)

        payload = {
            'patientId': str(self.patient.id),
            'bedId': str(self.bed1.id), 'bedRequestId': reserve_bed(self.patient, self.bed1),
            'admittingDoctorId': str(self.doctor_profile.id),
            'primarySpecialty': 'General Medicine',
            'referredFrom': 'OPD',
            'admittingDiagnosis': 'Severe Community Acquired Pneumonia',
            'advanceAmountPaid': 10000.00,
            'attendantName': 'Sunita Kumar',
            'attendantRelationship': 'Spouse',
            'attendantPhone': '9876543211',
            'attendantGovtIdType': 'AADHAAR',
            'attendantGovtIdNumber': '4512-8899-7711',
            'issueVisitorPass': True,
        }

        response = self.client.post('/api/v1/ipd/admissions', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.data

        # 1. Admission number generation
        self.assertTrue(data['admissionNumber'].startswith('IPD-'))
        self.assertEqual(data['status'], 'ADMITTED')
        self.assertEqual(data['uhid'], self.patient.uhid)
        self.assertEqual(data['patientName'], 'Amit Kumar')
        self.assertEqual(data['bedNumber'], 'MED-101')
        self.assertTrue(data['depositReceiptNumber'].startswith('REC-'))

        # 2. Bed must be locked to OCCUPIED
        self.bed1.refresh_from_db()
        self.assertEqual(self.bed1.status, BedStatus.OCCUPIED)
        self.assertEqual(self.bed1.current_patient_uhid, self.patient.uhid)
        self.assertEqual(self.bed1.current_patient_name, 'Amit Kumar')

        # 3. Attendant passes generated (1 Primary + 1 Visitor)
        passes = AttendantPassRecord.objects.filter(admission_id=data['id'])
        self.assertEqual(passes.count(), 2)

        primary_pass = passes.filter(pass_type='PRIMARY_ATTENDANT').first()
        self.assertIsNotNone(primary_pass)
        self.assertEqual(primary_pass.attendant_name, 'Sunita Kumar')
        self.assertTrue(primary_pass.pass_number.startswith('PASS-'))
        self.assertTrue(primary_pass.pass_barcode.startswith('BAR-PASS-'))

        visitor_pass = passes.filter(pass_type='VISITOR').first()
        self.assertIsNotNone(visitor_pass)

    def test_admission_rejects_already_occupied_bed(self):
        """Attempting to admit a patient to an already OCCUPIED bed must fail with 400."""
        self.client.force_authenticate(user=self.receptionist)

        self.bed1.status = BedStatus.OCCUPIED
        self.bed1.current_patient_uhid = 'UHID-OCCUPIED'
        self.bed1.save()

        payload = {
            'patientId': str(self.patient.id),
            'bedId': str(self.bed1.id),
        }
        response = self.client.post('/api/v1/ipd/admissions', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('is occupied', response.data['error'])

    def test_medico_legal_case_admission_generates_mlc_record(self):
        """MLC admission assigns sequential MLC-YYYY-XXXX and stores police intimation metadata."""
        self.client.force_authenticate(user=self.receptionist)

        payload = {
            'patientId': str(self.patient.id),
            'bedId': str(self.bed1.id), 'bedRequestId': reserve_bed(self.patient, self.bed1),
            'isMlc': True,
            'mlcIncidentType': 'RTA_ROAD_ACCIDENT',
            'mlcIncidentLocation': 'Highway Junction 4',
            'mlcBroughtBy': 'POLICE',
            'policeStationName': 'Sector 14 Police Station',
            'policeStationJurisdiction': 'North District',
            'constableNameBadge': 'Constable R. Yadav #4412',
            'injuryNature': 'Blunt trauma abdomen, compound fracture right femur',
            'evidenceSealed': True,
            'evidenceDescription': 'Bloodstained clothing sealed in tamper-evident bag #E-890',
            'attendantName': 'Rohit Kumar (Brother)',
        }

        response = self.client.post('/api/v1/ipd/admissions', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.data

        self.assertTrue(data['isMlc'])
        self.assertTrue(data['mlcNumber'].startswith('MLC-'))

        # Fetch MLC endpoint
        mlc_res = self.client.get(f"/api/v1/ipd/admissions/{data['id']}/mlc")
        self.assertEqual(mlc_res.status_code, status.HTTP_200_OK)
        self.assertEqual(mlc_res.data['policeStationName'], 'Sector 14 Police Station')
        self.assertEqual(mlc_res.data['constableNameBadge'], 'Constable R. Yadav #4412')
        self.assertTrue(mlc_res.data['evidenceSealed'])

    def test_clinical_emergency_exemption_zero_deposit(self):
        """Clinical Emergency Exemption allows zero deposit with audit trail of authorizing staff."""
        self.client.force_authenticate(user=self.receptionist)

        payload = {
            'patientId': str(self.patient.id),
            'bedId': str(self.bed1.id), 'bedRequestId': reserve_bed(self.patient, self.bed1),
            'advanceAmountPaid': 0.00,
            'isClinicalEmergencyExemption': True,
            'emergencyExemptionReason': 'Acute ST-Elevation Myocardial Infarction requiring emergency catheterization',
            'attendantName': 'Emergency Attendant',
        }

        response = self.client.post('/api/v1/ipd/admissions', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.data

        self.assertTrue(data['isClinicalEmergencyExemption'])
        self.assertEqual(data['advanceAmountPaid'], '0.00')
        self.assertIn('Acute ST-Elevation', data['emergencyExemptionReason'])
        self.assertEqual(data['emergencyExemptionAuthorizedBy'], 'reception_test')

    def test_admission_referral_advice_workflow(self):
        """OPD/Emergency referral advice transitions to ADMITTED when inpatient bed is confirmed."""
        self.client.force_authenticate(user=self.doctor_user)

        # 1. Doctor writes inpatient referral advice
        ref_payload = {
            'patientId': str(self.patient.id),
            'referringDoctorId': str(self.doctor_profile.id),
            'referralSource': 'OPD',
            'recommendedWardType': 'General Ward',
            'priority': 'URGENT',
            'provisionalDiagnosis': 'Uncontrolled Type 2 Diabetes with Diabetic Foot Ulcer',
            'clinicalNotes': 'Requires IV antibiotics and glycemic optimization',
        }
        ref_res = self.client.post('/api/v1/ipd/referrals', ref_payload, format='json')
        self.assertEqual(ref_res.status_code, status.HTTP_201_CREATED)
        referral_id = ref_res.data['id']

        # 2. Check pending referrals queue
        pending_res = self.client.get('/api/v1/ipd/referrals')
        self.assertEqual(pending_res.status_code, status.HTTP_200_OK)
        self.assertTrue(any(r['id'] == referral_id for r in pending_res.data))

        # 3. Receptionist admits patient referencing referral advice
        self.client.force_authenticate(user=self.receptionist)
        adm_payload = {
            'patientId': str(self.patient.id),
            'bedId': str(self.bed1.id), 'bedRequestId': reserve_bed(self.patient, self.bed1),
            'referralAdviceId': referral_id,
            'attendantName': 'Attendant Kumar',
        }
        adm_res = self.client.post('/api/v1/ipd/admissions', adm_payload, format='json')
        self.assertEqual(adm_res.status_code, status.HTTP_201_CREATED)

        # 4. Referral advice must now be marked ADMITTED
        referral_obj = AdmissionReferralAdvice.objects.get(id=referral_id)
        self.assertEqual(referral_obj.status, 'ADMITTED')
        self.assertEqual(str(referral_obj.admission_id), adm_res.data['id'])

    def test_printable_wristband_payload(self):
        """Wristband payload includes UHID barcode, admission barcode, allergies, ward & bed."""
        self.client.force_authenticate(user=self.receptionist)

        adm_res = self.client.post('/api/v1/ipd/admissions', {
            'patientId': str(self.patient.id),
            'bedId': str(self.bed1.id), 'bedRequestId': reserve_bed(self.patient, self.bed1),
            'attendantName': 'Ramesh Kumar',
        }, format='json')
        adm_id = adm_res.data['id']

        wb_res = self.client.get(f'/api/v1/ipd/admissions/{adm_id}/wristband')
        self.assertEqual(wb_res.status_code, status.HTTP_200_OK)
        wb_data = wb_res.data

        self.assertEqual(wb_data['patientName'], 'AMIT KUMAR')
        self.assertEqual(wb_data['uhid'], self.patient.uhid)
        self.assertEqual(wb_data['uhidBarcode'], f"*{self.patient.uhid}*")
        self.assertEqual(wb_data['bedNumber'], 'MED-101')
        self.assertTrue(wb_data['hasSevereAllergies'])
        self.assertIn('Penicillin', wb_data['allergies'])

    def test_attendant_pass_security_checkin_toggle(self):
        """Security guard scans attendant pass at gate to toggle check-in state."""
        self.client.force_authenticate(user=self.receptionist)

        adm_res = self.client.post('/api/v1/ipd/admissions', {
            'patientId': str(self.patient.id),
            'bedId': str(self.bed1.id), 'bedRequestId': reserve_bed(self.patient, self.bed1),
            'attendantName': 'Ramesh Kumar',
        }, format='json')
        adm_id = adm_res.data['id']

        passes_res = self.client.get(f'/api/v1/ipd/admissions/{adm_id}/attendant-passes')
        self.assertEqual(passes_res.status_code, status.HTTP_200_OK)
        first_pass = passes_res.data[0]
        pass_id = first_pass['id']
        self.assertFalse(first_pass['securityCheckedIn'])

        # Toggle check-in
        toggle_res = self.client.patch(f'/api/v1/ipd/attendant-passes/{pass_id}', {
            'action': 'TOGGLE_SECURITY_CHECKIN'
        }, format='json')
        self.assertEqual(toggle_res.status_code, status.HTTP_200_OK)
        self.assertTrue(toggle_res.data['securityCheckedIn'])
        self.assertIsNotNone(toggle_res.data['securityLastCheck'])


class AdmissionStatusByHandTests(APITestCase):
    """OT spec P0: only ADMITTED <-> OBSERVATION by hand; discharge, non-standard and surgical statuses only through
    their workflows (so the discharge gates cannot be bypassed)."""
    setUp = IPDPhase2AdmissionPipelineTests.setUp

    def admit(self):
        from apps.ipd.models import InpatientAdmission
        return InpatientAdmission.objects.create(admission_number='IPD-P0-1', patient=self.patient, bed=self.bed1, initial_ward=self.ward,
                                                 current_ward=self.ward, admitting_doctor=self.doctor_profile, status='ADMITTED',
                                                 admission_date=timezone.now())

    def test_only_observation_and_admitted_by_hand(self):
        from apps.audit.models import AuditLog
        adm = self.admit()
        self.client.force_authenticate(user=self.doctor_user)
        url = f'/api/v1/ipd/admissions/{adm.id}/status'
        for s in ('DISCHARGED', 'FINANCIALLY_CLEARED', 'IN_OT', 'PRE_OP', 'POST_OP', 'DECEASED', 'LAMA', 'anything'):
            self.assertEqual(self.client.patch(url, {'status': s}, format='json').status_code, 400, s)
        adm.refresh_from_db()
        self.assertEqual(adm.status, 'ADMITTED')
        self.assertEqual(self.client.patch(url, {'status': 'OBSERVATION'}, format='json').status_code, 200)
        self.assertTrue(AuditLog.objects.filter(action='IPD_ADMISSION_STATUS_CHANGED', entity_id=str(adm.id)).exists())
        adm.status = 'DISCHARGE_INITIATED'
        adm.save(update_fields=['status'])
        self.assertEqual(self.client.patch(url, {'status': 'ADMITTED'}, format='json').status_code, 409)   # in a workflow: hands off
