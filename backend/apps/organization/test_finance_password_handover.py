"""Security fix (Batch A Task 7, user decision 19 Dec 2026): the Hospital Admin may create, reset and approve finance and
payroll logins (Payroll Officer, CFO, Finance Controller) but never sees their temporary password; the HR Admin or a
Super Admin issues it. Without this the Hospital Admin could sign in as a Payroll Officer and reach salaries."""
from django.test import TestCase

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog

from . import staff_admin

FINANCE = (RoleType.PAYROLL_OFFICER, RoleType.CFO, RoleType.FINANCE_CONTROLLER)


class FinancePasswordHandoverTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username='t7_admin', password='x', role=RoleType.HOSPITAL_ADMIN)
        self.hr_admin = User.objects.create_user(username='t7_hra', password='x', role=RoleType.HR_ADMIN)
        self.hr_exec = User.objects.create_user(username='t7_hrx', password='x', role=RoleType.HR_EXECUTIVE)

    def _create(self, role, n):
        return staff_admin.create({'firstName': 'Fin', 'lastName': str(n), 'email': f't7_{n}@t.test', 'role': role}, self.admin)

    def test_hospital_admin_never_gets_a_finance_password(self):
        for n, role in enumerate(FINANCE):
            data, temp = self._create(role, n)
            self.assertIsNone(temp, role)
            u = User.objects.get(email=f't7_{n}@t.test')
            self.assertTrue(u.is_active)
            self.assertFalse(u.check_password(''), role)
            _data, temp2 = staff_admin.reset_password(u.id, 'Forgot', self.admin)
            self.assertIsNone(temp2, role)

    def test_hospital_admin_still_gets_a_nurse_password(self):
        _data, temp = self._create(RoleType.NURSE, 'nurse')
        self.assertTrue(temp)
        u = User.objects.get(email='t7_nurse@t.test')
        _data, temp2 = staff_admin.reset_password(u.id, 'Forgot', self.admin)
        self.assertTrue(temp2)

    def test_hr_admin_issues_the_password(self):
        from apps.hr import services
        self._create(RoleType.PAYROLL_OFFICER, 'po')
        u = User.objects.get(email='t7_po@t.test')
        temp = services.issue_finance_password(self.hr_admin, u.id)
        self.assertTrue(temp)
        u.refresh_from_db()
        self.assertTrue(u.check_password(temp))
        self.assertTrue(u.must_change_password or staff_admin.demo_logins())
        self.assertTrue(AuditLog.objects.filter(action='FINANCE_PASSWORD_ISSUED', entity_id=str(u.id)).exists())

    def test_only_hr_admin_or_super_admin_issue_and_only_for_finance_logins(self):
        from apps.hr import services
        self._create(RoleType.CFO, 'cfo')
        cfo = User.objects.get(email='t7_cfo@t.test')
        for actor in (self.admin, self.hr_exec):
            with self.assertRaises(PermissionError):
                services.issue_finance_password(actor, cfo.id)
        self._create(RoleType.NURSE, 'n2')
        nurse = User.objects.get(email='t7_n2@t.test')
        with self.assertRaises(ValueError):
            services.issue_finance_password(self.hr_admin, nurse.id)

    def test_waiting_list(self):
        from apps.hr import services
        self._create(RoleType.FINANCE_CONTROLLER, 'fc')
        self._create(RoleType.NURSE, 'n3')
        rows = services.finance_logins_waiting(self.hr_admin)
        emails = {r['email'] for r in rows}
        self.assertIn('t7_fc@t.test', emails)
        self.assertNotIn('t7_n3@t.test', emails)
        with self.assertRaises(PermissionError):
            services.finance_logins_waiting(self.admin)
