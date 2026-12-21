"""Remaining work Task 5 (D2.5, 11 Dec 2026): only this patient's doctor (an OPD visit with them, or their inpatient care
team), or an assistant linked to such a doctor, marks an outside report as seen. Security review (12 Dec 2026, user
decision): admins no longer (it records a clinical fact); cancelled / no-show visits and ended care-team places do not
count."""
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType
from apps.ipd.models import CareTeamMember, InpatientAdmission
from apps.opd.models import AssistantAssignment, OpdPatientDocument, OpdVisit
from apps.opd.test_records import DOCS, MEDIA, doc, mk
from apps.patients.models import Patient


@override_settings(MEDIA_ROOT=MEDIA)
class ShownRuleTests(TestCase):
    def setUp(self):
        self.p = Patient.objects.create(uhid='U-D1', first_name='Nana', last_name='S', date_of_birth='1990-05-06', gender='FEMALE', phone_number='1')
        self.treating, self.other = mk('raj', RoleType.DOCTOR), mk('vik', RoleType.DOCTOR)
        self.rp = DoctorProfile.objects.create(user=self.treating, license_number='L-raj', department='General')
        DoctorProfile.objects.create(user=self.other, license_number='L-vik', department='General')
        OpdVisit.objects.create(visit_number='V-SH-1', token_number=1, visit_date=timezone.localdate(), patient=self.p, doctor=self.rp)
        self.asst = mk('smita', RoleType.DOCTOR_ASSISTANT)
        self.d = self.c(self.asst).post(DOCS, doc(), format='multipart').json()

    def c(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def shown(self, u):
        return self.c(u).post(f"{DOCS}{self.d['id']}/shown/")

    def seen_at(self):
        return OpdPatientDocument.objects.get(id=self.d['id']).shown_to_doctor_at

    def test_treating_doctor_marks(self):
        self.assertEqual(self.shown(self.treating).status_code, 200)
        self.assertIsNotNone(self.seen_at())

    def test_other_doctor_refused(self):
        r = self.shown(self.other)
        self.assertEqual(r.status_code, 403, r.content)
        self.assertIsNone(self.seen_at())

    def test_assistant_of_treating_doctor_marks(self):
        AssistantAssignment.objects.create(assistant=self.asst, doctor=self.rp, active=True)
        self.assertEqual(self.shown(self.asst).status_code, 200)

    def test_assistant_of_no_treating_doctor_refused(self):
        self.assertEqual(self.shown(self.asst).status_code, 403)

    def test_care_team_doctor_marks(self):
        adm = InpatientAdmission.objects.create(admission_number='IPD-SH-1', patient=self.p, status='ADMITTED', admission_date=timezone.now())
        CareTeamMember.objects.create(admission=adm, user=self.other, job='CONSULTANT')
        self.assertEqual(self.shown(self.other).status_code, 200)

    def test_admins_refused(self):
        for name, role in (('ha', RoleType.HOSPITAL_ADMIN), ('oa', RoleType.DEPARTMENT_ADMIN)):
            self.assertEqual(self.shown(mk(name, role)).status_code, 403, role)
        self.assertIsNone(self.seen_at())

    def test_cancelled_or_no_show_visit_does_not_count(self):
        op = DoctorProfile.objects.get(user=self.other)
        for n, status in ((2, 'CANCELLED'), (3, 'NO_SHOW')):
            OpdVisit.objects.create(visit_number=f'V-SH-{n}', token_number=n, visit_date=timezone.localdate(), patient=self.p,
                                    doctor=op, status=status)
        self.assertEqual(self.shown(self.other).status_code, 403)

    def test_ended_care_team_place_does_not_count(self):
        adm = InpatientAdmission.objects.create(admission_number='IPD-SH-2', patient=self.p, status='ADMITTED', admission_date=timezone.now())
        CareTeamMember.objects.create(admission=adm, user=self.other, job='CONSULTANT', ended_at=timezone.now())
        self.assertEqual(self.shown(self.other).status_code, 403)

    def test_inactive_assistant_link_does_not_count(self):
        AssistantAssignment.objects.create(assistant=self.asst, doctor=self.rp, active=False)
        self.assertEqual(self.shown(self.asst).status_code, 403)
