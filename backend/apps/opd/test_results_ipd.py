"""Report history includes the tests done during a hospital stay (plan B, 17 Dec 2026): lab reports ordered for one of
the patient's admissions and imaging ordered from the ward show in the OPD report history marked IPD. Only those who
see the patient's stays (doctors, an assistant who works for a doctor) see them; any doctor and the ordering doctor's
assistant may open one; nurses and the front desk never. They are not reviewed from OPD and never join the doctor's
"results waiting" lists."""
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.audit.models import AuditLog
from apps.ipd.models import InpatientAdmission
from apps.lab.models import LabOrder, LabReport, LabResult, LabTest
from apps.opd.models import AssistantAssignment, OpdVisit
from apps.patients.models import Patient
from apps.radiology.models import Modality, RadiologyOrder, RadiologyReport, Study


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class IpdReportsInHistoryTests(TestCase):
    def setUp(self):
        self.raj, self.other = mk('raj', RoleType.DOCTOR), mk('anil', RoleType.DOCTOR)
        self.rp = DoctorProfile.objects.create(user=self.raj, license_number='R-1')
        DoctorProfile.objects.create(user=self.other, license_number='A-1')
        self.smita, self.desk, self.nurse = mk('smita', RoleType.DOCTOR_ASSISTANT), mk('desk', RoleType.RECEPTIONIST), mk('vik', RoleType.NURSE)
        AssistantAssignment.objects.create(assistant=self.smita, doctor=self.rp, active=True)
        self.p = Patient.objects.create(uhid='U-R1', first_name='Nana', last_name='S', date_of_birth='1990-05-06', gender='FEMALE', phone_number='1')
        q = Patient.objects.create(uhid='U-R2', first_name='Other', last_name='P', date_of_birth='1980-01-01', gender='MALE', phone_number='2')
        now = timezone.now()
        path = mk('meera', RoleType.RADIOLOGIST)
        # an OPD visit's report, as before
        v = OpdVisit.objects.create(patient=self.p, doctor=self.rp, visit_date=timezone.localdate(), token_number=1, visit_number='V-R1', status='COMPLETED')
        opd = LabOrder.objects.create(patient=self.p, test=LabTest.objects.create(test_code='TSH', name='Thyroid profile'), doctor=self.rp,
                                      encounter_id=str(v.id), order_number='L-OPD-1', status='REPORT_APPROVED')
        LabReport.objects.create(order=opd, approved_by=path, approved_at=now)
        # the stay: a lab test for the admission and an X-ray from the ward
        adm = InpatientAdmission.objects.create(admission_number='IPD-R-1', patient=self.p, admitting_doctor=self.rp, status='DISCHARGED', admission_date=now)
        lo = LabOrder.objects.create(patient=self.p, test=LabTest.objects.create(test_code='CBC', name='Complete Blood Count'), doctor=self.rp,
                                     encounter_id=str(adm.id), order_number='L-IPD-1', status='REPORT_APPROVED')
        LabResult.objects.create(lab_order=lo, parameter_name='Hb', observed_value='9.1', reference_range='12-15', unit='g/dL', flag='LOW', is_abnormal=True)
        self.ipd_lab = LabReport.objects.create(order=lo, approved_by=path, approved_at=now)
        study = Study.objects.create(code='XR-CH', name='Chest X-ray', modality=Modality.objects.get_or_create(code='XR', defaults={'name': 'X-ray'})[0])
        ro = RadiologyOrder.objects.create(accession_number='RAD-IPD-1', patient=self.p, study=study, source='IPD', ordered_by=self.raj, status='REPORTED')
        self.ipd_rad = RadiologyReport.objects.create(order=ro, author=path, status='SIGNED', signed_by=path, signed_at=now,
                                                      sections=[{'key': 'impression', 'label': 'Impression', 'text': 'Clear lungs.'}])
        # another patient's stay
        other_adm = InpatientAdmission.objects.create(admission_number='IPD-R-2', patient=q, status='ADMITTED', admission_date=now)
        lo2 = LabOrder.objects.create(patient=q, test=LabTest.objects.create(test_code='LIP', name='Lipid profile'), doctor=self.rp,
                                      encounter_id=str(other_adm.id), order_number='L-IPD-2', status='REPORT_APPROVED')
        LabReport.objects.create(order=lo2, approved_by=path, approved_at=now)

    def c(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def history(self, u):
        return self.c(u).get('/api/v1/opd/results/history/U-R1/').json()['results']

    def test_history_lists_the_stay_tests_marked_ipd(self):
        rows = self.history(self.raj)
        ipd = sorted((r['kind'], r['test'], r['source'], r['admission'], r['department']) for r in rows if r['source'] == 'IPD')
        self.assertEqual(ipd, [('LAB', 'Complete Blood Count', 'IPD', 'IPD-R-1', 'IPD'), ('RADIOLOGY', 'Chest X-ray', 'IPD', '', 'IPD')])
        self.assertTrue(all(r['reviewed'] is None for r in rows if r['source'] == 'IPD'))
        self.assertEqual([(r['test'], r['source']) for r in rows if r['source'] == 'OPD'], [('Thyroid profile', 'OPD')])
        rad = next(r for r in rows if r['kind'] == 'RADIOLOGY')
        self.assertEqual(rad['orderedBy'], 'Dr. Raj T')

    def test_another_patients_stay_tests_never_show(self):
        self.assertNotIn('Lipid profile', [r['test'] for r in self.history(self.raj)])

    def test_the_desk_and_nurses_do_not_see_stay_tests_in_the_history(self):
        for u in (self.desk, self.nurse):
            self.assertEqual([r['source'] for r in self.history(u)], ['OPD'], u.role)
        self.assertEqual(len([r for r in self.history(self.smita) if r['source'] == 'IPD']), 2)

    def test_who_opens_an_ipd_report(self):
        url = f'/api/v1/opd/results/LAB/{self.ipd_lab.id}/'
        self.assertEqual(self.c(self.other).get(url).json()['report']['values'][0]['name'], 'Hb')   # any doctor
        self.assertEqual(self.c(self.smita).get(url).status_code, 200)                                # the ordering doctor's assistant
        self.assertEqual(AuditLog.objects.filter(action='RESULT_VIEWED', entity_id=str(self.ipd_lab.id)).count(), 1)
        self.assertEqual(self.c(self.raj).get(f'/api/v1/opd/results/RADIOLOGY/{self.ipd_rad.id}/').status_code, 200)
        for u in (self.nurse, self.desk, mk('stranger', RoleType.DOCTOR_ASSISTANT)):
            self.assertEqual(self.c(u).get(url).status_code, 403, u.role)

    def test_a_malformed_report_id_is_not_found_not_a_crash(self):
        for bad in ('abc', 'dead-beef'):
            self.assertEqual(self.c(self.raj).get(f'/api/v1/opd/results/LAB/{bad}/').status_code, 400, bad)

    def test_results_waiting_stay_opd_only(self):
        rows = self.c(self.raj).get('/api/v1/opd/results/patient/U-R1/').json()['results']
        self.assertEqual([(r['test'], r['source']) for r in rows], [('Thyroid profile', 'OPD')])
        self.assertEqual(self.c(self.raj).post('/api/v1/opd/results/review/', {'kind': 'LAB', 'id': str(self.ipd_lab.id)}, format='json').status_code, 400)
