"""Hospital profile (17 Nov 2026): hospital code (required, locked after go-live), extra contacts, print formats,
financial year and the licence register with expiry status."""
import datetime

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.onboarding import setup
from apps.onboarding.models import HospitalSetup

URL = '/api/v1/onboarding/setup/'
HOSPITAL = {'name': 'Sunrise Hospital', 'type': 'HOSPITAL'}


@override_settings(HMS_INSTANCE='client', SHOW_DEMO_LOGINS=False)
class HospitalProfileTests(TestCase):
    def setUp(self):
        setup.create_hospital({'hospitalName': 'Sunrise Hospital', 'adminEmail': 'admin@sunrise.example', 'plan': 'CLINIC'}, via='command')
        self.c = APIClient()
        self.c.force_authenticate(User.objects.get())

    def post(self, section, data):
        return self.c.post(f'{URL}{section}/', data, format='json')

    def test_a_new_hospital_gets_a_code_and_it_can_be_changed_until_go_live(self):
        h = self.c.get(URL).json()['hospital']
        self.assertEqual((h['code'], h['codeLocked']), ('SUNRISE-01', False))
        self.assertEqual(self.post('hospital', {**HOSPITAL, 'code': 'x'}).status_code, 400)
        r = self.post('hospital', {**HOSPITAL, 'code': 'srh main', 'legalName': 'Sunrise Health Pvt Ltd', 'establishedOn': '2010-05-01'})
        self.assertEqual(r.status_code, 200)
        self.assertEqual((r.json()['hospital']['code'], r.json()['hospital']['establishedOn']), ('SRH-MAIN', '2010-05-01'))
        HospitalSetup.objects.update(live_at=timezone.now())
        r = self.post('hospital', {**HOSPITAL, 'code': 'OTHER-01'})
        self.assertEqual(r.status_code, 400)
        self.assertIn('locked', r.json()['errors']['code'])
        self.assertEqual(self.post('hospital', {**HOSPITAL, 'code': 'SRH-MAIN'}).status_code, 200)   # unchanged code is fine

    def test_future_establishment_date_is_refused(self):
        r = self.post('hospital', {**HOSPITAL, 'establishedOn': (datetime.date.today() + datetime.timedelta(days=3)).isoformat()})
        self.assertEqual(r.status_code, 400)

    def test_branding_and_operational_are_checked_and_saved_but_not_counted_in_progress(self):
        self.assertEqual(self.post('branding', {'billFormat': 'A3', 'rxFormat': 'A4', 'labFormat': 'ONE_COLUMN'}).status_code, 400)
        r = self.post('branding', {'letterhead': 'Care close to home', 'billFormat': 'thermal', 'rxFormat': 'A5', 'labFormat': 'TWO_COLUMN'})
        self.assertEqual(r.json()['branding']['billFormat'], 'THERMAL')
        self.assertEqual(self.post('operational', {'fyStartMonth': 13, 'weekStart': 'MON'}).status_code, 400)
        r = self.post('operational', {'fyStartMonth': 1, 'weekStart': 'sun'})
        self.assertEqual((r.json()['operational']['fyStartMonth'], r.json()['operational']['weekStart']), (1, 'SUN'))
        self.assertEqual(r.json()['progress']['mineDone'], 0)
        self.assertNotIn('branding', HospitalSetup.objects.get().confirmed)

    def test_the_licence_register_reports_expiry(self):
        today = datetime.date.today()
        rows = [{'name': 'Fire NOC', 'number': 'F-1', 'validTill': (today - datetime.timedelta(days=1)).isoformat()},
                {'name': 'Biomedical waste', 'validTill': (today + datetime.timedelta(days=10)).isoformat()},
                {'name': 'Pharmacy licence', 'validTill': (today + datetime.timedelta(days=200)).isoformat()},
                {'name': 'PCB consent'}]
        r = self.post('licences', {'licences': rows})
        self.assertEqual([x['status'] for x in r.json()['licences']], ['EXPIRED', 'EXPIRING', 'VALID', 'NO_DATE'])
        self.assertEqual(self.post('licences', {'licences': [{'name': 'x'}]}).status_code, 400)
        self.assertEqual(len(self.post('licences', {'licences': []}).json()['licences']), 0)

    def test_extra_contacts_are_optional_but_checked(self):
        base = {'address': '12 MG Road', 'city': 'Pune', 'state': 'Maharashtra', 'phone': '02012345678', 'email': 'hi@sunrise.example'}
        self.assertEqual(self.post('contact', {**base, 'billingEmail': 'nope'}).status_code, 400)
        r = self.post('contact', {**base, 'ambulancePhone': '108 108 1080', 'billingEmail': 'Bills@Sunrise.example'})
        self.assertEqual((r.status_code, r.json()['contact']['billingEmail']), (200, 'bills@sunrise.example'))
