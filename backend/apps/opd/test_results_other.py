"""Report history learns Emergency and walk-in tests (patient-history plan task 1, 17 Dec 2026): a lab report ordered in
the Emergency department (order.encounter_id = the ED visit) shows as source ED; a lab report with no encounter and an
imaging report from an outside prescription (source WALK_IN) show as WALK_IN. Same rules as the hospital-stay tests:
listed only for the doctor and their assistant; opened by any doctor or the ordering doctor's assistant (a walk-in test
has no ordering doctor here, so doctors only); never by nurses or the front desk."""
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.emergency.models import EdVisit
from apps.lab.models import LabOrder, LabReport, LabTest
from apps.opd.models import AssistantAssignment
from apps.patients.models import Patient
from apps.radiology.models import Modality, RadiologyOrder, RadiologyReport, Study


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class EmergencyAndWalkInReportsTests(TestCase):
    def setUp(self):
        self.raj, self.other = mk('raj', RoleType.DOCTOR), mk('anil', RoleType.DOCTOR)
        self.rp = DoctorProfile.objects.create(user=self.raj, license_number='R-1')
        DoctorProfile.objects.create(user=self.other, license_number='A-1')
        self.smita, self.desk, self.nurse = mk('smita', RoleType.DOCTOR_ASSISTANT), mk('desk', RoleType.RECEPTIONIST), mk('vik', RoleType.NURSE)
        AssistantAssignment.objects.create(assistant=self.smita, doctor=self.rp, active=True)
        self.p = Patient.objects.create(uhid='U-R1', first_name='Nana', last_name='S', date_of_birth='1990-05-06', gender='FEMALE', phone_number='1')
        q = Patient.objects.create(uhid='U-R2', first_name='Other', last_name='P', date_of_birth='1980-01-01', gender='MALE', phone_number='2')
        now, path, clerk = timezone.now(), mk('meera', RoleType.RADIOLOGIST), mk('clerk', RoleType.RECEPTIONIST)

        def lab(patient, code, name, encounter, number):
            o = LabOrder.objects.create(patient=patient, test=LabTest.objects.create(test_code=code, name=name), doctor=self.rp,
                                        encounter_id=encounter, order_number=number, status='REPORT_APPROVED')
            return LabReport.objects.create(order=o, approved_by=path, approved_at=now)

        ed = EdVisit.objects.create(ed_number='ED-R-1', patient=self.p, registered_by=clerk, chief_complaint='Giddiness')
        self.ed_lab = lab(self.p, 'RBS', 'Blood sugar', str(ed.id), 'L-ED-1')
        self.walk_lab = lab(self.p, 'URI', 'Urine routine', None, 'L-WI-1')
        self.walk_lab.order.doctor = None   # an outside prescription: no ordering doctor here
        self.walk_lab.order.save(update_fields=['doctor'])
        study = Study.objects.create(code='US-AB', name='Ultrasound abdomen', modality=Modality.objects.get_or_create(code='US', defaults={'name': 'Ultrasound'})[0])
        ro = RadiologyOrder.objects.create(accession_number='RAD-WI-1', patient=self.p, study=study, source='WALK_IN', ordered_by=clerk, status='REPORTED')
        RadiologyReport.objects.create(order=ro, author=path, status='SIGNED', signed_by=path, signed_at=now,
                                       sections=[{'key': 'impression', 'label': 'Impression', 'text': 'Normal study.'}])
        other_ed = EdVisit.objects.create(ed_number='ED-R-2', patient=q, registered_by=clerk, chief_complaint='Pain abdomen')
        lab(q, 'LIPA', 'Serum lipase', str(other_ed.id), 'L-ED-2')

    def c(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def history(self, u):
        return self.c(u).get('/api/v1/opd/results/history/U-R1/').json()['results']

    def test_history_lists_emergency_and_walk_in_tests(self):
        got = sorted((r['test'], r['source'], r['department']) for r in self.history(self.raj) if r['source'] in ('ED', 'WALK_IN'))
        self.assertEqual(got, [('Blood sugar', 'ED', 'Emergency'), ('Ultrasound abdomen', 'WALK_IN', 'Walk-in'), ('Urine routine', 'WALK_IN', 'Walk-in')])
        self.assertTrue(all(r['reviewed'] is None for r in self.history(self.raj) if r['source'] != 'OPD'))

    def test_another_patients_emergency_test_never_shows(self):
        self.assertNotIn('Serum lipase', [r['test'] for r in self.history(self.raj)])

    def test_the_desk_and_nurses_do_not_see_them(self):
        for u in (self.desk, self.nurse):
            self.assertEqual(self.history(u), [], u.role)

    def test_who_opens_emergency_and_walk_in_reports(self):
        ed, walk = f'/api/v1/opd/results/LAB/{self.ed_lab.id}/', f'/api/v1/opd/results/LAB/{self.walk_lab.id}/'
        self.assertEqual(self.c(self.other).get(walk).status_code, 200)     # any doctor
        self.assertEqual(self.c(self.smita).get(ed).status_code, 200)       # raj ordered it
        self.assertEqual(self.c(self.smita).get(walk).status_code, 403)     # no ordering doctor: doctors only
        for u in (self.nurse, self.desk):
            self.assertEqual(self.c(u).get(ed).status_code, 403, u.role)
