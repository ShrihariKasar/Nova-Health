"""remove_hospital (14 Dec 2026): a test hospital is removed whole (its database file, its sign-in names, its sign-up
request), only after a preview and a typed confirmation, with a backup first. Protected and demo hospitals are refused.
Every hospital here is a throwaway in a temp folder; no real hospital file is touched."""
import shutil
import sqlite3
import tempfile
from io import StringIO
from pathlib import Path

from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import DEFAULT_DB_ALIAS
from django.test import TestCase, override_settings

from .db import REGISTRY, close_hospital_connections
from .models import Hospital, HospitalRequest, LoginName


def make_file(path):
    c = sqlite3.connect(str(path))
    c.execute('CREATE TABLE probe (v TEXT)')
    c.execute("INSERT INTO probe VALUES ('x')")
    c.commit()
    c.close()


class RemoveHospitalTests(TestCase):
    databases = {DEFAULT_DB_ALIAS, REGISTRY}

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix='hms-remove-'))
        self.backups = self.dir / 'backups'
        self.override = override_settings(HMS_HOSPITALS_DIR=str(self.dir))
        self.override.enable()
        self.test = Hospital.objects.create(code='TEST-01', name='Test Hospital', db_name='test-01.sqlite3')
        self.keep = Hospital.objects.create(code='KEEP-01', name='Keep Hospital', db_name='keep-01.sqlite3')
        for h in (self.test, self.keep):
            make_file(self.dir / h.db_name)
            LoginName.objects.create(hospital=h, user_id='u1', kind='EMAIL', name=f'admin@{h.code.lower()}.test')
        (self.dir / 'test-01.sqlite3-wal').write_bytes(b'')
        HospitalRequest.objects.create(hospital_name='Test Hospital', city='Pune', contact_name='T', email='admin@test-01.test',
                                       phone='1', status='APPROVED', hospital_code='TEST-01')

    def tearDown(self):
        close_hospital_connections()
        self.override.disable()
        shutil.rmtree(self.dir, ignore_errors=True)

    def run_cmd(self, *args):
        out = StringIO()
        call_command('remove_hospital', *args, '--backup-dir', str(self.backups), stdout=out)
        return out.getvalue()

    def test_preview_shows_what_would_go_and_changes_nothing(self):
        out = self.run_cmd('TEST-01')
        for text in ('TEST-01', 'Test Hospital', 'test-01.sqlite3', '1 sign-in name', '1 sign-up request', 'Nothing was deleted'):
            self.assertIn(text, out)
        self.assertTrue(Hospital.objects.filter(code='TEST-01').exists())
        self.assertTrue((self.dir / 'test-01.sqlite3').exists())
        self.assertFalse(self.backups.exists())

    def test_a_wrong_confirmation_changes_nothing(self):
        with self.assertRaisesMessage(CommandError, 'type the same code'):
            self.run_cmd('TEST-01', '--confirm', 'KEEP-01')
        self.assertTrue(Hospital.objects.filter(code='TEST-01').exists())
        self.assertTrue((self.dir / 'test-01.sqlite3').exists())

    def test_confirmed_removal_backs_up_then_removes_only_that_hospital(self):
        out = self.run_cmd('TEST-01', '--confirm', 'TEST-01')
        self.assertIn('removed', out)
        self.assertFalse(Hospital.objects.filter(code='TEST-01').exists())
        self.assertFalse(LoginName.objects.filter(name='admin@test-01.test').exists())
        self.assertFalse(HospitalRequest.objects.filter(hospital_code='TEST-01').exists())
        self.assertFalse((self.dir / 'test-01.sqlite3').exists())
        self.assertFalse((self.dir / 'test-01.sqlite3-wal').exists())
        backup = next(self.backups.glob('test-01-*.sqlite3'))          # the hospital, readable
        c = sqlite3.connect(str(backup))
        self.assertEqual(c.execute('SELECT v FROM probe').fetchall(), [('x',)])
        c.close()
        self.assertTrue(any(self.backups.glob('registry-before-TEST-01-*.sqlite3')))
        self.assertIn('TEST-01', (self.backups / 'removed-hospitals.log').read_text(encoding='utf-8'))
        # the other hospital is untouched
        self.assertTrue(Hospital.objects.filter(code='KEEP-01').exists())
        self.assertTrue(LoginName.objects.filter(name='admin@keep-01.test').exists())
        self.assertTrue((self.dir / 'keep-01.sqlite3').exists())

    def test_protected_and_demo_hospitals_are_refused(self):
        Hospital.objects.create(code='SAIYADRI-01', name='Saiyadri Hospital', db_name='saiyadri-01.sqlite3')
        Hospital.objects.create(code='DEMO-01', name='Demo', db_name='demo-01.sqlite3', demo_data=True)
        for code in ('SAIYADRI-01', 'DEMO-01'):
            with self.assertRaisesMessage(CommandError, 'is protected'):
                self.run_cmd(code, '--confirm', code)
            self.assertTrue(Hospital.objects.filter(code=code).exists())

    def test_an_unknown_code_is_refused(self):
        with self.assertRaisesMessage(CommandError, 'No hospital NOPE-01'):
            self.run_cmd('NOPE-01')
