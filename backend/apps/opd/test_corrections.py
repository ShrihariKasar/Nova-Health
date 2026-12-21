"""Corrections to a completed consultation (13 Nov 2026, corrections.py): the original note never changes; the treating
doctor or the department head adds a dated, signed addendum with a reason; assistants and other doctors cannot."""
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.audit.models import AuditLog
from apps.clinical.models import Consultation, ConsultationAddendum
from apps.opd.models import OpdVisit
from apps.organization.models import Department
from apps.patients.models import Patient


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class ConsultationCorrectionTests(TestCase):
    def setUp(self):
        self.raj, self.anil, self.head = mk('raj', RoleType.DOCTOR), mk('anil', RoleType.DOCTOR), mk('meena', RoleType.DOCTOR)
        self.asst = mk('smita', RoleType.DOCTOR_ASSISTANT)
        self.rp = DoctorProfile.objects.create(user=self.raj, license_number='R-1')
        DoctorProfile.objects.create(user=self.anil, license_number='A-1')
        self.gyn = Department.objects.create(code='GYNC', name='Gynaecology', template='CLINIC', head_user=self.head)
        self.p = Patient.objects.create(uhid='U-C1', first_name='Nana', last_name='S', date_of_birth='1990-05-06', gender='FEMALE', phone_number='1')
        self.v = OpdVisit.objects.create(patient=self.p, doctor=self.rp, clinic=self.gyn, visit_date=timezone.localdate(),
                                         token_number=1, visit_number='V-C1', status='COMPLETED')
        self.c = Consultation.objects.create(patient=self.p, doctor=self.rp, visit=self.v, chief_complaint='Pain',
                                             provisional_diagnosis='Ovarian cyst', icd10_codes=['N83.2'])
        self.url = f'/api/v1/opd/consultations/{self.c.id}/addenda/'

    def api(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def test_treating_doctor_adds_a_correction_and_the_original_stays(self):
        r = self.api(self.raj).post(self.url, {'part': 'DIAGNOSIS', 'text': 'Left ovarian cyst, 4 cm', 'reason': 'Scan read later'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        row = r.json()['consultation']
        self.assertEqual((row['diagnosis'], len(row['addenda']), row['addenda'][0]['by'], row['addenda'][0]['partLabel']),
                         ('Ovarian cyst', 1, 'Raj T', 'Diagnosis'))
        self.c.refresh_from_db()
        self.assertEqual(self.c.provisional_diagnosis, 'Ovarian cyst')
        self.assertTrue(AuditLog.objects.filter(action='CONSULTATION_ADDENDUM', entity_id=str(self.c.id)).exists())
        listed = self.api(self.raj).get('/api/v1/opd/consultations/mine/').json()['consultations']
        self.assertEqual(([x['id'] for x in listed], listed[0]['canAdd'], listed[0]['department']), ([str(self.c.id)], True, 'Gynaecology'))

    def test_department_head_may_add_other_doctors_and_assistants_may_not(self):
        self.assertEqual(self.api(self.head).post(self.url, {'part': 'ADVICE', 'text': 'Review in 6 weeks', 'reason': 'Audit of the case'}, format='json').status_code, 200)
        for u in (self.anil, self.asst):
            self.assertEqual(self.api(u).post(self.url, {'part': 'OTHER', 'text': 'x x x', 'reason': 'because'}, format='json').status_code, 403, u.role)
        self.assertEqual(self.api(self.anil).get('/api/v1/opd/consultations/mine/').json()['consultations'], [])
        self.assertEqual(self.api(self.asst).get('/api/v1/opd/consultations/mine/').status_code, 403)
        self.assertEqual(ConsultationAddendum.objects.count(), 1)

    def test_a_reason_and_a_part_are_required(self):
        bad = [{'part': 'DIAGNOSIS', 'text': 'Cyst', 'reason': ''}, {'part': 'DIAGNOSIS', 'text': '', 'reason': 'Scan read later'},
               {'part': 'NOPE', 'text': 'Cyst', 'reason': 'Scan read later'}]
        for body in bad:
            self.assertEqual(self.api(self.raj).post(self.url, body, format='json').status_code, 400, body)
        self.assertFalse(ConsultationAddendum.objects.exists())
