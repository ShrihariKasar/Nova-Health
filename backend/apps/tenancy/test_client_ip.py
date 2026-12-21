"""Remaining work Task 2 (D2.2, 11 Dec 2026): the client address is the real connection address; a forwarded address
is trusted only when HMS_TRUSTED_PROXIES names how many proxies stand in front of the server."""
from django.test import RequestFactory, SimpleTestCase, override_settings
from rest_framework.test import APITestCase

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.billing.models import BillingCounter, CounterHardwareRegistry, CounterShift
from apps.onboarding import signin
from core.client_ip import client_ip

rf = RequestFactory()


class ClientIpTests(SimpleTestCase):
    def test_forwarded_ignored_by_default(self):
        r = rf.get('/', REMOTE_ADDR='10.0.0.5', HTTP_X_FORWARDED_FOR='1.2.3.4')
        self.assertEqual(client_ip(r), '10.0.0.5')

    @override_settings(HMS_TRUSTED_PROXIES=1)
    def test_one_trusted_proxy_uses_last_forwarded(self):
        r = rf.get('/', REMOTE_ADDR='127.0.0.1', HTTP_X_FORWARDED_FOR='9.9.9.9, 1.2.3.4')
        self.assertEqual(client_ip(r), '1.2.3.4')

    @override_settings(HMS_TRUSTED_PROXIES=2)
    def test_more_proxies_than_addresses_uses_the_connection(self):
        """Security review: with fewer hops than proxies the leftmost hop is one the client wrote; never believe it."""
        r = rf.get('/', REMOTE_ADDR='10.0.0.7', HTTP_X_FORWARDED_FOR='1.2.3.4')
        self.assertEqual(client_ip(r), '10.0.0.7')

    def test_no_request(self):
        self.assertEqual(client_ip(None), '')


class SignInAuditIpTests(APITestCase):
    def test_signin_audit_ignores_forwarded(self):
        r = rf.post('/', REMOTE_ADDR='10.0.0.5', HTTP_X_FORWARDED_FOR='1.2.3.4')
        signin._audit('SIGNIN_TEST', None, 'x@y.z', r)
        self.assertEqual(AuditLog.objects.get(action='SIGNIN_TEST').details['ip'], '10.0.0.5')


class CounterLockTests(APITestCase):
    def setUp(self):
        self.cashier = User.objects.create_user(username='cash_ip', password='x', role=RoleType.CASHIER)
        self.counter = BillingCounter.objects.create(code='CNT-IP-01', name='Lobby', station_location='OPD_LOBBY', is_active=True)
        CounterHardwareRegistry.objects.update_or_create(counter=self.counter, defaults={'ip_address': '10.0.0.9', 'is_terminal_lock_enabled': True})
        self.client.force_authenticate(self.cashier)

    def open(self, **meta):
        return self.client.post('/api/v1/billing/shifts/open/', {'counter_code': 'CNT-IP-01', 'opening_float': 5000, 'client_ip': '10.0.0.9'},
                                format='json', **meta)

    def test_forwarded_header_does_not_unlock(self):
        r = self.open(REMOTE_ADDR='10.0.0.5', HTTP_X_FORWARDED_FOR='10.0.0.9')
        self.assertEqual(r.status_code, 403, r.content)
        self.assertFalse(CounterShift.objects.filter(counter=self.counter).exists())

    def test_body_address_does_not_unlock_from_loopback(self):
        r = self.open()   # the test client connects from 127.0.0.1 and the body claims the bound address
        self.assertEqual(r.status_code, 403, r.content)

    def test_bound_computer_opens(self):
        r = self.open(REMOTE_ADDR='10.0.0.9')
        self.assertEqual(r.status_code, 201, r.content)


class CounterLockReviewTests(APITestCase):
    """Security review (12 Dec 2026), item R5: outside development a same-machine (loopback) address never satisfies a
    counter lock (behind a local proxy every user would look like the server); a counter whose own lock is on but has
    no computer registered refuses instead of letting everyone in."""
    def setUp(self):
        self.cashier = User.objects.create_user(username='cash_r5', password='x', role=RoleType.CASHIER)
        self.counter = BillingCounter.objects.create(code='CNT-R5', name='Lobby', station_location='OPD_LOBBY', is_active=True)
        self.client.force_authenticate(self.cashier)

    def open(self, **meta):
        return self.client.post('/api/v1/billing/shifts/open/', {'counter_code': 'CNT-R5', 'opening_float': 1000}, format='json', **meta)

    def lock(self, ip):
        CounterHardwareRegistry.objects.update_or_create(counter=self.counter, defaults={'ip_address': ip, 'is_terminal_lock_enabled': True})

    def test_loopback_bound_counter_refuses_loopback_in_production(self):
        self.lock('127.0.0.1')
        self.assertEqual(self.open(REMOTE_ADDR='127.0.0.1').status_code, 403)

    @override_settings(DEBUG=True)
    def test_loopback_allowed_in_development(self):
        self.lock('127.0.0.1')
        self.assertEqual(self.open(REMOTE_ADDR='127.0.0.1').status_code, 201)

    def test_own_lock_with_no_computer_refuses(self):
        self.lock('')
        r = self.open(REMOTE_ADDR='10.0.0.5')
        self.assertEqual(r.status_code, 403, r.content)
        self.assertIn('no computer is registered', r.json()['error'])

    def test_counter_without_its_own_lock_still_opens(self):
        self.assertEqual(self.open(REMOTE_ADDR='10.0.0.5').status_code, 201)
