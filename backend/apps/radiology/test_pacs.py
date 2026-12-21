"""Radiology phase 8 (optional PACS): off by default; when configured, the study is found by accession number, the
viewer link is returned and the opening is audited; an unreachable PACS never breaks the screen. No PACS is needed to
run these tests (the PACS answer is simulated)."""
from unittest import mock

from django.test import override_settings
from rest_framework.test import APITestCase

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.patients.models import Patient
from . import pacs
from .models import RadiologyOrder, Study

STUDY = [{'ID': 'abc-123', 'MainDicomTags': {'StudyInstanceUID': '1.2.840.1', 'StudyDate': '20261029', 'StudyDescription': 'CT HEAD'},
          'Series': ['s1', 's2']}]


class PacsTests(APITestCase):
    def setUp(self):
        self.rad = User.objects.create_user(username='rad', email='rad@h.test', password='x', role=RoleType.RADIOLOGIST)
        self.doc = User.objects.create_user(username='doc', email='doc@h.test', password='x', role=RoleType.DOCTOR)
        p = Patient.objects.create(uhid='NH-PX-1', first_name='Ravi', last_name='K', date_of_birth='1980-01-01', gender='MALE', phone_number='1')
        st = Study.objects.create(code='CT-HEAD', name='CT head', modality_id='CT', price=1)
        self.o = RadiologyOrder.objects.create(accession_number='RAD-PX-1', patient=p, study=st, source='OPD', ordered_by=self.rad, status='SCANNED')
        self.url = f'/api/v1/radiology/orders/{self.o.id}/images/'

    def get(self, who=None):
        self.client.force_authenticate(who or self.rad)
        return self.client.get(self.url)

    @override_settings(PACS_URL='')
    def test_off_by_default(self):
        self.assertEqual(self.get().data, {'enabled': False})
        self.client.force_authenticate(self.rad)
        self.assertEqual(self.client.get('/api/v1/radiology/pacs/status/').data, {'enabled': False})

    @override_settings(PACS_URL='http://pacs.test:8042', PACS_VIEWER_URL='')
    def test_found_by_accession_with_viewer_link_and_audited(self):
        with mock.patch.object(pacs, '_request', return_value=STUDY) as req:
            d = self.get().data
        self.assertEqual(req.call_args[0][1]['Query'], {'AccessionNumber': 'RAD-PX-1'})
        self.assertEqual((d['found'], d['study']['series'], d['viewerUrl']),
                         (True, 2, 'http://pacs.test:8042/stone-webviewer/index.html?study=1.2.840.1'))
        self.assertTrue(AuditLog.objects.filter(action='RADIOLOGY_PACS_OPENED', entity_id=str(self.o.id)).exists())
        self.assertEqual(self.get(self.doc).status_code, 403)

    @override_settings(PACS_URL='http://pacs.test:8042')
    def test_not_found_and_unreachable_never_break_the_screen(self):
        with mock.patch.object(pacs, '_request', return_value=[]):
            self.assertEqual(self.get().data, {'enabled': True, 'reachable': True, 'found': False})
        import urllib.error
        with mock.patch.object(pacs, '_request', side_effect=urllib.error.URLError('refused')):
            d = self.get().data
        self.assertEqual((d['enabled'], d['reachable']), (True, False))
        with mock.patch.object(pacs, '_request', return_value=STUDY + STUDY):
            self.assertIsNotNone(self.get().data['warning'])                 # two studies share the accession number
