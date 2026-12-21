"""Strict formulary for IPD prescriptions: a client hospital prescribes only medicines from its pharmacy list."""
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.inventory.models import PharmacyMedicine
from apps.ipd.models import InpatientAdmission, InpatientMedicationOrder
from apps.patients.models import Patient


class FormularyPrescriptionTests(APITestCase):
    def setUp(self):
        self.doctor = User.objects.create_user(username='rxdoc', email='rxdoc@h.test', password='x', role=RoleType.DOCTOR,
                                               first_name='Arjun', last_name='Patel')
        DoctorProfile.objects.create(user=self.doctor, license_number='LIC-RX-1', department='General Medicine', qualification='MD')
        patient = Patient.objects.create(uhid='UHID-RX-1', first_name='Nana', last_name='K', gender='MALE', date_of_birth='1970-01-01')
        self.adm = InpatientAdmission.objects.create(admission_number='IPD-RX-1', patient=patient, status='ADMITTED', ward_name='Ward',
                                                     admitting_doctor=self.doctor.doctor_profile, admission_date=timezone.now())
        self.med = PharmacyMedicine.objects.create(item_code='TRAM50', name='Tramadol 50 mg Injection', generic_name='Tramadol',
                                                   is_narcotic=True, is_high_risk=True)
        self.client.force_authenticate(user=self.doctor)
        self.url = f'/api/v1/ipd/admissions/{self.adm.id}/medications/'

    def rx(self, **extra):
        return self.client.post(self.url, {'dosage': '50mg', 'route': 'IV_BOLUS', 'frequency': 'BD', **extra}, format='json')

    @override_settings(HMS_INSTANCE='client', HMS_MULTI_HOSPITAL=False)
    def test_client_refuses_a_typed_name_and_takes_the_list_item_with_its_flags(self):
        r = self.rx(medicineName='Tramadol')
        self.assertEqual(r.status_code, 400, r.data)
        self.assertIn('pharmacy list', r.data['error'])
        r = self.rx(medicineId='00000000-0000-0000-0000-000000000000', medicineName='Tramadol')
        self.assertEqual(r.status_code, 400, r.data)
        self.assertFalse(InpatientMedicationOrder.objects.exists())
        r = self.rx(medicineId=str(self.med.id), medicineName='anything typed', isNarcotic=False, isHighAlert=False)
        self.assertIn(r.status_code, (200, 201), r.data)
        order = InpatientMedicationOrder.objects.get()
        self.assertEqual(order.medicine_id, self.med.id)
        self.assertEqual(order.medicine_name, 'Tramadol 50 mg Injection')   # the list's name, not what was typed
        self.assertEqual(order.generic_name, 'Tramadol')
        self.assertTrue(order.is_narcotic and order.is_high_alert)          # the list's flags always apply

    @override_settings(HMS_INSTANCE='demo', HMS_MULTI_HOSPITAL=False)
    def test_the_demo_still_accepts_a_name(self):
        r = self.rx(medicineName='Paracetamol 650mg Tablet')
        self.assertIn(r.status_code, (200, 201), r.data)
