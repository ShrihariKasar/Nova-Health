"""Radiology phase 1: role access (API), duplicates refused, expiry warns (never blocks), Billing owns the price after
creation, every change audited, files private, never overwritten and checked for their real type."""
import datetime
import shutil
import tempfile
from decimal import Decimal

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.billing.models import TariffMaster
from apps.documents.models import StoredFile
from apps.organization import access
from apps.organization.models import StaffCredential
from .models import Machine, Modality

PDF = b'%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'
MEDIA = tempfile.mkdtemp()


def user(email, role, **kw):
    return User.objects.create_user(username=email.split('@')[0], email=email, password='x', role=role, **kw)


@override_settings(MEDIA_ROOT=MEDIA)
class RadiologyPhase1Tests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        self.hadmin = user('admin@h.test', RoleType.HOSPITAL_ADMIN)
        self.radadmin = user('radiology.admin@h.test', RoleType.DEPARTMENT_ADMIN)
        access.assign(self.radadmin, 'RADIOLOGY', self.hadmin)
        self.labadmin = user('lab.admin@h.test', RoleType.DEPARTMENT_ADMIN)   # a Department Admin of another department
        self.radiologist = user('rad@h.test', RoleType.RADIOLOGIST)
        self.radiographer = user('tech@h.test', RoleType.RADIOGRAPHER)
        self.desk = user('desk@h.test', RoleType.RADIOLOGY_FRONT_DESK)
        self.doctor = user('doc@h.test', RoleType.DOCTOR)

    def as_(self, u):
        self.client.force_authenticate(u)
        return self.client

    def study(self, **kw):
        d = {'code': 'CT-HEAD-P', 'name': 'CT Head (plain)', 'modality': 'CT', 'price': '2500', 'durationMinutes': 15, 'tatHours': 6, **kw}
        return self.as_(self.radadmin).post('/api/v1/radiology/admin/studies/', d, format='json')

    def machine(self, **kw):
        d = {'code': 'CT-01', 'name': 'CT 64-slice', 'modality': 'CT', 'serialNo': 'SN-1', **kw}
        return self.as_(self.radadmin).post('/api/v1/radiology/admin/machines/', d, format='json')

    def test_modalities_and_department_are_in_place(self):
        self.assertEqual(sorted(Modality.objects.values_list('code', flat=True)), ['CT', 'MR', 'US', 'XR'])
        self.assertTrue(Modality.objects.get(code='US').pndt)

    def test_role_access(self):
        url = '/api/v1/radiology/admin/state/'
        for u in (self.radadmin, self.radiologist, self.radiographer, self.desk, self.hadmin):
            self.assertEqual(self.as_(u).get(url).status_code, 200, u.email)
        for u in (self.doctor, self.labadmin):
            self.assertEqual(self.as_(u).get(url).status_code, 403, u.email)
        for u in (self.radiologist, self.radiographer, self.desk, self.labadmin, self.doctor):
            r = self.as_(u).post('/api/v1/radiology/admin/studies/', {'code': 'XR-CH', 'name': 'X', 'modality': 'XR'}, format='json')
            self.assertEqual(r.status_code, 403, u.email)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(url).status_code, 401)

    def test_study_price_goes_to_billing_then_billing_owns_it(self):
        r = self.study()
        self.assertEqual(r.status_code, 201, r.data)
        t = TariffMaster.objects.get(code='CT-HEAD-P')
        self.assertEqual((t.department, t.base_price), ('RADIOLOGY', Decimal('2500.00')))
        sid = r.data['id']
        r = self.as_(self.radadmin).put(f'/api/v1/radiology/admin/studies/{sid}/',
                                        {'code': 'CT-HEAD-P', 'name': 'CT Head (plain)', 'modality': 'CT', 'price': '3000'}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('Billing', r.data['detail'])
        t.base_price = Decimal('2800')
        t.save()
        state = self.as_(self.radadmin).get('/api/v1/radiology/admin/state/').data
        self.assertEqual((state['studies'][0]['price'], state['studies'][0]['priceSource']), ('2800.00', 'BILLING'))

    def test_duplicates_are_refused(self):
        self.assertEqual(self.study().status_code, 201)
        self.assertEqual(self.study().status_code, 400)
        self.assertEqual(self.study(code='CT-HEAD-2').status_code, 400)          # same name, same modality
        TariffMaster.objects.create(code='XR-CHEST', name='Other', base_price=1)
        self.assertEqual(self.study(code='XR-CHEST', name='Chest PA', modality='XR').status_code, 400)  # tariff code taken
        self.assertEqual(self.machine().status_code, 201)
        self.assertEqual(self.machine(code='CT-02').status_code, 400)            # same serial
        self.assertEqual(self.machine(serialNo='SN-2').status_code, 400)        # same code
        self.assertEqual(self.study(code='US-OB', name='Obstetric scan', modality='CT', pndt=True).status_code, 400)

    def test_expired_licence_warns_but_machine_stays_in_service(self):
        today = timezone.localdate()
        self.machine(aerbLicenceNo='AERB/1', aerbLicenceExpiry=(today - datetime.timedelta(days=1)).isoformat(),
                     qaDue=(today + datetime.timedelta(days=10)).isoformat())
        self.machine(code='US-01', name='USG', modality='US', serialNo='SN-9')
        state = self.as_(self.radadmin).get('/api/v1/radiology/admin/state/').data
        texts = [(a['tone'], a['text']) for a in state['alerts']]
        self.assertTrue(any(t == 'red' and 'AERB licence expired' in x for t, x in texts))
        self.assertTrue(any(t == 'amber' and 'Quality assurance due' in x for t, x in texts))
        self.assertTrue(any('No PC-PNDT registration' in x for _, x in texts))
        self.assertTrue(any('RSO' in x for _, x in texts))
        self.assertEqual(Machine.objects.get(code='CT-01').status, 'IN_SERVICE')
        r = self.machine(code='XR-01', name='X', modality='XR', serialNo='SN-3', status='DOWN')
        self.assertEqual(r.status_code, 400)                                     # down needs a reason

    def test_staff_credentials_and_rso(self):
        StaffCredential.objects.create(user=self.radiographer, kind='TLD badge', expires_on=timezone.localdate(), recorded_by=self.radadmin)
        state = self.as_(self.radadmin).get('/api/v1/radiology/admin/state/').data
        self.assertEqual(len(state['credentialAlerts']), 1)
        self.assertIn(self.radiologist.email, [s['email'] for s in state['staff']])
        r = self.as_(self.radadmin).put('/api/v1/radiology/admin/settings/', {'rsoId': str(self.doctor.id)}, format='json')
        self.assertEqual(r.status_code, 400)                                     # the RSO is Radiology staff
        r = self.as_(self.radadmin).put('/api/v1/radiology/admin/settings/', {'rsoId': str(self.radiologist.id), 'warnDays': 45}, format='json')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.as_(self.radadmin).get('/api/v1/radiology/admin/state/').data['settings']['rso']['name'], self.radiologist.username)

    def test_every_change_is_audited(self):
        sid = self.study().data['id']
        self.machine()
        self.as_(self.radadmin).put('/api/v1/radiology/admin/settings/', {'warnDays': 60}, format='json')
        actions = set(AuditLog.objects.filter(action__startswith='RADIOLOGY_').values_list('action', flat=True))
        self.assertEqual(actions, {'RADIOLOGY_STUDY_ADDED', 'RADIOLOGY_MACHINE_ADDED', 'RADIOLOGY_SETTINGS_SAVED'})
        self.assertEqual(AuditLog.objects.get(action='RADIOLOGY_STUDY_ADDED').entity_id, sid)
        self.assertEqual(len(self.as_(self.desk).get('/api/v1/radiology/admin/history/').data), 3)


@override_settings(MEDIA_ROOT=MEDIA)
class SharedFileStoreTests(APITestCase):
    def setUp(self):
        self.hadmin = user('admin@h.test', RoleType.HOSPITAL_ADMIN)
        self.radadmin = user('radiology.admin@h.test', RoleType.DEPARTMENT_ADMIN)
        access.assign(self.radadmin, 'RADIOLOGY', self.hadmin)
        self.desk = user('desk@h.test', RoleType.RADIOLOGY_FRONT_DESK)
        self.doctor = user('doc@h.test', RoleType.DOCTOR)
        self.client.force_authenticate(self.radadmin)
        self.mid = self.client.post('/api/v1/radiology/admin/machines/', {'code': 'CT-01', 'name': 'CT', 'modality': 'CT', 'serialNo': 'S1'},
                                    format='json').data['id']

    def up(self, content=PDF, name='licence.pdf', **kw):
        return self.client.post('/api/v1/files/', {'owner_type': 'radiology.machine', 'owner_id': self.mid, 'kind': 'AERB_LICENCE',
                                                   'file': SimpleUploadedFile(name, content), **kw}, format='multipart')

    def test_upload_view_withdraw_replace(self):
        r = self.up()
        self.assertEqual(r.status_code, 201, r.data)
        fid = r.data['id']
        self.assertEqual(len(r.data['sha256']), 64)
        got = self.client.get(f'/api/v1/files/{fid}/content/')
        self.assertEqual((got.status_code, got['Content-Type'], got['Cache-Control']), (200, 'application/pdf', 'private, no-store'))
        self.assertEqual(b''.join(got.streaming_content), PDF)
        r2 = self.up(replaces=fid)
        self.assertEqual(r2.data['version'], 2)
        files = self.client.get('/api/v1/files/', {'owner_type': 'radiology.machine', 'owner_id': self.mid}).data
        self.assertEqual([f['withdrawn'] for f in files], [False, True])            # the old one stays, withdrawn
        self.assertEqual(self.client.post(f'/api/v1/files/{r2.data["id"]}/withdraw/', {'reason': 'no'}).status_code, 400)
        self.assertEqual(self.client.post(f'/api/v1/files/{r2.data["id"]}/withdraw/', {'reason': 'Wrong machine'}).status_code, 200)
        self.assertEqual(StoredFile.objects.count(), 2)
        acts = list(AuditLog.objects.filter(entity_name='StoredFile').values_list('action', flat=True))
        self.assertEqual(sorted(set(acts)), ['FILE_UPLOADED', 'FILE_VIEWED', 'FILE_WITHDRAWN'])

    def test_files_are_private_and_checked(self):
        fid = self.up().data['id']
        self.client.force_authenticate(self.doctor)
        self.assertEqual(self.client.get(f'/api/v1/files/{fid}/content/').status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(f'/api/v1/files/{fid}/content/').status_code, 401)
        self.client.force_authenticate(self.desk)                                       # front desk reads, does not upload
        self.assertEqual(self.client.get(f'/api/v1/files/{fid}/content/').status_code, 200)
        self.assertEqual(self.up().status_code, 403)
        self.client.force_authenticate(self.radadmin)
        self.assertEqual(self.up(content=b'MZ\x90\x00 not a pdf').status_code, 400)    # renamed program
        self.assertEqual(self.up(name='x.exe').status_code, 400)
        self.assertEqual(self.up(kind='SOMETHING').status_code, 400)
        with override_settings(HMS_UPLOAD_MAX_MB=0):
            self.assertEqual(self.up().status_code, 400)
        r = self.client.post('/api/v1/files/', {'owner_type': 'radiology.machine', 'owner_id': '00000000-0000-0000-0000-000000000000',
                                                'kind': 'DOCUMENT', 'file': SimpleUploadedFile('a.pdf', PDF)}, format='multipart')
        self.assertEqual(r.status_code, 404)
