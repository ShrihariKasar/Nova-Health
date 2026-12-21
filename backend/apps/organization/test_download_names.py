"""Remaining work Task 1 (D2.1, 11 Dec 2026): download file names are made safe in the Content-Disposition header."""
import re
from pathlib import Path

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import RoleType
from apps.documents.models import StoredFile
from apps.opd.test_records import DOCS, MEDIA, PDF, doc, mk
from apps.patients.models import Patient
from core.http_files import content_disposition


def assert_one_safe_line(test, header):
    test.assertNotIn('\r', header)
    test.assertNotIn('\n', header)
    m = re.search(r'filename="([^"]*)"', header)
    test.assertIsNotNone(m, header)
    test.assertEqual(header.count('"'), 2, header)   # only the two quotes around the plain name


class ContentDispositionTests(SimpleTestCase):
    def test_plain_name(self):
        self.assertEqual(content_disposition('a.csv'), 'attachment; filename="a.csv"')

    def test_quotes_and_breaks_removed(self):
        h = content_disposition('x"\r\ny.pdf')
        assert_one_safe_line(self, h)
        self.assertTrue(h.startswith('attachment; filename="'))

    def test_non_ascii_gets_utf8_form(self):
        h = content_disposition('रिपोर्ट.pdf')
        assert_one_safe_line(self, h)
        self.assertIn("filename*=UTF-8''", h)
        self.assertIn('%E0%A4', h)

    def test_inline(self):
        self.assertTrue(content_disposition('a.pdf', inline=True).startswith('inline; filename="a.pdf"'))

    def test_empty_name(self):
        self.assertEqual(content_disposition(''), 'attachment; filename="download"')

    def test_no_view_builds_the_header_by_hand(self):
        apps = Path(__file__).resolve().parents[1]
        hand_made = [str(p.relative_to(apps)) for p in apps.rglob('*.py')
                     if 'test' not in p.name and re.search(r"Content-Disposition'\]\s*=\s*f?'", p.read_text(encoding='utf-8'))]
        self.assertEqual(hand_made, [])


@override_settings(MEDIA_ROOT=MEDIA)
class DocumentDownloadHeaderTests(TestCase):
    def test_document_download_header(self):
        asst, doctor = mk('smita', RoleType.DOCTOR_ASSISTANT), mk('raj', RoleType.DOCTOR)
        Patient.objects.create(uhid='U-D1', first_name='Nana', last_name='S', date_of_birth='1990-05-06', gender='FEMALE', phone_number='1')
        c = APIClient()
        c.force_authenticate(asst)
        r = c.post(DOCS, {**doc(), 'file': SimpleUploadedFile('cbc.pdf', PDF, content_type='application/pdf')}, format='multipart')
        self.assertEqual(r.status_code, 201, r.content)
        file_id = r.json()['file']['id']
        # a stored name a browser cannot send in a test upload (quote, line break, header break-out)
        StoredFile.objects.filter(id=file_id).update(original_name='a"b\r\nSet-Cookie: x=1; name=x.pdf')
        c.force_authenticate(doctor)
        body = c.get(f"/api/v1/files/{file_id}/content/")
        self.assertEqual(body.status_code, 200)
        h = body['Content-Disposition']
        self.assertTrue(h.startswith('inline; filename="'), h)
        assert_one_safe_line(self, h)
