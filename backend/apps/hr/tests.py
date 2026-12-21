"""HR Phase 1 (hr-plan §10.11-10.12): backfill (dry run, apply, idempotent, undo), completeness for new logins, workers
without a login, the permission matrix (restricted blocks absent, not empty), restricted data (Aadhaar last 4 only,
masked bank, every read audited), interim authority and handover, and that nothing existing changed."""
from decimal import Decimal
import datetime
from unittest import mock

from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.organization import access as org_access
from apps.organization.models import Department, StaffDepartmentAssignment, StaffProfile
from . import services
from .models import (
    EmploymentStatus, EngagementType, HrAuthorityGrant, LeaveBalance, LeaveType,
    RecordStatus, WorkerBank, WorkerIdentity, WorkerRecord,
)


def user(email, role, **kw):
    return User.objects.create_user(username=email.split('@')[0], email=email, password='x', role=role,
                                    first_name=email.split('@')[0].title(), **kw)


class HrPhase1Tests(APITestCase):
    def setUp(self):
        Department.objects.get_or_create(code='LAB', defaults={'name': 'Lab'})
        Department.objects.get_or_create(code='BILLING', defaults={'name': 'Billing'})
        self.super = user('root@h.test', RoleType.SUPER_ADMIN, is_superuser=True)
        self.ha = user('admin@h.test', RoleType.HOSPITAL_ADMIN)
        self.ha2 = user('admin2@h.test', RoleType.HOSPITAL_ADMIN)
        self.labadmin = user('lab.admin@h.test', RoleType.DEPARTMENT_ADMIN)
        org_access.assign(self.labadmin, 'LAB', self.ha)
        self.tech = user('tech@h.test', RoleType.LAB_TECH)
        self.cashier = user('cash@h.test', RoleType.CASHIER)
        self.gone = user('old@h.test', RoleType.CASHIER, is_active=False)
        self.patient = user('pat@h.test', RoleType.PATIENT)
        StaffProfile.objects.create(user=self.tech, employee_code='EMP-77', designation='Senior technician')

    def as_(self, u):
        self.client.force_authenticate(u)
        return self.client

    def interim(self):
        services.grant(self.ha2, self.ha.id, ['hr.view_general', 'hr.edit_general', 'hr.confirm_record', 'hr.manage_grants'],
                       'Interim HR Admin until an HR Admin joins', interim=True, bootstrap=True)

    # ---- backfill
    def test_backfill_dry_run_apply_idempotent_and_undo(self):
        dry = services.backfill(apply=False)
        self.assertEqual(WorkerRecord.objects.count(), 0)                         # dry run writes nothing
        emails = {w['email'] for w in dry['wouldCreate']}
        self.assertIn('old@h.test', emails)                                        # inactive logins included
        self.assertNotIn('pat@h.test', emails)                                     # never patients
        self.assertIn('root@h.test', dry['skippedSystem'])                         # system accounts listed, skipped
        both = user('boss@h.test', RoleType.HOSPITAL_ADMIN, is_superuser=True)   # a superuser who is the Hospital Admin is a person
        self.assertIn('boss@h.test', {w['email'] for w in services.backfill(apply=False)['wouldCreate']})
        emails.add('boss@h.test')
        r = services.backfill(apply=True)
        self.assertEqual(r['created'], len(emails))
        w = WorkerRecord.objects.get(user=self.tech)
        self.assertEqual((w.record_status, w.engagement_type, w.employment_status, w.primary_department.code), ('DRAFT', 'TO_CONFIRM', 'UNKNOWN', 'LAB'))
        self.assertEqual(WorkerRecord.objects.get(user=self.gone).employment_status, 'UNKNOWN')   # inactive ≠ exited
        self.assertIsNone(WorkerRecord.objects.get(user=self.ha).primary_department)              # no posting, no role home: not guessed
        self.assertEqual(services.backfill(apply=True)['created'], 0)                             # idempotent
        services.update_general(self._interim_holder(), w.id, {'grade': 'T2'})                     # HR touches one
        u = services.undo_backfill(r['batch'])
        self.assertEqual((u['kept'], WorkerRecord.objects.count()), ([w.worker_code], 1))

    def _interim_holder(self):
        if not HrAuthorityGrant.objects.filter(user=self.ha, ended_at__isnull=True).exists():
            self.interim()
        return self.ha

    def test_staff_profile_fields_are_read_through_not_copied(self):
        services.backfill(apply=True)
        self.interim()
        w = WorkerRecord.objects.get(user=self.tech)
        d = self.as_(self.ha).get(f'/api/v1/hr/workers/{w.id}/').data
        self.assertEqual(d['login']['staffProfile']['employeeCode'], 'EMP-77')
        self.assertEqual(w.employee_code, 'EMP-77')

    # ---- completeness
    def test_new_logins_get_a_draft_in_the_same_transaction(self):
        r = self.as_(self.ha).post('/api/v1/organization/staff', {'firstName': 'New', 'lastName': 'Joiner', 'email': 'new@h.test', 'role': 'CASHIER'}, format='json')
        self.assertIn(r.status_code, (200, 201), r.data)
        self.assertEqual(WorkerRecord.objects.get(user__email='new@h.test').source, 'LOGIN_CREATED')
        with mock.patch('apps.hr.services.create_draft_for_user', side_effect=RuntimeError('boom')):
            with self.assertRaises(RuntimeError):
                self.as_(self.ha).post('/api/v1/organization/staff', {'firstName': 'B', 'email': 'b@h.test', 'role': 'CASHIER'}, format='json')
        self.assertFalse(User.objects.filter(email='b@h.test').exists())          # no login without its worker record
        self.assertEqual({r['email'] for r in services.logins_without_worker()} >= {'tech@h.test'}, True)

    # ---- workers without a login
    def test_worker_without_login_create_confirm_and_link(self):
        self.interim()
        c = self.as_(self.ha)
        r = c.post('/api/v1/hr/workers/', {'fullName': 'Dr. Visiting Surgeon', 'engagementType': 'VISITING_CONSULTANT'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        wid = r.data['id']
        self.assertFalse(r.data['hasLogin'])
        self.assertEqual(c.post(f'/api/v1/hr/workers/{wid}/confirm/').status_code, 400)          # employment status unknown
        c.put(f'/api/v1/hr/workers/{wid}/', {'employmentStatus': 'ACTIVE'}, format='json')
        self.assertEqual(c.post(f'/api/v1/hr/workers/{wid}/confirm/').data['recordStatus'], 'ACTIVE')
        services.backfill(apply=True)
        self.assertEqual(c.post(f'/api/v1/hr/workers/{wid}/link-login/', {'userId': str(self.tech.id)}, format='json').status_code, 400)  # has one
        free = user('late@h.test', RoleType.PHARMACIST)
        WorkerRecord.objects.filter(user=free).delete()
        self.assertEqual(c.post(f'/api/v1/hr/workers/{wid}/link-login/', {'userId': str(free.id)}, format='json').data['hasLogin'], True)
        self.assertEqual(c.post(f'/api/v1/hr/workers/{wid}/link-login/', {'userId': str(free.id)}, format='json').status_code, 400)

    # ---- permission matrix
    def test_permissions_by_role_and_scope(self):
        services.backfill(apply=True)
        hr_exec = user('hrx@h.test', RoleType.HR_EXECUTIVE)
        hr_admin = user('hra@h.test', RoleType.HR_ADMIN)
        payroll = user('pay@h.test', RoleType.PAYROLL_OFFICER)
        w = WorkerRecord.objects.get(user=self.tech)
        base = f'/api/v1/hr/workers/{w.id}/'
        # Hospital Admin without a grant: summary only
        self.assertEqual(self.as_(self.ha).get('/api/v1/hr/workers/').status_code, 403)
        self.assertTrue(self.as_(self.ha).get('/api/v1/hr/overview/').data['summaryOnly'])
        # Department Admin: own department's general fields, read only
        rows = self.as_(self.labadmin).get('/api/v1/hr/workers/').data
        self.assertEqual({r['email'] for r in rows}, {'tech@h.test', 'lab.admin@h.test'})
        self.assertEqual(self.as_(self.labadmin).put(base, {'grade': 'X'}, format='json').status_code, 403)
        cw = WorkerRecord.objects.get(user=self.cashier)
        self.assertEqual(self.as_(self.labadmin).get(f'/api/v1/hr/workers/{cw.id}/').status_code, 404)   # other department
        # workers and other staff: nothing
        self.assertEqual(self.as_(self.tech).get('/api/v1/hr/workers/').status_code, 403)
        self.assertEqual(self.as_(self.patient).get('/api/v1/hr/workers/').status_code, 403)
        # HR Executive: general yes, restricted no
        self.assertEqual(self.as_(hr_exec).put(base, {'grade': 'T1'}, format='json').status_code, 200)
        for path in ('identity/', 'bank/'):
            self.assertEqual(self.as_(hr_exec).get(base + path).status_code, 403)
        self.assertEqual(self.as_(hr_exec).post(base + 'confirm/').status_code, 403)
        d = self.as_(hr_exec).get(base).data
        self.assertNotIn('identity', d)                                            # restricted blocks absent, not empty
        self.assertNotIn('bank', d)
        self.assertFalse(d['can']['viewIdentity'])
        # Payroll Officer: bank read, never identity, never edit
        self.assertEqual(self.as_(payroll).get(base + 'bank/').status_code, 200)
        self.assertEqual(self.as_(payroll).get(base + 'identity/').status_code, 403)
        self.assertEqual(self.as_(payroll).put(base + 'bank/', {'ifsc': 'SBIN0001234'}, format='json').status_code, 403)
        # HR Admin: everything
        self.assertEqual(self.as_(hr_admin).get(base + 'identity/').status_code, 200)

    # ---- restricted data
    def test_identity_and_bank_rules_masking_and_audit(self):
        services.backfill(apply=True)
        hr_admin = user('hra@h.test', RoleType.HR_ADMIN)
        payroll = user('pay@h.test', RoleType.PAYROLL_OFFICER)
        w = WorkerRecord.objects.get(user=self.tech)
        base = f'/api/v1/hr/workers/{w.id}/'
        c = self.as_(hr_admin)
        self.assertEqual(c.put(base + 'identity/', {'aadhaarLast4': '1234 5678 9012'}, format='json').status_code, 400)   # never the full number
        self.assertEqual(c.put(base + 'identity/', {'pan': 'BAD'}, format='json').status_code, 400)
        r = c.put(base + 'identity/', {'aadhaarLast4': '9012', 'pan': 'abcde1234f', 'dateOfBirth': '1990-04-02'}, format='json')
        self.assertEqual((r.status_code, r.data['aadhaarLast4'], r.data['pan']), (200, '9012', 'ABCDE1234F'))
        self.assertEqual(WorkerIdentity.objects.get(worker=w).aadhaar_last4, '9012')
        self.assertEqual(c.put(base + 'bank/', {'ifsc': 'BAD'}, format='json').status_code, 400)
        r = c.put(base + 'bank/', {'accountNumber': '001234567890', 'ifsc': 'sbin0001234', 'bankName': 'SBI', 'verified': True}, format='json')
        self.assertEqual(r.data['accountNumber'], 'XXXXXXXX7890')                 # masked after saving
        self.assertEqual(self.as_(payroll).get(base + 'bank/').data['accountNumber'], '001234567890')
        changed = AuditLog.objects.filter(action__in=['HR_IDENTITY_CHANGED', 'HR_BANK_CHANGED'])
        self.assertTrue(all('9012' not in str(a.details) and '001234567890' not in str(a.details) for a in changed))   # no values in the audit
        views = AuditLog.objects.filter(action='HR_SENSITIVE_VIEWED', entity_id=str(w.id))
        self.assertEqual({v.details['category'] for v in views}, {'BANK'})
        self.as_(hr_admin).get(base + 'identity/')
        self.assertEqual(AuditLog.objects.filter(action='HR_SENSITIVE_VIEWED', entity_id=str(w.id)).count(), 2)
        self.as_(hr_admin).put(base + 'bank/', {'accountNumber': '009999999999'}, format='json')
        self.assertIsNone(WorkerBank.objects.get(worker=w).verified_at)            # a changed account needs verifying again

    # ---- interim authority and handover
    def test_interim_grants_self_grant_restricted_and_handover(self):
        services.backfill(apply=True)
        self.interim()
        w = WorkerRecord.objects.get(user=self.tech)
        c = self.as_(self.ha)
        self.assertEqual(c.get('/api/v1/hr/workers/').status_code, 200)
        self.assertEqual(c.get(f'/api/v1/hr/workers/{w.id}/identity/').status_code, 403)          # interim: no identity
        self.assertEqual(c.post('/api/v1/hr/authority/', {'action': 'grant', 'userId': str(self.ha.id), 'capabilities': ['hr.view_bank'],
                                                         'reason': 'I want bank access'}, format='json').status_code, 403)   # self
        self.assertEqual(c.post('/api/v1/hr/authority/', {'action': 'grant', 'userId': str(self.ha2.id), 'capabilities': ['hr.view_bank'],
                                                         'reason': 'Bank access for audit'}, format='json').status_code, 403)   # restricted
        r = c.post('/api/v1/hr/authority/', {'action': 'grant', 'userId': str(self.ha2.id), 'capabilities': ['hr.view_general'], 'reason': 'Backup reviewer'}, format='json')
        self.assertEqual(r.status_code, 200)
        g = HrAuthorityGrant.objects.get(user=self.ha2, ended_at__isnull=True)
        c.post('/api/v1/hr/authority/', {'action': 'end', 'grantId': str(g.id), 'reason': 'No longer needed'}, format='json')
        self.assertEqual(self.as_(self.ha2).get('/api/v1/hr/workers/').status_code, 403)          # ended takes effect at once
        self.assertEqual(self.as_(self.ha).post('/api/v1/hr/authority/', {'action': 'handover', 'userId': str(self.ha2.id)}, format='json').status_code, 400)  # not an HR Admin
        hr_admin = user('hra@h.test', RoleType.HR_ADMIN)
        r = self.as_(self.ha).post('/api/v1/hr/authority/', {'action': 'handover', 'userId': str(hr_admin.id)}, format='json')
        self.assertEqual(r.status_code, 403)                                       # the response is re-read without HR authority…
        self.assertFalse(HrAuthorityGrant.objects.filter(user=self.ha, ended_at__isnull=True).exists())   # …because it all ended
        self.assertEqual(self.as_(self.ha).get('/api/v1/hr/workers/').status_code, 403)
        self.assertEqual(self.as_(hr_admin).get(f'/api/v1/hr/workers/{w.id}/identity/').status_code, 200)
        self.assertEqual(AuditLog.objects.filter(action='HR_AUTHORITY_HANDED_OVER').count(), 1)

    def test_interim_command_rules(self):
        from django.core.management import call_command
        from django.core.management.base import CommandError
        with self.assertRaises(CommandError):
            call_command('hr_interim', user='admin@h.test', by='admin@h.test')     # not by themselves
        call_command('hr_interim', user='admin@h.test', by='root@h.test')
        self.assertTrue(services.access.holds(self.ha, 'hr.manage_grants'))
        self.assertFalse(services.access.holds(self.ha, 'hr.view_identity'))
        with self.assertRaises(CommandError):
            call_command('hr_interim', user='admin2@h.test', by='root@h.test')     # already active

    def test_hr_department_exists_and_existing_flows_unchanged(self):
        self.assertTrue(Department.objects.filter(code='HR').exists())
        self.assertEqual(self.as_(self.ha).get('/api/v1/organization/staff').status_code, 200)


class HrPhase2Tests(APITestCase):
    def setUp(self):
        Department.objects.get_or_create(code='HR', defaults={'name': 'Human Resources'})
        Department.objects.get_or_create(code='OPD', defaults={'name': 'Outpatient'})
        Department.objects.get_or_create(code='BILLING', defaults={'name': 'Billing'})
        self.super = user('super@h.test', RoleType.SUPER_ADMIN, is_superuser=True)
        self.ha = user('admin@h.test', RoleType.HOSPITAL_ADMIN)
        self.hr_admin = user('hr.boss@h.test', RoleType.HR_ADMIN)
        self.hr_exec = user('hr.exec@h.test', RoleType.HR_EXECUTIVE)
        self.doctor_user = user('doc@h.test', RoleType.DOCTOR)
        StaffProfile.objects.create(user=self.doctor_user, employee_code='DOC-101', designation='Senior Physician',
                                     qualification='MD, MBBS', emergency_contact='9988776655')
        self.worker = services.create_draft_for_user(self.doctor_user, 'LOGIN_CREATED')

    def as_(self, u):
        self.client.force_authenticate(u)
        return self.client

    def test_employee_master_fields_and_staff_profile_bidirectional_sync(self):
        # Initial draft created from user with StaffProfile receives fields
        self.assertEqual(self.worker.employee_code, 'DOC-101')
        self.assertEqual(self.worker.designation, 'Senior Physician')
        self.assertEqual(self.worker.qualification, 'MD, MBBS')

        # HR updates worker master fields
        c = self.as_(self.hr_admin)
        r = c.put(f'/api/v1/hr/workers/{self.worker.id}/', {
            'designation': 'Chief Medical Officer',
            'employeeCode': 'DOC-001',
            'qualification': 'MD, FRCP',
            'joiningDate': '2026-11-01',
            'emergencyContact': 'Family +91 99000 11223'
        }, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['designation'], 'Chief Medical Officer')
        self.assertEqual(r.data['employeeCode'], 'DOC-001')

        # StaffProfile is kept in sync
        sp = StaffProfile.objects.get(user=self.doctor_user)
        self.assertEqual(sp.designation, 'Chief Medical Officer')
        self.assertEqual(sp.employee_code, 'DOC-001')
        self.assertEqual(str(sp.joining_date), '2026-11-01')

        # Sync service updates untouched workers
        user2 = user('nurse@h.test', RoleType.NURSE)
        StaffProfile.objects.create(user=user2, employee_code='NUR-42', designation='Staff Nurse')
        w2 = WorkerRecord.objects.create(worker_code='W-999999', user=user2, full_name='Nurse Joy', source='HR_CREATED')
        synced = services.sync_staff_profiles()
        self.assertGreaterEqual(synced, 1)
        w2.refresh_from_db()
        self.assertEqual(w2.employee_code, 'NUR-42')
        self.assertEqual(w2.designation, 'Staff Nurse')

    def test_worker_documents_upload_list_and_withdraw(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        c = self.as_(self.hr_admin)
        content = b'%PDF-1.4 test document content for worker proof'
        f = SimpleUploadedFile('offer_letter.pdf', content, content_type='application/pdf')

        # Upload document
        r = c.post(f'/api/v1/hr/workers/{self.worker.id}/documents/', {
            'file': f, 'kind': 'OFFER_LETTER', 'note': 'Signed offer letter 2026'
        }, format='multipart')
        self.assertEqual(r.status_code, 201, r.data)
        doc_id = r.data['id']
        self.assertEqual(r.data['kind'], 'OFFER_LETTER')

        # List documents
        r_list = c.get(f'/api/v1/hr/workers/{self.worker.id}/documents/')
        self.assertEqual(len(r_list.data), 1)
        self.assertEqual(r_list.data[0]['name'], 'offer_letter.pdf')

        # Withdraw document
        r_with = c.post(f'/api/v1/hr/documents/{doc_id}/withdraw/', {'reason': 'Uploaded wrong signed copy'}, format='json')
        self.assertEqual(r_with.status_code, 200, r_with.data)
        self.assertTrue(r_with.data['withdrawn'])

        # Unauthorized role cannot upload documents
        c_pat = self.as_(user('pat2@h.test', RoleType.PATIENT))
        f2 = SimpleUploadedFile('test.pdf', content, content_type='application/pdf')
        self.assertEqual(c_pat.post(f'/api/v1/hr/workers/{self.worker.id}/documents/', {'file': f2}, format='multipart').status_code, 403)

    def test_onboarding_lifecycle_and_gate(self):
        # A new worker in onboarding
        new_user = user('fresh@h.test', RoleType.LAB_TECH, is_active=False)
        w = services.create_draft_for_user(new_user, 'LOGIN_CREATED')
        c = self.as_(self.hr_admin)

        # Initiate onboarding
        r_init = c.post(f'/api/v1/hr/workers/{w.id}/onboarding/')
        self.assertEqual(r_init.status_code, 200, r_init.data)
        self.assertEqual(r_init.data['onboardingStatus'], 'IN_PROGRESS')
        tasks = r_init.data['tasks']
        self.assertGreaterEqual(len(tasks), 5)
        self.assertFalse(r_init.data['canComplete'])

        # Attempt to complete prematurely -> blocked
        r_comp_fail = c.post(f'/api/v1/hr/workers/{w.id}/onboarding/complete/')
        self.assertEqual(r_comp_fail.status_code, 400)
        self.assertIn('mandatory task(s) are still pending', str(r_comp_fail.data))

        # Complete all tasks
        for t in tasks:
            r_t = c.put(f'/api/v1/hr/onboarding/tasks/{t["id"]}/', {'status': 'COMPLETED', 'notes': 'Verified'}, format='json')
            self.assertEqual(r_t.status_code, 200, r_t.data)

        # Now canComplete is True
        r_check = c.get(f'/api/v1/hr/workers/{w.id}/onboarding/')
        self.assertTrue(r_check.data['canComplete'])

        # Complete onboarding -> activates login and issues temporary password
        r_comp = c.post(f'/api/v1/hr/workers/{w.id}/onboarding/complete/')
        self.assertEqual(r_comp.status_code, 200, r_comp.data)
        self.assertEqual(r_comp.data['onboardingStatus'], 'COMPLETED')
        self.assertEqual(r_comp.data['recordStatus'], 'ACTIVE')
        self.assertTrue(r_comp.data['temporaryPassword'])

        new_user.refresh_from_db()
        self.assertTrue(new_user.is_active)
        self.assertTrue(new_user.check_password(r_comp.data['temporaryPassword']))

    def test_hr_admin_decides_joining_request_and_initiates_onboarding(self):
        from apps.organization import roster as R
        from apps.organization.models import StaffJoiningRequest
        badmin = user('badmin2@h.test', RoleType.BILLING_ADMIN)
        form = {'first_name': 'Aarav', 'last_name': 'Mehta', 'email': 'aarav.m@northhospital.com', 'phone': '+91 91111 22222',
                'role': RoleType.CASHIER, 'designation': 'Junior Cashier', 'employee_code': 'BIL-088',
                'qualification': 'B.Com', 'emergency_contact': 'Parent +91 91111 33333'}
        j = R.raise_joining(badmin, 'BILLING', form)

        # HR Admin decides request via HR endpoint
        c = self.as_(self.hr_admin)
        r = c.post('/api/v1/hr/joining-requests/', {'id': str(j.id), 'approve': True, 'initiateOnboarding': True}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        j.refresh_from_db()
        self.assertEqual(j.status, 'APPROVED')

        # The user was created inactive pending onboarding
        u = User.objects.get(email='aarav.m@northhospital.com')
        self.assertFalse(u.is_active)
        w = WorkerRecord.objects.get(user=u)
        self.assertEqual(w.onboarding_status, 'IN_PROGRESS')
        self.assertEqual(w.employee_code, 'BIL-088')
        self.assertEqual(w.designation, 'Junior Cashier')


class HrPhase3Tests(APITestCase):
    """Phase 3 tests: Employee Self-Service, Leave Types, Quota Ledger, Approvals & Escalations."""

    def setUp(self):
        self.hr_admin = user('hr.head@h.test', RoleType.HR_ADMIN)
        self.dept_admin = user('dept.head@h.test', RoleType.DEPARTMENT_ADMIN)
        self.nurse_user = user('priya.nurse@h.test', RoleType.NURSE)

        from apps.organization.models import Department, StaffDepartmentAssignment, StaffProfile
        from .models import LeaveBalance
        self.opd = Department.objects.filter(code='OPD').first() or Department.objects.create(code='OPD', name='Outpatient Department')
        StaffDepartmentAssignment.objects.create(user=self.dept_admin, department=self.opd, is_active=True, assigned_by=self.hr_admin)
        StaffDepartmentAssignment.objects.create(user=self.nurse_user, department=self.opd, is_active=True, assigned_by=self.hr_admin)

        StaffProfile.objects.create(user=self.nurse_user, employee_code='NUR-101', designation='Staff Nurse')
        self.worker = WorkerRecord.objects.create(
            worker_code='W-100201', user=self.nurse_user, full_name='Priya Sharma',
            primary_department=self.opd, employee_code='NUR-101', designation='Staff Nurse',
            record_status='ACTIVE', employment_status='ACTIVE', source='LOGIN_CREATED'
        )

    def as_(self, u):
        self.client.force_authenticate(u)
        return self.client

    def test_leave_types_and_balance_initialization(self):
        c_hr = self.as_(self.hr_admin)
        r = c_hr.get('/api/v1/hr/leave/types/')
        self.assertEqual(r.status_code, 200, r.data)
        codes = [t['code'] for t in r.data]
        self.assertIn('CASUAL', codes)
        self.assertIn('SICK', codes)
        self.assertIn('EARNED', codes)

        # Worker balances are created on demand
        balances = services.get_or_create_leave_balances(self.worker, 2026)
        cl = next(b for b in balances if b.leave_type.code == 'CASUAL')
        self.assertEqual(float(cl.allocated), 12.0)
        self.assertEqual(cl.available, 12.0)

    def test_self_service_leave_application_and_department_approval(self):
        c_nurse = self.as_(self.nurse_user)
        # Nurse views self-service summary
        r_me = c_nurse.get('/api/v1/hr/me/')
        self.assertEqual(r_me.status_code, 200, r_me.data)
        self.assertEqual(r_me.data['worker']['fullName'], 'Priya Sharma')
        self.assertGreaterEqual(len(r_me.data['balances']), 3)

        # Apply for 2 days Casual Leave
        r_apply = c_nurse.post('/api/v1/hr/me/leave-requests/', {
            'leaveTypeCode': 'CASUAL',
            'start': '2026-11-10',
            'end': '2026-11-11',
            'reason': 'Family function in home town'
        }, format='json')
        self.assertEqual(r_apply.status_code, 201, r_apply.data)
        req_id = r_apply.data['id']
        self.assertEqual(r_apply.data['status'], 'PENDING')
        self.assertEqual(r_apply.data['daysCount'], 2.0)

        # Pending quota is reserved
        bal = LeaveBalance.objects.get(worker=self.worker, leave_type__code='CASUAL', year=2026)
        self.assertEqual(float(bal.pending), 2.0)
        self.assertEqual(bal.available, 10.0)

        # Department Admin approves request
        c_dept = self.as_(self.dept_admin)
        from apps.organization.roster import decide_request
        decide_request(self.dept_admin, req_id, approve=True, note='Approved for family function')

        # Quota updated: pending = 0, used = 2.0, available = 10.0
        bal.refresh_from_db()
        self.assertEqual(float(bal.pending), 0.0)
        self.assertEqual(float(bal.used), 2.0)
        self.assertEqual(bal.available, 10.0)

    def test_policy_exception_routes_to_hr_when_quota_exceeded(self):
        c_nurse = self.as_(self.nurse_user)

        # Request 15 days Casual Leave (quota is only 12 days) without exception -> 400 error
        r_fail = c_nurse.post('/api/v1/hr/me/leave-requests/', {
            'leaveTypeCode': 'CASUAL',
            'start': '2026-11-01',
            'end': '2026-11-15',
            'reason': 'Extended emergency leave',
            'isException': False
        }, format='json')
        self.assertEqual(r_fail.status_code, 400)
        self.assertIn('Insufficient leave balance', str(r_fail.data))

        # Submit as Policy Exception -> succeeds and flags for HR escalation
        r_exc = c_nurse.post('/api/v1/hr/me/leave-requests/', {
            'leaveTypeCode': 'CASUAL',
            'start': '2026-11-01',
            'end': '2026-11-15',
            'reason': 'Extended emergency leave for family emergency',
            'isException': True
        }, format='json')
        self.assertEqual(r_exc.status_code, 201, r_exc.data)
        self.assertTrue(r_exc.data['isPolicyException'])
        self.assertTrue(r_exc.data['hrEscalated'])
        req_id = r_exc.data['id']

        # Appears in HR Escalations view
        c_hr = self.as_(self.hr_admin)
        r_esc = c_hr.get('/api/v1/hr/leave/escalations/')
        self.assertEqual(r_esc.status_code, 200, r_esc.data)
        self.assertTrue(any(e['id'] == req_id for e in r_esc.data))

        # HR Admin decides escalated exception
        r_decide = c_hr.post(f'/api/v1/hr/leave/escalations/{req_id}/decide/', {
            'approve': True, 'note': 'Special policy exception approved by HR management'
        }, format='json')
        self.assertEqual(r_decide.status_code, 200, r_decide.data)
        self.assertEqual(r_decide.data['status'], 'APPROVED')

    def test_self_service_leave_withdrawal_releases_reserved_quota(self):
        c_nurse = self.as_(self.nurse_user)
        r_apply = c_nurse.post('/api/v1/hr/me/leave-requests/', {
            'leaveTypeCode': 'CASUAL',
            'start': '2026-12-01',
            'end': '2026-12-03',
            'reason': 'Personal plan for year end'
        }, format='json')
        req_id = r_apply.data['id']

        bal = LeaveBalance.objects.get(worker=self.worker, leave_type__code='CASUAL', year=2026)
        self.assertEqual(float(bal.pending), 3.0)

        # Nurse cancels/withdraws pending request
        r_with = c_nurse.post(f'/api/v1/hr/me/leave-requests/{req_id}/withdraw/')
        self.assertEqual(r_with.status_code, 200, r_with.data)
        self.assertEqual(r_with.data['status'], 'WITHDRAWN')

        # Reserved pending quota released back
        bal.refresh_from_db()
        self.assertEqual(float(bal.pending), 0.0)

    def test_self_service_document_upload(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        c_nurse = self.as_(self.nurse_user)
        f = SimpleUploadedFile('cpr_cert.pdf', b'%PDF-1.4 BLS/CPR Training Certificate', content_type='application/pdf')

        r = c_nurse.post('/api/v1/hr/me/documents/', {
            'file': f, 'kind': 'TRAINING_CERTIFICATE', 'note': 'Annual BLS renewal 2026'
        }, format='multipart')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['kind'], 'TRAINING_CERTIFICATE')

        # Documents appear in my profile summary
        r_me = c_nurse.get('/api/v1/hr/me/')
        doc_names = [d['name'] for d in r_me.data['documents']]
        self.assertIn('cpr_cert.pdf', doc_names)


class HrPhase4Tests(APITestCase):
    """Phase 4: Shift Attendance & Workforce Tracking Tests."""

    def setUp(self):
        from apps.accounts.models import RoleType, User
        from apps.hr import services
        from apps.hr.models import (
            AttendanceRecord, AttendanceStatus, RecordStatus, ShiftTiming, WorkerRecord
        )
        from apps.organization.models import Department, StaffDepartmentAssignment

        self.dept = Department.objects.create(code='NURSING', name='Nursing Services')
        self.dept_admin = User.objects.create_user(
            username='nurse_head', email='head@hospital.test', role=RoleType.DEPARTMENT_ADMIN
        )
        StaffDepartmentAssignment.objects.create(
            user=self.dept_admin, department=self.dept, is_active=True, assigned_by=self.dept_admin
        )

        self.nurse_user = User.objects.create_user(
            username='staff_nurse_1', email='nurse1@hospital.test', role=RoleType.NURSE
        )
        StaffDepartmentAssignment.objects.create(
            user=self.nurse_user, department=self.dept, is_active=True, assigned_by=self.dept_admin
        )
        self.worker = WorkerRecord.objects.create(
            worker_code='W-ATT01', user=self.nurse_user, full_name='Sunita Rao',
            record_status=RecordStatus.ACTIVE, primary_department=self.dept,
            engagement_type='PERMANENT', employment_status='ACTIVE'
        )

        self.hr_admin = User.objects.create_user(
            username='hr_admin_att', email='hratt@hospital.test', role=RoleType.HR_ADMIN
        )

    def as_(self, u):
        self.client.force_authenticate(u)
        return self.client

    def test_shift_timings_seeded_and_retrievable(self):
        c_nurse = self.as_(self.nurse_user)
        r = c_nurse.get('/api/v1/hr/attendance/shifts/')
        self.assertEqual(r.status_code, 200, r.data)
        codes = [s['code'] for s in r.data]
        self.assertIn('G', codes)
        self.assertIn('M', codes)
        self.assertIn('E', codes)
        self.assertIn('N', codes)

    def test_self_service_check_in_and_check_out(self):
        c_nurse = self.as_(self.nurse_user)
        # Check-in
        r_in = c_nurse.post('/api/v1/hr/me/attendance/check-in/')
        self.assertEqual(r_in.status_code, 200, r_in.data)
        self.assertIsNotNone(r_in.data['checkIn'])
        self.assertEqual(r_in.data['source'], 'SELF_SERVICE')

        # Duplicate check-in fails with 400
        r_dup = c_nurse.post('/api/v1/hr/me/attendance/check-in/')
        self.assertEqual(r_dup.status_code, 400)

        # Check-out
        r_out = c_nurse.post('/api/v1/hr/me/attendance/check-out/')
        self.assertEqual(r_out.status_code, 200, r_out.data)
        self.assertIsNotNone(r_out.data['checkOut'])
        self.assertGreaterEqual(r_out.data['workedHours'], 0.0)

        # Appears in personal attendance summary
        r_sum = c_nurse.get('/api/v1/hr/me/attendance/')
        self.assertEqual(r_sum.status_code, 200, r_sum.data)
        self.assertEqual(r_sum.data['worker']['workerCode'], 'W-ATT01')
        self.assertIsNotNone(r_sum.data['today'])

    def test_attendance_correction_workflow_and_approval(self):
        c_nurse = self.as_(self.nurse_user)
        # Nurse raises correction for yesterday
        yesterday = (timezone.localdate() - datetime.timedelta(days=1)).isoformat()
        r_corr = c_nurse.post('/api/v1/hr/me/attendance/corrections/', {
            'date': yesterday,
            'requestedShift': 'G',
            'requestedCheckIn': f"{yesterday}T09:00:00Z",
            'requestedCheckOut': f"{yesterday}T17:00:00Z",
            'reasonCategory': 'PUNCH_FORGOTTEN',
            'explanation': 'Forgot to punch out due to critical emergency case'
        }, format='json')
        self.assertEqual(r_corr.status_code, 200, r_corr.data)
        corr_id = r_corr.data['id']
        self.assertEqual(r_corr.data['status'], 'PENDING')

        # Department admin sees pending correction
        c_dept = self.as_(self.dept_admin)
        r_list = c_dept.get(f'/api/v1/hr/attendance/corrections/?department=NURSING')
        self.assertEqual(r_list.status_code, 200, r_list.data)
        self.assertTrue(any(c['id'] == corr_id for c in r_list.data))

        # Department admin approves
        r_dec = c_dept.post(f'/api/v1/hr/attendance/corrections/{corr_id}/decide/', {
            'approve': True,
            'note': 'Verified with ward in-charge'
        }, format='json')
        self.assertEqual(r_dec.status_code, 200, r_dec.data)
        self.assertEqual(r_dec.data['status'], 'APPROVED')

        # Attendance record is regularized
        from apps.hr.models import AttendanceRecord
        rec = AttendanceRecord.objects.get(worker=self.worker, date=yesterday)
        self.assertEqual(rec.status, 'PRESENT')
        self.assertEqual(rec.source, 'CORRECTION')
        self.assertEqual(rec.worked_hours, Decimal('8.00'))

    def test_department_attendance_sheet_and_supervisor_marking(self):
        c_dept = self.as_(self.dept_admin)
        today = timezone.localdate().isoformat()
        # View sheet
        r_sheet = c_dept.get(f'/api/v1/hr/attendance/sheet/?department=NURSING&date={today}')
        self.assertEqual(r_sheet.status_code, 200, r_sheet.data)
        self.assertEqual(r_sheet.data['department'], 'NURSING')
        self.assertGreaterEqual(len(r_sheet.data['rows']), 1)

        # Supervisor marks shift directly
        r_mark = c_dept.post('/api/v1/hr/attendance/sheet/', {
            'department': 'NURSING',
            'date': today,
            'records': [{
                'workerId': str(self.worker.id),
                'shiftCode': 'M',
                'status': 'PRESENT',
                'notes': 'Assigned to triage bay'
            }]
        }, format='json')
        self.assertEqual(r_mark.status_code, 200, r_mark.data)
        self.assertEqual(r_mark.data['count'], 1)

        from apps.hr.models import AttendanceRecord
        rec = AttendanceRecord.objects.get(worker=self.worker, date=today)
        self.assertEqual(rec.shift_code, 'M')
        self.assertEqual(rec.status, 'PRESENT')
        self.assertEqual(rec.source, 'DEPARTMENT_ADMIN')


class HrPhase5Tests(APITestCase):
    def setUp(self):
        self.hr_admin = User.objects.create_user(username='hr_adm5', email='hr5@h.test', password='x', role=RoleType.HR_ADMIN)
        self.dept_admin = User.objects.create_user(username='d_adm5', email='dadm5@h.test', password='x', role=RoleType.DEPARTMENT_ADMIN)
        self.doc_user = User.objects.create_user(username='doc5', email='doc5@h.test', password='x', role=RoleType.DOCTOR, first_name='Dr. Aryan', last_name='Mehta')
        
        self.dept = Department.objects.create(code='CARDIOLOGY', name='Cardiology')
        StaffDepartmentAssignment.objects.create(user=self.dept_admin, department=self.dept, assigned_by=self.hr_admin, is_active=True)
        StaffDepartmentAssignment.objects.create(user=self.doc_user, department=self.dept, assigned_by=self.dept_admin, is_active=True)

        self.worker = WorkerRecord.objects.create(
            user=self.doc_user,
            worker_code='W-DOC005',
            full_name='Dr. Aryan Mehta',
            primary_department=self.dept,
            engagement_type=EngagementType.PERMANENT,
            record_status=RecordStatus.ACTIVE,
            employment_status=EmploymentStatus.ACTIVE,
            designation='Interventional Cardiologist',
        )

    def as_(self, u):
        c = APIClient()
        c.force_authenticate(user=u)
        return c

    def test_credential_types_catalogue(self):
        c = self.as_(self.doc_user)
        r = c.get('/api/v1/hr/credentials/types/')
        self.assertEqual(r.status_code, 200, r.data)
        codes = [t['code'] for t in r.data]
        self.assertIn('STATE_MEDICAL_COUNCIL', codes)
        self.assertIn('NURSING_COUNCIL', codes)
        self.assertIn('PC_PNDT', codes)
        self.assertIn('FIRE_SAFETY', codes)

    def test_self_service_credential_submission_and_verification(self):
        c_staff = self.as_(self.doc_user)
        next_year = (timezone.localdate() + datetime.timedelta(days=365)).isoformat()
        
        # Staff submits credential renewal
        r_sub = c_staff.post('/api/v1/hr/me/credentials/', {
            'typeCode': 'STATE_MEDICAL_COUNCIL',
            'number': 'DMC-2026-9876',
            'issuingAuthority': 'Delhi Medical Council',
            'issuedDate': timezone.localdate().isoformat(),
            'expiresOn': next_year,
        }, format='json')
        self.assertEqual(r_sub.status_code, 200, r_sub.data)
        self.assertEqual(r_sub.data['verificationStatus'], 'PENDING')
        cred_id = r_sub.data['id']

        # Department admin views queue
        c_dept = self.as_(self.dept_admin)
        r_q = c_dept.get('/api/v1/hr/credentials/verifications/?department=CARDIOLOGY')
        self.assertEqual(r_q.status_code, 200, r_q.data)
        self.assertTrue(any(x['id'] == cred_id for x in r_q.data))

        # Department admin approves verification
        r_dec = c_dept.post(f'/api/v1/hr/credentials/verifications/{cred_id}/decide/', {
            'approve': True,
            'note': 'Verified against State Council registry portal'
        }, format='json')
        self.assertEqual(r_dec.status_code, 200, r_dec.data)
        self.assertEqual(r_dec.data['verificationStatus'], 'VERIFIED')
        self.assertEqual(r_dec.data['status'], 'VALID')

    def test_compliance_matrix_calculation(self):
        from apps.organization.models import StaffCredential
        from apps.hr.models import CredentialType
        c_hr = self.as_(self.hr_admin)

        # Initially, Doctor is missing STATE_MEDICAL_COUNCIL and FIRE_SAFETY
        r_comp = c_hr.get('/api/v1/hr/credentials/compliance/?department=CARDIOLOGY')
        self.assertEqual(r_comp.status_code, 200, r_comp.data)
        row = next(r for r in r_comp.data['rows'] if r['workerId'] == str(self.worker.id))
        self.assertEqual(row['compliance']['status'], 'NON_COMPLIANT')
        self.assertGreater(row['compliance']['missingCount'], 0)

        # Record verified Council registration
        med_type = CredentialType.objects.get(code='STATE_MEDICAL_COUNCIL')
        StaffCredential.objects.create(
            worker=self.worker,
            user=self.doc_user,
            credential_type=med_type,
            kind=med_type.name,
            number='MCI-99881',
            expires_on=timezone.localdate() + datetime.timedelta(days=20), # expiring soon!
            verification_status='VERIFIED',
            recorded_by=self.hr_admin,
            is_active=True,
        )

        # Check compliance updates
        from apps.hr.services import calculate_worker_compliance
        comp = calculate_worker_compliance(self.worker)
        self.assertTrue(comp['status'] in ('NON_COMPLIANT', 'EXPIRING_SOON'))

    def test_admin_direct_credential_recording(self):
        c_hr = self.as_(self.hr_admin)
        r = c_hr.post('/api/v1/hr/credentials/', {
            'workerId': str(self.worker.id),
            'typeCode': 'BLS_ACLS',
            'number': 'AHA-BLS-4411',
            'issuingAuthority': 'American Heart Association',
            'issuedDate': timezone.localdate().isoformat(),
            'expiresOn': (timezone.localdate() + datetime.timedelta(days=730)).isoformat(),
        }, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['verificationStatus'], 'VERIFIED')
        self.assertEqual(r.data['status'], 'VALID')


class HrPhase6Tests(APITestCase):
    def setUp(self):
        self.ha = User.objects.create_user(username='ha6', email='ha6@h.test', password='x', role=RoleType.HOSPITAL_ADMIN)
        self.hr_admin = User.objects.create_user(username='hr6', email='hr6@h.test', password='x', role=RoleType.HR_ADMIN)
        self.dept_admin = User.objects.create_user(username='da6', email='da6@h.test', password='x', role=RoleType.DEPARTMENT_ADMIN)
        self.other_user = User.objects.create_user(username='doc6', email='doc6@h.test', password='x', role=RoleType.DOCTOR)

        self.dept = Department.objects.create(code='EMERGENCY', name='Emergency Medicine')
        StaffDepartmentAssignment.objects.create(user=self.dept_admin, department=self.dept, assigned_by=self.ha, is_active=True)

    def as_(self, u):
        c = APIClient()
        c.force_authenticate(user=u)
        return c

    def test_job_requisition_lifecycle_and_headcount_sanction(self):
        c_dept = self.as_(self.dept_admin)
        c_ha = self.as_(self.ha)
        c_doc = self.as_(self.other_user)

        # 1. Dept Admin requests a vacancy
        r_create = c_dept.post('/api/v1/hr/recruitment/requisitions/', {
            'departmentCode': 'EMERGENCY',
            'title': 'Emergency Medical Officer',
            'role': RoleType.DOCTOR,
            'engagementType': 'PERMANENT',
            'openingsCount': 2,
            'minExperienceYears': 2.5,
            'qualification': 'MBBS with Trauma / Emergency certification',
            'justification': 'Expansion of 24x7 ER bed capacity',
        }, format='json')
        self.assertEqual(r_create.status_code, 200, r_create.data)
        req_id = r_create.data['id']
        self.assertEqual(r_create.data['status'], 'PENDING_APPROVAL')
        self.assertEqual(r_create.data['openingsCount'], 2)

        # 2. Regular doctor cannot sanction headcount
        r_unauth = c_doc.post(f'/api/v1/hr/recruitment/requisitions/{req_id}/sanction/', {
            'approved': True,
            'decisionNote': 'I approve',
        }, format='json')
        self.assertEqual(r_unauth.status_code, 403)

        # 3. Hospital Admin sanctions the headcount
        r_sanction = c_ha.post(f'/api/v1/hr/recruitment/requisitions/{req_id}/sanction/', {
            'approved': True,
            'decisionNote': 'Sanctioned under FY26 hospital expansion budget',
        }, format='json')
        self.assertEqual(r_sanction.status_code, 200, r_sanction.data)
        self.assertEqual(r_sanction.data['status'], 'APPROVED')
        self.assertEqual(r_sanction.data['sanctionedBy'].lower(), 'ha6')

    def test_candidate_pipeline_interviews_and_onboarding_transition(self):
        from apps.hr.models import JobRequisition, RequisitionStatus, CandidateStage

        req = JobRequisition.objects.create(
            requisition_code='REQ-2026-099',
            title='Staff Nurse - Critical Care',
            department=self.dept,
            role=RoleType.NURSE,
            openings_count=1,
            status=RequisitionStatus.APPROVED,
            requested_by=self.dept_admin,
            sanctioned_by=self.ha,
        )

        c_hr = self.as_(self.hr_admin)

        # 1. Add Candidate Application
        r_cand = c_hr.post('/api/v1/hr/recruitment/candidates/', {
            'requisitionId': str(req.id),
            'fullName': 'Sneha Patil',
            'email': 'sneha.patil@test.org',
            'phone': '9876543210',
            'qualification': 'B.Sc. Nursing, Post-Basic Critical Care',
            'totalExperienceYears': 3.5,
            'currentEmployer': 'Apex Hospital',
            'currentDesignation': 'ICU Staff Nurse',
            'stageNote': 'Strong critical care credentials',
        }, format='json')
        self.assertEqual(r_cand.status_code, 200, r_cand.data)
        app_id = r_cand.data['id']
        self.assertEqual(r_cand.data['stage'], 'APPLIED')

        # 2. Advance to SHORTLISTED
        r_short = c_hr.post(f'/api/v1/hr/recruitment/applications/{app_id}/stage/', {
            'stage': 'SHORTLISTED',
            'note': 'CV reviewed by Nursing Superintendent',
        }, format='json')
        self.assertEqual(r_short.status_code, 200, r_short.data)
        self.assertEqual(r_short.data['stage'], 'SHORTLISTED')

        # 3. Record Interview Evaluation (RECOMMEND_HIRE -> auto advances to INTERVIEW_PASSED)
        r_iv = c_hr.post(f'/api/v1/hr/recruitment/applications/{app_id}/interviews/', {
            'roundName': 'Clinical Skills & Ventilator Protocol Round',
            'recommendation': 'RECOMMEND_HIRE',
            'rating': 5,
            'feedback': 'Excellent ICU medication math and airway management skills',
        }, format='json')
        self.assertEqual(r_iv.status_code, 200, r_iv.data)
        self.assertEqual(r_iv.data['stage'], 'INTERVIEW_PASSED')
        self.assertEqual(len(r_iv.data['interviews']), 1)

        # 4. Extend Job Offer
        r_offer = c_hr.post(f'/api/v1/hr/recruitment/applications/{app_id}/offer/', {
            'offeredDesignation': 'Senior ICU Staff Nurse',
            'offeredGrade': 'NURSE_GRADE_B',
            'proposedJoiningDate': (timezone.localdate() + datetime.timedelta(days=10)).isoformat(),
            'notes': 'Joining bonus included upon completing 6-month probation',
        }, format='json')
        self.assertEqual(r_offer.status_code, 200, r_offer.data)
        self.assertEqual(r_offer.data['stage'], 'OFFER_EXTENDED')
        self.assertIsNotNone(r_offer.data['offer'])

        # 5. Candidate Accepts Offer
        from apps.hr.models import JobOffer
        offer = JobOffer.objects.get(application_id=app_id)
        r_decide = c_hr.post(f'/api/v1/hr/recruitment/offers/{offer.id}/decide/', {
            'accepted': True,
            'decisionNote': 'Candidate signed and returned offer letter via email',
        }, format='json')
        self.assertEqual(r_decide.status_code, 200, r_decide.data)
        self.assertEqual(r_decide.data['stage'], 'OFFER_ACCEPTED')

        # 6. Transition Gate: Convert to Onboarding
        r_onboard = c_hr.post(f'/api/v1/hr/recruitment/applications/{app_id}/onboard/', format='json')
        self.assertEqual(r_onboard.status_code, 200, r_onboard.data)
        worker_id = r_onboard.data['workerId']
        self.assertIsNotNone(worker_id)
        self.assertEqual(r_onboard.data['fullName'], 'Sneha Patil')

        # Verify WorkerRecord created & onboarding tasks provisioned
        from apps.hr.models import WorkerRecord, OnboardingTask
        w = WorkerRecord.objects.get(id=worker_id)
        self.assertEqual(w.full_name, 'Sneha Patil')
        self.assertEqual(w.primary_department, self.dept)
        self.assertEqual(w.onboarding_status, 'IN_PROGRESS')
        self.assertTrue(OnboardingTask.objects.filter(worker=w).count() > 0)

        # Verify Requisition is now FILLED
        req.refresh_from_db()
        self.assertEqual(req.filled_count, 1)
        self.assertEqual(req.status, RequisitionStatus.FILLED)

    def test_recruitment_overview_kpis(self):
        c_hr = self.as_(self.hr_admin)
        r = c_hr.get('/api/v1/hr/recruitment/overview/')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertIn('kpis', r.data)
        self.assertIn('departments', r.data)


class HrPhase7Tests(APITestCase):
    def setUp(self):
        self.ha = User.objects.create_user(username='ha7', email='ha7@h.test', password='x', role=RoleType.HOSPITAL_ADMIN)
        self.hr_admin = User.objects.create_user(username='hr7', email='hr7@h.test', password='x', role=RoleType.HR_ADMIN)
        self.dept_admin = User.objects.create_user(username='da7', email='da7@h.test', password='x', role=RoleType.DEPARTMENT_ADMIN)
        self.worker_user = User.objects.create_user(username='nurse7', email='nurse7@h.test', password='x', role=RoleType.NURSE)
        self.other_user = User.objects.create_user(username='doc7', email='doc7@h.test', password='x', role=RoleType.DOCTOR)

        self.dept = Department.objects.create(code='ICU', name='Intensive Care Unit')
        StaffDepartmentAssignment.objects.create(user=self.dept_admin, department=self.dept, assigned_by=self.ha, is_active=True)
        StaffDepartmentAssignment.objects.create(user=self.worker_user, department=self.dept, assigned_by=self.ha, is_active=True)

        from apps.hr.models import WorkerRecord, RecordStatus, EmploymentStatus
        self.worker = WorkerRecord.objects.create(
            worker_code='W7-101',
            user=self.worker_user,
            full_name='Ananya Sen',
            primary_department=self.dept,
            designation='ICU Senior Staff Nurse',
            record_status=RecordStatus.ACTIVE,
            employment_status=EmploymentStatus.ACTIVE,
        )

    def as_(self, u):
        c = APIClient()
        c.force_authenticate(user=u)
        return c

    def test_worker_exit_initiation_and_clearance_checklist(self):
        c_nurse = self.as_(self.worker_user)
        c_doc = self.as_(self.other_user)

        # 1. Other unauthorized user cannot initiate exit for this nurse
        r_unauth = c_doc.post('/api/v1/hr/exits/', {
            'workerId': str(self.worker.id),
            'initiationType': 'RESIGNATION',
        }, format='json')
        self.assertEqual(r_unauth.status_code, 403)

        # 2. Worker initiates resignation via self-service
        resig_date = timezone.localdate().isoformat()
        r_init = c_nurse.post('/api/v1/hr/exits/', {
            'workerId': str(self.worker.id),
            'initiationType': 'RESIGNATION',
            'resignationDate': resig_date,
            'noticePeriodDays': 30,
            'exitReason': 'Higher Education',
            'reasonDetail': 'Pursuing MSc Nursing in Critical Care',
        }, format='json')
        self.assertEqual(r_init.status_code, 200, r_init.data)
        exit_id = r_init.data['id']
        self.assertEqual(r_init.data['status'], 'NOTICE_PERIOD')
        self.assertEqual(r_init.data['workerCode'], 'W7-101')

        # Verify worker is ON_NOTICE
        self.worker.refresh_from_db()
        self.assertEqual(self.worker.employment_status, 'ON_NOTICE')

        # Verify 7 departmental clearance items created
        clearances = r_init.data['clearances']
        self.assertEqual(len(clearances), 7)
        categories = [c['category'] for c in clearances]
        self.assertIn('DEPARTMENT_HOD', categories)
        self.assertIn('INVENTORY', categories)
        self.assertIn('PHARMACY', categories)
        self.assertIn('BILLING_CASHIER', categories)
        self.assertIn('IT_SECURITY', categories)
        self.assertIn('ADMIN_SECURITY', categories)
        self.assertIn('FINANCE', categories)

    def test_clearance_signoff_and_exit_interview_flow(self):
        c_hr = self.as_(self.hr_admin)
        c_dept = self.as_(self.dept_admin)

        # HR initiates exit
        r_init = c_hr.post('/api/v1/hr/exits/', {
            'workerId': str(self.worker.id),
            'initiationType': 'RESIGNATION',
            'resignationDate': timezone.localdate().isoformat(),
            'noticePeriodDays': 15,
            'exitReason': 'Relocation',
            'reasonDetail': 'Moving out of state',
        }, format='json')
        exit_id = r_init.data['id']
        hod_item = [c for c in r_init.data['clearances'] if c['category'] == 'DEPARTMENT_HOD'][0]

        # 1. Dept Admin signs off HOD clearance
        r_sign = c_dept.post(f'/api/v1/hr/exits/clearances/{hod_item["id"]}/', {
            'status': 'CLEARED',
            'remarks': 'Patient charts and ICU ward keys handed over to Shift Supervisor',
        }, format='json')
        self.assertEqual(r_sign.status_code, 200, r_sign.data)
        self.assertEqual(r_sign.data['status'], 'CLEARED')

        # 2. Inventory signs off with flagged due
        inv_item = [c for c in r_init.data['clearances'] if c['category'] == 'INVENTORY'][0]
        r_inv = c_hr.post(f'/api/v1/hr/exits/clearances/{inv_item["id"]}/', {
            'status': 'CLEARED',
            'dueAmount': '750.00',
            'remarks': 'Unreturned pulse oximeter charged against F&F settlement',
        }, format='json')
        self.assertEqual(r_inv.status_code, 200, r_inv.data)
        self.assertEqual(r_inv.data['dueAmount'], '750.00')

        # 3. HR records confidential exit interview
        r_int = c_hr.post(f'/api/v1/hr/exits/{exit_id}/interview/', {
            'feedback': 'Staff cited great clinical team experience but requested better transport allowances.',
            'exitReason': 'Relocation',
        }, format='json')
        self.assertEqual(r_int.status_code, 200, r_int.data)
        self.assertIn('transport allowances', r_int.data['exitInterviewFeedback'])

        # 4. Normal staff cannot view confidential exit interview notes
        c_doc = self.as_(self.other_user)
        r_view_unauth = c_doc.get(f'/api/v1/hr/exits/{exit_id}/')
        self.assertEqual(r_view_unauth.status_code, 403)

    def test_revocation_gate_blocks_pending_and_authorizes_complete(self):
        c_hr = self.as_(self.hr_admin)
        c_ha = self.as_(self.ha)

        r_init = c_hr.post('/api/v1/hr/exits/', {
            'workerId': str(self.worker.id),
            'initiationType': 'RESIGNATION',
            'noticePeriodDays': 10,
        }, format='json')
        exit_id = r_init.data['id']

        # 1. Attempt final revocation while clearances are still PENDING &rarr; should FAIL with 400
        r_early = c_ha.post(f'/api/v1/hr/exits/{exit_id}/revoke/', format='json')
        self.assertEqual(r_early.status_code, 400)
        self.assertIn('Pending or blocked clearances remain', str(r_early.data))

        # 2. Clear all 7 department clearances
        for c in r_init.data['clearances']:
            r_c = c_hr.post(f'/api/v1/hr/exits/clearances/{c["id"]}/', {
                'status': 'CLEARED',
                'remarks': f'Cleared {c["category"]}',
            }, format='json')
            self.assertEqual(r_c.status_code, 200)

        # Verify exit status auto-advanced to CLEARANCE_COMPLETED
        r_detail = c_hr.get(f'/api/v1/hr/exits/{exit_id}/')
        self.assertEqual(r_detail.data['status'], 'CLEARANCE_COMPLETED')

        # 3. Final Revocation Gate: Hospital Admin executes revocation
        r_revoke = c_ha.post(f'/api/v1/hr/exits/{exit_id}/revoke/', {
            'actualLastWorkingDay': timezone.localdate().isoformat(),
        }, format='json')
        self.assertEqual(r_revoke.status_code, 200, r_revoke.data)
        self.assertEqual(r_revoke.data['status'], 'REVOKED_AND_CLOSED')
        self.assertEqual(r_revoke.data['fnfStatus'], 'READY_FOR_SETTLEMENT')

        # 4. Verify system effects:
        # WorkerRecord is EXITED and ARCHIVED
        self.worker.refresh_from_db()
        self.assertEqual(self.worker.employment_status, 'EXITED')
        self.assertEqual(self.worker.record_status, 'ARCHIVED')

        # Worker user login is deactivated
        self.worker_user.refresh_from_db()
        self.assertFalse(self.worker_user.is_active)

    def test_exit_withdrawal_and_overview_kpis(self):
        c_hr = self.as_(self.hr_admin)

        r_init = c_hr.post('/api/v1/hr/exits/', {
            'workerId': str(self.worker.id),
            'initiationType': 'RESIGNATION',
            'noticePeriodDays': 14,
        }, format='json')
        exit_id = r_init.data['id']

        # Withdraw resignation
        r_withdraw = c_hr.post(f'/api/v1/hr/exits/{exit_id}/withdraw/', {
            'reason': 'Retention discussion successful; counter-offer accepted.',
        }, format='json')
        self.assertEqual(r_withdraw.status_code, 200, r_withdraw.data)
        self.assertEqual(r_withdraw.data['status'], 'WITHDRAWN')

        # Worker is restored to ACTIVE
        self.worker.refresh_from_db()
        self.assertEqual(self.worker.employment_status, 'ACTIVE')

        # Check exit overview KPIs
        r_ov = c_hr.get('/api/v1/hr/exits/overview/')
        self.assertEqual(r_ov.status_code, 200, r_ov.data)
        self.assertIn('kpis', r_ov.data)
        self.assertIn('recentExits', r_ov.data)


class HrPhase8Tests(APITestCase):
    """Phase 8: Compensation, Attendance-Driven Payroll Runs, Maker-Checker & Accounts Integration Tests."""

    def setUp(self):
        from apps.accounts.models import RoleType, User
        from apps.hr.models import RecordStatus, WorkerRecord
        from apps.organization.models import Department, StaffDepartmentAssignment

        self.dept = Department.objects.create(code='GENERAL_MED', name='General Medicine')

        # Maker: HR Admin / Payroll Officer
        self.hr_maker = User.objects.create_user(
            username='payroll_maker_hr', email='maker@hospital.test', role=RoleType.HR_ADMIN
        )

        # Checker: Finance Controller / CFO
        self.fin_checker = User.objects.create_user(
            username='finance_checker', email='checker@hospital.test', role=RoleType.FINANCE_CONTROLLER
        )

        # Worker 1: Staff Nurse
        self.nurse_user = User.objects.create_user(
            username='nurse_pay_01', email='nurse01@hospital.test', role=RoleType.NURSE
        )
        StaffDepartmentAssignment.objects.create(
            user=self.nurse_user, department=self.dept, is_active=True, assigned_by=self.hr_maker
        )
        self.worker1 = WorkerRecord.objects.create(
            worker_code='W-PAY01', user=self.nurse_user, full_name='Ananya Sharma',
            record_status=RecordStatus.ACTIVE, primary_department=self.dept,
            engagement_type='PERMANENT', employment_status='ACTIVE'
        )

        # Worker 2: Junior Doctor
        self.doc_user = User.objects.create_user(
            username='doc_pay_02', email='doc02@hospital.test', role=RoleType.DOCTOR
        )
        StaffDepartmentAssignment.objects.create(
            user=self.doc_user, department=self.dept, is_active=True, assigned_by=self.hr_maker
        )
        self.worker2 = WorkerRecord.objects.create(
            worker_code='W-PAY02', user=self.doc_user, full_name='Dr. Vikram Malhotra',
            record_status=RecordStatus.ACTIVE, primary_department=self.dept,
            engagement_type='PERMANENT', employment_status='ACTIVE'
        )

    def as_(self, u):
        from rest_framework.test import APIClient
        client = APIClient()
        client.force_authenticate(u)
        return client

    def test_salary_structure_configuration_and_isolation(self):
        c_maker = self.as_(self.hr_maker)
        c_nurse = self.as_(self.nurse_user)

        # 1. Non-HR staff cannot view or configure salary structure (403)
        r_unauth = c_nurse.get(f'/api/v1/hr/compensation/structures/{self.worker1.id}/')
        # Worker can view own structure once created, but cannot view another's or configure
        r_unauth_edit = c_nurse.post(f'/api/v1/hr/compensation/structures/{self.worker1.id}/', {
            'basicPay': '40000.00'
        }, format='json')
        self.assertEqual(r_unauth_edit.status_code, 403)

        # 2. Maker configures Worker 1 structure
        r_save1 = c_maker.post(f'/api/v1/hr/compensation/structures/{self.worker1.id}/', {
            'effectiveFrom': '2026-10-01',
            'basicPay': '30000.00',
            'hra': '12000.00',
            'specialAllowance': '8000.00',
            'conveyanceAllowance': '2000.00',
            'medicalAllowance': '1250.00',
            'pfApplicable': True,
            'esiApplicable': False,
            'ptApplicable': True,
            'tdsMonthlyAmount': '500.00',
        }, format='json')
        self.assertEqual(r_save1.status_code, 200, r_save1.data)
        self.assertEqual(r_save1.data['grossSalary'], '53250.00')
        self.assertGreater(float(r_save1.data['ctcAnnual']), 639000.0)

        # 3. Maker configures Worker 2 structure
        r_save2 = c_maker.post(f'/api/v1/hr/compensation/structures/{self.worker2.id}/', {
            'effectiveFrom': '2026-10-01',
            'basicPay': '60000.00',
            'hra': '24000.00',
            'specialAllowance': '16000.00',
            'conveyanceAllowance': '4000.00',
            'medicalAllowance': '2000.00',
            'pfApplicable': True,
            'esiApplicable': False,
            'ptApplicable': True,
            'tdsMonthlyAmount': '2500.00',
        }, format='json')
        self.assertEqual(r_save2.status_code, 200, r_save2.data)
        self.assertEqual(r_save2.data['grossSalary'], '106000.00')

    def test_payroll_run_generation_and_attendance_lop_deductions(self):
        from apps.hr.models import AttendanceRecord, AttendanceStatus
        c_maker = self.as_(self.hr_maker)

        # Configure structures
        c_maker.post(f'/api/v1/hr/compensation/structures/{self.worker1.id}/', {
            'basicPay': '30000.00', 'hra': '10000.00', 'specialAllowance': '5000.00',
            'pfApplicable': True, 'esiApplicable': False, 'ptApplicable': True, 'tdsMonthlyAmount': '0.00'
        }, format='json')

        c_maker.post(f'/api/v1/hr/compensation/structures/{self.worker2.id}/', {
            'basicPay': '60000.00', 'hra': '20000.00', 'specialAllowance': '10000.00',
            'pfApplicable': True, 'esiApplicable': False, 'ptApplicable': True, 'tdsMonthlyAmount': '2000.00'
        }, format='json')

        # Add 2 days of ABSENT attendance for Worker 2 in Oct 2026
        AttendanceRecord.objects.create(
            worker=self.worker2, date='2026-10-12', status=AttendanceStatus.ABSENT
        )
        AttendanceRecord.objects.create(
            worker=self.worker2, date='2026-10-13', status=AttendanceStatus.ABSENT
        )
        # Worker 2 also has 1 present day
        AttendanceRecord.objects.create(
            worker=self.worker2, date='2026-10-14', status=AttendanceStatus.PRESENT
        )

        # Generate draft payroll run for Oct 2026
        r_gen = c_maker.post('/api/v1/hr/payroll/runs/', {
            'year': 2026,
            'month': 10,
            'workingDays': 30,
        }, format='json')
        self.assertEqual(r_gen.status_code, 200, r_gen.data)
        run_data = r_gen.data
        self.assertEqual(run_data['status'], 'DRAFT')
        self.assertEqual(run_data['payslipsCount'], 2)

        # Find payslips
        ps1 = next(p for p in run_data['payslips'] if p['workerCode'] == 'W-PAY01')
        ps2 = next(p for p in run_data['payslips'] if p['workerCode'] == 'W-PAY02')

        # Worker 1: 0 LOP, full gross
        self.assertEqual(float(ps1['lopDays']), 0.0)
        self.assertEqual(ps1['grossEarnings'], '45000.00')

        # Worker 2: 2 LOP days detected from Phase 4 Attendance!
        self.assertEqual(float(ps2['lopDays']), 2.0)
        # Gross structure was 90,000 -> 2 days LOP = 90,000 / 30 * 2 = 6,000 deduction
        # Earned gross = 84,000
        self.assertEqual(ps2['grossEarnings'], '84000.00')
        self.assertEqual(ps2['earningsBreakdown']['lopDeduction'], '6000.00')

        # Verify deductions
        # Worker 1 EPF = 12% of 30,000 = 3,600; PT = 200
        self.assertEqual(ps1['deductionsBreakdown']['epf'], '3600.00')
        self.assertEqual(ps1['deductionsBreakdown']['professionalTax'], '200.00')
        # Net = 45000 - 3800 = 41200
        self.assertEqual(ps1['netSalary'], '41200.00')

    def test_segregation_of_duties_maker_checker_enforcement(self):
        c_maker = self.as_(self.hr_maker)
        c_checker = self.as_(self.fin_checker)

        # Setup structure and generate run
        c_maker.post(f'/api/v1/hr/compensation/structures/{self.worker1.id}/', {
            'basicPay': '30000.00', 'hra': '10000.00', 'pfApplicable': True, 'esiApplicable': False, 'ptApplicable': True,
        }, format='json')
        r_gen = c_maker.post('/api/v1/hr/payroll/runs/', {'year': 2026, 'month': 9}, format='json')
        run_id = r_gen.data['id']

        # 1. Maker attempts to approve their own run -> BLOCKED with 400 Maker-Checker violation
        r_self_approve = c_maker.post(f'/api/v1/hr/payroll/runs/{run_id}/approve-and-post/', format='json')
        self.assertEqual(r_self_approve.status_code, 400)
        self.assertIn('Maker-Checker Violation', str(r_self_approve.data))

        # 2. Checker reviews the run
        r_review = c_checker.post(f'/api/v1/hr/payroll/runs/{run_id}/review/', {
            'notes': 'All allowances and EPF deductions verified with bank limits.'
        }, format='json')
        self.assertEqual(r_review.status_code, 200)
        self.assertEqual(r_review.data['status'], 'REVIEWED')

        # 3. Checker approves and posts to General Ledger
        r_post = c_checker.post(f'/api/v1/hr/payroll/runs/{run_id}/approve-and-post/', {
            'notes': 'Authorized for disbursement.'
        }, format='json')
        self.assertEqual(r_post.status_code, 200)
        self.assertEqual(r_post.data['status'], 'FINANCE_APPROVED')   # sent to Accounts, not posted by HR
        self.assertIsNotNone(r_post.data['postedJournalId'])

        # 4. A run already sent to Accounts cannot be authorized again (no second journal)
        r_again = c_checker.post(f'/api/v1/hr/payroll/runs/{run_id}/approve-and-post/', format='json')
        self.assertEqual(r_again.status_code, 400)

    def test_hospital_admin_cannot_authorize_payroll(self):
        from apps.accounts.models import RoleType, User
        ha = User.objects.create_user(username='ha_pay', email='ha_pay@h.test', password='x', role=RoleType.HOSPITAL_ADMIN)
        self.as_(self.hr_maker).post(f'/api/v1/hr/compensation/structures/{self.worker1.id}/', {'basicPay': '30000.00', 'pfApplicable': True, 'esiApplicable': False, 'ptApplicable': True}, format='json')
        run_id = self.as_(self.hr_maker).post('/api/v1/hr/payroll/runs/', {'year': 2026, 'month': 7}, format='json').data['id']
        r = self.as_(ha).post(f'/api/v1/hr/payroll/runs/{run_id}/approve-and-post/', format='json')
        self.assertEqual(r.status_code, 403)

    def test_general_ledger_balanced_journal_and_self_service_payslip(self):
        from apps.accounting.models import GLEntry, Journal, JournalLine, JournalStatus
        c_maker = self.as_(self.hr_maker)
        c_checker = self.as_(self.fin_checker)
        c_nurse = self.as_(self.nurse_user)

        # Configure worker 1 structure
        c_maker.post(f'/api/v1/hr/compensation/structures/{self.worker1.id}/', {
            'basicPay': '40000.00', 'hra': '15000.00', 'specialAllowance': '5000.00',
            'pfApplicable': True, 'esiApplicable': False, 'ptApplicable': True, 'tdsMonthlyAmount': '1000.00'
        }, format='json')

        # Generate run
        r_gen = c_maker.post('/api/v1/hr/payroll/runs/', {'year': 2026, 'month': 8}, format='json')
        run_id = r_gen.data['id']

        # Checker authorizes and posts to GL
        r_post = c_checker.post(f'/api/v1/hr/payroll/runs/{run_id}/approve-and-post/', format='json')
        self.assertEqual(r_post.status_code, 200)

        # 1. Verify General Ledger Journal
        journal_id = r_post.data['postedJournalId']
        journal = Journal.objects.get(id=journal_id)
        # HR never posts: the journal waits in Accounts' approval chain with nothing in the ledger yet
        self.assertEqual(journal.status, JournalStatus.IN_APPROVAL)
        self.assertFalse(GLEntry.objects.filter(journal=journal).exists())
        from apps.accounting.models import ApprovalRequest
        self.assertTrue(ApprovalRequest.objects.filter(document_type='journal', document_id=journal.id).exists())
        self.assertEqual(journal.entry_type, 'payroll')
        # Double entry invariant: Total Debits == Total Credits > 0
        self.assertEqual(journal.total_debit, journal.total_credit)
        self.assertGreater(float(journal.total_debit), 0.0)

        # Verify Lines exist: Salary Expense (Debit), Salary Payable (Credit), EPF (Credit)
        lines = journal.lines.all()
        self.assertGreaterEqual(lines.count(), 3)
        debit_lines = lines.filter(debit__gt=0)
        credit_lines = lines.filter(credit__gt=0)
        self.assertTrue(debit_lines.filter(account__code='5500').exists())    # payroll's own accounts (gap §30.10 H2)
        self.assertTrue(credit_lines.filter(account__code='2500').exists())
        self.assertTrue(credit_lines.filter(account__code='2510').exists())

        # 2. Employee Self-Service: Worker views own payslips
        r_my = c_nurse.get('/api/v1/hr/me/payslips/')
        self.assertEqual(r_my.status_code, 200, r_my.data)
        self.assertEqual(len(r_my.data), 1)
        my_payslip = r_my.data[0]
        self.assertEqual(my_payslip['workerCode'], 'W-PAY01')
        self.assertEqual(my_payslip['grossEarnings'], '60000.00')
        self.assertEqual(my_payslip['paymentStatus'], 'PENDING')   # not paid until Accounts posts the journal

        # Accounts posts the journal on final approval; the run and payslips then follow
        from apps.accounting.services import JournalService
        JournalService.post_journal(journal, self.fin_checker)
        r_runs = c_checker.get('/api/v1/hr/payroll/runs/')
        self.assertEqual(next(r for r in r_runs.data if r['id'] == run_id)['status'], 'POSTED_TO_GL')
        self.assertEqual(c_nurse.get('/api/v1/hr/me/payslips/').data[0]['paymentStatus'], 'DISBURSED')

        # Detailed payslip endpoint
        r_ps_detail = c_nurse.get(f'/api/v1/hr/payroll/payslips/{my_payslip["id"]}/')
        self.assertEqual(r_ps_detail.status_code, 200)
        self.assertEqual(r_ps_detail.data['payslipNumber'], my_payslip['payslipNumber'])


class HrPhase9Tests(APITestCase):
    def setUp(self):
        from apps.accounts.models import RoleType, User
        from apps.hr.models import RecordStatus, WorkerRecord
        from apps.organization.models import Department, StaffDepartmentAssignment

        self.dept, _ = Department.objects.get_or_create(code='CARDIO', defaults={'name': 'Cardiology Department'})
        self.hr_admin = User.objects.create_user(
            username='hr_admin_p9', email='hradmin_p9@hospital.test', role=RoleType.HR_ADMIN
        )
        self.manager_user = User.objects.create_user(
            username='hod_p9', email='hod_p9@hospital.test', role=RoleType.DEPARTMENT_ADMIN
        )
        StaffDepartmentAssignment.objects.create(
            user=self.manager_user, department=self.dept, is_active=True, assigned_by=self.hr_admin
        )
        self.manager_worker = WorkerRecord.objects.create(
            worker_code='W-MGR01', user=self.manager_user, full_name='Dr. Sunita Sen (HOD)',
            record_status=RecordStatus.ACTIVE, primary_department=self.dept,
            engagement_type='PERMANENT', employment_status='ACTIVE'
        )

        self.nurse_user = User.objects.create_user(
            username='nurse_p9', email='nurse_p9@hospital.test', role=RoleType.NURSE
        )
        StaffDepartmentAssignment.objects.create(
            user=self.nurse_user, department=self.dept, is_active=True, assigned_by=self.hr_admin
        )
        self.nurse_worker = WorkerRecord.objects.create(
            worker_code='W-NUR01', user=self.nurse_user, full_name='Nurse Priya Nair',
            record_status=RecordStatus.ACTIVE, primary_department=self.dept,
            engagement_type='PERMANENT', employment_status='ACTIVE'
        )

    def as_(self, u):
        from rest_framework.test import APIClient
        client = APIClient()
        client.force_authenticate(u)
        return client

    def test_appraisal_cycle_and_3tier_review_flow(self):
        c_hr = self.as_(self.hr_admin)
        c_nurse = self.as_(self.nurse_user)
        c_mgr = self.as_(self.manager_user)

        # 1. HR Admin creates appraisal cycle
        r_cycle = c_hr.post('/api/v1/hr/appraisals/cycles/', {
            'code': 'CYC-2026-TEST',
            'title': 'Annual Performance Appraisal 2026',
            'cycleType': 'ANNUAL',
            'startDate': '2026-01-01',
            'endDate': '2026-12-31',
            'selfAppraisalDeadline': '2026-11-15',
            'managerReviewDeadline': '2026-11-30',
            'activateImmediately': True,
        }, format='json')
        self.assertEqual(r_cycle.status_code, 200, r_cycle.data)
        cycle_id = r_cycle.data['id']
        self.assertEqual(r_cycle.data['status'], 'ACTIVE')

        # 2. Initialize appraisals for department workers
        r_init = c_hr.post(f'/api/v1/hr/appraisals/cycles/{cycle_id}/initialize/', {
            'departmentId': str(self.dept.id)
        }, format='json')
        self.assertEqual(r_init.status_code, 200)
        self.assertGreaterEqual(r_init.data['createdCount'], 2)

        # 3. Nurse views own appraisal in ESS
        r_my = c_nurse.get('/api/v1/hr/me/appraisals/')
        self.assertEqual(r_my.status_code, 200)
        self.assertEqual(len(r_my.data), 1)
        appraisal_id = r_my.data[0]['id']
        self.assertEqual(r_my.data[0]['status'], 'PENDING_SELF')

        # 4. Nurse submits self-appraisal
        r_self = c_nurse.post(f'/api/v1/hr/appraisals/{appraisal_id}/submit-self/', {
            'selfRating': '4.5',
            'selfComments': 'Completed advanced cardiac life support and maintained zero clinical incidents.',
            'goalsReview': [{'goal': 'Attend 20 hours CME', 'status': 'ACHIEVED'}]
        }, format='json')
        self.assertEqual(r_self.status_code, 200)
        self.assertEqual(r_self.data['status'], 'SUBMITTED_SELF')
        self.assertEqual(r_self.data['selfRating'], 4.5)

        # 5. Manager submits review
        r_mgr = c_mgr.post(f'/api/v1/hr/appraisals/{appraisal_id}/submit-review/', {
            'managerRating': '4.2',
            'managerComments': 'Demonstrates exceptional diligence in ICU shift handovers.',
            'developmentPlan': 'Recommend senior charge nurse leadership training.'
        }, format='json')
        self.assertEqual(r_mgr.status_code, 200)
        self.assertEqual(r_mgr.data['status'], 'REVIEWED')
        self.assertEqual(r_mgr.data['managerRating'], 4.2)

        # 6. HR Admin finalizes and signs off
        r_fin = c_hr.post(f'/api/v1/hr/appraisals/{appraisal_id}/finalize/', {
            'finalRating': '4.3',
            'committeeComments': 'Approved by HR appraisal committee with performance incentive.'
        }, format='json')
        self.assertEqual(r_fin.status_code, 200)
        self.assertEqual(r_fin.data['status'], 'FINALIZED')
        self.assertEqual(r_fin.data['finalRating'], 4.3)

    def test_training_session_completion_and_credential_auto_renewal(self):
        from apps.hr.models import CredentialType, TrainingCategory
        from apps.organization.models import StaffCredential
        c_hr = self.as_(self.hr_admin)
        c_nurse = self.as_(self.nurse_user)

        # 1. CredentialType for BLS
        cred_type, _ = CredentialType.objects.get_or_create(
            code='ACCRED_BLS',
            defaults={'name': 'Basic Life Support (BLS)', 'category': 'STATUTORY_TRAINING'}
        )

        # 2. HR Admin creates training program linked to BLS credential
        r_prog = c_hr.post('/api/v1/hr/trainings/programs/', {
            'code': 'TRN-BLS-2026',
            'title': 'Hospital-wide BLS & Resuscitation Certification',
            'category': TrainingCategory.EMERGENCY_CODES,
            'creditHours': '4.0',
            'validityMonths': 24,
            'passingScore': '75.00',
            'isMandatory': True,
            'linkedCredentialTypeId': str(cred_type.id)
        }, format='json')
        self.assertEqual(r_prog.status_code, 200)
        program_id = r_prog.data['id']

        # 3. HR Admin schedules a session
        r_sess = c_hr.post('/api/v1/hr/trainings/sessions/', {
            'programId': program_id,
            'sessionCode': 'SESS-BLS-001',
            'trainerName': 'Dr. Alok Verma (Anaesthesiology)',
            'startDatetime': '2026-11-10T09:00:00Z',
            'endDatetime': '2026-11-10T13:00:00Z',
            'venue': 'Clinical Skills & Simulation Lab',
            'maxSeats': 20,
        }, format='json')
        self.assertEqual(r_sess.status_code, 200)
        session_id = r_sess.data['id']

        # 4. Nurse enrolls in the session
        r_enr = c_nurse.post('/api/v1/hr/trainings/enrollments/', {
            'sessionId': session_id
        }, format='json')
        self.assertEqual(r_enr.status_code, 200)
        enrollment_id = r_enr.data['id']
        self.assertEqual(r_enr.data['status'], 'ENROLLED')

        # 5. HR Admin certifies completion (Status: PASSED)
        r_cert = c_hr.post(f'/api/v1/hr/trainings/enrollments/{enrollment_id}/certify/', {
            'status': 'PASSED',
            'preScore': '65.0',
            'postScore': '92.0',
            'remarks': 'Mastered AED shock protocols and chest compressions.'
        }, format='json')
        self.assertEqual(r_cert.status_code, 200)
        self.assertEqual(r_cert.data['status'], 'PASSED')
        self.assertTrue(r_cert.data['certificateNumber'])

        # 6. Verify cross-integration: StaffCredential was automatically generated & verified
        cred = StaffCredential.objects.filter(
            worker=self.nurse_worker, credential_type=cred_type, is_active=True
        ).first()
        self.assertIsNotNone(cred)
        self.assertEqual(cred.verification_status, 'VERIFIED')
        self.assertEqual(cred.number, r_cert.data['certificateNumber'])
        self.assertIsNotNone(cred.expires_on)

        # 7. Check nurse ESS trainings view
        r_my_trn = c_nurse.get('/api/v1/hr/me/trainings/')
        self.assertEqual(r_my_trn.status_code, 200)
        self.assertEqual(r_my_trn.data['completedCount'], 1)
        self.assertEqual(r_my_trn.data['totalCmeCredits'], 4.0)

    def test_workforce_analytics_aggregation(self):
        c_hr = self.as_(self.hr_admin)
        r_ana = c_hr.get('/api/v1/hr/analytics/')
        self.assertEqual(r_ana.status_code, 200)
        data = r_ana.data

        self.assertIn('headcount', data)
        self.assertGreaterEqual(data['headcount']['totalActive'], 2)
        self.assertIn('retention', data)
        self.assertIn('retentionRate', data['retention'])
        self.assertIn('attendance', data)
        self.assertIn('absenteeismRate', data['attendance'])
        self.assertIn('trainingCompliance', data)
        self.assertIn('cmeCreditsDelivered', data['trainingCompliance'])
        self.assertIn('performance', data)
        self.assertIn('ratingDistribution', data['performance'])

    def test_authorization_isolation_and_department_scoping(self):
        import uuid
        c_nurse = self.as_(self.nurse_user)
        # 1. Non-HR cannot create appraisal cycle
        r_unauth_cycle = c_nurse.post('/api/v1/hr/appraisals/cycles/', {'title': 'Hack Cycle'}, format='json')
        self.assertEqual(r_unauth_cycle.status_code, 403)

        # 2. Non-HR cannot schedule training session
        r_unauth_trn = c_nurse.post('/api/v1/hr/trainings/sessions/', {'trainerName': 'Anonymous'}, format='json')
        self.assertEqual(r_unauth_trn.status_code, 403)

        # 3. Non-HR cannot certify training enrollment
        r_unauth_cert = c_nurse.post(f'/api/v1/hr/trainings/enrollments/{uuid.uuid4()}/certify/', {'status': 'PASSED'}, format='json')
        self.assertEqual(r_unauth_cert.status_code, 403)










class HrSectionMenuTests(APITestCase):
    """The HR menu is the server's section list, from capabilities (hr/access.py sections()), not the job title."""

    def setUp(self):
        from apps.accounts.models import RoleType, User
        self.RoleType, self.User = RoleType, User
        self.mk = lambda e, r: User.objects.create_user(username=e.split('@')[0], email=e, password='x', role=r)

    def sections(self, u):
        c = APIClient(); c.force_authenticate(u)
        r = c.get('/api/v1/hr/overview/')
        return r.status_code, (r.data.get('mySections') if r.status_code == 200 else None)

    def test_hr_admin_executive_and_hospital_admin_each_get_their_own_sections(self):
        _, admin = self.sections(self.mk('a@h.test', self.RoleType.HR_ADMIN))
        _, exe = self.sections(self.mk('e@h.test', self.RoleType.HR_EXECUTIVE))
        _, ha = self.sections(self.mk('h@h.test', self.RoleType.HOSPITAL_ADMIN))
        self.assertIn('payroll', admin); self.assertIn('authority', admin)
        self.assertNotIn('payroll', exe); self.assertNotIn('authority', exe); self.assertIn('onboarding', exe)
        self.assertEqual(ha, ['overview', 'recruitment', 'exits', 'appraisals'])

    def test_changing_capabilities_changes_the_menu(self):
        from apps.hr.models import HrAuthorityGrant
        boss = self.mk('boss@h.test', self.RoleType.SUPER_ADMIN)
        ha = self.mk('h2@h.test', self.RoleType.HOSPITAL_ADMIN)
        self.assertNotIn('directory', self.sections(ha)[1])
        g = HrAuthorityGrant.objects.create(user=ha, capability='hr.view_general', reason='Interim HR Admin', interim=True, granted_by=boss)
        self.assertIn('directory', self.sections(ha)[1])
        g.ended_at = timezone.now(); g.ended_by = boss; g.save()
        self.assertNotIn('directory', self.sections(ha)[1])

    def test_job_title_alone_opens_nothing_and_apis_refuse_without_permission(self):
        nurse = self.mk('n@h.test', self.RoleType.NURSE)
        self.assertEqual(self.sections(nurse)[0], 403)
        c = APIClient(); c.force_authenticate(nurse)
        for path in ['workers/', 'payroll/runs/', 'joining-requests/', 'authority/', 'leave/escalations/']:
            self.assertEqual(c.get('/api/v1/hr/' + path).status_code, 403, path)

    def test_payroll_approvers_can_open_hr_but_only_payroll(self):
        self.assertEqual(self.sections(self.mk('fc@h.test', self.RoleType.FINANCE_CONTROLLER)), (200, ['overview', 'payroll']))
