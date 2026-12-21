"""Security fix AUD-17: payroll and grant-management rights stay out of the Hospital Admin's reach (decision 3 Nov 2026:
the Hospital Admin has no payroll or salary access; payroll goes through Accounts approval)."""
from django.test import TestCase

from apps.accounts.models import RoleType, User

from . import access, services


class PayrollGrantTests(TestCase):
    def setUp(self):
        self.ha = User.objects.create_user(username='aud17_ha', password='x', role=RoleType.HOSPITAL_ADMIN)
        self.other = User.objects.create_user(username='aud17_other', password='x', role=RoleType.RECEPTIONIST)
        self.hr_admin = User.objects.create_user(username='aud17_hra', password='x', role=RoleType.HR_ADMIN)
        self.payroll = User.objects.create_user(username='aud17_pay', password='x', role=RoleType.PAYROLL_OFFICER)
        self.super = User.objects.create_user(username='aud17_super', password='x', role=RoleType.SUPER_ADMIN)
        # the interim set-up, as the hr_interim command does it
        services.grant(self.super, self.ha.id, access.INTERIM_DEFAULT, 'Interim HR Admin', interim=True, bootstrap=True)

    def test_interim_set_up_still_works(self):
        self.assertTrue(access.holds(self.ha, 'hr.manage_grants'))

    def test_grant_rights_cannot_be_handed_on_by_interim_admin(self):
        with self.assertRaises(PermissionError):
            services.grant(self.ha, self.other.id, ['hr.manage_grants'], 'Helper')
        self.assertFalse(access.holds(self.other, 'hr.manage_grants'))

    def test_payroll_rights_cannot_be_granted_by_interim_admin(self):
        for cap in ('hr.run_payroll', 'hr.approve_payroll'):
            with self.assertRaises(PermissionError):
                services.grant(self.ha, self.other.id, [cap], 'Helper')

    def test_payroll_never_granted_to_hospital_admin(self):
        for actor in (self.hr_admin, self.super):
            for cap in sorted(access.PAYROLL_CAPS):
                with self.assertRaisesMessage(PermissionError, 'The Hospital Admin has no payroll or salary access (hospital decision).'):
                    services.grant(actor, self.ha.id, [cap], 'Back door')
        self.assertFalse(access.capabilities_of(self.ha) & access.PAYROLL_CAPS)

    def test_hr_admin_still_grants_payroll_to_payroll_officer(self):
        services.grant(self.hr_admin, self.payroll.id, ['hr.run_payroll'], 'Runs payroll')
        self.assertTrue(access.holds(self.payroll, 'hr.run_payroll'))
