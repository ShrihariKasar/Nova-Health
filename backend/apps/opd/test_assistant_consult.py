"""F18 Task 1 (15 Dec 2026): the doctor's assistant writes the consultation, the doctor signs and closes.
- an assistant may save the shared draft and send the patient for tests for a doctor they are linked to;
- only the doctor (or an admin) closes the visit: an assistant's close is refused and creates nothing;
- "Send to doctor to sign" is a flag inside the draft (who, when); the assistant's next edit clears it, the doctor's keeps it;
- the visit shows who last saved the draft and when, and the flag, without mixing the flag into the form's draft."""
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.clinical.models import Consultation, Prescription
from apps.lab.models import LabOrder, LabTest
from apps.opd.models import AssistantAssignment, ConsultationDraft, OpdVisit, VisitStatus
from apps.patients.models import Patient


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class AssistantConsultationTests(TestCase):
    def setUp(self):
        self.raj = mk('raj', RoleType.DOCTOR)
        self.rp = DoctorProfile.objects.create(user=self.raj, license_number='R-1', department='General Medicine')
        self.pooja = mk('pooja', RoleType.DOCTOR_ASSISTANT)
        AssistantAssignment.objects.create(assistant=self.pooja, doctor=self.rp, active=True)
        self.stranger = mk('meena', RoleType.DOCTOR_ASSISTANT)   # an assistant of no doctor here
        self.p = Patient.objects.create(uhid='U-F18', first_name='Antinet', last_name='S', date_of_birth='2000-01-01', gender='FEMALE', phone_number='1')
        self.v = OpdVisit.objects.create(patient=self.p, doctor=self.rp, visit_date=timezone.localdate(), token_number=1,
                                         visit_number='V-F18', status=VisitStatus.IN_CONSULTATION)
        self.close_body = {'diagnosis': 'Viral fever', 'chief_complaint': 'Fever',
                           'medicines': [{'name': 'Paracetamol 500', 'dose': '1 tab', 'frequency': '1-0-1', 'days': 3}]}

    def api(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def url(self, part):
        return f'/api/v1/opd/visits/{self.v.id}/{part}/'

    def visit(self, u=None):
        r = self.api(u or self.raj).get(f'/api/v1/opd/visits/{self.v.id}/')
        self.assertEqual(r.status_code, 200, r.content)
        return r.json()

    # ---- only the doctor closes

    def test_an_assistant_cannot_close_and_nothing_is_created(self):
        r = self.api(self.pooja).post(self.url('complete'), self.close_body, format='json')
        self.assertEqual(r.status_code, 403, r.content)
        self.assertIn('Only the doctor can sign and close', r.content.decode())
        self.v.refresh_from_db()
        self.assertEqual(self.v.status, VisitStatus.IN_CONSULTATION)
        self.assertFalse(Consultation.objects.filter(visit=self.v).exists())
        self.assertFalse(Prescription.objects.filter(visit=self.v).exists())

    def test_the_linked_doctor_still_closes(self):
        r = self.api(self.raj).post(self.url('complete'), self.close_body, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.v.refresh_from_db()
        self.assertEqual(self.v.status, VisitStatus.COMPLETED)
        c = Consultation.objects.get(visit=self.v)
        self.assertEqual((c.performed_by, c.on_behalf_of), (self.raj, None))

    # ---- the shared draft

    def test_the_linked_assistant_saves_the_draft_and_the_visit_shows_who(self):
        r = self.api(self.pooja).put(self.url('consultation/draft'), {'diagnosis': 'Viral fever'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        out = self.visit()
        self.assertEqual(out['draft'], {'diagnosis': 'Viral fever'})
        self.assertEqual(out['draftBy'], 'Pooja T')
        self.assertTrue(out['draftAt'])
        self.assertIsNone(out['readyForSign'])

    def test_the_days_visit_list_carries_the_draft_writer_and_the_flag(self):
        self.api(self.pooja).put(self.url('consultation/draft'), {'diagnosis': 'Viral fever', 'readyForSign': True}, format='json')
        r = self.api(self.raj).get('/api/v1/opd/visits/', {'full': 1})
        self.assertEqual(r.status_code, 200, r.content)
        row = next(x for x in r.json()['visits'] if x['id'] == str(self.v.id))
        self.assertEqual((row['draft'], row['draftBy'], row['readyForSign']['by']), ({'diagnosis': 'Viral fever'}, 'Pooja T', 'Pooja T'))

    def test_an_assistant_of_another_doctor_cannot_touch_the_draft(self):
        r = self.api(self.stranger).put(self.url('consultation/draft'), {'diagnosis': 'X'}, format='json')
        self.assertEqual(r.status_code, 403, r.content)
        self.assertFalse(ConsultationDraft.objects.filter(visit=self.v).exists())

    def test_send_to_doctor_to_sign_is_kept_by_the_doctors_edit_and_cleared_by_the_assistants(self):
        r = self.api(self.pooja).put(self.url('consultation/draft'), {'diagnosis': 'Viral fever', 'readyForSign': True}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        out = self.visit()
        self.assertEqual(out['draft'], {'diagnosis': 'Viral fever'})            # the flag is not part of the form
        self.assertEqual(out['readyForSign']['by'], 'Pooja T')
        self.assertTrue(out['readyForSign']['at'])
        # the doctor edits the draft: still ready to sign
        self.api(self.raj).put(self.url('consultation/draft'), {'diagnosis': 'Viral fever, mild'}, format='json')
        out = self.visit()
        self.assertEqual((out['draft'], out['draftBy'], out['readyForSign']['by']), ({'diagnosis': 'Viral fever, mild'}, 'Raj T', 'Pooja T'))
        # the assistant changes it again: no longer ready until sent again
        self.api(self.pooja).put(self.url('consultation/draft'), {'diagnosis': 'Dengue?'}, format='json')
        self.assertIsNone(self.visit()['readyForSign'])

    def test_only_an_assistant_sends_a_draft_to_the_doctor(self):
        r = self.api(self.raj).put(self.url('consultation/draft'), {'diagnosis': 'X', 'readyForSign': True}, format='json')
        self.assertEqual(r.status_code, 400, r.content)

    def test_the_doctors_close_after_a_ready_draft_is_signed_by_the_doctor(self):
        self.api(self.pooja).put(self.url('consultation/draft'), {'diagnosis': 'Viral fever', 'readyForSign': True}, format='json')
        r = self.api(self.raj).post(self.url('complete'), self.close_body, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        c = Consultation.objects.get(visit=self.v)
        self.assertEqual((c.performed_by, c.on_behalf_of), (self.raj, None))   # signed by the doctor: no co-sign needed

    # ---- tests during the visit (decision 15 Dec 2026: the assistant can send too)

    def test_the_assistant_sends_for_tests_for_the_doctor(self):
        LabTest.objects.create(test_code='CBC', name='Complete Blood Count')
        r = self.api(self.pooja).post(self.url('send-for-tests'), {'tests': [{'code': 'CBC', 'priority': 'ROUTINE'}],
                                                                   'draft': {'diagnosis': 'Viral fever'}}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.v.refresh_from_db()
        self.assertEqual(self.v.status, VisitStatus.AWAITING_REPORTS)
        o = LabOrder.objects.get(encounter_id=str(self.v.id))
        self.assertIn('entered by Pooja T for the doctor', o.clinical_notes)
        self.assertEqual(self.visit()['draft'], {'diagnosis': 'Viral fever'})
