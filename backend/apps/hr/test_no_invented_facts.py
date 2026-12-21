"""HR integration check (gap §30.10, 10 Dec 2026): the server records only what someone did or decided.
Viewing attendance writes nothing; payroll never renames another department's accounts or plugs a difference into net
pay; decisions, interview outcomes, salaries and venues are never assumed."""
from decimal import Decimal

from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import RoleType, User
from apps.organization.models import Department, StaffDepartmentAssignment
from . import services
from .models import AttendanceRecord, AttendanceStatus, HospitalHoliday, RecordStatus, WorkerRecord


def mk(email, role):
    return User.objects.create_user(username=email.split('@')[0], email=email, password='x', role=role)


class Base(APITestCase):
    def setUp(self):
        self.dept = Department.objects.create(code='WARD', name='Ward')
        self.hr = mk('hr@t.test', RoleType.HR_ADMIN)
        self.fc = mk('fc@t.test', RoleType.FINANCE_CONTROLLER)
        self.nurse = mk('n1@t.test', RoleType.NURSE)
        StaffDepartmentAssignment.objects.create(user=self.nurse, department=self.dept, is_active=True, assigned_by=self.hr)
        self.worker = WorkerRecord.objects.create(worker_code='W-T1', user=self.nurse, full_name='Asha', record_status=RecordStatus.ACTIVE,
                                                  primary_department=self.dept, engagement_type='PERMANENT', employment_status='ACTIVE')

    def as_(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c


class ViewingAttendanceWritesNothingTests(Base):
    def test_sheet_shows_not_marked_and_creates_no_record(self):
        day = timezone.localdate().isoformat()
        r = self.as_(self.hr).get(f'/api/v1/hr/attendance/sheet/?date={day}')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertFalse(AttendanceRecord.objects.exists())
        row = next(x for x in r.data['rows'] if x['workerId'] == str(self.worker.id))
        self.assertEqual(row['status'], 'NOT_MARKED')
        self.assertIsNone(row['id'])
        self.assertEqual((r.data['kpis']['absent'], r.data['kpis']['notMarked']), (0, 1))

    def test_sheet_still_shows_holidays_without_writing(self):
        day = timezone.localdate()
        HospitalHoliday.objects.create(date=day, name='Test holiday')
        r = self.as_(self.hr).get(f'/api/v1/hr/attendance/sheet/?date={day.isoformat()}')
        row = next(x for x in r.data['rows'] if x['workerId'] == str(self.worker.id))
        self.assertEqual(row['status'], 'HOLIDAY')
        self.assertFalse(AttendanceRecord.objects.exists())

    def test_own_attendance_summary_writes_nothing(self):
        r = self.as_(self.nurse).get('/api/v1/hr/me/attendance/')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertFalse(AttendanceRecord.objects.exists())

    def test_marking_from_the_sheet_still_saves(self):
        day = timezone.localdate().isoformat()
        r = self.as_(self.hr).post('/api/v1/hr/attendance/sheet/', {'department': 'WARD', 'date': day,
                                   'records': [{'workerId': str(self.worker.id), 'status': 'PRESENT'}]}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(AttendanceRecord.objects.get().status, 'PRESENT')


class PayrollKeepsToItsOwnAccountsTests(Base):
    def setUp(self):
        super().setUp()
        from apps.accounting.models import AccountType, ChartOfAccount
        # a new hospital's chart: these codes belong to Pharmacy and billing
        for code, name, t in (('5000', 'Cost of Goods Sold (COGS) - Pharmacy', AccountType.EXPENSE),
                              ('2200', 'Goods Received Not Invoiced (GRNI)', AccountType.LIABILITY),
                              ('1150', 'Unbilled Revenue (Contract Asset)', AccountType.ASSET),
                              ('2150', 'TDS Withholding Payable', AccountType.LIABILITY)):
            ChartOfAccount.objects.create(code=code, name=name, type=t)

    def structure(self, **kw):
        body = {'basicPay': '30000.00', 'hra': '10000.00', 'pfApplicable': True, 'esiApplicable': False,
                'ptApplicable': True, 'tdsMonthlyAmount': '1000.00', **kw}
        r = self.as_(self.hr).post(f'/api/v1/hr/compensation/structures/{self.worker.id}/', body, format='json')
        self.assertEqual(r.status_code, 200, r.data)

    def run_and_approve(self, month=8):
        run_id = self.as_(self.hr).post('/api/v1/hr/payroll/runs/', {'year': 2026, 'month': month, 'workingDays': 30}, format='json').data['id']
        return self.as_(self.fc).post(f'/api/v1/hr/payroll/runs/{run_id}/approve-and-post/', format='json')

    def test_approval_never_renames_existing_accounts(self):
        from apps.accounting.models import ChartOfAccount, Journal
        self.structure()
        r = self.run_and_approve()
        self.assertEqual(r.status_code, 200, r.data)
        names = dict(ChartOfAccount.objects.filter(code__in=['5000', '2200', '1150', '2150']).values_list('code', 'name'))
        self.assertEqual(names['5000'], 'Cost of Goods Sold (COGS) - Pharmacy')
        self.assertEqual(names['2200'], 'Goods Received Not Invoiced (GRNI)')
        self.assertEqual(names['1150'], 'Unbilled Revenue (Contract Asset)')
        codes = set(Journal.objects.get(id=r.data['postedJournalId']).lines.values_list('account__code', flat=True))
        self.assertTrue({'5500', '2500', '2510', '2530', '2150'} <= codes, codes)
        self.assertFalse(codes & {'5000', '2200', '1150', '2050'})

    def test_dues_beyond_pay_are_not_plugged_into_net_salaries(self):
        from apps.accounting.models import Journal
        from .models import DepartmentClearanceItem, WorkerExitRecord
        self.structure(basicPay='10000.00', hra='0.00', tdsMonthlyAmount='0.00')
        ex = WorkerExitRecord.objects.create(worker=self.worker, initiated_by=self.hr, resignation_date=timezone.localdate(),
                                             proposed_last_working_day=timezone.localdate())
        DepartmentClearanceItem.objects.create(exit_record=ex, category='INVENTORY', title='Laptop', due_amount=Decimal('50000.00'))
        r = self.run_and_approve()
        self.assertEqual(r.status_code, 200, r.data)
        j = Journal.objects.get(id=r.data['postedJournalId'])
        self.assertEqual(j.total_debit, j.total_credit)
        self.assertFalse(j.lines.filter(credit__lt=0).exists())
        net = j.lines.get(account__code='2500').credit
        self.assertEqual(net, Decimal('0.00'))
        rec = j.lines.get(account__code='1160').credit
        self.assertEqual(rec, Decimal('10000.00') - Decimal('1200.00'))   # what is left after EPF (PT 0 below ₹15,000)

    def test_salary_needs_basic_pay_and_each_statutory_choice(self):
        url = f'/api/v1/hr/compensation/structures/{self.worker.id}/'
        self.assertEqual(self.as_(self.hr).post(url, {'hra': '1000.00', 'pfApplicable': True, 'esiApplicable': False, 'ptApplicable': True}, format='json').status_code, 400)
        self.assertEqual(self.as_(self.hr).post(url, {'basicPay': '20000.00', 'pfApplicable': True}, format='json').status_code, 400)


class DecisionsAreNeverAssumedTests(Base):
    def setUp(self):
        super().setUp()
        self.ha = mk('ha@t.test', RoleType.HOSPITAL_ADMIN)
        self.doc = mk('doc@t.test', RoleType.DOCTOR)
        self.req = services.create_job_requisition(self.hr, 'WARD', 'Staff nurse', RoleType.NURSE, engagement_type='PERMANENT', openings_count=1)

    def test_sanction_needs_a_decision(self):
        url = f"/api/v1/hr/recruitment/requisitions/{self.req['id']}/sanction/"
        self.assertEqual(self.as_(self.hr).post(url, {}, format='json').status_code, 400)
        self.assertEqual(self.as_(self.hr).post(url, {'approved': 'false'}, format='json').status_code, 400)
        r = self.as_(self.hr).post(url, {'approved': False}, format='json')
        self.assertEqual((r.status_code, r.data['status']), (200, 'REJECTED'))

    def application(self):
        return services.create_candidate_application(self.hr, self.req['id'], 'Ravi K', 'ravi@c.test')

    def test_interview_needs_permission_and_an_outcome(self):
        app = self.application()
        url = f"/api/v1/hr/recruitment/applications/{app['id']}/interviews/"
        self.assertEqual(self.as_(self.doc).post(url, {'roundName': 'R1', 'recommendation': 'RECOMMEND_HIRE', 'rating': 4}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.hr).post(url, {'roundName': 'R1'}, format='json').status_code, 400)
        self.assertEqual(self.as_(self.hr).post(url, {'roundName': 'R1', 'recommendation': 'RECOMMEND_HIRE'}, format='json').status_code, 400)
        r = self.as_(self.hr).post(url, {'roundName': 'R1', 'recommendation': 'HOLD', 'rating': 3}, format='json')
        self.assertEqual(r.status_code, 200, r.data)

    def test_requisition_needs_role_and_engagement(self):
        r = self.as_(self.hr).post('/api/v1/hr/recruitment/requisitions/', {'departmentCode': 'WARD', 'title': 'Nurse'}, format='json')
        self.assertEqual(r.status_code, 400)

    def test_self_service_correction_needs_shift_and_reason(self):
        day = (timezone.localdate()).isoformat()
        r = self.as_(self.nurse).post('/api/v1/hr/me/attendance/corrections/', {'date': day, 'explanation': 'Forgot to punch'}, format='json')
        self.assertEqual(r.status_code, 400)

    def test_training_session_has_no_made_up_venue(self):
        prog = services.create_training_program(self.hr, {'title': 'BLS'})
        s = services.schedule_training_session(self.hr, {'programId': prog['id'], 'trainerName': 'Dr A',
                                                         'startDatetime': '2026-12-20T10:00', 'endDatetime': '2026-12-20T12:00'})
        self.assertEqual(s['venue'], '')


class PayrollPaymentClearsSalariesPayableTests(Base):
    def test_released_payroll_batch_debits_net_salaries_payable(self):
        from apps.accounting.models import AccountType, BankAccount, ChartOfAccount, Journal, PaymentBatch
        sup = mk('sup@t.test', RoleType.ACCOUNTS_SUPERVISOR)
        gl = ChartOfAccount.objects.create(code='1010', name='Bank', type=AccountType.ASSET)
        BankAccount.objects.create(bank_name='Test Bank', account_no_masked='••01', ifsc='TEST0000001', gl_account=gl,
                                   book_balance=Decimal('1000000.00'), statement_balance=Decimal('1000000.00'))
        PaymentBatch.objects.create(batch_no='T-SAL', name='Salaries', batch_type='Payroll', total_amount=Decimal('50000.00'),
                                    status='Awaiting Release', prepared_by=sup, checks=[], trail=[], source_bank_code='B1')
        r = self.as_(self.fc).post('/api/v1/accounts/payment-batches/T-SAL/release/', {'ack': True}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        j = Journal.objects.get(external_reference='PAYBATCH:T-SAL')
        self.assertTrue(j.lines.filter(account__code='2500', debit=Decimal('50000.00')).exists())
        self.assertFalse(j.lines.filter(account__code='5000').exists())


class JoiningRequestsSayWhoCanDecideTests(Base):
    def test_can_decide_flag_follows_the_server_rule(self):
        from apps.organization.models import StaffJoiningRequest
        ha = mk('ha2@t.test', RoleType.HOSPITAL_ADMIN)
        da = mk('da@t.test', RoleType.DEPARTMENT_ADMIN)
        from apps.organization import access as org_access
        org_access.assign(da, 'WARD', ha)
        StaffJoiningRequest.objects.create(department=self.dept, first_name='New', email='new@t.test', role=RoleType.NURSE, raised_by=ha)
        rows = lambda u: services.hr_joining_requests(u)
        self.assertEqual([r['can_decide'] for r in rows(da)], [False])      # sees their department's, may not decide
        self.assertEqual([r['can_decide'] for r in rows(mk('hrx@t.test', RoleType.HR_EXECUTIVE))], [True])   # onboarding authority
        self.assertEqual([r['can_decide'] for r in rows(self.hr)], [True])

    def test_decisions_must_be_explicit(self):
        for url in ('/api/v1/hr/joining-requests/',):
            self.assertEqual(self.as_(self.hr).post(url, {'id': '00000000-0000-0000-0000-000000000000'}, format='json').status_code, 400)


class OverviewNamesMyDepartmentsTests(Base):
    def test_department_admin_gets_their_departments(self):
        from apps.organization import access as org_access
        ha = mk('ha3@t.test', RoleType.HOSPITAL_ADMIN)
        da = mk('da3@t.test', RoleType.DEPARTMENT_ADMIN)
        org_access.assign(da, 'WARD', ha)
        self.assertEqual(self.as_(da).get('/api/v1/hr/overview/').data['myDepartments'], ['WARD'])
        self.assertEqual(self.as_(self.hr).get('/api/v1/hr/overview/').data['myDepartments'], [])
