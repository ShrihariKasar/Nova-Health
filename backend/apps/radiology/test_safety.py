"""Radiology phase 3: the checklist cannot be skipped silently; overrides need an authorised person and a reason;
an obstetric study cannot bypass Form F; only a PC-PNDT-authorised sonologist signs it; creatinine comes from approved
Lab reports; the protocol is provisional until approved; dosimetry and incidents are recorded and audited."""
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
from apps.billing.models import BillableChargeItem, ChargeItemStatus, Invoice, InvoiceStatus
from apps.lab.models import LabOrder, LabOrderStatus, LabResult, LabTest
from apps.organization import access
from apps.organization.models import StaffCredential
from apps.patients.models import Patient
from .models import RadiologyOrder, RadiologySettings, Study

MEDIA = tempfile.mkdtemp()
PDF = b'%PDF-1.4\n%%EOF'


def user(email, role):
    return User.objects.create_user(username=email.split('@')[0], email=email, password='x', role=role)


@override_settings(MEDIA_ROOT=MEDIA)
class RadiologySafetyTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        self.hadmin = user('admin@h.test', RoleType.HOSPITAL_ADMIN)
        self.radadmin = user('radadmin@h.test', RoleType.DEPARTMENT_ADMIN)
        access.assign(self.radadmin, 'RADIOLOGY', self.hadmin)
        self.desk = user('desk@h.test', RoleType.RADIOLOGY_FRONT_DESK)
        self.radiologist = user('rad@h.test', RoleType.RADIOLOGIST)
        self.sonologist = user('sono@h.test', RoleType.RADIOLOGIST)
        self.tech = user('tech@h.test', RoleType.RADIOGRAPHER)
        StaffCredential.objects.create(user=self.sonologist, kind='PC-PNDT registration', number='PNDT/1',
                                       expires_on=timezone.localdate() + datetime.timedelta(days=300), recorded_by=self.radadmin)
        self.woman = Patient.objects.create(uhid='NH-S-1', first_name='Asha', last_name='Rao', date_of_birth='1992-01-01', gender='FEMALE', phone_number='1')
        self.older = Patient.objects.create(uhid='NH-S-2', first_name='Kamla', last_name='Devi', date_of_birth='1950-01-01', gender='FEMALE', phone_number='2')
        self.man = Patient.objects.create(uhid='NH-S-3', first_name='Ravi', last_name='K', date_of_birth='1980-01-01', gender='MALE', phone_number='3')
        self.ct = Study.objects.create(code='CT-HEAD', name='CT head', modality_id='CT', price=1)
        self.cect = Study.objects.create(code='CECT-ABD', name='CECT abdomen', modality_id='CT', price=1, contrast=True)
        self.mri = Study.objects.create(code='MR-BRAIN', name='MRI brain', modality_id='MR', price=1)
        self.obs = Study.objects.create(code='US-OBS', name='Obstetric scan', modality_id='US', price=1, pndt=True)
        self.n = 0

    def as_(self, u):
        self.client.force_authenticate(u)
        return self.client

    def order(self, patient, study):
        """A STAT order, paid, so check-in only depends on the safety checklist."""
        self.n += 1
        o = RadiologyOrder.objects.create(accession_number=f'RAD-S-{self.n}', patient=patient, study=study, source='OPD', priority='STAT', ordered_by=self.desk)
        inv = Invoice.objects.create(invoice_number=f'INV-S-{self.n}', patient=patient, date='x', total=1, paid=1, balance=0, status=InvoiceStatus.PAID)
        BillableChargeItem.objects.create(patient=patient, department='RADIOLOGY', service_code=study.code, service_name=study.name, unit_price=1,
                                          total_amount=1, source_reference_id=str(o.id), status=ChargeItemStatus.INVOICED, invoice=inv)
        return o

    def safety(self, o, who=None, **body):
        return self.as_(who or self.desk).post(f'/api/v1/radiology/orders/{o.id}/safety/', body, format='json')

    def check_in(self, o):
        return self.as_(self.desk).post(f'/api/v1/radiology/orders/{o.id}/check-in/', {}, format='json')

    def upload(self, o, kind):
        return self.as_(self.desk).post('/api/v1/files/', {'owner_type': 'radiology.order', 'owner_id': str(o.id), 'kind': kind,
                                                           'file': SimpleUploadedFile('f.pdf', PDF)}, format='multipart')

    def test_pregnancy_screen_applies_by_sex_age_and_modality(self):
        keys = lambda o: [i['key'] for i in self.as_(self.desk).get(f'/api/v1/radiology/orders/{o.id}/safety/').data['items']]  # noqa: E731
        self.assertEqual(keys(self.order(self.woman, self.ct)), ['PREGNANCY'])
        self.assertEqual(keys(self.order(self.older, self.ct)), [])                  # outside the age range
        self.assertEqual(keys(self.order(self.man, self.ct)), [])
        self.assertEqual(keys(self.order(self.woman, self.mri)), ['MRI_SCREEN'])      # MRI: no ionising radiation
        self.assertEqual(keys(self.order(self.man, self.cect)), ['CONTRAST_HISTORY', 'CREATININE', 'CONTRAST_CONSENT'])

    def test_checklist_cannot_be_skipped_and_override_is_authorised(self):
        o = self.order(self.woman, self.ct)
        r = self.check_in(o)
        self.assertEqual(r.status_code, 400)
        self.assertIn('Pregnancy screen', r.data['detail'])
        self.assertEqual(self.safety(o, action='answer', item='PREGNANCY', value='UNSURE').status_code, 400)   # a finding needs a note
        r = self.safety(o, action='answer', item='PREGNANCY', value='UNSURE', note='LMP not known')
        self.assertEqual((r.status_code, r.data['status']), (200, 'OPEN'))
        self.assertEqual(self.check_in(o).status_code, 400)
        self.assertEqual(self.safety(o, action='override', item='PREGNANCY', reason='Head injury, benefit outweighs risk').status_code, 403)  # desk
        self.assertEqual(self.safety(o, who=self.tech, action='override', item='PREGNANCY', reason='Head injury, benefit outweighs risk').status_code, 403)
        self.assertEqual(self.safety(o, who=self.radiologist, action='override', item='PREGNANCY', reason='no').status_code, 400)
        r = self.safety(o, who=self.radiologist, action='override', item='PREGNANCY', reason='Head injury, benefit outweighs risk')
        self.assertEqual(r.data['status'], 'OVERRIDDEN')
        self.assertEqual(self.check_in(o).status_code, 200)
        self.assertTrue(AuditLog.objects.filter(action='RADIOLOGY_SAFETY_OVERRIDE', entity_id=str(o.id)).exists())
        o2 = self.order(self.woman, self.ct)
        self.assertEqual(self.safety(o2, action='answer', item='PREGNANCY', value='NOT_PREGNANT').data['status'], 'CLEARED')
        self.assertEqual(self.safety(o2, action='answer', item='MRI_SCREEN', value='NONE').status_code, 400)  # does not apply

    def test_contrast_needs_lab_creatinine_and_consent(self):
        o = self.order(self.man, self.cect)
        self.safety(o, action='answer', item='CONTRAST_HISTORY', value='NO')
        state = self.as_(self.desk).get(f'/api/v1/radiology/orders/{o.id}/safety/').data
        self.assertEqual([(i['key'], i['ok']) for i in state['items']], [('CONTRAST_HISTORY', True), ('CREATININE', False), ('CONTRAST_CONSENT', False)])
        test = LabTest.objects.create(test_code='RFT', name='RFT', price=1)
        draft = LabOrder.objects.create(order_number='LAB-D', patient=self.man, test=test, status=LabOrderStatus.RESULTS_ENTERED)
        LabResult.objects.create(lab_order=draft, parameter_name='Serum Creatinine', observed_value='0.9', reference_range='0.7-1.3', unit='mg/dL')
        self.assertFalse(self.as_(self.desk).get(f'/api/v1/radiology/orders/{o.id}/safety/').data['items'][1]['ok'])  # not approved yet
        old = LabOrder.objects.create(order_number='LAB-O', patient=self.man, test=test, status=LabOrderStatus.REPORT_APPROVED)
        LabResult.objects.create(lab_order=old, parameter_name='Serum Creatinine', observed_value='1.0', reference_range='x', unit='mg/dL',
                                 entered_at=timezone.now() - datetime.timedelta(days=60))
        self.assertFalse(self.as_(self.desk).get(f'/api/v1/radiology/orders/{o.id}/safety/').data['items'][1]['ok'])  # too old
        new = LabOrder.objects.create(order_number='LAB-N', patient=self.man, test=test, status=LabOrderStatus.REPORT_APPROVED)
        LabResult.objects.create(lab_order=new, parameter_name='Serum Creatinine', observed_value='1.1', reference_range='x', unit='mg/dL')
        item = self.as_(self.desk).get(f'/api/v1/radiology/orders/{o.id}/safety/').data['items'][1]
        self.assertEqual((item['ok'], item['detail']['value'], item['detail']['order']), (True, '1.1', 'LAB-N'))
        self.assertEqual(self.check_in(o).status_code, 400)                            # consent not uploaded
        self.assertEqual(self.upload(o, 'CONTRAST_CONSENT').status_code, 201)
        self.assertEqual(self.check_in(o).status_code, 200)

    def test_obstetric_scan_cannot_bypass_form_f(self):
        o = self.order(self.woman, self.obs)
        self.assertEqual(self.safety(o, who=self.radadmin, action='override', item='FORM_F', reason='Emergency bleeding').status_code, 403)
        self.assertEqual(self.check_in(o).status_code, 400)
        self.assertEqual(self.safety(o, action='form-f', indication='Dating scan').status_code, 400)       # no patient declaration
        r = self.safety(o, action='form-f', indication='Dating scan', weeks=12, lmp=str(timezone.localdate() - datetime.timedelta(days=84)),
                        patientDeclaration=True, sons=1, daughters=0)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(self.check_in(o).status_code, 400)                            # signed copy not uploaded
        self.upload(o, 'FORM_F')
        self.assertEqual(self.check_in(o).status_code, 200)
        # the sonologist's declaration: PC-PNDT-authorised only, once
        self.assertEqual(self.safety(o, who=self.radiologist, action='sign-form-f', findings='Single live intrauterine foetus').status_code, 403)
        self.assertEqual(self.safety(o, who=self.sonologist, action='sign-form-f', findings='Single live intrauterine foetus').status_code, 200)
        self.assertEqual(self.safety(o, who=self.sonologist, action='sign-form-f', findings='again').status_code, 400)
        self.assertEqual(self.safety(o, action='form-f', indication='Changed', patientDeclaration=True).status_code, 400)  # locked once signed
        reg = self.as_(self.radadmin).get('/api/v1/radiology/pndt/register/').data
        self.assertEqual((len(reg['rows']), reg['rows'][0]['signed'], reg['unsigned']), (1, True, 0))
        csv = self.as_(self.radadmin).get('/api/v1/radiology/pndt/register/', {'export': 'csv'})
        self.assertEqual(csv.status_code, 200)
        self.assertIn(b'FF-', csv.content)
        self.assertTrue(AuditLog.objects.filter(action='RADIOLOGY_PNDT_REGISTER_EXPORTED').exists())

    def test_protocol_is_provisional_until_approved(self):
        url = '/api/v1/radiology/admin/protocol/'
        self.assertFalse(self.as_(self.desk).get(url).data['approved'])
        self.assertEqual(self.as_(self.desk).put(url, {'creatinine_valid_days': 7}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.radadmin).post(url, {'note': 'x'}, format='json').status_code, 400)
        r = self.as_(self.radadmin).post(url, {'note': 'Reviewed with the RSO and the medical superintendent'}, format='json')
        self.assertTrue(r.data['approved'])
        r = self.as_(self.radadmin).put(url, {'creatinine_valid_days': 7, 'pregnancy_modalities': ['XR']}, format='json')
        self.assertEqual((r.data['approved'], r.data['protocol']['creatinine_valid_days']), (False, 7))   # changed: provisional again
        self.assertEqual(self.as_(self.radadmin).put(url, {'pregnancy_age_min': 60, 'pregnancy_age_max': 20}, format='json').status_code, 400)
        o = self.order(self.woman, self.ct)
        self.assertEqual(self.as_(self.desk).get(f'/api/v1/radiology/orders/{o.id}/safety/').data['items'], [])  # CT no longer screened

    def test_dosimetry_and_incidents(self):
        today = timezone.localdate()
        body = {'userId': str(self.tech.id), 'periodStart': str(today.replace(day=1)), 'periodEnd': str(today), 'doseMsv': '16.5', 'badgeNo': 'TLD-7'}
        self.assertEqual(self.as_(self.tech).post('/api/v1/radiology/dosimetry/', body, format='json').status_code, 403)
        RadiologySettings.objects.update_or_create(pk=1, defaults={'rso': self.radiologist})
        self.assertEqual(self.as_(self.radiologist).post('/api/v1/radiology/dosimetry/', body, format='json').status_code, 201)  # the RSO
        self.assertEqual(self.as_(self.radiologist).post('/api/v1/radiology/dosimetry/', body, format='json').status_code, 400)  # same period
        row = [s for s in self.as_(self.desk).get('/api/v1/radiology/dosimetry/').data['staff'] if s['id'] == str(self.tech.id)][0]
        self.assertEqual((Decimal(row['yearMsv']), row['tone']), (Decimal('16.5'), 'amber'))      # over 75 % of 20 mSv
        r = self.as_(self.tech).post('/api/v1/radiology/incidents/', {'occurredAt': timezone.localtime().replace(tzinfo=None).isoformat(),
                                                                      'severity': 'MEDIUM', 'kind': 'Repeat exposure', 'description': 'Patient moved, two repeats'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        iid = r.data['id']
        self.assertEqual(self.as_(self.tech).post(f'/api/v1/radiology/incidents/{iid}/close/', {'note': 'Retrained on positioning'}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.radiologist).post(f'/api/v1/radiology/incidents/{iid}/close/', {'note': 'Retrained on positioning'}, format='json').status_code, 200)
        self.assertEqual(self.as_(self.desk).get('/api/v1/radiology/incidents/').data[0]['status'], 'CLOSED')
