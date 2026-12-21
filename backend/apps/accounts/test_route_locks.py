"""Security item 1: every API route needs a sign-in unless it is on the public list below.

The default permission is "signed in", so a view that forgets its lock is closed, not open. A view that says AllowAny on
purpose must be named here; a new open view fails this test until someone decides it is meant to be public.
"""
from django.conf import settings
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.permissions import AllowAny
from rest_framework.test import APITestCase

PUBLIC_VIEWS = frozenset({
    'apps.accounts.views.LoginView',                         # sign-in
    'apps.organization.clinic_views.LoginDepartmentsView',   # department list on the sign-in page
    'apps.onboarding.views.AccessRequestView',               # "request access" form before sign-in
    'apps.onboarding.views.HospitalView',                    # hospital name before sign-in
    'apps.onboarding.views.InstanceView',                    # which kind of server this is
    'apps.onboarding.views.LogoView',                        # hospital logo before sign-in
    'apps.onboarding.views.OptionsView',                     # choices on the registration form
    'apps.onboarding.views.RegisterView',                    # new-hospital registration
    'apps.onboarding.views.RequestsView',                    # owner screen (owner key checked inside)
    'apps.onboarding.views.RequestDecideView',               # owner screen (owner key checked inside)
})


def api_view_classes():
    found = set()

    def walk(patterns, prefix=''):
        for p in patterns:
            if isinstance(p, URLResolver):
                walk(p.url_patterns, prefix + str(p.pattern))
            elif isinstance(p, URLPattern):
                cls = getattr(p.callback, 'cls', None)
                if cls is not None and 'api/' in prefix + str(p.pattern):
                    found.add(cls)

    walk(get_resolver().url_patterns)
    return found


def dotted(cls):
    return f'{cls.__module__}.{cls.__name__}'


class RouteLockTests(APITestCase):
    def test_default_permission_is_signed_in(self):
        self.assertEqual(tuple(settings.REST_FRAMEWORK['DEFAULT_PERMISSION_CLASSES']),
                         ('rest_framework.permissions.IsAuthenticated',))

    def test_only_listed_views_are_public(self):
        open_views = sorted(dotted(c) for c in api_view_classes()
                            if AllowAny in (getattr(c, 'permission_classes', None) or ()))
        offenders = [name for name in open_views if name not in PUBLIC_VIEWS]
        self.assertEqual(offenders, [], 'These views are open to anyone but are not on the public list: ' + ', '.join(offenders))

    def test_public_list_has_no_stale_names(self):
        names = {dotted(c) for c in api_view_classes()}
        self.assertEqual(sorted(PUBLIC_VIEWS - names), [])

    def test_lab_orders_refuse_anonymous(self):
        # lab orders choose their lock in get_permissions(), so the class scan above cannot see it
        self.assertEqual(self.client.get('/api/v1/lab/orders').status_code, 401)
