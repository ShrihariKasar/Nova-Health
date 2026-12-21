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
    MedicationAdministration,
    InpatientMedicationOrder,
    InpatientMedicationRoute,
    InpatientMedicationFrequency,
    InpatientMedicationOrderStatus,
    MARStatus,
    WardMedicationIndent,
    WardMedicationIndentItem,
    IndentPriority,
    IndentStatus,
    InpatientDrugReturn,
    DrugReturnReason,
    DrugReturnStatus,
)


class IPDPhase5MedicationOrderEMARTests(TestCase):
    def setUp(self):
        self.client = APIClient()

        # Attending Doctor
        self.doc_user = User.objects.create_user(
            username='doc_kapoor',
            first_name='Ananya',
            last_name='Kapoor',
            email='ananya.kapoor@northhospital.com',
            password='Password123!',
            role=RoleType.DOCTOR,
        )
        self.doc_profile = DoctorProfile.objects.create(
            user=self.doc_user,
            license_number='MCI-99881',
            department='General Medicine',
            qualification='MD (Internal Medicine)',
            consultation_fee=Decimal('1200.00'),
        )

        # Primary Ward Nurse
        self.nurse_user = User.objects.create_user(
            username='nurse_anjali',
            first_name='Anjali',
            last_name='Menon',
            email='anjali.menon@northhospital.com',
            password='Password123!',
            role=RoleType.NURSE,
        )

        # Witness Nurse for Narcotics/High-Alert
        self.witness_nurse = User.objects.create_user(
            username='nurse_deepak',
            first_name='Deepak',
            last_name='Nair',
            email='deepak.nair@northhospital.com',
            password='Password123!',
            role=RoleType.NURSE,
        )
        assign_ipd(self.witness_nurse)

        # Pharmacist
        self.pharmacist_user = User.objects.create_user(
            username='pharm_rakesh',
            first_name='Rakesh',
            last_name='Gupta',
            email='rakesh.gupta@northhospital.com',
            password='Password123!',
            role=RoleType.PHARMACIST,
        )

        # Building, Floor, Ward, Bed
        self.dept = Department.objects.create(name='Medicine', code='MED')
        self.building = Building.objects.create(name='Main Block', code='MB')
        self.floor = Floor.objects.create(building=self.building, code='MB-F3', level=3, label='Floor 3')
        self.ward = Ward.objects.create(
            floor=self.floor,
            code='WARD-MED-A',
            name='Medical Ward A',
            ward_type='GENERAL',
            department=self.dept,
            planned_beds=10,
        )
        self.bed = Bed.objects.create(
            ward=self.ward,
            bed_number='M-301',
            status=BedStatus.OCCUPIED,
            daily_tariff=Decimal('2500.00'),
        )

        # Patient with documented Penicillin allergy
        self.patient_allergic = Patient.objects.create(
            uhid='UHID-TEST-00051',
            first_name='Vikram',
            last_name='Malhotra',
            date_of_birth='1980-05-15',
            gender='MALE',
            phone_number='9876543210',
            allergies=['Penicillin'],
        )

        # Inpatient Admission
        self.admission = InpatientAdmission.objects.create(
            admission_number='IPD-202610-00051',
            patient=self.patient_allergic,
            bed=self.bed,
            initial_ward=self.ward,
            current_ward=self.ward,
            admitting_doctor=self.doc_profile,
            admission_date=timezone.now(),
            status='ADMITTED',
            advance_amount_paid=Decimal('10000.00'),
        )
        assign_ipd(self.doc_user, self.nurse_user, self.witness_nurse)  # IPD staff: an active IPD department assignment


    def listed(self, name):
        """The pharmacy list item for `name` (a client hospital orders only from the pharmacy's own list)."""
        from apps.inventory.models import PharmacyMedicine
        med = PharmacyMedicine.objects.filter(name=name).first() or PharmacyMedicine.objects.create(
            item_code=f'IT-P5-{PharmacyMedicine.objects.count() + 1}', name=name)
        return str(med.id)

    def test_hard_allergy_stop_blocks_order_without_override(self):
        """Hard allergy stop must block prescribing penicillin/amoxicillin without doctor override justification."""
        self.client.force_authenticate(user=self.doc_user)
        payload = {
            'admissionId': str(self.admission.id),
            'medicineName': 'Amoxicillin 500mg Capsule',
            'medicineId': self.listed('Amoxicillin 500mg Capsule'),
            'dosage': '500mg',
            'route': InpatientMedicationRoute.ORAL,
            'frequency': InpatientMedicationFrequency.TID,
            'instructions': 'Take after food',
            'isHighAlert': False,
            'isNarcotic': False,
        }

        response = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/medications/', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertTrue(response.data.get('hasAllergyConflict'))
        self.assertIn('ALLERGY HARD STOP', response.data.get('error', ''))
        self.assertEqual(response.data.get('matchedAllergen'), 'Penicillin')
        self.assertEqual(InpatientMedicationOrder.objects.count(), 0)

    def test_hard_allergy_override_authorized_creates_order_and_emar(self):
        """Doctor can override allergy hard stop with explicit clinical justification."""
        self.client.force_authenticate(user=self.doc_user)
        payload = {
            'admissionId': str(self.admission.id),
            'medicineName': 'Amoxicillin 500mg Capsule',
            'medicineId': self.listed('Amoxicillin 500mg Capsule'),
            'dosage': '500mg',
            'route': InpatientMedicationRoute.ORAL,
            'frequency': InpatientMedicationFrequency.TID,
            'instructions': 'Supervised administration under antihistamine cover',
            'allergyOverrideAuthorized': True,
            'allergyOverrideReason': 'Benefits outweigh risks, mild childhood reaction confirmed non-anaphylactic, resuscitation team on standby',
        }

        response = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/medications/', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(InpatientMedicationOrder.objects.count(), 1)
        order = InpatientMedicationOrder.objects.first()
        self.assertTrue(order.has_allergy_conflict)
        self.assertTrue(order.allergy_override_authorized)
        self.assertEqual(order.allergy_overridden_by, self.doc_user)
        self.assertEqual(order.status, InpatientMedicationOrderStatus.ACTIVE)

        # e-MAR scheduled slots generated (TID = 3 slots: 08:00, 14:00, 20:00)
        mar_slots = MedicationAdministration.objects.filter(medication_order=order)
        self.assertEqual(mar_slots.count(), 3)
        slots = list(mar_slots.values_list('scheduled_time', flat=True))
        self.assertIn('08:00', slots)
        self.assertIn('14:00', slots)
        self.assertIn('20:00', slots)

    def test_inpatient_medication_order_frequencies_and_auto_emar(self):
        """Prescribing BD medication automatically schedules 08:00 and 20:00 e-MAR records."""
        self.client.force_authenticate(user=self.doc_user)
        payload = {
            'admissionId': str(self.admission.id),
            'medicineName': 'Paracetamol 650mg Tablet',
            'medicineId': self.listed('Paracetamol 650mg Tablet'),
            'dosage': '650mg',
            'route': InpatientMedicationRoute.ORAL,
            'frequency': InpatientMedicationFrequency.BD,
            'instructions': 'For fever > 100 F',
        }

        response = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/medications/', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        order = InpatientMedicationOrder.objects.get(id=response.data['id'])
        self.assertFalse(order.has_allergy_conflict)

        mar_slots = MedicationAdministration.objects.filter(medication_order=order)
        self.assertEqual(mar_slots.count(), 2)
        times = list(mar_slots.values_list('scheduled_time', flat=True))
        self.assertIn('08:00', times)
        self.assertIn('20:00', times)

    def test_emar_bedside_administration_actions(self):
        """Nurse records dose given, refusal with omission reason, and checks validation."""
        self.client.force_authenticate(user=self.doc_user)
        # Create an order
        order_res = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/medications/', {
            'medicineName': 'Pantoprazole 40mg IV',
            'medicineId': self.listed('Pantoprazole 40mg IV'),
            'dosage': '40mg',
            'route': InpatientMedicationRoute.IV_BOLUS,
            'frequency': InpatientMedicationFrequency.OD,
        }, format='json')
        self.assertEqual(order_res.status_code, status.HTTP_201_CREATED)

        mar_slot = MedicationAdministration.objects.filter(medication_order_id=order_res.data['id']).first()
        self.assertIsNotNone(mar_slot)
        self.assertEqual(mar_slot.status, MARStatus.SCHEDULED)

        # Switch to Nurse
        self.client.force_authenticate(user=self.nurse_user)

        # 1. Action PATIENT_REFUSED without omission reason should FAIL
        refuse_fail = self.client.post(f'/api/v1/ipd/mar/{mar_slot.id}/action/', {
            'action': 'PATIENT_REFUSED',
            'omissionReason': '',
        }, format='json')
        self.assertEqual(refuse_fail.status_code, status.HTTP_400_BAD_REQUEST)

        # 2. Action PATIENT_REFUSED with omission reason succeeds
        refuse_ok = self.client.post(f'/api/v1/ipd/mar/{mar_slot.id}/action/', {
            'action': 'PATIENT_REFUSED',
            'omissionReason': 'Patient experienced mild nausea and requested delay',
        }, format='json')
        self.assertEqual(refuse_ok.status_code, status.HTTP_200_OK)
        mar_slot.refresh_from_db()
        self.assertEqual(mar_slot.status, MARStatus.PATIENT_REFUSED)
        self.assertFalse(mar_slot.is_given)
        self.assertEqual(mar_slot.administered_by, self.nurse_user)

        # 3. Mark GIVEN
        give_res = self.client.post(f'/api/v1/ipd/mar/{mar_slot.id}/action/', {
            'action': 'GIVEN',
            'siteOfAdministration': 'Left forearm IV cannula',
            'remarks': 'Flushed with 5ml normal saline, no adverse reaction',
        }, format='json')
        self.assertEqual(give_res.status_code, status.HTTP_200_OK)
        mar_slot.refresh_from_db()
        self.assertEqual(mar_slot.status, MARStatus.GIVEN)
        self.assertTrue(mar_slot.is_given)
        self.assertEqual(mar_slot.site_of_administration, 'Left forearm IV cannula')

    def test_emar_dual_witness_narcotic_protocol(self):
        """High-Alert / Narcotic medication administration requires dual-witness signoff."""
        self.client.force_authenticate(user=self.doc_user)
        # Create narcotic order
        order_res = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/medications/', {
            'medicineName': 'Fentanyl 50mcg Injection',
            'medicineId': self.listed('Fentanyl 50mcg Injection'),
            'dosage': '50mcg',
            'route': InpatientMedicationRoute.IV_BOLUS,
            'frequency': InpatientMedicationFrequency.STAT,
            'isHighAlert': True,
            'isNarcotic': True,
        }, format='json')
        self.assertEqual(order_res.status_code, status.HTTP_201_CREATED)

        mar_slot = MedicationAdministration.objects.filter(medication_order_id=order_res.data['id']).first()
        self.assertTrue(mar_slot.is_high_alert)
        self.assertTrue(mar_slot.is_narcotic)

        # Nurse administers with dual witness nurse
        self.client.force_authenticate(user=self.nurse_user)
        act_res = self.client.post(f'/api/v1/ipd/mar/{mar_slot.id}/action/', {
            'action': 'GIVEN',
            'siteOfAdministration': 'Central Venous Catheter Port',
            'dualWitnessNurseId': str(self.witness_nurse.id),
            'remarks': 'Double verified dose calculation and vial label with Staff Nurse Deepak Nair',
        }, format='json')
        self.assertEqual(act_res.status_code, status.HTTP_200_OK)

        mar_slot.refresh_from_db()
        self.assertEqual(mar_slot.status, MARStatus.GIVEN)
        self.assertEqual(mar_slot.administered_by, self.nurse_user)
        self.assertEqual(mar_slot.dual_witness_nurse, self.witness_nurse)
        self.assertIsNotNone(mar_slot.dual_witness_at)

    def test_emar_witness_is_another_chosen_ipd_nurse(self):
        """9 Dec 2026 (gap §30.6): a high-alert / narcotic dose is given only with a second IPD nurse staff chose; never a typed name."""
        self.client.force_authenticate(user=self.doc_user)
        order_res = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/medications/', {
            'medicineName': 'Morphine 2mg Injection', 'medicineId': self.listed('Morphine 2mg Injection'), 'dosage': '2mg',
            'route': InpatientMedicationRoute.IV_BOLUS, 'frequency': InpatientMedicationFrequency.STAT,
            'isHighAlert': True, 'isNarcotic': True}, format='json')
        self.assertEqual(order_res.status_code, status.HTTP_201_CREATED)
        slot = MedicationAdministration.objects.filter(medication_order_id=order_res.data['id']).first()
        outsider = User.objects.create_user(username='nurse_out', email='out@h.test', password='x', role=RoleType.NURSE)
        self.client.force_authenticate(user=self.nurse_user)
        url = f'/api/v1/ipd/mar/{slot.id}/action/'
        for extra in ({}, {'dualWitnessName': 'Deepak'}, {'dualWitnessNurseId': 'not-a-uuid'},
                      {'dualWitnessNurseId': str(self.nurse_user.id)}, {'dualWitnessNurseId': str(outsider.id)},
                      {'dualWitnessNurseId': str(self.doc_user.id)}):
            r = self.client.post(url, {'action': 'GIVEN', **extra}, format='json')
            self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST, extra)
            slot.refresh_from_db()
            self.assertEqual((slot.is_given, slot.dual_witness_nurse_id), (False, None))
        r = self.client.post(url, {'action': 'GIVEN', 'dualWitnessNurseId': str(self.witness_nurse.id)}, format='json')
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        slot.refresh_from_db()
        self.assertEqual((slot.is_given, slot.dual_witness_nurse, slot.administered_by), (True, self.witness_nurse, self.nurse_user))

    def test_emar_dose_not_given_needs_no_witness(self):
        self.client.force_authenticate(user=self.doc_user)
        order_res = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/medications/', {
            'medicineName': 'Morphine 2mg Injection', 'medicineId': self.listed('Morphine 2mg Injection'), 'dosage': '2mg',
            'route': InpatientMedicationRoute.IV_BOLUS, 'frequency': InpatientMedicationFrequency.STAT,
            'isHighAlert': True, 'isNarcotic': True}, format='json')
        slot = MedicationAdministration.objects.filter(medication_order_id=order_res.data['id']).first()
        self.client.force_authenticate(user=self.nurse_user)
        r = self.client.post(f'/api/v1/ipd/mar/{slot.id}/action/', {'action': 'PATIENT_REFUSED', 'omissionReason': 'Patient declined'}, format='json')
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        slot.refresh_from_db()
        self.assertIsNone(slot.dual_witness_nurse_id)

    def test_discontinue_medication_order_holds_remaining_doses(self):
        """Discontinuing an inpatient prescription order updates active order to DISCONTINUED and holds scheduled doses."""
        self.client.force_authenticate(user=self.doc_user)
        order_res = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/medications/', {
            'medicineName': 'Ondansetron 4mg IV',
            'medicineId': self.listed('Ondansetron 4mg IV'),
            'dosage': '4mg',
            'route': InpatientMedicationRoute.IV_BOLUS,
            'frequency': InpatientMedicationFrequency.TID,
        }, format='json')
        order_id = order_res.data['id']

        # Nurse administers the first dose
        first_slot = MedicationAdministration.objects.filter(medication_order_id=order_id).first()
        self.client.force_authenticate(user=self.nurse_user)
        self.client.post(f'/api/v1/ipd/mar/{first_slot.id}/action/', {'action': 'GIVEN'}, format='json')

        # Doctor discontinues the order
        self.client.force_authenticate(user=self.doc_user)
        disc_res = self.client.post(f'/api/v1/ipd/medications/{order_id}/discontinue/', {
            'reason': 'Patient symptom resolved, oral antiemetic not needed',
        }, format='json')
        self.assertEqual(disc_res.status_code, status.HTTP_200_OK)
        self.assertEqual(disc_res.data['status'], InpatientMedicationOrderStatus.DISCONTINUED)

        # First slot remains GIVEN
        first_slot.refresh_from_db()
        self.assertEqual(first_slot.status, MARStatus.GIVEN)

        # Other slots are now HELD_BY_DOCTOR
        remaining = MedicationAdministration.objects.filter(medication_order_id=order_id).exclude(id=first_slot.id)
        for slot in remaining:
            self.assertEqual(slot.status, MARStatus.HELD_BY_DOCTOR)
            self.assertIn('Order discontinued', slot.omission_reason)

    def _formulary(self):
        """Two formulary medicines with stock, as the Pharmacy holds them."""
        from datetime import date
        from apps.inventory.models import PharmacyMedicine
        from apps.pharmacy.models import PharmacyBatch, PharmacySupplier
        sup = PharmacySupplier.objects.create(supplier_code='SUP-IPD-T', name='Ward Supply Co', phone='+910000000000')
        made = []
        for code, name, price, qty in (('CTX', 'Inj. Ceftriaxone 1g', '120.00', 20), ('PCM', 'Tab. Paracetamol 650mg', '5.00', 100)):
            med = PharmacyMedicine.objects.create(item_code=code, name=name, unit_price=Decimal(price))
            batch = PharmacyBatch.objects.create(medicine=med, supplier=sup, batch_number=f'{code}-B1', manufacturing_date=date(2025, 1, 1),
                                                 expiry_date=date(2028, 1, 1), initial_quantity=qty, available_quantity=qty,
                                                 cost_price=Decimal(price), mrp_price=Decimal(price), received_by=self.pharmacist_user)
            made.append((med, batch))
        return made

    def test_ward_medication_indent_and_pharmacy_dispense(self):
        """IPD -> Pharmacy: a ward indent becomes a Pharmacy IPD order; Pharmacy's issue takes stock, charges the
        running bill once and marks the indent dispensed. Prices are the formulary's, not the screen's."""
        from apps.billing.models import IPDRunningLedger
        from apps.ipd.models import MedicationAdministration
        from apps.pharmacy.models import PharmacyDispenseOrder
        (ctx, ctx_batch), (pcm, pcm_batch) = self._formulary()
        mar_before = MedicationAdministration.objects.filter(admission=self.admission).count()

        self.client.force_authenticate(user=self.nurse_user)
        res = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/indents/', {
            'priority': IndentPriority.URGENT, 'notes': 'Urgent dose replenishment for morning shift',
            'items': [
                {'medicineId': str(ctx.id), 'dosage': '1g', 'route': 'IV_INFUSION', 'quantityRequested': 4, 'unitPrice': '1.00'},
                {'medicineName': 'Tab. Paracetamol 650mg', 'dosage': '650mg', 'route': 'ORAL', 'quantityRequested': 10},
            ]}, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        indent_id = res.data['id']
        self.assertTrue(res.data['indentNumber'].startswith('IND-'))
        self.assertEqual(Decimal(str(res.data['totalCost'])), Decimal('530.00'))  # formulary 4 x 120 + 10 x 5; the typed 1.00 is ignored
        self.assertEqual(res.data['status'], IndentStatus.SUBMITTED)

        # it reached Pharmacy's IPD queue
        indent = WardMedicationIndent.objects.get(id=indent_id)
        order = indent.pharmacy_order
        self.assertIsNotNone(order)
        self.assertEqual(order.encounter_type, 'IPD')
        self.assertEqual(order.admission_id, self.admission.id)
        self.assertEqual(order.priority, 'URGENT')
        self.assertEqual(sorted((i.medicine.item_code, i.prescribed_quantity) for i in order.items.all()), [('CTX', 4), ('PCM', 10)])
        self.client.force_authenticate(user=self.pharmacist_user)
        queue = self.client.get('/api/v1/pharmacy/ipd/queue/', {'tab': 'requests'})
        self.assertEqual(queue.status_code, 200)
        self.assertIn(order.order_number, [r['order_number'] for r in queue.data])
        self.assertFalse(IPDRunningLedger.objects.filter(admission=self.admission).exists())  # nothing billed before the issue

        # Pharmacy issues it from its own queue
        iss = self.client.post(f'/api/v1/pharmacy/ipd/issue/{order.id}/', {'received_by': 'Ward nurse'}, format='json')
        self.assertEqual(iss.status_code, 200, iss.data)
        ctx_batch.refresh_from_db()
        pcm_batch.refresh_from_db()
        self.assertEqual((ctx_batch.available_quantity, pcm_batch.available_quantity), (16, 90))   # stock taken once
        charges = IPDRunningLedger.objects.filter(admission=self.admission)
        self.assertEqual(sum(c.amount for c in charges), Decimal('530.00'))                          # running bill charged once
        indent.refresh_from_db()
        self.assertEqual(indent.status, IndentStatus.DISPENSED)
        self.assertEqual(indent.dispensed_by, self.pharmacist_user)
        for itm in indent.items.all():
            self.assertEqual(itm.quantity_dispensed, itm.quantity_requested)
            self.assertEqual(itm.status, 'DISPENSED')
        # doses come from IPD's medication orders: the issue adds no MAR rows
        self.assertEqual(MedicationAdministration.objects.filter(admission=self.admission).count(), mar_before)

        # dispensing again from the IPD screen changes nothing
        again = self.client.post(f'/api/v1/ipd/indents/{indent_id}/dispense/', {}, format='json')
        self.assertEqual(again.status_code, 200)
        ctx_batch.refresh_from_db()
        self.assertEqual(ctx_batch.available_quantity, 16)
        self.assertEqual(IPDRunningLedger.objects.filter(admission=self.admission).count(), charges.count())
        self.assertEqual(PharmacyDispenseOrder.objects.filter(admission=self.admission).count(), 1)

    def test_ipd_dispense_goes_through_pharmacy_stock(self):
        """Dispensing from the IPD screen issues the linked Pharmacy order (stock and bill), never just a status flip."""
        from apps.billing.models import IPDRunningLedger
        (ctx, ctx_batch), _ = self._formulary()
        self.client.force_authenticate(user=self.nurse_user)
        res = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/indents/',
                               {'items': [{'medicineId': str(ctx.id), 'quantityRequested': 3}]}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.client.force_authenticate(user=self.pharmacist_user)
        disp = self.client.post(f"/api/v1/ipd/indents/{res.data['id']}/dispense/", {}, format='json')
        self.assertEqual(disp.status_code, 200, disp.data)
        self.assertEqual(disp.data['status'], IndentStatus.DISPENSED)
        ctx_batch.refresh_from_db()
        self.assertEqual(ctx_batch.available_quantity, 17)
        self.assertEqual(sum(c.amount for c in IPDRunningLedger.objects.filter(admission=self.admission)), Decimal('360.00'))

    def test_short_issue_charges_what_was_issued_and_stays_open(self):
        """Phase 3 finding: an issue with too little stock used to be marked DISPENSED (the rest could never follow) and
        charged the ordered total; with no stock at all it issued nothing yet said DISPENSED."""
        from datetime import date
        from apps.billing.models import IPDRunningLedger
        from apps.pharmacy.models import PharmacyBatch, PharmacyDispenseOrder
        (ctx, ctx_batch), _ = self._formulary()                                          # 20 in stock at 120.00
        self.client.force_authenticate(user=self.nurse_user)
        res = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/indents/',
                               {'items': [{'medicineId': str(ctx.id), 'quantityRequested': 25}]}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        url = f"/api/v1/ipd/indents/{res.data['id']}/dispense/"
        self.client.force_authenticate(user=self.pharmacist_user)
        first = self.client.post(url, {}, format='json')
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(first.data['status'], IndentStatus.PARTIALLY_DISPENSED)
        order = PharmacyDispenseOrder.objects.get(admission=self.admission)
        self.assertEqual(order.status, 'PARTIALLY_DISPENSED')
        self.assertEqual(sum(c.amount for c in IPDRunningLedger.objects.filter(admission=self.admission)), Decimal('2400.00'))  # 20, not 25
        empty = self.client.post(url, {}, format='json')                                 # shelf empty now
        self.assertEqual(empty.status_code, 400)
        self.assertIn('no stock', empty.data['error'])
        PharmacyBatch.objects.create(medicine=ctx, supplier=ctx_batch.supplier, batch_number='CTX-B2', manufacturing_date=date(2025, 6, 1),
                                     expiry_date=date(2028, 6, 1), initial_quantity=10, available_quantity=10, cost_price=Decimal('120.00'),
                                     mrp_price=Decimal('120.00'), received_by=self.pharmacist_user)
        rest = self.client.post(url, {}, format='json')                                  # stock arrived: the rest follows
        self.assertEqual(rest.status_code, 200, rest.data)
        self.assertEqual(rest.data['status'], IndentStatus.DISPENSED)
        self.assertEqual(sum(c.amount for c in IPDRunningLedger.objects.filter(admission=self.admission)), Decimal('3000.00'))  # 25 × 120

    def test_indent_refuses_medicines_outside_the_formulary(self):
        from apps.inventory.models import PharmacyMedicine
        self._formulary()
        before = PharmacyMedicine.objects.count()
        self.client.force_authenticate(user=self.nurse_user)
        res = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/indents/',
                               {'items': [{'medicineName': 'Imaginary Drug 5mg', 'quantityRequested': 2}]}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('not in the pharmacy formulary', res.data['error'])
        self.assertEqual(PharmacyMedicine.objects.count(), before)                       # nothing invented
        self.assertFalse(WardMedicationIndent.objects.filter(admission=self.admission).exists())

    def _issue(self, med, qty):
        """Indent and Pharmacy issue: `qty` units of `med` reach this admission."""
        self.client.force_authenticate(user=self.nurse_user)
        res = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/indents/',
                               {'items': [{'medicineId': str(med.id), 'quantityRequested': qty}]}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.client.force_authenticate(user=self.pharmacist_user)
        self.assertEqual(self.client.post(f"/api/v1/ipd/indents/{res.data['id']}/dispense/", {}, format='json').status_code, 200)

    def _return(self, user, med_name, qty, intact=True):
        self.client.force_authenticate(user=user)
        return self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/drug-returns/', {
            'medicineName': med_name, 'quantityReturned': qty, 'unitPrice': '1.00',
            'returnReason': DrugReturnReason.MEDICATION_CHANGED, 'conditionVerified': intact}, format='json')

    def test_inpatient_drug_return_and_credit_note(self):
        """Ward return -> Pharmacy accepts: units back into the issuing batch, running bill credited at the price
        charged, once."""
        from apps.billing.models import IPDRunningLedger
        (ctx, ctx_batch), _ = self._formulary()
        self._issue(ctx, 4)                                                              # 4 x 120 = 480 charged
        ctx_batch.refresh_from_db()
        self.assertEqual(ctx_batch.available_quantity, 16)

        ret_res = self._return(self.nurse_user, 'Inj. Ceftriaxone 1g', 2)
        self.assertEqual(ret_res.status_code, status.HTTP_201_CREATED, ret_res.data)
        ret_id = ret_res.data['id']
        self.assertTrue(ret_res.data['returnNumber'].startswith('RET-'))
        self.assertEqual(Decimal(str(ret_res.data['creditAmount'])), Decimal('240.00'))  # price charged, not the typed 1.00
        self.assertEqual(ret_res.data['status'], DrugReturnStatus.SUBMITTED)

        # a ward nurse cannot accept it: that is Pharmacy's step
        self.client.force_authenticate(user=self.nurse_user)
        self.assertEqual(self.client.post(f'/api/v1/ipd/drug-returns/{ret_id}/accept/', {}, format='json').status_code, 403)

        self.client.force_authenticate(user=self.pharmacist_user)
        accept_res = self.client.post(f'/api/v1/ipd/drug-returns/{ret_id}/accept/', {}, format='json')
        self.assertEqual(accept_res.status_code, status.HTTP_200_OK, accept_res.data)
        self.assertEqual(accept_res.data['status'], DrugReturnStatus.ACCEPTED_CREDITED)
        self.assertTrue(accept_res.data['creditNoteReference'].startswith('CN-PHARM-RET-'))
        drug_return = InpatientDrugReturn.objects.get(id=ret_id)
        self.assertEqual(drug_return.received_by_pharmacist, self.pharmacist_user)
        self.assertIsNotNone(drug_return.credited_at)

        ctx_batch.refresh_from_db()
        self.assertEqual(ctx_batch.available_quantity, 18)                              # back into the issuing batch
        bill = IPDRunningLedger.objects.filter(admission=self.admission)
        self.assertEqual(sum(e.amount for e in bill), Decimal('240.00'))                 # 480 charged - 240 credited

        # accepting again changes nothing
        again = self.client.post(f'/api/v1/ipd/drug-returns/{ret_id}/accept/', {}, format='json')
        self.assertEqual(again.status_code, 400)
        ctx_batch.refresh_from_db()
        self.assertEqual(ctx_batch.available_quantity, 18)
        self.assertEqual(sum(e.amount for e in IPDRunningLedger.objects.filter(admission=self.admission)), Decimal('240.00'))

    def test_drug_return_limits(self):
        """Only medicine Pharmacy issued to this admission, never more than was issued; opened packs earn no credit."""
        from apps.billing.models import IPDRunningLedger
        (ctx, ctx_batch), (pcm, _) = self._formulary()
        self._issue(ctx, 4)
        self.assertEqual(self._return(self.nurse_user, 'Tab. Paracetamol 650mg', 1).status_code, 400)   # never issued
        self.assertEqual(self._return(self.nurse_user, 'Inj. Ceftriaxone 1g', 5).status_code, 400)      # more than issued
        self.assertEqual(self._return(self.nurse_user, 'Inj. Ceftriaxone 1g', 3).status_code, 201)
        self.assertEqual(self._return(self.nurse_user, 'Inj. Ceftriaxone 1g', 2).status_code, 400)      # only 1 left

        opened = self._return(self.nurse_user, 'Inj. Ceftriaxone 1g', 1, intact=False)
        self.assertEqual(opened.status_code, 201)
        self.client.force_authenticate(user=self.pharmacist_user)
        res = self.client.post(f"/api/v1/ipd/drug-returns/{opened.data['id']}/accept/", {}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['status'], DrugReturnStatus.REJECTED_DESTROYED)
        ctx_batch.refresh_from_db()
        self.assertEqual(ctx_batch.available_quantity, 16)                              # nothing restocked
        self.assertEqual(sum(e.amount for e in IPDRunningLedger.objects.filter(admission=self.admission)), Decimal('480.00'))


    def test_pharmacy_discharge_clearance_waits_for_unissued_orders(self):
        """Pharmacy cannot clear the patient for discharge while a ward medicine order is not issued."""
        from apps.ipd.services import InpatientDischargeService
        (ctx, _), _ = self._formulary()
        self.client.force_authenticate(user=self.nurse_user)
        res = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/indents/',
                               {'items': [{'medicineId': str(ctx.id), 'quantityRequested': 2}]}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        with self.assertRaisesMessage(ValueError, 'not yet issued'):
            InpatientDischargeService.update_department_noc(self.admission.id, 'PHARMACY', user=self.pharmacist_user, cleared=True)
        self.client.force_authenticate(user=self.pharmacist_user)
        self.assertEqual(self.client.post(f"/api/v1/ipd/indents/{res.data['id']}/dispense/", {}, format='json').status_code, 200)
        c = InpatientDischargeService.update_department_noc(self.admission.id, 'PHARMACY', user=self.pharmacist_user, cleared=True)
        self.assertTrue(c.pharmacy_cleared)
