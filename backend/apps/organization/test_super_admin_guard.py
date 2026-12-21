"""Security fix AUD-19: only a Super Admin resets, edits or switches off a Super Admin login."""
from django.test import TestCase

from apps.accounts.models import RoleType, User

from .staff_admin import StaffError, reset_password, set_active, update

MESSAGE = 'Only a Super Admin can change a Super Admin.'


class SuperAdminGuardTests(TestCase):
    def setUp(self):
        self.super = User.objects.create_user(username='aud19_super', email='aud19_super@t.test', password='Super-old-1',
                                              role=RoleType.SUPER_ADMIN)
        self.super2 = User.objects.create_user(username='aud19_super2', password='x', role=RoleType.SUPER_ADMIN)
        self.admin = User.objects.create_user(username='aud19_admin', password='x', role=RoleType.HOSPITAL_ADMIN)
        self.admin2 = User.objects.create_user(username='aud19_admin2', password='x', role=RoleType.HOSPITAL_ADMIN)
        self.nurse = User.objects.create_user(username='aud19_nurse', password='Nurse-old-1', role=RoleType.NURSE)

    def assert_refused(self, call):
        with self.assertRaises(StaffError) as ctx:
            call()
        self.assertEqual(ctx.exception.status, 403)
        self.assertIn(MESSAGE, str(ctx.exception.message if hasattr(ctx.exception, 'message') else ctx.exception))

    def test_hospital_admin_cannot_reset_super_admin(self):
        self.assert_refused(lambda: reset_password(self.super.id, 'Forgot', self.admin))
        self.super.refresh_from_db()
        self.assertTrue(self.super.check_password('Super-old-1'))

    def test_hospital_admin_cannot_change_super_admin_email_or_switch_off(self):
        self.assert_refused(lambda: update(self.super.id, {'email': 'taken-over@t.test'}, self.admin))
        self.assert_refused(lambda: set_active(self.super.id, False, 'Left', self.admin))
        self.super.refresh_from_db()
        self.assertEqual(self.super.email, 'aud19_super@t.test')
        self.assertTrue(self.super.is_active)

    def test_hospital_admin_still_resets_staff(self):
        _data, temp = reset_password(self.nurse.id, 'Forgot', self.admin)
        self.assertTrue(temp)
        self.nurse.refresh_from_db()
        self.assertTrue(self.nurse.check_password(temp))

    def test_super_admin_may_reset_super_admin(self):
        _data, temp = reset_password(self.super.id, 'Forgot', self.super2)
        self.assertTrue(temp)


class StaffEditTransactionTests(TestCase):
    """Final review (Batch A): the guard was inserted under update()'s @transaction.atomic, so update() lost its
    transaction; on Postgres its select_for_update then fails for every Staff-screen edit. Inside a test, a function that
    has its own transaction opens one more savepoint than the test around it; this checks the save in update() sees it."""

    def test_update_runs_in_its_own_transaction(self):
        from unittest import mock
        from django.db import connection
        admin = User.objects.create_user(username='aud19_tx_admin', password='x', role=RoleType.HOSPITAL_ADMIN)
        nurse = User.objects.create_user(username='aud19_tx_nurse', password='x', role=RoleType.NURSE)
        outside = len(connection.savepoint_ids)
        seen = []
        real_save = User.save

        def spy(self, *a, **kw):
            seen.append(len(connection.savepoint_ids))
            return real_save(self, *a, **kw)

        with mock.patch.object(User, 'save', spy):
            update(nurse.id, {'firstName': 'Renamed'}, admin)
        self.assertTrue(seen and all(depth > outside for depth in seen), (outside, seen))
