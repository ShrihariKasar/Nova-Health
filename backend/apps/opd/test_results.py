"""Results follow the patient (12 Nov 2026, results.py): a signed OPD report waits on the patient until a doctor
reviews it; desk staff see only that it is ready; the ordering doctor and their assistant keep a follow-up list."""
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.audit.models import AuditLog
from apps.lab.models import LabOrder, LabReport, LabResult, LabTest
from apps.opd.models import AssistantAssignment, OpdVisit
from apps.patients.models import Patient
from apps.radiology.models import Modality, RadiologyOrder, RadiologyReport, Study


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class ResultsFollowThePatientTests(TestCase):
    def setUp(self):
        self.raj, self.other = mk('raj', RoleType.DOCTOR), mk('anil', RoleType.DOCTOR)
        self.rp = DoctorProfile.objects.create(user=self.raj, license_number='R-1')
        DoctorProfile.objects.create(user=self.other, license_number='A-1')
        self.asst, self.desk, self.nurse = mk('smita', RoleType.DOCTOR_ASSISTANT), mk('desk', RoleType.RECEPTIONIST), mk('vik', RoleType.NURSE)
        AssistantAssignment.objects.create(assistant=self.asst, doctor=self.rp, active=True)
        self.p = Patient.objects.create(uhid='U-R1', first_name='Nana', last_name='S', date_of_birth='1990-05-06', gender='FEMALE', phone_number='1')
        self.v = OpdVisit.objects.create(patient=self.p, doctor=self.rp, visit_date=timezone.localdate(), token_number=1, visit_number='V-R1', status='COMPLETED')
        study = Study.objects.create(code='MR-BR', name='MRI brain (plain)', modality=Modality.objects.get_or_create(code='MR', defaults={'name': 'MRI'})[0])
        o = RadiologyOrder.objects.create(accession_number='RAD-T-1', patient=self.p, study=study, source='OPD', visit_id=str(self.v.id),
                                          ordered_by=self.raj, status='REPORTED')
        rad = mk('meera', RoleType.RADIOLOGIST)
        self.rad = RadiologyReport.objects.create(order=o, author=rad, status='SIGNED', signed_by=rad, signed_at=timezone.now(),
                                                  sections=[{'key': 'impression', 'label': 'Impression', 'text': 'No acute abnormality.'}])
        lo = LabOrder.objects.create(patient=self.p, test=LabTest.objects.create(test_code='CBC', name='Complete Blood Count'),
                                     doctor=self.rp, encounter_id=str(self.v.id), order_number='L-T-1', status='REPORT_APPROVED')
        LabResult.objects.create(lab_order=lo, parameter_name='Hb', observed_value='9.1', reference_range='12-15', unit='g/dL', flag='LOW', is_abnormal=True)
        self.lab = LabReport.objects.create(order=lo, approved_by=rad, approved_at=timezone.now())

    def c(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def test_desk_nurse_and_assistant_see_it_is_ready_never_the_findings(self):
        for u in (self.desk, self.nurse, self.asst):
            rows = self.c(u).get('/api/v1/opd/results/patient/U-R1/').json()['results']
            self.assertEqual(sorted(r['test'] for r in rows), ['Complete Blood Count', 'MRI brain (plain)'])
            self.assertTrue(all('report' not in r for r in rows), u.role)
        rows = self.c(self.other).get('/api/v1/opd/results/patient/U-R1/').json()['results']   # any doctor reads it
        mri = next(r for r in rows if r['kind'] == 'RADIOLOGY')
        self.assertEqual((mri['report']['sections'][0]['text'], mri['orderedBy']), ('No acute abnormality.', 'Dr. Raj T'))
        # 12 Nov 2026: the doctor's assistant and the department nurse read it on request (logged); the front desk never
        url = f'/api/v1/opd/results/RADIOLOGY/{self.rad.id}/'
        for u in (self.asst, self.nurse):
            r = self.c(u).get(url)
            self.assertEqual((r.status_code, r.json()['report']['sections'][0]['text']), (200, 'No acute abnormality.'), u.role)
        self.assertEqual(AuditLog.objects.filter(action='RESULT_VIEWED').count(), 2)
        self.assertEqual(self.c(self.desk).get(url).status_code, 403)
        self.assertEqual(self.c(mk('stranger', RoleType.DOCTOR_ASSISTANT)).get(url).status_code, 403)   # assists another doctor
        from apps.organization import access
        from apps.organization.models import Department
        Department.objects.create(code='GYNC', name='Gynaecology', template='CLINIC')
        gnurse = mk('gnurse', RoleType.NURSE)
        access.assign(gnurse, 'GYNC', mk('ha', RoleType.HOSPITAL_ADMIN), 'test')
        self.assertEqual(self.c(gnurse).get(url).status_code, 403)                                    # another department's nurse

    def test_any_doctor_reviews_once_and_it_clears_for_everyone(self):
        self.assertEqual(self.c(self.desk).post('/api/v1/opd/results/review/', {'kind': 'RADIOLOGY', 'id': str(self.rad.id)}).status_code, 403)
        r = self.c(self.other).post('/api/v1/opd/results/review/', {'kind': 'RADIOLOGY', 'id': str(self.rad.id), 'note': 'Seen at follow-up'})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self.c(self.other).post('/api/v1/opd/results/review/', {'kind': 'RADIOLOGY', 'id': str(self.rad.id)}).status_code, 400)
        rows = self.c(self.nurse).get('/api/v1/opd/results/patient/U-R1/').json()['results']
        self.assertEqual([r['test'] for r in rows], ['Complete Blood Count'])
        self.assertTrue(AuditLog.objects.filter(action='RESULT_REVIEWED').exists())
        # still there afterwards: the history says who reviewed it, and it opens again
        hist = {r['kind']: r for r in self.c(self.raj).get('/api/v1/opd/results/history/U-R1/').json()['results']}
        self.assertEqual((hist['RADIOLOGY']['reviewed']['by'], hist['RADIOLOGY']['reviewed']['note'], hist['LAB']['reviewed']),
                         ('Anil T', 'Seen at follow-up', None))
        r = self.c(self.raj).get(f'/api/v1/opd/results/RADIOLOGY/{self.rad.id}/')
        self.assertEqual(r.json()['report']['sections'][0]['text'], 'No acute abnormality.')
        self.assertFalse(self.c(self.desk).get('/api/v1/opd/results/history/U-R1/').json()['results'][0]['canRead'])

    def test_the_ordering_doctor_and_assistant_keep_the_follow_up_list(self):
        mine = self.c(self.raj).get('/api/v1/opd/results/mine/').json()['results']
        self.assertEqual(len(mine), 2)
        self.assertEqual(self.c(self.other).get('/api/v1/opd/results/mine/').json()['results'], [])   # not his orders
        follow = self.c(self.asst).get('/api/v1/opd/results/mine/').json()['results']
        self.assertEqual(len(follow), 2)
        self.assertTrue(all('report' not in r for r in follow))
        r = self.c(self.asst).post('/api/v1/opd/results/note/', {'kind': 'LAB', 'id': str(self.lab.id), 'text': 'Called patient, coming Friday'})
        self.assertEqual(r.status_code, 200, r.content)
        lab = next(x for x in self.c(self.raj).get('/api/v1/opd/results/mine/').json()['results'] if x['kind'] == 'LAB')
        self.assertEqual(lab['notes'][0]['text'], 'Called patient, coming Friday')
        stranger = mk('other_asst', RoleType.DOCTOR_ASSISTANT)
        self.assertEqual(self.c(stranger).post('/api/v1/opd/results/note/', {'kind': 'LAB', 'id': str(self.lab.id), 'text': 'x called'}).status_code, 403)
        # waiting 3 days or more: overdue
        RadiologyReport.objects.filter(id=self.rad.id).update(signed_at=timezone.now() - timezone.timedelta(days=4))
        mri = next(x for x in self.c(self.raj).get('/api/v1/opd/results/mine/').json()['results'] if x['kind'] == 'RADIOLOGY')
        self.assertEqual((mri['daysWaiting'], mri['overdue']), (4, True))
