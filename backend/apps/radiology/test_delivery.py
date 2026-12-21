"""Radiology phase 6: signing generates the final report PDF (never uploaded, never overwritten: each addendum is a new
version); the printed verification code checks out; handovers are recorded (ID for someone collecting for the patient,
drafts never handed over); a patient login sees only the patients staff linked after an ID check, only signed reports,
and every view is logged; reconciliation flags what Billing and Radiology disagree on."""
import datetime
import shutil
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.billing.models import BillableChargeItem, ChargeItemStatus
from apps.documents.models import StoredFile
from apps.organization import access
from apps.patients.models import Patient
from .models import RadiologyOrder, ReportDelivery, Scan, Study, Machine

MEDIA = tempfile.mkdtemp()


def user(email, role):
    return User.objects.create_user(username=email.split('@')[0], email=email, password='x', role=role)


@override_settings(MEDIA_ROOT=MEDIA)
class RadiologyDeliveryTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        self.hadmin = user('admin@h.test', RoleType.HOSPITAL_ADMIN)
        self.radadmin = user('radadmin@h.test', RoleType.DEPARTMENT_ADMIN)
        access.assign(self.radadmin, 'RADIOLOGY', self.hadmin)
        self.rad = user('rad@h.test', RoleType.RADIOLOGIST)
        self.desk = user('desk@h.test', RoleType.RADIOLOGY_FRONT_DESK)
        self.tech = user('tech@h.test', RoleType.RADIOGRAPHER)
        self.me = user('ravi@mail.test', RoleType.PATIENT)
        self.stranger = user('other@mail.test', RoleType.PATIENT)
        self.p = Patient.objects.create(uhid='NH-DL-1', first_name='Ravi', last_name='Kumar', date_of_birth='1980-01-01', gender='MALE', phone_number='1')
        self.ct = Study.objects.create(code='CT-HEAD', name='CT head', modality_id='CT', price=1)
        self.m = Machine.objects.create(code='CT-01', name='CT', modality_id='CT', serial_no='S1')
        self.n = 0

    def order(self, status='SCANNED'):
        self.n += 1
        o = RadiologyOrder.objects.create(accession_number=f'RAD-DL-{self.n}', patient=self.p, study=self.ct, source='OPD', ordered_by=self.desk, status=status)
        if status in ('SCANNED', 'REPORTED'):
            Scan.objects.create(order=o, machine=self.m, operator=self.tech, status='COMPLETED', ended_at=timezone.now(), exposures=1)
        return o

    def as_(self, u):
        self.client.force_authenticate(u)
        return self.client

    def sign(self, o):
        return self.as_(self.rad).post(f'/api/v1/radiology/orders/{o.id}/report/', {'action': 'sign', 'sections': [
            {'key': 'findings', 'text': 'No acute abnormality.'}, {'key': 'impression', 'text': 'Normal CT head.'}]}, format='json')

    def pdfs(self, o):
        return StoredFile.objects.filter(owner_type='radiology.order', owner_id=str(o.id), kind='FINAL_REPORT').order_by('version')

    def test_signing_generates_the_pdf_and_addenda_make_new_versions(self):
        o = self.order()
        r = self.sign(o)
        self.assertEqual(r.status_code, 200, r.data)
        f = self.pdfs(o).get()
        self.assertTrue(f.file.open('rb').read(5).startswith(b'%PDF'))
        code = r.data['verifyCode']
        self.assertEqual(len(code), 10)
        self.as_(self.rad).post(f'/api/v1/radiology/orders/{o.id}/report/', {'action': 'addendum', 'text': 'Compared with outside CT: unchanged.'}, format='json')
        self.assertEqual([(x.version, bool(x.withdrawn_at)) for x in self.pdfs(o)], [(1, True), (2, False)])   # never overwritten
        v = self.as_(self.desk).get(f'/api/v1/radiology/verify/{code.lower()}/').data
        self.assertEqual((v['valid'], v['accession'], v['currentVersion'], v['patient']), (True, o.accession_number, 2, 'R. Kumar'))
        self.assertFalse(self.as_(self.desk).get('/api/v1/radiology/verify/NOTACODE/').data['valid'])
        up = self.as_(self.rad).post('/api/v1/files/', {'owner_type': 'radiology.order', 'owner_id': str(o.id), 'kind': 'FINAL_REPORT',
                                                        'file': SimpleUploadedFile('x.pdf', b'%PDF-1.4')}, format='multipart')
        self.assertEqual(up.status_code, 400)                                   # the final report is generated, never uploaded

    def test_handover_rules(self):
        draft = self.order()
        self.assertEqual(self.as_(self.desk).post(f'/api/v1/radiology/orders/{draft.id}/handover/', {'kind': 'PRINT', 'handedTo': 'Ravi'}, format='json').status_code, 400)
        url = f'/api/v1/radiology/orders/{draft.id}/handover/'
        self.assertEqual(self.as_(self.desk).post(url, {'kind': 'CD', 'handedTo': 'Ravi Kumar'}, format='json').status_code, 400)  # relation never assumed
        r = self.as_(self.desk).post(url, {'kind': 'CD', 'handedTo': 'Ravi Kumar', 'relation': 'SELF'}, format='json')
        self.assertEqual(r.status_code, 200)                                    # images on CD after the scan
        self.sign(draft)
        url = f'/api/v1/radiology/orders/{draft.id}/handover/'
        self.assertEqual(self.as_(self.tech).post(url, {'kind': 'PRINT', 'handedTo': 'Ravi'}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.desk).post(url, {'kind': 'PRINT', 'handedTo': 'Sunita Kumar', 'relation': 'SPOUSE'}, format='json').status_code, 400)  # ID
        r = self.as_(self.desk).post(url, {'kind': 'PRINT', 'handedTo': 'Sunita Kumar', 'relation': 'SPOUSE', 'idChecked': 'Aadhaar ending 4521'}, format='json')
        self.assertEqual([(d['kind'], d['relation']) for d in r.data['deliveries']], [('PRINT', 'SPOUSE'), ('CD', 'SELF')])

    def test_patient_portal_sees_only_linked_signed_reports_and_views_are_logged(self):
        signed, draft = self.order(), self.order()
        self.sign(signed)
        self.as_(self.rad).post(f'/api/v1/radiology/orders/{draft.id}/report/', {'action': 'draft', 'sections': []}, format='json')
        self.assertEqual(self.as_(self.me).get('/api/v1/radiology/my-reports/').data, [])           # not linked yet
        self.assertEqual(self.as_(self.desk).get('/api/v1/radiology/portal/accounts/', {'q': 'ravi@'}).data[0]['email'], 'ravi@mail.test')
        body = {'patientId': str(self.p.id), 'userId': str(self.me.id), 'relation': 'SELF', 'idChecked': 'no'}
        self.assertEqual(self.as_(self.desk).post('/api/v1/radiology/portal/link/', body, format='json').status_code, 400)   # ID check required
        self.assertEqual(self.as_(self.tech).post('/api/v1/radiology/portal/link/', {**body, 'idChecked': 'Aadhaar 4521'}, format='json').status_code, 403)
        no_rel = {**body, 'idChecked': 'Aadhaar 4521', 'relation': ''}
        self.assertEqual(self.as_(self.desk).post('/api/v1/radiology/portal/link/', no_rel, format='json').status_code, 400)  # relation never assumed
        self.assertEqual(self.as_(self.desk).post('/api/v1/radiology/portal/link/', {**body, 'idChecked': 'Aadhaar 4521'}, format='json').status_code, 201)
        mine = self.as_(self.me).get('/api/v1/radiology/my-reports/').data
        self.assertEqual([r['accession'] for r in mine], [signed.accession_number])                  # the draft never shows
        pdf = self.as_(self.me).get(f'/api/v1/radiology/my-reports/{signed.id}/pdf/')
        self.assertEqual((pdf.status_code, pdf['Content-Type']), (200, 'application/pdf'))
        self.as_(self.me).get(f'/api/v1/radiology/my-reports/{signed.id}/pdf/')
        self.assertEqual(ReportDelivery.objects.filter(order=signed, kind='DIGITAL').count(), 1)    # recorded once per version
        self.assertEqual(AuditLog.objects.filter(action='FILE_VIEWED', performed_by=self.me).count(), 2)  # every view logged
        self.assertEqual(self.as_(self.me).get(f'/api/v1/radiology/my-reports/{draft.id}/pdf/').status_code, 404)
        self.assertEqual(self.as_(self.stranger).get(f'/api/v1/radiology/my-reports/{signed.id}/pdf/').status_code, 404)
        self.assertEqual(self.as_(self.stranger).get('/api/v1/radiology/my-reports/').data, [])
        self.assertEqual(self.as_(self.desk).get('/api/v1/radiology/my-reports/').status_code, 403)   # staff use their own screens
        f = self.pdfs(signed).first()
        self.assertEqual(self.as_(self.me).get(f'/api/v1/files/{f.id}/content/').status_code, 403)   # not through the staff file store

    def test_reconciliation_flags_mismatches(self):
        scanned_unpaid = self.order()
        BillableChargeItem.objects.create(patient=self.p, department='RADIOLOGY', service_code='CT-HEAD', service_name='CT head', unit_price=900,
                                          total_amount=900, source_reference_id=str(scanned_unpaid.id), status=ChargeItemStatus.PENDING)
        old = self.order(status='SCHEDULED')
        RadiologyOrder.objects.filter(id=old.id).update(ordered_at=timezone.now() - datetime.timedelta(days=5))
        url = '/api/v1/radiology/reconciliation/'
        self.assertEqual(self.as_(self.desk).get(url).status_code, 403)
        data = self.as_(self.radadmin).get(url).data
        issues = {r['accession']: r['issues'] for r in data['rows']}
        self.assertIn('Scanned but not paid (no emergency exception, not IPD)', issues[scanned_unpaid.accession_number])
        self.assertIn('Not scanned 3+ days after ordering', issues[old.accession_number])
        self.assertEqual((data['totals']['orders'], data['totals']['issues']), (2, 2))
        self.assertEqual(self.as_(self.radadmin).get(url, {'from': '2026-01-01', 'to': '2026-12-31'}).status_code, 400)  # too long
