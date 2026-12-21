"""A patient's hospital stays on the OPD consultation (plan B, 17 Dec 2026): GET /opd/patients/<uhid>/stays lists every
admission, newest first, with the discharge summary once it is signed. The doctor and their assistant read it (the
assistant's read is logged); the front desk and nurses do not. No bill figures."""
from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.audit.models import AuditLog
from apps.ipd.models import DischargeSummary, InpatientAdmission
from apps.opd.models import AssistantAssignment
from apps.patients.models import Patient

URL = '/api/v1/opd/patients/{}/stays/'


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class PastStaysTests(TestCase):
    def setUp(self):
        self.raj = mk('raj', RoleType.DOCTOR)
        self.rp = DoctorProfile.objects.create(user=self.raj, license_number='R-1')
        self.smita, self.stranger = mk('smita', RoleType.DOCTOR_ASSISTANT), mk('stranger', RoleType.DOCTOR_ASSISTANT)
        AssistantAssignment.objects.create(assistant=self.smita, doctor=self.rp, active=True)
        self.desk, self.nurse = mk('desk', RoleType.RECEPTIONIST), mk('vik', RoleType.NURSE)
        p = Patient.objects.create(uhid='U-S1', first_name='Nana', last_name='S', date_of_birth='1990-05-06', gender='FEMALE', phone_number='1')
        now = timezone.now()
        self.a1 = InpatientAdmission.objects.create(admission_number='IPD-S-1', patient=p, admitting_doctor=self.rp, status='DISCHARGED',
                                                    ward_name='General Ward', admission_date=now - timedelta(days=10),
                                                    discharge_date=now - timedelta(days=6), admitting_diagnosis='Dengue fever')
        DischargeSummary.objects.create(
            summary_number='DS-S-1', admission=self.a1, consultant=self.rp, final_diagnosis='Dengue fever, recovered',
            discharge_medications_json=[{'medicineName': 'Paracetamol', 'dosage': '650 mg', 'frequency': 'TDS', 'duration': '5 days', 'instructions': 'after food'}],
            is_digitally_signed=True, signed_at=now - timedelta(days=6), signed_by=self.raj)
        a2 = InpatientAdmission.objects.create(admission_number='IPD-S-2', patient=p, admitting_doctor=self.rp, status='ADMITTED',
                                               ward_name='General Ward', admission_date=now, admitting_diagnosis='Fever with rash')
        DischargeSummary.objects.create(summary_number='DS-S-2', admission=a2, consultant=self.rp, final_diagnosis='Draft only')

    def c(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def test_doctor_sees_every_stay_newest_first_with_the_signed_summary(self):
        s = self.c(self.raj).get(URL.format('U-S1')).json()['stays']
        self.assertEqual([x['admissionNumber'] for x in s], ['IPD-S-2', 'IPD-S-1'])
        self.assertTrue(s[0]['inHospital'])
        self.assertIsNone(s[0]['summary'])            # the draft is never sent
        self.assertTrue(s[0]['summaryPending'])
        self.assertFalse(s[1]['inHospital'])
        self.assertEqual((s[1]['ward'], s[1]['consultant'], s[1]['diagnosis'], s[1]['howLeftLabel']),
                         ('General Ward', 'Dr. Raj T', 'Dengue fever', 'Discharged'))
        self.assertEqual(s[1]['summary']['finalDiagnosis'], 'Dengue fever, recovered')
        self.assertEqual(s[1]['summary']['medicines'][0]['medicineName'], 'Paracetamol')
        self.assertFalse(s[1]['summaryPending'])
        self.assertNotIn('money', s[1])
        self.assertNotIn('account', s[1])

    def test_the_assistant_reads_it_and_the_read_is_logged(self):
        self.assertEqual(self.c(self.smita).get(URL.format('U-S1')).status_code, 200)
        self.assertEqual(AuditLog.objects.filter(action='PAST_STAYS_VIEWED', entity_id='U-S1').count(), 1)
        self.c(self.raj).get(URL.format('U-S1'))     # a doctor's read is not logged
        self.assertEqual(AuditLog.objects.filter(action='PAST_STAYS_VIEWED').count(), 1)

    def test_desk_nurse_and_an_unlinked_assistant_are_refused(self):
        for u in (self.desk, self.nurse, self.stranger):
            r = self.c(u).get(URL.format('U-S1'))
            self.assertEqual(r.status_code, 403, u.role)
            self.assertEqual(r.json()['error'], "Only the doctor and their assistant see a patient's hospital stays.")

    def test_a_patient_never_admitted_has_an_empty_list(self):
        Patient.objects.create(uhid='U-S0', first_name='New', last_name='P', date_of_birth='1991-01-01', gender='MALE', phone_number='2')
        self.assertEqual(self.c(self.raj).get(URL.format('U-S0')).json(), {'stays': []})
        self.assertEqual(self.c(self.raj).get(URL.format('U-NOBODY')).json(), {'stays': []})

    def test_the_discharged_screen_still_sends_the_same_summary(self):
        from apps.ipd.discharged import stay, summary_dict
        self.assertEqual(stay(self.a1)['summary'], summary_dict(self.a1.clinical_discharge_summary))
