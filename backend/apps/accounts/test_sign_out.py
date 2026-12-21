"""Security item 1, task 3: signing out (or a password change/reset) ends the session on every device; 12-hour sign-in."""
from django.test import override_settings
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from apps.audit.models import AuditLog

from .models import RoleType, User

PASSWORD = 'Ward-Round-2026!'


@override_settings(HMS_MULTI_HOSPITAL=False)   # one hospital's own sign-in (the shared sign-in is tested in apps.tenancy)
class SignOutTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='so_nurse', email='so_nurse@example.org', password=PASSWORD,
                                             role=RoleType.NURSE)

    def sign_in(self, password=PASSWORD):
        r = self.client.post('/api/v1/auth/login', {'emailOrUsername': 'so_nurse', 'password': password}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        return r.json()['accessToken']

    def me(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
        r = self.client.get('/api/v1/auth/me')
        self.client.credentials()
        return r

    def sign_out(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
        r = self.client.post('/api/v1/auth/logout')
        self.client.credentials()
        return r

    def test_sign_out_revokes_token(self):
        token = self.sign_in()
        self.assertEqual(self.me(token).status_code, 200)
        self.assertEqual(self.sign_out(token).status_code, 204)
        r = self.me(token)
        self.assertEqual(r.status_code, 401)
        self.assertEqual(r.json().get('code'), 'signed_out')

    def test_new_login_after_sign_out_works(self):
        self.sign_out(self.sign_in())
        self.assertEqual(self.me(self.sign_in()).status_code, 200)

    def test_logout_needs_sign_in(self):
        self.assertEqual(self.client.post('/api/v1/auth/logout').status_code, 401)

    def test_change_password_returns_working_token(self):
        old = self.sign_in()
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {old}')
        r = self.client.post('/api/v1/auth/change-password',
                             {'currentPassword': PASSWORD, 'newPassword': 'Night-Shift-2027!'}, format='json')
        self.client.credentials()
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self.me(old).status_code, 401)
        self.assertEqual(self.me(r.json()['accessToken']).status_code, 200)

    def test_admin_reset_signs_user_out(self):
        token = self.sign_in()
        admin = User.objects.create_user(username='so_admin', password=PASSWORD, role=RoleType.HOSPITAL_ADMIN)
        from apps.organization.staff_admin import reset_password
        reset_password(self.user.id, 'Forgot the password', admin)
        self.assertEqual(self.me(token).status_code, 401)

    def test_token_lasts_12_hours(self):
        t = AccessToken(self.sign_in())
        self.assertEqual(t['exp'] - t['iat'], 43200)

    def test_sign_out_is_audited(self):
        self.sign_out(self.sign_in())
        self.assertTrue(AuditLog.objects.filter(action='SIGNED_OUT', entity_id=str(self.user.id)).exists())


class IssuedBeforeTests(APITestCase):
    """Tokens from before this change have no exact issue time: whole seconds, same second counts as before."""

    def test_exact_time_decides_when_present(self):
        from .authentication import issued_before
        self.assertTrue(issued_before({'issued': 100.25, 'iat': 100}, 100.5))
        self.assertFalse(issued_before({'issued': 100.75, 'iat': 100}, 100.5))

    def test_old_tokens_use_whole_seconds(self):
        from .authentication import issued_before
        self.assertTrue(issued_before({'iat': 100}, 100.9))    # same second as the sign-out: refused
        self.assertTrue(issued_before({'iat': 99}, 100.0))
        self.assertFalse(issued_before({'iat': 101}, 100.9))   # a later second: still works
