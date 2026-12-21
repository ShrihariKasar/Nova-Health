from apps.ipd.testing import assign_ipd
import math
from datetime import timedelta
from decimal import Decimal
from django.test import TestCase, override_settings
from rest_framework.test import APIClient
from rest_framework import status
from django.utils import timezone

from apps.accounts.models import User, RoleType, DoctorProfile
from apps.patients.models import Patient
from apps.organization.models import Building, Floor, Ward, Bed, BedStatus, Department
from apps.ipd.models import (
    InpatientAdmission,
    BedTransferHistory,
    BedsideBiomedicalDeviceAllocation,
    DeviceType,
    DeviceAllocationStatus,
)
from apps.billing.models import (
    IPDRunningLedger,
    IPDRunningLedgerItemType,
    PatientDeposit,
    DepositStatus,
    CorporateAccount,
    TPAClaimRecord,
    PreAuthStatus,
)
from apps.billing.services import IPDRunningLedgerService


# F9 + F14 (14 Dec 2026): these pin the demo's built-in IPD rates (the bed's own rate, nursing 500, rounds 600); a client
# hospital charges only what Billing priced (billing.test_ipd_price_lines)
@override_settings(HMS_INSTANCE='demo', HMS_MULTI_HOSPITAL=False)
class IPDPhase7RunningLedgerAndFinancialTests(TestCase):
    def setUp(self):
        self.client = APIClient()

        # Attending Consultant
        self.doc_user = User.objects.create_user(
            username='doc_consultant_p7',
            first_name='Vikram',
            last_name='Mehta',
            email='vikram.mehta.p7@northhospital.com',
            password='Password123!',
            role=RoleType.DOCTOR,
        )
        self.doc_profile = DoctorProfile.objects.create(
            user=self.doc_user,
            license_number='MCI-77665-P7',
            department='Critical Care & Pulmonology',
            qualification='MD, DM (Critical Care)',
            consultation_fee=Decimal('1500.00'),
        )

        # Ward Nurse
        self.nurse_user = User.objects.create_user(
            username='nurse_priya_p7',
            first_name='Priya',
            last_name='Sharma',
            email='priya.sharma.p7@northhospital.com',
            password='Password123!',
            role=RoleType.NURSE,
        )

        # Billing Executive / Cashier
        self.cashier_user = User.objects.create_user(
            username='cashier_raj_p7',
            first_name='Rajesh',
            last_name='Kumar',
            email='rajesh.kumar.p7@northhospital.com',
            password='Password123!',
            role=RoleType.CASHIER,
        )

        # Hospital Infrastructure
        self.dept = Department.objects.create(name='Inpatient Medicine', code='IPD-MED-P7')
        self.building = Building.objects.create(name='Tower B - Inpatient Block', code='TOW-B-P7')
        self.floor = Floor.objects.create(building=self.building, code='TB-F3-P7', level=3, label='Floor 3')

        # General Ward (Daily Tariff ₹1,500)
        self.gen_ward = Ward.objects.create(
            floor=self.floor,
            department=self.dept,
            name='Male Medical Ward',
            code='MMW-P7',
            ward_type='GENERAL',
            planned_beds=10,
        )
        self.gen_bed = Bed.objects.create(
            ward=self.gen_ward,
            bed_number='GEN-701',
            bed_type='STANDARD',
            daily_tariff=Decimal('1500.00'),
            status=BedStatus.OCCUPIED,
        )

        # ICU Ward (Daily Tariff ₹6,500)
        self.icu_ward = Ward.objects.create(
            floor=self.floor,
            department=self.dept,
            name='Medical Intensive Care Unit',
            code='MICU-P7',
            ward_type='ICU',
            planned_beds=6,
        )
        self.icu_bed = Bed.objects.create(
            ward=self.icu_ward,
            bed_number='ICU-701',
            bed_type='VENTILATOR',
            daily_tariff=Decimal('6500.00'),
            status=BedStatus.AVAILABLE,
        )

        # Semi-Private Bed (Daily Tariff ₹2,500)
        self.semi_bed = Bed.objects.create(
            ward=self.gen_ward,
            bed_number='SP-702',
            bed_type='STANDARD',
            daily_tariff=Decimal('2500.00'),
            status=BedStatus.AVAILABLE,
        )

        # Patient
        self.patient = Patient.objects.create(
            uhid='UHID-P7-8899',
            first_name='Ramesh',
            last_name='Verma',
            date_of_birth='1965-04-12',
            gender='MALE',
            phone_number='9876543210',
        )

        # Inpatient Admission (Assigned 50 hours ago: 2 full 24h cycles completed + 2h into cycle 3)
        self.admit_time = timezone.now() - timedelta(hours=50)
        self.admission = InpatientAdmission.objects.create(
            admission_number='IPD-20261031-7001',
            patient=self.patient,
            admitting_doctor=self.doc_profile,
            admission_date=self.admit_time,
            initial_ward=self.gen_ward,
            current_ward=self.gen_ward,
            ward_name='Male Medical Ward',
            bed=self.gen_bed,
            status='ADMITTED',
            admitting_diagnosis='Severe community-acquired pneumonia with acute hypoxemia',
            advance_amount_paid=Decimal('20000.00'),
        )

        # Corporate / TPA Account
        self.corp_account = CorporateAccount.objects.create(
            code='STAR-HEALTH-P7',
            name='Star Health & Allied Insurance',
            account_type='TPA',
            credit_limit=Decimal('500000.00'),
            is_active=True,
        )

        # Authenticate client as Ward Nurse
        self.client.force_authenticate(user=self.nurse_user)
        assign_ipd(self.doc_user, self.nurse_user, self.cashier_user)  # IPD staff: an active IPD department assignment

    def test_01_24h_bed_charge_accrual_timestamp_based(self):
        """Test elapsed 24-hour block calculation from exact admission timestamp without duplicates."""
        url = f"/api/v1/ipd/admissions/{self.admission.id}/accrue-bed-cycles/"
        response = self.client.post(url, {})
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.data
        self.assertIn('results', data)
        res = data['results'][0]
        self.assertEqual(res['admission_number'], self.admission.admission_number)
        self.assertGreaterEqual(res['elapsed_hours'], 49.0)
        # 50 hours elapsed -> Cycle 1, Cycle 2, and Cycle 3 are evaluated
        self.assertGreaterEqual(res['total_cycles_due'], 3)
        self.assertIn(1, res['newly_accrued_cycles'])
        self.assertIn(2, res['newly_accrued_cycles'])

        # Verify database entries in IPDRunningLedger
        bed_entries = IPDRunningLedger.objects.filter(
            admission=self.admission,
            item_type=IPDRunningLedgerItemType.BED_TARIFF
        ).order_by('cycle_number')
        self.assertGreaterEqual(bed_entries.count(), 2)

        # Idempotency check: running accrual again produces 0 newly accrued cycles
        res2 = self.client.post(url, {})
        self.assertEqual(res2.status_code, status.HTTP_200_OK)
        newly_accrued = res2.data['results'][0]['newly_accrued_cycles']
        self.assertEqual(len(newly_accrued), 0)

    def test_02_bed_transfer_tariff_proration(self):
        """Test hourly proration when patient transfers between beds mid-cycle."""
        # Create a fresh 1-day admission
        fresh_admit_time = timezone.now() - timedelta(hours=24)
        adm2 = InpatientAdmission.objects.create(
            admission_number='IPD-20261031-7002',
            patient=self.patient,
            admitting_doctor=self.doc_profile,
            admission_date=fresh_admit_time,
            ward_name='General Ward',
            bed=self.gen_bed,
            status='ADMITTED',
        )

        # Patient transferred 12 hours after admission from General (₹1,500) to Semi-Private (₹2,500)
        BedTransferHistory.objects.create(
            admission=adm2,
            from_ward=self.gen_ward,
            to_ward=self.gen_ward,
            from_bed=self.gen_bed,
            to_bed=self.semi_bed,
            transfer_reason='Patient family requested upgrade to semi-private room',
            transferred_at=fresh_admit_time + timedelta(hours=12),
            transferred_by=self.nurse_user,
        )

        url = f"/api/v1/ipd/admissions/{adm2.id}/accrue-bed-cycles/"
        response = self.client.post(url, {})
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        # Cycle 1 should prorate: 12h @ ₹1,500 + 12h @ ₹2,500 = ₹750 + ₹1,250 = ₹2,000.00
        cycle1_bed = IPDRunningLedger.objects.get(
            admission=adm2,
            item_type=IPDRunningLedgerItemType.BED_TARIFF,
            cycle_number=1
        )
        self.assertEqual(cycle1_bed.amount, Decimal('2000.00'))
        self.assertIn('Prorated', cycle1_bed.description)

    def test_03_high_acuity_icu_rule(self):
        """Test Hospital Standard: >= 4 continuous hours in ICU applies full ICU rate for the 24h cycle."""
        fresh_admit_time = timezone.now() - timedelta(hours=24)
        adm3 = InpatientAdmission.objects.create(
            admission_number='IPD-20261031-7003',
            patient=self.patient,
            admitting_doctor=self.doc_profile,
            admission_date=fresh_admit_time,
            ward_name='General Ward',
            bed=self.gen_bed,
            status='ADMITTED',
        )

        # Patient was transferred to ICU 6 hours into the stay and remained in ICU for 6 hours (>= 4h)
        BedTransferHistory.objects.create(
            admission=adm3,
            from_ward=self.gen_ward,
            to_ward=self.icu_ward,
            from_bed=self.gen_bed,
            to_bed=self.icu_bed,
            transfer_reason='Sudden respiratory distress, oxygen saturation dropped to 82%',
            transferred_at=fresh_admit_time + timedelta(hours=6),
            transferred_by=self.nurse_user,
        )

        url = f"/api/v1/ipd/admissions/{adm3.id}/accrue-bed-cycles/"
        response = self.client.post(url, {})
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        cycle1_bed = IPDRunningLedger.objects.get(
            admission=adm3,
            item_type=IPDRunningLedgerItemType.BED_TARIFF,
            cycle_number=1
        )
        # Should be full ICU daily tariff (₹6,500.00) under the High-Acuity ICU Rule
        self.assertEqual(cycle1_bed.amount, Decimal('6500.00'))
        self.assertIn('High-Acuity ICU Rule', cycle1_bed.description)

    def test_04_bedside_biomedical_equipment_rental_accrual(self):
        """Test hourly billing for bedside machinery: Mechanical Ventilator & Syringe Pump."""
        # Allocate ventilator 10 hours ago at ₹350/hr
        alloc_time = timezone.now() - timedelta(hours=10)
        vent_alloc = BedsideBiomedicalDeviceAllocation.objects.create(
            admission=self.admission,
            bed=self.gen_bed,
            device_type=DeviceType.MECHANICAL_VENTILATOR,
            device_name='Hamilton C6 Ventilator',
            asset_code='VENT-ASSET-099',
            hourly_tariff=Decimal('350.00'),
            allocated_at=alloc_time,
            status=DeviceAllocationStatus.ACTIVE,
            allocated_by=self.nurse_user,
        )
        # Backdate allocated_at since auto_now_add sets it to now
        BedsideBiomedicalDeviceAllocation.objects.filter(id=vent_alloc.id).update(allocated_at=alloc_time)

        url = f"/api/v1/ipd/admissions/{self.admission.id}/accrue-equipment/"
        response = self.client.post(url, {})
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.data
        self.assertEqual(data['devices_accrued_count'], 1)
        # 10 hours @ ₹350 = ₹3,500
        self.assertGreaterEqual(Decimal(str(data['total_accrued_amount'])), Decimal('3500.00'))

        # Check ledger record
        eqp_entry = IPDRunningLedger.objects.filter(
            admission=self.admission,
            item_type=IPDRunningLedgerItemType.EQUIPMENT_RENTAL,
            reference_id=str(vent_alloc.id)
        ).first()
        self.assertIsNotNone(eqp_entry)
        self.assertEqual(eqp_entry.unit_price, Decimal('350.00'))

    def test_05_attendant_extra_bed_and_meal_posting(self):
        """Test posting attendant extra cot and meal charges to running ledger."""
        url = f"/api/v1/ipd/admissions/{self.admission.id}/attendant-charges/"

        # 1. Post Extra Folding Cot
        payload_cot = {
            'chargeType': 'EXTRA_BED',
            'description': 'Attendant Extra Folding Cot (2 nights)',
            'amount': '1000.00',
            'quantity': 2,
            'unitPrice': '500.00',
        }
        res_cot = self.client.post(url, payload_cot)
        self.assertEqual(res_cot.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Decimal(str(res_cot.data['amount'])), Decimal('1000.00'))

        # 2. Post Attendant Meal Tray
        payload_meal = {
            'chargeType': 'MEAL_DIET',
            'description': 'Attendant Deluxe Canteen Dinner Thali',
            'amount': '250.00',
            'quantity': 1,
            'unitPrice': '250.00',
        }
        res_meal = self.client.post(url, payload_meal)
        self.assertEqual(res_meal.status_code, status.HTTP_201_CREATED)

        # Verify items in running ledger
        att_entries = IPDRunningLedger.objects.filter(
            admission=self.admission,
            item_type=IPDRunningLedgerItemType.ATTENDANT_SERVICE
        )
        self.assertEqual(att_entries.count(), 2)

    def test_06_high_cost_and_depleted_deposit_alert(self):
        """Test 80% and 100% threshold alerts with shortfall and top-up recommendations."""
        # Patient has advance deposit of ₹10,000
        PatientDeposit.objects.create(
            patient=self.patient,
            ipd_admission=self.admission,
            deposit_number='REC-P7-DEP-01',
            deposit_amount=Decimal('10000.00'),
            available_balance=Decimal('10000.00'),
            status=DepositStatus.ACTIVE,
        )

        # 1. Add ₹8,500 charge -> 85% utilization (Trigger WARNING_80)
        IPDRunningLedgerService.add_running_charge(
            admission_id_or_number=self.admission.id,
            item_type=IPDRunningLedgerItemType.OT_PROCEDURE,
            description='Bronchoscopy & Endobronchial Biopsy',
            amount=Decimal('8500.00'),
        )

        summary = IPDRunningLedgerService.get_running_bill_summary(self.admission.id)
        self.assertEqual(summary['alert_level'], 'WARNING_80')
        self.assertTrue(summary['is_over_threshold'])

        # 2. Add another ₹3,000 charge -> ₹11,500 total > ₹10,000 (Trigger DEPLETED_100)
        IPDRunningLedgerService.add_running_charge(
            admission_id_or_number=self.admission.id,
            item_type=IPDRunningLedgerItemType.LAB_TEST,
            description='STAT Arterial Blood Gas & Bio-Markers',
            amount=Decimal('3000.00'),
        )

        summary2 = IPDRunningLedgerService.get_running_bill_summary(self.admission.id)
        self.assertEqual(summary2['alert_level'], 'DEPLETED_100')
        self.assertGreater(summary2['shortfall_amount'], 0.0)
        self.assertGreater(summary2['topup_recommended'], 0.0)

    def test_07_tpa_claims_cashless_enhancement_and_copay_split(self):
        """Test mid-stay pre-auth enhancement request and co-pay calculation."""
        # Create initial TPA cashless claim with ₹30,000 pre-auth and 10% co-pay
        claim = TPAClaimRecord.objects.create(
            claim_number='CLM-P7-7788',
            patient=self.patient,
            admission=self.admission,
            corporate_account=self.corp_account,
            policy_number='POL-STAR-7711',
            tpa_member_id='MEM-0091',
            requested_amount=Decimal('30000.00'),
            pre_auth_amount=Decimal('30000.00'),
            copay_percent=Decimal('10.00'),
            pre_auth_status=PreAuthStatus.APPROVED,
        )

        url = f"/api/v1/ipd/admissions/{self.admission.id}/tpa-claim/"

        # 1. GET TPA claim
        res_get = self.client.get(url)
        self.assertEqual(res_get.status_code, status.HTTP_200_OK)
        self.assertTrue(res_get.data['has_tpa'])
        self.assertEqual(res_get.data['claim']['claim_number'], 'CLM-P7-7788')
        self.assertEqual(res_get.data['claim']['copay_percent'], 10.0)

        # 2. POST Mid-Stay Enhancement Request (+₹25,000)
        payload_enh = {
            'requestedAmount': 25000,
            'reason': 'Patient escalated to ICU due to severe septic shock requiring inotropic support',
            'doctorJustification': 'Noradrenaline infusion + continuous arterial line monitoring',
            'autoApprove': True,
        }
        res_post = self.client.post(url, payload_enh)
        self.assertEqual(res_post.status_code, status.HTTP_200_OK)

        # Pre-auth approved should now be ₹30,000 + ₹25,000 = ₹55,000
        self.assertEqual(res_post.data['total_preauth_approved'], 55000.0)
        # 10% co-pay of ₹55,000 = ₹5,500 patient responsibility
        self.assertEqual(res_post.data['patient_copay_responsibility'], 5500.0)
        # Insurer payable estimate = ₹49,500
        self.assertEqual(res_post.data['insurer_payable_estimate'], 49500.0)

    def test_08_interim_bill_document_generation(self):
        """Test generation of structured printable interim bill statement."""
        # Accrue bed cycles and post a charge
        IPDRunningLedgerService.accrue_24h_bed_cycles(admission_id_or_number=self.admission.id)
        IPDRunningLedgerService.add_running_charge(
            admission_id_or_number=self.admission.id,
            item_type=IPDRunningLedgerItemType.PHARMACY_ISSUE,
            description='IV Meropenem 1g TDS x 2 days',
            amount=Decimal('4200.00'),
        )

        url = f"/api/v1/ipd/admissions/{self.admission.id}/interim-bill/"
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.data
        self.assertIn('document_title', data)
        self.assertEqual(data['admission_number'], self.admission.admission_number)
        self.assertEqual(data['patient']['uhid'], self.patient.uhid)
        self.assertIn('cycle_metrics', data)
        self.assertIn('categorized_entries', data)
        self.assertIn('summary', data)
        self.assertGreater(data['summary']['gross_ledger_total'], 0.0)

    def test_09_general_ledger_accounts_integration(self):
        """Test syncing IPD running ledger departmental revenue breakdown to Accounts GL."""
        # Post test charges
        IPDRunningLedgerService.add_running_charge(
            admission_id_or_number=self.admission.id,
            item_type=IPDRunningLedgerItemType.BED_TARIFF,
            description='Room Tariff Day 1',
            amount=Decimal('1500.00'),
        )
        IPDRunningLedgerService.add_running_charge(
            admission_id_or_number=self.admission.id,
            item_type=IPDRunningLedgerItemType.NURSING_CARE,
            description='Nursing Care Day 1',
            amount=Decimal('500.00'),
        )

        url = f"/api/v1/ipd/admissions/{self.admission.id}/gl-sync/"
        response = self.client.post(url, {})
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.data
        self.assertEqual(data['admission_number'], self.admission.admission_number)
        self.assertIn('distribution', data)
        self.assertIn('event_result', data)

    def test_patient_in_theatre_stays_on_billings_inpatient_lists(self):
        """OT spec P0: Billing's lists use the shared in-hospital statuses (pre-op / in theatre were missing)."""
        from apps.billing.services import IPDRunningLedgerService
        self.admission.status = 'IN_OT'
        self.admission.save(update_fields=['status'])
        self.assertIn(self.admission.admission_number, str(IPDRunningLedgerService.list_ipd_admissions_overview()))
