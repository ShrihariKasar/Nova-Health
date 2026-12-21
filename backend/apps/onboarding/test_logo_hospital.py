"""The hospital logo on a server shared by many hospitals (18 Dec 2026). The browser loads the logo as a plain image
(<img src>), which carries neither the X-Hospital header nor a sign-in, so the logo address names its hospital
(?hospital=CODE) and the logo endpoint serves that hospital's logo. Before, such a request reached no hospital and the
endpoint failed (500), so a saved logo never showed and looked unsaved."""
import shutil
import tempfile
from pathlib import Path

from django.db import DEFAULT_DB_ALIAS
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.tenancy.db import REGISTRY, close_hospital_connections, use_hospital
from apps.tenancy.models import Hospital, HospitalStatus
from apps.tenancy.tests import template_db

URL = '/api/v1/onboarding/logo/'
PNG_A = b'\x89PNG\r\n\x1a\nAAAA'
PNG_B = b'\x89PNG\r\n\x1a\nBBBB'


class HospitalLogoTests(TestCase):
    databases = {DEFAULT_DB_ALIAS, REGISTRY}

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        from apps.tenancy.provision import _copy
        cls.dir = tempfile.mkdtemp(prefix='hms-logo-')
        cls.override = override_settings(HMS_HOSPITALS_DIR=cls.dir, HMS_MULTI_HOSPITAL=True, HMS_INSTANCE='client')
        cls.override.enable()
        cls.a = Hospital(code='AAA-01', name='Hospital A', db_name='aaa-01.sqlite3')
        cls.b = Hospital(code='BBB-01', name='Hospital B', db_name='bbb-01.sqlite3')
        for h in (cls.a, cls.b):
            _copy(template_db(), Path(cls.dir) / h.db_name)

    @classmethod
    def tearDownClass(cls):
        close_hospital_connections()
        cls.override.disable()
        shutil.rmtree(cls.dir, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        from apps.onboarding.models import HospitalSetup
        from apps.organization.models import HospitalProfile
        self.hospitals = {}
        for h, png in ((self.a, PNG_A), (self.b, PNG_B)):
            self.hospitals[h.code] = Hospital.objects.create(code=h.code, name=h.name, db_name=h.db_name)
            with use_hospital(self.hospitals[h.code]):
                HospitalSetup.objects.all().delete()
                HospitalProfile.objects.all().delete()
                p = HospitalProfile.objects.create(name=h.name)
                HospitalSetup.objects.create(profile=p, plan='STANDARD', logo=png, logo_type='image/png')

    def tearDown(self):
        from apps.onboarding.models import HospitalSetup
        from apps.organization.models import HospitalProfile
        for h in self.hospitals.values():
            with use_hospital(h):
                HospitalSetup.objects.all().delete()
                HospitalProfile.objects.all().delete()

    def test_each_hospital_serves_its_own_logo_to_a_plain_image_request(self):
        c = APIClient()   # no X-Hospital header, no sign-in: what an <img> sends
        a, b = c.get(URL, {'hospital': 'AAA-01'}), c.get(URL, {'hospital': 'bbb-01'})
        self.assertEqual((a.status_code, a['Content-Type'], a.content), (200, 'image/png', PNG_A))
        self.assertEqual((b.status_code, b.content), (200, PNG_B))

    def test_the_header_still_works(self):
        r = APIClient().get(URL, HTTP_X_HOSPITAL='BBB-01')
        self.assertEqual((r.status_code, r.content), (200, PNG_B))

    def test_no_unknown_or_inactive_hospital_is_a_plain_not_found(self):
        c = APIClient()
        self.assertEqual(c.get(URL).status_code, 404)                       # was a 500
        self.assertEqual(c.get(URL, {'hospital': 'NOPE-01'}).status_code, 404)
        Hospital.objects.filter(code='AAA-01').update(status=HospitalStatus.SUSPENDED)
        self.assertEqual(c.get(URL, {'hospital': 'AAA-01'}).status_code, 404)

    def test_the_logo_address_names_its_hospital(self):
        info = APIClient().get('/api/v1/onboarding/instance/', HTTP_X_HOSPITAL='AAA-01').json()
        self.assertIn('/api/v1/onboarding/logo/?', info['hospital']['logoUrl'])
        self.assertIn('hospital=AAA-01', info['hospital']['logoUrl'])
