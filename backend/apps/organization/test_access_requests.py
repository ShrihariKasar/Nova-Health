"""Posting requests (doctor-access plan, Phase 5; decisions of 6 Nov 2026): HR raises, the Hospital Admin decides."""
from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.audit.models import AuditLog
from apps.organization import access, access_requests as AR, approvals, jobs
from apps.organization.models import Department, StaffAccessRequest, StaffDepartmentAssignment


def mk(name, role, doctor=False):
    u = User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='A')
    if doctor:
        DoctorProfile.objects.create(user=u, license_number=f'L-{name}', department='General', qualification='MBBS')
    return u


class AccessRequestTests(TestCase):
    def setUp(self):
        Department.objects.get_or_create(code='IPD_WARD', defaults={'name': 'Inpatient Care Wards'})
        Department.objects.get_or_create(code='SURGERY', defaults={'name': 'Surgery'})
        self.ha, self.ha2 = mk('ha', RoleType.HOSPITAL_ADMIN), mk('ha2', RoleType.HOSPITAL_ADMIN)
        self.hr, self.hrx = mk('hradmin', RoleType.HR_ADMIN), mk('hrexec', RoleType.HR_EXECUTIVE)
        self.payroll = mk('payroll', RoleType.PAYROLL_OFFICER)
        self.doc = mk('doc', RoleType.DOCTOR, doctor=True)
        self.ipd_admin = mk('ipdadmin', RoleType.DEPARTMENT_ADMIN)
        access.assign(self.ipd_admin, 'IPD_WARD', self.ha, 'IPD admin')
        self.c = APIClient()

    def raise_(self, who, **body):
        self.c.force_authenticate(who)
        return self.c.post('/api/v1/organization/access-requests', {'reason': 'New consultant joining', **body}, format='json')

    def test_hr_raises_and_the_hospital_admin_approves_in_the_inbox(self):
        r = self.raise_(self.hrx, kind='ASSIGN', userId=str(self.doc.id), department='IPD_WARD', job=jobs.VISITING_CONSULTANT)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertFalse(access.is_assigned(self.doc, 'IPD_WARD'))                     # nothing until approved
        row = next(x for x in approvals.inbox(self.ha)['rows'] if x['kind'] == 'access')
        self.assertEqual(row['title'], 'Post Doc A · Inpatient Care Wards')
        approvals.decide(self.ha, 'access', row['id'], True)
        a = StaffDepartmentAssignment.objects.get(user=self.doc, department__code='IPD_WARD', is_active=True)
        self.assertEqual(a.job, jobs.VISITING_CONSULTANT)
        self.assertTrue(AuditLog.objects.filter(action='ACCESS_REQUEST_APPLIED').exists())

    def test_change_of_job_and_end_of_posting(self):
        access.assign(self.doc, 'IPD_WARD', self.ha, 'Ward')
        req = AR.raise_request(self.hr, {'kind': 'CHANGE_JOB', 'userId': str(self.doc.id), 'department': 'IPD_WARD',
                                         'job': jobs.VISITING_CONSULTANT, 'reason': 'Now visits own patients only'})
        AR.decide(self.ha, req.id, True)
        self.assertEqual(jobs.job_of(self.doc, 'IPD_WARD'), jobs.VISITING_CONSULTANT)
        req = AR.raise_request(self.hr, {'kind': 'END', 'userId': str(self.doc.id), 'department': 'IPD_WARD', 'reason': 'Left the hospital'})
        AR.decide(self.ha, req.id, True)
        self.assertFalse(access.is_assigned(self.doc, 'IPD_WARD'))

    def test_who_may_raise(self):
        self.assertEqual(self.raise_(self.payroll, kind='ASSIGN', userId=str(self.doc.id), department='IPD_WARD').status_code, 403)
        self.assertEqual(self.raise_(self.doc, kind='ASSIGN', userId=str(self.doc.id), department='IPD_WARD').status_code, 403)
        self.assertEqual(self.raise_(self.hr, kind='ASSIGN', userId=str(self.hr.id), department='IPD_WARD').status_code, 403)  # self
        # a department admin: a new posting in their own department only
        self.assertEqual(self.raise_(self.ipd_admin, kind='ASSIGN', userId=str(self.doc.id), department='SURGERY').status_code, 403)
        self.assertEqual(self.raise_(self.ipd_admin, kind='ASSIGN', userId=str(self.doc.id), department='IPD_WARD').status_code, 201)
        access.assign(self.hrx, 'IPD_WARD', self.ha, 'x')   # someone posted there
        self.assertEqual(self.raise_(self.ipd_admin, kind='END', userId=str(self.hrx.id), department='IPD_WARD').status_code, 403)

    def test_only_a_hospital_admin_decides_never_their_own_and_rejecting_needs_a_reason(self):
        req = AR.raise_request(self.hr, {'kind': 'ASSIGN', 'userId': str(self.doc.id), 'department': 'IPD_WARD', 'reason': 'Ward cover'})
        with self.assertRaises(AR.RequestError):
            AR.decide(self.hr, req.id, True)                                            # HR raises, never decides
        with self.assertRaises(AR.RequestError):
            AR.decide(self.ha, req.id, False, '')                                       # a reason to reject
        AR.decide(self.ha, req.id, False, 'Not budgeted this quarter')
        self.assertEqual(StaffAccessRequest.objects.get(id=req.id).status, 'REJECTED')
        self.assertFalse(access.is_assigned(self.doc, 'IPD_WARD'))

    def test_one_waiting_request_per_posting_and_withdraw(self):
        req = AR.raise_request(self.hr, {'kind': 'ASSIGN', 'userId': str(self.doc.id), 'department': 'IPD_WARD', 'reason': 'Ward cover'})
        with self.assertRaises(AR.RequestError):
            AR.raise_request(self.hrx, {'kind': 'ASSIGN', 'userId': str(self.doc.id), 'department': 'IPD_WARD', 'reason': 'Again'})
        with self.assertRaises(AR.RequestError):
            AR.withdraw(self.hrx, req.id)                                               # only who raised it
        self.assertEqual(AR.withdraw(self.hr, req.id).status, 'WITHDRAWN')

    def test_a_future_from_date_is_applied_on_that_day(self):
        tomorrow = timezone.localdate() + timedelta(days=1)
        req = AR.raise_request(self.hr, {'kind': 'ASSIGN', 'userId': str(self.doc.id), 'department': 'IPD_WARD',
                                         'effectiveFrom': tomorrow.isoformat(), 'reason': 'Joins on Monday'})
        AR.decide(self.ha, req.id, True)
        self.assertFalse(access.is_assigned(self.doc, 'IPD_WARD'))                      # approved, not yet in force
        self.assertTrue(AR.row(StaffAccessRequest.objects.get(id=req.id))['scheduled'])
        StaffAccessRequest.objects.filter(id=req.id).update(effective_from=timezone.localdate())   # the day comes
        self.assertEqual(AR.apply_due(), 1)
        self.assertTrue(access.is_assigned(self.doc, 'IPD_WARD'))

    def test_the_hospital_admin_still_posts_directly_when_it_cannot_wait(self):
        access.assign(self.doc, 'IPD_WARD', self.ha, 'Emergency cover tonight')
        self.assertTrue(access.is_assigned(self.doc, 'IPD_WARD'))

    def test_hr_and_the_department_admin_see_the_list(self):
        AR.raise_request(self.hr, {'kind': 'ASSIGN', 'userId': str(self.doc.id), 'department': 'IPD_WARD', 'reason': 'Ward cover'})
        self.c.force_authenticate(self.hrx)
        self.assertEqual(len(self.c.get('/api/v1/organization/access-requests').json()['requests']), 1)
        self.c.force_authenticate(self.ipd_admin)
        self.assertEqual(len(self.c.get('/api/v1/organization/access-requests').json()['requests']), 1)
        self.c.force_authenticate(self.payroll)
        self.assertEqual(self.c.get('/api/v1/organization/access-requests').status_code, 403)
