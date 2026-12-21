"""A client hospital has no default bed price: a bed whose type Billing has not priced cannot take a patient."""
from decimal import Decimal

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.billing.models import TariffMaster
from apps.emergency.testing_beds import ward_bed
from apps.ipd.models import InpatientAdmission
from apps.ipd.testing import assign_ipd, reserve_bed
from apps.patients.models import Patient


class BedPriceGateTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username='gate_admin', email='gate_admin@t.test', password='Password123!',
                                              role=RoleType.HOSPITAL_ADMIN)
        assign_ipd(self.admin)
        self.patient = Patient.objects.create(first_name='Asha', last_name='Rao', gender='F', date_of_birth='1990-01-01',
                                              uhid='UHID-GATE-001')
        self.bed = ward_bed('GATE-B01', Decimal('0'))   # type STANDARD -> Billing code BED-GEN-01
        TariffMaster.objects.filter(code='BED-GEN-01').delete()
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def admit(self):
        if not getattr(self, 'request_id', None):   # one reservation per patient (the ward reserves once)
            self.request_id = reserve_bed(self.patient, self.bed)
        return self.client.post('/api/v1/ipd/admissions/', {
            'patientId': str(self.patient.id), 'bedId': str(self.bed.id), 'bedRequestId': self.request_id}, format='json')

    @override_settings(HMS_INSTANCE='client', HMS_MULTI_HOSPITAL=False)
    def test_client_hospital_blocks_a_bed_with_no_price_then_admits_once_billing_prices_it(self):
        r = self.admit()
        self.assertEqual(r.status_code, 400, r.data)
        self.assertIn('no price yet', r.data['error'])
        self.assertFalse(InpatientAdmission.objects.exists())
        TariffMaster.objects.create(code='BED-GEN-01', name='General bed (per day)', department='IPD',
                                    base_price=Decimal('1800.00'), is_active=True)
        r = self.admit()
        self.assertIn(r.status_code, (200, 201), r.data)
        self.assertEqual(InpatientAdmission.objects.count(), 1)

    @override_settings(HMS_INSTANCE='demo', HMS_MULTI_HOSPITAL=False)
    def test_the_demo_is_unchanged(self):
        r = self.admit()
        self.assertIn(r.status_code, (200, 201), r.data)

    @override_settings(HMS_INSTANCE='client', HMS_MULTI_HOSPITAL=False)
    def test_client_hospital_cannot_move_a_patient_to_a_bed_with_no_price(self):
        """Review fix (8 Dec 2026): a bed move is checked like an admission, so nobody is billed a made-up rate."""
        TariffMaster.objects.create(code='BED-GEN-01', name='General bed (per day)', department='IPD',
                                    base_price=Decimal('1800.00'), is_active=True)
        self.assertIn(self.admit().status_code, (200, 201))
        adm = InpatientAdmission.objects.get()
        icu = ward_bed('GATE-ICU1', Decimal('0'))
        icu.bed_type = 'ICU_VENTILATOR'   # a ventilator bed keeps BED-ICU-01 after the ICU split (14 Dec 2026)
        icu.save()
        TariffMaster.objects.filter(code='BED-ICU-01').delete()
        r = self.client.post(f'/api/v1/ipd/admissions/{adm.id}/transfer-bed/', {'toBedId': str(icu.id)}, format='json')
        self.assertEqual(r.status_code, 400, r.data)
        self.assertIn('no price yet', r.data['error'])
        adm.refresh_from_db()
        self.assertEqual(adm.bed_id, self.bed.id)
        TariffMaster.objects.create(code='BED-ICU-01', name='ICU bed (per day)', department='IPD',
                                    base_price=Decimal('6000.00'), is_active=True)
        r = self.client.post(f'/api/v1/ipd/admissions/{adm.id}/transfer-bed/', {'toBedId': str(icu.id)}, format='json')
        self.assertIn(r.status_code, (200, 201), r.data)
