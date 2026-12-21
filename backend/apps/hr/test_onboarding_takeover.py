"""Security fix AUD-01: HR completes onboarding for new hires only, and never revives or switches off an admin login."""
import datetime

from django.test import TestCase

from apps.accounts.models import RoleType, User

from . import services
from .models import ExitStatus, OnboardingStatus, Source, WorkerExitRecord, WorkerRecord


class OnboardingTakeoverTests(TestCase):
    def setUp(self):
        self.hr_exec = User.objects.create_user(username='aud01_hrx', password='x', role=RoleType.HR_EXECUTIVE)
        self.hr_admin = User.objects.create_user(username='aud01_hra', password='x', role=RoleType.HR_ADMIN)

    def _worker(self, code, user, status):
        return WorkerRecord.objects.create(worker_code=code, full_name=code, source=Source.HR_CREATED, user=user,
                                           onboarding_status=status)

    def _login(self, name, role, active=False):
        return User.objects.create_user(username=name, password='old-pass-1', role=role, is_active=active)

    def test_complete_needs_onboarding_in_progress(self):
        for status in (OnboardingStatus.COMPLETED, OnboardingStatus.NOT_APPLICABLE):
            u = self._login(f'aud01_done_{status}', RoleType.RECEPTIONIST)
            w = self._worker(f'W-{status}', u, status)
            with self.assertRaisesMessage(ValueError, 'Onboarding has not been started for this person.'):
                services.complete_onboarding(self.hr_exec, w.id)
            u.refresh_from_db()
            self.assertFalse(u.is_active)

    def test_never_revives_a_protected_login(self):
        for role in (RoleType.HOSPITAL_ADMIN, RoleType.CFO, RoleType.SUPER_ADMIN, RoleType.FINANCE_CONTROLLER):
            u = self._login(f'aud01_{role.lower()}', role)
            w = self._worker(f'W-{role}', u, OnboardingStatus.PENDING)
            with self.assertRaisesMessage(PermissionError, 'switch it back on and reset the password on the Staff screen'):
                services.complete_onboarding(self.hr_exec, w.id)
            u.refresh_from_db()
            self.assertFalse(u.is_active, role)
            self.assertTrue(u.check_password('old-pass-1'), role)

    def test_new_hire_still_activated(self):
        u = self._login('aud01_newhire', RoleType.RECEPTIONIST)
        w = self._worker('W-NEW', u, OnboardingStatus.IN_PROGRESS)
        _w, temp = services.complete_onboarding(self.hr_exec, w.id)
        u.refresh_from_db()
        self.assertTrue(u.is_active)
        self.assertTrue(temp)

    def test_exit_never_switches_off_an_admin(self):
        admin = self._login('aud01_admin_exit', RoleType.HOSPITAL_ADMIN, active=True)
        w = self._worker('W-ADMIN-EXIT', admin, OnboardingStatus.COMPLETED)
        today = datetime.date.today()
        ex = WorkerExitRecord.objects.create(worker=w, initiated_by=self.hr_admin, resignation_date=today,
                                             proposed_last_working_day=today, status=ExitStatus.CLEARANCE_COMPLETED)
        with self.assertRaisesMessage(PermissionError, "A Hospital Admin's login is switched off by another Hospital Admin"):
            services.revoke_and_close_exit(self.hr_admin, ex.id)
        admin.refresh_from_db()
        self.assertTrue(admin.is_active)

    def test_never_revives_a_login_that_has_been_used(self):
        # final review (Batch A): HR can set "onboarding started" itself, so the status alone is not proof that
        # onboarding switched the login off; a new hire's login has never signed in
        from django.utils import timezone
        u = self._login('aud01_used_nurse', RoleType.NURSE)
        User.objects.filter(id=u.id).update(last_login=timezone.now())
        w = self._worker('W-USED', u, OnboardingStatus.IN_PROGRESS)
        with self.assertRaisesMessage(PermissionError, 'switch it back on and reset the password on the Staff screen'):
            services.complete_onboarding(self.hr_exec, w.id)
        u.refresh_from_db()
        self.assertFalse(u.is_active)
        self.assertTrue(u.check_password('old-pass-1'))

    def test_payroll_officer_password_only_to_hr_admin(self):
        # Batch A Task 7: a finance login's password goes to the HR Admin to hand over, not to an HR Executive
        u = self._login('t7_new_po', RoleType.PAYROLL_OFFICER)
        w = self._worker('W-PO', u, OnboardingStatus.IN_PROGRESS)
        _w, temp = services.complete_onboarding(self.hr_exec, w.id)
        self.assertIsNone(temp)
        u.refresh_from_db()
        self.assertTrue(u.is_active)
        temp = services.issue_finance_password(self.hr_admin, u.id)
        self.assertTrue(temp)
