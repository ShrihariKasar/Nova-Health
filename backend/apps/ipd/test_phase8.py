from apps.ipd.testing import assign_ipd
import uuid
from decimal import Decimal
from datetime import timedelta
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import User, RoleType, DoctorProfile
from apps.patients.models import Patient
from apps.organization.models import Department, Building, Floor, Ward, Bed, BedStatus
from apps.ipd.models import (
    InpatientAdmission,
    AdmissionStatus,
    DischargeType,
    DischargeCondition,
    DischargeGateClearance,
    DischargeSummary,
    NonStandardDischargeRecord,
    TerminalBedCleaningTicket,
    TerminalCleaningStatus,
    MedicalRecordsDossier,
    MRDDossierStatus,
)
from apps.ipd.services import InpatientDischargeService
from apps.billing.models import IPDRunningLedger, IPDRunningLedgerItemType


class IPDPhase8DischargeAndMRDTests(APITestCase):
    """Automated Test Suite for Phase 8: Multi-Gate Discharge Workflow,
    Non-Standard Discharges, Terminal Bed Cleaning & MRD Archival."""

    def setUp(self):
        # 1. Staff Users
        self.doc_user = User.objects.create_user(
            username='doctor_kavita_p8',
            first_name='Kavita',
            last_name='Nair',
            email='kavita.nair.p8@northhospital.com',
            password='Password123!',
            role=RoleType.DOCTOR,
        )
        self.doc_profile = DoctorProfile.objects.create(
            user=self.doc_user,
            license_number='MCI-99881-P8',
            department='Internal Medicine',
            qualification='MD, DNB (Internal Medicine)',
            consultation_fee=Decimal('1200.00'),
        )

        self.nurse_user = User.objects.create_user(
            username='nurse_sunita_p8',
            first_name='Sunita',
            last_name='Patel',
            email='sunita.patel.p8@northhospital.com',
            password='Password123!',
            role=RoleType.NURSE,
        )

        self.cashier_user = User.objects.create_user(
            username='cashier_amit_p8',
            first_name='Amit',
            last_name='Shah',
            email='amit.shah.p8@northhospital.com',
            password='Password123!',
            role=RoleType.CASHIER,
        )

        # 2. Hospital Infrastructure
        self.dept = Department.objects.create(name='Inpatient Department P8', code='IPD-P8')
        self.building = Building.objects.create(name='Wing C - Inpatient Ward', code='WING-C-P8')
        self.floor = Floor.objects.create(building=self.building, code='WC-F4-P8', level=4, label='Floor 4')

        self.ward = Ward.objects.create(
            floor=self.floor,
            department=self.dept,
            name='Female Medical Ward',
            code='FMW-P8',
            ward_type='GENERAL',
            planned_beds=8,
        )

        self.bed = Bed.objects.create(
            ward=self.ward,
            bed_number='FMW-801',
            bed_type='STANDARD',
            daily_tariff=Decimal('1800.00'),
            status=BedStatus.OCCUPIED,
        )

        # 3. Patient & Inpatient Admission
        self.patient = Patient.objects.create(
            uhid='UHID-P8-1001',
            first_name='Ananya',
            last_name='Deshmukh',
            date_of_birth='1988-06-20',
            gender='FEMALE',
            phone_number='9811223344',
        )

        self.admit_time = timezone.now() - timedelta(days=3)
        self.admission = InpatientAdmission.objects.create(
            admission_number='IPD-20261101-8001',
            patient=self.patient,
            admitting_doctor=self.doc_profile,
            admission_date=self.admit_time,
            initial_ward=self.ward,
            current_ward=self.ward,
            ward_name='Female Medical Ward',
            bed=self.bed,
            status=AdmissionStatus.ADMITTED,
            admitting_diagnosis='Acute Pyelonephritis with mild dehydration',
        )

        # Seed running ledger charges
        IPDRunningLedger.objects.create(
            admission=self.admission,
            date=self.admit_time.date(),
            item_type=IPDRunningLedgerItemType.BED_TARIFF,
            description='Daily Bed Tariff Day 1',
            quantity=1,
            unit_price=Decimal('1800.00'),
            amount=Decimal('1800.00'),
        )
        IPDRunningLedger.objects.create(
            admission=self.admission,
            date=self.admit_time.date(),
            item_type=IPDRunningLedgerItemType.PHARMACY_ISSUE,
            description='IV Ceftriaxone 1g BD x 3 days',
            quantity=6,
            unit_price=Decimal('250.00'),
            amount=Decimal('1500.00'),
        )

        # Default auth client
        self.client.force_authenticate(user=self.doc_user)
        assign_ipd(self.doc_user, self.nurse_user, self.cashier_user)  # IPD staff: an active IPD department assignment
        # each department signs its own discharge NOC (ipd/services.noc_authority)
        self.pharmacist = User.objects.create_user(username='p8_pharm', email='p8_pharm@h.test', password='x', role=RoleType.PHARMACIST)
        self.lab_tech = User.objects.create_user(username='p8_lab', email='p8_lab@h.test', password='x', role=RoleType.LAB_TECH)

    NURSING_DONE = {'cannulaRemoved': True, 'linenAndBadgesCollected': True}

    def clear_nocs(self):
        InpatientDischargeService.update_department_noc(self.admission.id, 'PHARMACY', user=self.pharmacist, cleared=True)
        InpatientDischargeService.update_department_noc(self.admission.id, 'LAB', user=self.lab_tech, cleared=True)
        InpatientDischargeService.update_department_noc(self.admission.id, 'NURSING', user=self.nurse_user, cleared=True, checklist=self.NURSING_DONE)

    def test_01_initiate_discharge_clearance(self):
        """Test initiating the multi-gate discharge process."""
        url = f"/api/v1/ipd/admissions/{self.admission.id}/discharge-clearance/"
        response = self.client.post(url, {
            'dischargeType': 'STANDARD',
            'initialNotes': 'Patient completed IV antibiotic course and is afebrile.'
        })
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        data = response.data
        self.assertEqual(data['admissionNumber'], self.admission.admission_number)
        self.assertEqual(data['dischargeType'], 'STANDARD')
        self.assertFalse(data['isAllGatesCleared'])
        self.assertFalse(data['clinicalCleared'])
        # simpler discharge (24 Nov 2026): Pharmacy no longer approves a discharge; its gate starts cleared
        self.assertTrue(data['pharmacyCleared'])
        self.assertFalse(data['billingCleared'])

        # Verify admission status updated
        self.admission.refresh_from_db()
        self.assertEqual(self.admission.status, AdmissionStatus.DISCHARGE_INITIATED)

    def test_02_clinical_gate_and_discharge_summary(self):
        """Test Gate 1: Consultant Doctor Clinical Clearance and Discharge Summary authoring / sign-off."""
        InpatientDischargeService.initiate_discharge(self.admission.id, user=self.doc_user)

        url = f"/api/v1/ipd/admissions/{self.admission.id}/discharge-clearance/clinical/"
        payload = {
            'dischargeType': 'STANDARD',
            'dischargeCondition': 'STABLE',
            'finalDiagnosis': 'Acute Pyelonephritis (Resolved)',
            'hospitalCourse': 'Patient admitted with fever and flank pain. IV Ceftriaxone administered for 72 hours. Afebrile for 48h, oral intake normal.',
            'icd10Codes': ['N10', 'N39.0'],
            'dischargeMedications': [
                {
                    'medicineName': 'Tab Cefixime 200mg',
                    'dosage': '200mg',
                    'route': 'ORAL',
                    'frequency': '1-0-1',
                    'durationDays': 5,
                    'instructions': 'Take after food'
                },
                {
                    'medicineName': 'Tab Paracetamol 650mg',
                    'dosage': '650mg',
                    'route': 'ORAL',
                    'frequency': 'SOS',
                    'durationDays': 3,
                    'instructions': 'For fever > 100°F or body pain'
                }
            ],
            'dietaryAdvice': 'Plenty of oral fluids (> 2.5 L/day), light home food.',
            'activityRestrictions': 'Normal ambulation, avoid lifting heavy loads for 1 week.',
            'emergencyRedFlags': 'Seek immediate care if: High fever with chills, persistent vomiting, severe back pain, or hematuria.',
            'followUpDate': (timezone.now() + timedelta(days=7)).date().isoformat(),
            'followUpInstructions': 'Review in Internal Medicine OPD with Dr. Kavita Nair after 1 week.',
            'signNow': True,
        }

        response = self.client.post(url, payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        clearance = DischargeGateClearance.objects.get(admission=self.admission)
        self.assertTrue(clearance.clinical_cleared)
        self.assertTrue(clearance.discharge_summary_signed)
        self.assertIsNotNone(clearance.clinical_cleared_at)

        # Verify DischargeSummary record
        summary = DischargeSummary.objects.get(admission=self.admission)
        self.assertTrue(summary.summary_number.startswith('DS-'))
        self.assertEqual(summary.discharge_condition, DischargeCondition.STABLE)
        self.assertEqual(summary.final_diagnosis, 'Acute Pyelonephritis (Resolved)')
        self.assertEqual(len(summary.discharge_medications_json), 2)
        self.assertTrue(summary.is_digitally_signed)

    def test_03_department_noc_checklist(self):
        """Test Gate 2: Department NOC Checklist (Pharmacy, Lab, Nursing)."""
        InpatientDischargeService.initiate_discharge(self.admission.id, user=self.doc_user)
        url = f"/api/v1/ipd/admissions/{self.admission.id}/discharge-clearance/department-noc/"

        # a ward nurse cannot sign Pharmacy's or the Lab's clearance
        self.client.force_authenticate(user=self.nurse_user)
        self.assertEqual(self.client.post(url, {'department': 'PHARMACY', 'cleared': True}, format='json').status_code, 403)
        self.assertEqual(self.client.post(url, {'department': 'LAB', 'cleared': True}, format='json').status_code, 403)
        # nursing must confirm the checklist, it is not assumed
        self.assertEqual(self.client.post(url, {'department': 'NURSING', 'cleared': True}, format='json').status_code, 400)

        # 1. Pharmacy NOC
        self.client.force_authenticate(user=self.pharmacist)
        res_pharmacy = self.client.post(url, {
            'department': 'PHARMACY',
            'cleared': True,
            'notes': 'All unused IV vials returned to ward pharmacy.',
            'checklist': {'unconsumedMedsReturned': True}
        }, format='json')
        self.assertEqual(res_pharmacy.status_code, status.HTTP_200_OK)
        self.assertTrue(res_pharmacy.data['pharmacyCleared'])

        # 2. Lab NOC
        self.client.force_authenticate(user=self.lab_tech)
        res_lab = self.client.post(url, {
            'department': 'LAB',
            'cleared': True,
            'notes': 'Urine culture & CBC finalized and reported.',
            'checklist': {'pendingTestsResolved': True}
        }, format='json')
        self.assertEqual(res_lab.status_code, status.HTTP_200_OK)
        self.assertTrue(res_lab.data['labCleared'])

        # 3. Ward Nursing NOC
        self.client.force_authenticate(user=self.nurse_user)
        res_nursing = self.client.post(url, {
            'department': 'NURSING',
            'cleared': True,
            'notes': 'IV cannula removed, stable ambient vitals, discharge counselling done.',
            'checklist': {
                'cannulaRemoved': True,
                'linenAndBadgesCollected': True,
                'dischargeSummaryHandedOver': True,
                'dischargeVitalsStable': True,
            }
        }, format='json')
        self.assertEqual(res_nursing.status_code, status.HTTP_200_OK)
        self.assertTrue(res_nursing.data['nursingCleared'])
        self.assertTrue(res_nursing.data['cannulaRemoved'])

    def settle_bill(self):
        """The patient pays the outstanding balance at the Billing desk (a real deposit against the admission)."""
        from apps.billing.services import BillingCoreService, IPDRunningLedgerService
        due = IPDRunningLedgerService.get_running_bill_summary(self.admission.id)['net_balance']
        if due > 0:
            BillingCoreService.create_patient_deposit(self.admission.patient, due, cashier=self.cashier_user,
                                                      ipd_admission=self.admission, notes='Final settlement')

    def test_04_financial_gate_settlement(self):
        """Test Gate 3: Financial clearance requires Gate 1 & Gate 2 completion, settlements bill."""
        clearance = InpatientDischargeService.initiate_discharge(self.admission.id, user=self.doc_user)
        url = f"/api/v1/ipd/admissions/{self.admission.id}/discharge-clearance/financial/"

        # 1. Attempt Gate 3 before Gate 1 & 2 -> Must fail with 400
        self.client.force_authenticate(user=self.cashier_user)
        res_fail = self.client.post(url, {'notes': 'Premature financial clearance attempt'})
        self.assertEqual(res_fail.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('Outstanding prerequisites', res_fail.data['error'])

        # 2. Complete Gate 1 & Gate 2
        InpatientDischargeService.update_clinical_gate(self.admission.id, user=self.doc_user, data={'signNow': True})
        self.clear_nocs()

        # 3. Money still owed: Billing refuses the gate (a note saying "paid" is not a payment)
        res_owing = self.client.post(url, {'notes': 'Cash payment received, receipt handed to patient.'})
        self.assertEqual(res_owing.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('Outstanding balance', res_owing.data['error'])
        self.admission.refresh_from_db()
        self.assertNotEqual(self.admission.status, AdmissionStatus.FINANCIALLY_CLEARED)

        # 4. Paid at the Billing desk: now the gate clears
        self.settle_bill()
        res_ok = self.client.post(url, {'notes': 'Cash payment received, receipt handed to patient.'})
        self.assertEqual(res_ok.status_code, status.HTTP_200_OK)
        self.assertTrue(res_ok.data['billingCleared'])
        self.assertTrue(res_ok.data['isAllGatesCleared'])

        self.admission.refresh_from_db()
        self.assertEqual(self.admission.status, AdmissionStatus.FINANCIALLY_CLEARED)

    def test_05_gate_pass_issuance_integrity(self):
        """Test Gate Pass generation enforces all 3 gates cleared prerequisite."""
        InpatientDischargeService.initiate_discharge(self.admission.id, user=self.doc_user)
        url = f"/api/v1/ipd/admissions/{self.admission.id}/discharge-clearance/gate-pass/"

        # Attempt to issue Gate Pass while gates pending -> Should fail
        res_fail = self.client.post(url, {})
        self.assertEqual(res_fail.status_code, status.HTTP_400_BAD_REQUEST)

        # Clear Gate 1, Gate 2, Gate 3
        InpatientDischargeService.update_clinical_gate(self.admission.id, user=self.doc_user, data={'signNow': True})
        self.clear_nocs()
        self.settle_bill()
        InpatientDischargeService.update_financial_gate(self.admission.id, user=self.cashier_user)

        # Issue Gate Pass
        res_pass = self.client.post(url, {})
        self.assertEqual(res_pass.status_code, status.HTTP_200_OK)
        self.assertTrue(res_pass.data['gate_pass_number'].startswith('GP-'))
        self.assertEqual(res_pass.data['status'], 'AUTHORIZED_FOR_EXIT')

    def test_06_physical_exit_bed_vacating_and_mrd_transfer(self):
        """Test Security Gate confirmation: vacates bed (DIRTY_CLEANING) and archives record to MRD."""
        # Complete full 3-gate workflow
        InpatientDischargeService.initiate_discharge(self.admission.id, user=self.doc_user)
        InpatientDischargeService.update_clinical_gate(self.admission.id, user=self.doc_user, data={'signNow': True})
        self.clear_nocs()
        self.settle_bill()
        InpatientDischargeService.update_financial_gate(self.admission.id, user=self.cashier_user)
        InpatientDischargeService.issue_gate_pass(self.admission.id, user=self.cashier_user)

        url = f"/api/v1/ipd/admissions/{self.admission.id}/discharge-clearance/physical-exit/"
        # 9 Nov 2026: the guard comes from the HR staff register; an unknown staff ID is refused
        from apps.hr.models import WorkerRecord
        WorkerRecord.objects.create(full_name='Baldev Singh', employee_code='SEC-409', designation='Security guard')
        refused = self.client.post(url, {'guardName': 'Baldev Singh', 'guardStaffId': 'SEC-999', 'exitGate': 'Main North Concourse Gate 1'})
        self.assertEqual(refused.status_code, status.HTTP_400_BAD_REQUEST)
        response = self.client.post(url, {
            'guardName': 'Baldev Singh',
            'guardStaffId': 'SEC-409',
            'exitGate': 'Main North Concourse Gate 1'
        })
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.admission.gate_clearance.refresh_from_db()
        self.assertEqual(self.admission.gate_clearance.security_staff_code, 'SEC-409')
        data = response.data
        self.assertTrue(data['success'])
        self.assertEqual(data['final_status'], 'DISCHARGED')
        self.assertIsNotNone(data['cleaning_ticket_number'])
        self.assertIsNotNone(data['mrd_dossier_number'])

        # 1. Verify admission closed
        self.admission.refresh_from_db()
        self.assertEqual(self.admission.status, AdmissionStatus.DISCHARGED)
        self.assertIsNotNone(self.admission.discharge_date)

        # 2. Verify bed flipped to DIRTY_CLEANING
        self.bed.refresh_from_db()
        self.assertEqual(self.bed.status, BedStatus.DIRTY_CLEANING)

        # 3. Verify TerminalBedCleaningTicket created
        ticket = TerminalBedCleaningTicket.objects.get(ticket_number=data['cleaning_ticket_number'])
        self.assertEqual(ticket.bed, self.bed)
        self.assertEqual(ticket.status, TerminalCleaningStatus.DIRTY_CLEANING)

        # 4. Verify MedicalRecordsDossier created with 10-year statutory lock
        dossier = MedicalRecordsDossier.objects.get(dossier_number=data['mrd_dossier_number'])
        self.assertEqual(dossier.dossier_status, MRDDossierStatus.TRANSFERRED_FROM_IPD)
        self.assertIsNotNone(dossier.digital_seal_hash)
        self.assertIsNotNone(dossier.statutory_retention_until)

    def test_07_terminal_bed_cleaning_workflow(self):
        """Housekeeping cleans, the Ward Manager checks (bed-management Phase 5): DIRTY -> started -> finished (awaiting
        check, bed still dirty) -> verified -> AVAILABLE. A doctor neither cleans nor frees the bed."""
        from apps.organization.models import HousekeepingAssignment
        ticket = TerminalBedCleaningTicket.objects.create(
            bed=self.bed,
            admission=self.admission,
            ward=self.ward,
            status=TerminalCleaningStatus.DIRTY_CLEANING
        )
        self.bed.status = BedStatus.DIRTY_CLEANING
        self.bed.save()
        self.admission.status = 'DISCHARGED'   # the patient has left the bed (a bed with a patient is never freed)
        self.admission.save(update_fields=['status'])
        url = f"/api/v1/ipd/cleaning-tickets/{ticket.id}/action/"
        self.assertEqual(self.client.post(url, {'action': 'START'}).status_code, status.HTTP_403_FORBIDDEN)   # the doctor

        cleaner = User.objects.create_user(username='hk_p8', email='hk_p8@t.test', password='x', role=RoleType.HOUSEKEEPING, first_name='Ramesh')
        HousekeepingAssignment.objects.create(user=cleaner, area='IPD', assigned_by=self.doc_user)
        self.client.force_authenticate(user=cleaner)
        res_start = self.client.post(url, {'action': 'START'})
        self.assertEqual(res_start.status_code, status.HTTP_200_OK)
        self.assertEqual(res_start.data['status'], 'IN_PROGRESS')
        res_complete = self.client.post(url, {
            'action': 'COMPLETE',
            'notes': 'Mattress disinfected with 1000ppm chlorine, linen replaced.',
            'checklist': {'mattressSanitized': True, 'linenChanged': True, 'disinfected': True, 'bathroomSanitized': True},
        }, format='json')
        self.assertEqual(res_complete.status_code, status.HTTP_200_OK)
        self.assertEqual(res_complete.data['status'], 'AWAITING_CHECK')
        self.bed.refresh_from_db()
        self.assertEqual(self.bed.status, BedStatus.DIRTY_CLEANING)            # housekeeping never frees a bed

        admin = User.objects.create_user(username='ipdadm_p8', email='ipdadm_p8@t.test', password='x', role=RoleType.DEPARTMENT_ADMIN)
        from apps.ipd.testing import assign_ipd
        assign_ipd(admin)
        self.client.force_authenticate(user=admin)
        res_verify = self.client.post(url, {'action': 'VERIFY'})
        self.assertEqual(res_verify.status_code, status.HTTP_200_OK)
        self.assertEqual(res_verify.data['status'], 'SANITIZED_CLEAN')
        self.bed.refresh_from_db()
        self.assertEqual(self.bed.status, BedStatus.AVAILABLE)

    def test_08_non_standard_discharges(self):
        """Test Non-Standard Discharges: LAMA, Absconded, Expired / Deceased, Transfer Out."""
        url = f"/api/v1/ipd/admissions/{self.admission.id}/non-standard-discharge/"

        # Test LAMA / DAMA
        lama_payload = {
            'dischargeType': 'LAMA_DAMA',
            'lamaReason': 'Family insists on taking patient to native hometown ayurvedic clinic.',
            'clinicalRisksExplained': True,
            'consequencesWarned': 'Severe risk of recurrent urosepsis and bacteremia if oral antibiotics not completed.',
            'refusalAcknowledged': True,
            'attendantName': 'Suresh Deshmukh',
            'attendantRelationship': 'Husband',
            'attendantContact': '9811223344',
            'finalizeExit': True,
        }
        res_lama = self.client.post(url, lama_payload, format='json')
        self.assertEqual(res_lama.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_lama.data['dischargeType'], 'LAMA_DAMA')

        self.admission.refresh_from_db()
        self.assertEqual(self.admission.status, AdmissionStatus.LAMA)

    def test_09_mrd_coding_and_digital_seal(self):
        """Test MRD coding with ICD-10, CPT codes, and SHA-256 seal archival."""
        dossier = MedicalRecordsDossier.objects.create(
            admission=self.admission,
            dossier_status=MRDDossierStatus.TRANSFERRED_FROM_IPD,
            statutory_retention_until=(timezone.now() + timedelta(days=3652)).date()
        )

        url = f"/api/v1/ipd/mrd/dossiers/{dossier.id}/"
        payload = {
            'primaryIcd10Code': 'N10',
            'primaryIcd10Desc': 'Acute tubulo-interstitial nephritis / Pyelonephritis',
            'secondaryIcd10Codes': ['N39.0', 'R50.9'],
            'cptCodes': ['99223', '99232', '87086'],
            'drgCode': 'DRG-689',
            'physicalBox': 'Rack-C4-Shelf-2-Box-18',
            'sealArchive': True,
        }
        response = self.client.post(url, payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.data
        self.assertEqual(data['dossierStatus'], 'SEALED_ARCHIVED')
        self.assertEqual(data['primaryIcd10Code'], 'N10')
        self.assertIsNotNone(data['digitalSealHash'])
        self.assertIsNotNone(data['archivedAt'])


class IPDFinancialGateMoneyTests(APITestCase):
    """Gate 3 is Billing's decision: zero balance or a billing supervisor's override; IPD only records the result."""
    setUp = IPDPhase8DischargeAndMRDTests.setUp
    settle_bill = IPDPhase8DischargeAndMRDTests.settle_bill
    clear_nocs = IPDPhase8DischargeAndMRDTests.clear_nocs
    NURSING_DONE = IPDPhase8DischargeAndMRDTests.NURSING_DONE

    def clear_gates_1_2(self):
        InpatientDischargeService.initiate_discharge(self.admission.id, user=self.doc_user)
        InpatientDischargeService.update_clinical_gate(self.admission.id, user=self.doc_user, data={'signNow': True})
        self.clear_nocs()

    def gate(self, user, **body):
        self.client.force_authenticate(user=user)
        return self.client.post(f"/api/v1/ipd/admissions/{self.admission.id}/discharge-clearance/financial/", body, format='json')

    def mk(self, name, role):
        u = User.objects.create_user(username=name, email=f'{name}@h.test', password='x', role=role)
        assign_ipd(u)
        return u

    def test_only_billing_clears_the_gate(self):
        self.clear_gates_1_2()
        self.settle_bill()
        self.assertEqual(self.gate(self.nurse_user).status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.gate(self.doc_user).status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.gate(self.cashier_user).status_code, status.HTTP_200_OK)

    def test_unpaid_balance_needs_a_billing_supervisor(self):
        from apps.billing.models import DischargeClearanceStatus, FinancialDischargeClearance
        self.clear_gates_1_2()
        res = self.gate(self.cashier_user, balanceOverrideReason='Patient promises to pay next week')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)                    # a cashier cannot waive money
        self.assertFalse(FinancialDischargeClearance.objects.filter(admission=self.admission).exists())
        sup = self.mk('bill_sup', RoleType.BILLING_SUPERVISOR)
        self.assertEqual(self.gate(sup, balanceOverrideReason='Charity case approved by MS').status_code, status.HTTP_200_OK)
        fc = FinancialDischargeClearance.objects.get(admission=self.admission)
        self.assertEqual(fc.clearance_status, DischargeClearanceStatus.OVERRIDDEN)
        self.assertIn('Charity case', fc.override_reason)

    def test_paid_bill_records_billings_figures(self):
        from apps.billing.models import DischargeClearanceStatus, FinancialDischargeClearance
        self.clear_gates_1_2()
        self.settle_bill()
        res = self.gate(self.cashier_user)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        fc = FinancialDischargeClearance.objects.get(admission=self.admission)
        self.assertEqual(fc.clearance_status, DischargeClearanceStatus.CLEARED)
        self.admission.gate_clearance.refresh_from_db()
        self.assertEqual(self.admission.gate_clearance.final_bill_amount, fc.net_payable)
        self.assertIn(fc.qr_verification_token, self.admission.gate_clearance.billing_notes)

    def test_skipping_clinical_gates_needs_hospital_admin_and_reason(self):
        from apps.audit.models import AuditLog
        InpatientDischargeService.initiate_discharge(self.admission.id, user=self.doc_user)
        self.settle_bill()
        self.assertEqual(self.gate(self.cashier_user, override=True, overrideReason='Patient leaving now').status_code, status.HTTP_403_FORBIDDEN)
        wm = self.mk('wm_gate', RoleType.WARD_MANAGER)
        self.assertEqual(self.gate(wm, override=True).status_code, status.HTTP_403_FORBIDDEN)  # a Ward Manager is not Billing
        boss = User.objects.create_user(username='ha_gate', email='ha_gate@h.test', password='x', role=RoleType.HOSPITAL_ADMIN)
        self.assertEqual(self.gate(boss, override=True).status_code, status.HTTP_400_BAD_REQUEST)  # no reason
        self.assertEqual(self.gate(boss, override=True, overrideReason='Transfer to tertiary centre').status_code, status.HTTP_200_OK)
        self.assertTrue(AuditLog.objects.filter(action='IPD_DISCHARGE_GATES_OVERRIDDEN', entity_id=str(self.admission.id)).exists())
