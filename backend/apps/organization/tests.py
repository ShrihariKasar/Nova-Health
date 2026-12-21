from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.organization import access
from apps.organization.models import Department, StaffDepartmentAssignment


class DepartmentScopedAdminTests(TestCase):
    """F10: a Department Admin acts only in the department it is assigned to on the server."""

    def setUp(self):
        mk = lambda name, role: User.objects.create_user(username=name, email=f'{name}@t.com', password='x', role=role)
        self.hadmin = mk('hadmin', RoleType.HOSPITAL_ADMIN)
        self.lab_admin = mk('labadm', RoleType.DEPARTMENT_ADMIN)
        self.opd_admin = mk('opdadm', RoleType.DEPARTMENT_ADMIN)
        access.assign(self.lab_admin, 'LAB', self.hadmin, 'test')
        access.assign(self.opd_admin, 'OPD', self.hadmin, 'test')

    def client_for(self, user):
        c = APIClient()
        c.force_authenticate(user=user)
        return c

    def test_scoped_role(self):
        self.assertEqual(access.scoped_role(self.lab_admin, 'LAB'), RoleType.DEPARTMENT_ADMIN)
        self.assertEqual(access.scoped_role(self.lab_admin, 'OPD'), '')
        self.assertEqual(access.scoped_role(self.lab_admin, 'PHARMACY'), '')
        self.assertEqual(access.scoped_role(self.hadmin, 'LAB'), RoleType.HOSPITAL_ADMIN)

    def test_cross_department_denied(self):
        self.assertEqual(self.client_for(self.opd_admin).post('/api/v1/lab/admin/staff/', {}, format='json').status_code, 403)
        self.assertEqual(self.client_for(self.lab_admin).post('/api/v1/lab/admin/staff/', {}, format='json').status_code, 400)
        self.assertEqual(self.client_for(self.lab_admin).put('/api/v1/opd/config/workspace/', {'data': {}}, format='json').status_code, 403)
        self.assertEqual(self.client_for(self.opd_admin).get('/api/v1/pharmacy/stock-adjustments/').status_code, 403)
        self.assertEqual(self.client_for(self.lab_admin).get('/api/v1/pharmacy/stock-adjustments/').status_code, 403)

    def test_ending_assignment_removes_access(self):
        access.end(self.lab_admin, 'LAB', self.hadmin, 'moved')
        self.assertEqual(self.client_for(self.lab_admin).post('/api/v1/lab/admin/staff/', {}, format='json').status_code, 403)

    def test_only_hospital_admin_assigns(self):
        with self.assertRaises(PermissionError):
            access.assign(self.opd_admin, 'LAB', self.lab_admin, 'self grant')
        self.assertFalse(StaffDepartmentAssignment.objects.filter(user=self.opd_admin, department__code='LAB').exists())

    def test_core_departments_exist(self):
        self.assertTrue({'OPD', 'LAB', 'PHARMACY'} <= set(Department.objects.values_list('code', flat=True)))


class DocumentNumberingTests(TestCase):
    """F49: document numbers come from an atomic counter, start after the highest already issued, never repeat."""

    def test_series_continues_and_never_repeats(self):
        from apps.organization.numbering import next_doc
        from apps.pharmacy.models import PharmacySupplier
        PharmacySupplier.objects.create(supplier_code='SUP-T-007', name='Existing', phone='1', drug_license_number='DL1', lead_time_days=1)
        first = next_doc(PharmacySupplier, 'supplier_code', 'SUP-T-', 3)
        second = next_doc(PharmacySupplier, 'supplier_code', 'SUP-T-', 3)
        self.assertEqual((first, second), ('SUP-T-008', 'SUP-T-009'))

    def test_minimum_floor(self):
        from apps.organization.numbering import next_doc
        from apps.pharmacy.models import PharmacyDispenseOrder
        self.assertEqual(next_doc(PharmacyDispenseOrder, 'token_slip_number', 'PH-', 0, minimum=8800), 'PH-8801')


class ApiEdgeAnswersTests(TestCase):
    """F45 / F46: no anonymous API directory pages; an unknown id is 404, never 500."""

    def setUp(self):
        self.admin = User.objects.create_user(username='f46_admin', password='x', role=RoleType.HOSPITAL_ADMIN, is_superuser=True)

    def test_router_root_pages_are_gone(self):
        from django.urls import Resolver404, resolve
        for path in ('/api/v1/lab/', '/api/v1/pharmacy/', '/api/v1/accounts/'):
            try:
                match = resolve(path)
            except Resolver404:
                continue
            self.assertNotEqual(match.url_name, 'api-root', path)

    def test_unknown_id_is_not_found(self):
        import uuid
        c = APIClient(raise_request_exception=False)
        c.force_authenticate(self.admin)
        fake = uuid.uuid4()
        for path in (f'/api/v1/pharmacy/batches/{fake}/quarantine/', f'/api/v1/pharmacy/transfers/{fake}/dispatch/',
                     f'/api/v1/opd/bookings/{fake}/check-in/', f'/api/v1/accounts/refunds/{fake}/decision/'):
            self.assertEqual(c.post(path, {}, format='json').status_code, 404, path)
        self.assertEqual(c.post(f'/api/v1/ipd/admissions/{fake}/mar/', {}, format='json').status_code, 404)
        self.assertEqual(c.post('/api/v1/ipd/mar/', {'medicationName': 'X'}, format='json').status_code, 400)  # never a guessed patient

    def test_internal_missing_record_is_not_disguised_as_not_found(self):
        """F46 follow-up: only the record the URL names is "not found"; anything else missing is a server error."""
        from datetime import timedelta
        from decimal import Decimal
        from django.utils import timezone
        from apps.accounting.models import CustomerMirror, Receivable, WriteOffRequest
        mgr = User.objects.create_user(username='f46_mgr', password='x', role=RoleType.ACCOUNTS_MANAGER)
        cust = CustomerMirror.objects.create(source_type='tpa', source_id='F46', name='F46 TPA')
        rec = Receivable.objects.create(reference_no='REC-F46', receivable_type='tpa', customer=cust, invoice_date=timezone.localdate(),
                                        due_date=timezone.localdate() + timedelta(days=30), original_amount=Decimal('500'), outstanding_amount=Decimal('500'))
        WriteOffRequest.objects.create(reference_no='WO-F46', customer=cust, receivable=rec, amount=Decimal('50'), reason='x', status='pending')
        c = APIClient(raise_request_exception=False)
        c.force_authenticate(mgr)
        # no chart of accounts in this test database: posting the approved write-off cannot find its accounts
        with self.assertLogs('apps.billing.exceptions', level='ERROR'):
            r = c.post(f'/api/v1/accounts/receivables/{cust.id}/write-off/decision/', {'decision': 'approve'}, format='json')
        self.assertEqual(r.status_code, 500)


class HospitalAdminOverviewTests(TestCase):
    """The Hospital Admin overview returns live figures, and only to a Hospital / Super Admin."""

    def setUp(self):
        self.admin = User.objects.create_user(username='ov_admin', password='x', role=RoleType.HOSPITAL_ADMIN)
        self.cashier = User.objects.create_user(username='ov_cash', password='x', role=RoleType.CASHIER)
        self.dept_admin = User.objects.create_user(username='ov_da', password='x', role=RoleType.DEPARTMENT_ADMIN)

    def get(self, user):
        c = APIClient()
        if user:
            c.force_authenticate(user)
        return c.get('/api/v1/organization/admin-overview')

    def test_only_hospital_admin(self):
        self.assertEqual(self.get(None).status_code, 401)
        self.assertEqual(self.get(self.cashier).status_code, 403)
        self.assertEqual(self.get(self.dept_admin).status_code, 403)
        r = self.get(self.admin)
        self.assertEqual(r.status_code, 200)
        for key in ('opd', 'billing', 'lab', 'pharmacy', 'ipd', 'beds', 'staff', 'patients', 'departments', 'recent_activity'):
            self.assertIn(key, r.data)

    def test_figures_are_counted_not_typed(self):
        from apps.organization.models import Bed, Room
        dept = Department.objects.create(code='OV-W', name='Ward', department_type='CLINICAL')
        room = Room.objects.create(room_number='OV-1', department=dept)
        Bed.objects.create(bed_number='OV-B1', room=room, status='OCCUPIED')
        Bed.objects.create(bed_number='OV-B2', room=room, status='AVAILABLE')
        d = self.get(self.admin).data
        self.assertEqual((d['beds']['total'], d['beds']['occupied'], d['beds']['available']), (2, 1, 1))
        self.assertEqual(d['staff']['active_accounts'], 3)  # the three users above; patients are never counted
        self.assertIn('OV-W', [x['code'] for x in d['departments']])


@override_settings(SHOW_DEMO_LOGINS=False, HMS_MULTI_HOSPITAL=False)   # one hospital's own sign-in; the shared sign-in is in apps.tenancy
class StaffLoginAdminTests(TestCase):
    """Hospital Admin manages real staff logins and department assignments; every rule is enforced on the server."""

    def setUp(self):
        self.admin = User.objects.create_user(username='sa_admin', email='sa_admin@t.com', password='x', role=RoleType.HOSPITAL_ADMIN)
        self.cashier = User.objects.create_user(username='sa_cash', email='sa_cash@t.com', password='x', role=RoleType.CASHIER)
        self.dept = Department.objects.create(code='SA-PH', name='Pharmacy (test)', department_type='CLINICAL')
        self.c = APIClient()
        self.c.force_authenticate(self.admin)

    def post(self, path, body, who=None):
        c = self.c
        if who:
            c = APIClient()
            c.force_authenticate(who)
        return c.post(f'/api/v1/organization/staff{path}', body, format='json')

    def test_create_login_and_first_password_change(self):
        self.assertEqual(self.post('', {'firstName': 'Asha', 'email': 'x@t.com', 'role': 'PHARMACIST'}, who=self.cashier).status_code, 403)
        r = self.post('', {'firstName': 'Asha', 'lastName': 'Rao', 'email': 'asha@t.com', 'role': 'PHARMACIST'})
        self.assertEqual(r.status_code, 201, r.data)
        temp, sid = r.data['temporaryPassword'], r.data['staff']['id']
        self.assertTrue(r.data['staff']['mustChangePassword'])
        self.assertEqual(self.post('', {'firstName': 'B', 'email': 'asha@t.com', 'role': 'NURSE'}).status_code, 409)  # duplicate
        self.assertEqual(self.post('', {'firstName': 'P', 'email': 'p@t.com', 'role': 'PATIENT'}).status_code, 400)  # not staff
        self.assertEqual(self.post('', {'firstName': 'S', 'email': 's@t.com', 'role': 'SUPER_ADMIN'}).status_code, 403)
        self.assertEqual(self.post('', {'firstName': 'D', 'email': 'd@t.com', 'role': 'DOCTOR'}).status_code, 400)  # needs a licence
        # the new person signs in with the temporary password and must change it
        login = APIClient().post('/api/v1/auth/login', {'emailOrUsername': 'asha@t.com', 'password': temp}, format='json')
        self.assertTrue(login.data['user']['mustChangePassword'])
        self.assertIsNotNone(User.objects.get(id=sid).last_login)  # sign-ins are recorded
        u = User.objects.get(id=sid)
        me = APIClient()
        me.force_authenticate(u)
        self.assertEqual(me.post('/api/v1/auth/change-password', {'currentPassword': 'wrong', 'newPassword': 'Abcdef123!x'}, format='json').status_code, 400)
        self.assertEqual(me.post('/api/v1/auth/change-password', {'currentPassword': temp, 'newPassword': 'short'}, format='json').status_code, 400)
        ok = me.post('/api/v1/auth/change-password', {'currentPassword': temp, 'newPassword': 'Abcdef123!x'}, format='json')
        self.assertEqual(ok.status_code, 200, ok.data)
        u.refresh_from_db()
        self.assertFalse(u.must_change_password)
        self.assertTrue(u.check_password('Abcdef123!x'))

    def test_safety_rules(self):
        sid = str(self.admin.id)
        self.assertEqual(self.post(f'/{sid}/deactivate', {'reason': 'Leaving the hospital'}).status_code, 403)  # not yourself
        self.assertEqual(self.c.patch(f'/api/v1/organization/staff/{sid}', {'role': 'NURSE'}, format='json').status_code, 403)  # not your own role
        self.assertEqual(self.post(f'/{self.cashier.id}/deactivate', {'reason': 'x'}).status_code, 400)  # reason needed
        self.assertEqual(self.c.patch(f'/api/v1/organization/staff/{self.cashier.id}', {'role': 'SUPER_ADMIN'}, format='json').status_code, 403)

    def test_deactivate_ends_assignments_and_blocks_login(self):
        cid = str(self.cashier.id)
        self.assertEqual(self.post(f'/{cid}/assign', {'department': 'SA-PH', 'reason': 'Pharmacy counter cover'}).status_code, 200)
        self.assertEqual(self.post(f'/{cid}/assign', {'department': 'NOPE', 'reason': 'Pharmacy counter cover'}).status_code, 404)
        r = self.post(f'/{cid}/deactivate', {'reason': 'Contract ended'})
        self.assertEqual((r.status_code, r.data['staff']['active'], r.data['staff']['departments']), (200, False, []))
        self.assertFalse(StaffDepartmentAssignment.objects.filter(user=self.cashier, is_active=True).exists())
        login = APIClient().post('/api/v1/auth/login', {'emailOrUsername': 'sa_cash', 'password': 'x'}, format='json')
        self.assertEqual(login.status_code, 400)
        self.assertEqual(self.post(f'/{cid}/reset-password', {'reason': 'Forgot password'}).status_code, 409)  # inactive
        self.assertEqual(self.post(f'/{cid}/reactivate', {'reason': 'Rejoined'}).status_code, 200)
        r = self.post(f'/{cid}/reset-password', {'reason': 'Forgot password'})
        self.assertEqual(r.status_code, 200)
        self.cashier.refresh_from_db()
        self.assertTrue(self.cashier.check_password(r.data['temporaryPassword']) and self.cashier.must_change_password)
        from apps.audit.models import AuditLog
        acts = set(AuditLog.objects.filter(entity_id=cid).values_list('action', flat=True))
        self.assertTrue({'STAFF_LOGIN_DEACTIVATED', 'STAFF_LOGIN_REACTIVATED', 'STAFF_PASSWORD_RESET'} <= acts)

    def test_last_admin_protected(self):
        # a superuser (not itself a Hospital Admin role) tries to remove the only active Hospital Admin
        su = User.objects.create_user(username='sa_su', password='x', role=RoleType.NURSE, is_superuser=True)
        c = APIClient()
        c.force_authenticate(su)
        self.assertEqual(c.post(f'/api/v1/organization/staff/{self.admin.id}/deactivate', {'reason': 'Leaving now'}, format='json').status_code, 409)
        self.assertEqual(c.patch(f'/api/v1/organization/staff/{self.admin.id}', {'role': 'NURSE'}, format='json').status_code, 409)
        # with a second Hospital Admin in place, the change is allowed
        User.objects.create_user(username='sa_admin2', email='a2@t.com', password='x', role=RoleType.HOSPITAL_ADMIN)
        self.assertEqual(c.post(f'/api/v1/organization/staff/{self.admin.id}/deactivate', {'reason': 'Leaving now'}, format='json').status_code, 200)


@override_settings(HMS_MULTI_HOSPITAL=False)   # tests one hospital's own sign-in; the shared sign-in is in apps.tenancy
class HomeRouteTests(TestCase):
    """Where people land comes from role + department assignment (organization/home.py), never from the email."""

    def setUp(self):
        from apps.accounts.models import RoleType, User
        from .models import Department, StaffDepartmentAssignment
        self.RoleType, self.User, self.A = RoleType, User, StaffDepartmentAssignment
        self.boss = User.objects.create_user(username='boss_hr', email='boss@h.test', password='x', role=RoleType.HOSPITAL_ADMIN)
        self.ipd, _ = Department.objects.get_or_create(code='IPD_WARD', defaults={'name': 'Inpatient Care Wards'})
        self.hr, _ = Department.objects.get_or_create(code='HR', defaults={'name': 'Human Resources'})
        self.lab, _ = Department.objects.get_or_create(code='LAB', defaults={'name': 'Diagnostic Laboratory'})

    def person(self, email, role, *depts):
        u = self.User.objects.create_user(username=email.split('@')[0], email=email, password='x', role=role)
        for d in depts:
            self.A.objects.create(user=u, department=d, assigned_by=self.boss)
        return u

    def home(self, u):
        from apps.accounts.serializers import UserSerializer
        return UserSerializer(u).data['homeRoute']

    def test_email_containing_hr_or_ipd_decides_nothing(self):
        self.assertEqual(self.home(self.person('hr.someone@h.test', self.RoleType.NURSE)), '/nurse')
        self.assertEqual(self.home(self.person('ipd.cashier@h.test', self.RoleType.CASHIER)), '/billing')

    def test_assignment_routes_any_role_into_its_department(self):
        self.assertEqual(self.home(self.person('n1@h.test', self.RoleType.NURSE, self.ipd)), '/ipd')
        self.assertEqual(self.home(self.person('c1@h.test', self.RoleType.CASHIER, self.ipd)), '/ipd')
        self.assertEqual(self.home(self.person('p1@h.test', self.RoleType.PHARMACIST, self.ipd)), '/pharmacy?tab=ipd-requests')
        self.assertEqual(self.home(self.person('da1@h.test', self.RoleType.DEPARTMENT_ADMIN, self.hr)), '/hr')
        self.assertEqual(self.home(self.person('da2@h.test', self.RoleType.DEPARTMENT_ADMIN, self.lab)), '/department/lab')

    def test_multiple_assignments_prefer_the_roles_usual_department(self):
        from apps.accounts.serializers import UserSerializer
        u = self.person('multi@h.test', self.RoleType.LAB_TECH, self.ipd, self.lab)  # IPD assigned first, Lab is the usual one
        data = UserSerializer(u).data
        self.assertEqual([w['code'] for w in data['workspaces']], ['LAB', 'IPD_WARD'])
        self.assertEqual(data['homeRoute'], '/lab/technician')

    def test_no_valid_destination_is_unauthorized_not_a_guess(self):
        self.assertEqual(self.home(self.person('lonely@h.test', self.RoleType.DEPARTMENT_ADMIN)), '/unauthorized')

    def test_login_response_carries_the_home_route(self):
        from rest_framework.test import APIClient
        self.person('n2@h.test', self.RoleType.NURSE, self.ipd)
        r = APIClient().post('/api/v1/auth/login', {'emailOrUsername': 'n2@h.test', 'password': 'x'}, format='json')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data['user']['homeRoute'], '/ipd')
        self.assertEqual(r.data['user']['departmentName'], 'Inpatient Care Wards')


@override_settings(SHOW_DEMO_LOGINS=True, DEMO_PASSWORD='Password123!')
class DemoLoginTests(TestCase):
    """Testing phase (decision 10 Nov 2026): a new login gets the shared demo password with no forced change, so the
    one-click sign-in works; every department's posted staff is sent to the login screen."""

    def setUp(self):
        self.admin = User.objects.create_user(username='dl_admin', email='dl_admin@t.com', password='x', role=RoleType.HOSPITAL_ADMIN)
        self.c = APIClient()
        self.c.force_authenticate(self.admin)

    def test_new_login_uses_the_demo_password_and_shows_on_the_login_screen(self):
        r = self.c.post('/api/v1/organization/staff', {'firstName': 'Neel', 'lastName': 'Das', 'email': 'neel@t.com', 'role': 'PHARMACIST'},
                        format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertFalse(r.data['staff']['mustChangePassword'])
        u = User.objects.get(email='neel@t.com')
        self.assertTrue(u.check_password('Password123!'))
        dept = Department.objects.create(code='DL-PH', name='Pharmacy (demo)', department_type='CLINICAL')
        from .models import StaffDepartmentAssignment
        StaffDepartmentAssignment.objects.create(user=u, department=dept, assigned_by=self.admin)
        cards = APIClient().get('/api/v1/organization/login-departments').data
        self.assertIn('neel@t.com', [p['email'] for p in cards['staff'].get('DL-PH', [])])

    @override_settings(SHOW_DEMO_LOGINS=False, DEBUG=False)
    def test_staff_lists_are_not_sent_when_demo_logins_are_off(self):
        self.assertEqual(APIClient().get('/api/v1/organization/login-departments').data['staff'], {})
