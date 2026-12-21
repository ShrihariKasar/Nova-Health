"""Department jobs (doctor-access plan, Phase 3A; decisions of 6 Nov 2026): role + what a job explicitly adds, never more."""
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.audit.models import AuditLog
from apps.ipd.permissions import is_ipd_member
from apps.organization import access, jobs
from apps.organization.models import Department, StaffDepartmentAssignment
from apps.ot.permissions import ot_role
from apps.ot.services import staff


def mk(name, role, doctor=False):
    u = User.objects.create_user(username=name, email=f'{name}@h.test', password='x', role=role, first_name=name.title(), last_name='J')
    if doctor:
        DoctorProfile.objects.create(user=u, license_number=f'L-{name}', department='General', qualification='MBBS')
    return u


class DepartmentJobTests(TestCase):
    def setUp(self):
        self.admin = mk('hadmin', RoleType.HOSPITAL_ADMIN)
        self.surgery, _ = Department.objects.get_or_create(code='SURGERY', defaults={'name': 'Surgery'})
        self.ipd, _ = Department.objects.get_or_create(code='IPD_WARD', defaults={'name': 'Inpatient Care Wards'})
        self.cardio = Department.objects.create(code='CARDIO', name='Cardiology OPD', template='CLINIC', is_surgical=False)
        self.doctor = mk('doc', RoleType.DOCTOR, doctor=True)
        self.surgeon = mk('surg', RoleType.SURGEON, doctor=True)
        self.c = APIClient()
        self.c.force_authenticate(self.admin)

    def job(self, user, code):
        return StaffDepartmentAssignment.objects.get(user=user, department__code=code, is_active=True).job

    def test_a_doctor_posted_to_ot_is_not_a_surgeon_unless_given_the_job(self):
        access.assign(self.doctor, 'SURGERY', self.admin, reason='OT cover')
        self.assertEqual(self.job(self.doctor, 'SURGERY'), '')
        self.assertEqual(ot_role(self.doctor), RoleType.DOCTOR)
        self.assertNotIn(str(self.doctor.id), [s['userId'] for s in staff()['surgeons']])
        access.set_job(self.doctor, 'SURGERY', jobs.OPERATING_SURGEON, self.admin, reason='Trained in laparoscopy')
        self.assertEqual(ot_role(self.doctor), RoleType.SURGEON)                       # acts as surgeon in the OT only
        self.assertIn(str(self.doctor.id), [s['userId'] for s in staff()['surgeons']])
        self.assertEqual(jobs.acts_as(self.doctor, 'IPD_WARD'), RoleType.DOCTOR)
        self.assertTrue(AuditLog.objects.filter(action='DEPARTMENT_JOB_CHANGED').exists())

    def test_a_surgeon_in_the_ot_gets_operating_surgeon_by_default(self):
        access.assign(self.surgeon, 'SURGERY', self.admin, reason='OT')
        self.assertEqual(self.job(self.surgeon, 'SURGERY'), jobs.OPERATING_SURGEON)

    def test_a_job_the_department_or_role_does_not_have_is_refused(self):
        with self.assertRaises(ValueError):
            access.assign(self.doctor, 'SURGERY', self.admin, reason='x', job=jobs.CLINIC_CONSULTANT)
        nurse = mk('nurse', RoleType.NURSE)
        with self.assertRaises(ValueError):
            access.assign(nurse, 'IPD_WARD', self.admin, reason='x', job=jobs.WARD_CONSULTANT)

    def test_visiting_consultant_is_not_a_ward_member(self):
        access.assign(self.doctor, 'IPD_WARD', self.admin, reason='Visits own patients', job=jobs.VISITING_CONSULTANT)
        self.assertFalse(is_ipd_member(self.doctor))
        c = APIClient(); c.force_authenticate(self.doctor)
        self.assertEqual(c.get('/api/v1/ipd/admissions/').status_code, 403)
        self.assertNotIn('IPD_WARD', c.get('/api/v1/auth/me/').json().get('assignedDepartments', ['IPD_WARD']))
        access.set_job(self.doctor, 'IPD_WARD', jobs.WARD_CONSULTANT, self.admin, reason='Joins the ward team')
        self.assertTrue(is_ipd_member(self.doctor))
        self.assertEqual(c.get('/api/v1/ipd/admissions/').status_code, 200)

    def test_a_doctor_in_ipd_is_a_ward_consultant_by_default(self):
        access.assign(self.doctor, 'IPD_WARD', self.admin, reason='Ward')
        self.assertEqual(self.job(self.doctor, 'IPD_WARD'), jobs.WARD_CONSULTANT)
        self.assertTrue(is_ipd_member(self.doctor))

    def test_a_surgeon_runs_a_non_surgical_clinic_only_when_posted_as_clinic_consultant(self):
        with self.assertRaises(ValueError):
            access.assign(self.surgeon, 'CARDIO', self.admin, reason='OPD')                 # as before: refused by default
        access.assign(self.surgeon, 'CARDIO', self.admin, reason='Runs the Tuesday OPD', job=jobs.CLINIC_CONSULTANT)
        self.assertEqual(self.job(self.surgeon, 'CARDIO'), jobs.CLINIC_CONSULTANT)

    def test_hospital_admin_api_assigns_with_a_job_and_changes_it(self):
        r = self.c.post(f'/api/v1/organization/staff/{self.doctor.id}/assign/', {'department': 'IPD_WARD', 'job': jobs.VISITING_CONSULTANT, 'reason': 'Visiting physician'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        row = next(d for d in r.json()['staff']['departments'] if d['code'] == 'IPD_WARD') if 'staff' in r.json() else next(d for d in r.json()['departments'] if d['code'] == 'IPD_WARD')
        self.assertEqual((row['job'], row['jobLabel']), (jobs.VISITING_CONSULTANT, 'Visiting consultant (own patients only)'))
        self.assertEqual([o['job'] for o in row['jobOptions']], [jobs.WARD_CONSULTANT, jobs.VISITING_CONSULTANT])
        r = self.c.post(f'/api/v1/organization/staff/{self.doctor.id}/set-job/', {'department': 'IPD_WARD', 'job': jobs.WARD_CONSULTANT, 'reason': ''}, format='json')
        self.assertEqual(r.status_code, 400)                                                  # a reason is required
        r = self.c.post(f'/api/v1/organization/staff/{self.doctor.id}/set-job/', {'department': 'IPD_WARD', 'job': jobs.WARD_CONSULTANT, 'reason': 'Joins the ward team'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(self.job(self.doctor, 'IPD_WARD'), jobs.WARD_CONSULTANT)
        other = mk('other', RoleType.DOCTOR)
        c = APIClient(); c.force_authenticate(other)
        self.assertEqual(c.post(f'/api/v1/organization/staff/{self.doctor.id}/set-job/', {'department': 'IPD_WARD', 'job': jobs.VISITING_CONSULTANT, 'reason': 'Not mine'}, format='json').status_code, 403)
