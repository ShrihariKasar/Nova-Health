from apps.ipd.testing import assign_ipd
from decimal import Decimal
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient
from rest_framework import status

from apps.accounts.models import User, RoleType, DoctorProfile
from apps.patients.models import Patient
from apps.organization.models import Building, Floor, Ward, Bed, BedStatus, Department
from apps.ipd.models import (
    InpatientAdmission,
    BedsideBiomedicalDeviceAllocation,
    DeviceType,
    DeviceAllocationStatus,
)


class IPDPhase1FoundationTests(TestCase):
    def setUp(self):
        self.client = APIClient()

        # Admin user
        self.admin_user = User.objects.create_user(
            username='admin_tester',
            email='admin@northhospital.com',
            password='Password123!',
            role=RoleType.HOSPITAL_ADMIN,
        )

        # Nurse user
        self.nurse_user = User.objects.create_user(
            username='nurse_tester',
            email='nurse@northhospital.com',
            password='Password123!',
            role=RoleType.NURSE,
        )

        # Department & Campus
        self.dept = Department.objects.create(code='IPD', name='Inpatient Department')
        self.building = Building.objects.create(code='T-A', name='Tower A')
        self.floor = Floor.objects.create(building=self.building, code='F4', level=4, label='Critical Care')
        self.ward = Ward.objects.create(
            floor=self.floor,
            code='WARD-MICU',
            name='Medical Intensive Care Unit',
            ward_type='Medical ICU (MICU)',
            department=self.dept,
            gender_allocation='ALL',
            nurse_in_charge='Sr. Nurse Priya',
            nurse_ratio='1:1',
            acuity_level='CRITICAL',
            planned_beds=4,
        )

        # Patient
        self.patient = Patient.objects.create(
            first_name='John',
            last_name='Doe',
            gender='M',
            date_of_birth='1980-01-01',
            uhid='UHID-TEST-001',
        )
        assign_ipd(self.nurse_user)  # IPD staff: an active IPD department assignment

    def test_bed_status_lifecycle_and_sanitization(self):
        """Tests that discharge turns bed to DIRTY_CLEANING and sanitize turns it AVAILABLE."""
        self.client.force_authenticate(user=self.nurse_user)

        bed = Bed.objects.create(
            bed_number='TEST-BED-01',
            ward=self.ward,
            bed_type='ICU_VENTILATOR',
            status=BedStatus.AVAILABLE,
            daily_tariff=Decimal('9500.00'),
            has_ventilator=True,
            has_multipara_monitor=True,
        )

        # 1. Admit patient to bed
        admission = InpatientAdmission.objects.create(
            admission_number='IPD-20261031-0001',
            patient=self.patient,
            bed=bed,
            status='ADMITTED',
        )
        bed.status = BedStatus.OCCUPIED
        bed.current_patient_uhid = self.patient.uhid
        bed.current_patient_name = 'John Doe'
        bed.save()

        self.assertEqual(bed.status, BedStatus.OCCUPIED)

        # 2. Discharge patient -> bed MUST become DIRTY_CLEANING, not AVAILABLE
        res = self.client.post(f'/api/v1/ipd/admissions/{admission.id}/discharge', {
            'dischargeSummary': 'Discharged stable to step-down'
        })
        self.assertEqual(res.status_code, status.HTTP_200_OK)

        bed.refresh_from_db()
        self.assertEqual(bed.status, BedStatus.DIRTY_CLEANING)
        self.assertIsNone(bed.current_patient_uhid)
        self.assertIsNone(bed.current_patient_name)

        # 3. The one-click "sanitized, available" is retired (bed-management Phase 5): Housekeeping cleans and the Ward
        #    Manager checks (apps/ipd/test_cleaning.py); the bed stays dirty until then
        sanitize_res = self.client.post(f'/api/v1/ipd/beds/{bed.id}/sanitize')
        self.assertEqual(sanitize_res.status_code, status.HTTP_410_GONE)

        bed.refresh_from_db()
        self.assertEqual(bed.status, BedStatus.DIRTY_CLEANING)

    def test_bed_machinery_capability_flags_and_filtering(self):
        """Tests filtering beds by machinery flags (has_ventilator, has_multipara_monitor)."""
        self.client.force_authenticate(user=self.admin_user)

        b_vent = Bed.objects.create(
            bed_number='VENT-BED-01',
            ward=self.ward,
            has_ventilator=True,
            has_multipara_monitor=True,
            has_piped_o2=True,
            has_electric_fowler=True,
            status=BedStatus.AVAILABLE,
        )
        b_std = Bed.objects.create(
            bed_number='STD-BED-01',
            ward=self.ward,
            has_ventilator=False,
            has_multipara_monitor=False,
            has_piped_o2=True,
            status=BedStatus.AVAILABLE,
        )

        # Filter by has_ventilator=true
        res = self.client.get('/api/v1/organization/beds?has_ventilator=true')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        numbers = [item['bedNumber'] for item in res.data]
        self.assertIn('VENT-BED-01', numbers)
        self.assertNotIn('STD-BED-01', numbers)

        # Filter by has_multipara_monitor=true
        res_mon = self.client.get('/api/v1/organization/beds?has_multipara_monitor=true')
        self.assertEqual(res_mon.status_code, status.HTTP_200_OK)
        mon_numbers = [item['bedNumber'] for item in res_mon.data]
        self.assertIn('VENT-BED-01', mon_numbers)
        self.assertNotIn('STD-BED-01', mon_numbers)

    def test_biomedical_device_allocation_lifecycle(self):
        """Tests allocating movable biomedical equipment to a bed and releasing it."""
        self.client.force_authenticate(user=self.nurse_user)

        bed = Bed.objects.create(
            bed_number='HDU-BED-01',
            ward=self.ward,
            status=BedStatus.AVAILABLE,
        )

        # 1. Allocate Infusion Pump
        alloc_res = self.client.post('/api/v1/ipd/devices', {
            'bedId': str(bed.id),
            'deviceType': DeviceType.INFUSION_PUMP,
            'deviceName': 'Alaris Volumetric Infusion Pump',
            'assetCode': 'BIO-TEST-0099',
            'dailyTariff': '500.00',
            'notes': 'IV Inotrope infusion',
        })
        self.assertEqual(alloc_res.status_code, status.HTTP_201_CREATED)
        alloc_id = alloc_res.data['id']
        self.assertEqual(alloc_res.data['status'], DeviceAllocationStatus.ACTIVE)
        self.assertEqual(alloc_res.data['deviceType'], DeviceType.INFUSION_PUMP)

        # 2. Query devices list
        list_res = self.client.get(f'/api/v1/ipd/devices?bed_id={bed.id}')
        self.assertEqual(list_res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(list_res.data), 1)

        # 3. Release device
        rel_res = self.client.post(f'/api/v1/ipd/devices/{alloc_id}/release')
        self.assertEqual(rel_res.status_code, status.HTTP_200_OK)
        self.assertEqual(rel_res.data['status'], DeviceAllocationStatus.RELEASED)

        device = BedsideBiomedicalDeviceAllocation.objects.get(id=alloc_id)
        self.assertEqual(device.status, DeviceAllocationStatus.RELEASED)
        self.assertIsNotNone(device.released_at)

    def test_wards_list_and_acuity_metadata(self):
        """Tests that WardsListView returns ward capacity and clinical acuity metadata."""
        self.client.force_authenticate(user=self.nurse_user)

        res = self.client.get('/api/v1/organization/wards')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        ward_data = next((w for w in res.data if w['code'] == 'WARD-MICU'), None)
        self.assertIsNotNone(ward_data)
        self.assertEqual(ward_data['acuityLevel'], 'CRITICAL')
        self.assertEqual(ward_data['nurseRatio'], '1:1')
        self.assertEqual(ward_data['genderAllocation'], 'ALL')
        self.assertEqual(ward_data['nurseInCharge'], 'Sr. Nurse Priya')
