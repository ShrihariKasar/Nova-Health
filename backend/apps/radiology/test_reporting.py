"""Radiology phase 5: only a radiologist reports; drafts are never released; signed reports never change (addenda
only); required sections and the obstetric Form F gate signing; a critical finding stays open until a read-back and
escalates once per tier; templates are admin/radiologist-edited and never clash."""
import datetime
import shutil
import tempfile

from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.audit.models import AuditLog
from apps.opd.models import OpdVisit, VisitStatus
from apps.organization import access
from apps.patients.models import Patient
from . import reporting
from .models import CriticalFinding, FormF, RadiologyOrder, ReportTemplate, Study


def user(email, role):
    return User.objects.create_user(username=email.split('@')[0], email=email, password='x', role=role)


MEDIA = tempfile.mkdtemp()


@override_settings(MEDIA_ROOT=MEDIA)
class RadiologyReportingTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        self.hadmin = user('admin@h.test', RoleType.HOSPITAL_ADMIN)
        self.radadmin = user('radadmin@h.test', RoleType.DEPARTMENT_ADMIN)
        access.assign(self.radadmin, 'RADIOLOGY', self.hadmin)
        self.rad = user('rad@h.test', RoleType.RADIOLOGIST)
        self.rad2 = user('rad2@h.test', RoleType.RADIOLOGIST)
        self.tech = user('tech@h.test', RoleType.RADIOGRAPHER)
        self.desk = user('desk@h.test', RoleType.RADIOLOGY_FRONT_DESK)
        self.doc = user('doc@h.test', RoleType.DOCTOR)
        profile = DoctorProfile.objects.create(user=self.doc, license_number='L1', department='Medicine', qualification='MD')
        self.p = Patient.objects.create(uhid='NH-RP-1', first_name='Ravi', last_name='K', date_of_birth='1980-01-01', gender='MALE', phone_number='1')
        self.visit = OpdVisit.objects.create(visit_number='V-RP', token_number=1, visit_date=timezone.localdate(), patient=self.p, doctor=profile,
                                             status=VisitStatus.IN_CONSULTATION)
        self.ct = Study.objects.create(code='CT-HEAD', name='CT head', modality_id='CT', price=1, tat_hours=4)
        self.obs = Study.objects.create(code='US-OBS', name='Obstetric scan', modality_id='US', price=1, pndt=True)
        self.n = 0

    def order(self, study=None, status='SCANNED'):
        self.n += 1
        return RadiologyOrder.objects.create(accession_number=f'RAD-RP-{self.n}', patient=self.p, study=study or self.ct, source='OPD',
                                             ordered_by=self.doc, visit_id=str(self.visit.id), status=status)

    def rep(self, o, who=None, **body):
        self.client.force_authenticate(who or self.rad)
        return self.client.post(f'/api/v1/radiology/orders/{o.id}/report/', body, format='json')

    def sections(self, findings='No acute intracranial haemorrhage.', impression='Normal study.'):
        return [{'key': 'findings', 'text': findings}, {'key': 'impression', 'text': impression}]

    def test_starter_templates_and_only_a_radiologist_reports(self):
        self.assertEqual(ReportTemplate.objects.filter(study__isnull=True).count(), 4)
        o = self.order()
        for u in (self.tech, self.desk, self.radadmin):
            self.assertEqual(self.rep(o, who=u, action='draft', sections=self.sections()).status_code, 403, u.email)
        self.assertEqual(self.rep(self.order(status='ARRIVED'), action='draft', sections=self.sections()).status_code, 400)  # not scanned
        r = self.rep(o, action='draft', sections=self.sections())
        self.assertEqual((r.status_code, r.data['report']['status'], r.data['status']), (200, 'DRAFT', 'SCANNED'))   # a draft is not released
        self.assertEqual([s['label'] for s in r.data['report']['sections']], ['Clinical details', 'Technique', 'Findings', 'Impression'])

    def test_required_sections_signing_and_no_change_after(self):
        o = self.order()
        self.rep(o, action='draft', sections=self.sections(impression=''))
        r = self.rep(o, action='sign')
        self.assertEqual(r.status_code, 400)
        self.assertIn('Impression', r.data['detail'])
        r = self.rep(o, action='sign', sections=self.sections())
        self.assertEqual((r.status_code, r.data['status'], r.data['report']['signedBy']), (200, 'REPORTED', 'rad'))
        self.assertEqual(self.rep(o, action='draft', sections=self.sections(impression='Changed')).status_code, 400)   # never overwritten
        self.assertEqual(self.rep(o, action='sign').status_code, 400)
        r = self.rep(o, who=self.rad2, action='addendum', text='Comparison with prior CT: unchanged.')
        self.assertEqual((r.status_code, len(r.data['report']['addenda'])), (200, 1))
        self.assertEqual(r.data['report']['sections'][3]['text'], 'Normal study.')
        self.assertEqual(self.rep(o, who=self.tech, action='addendum', text='Something else entirely').status_code, 403)

    def test_another_radiologists_draft_needs_take_over(self):
        o = self.order()
        self.rep(o, action='draft', sections=self.sections())
        self.assertEqual(self.rep(o, who=self.rad2, action='draft', sections=self.sections()).status_code, 400)
        self.assertEqual(self.rep(o, who=self.rad2, action='sign').status_code, 403)
        r = self.rep(o, who=self.rad2, action='draft', sections=self.sections(), takeOverReason='Dr Rad went off shift')
        self.assertEqual(r.data['report']['author'], 'rad2')
        self.assertTrue(AuditLog.objects.filter(action='RADIOLOGY_REPORT_TAKEN_OVER').exists())

    def test_obstetric_report_needs_the_sonologist_form_f(self):
        o = self.order(self.obs)
        r = self.rep(o, action='sign', sections=self.sections())
        self.assertEqual(r.status_code, 400)
        self.assertIn('Form F', r.data['detail'])
        FormF.objects.create(order=o, serial_no='FF-1', indication='Dating', referred_by='Dr', patient_declaration=True, filled_by=self.desk,
                             sonologist=self.rad, sonologist_declared_at=timezone.now(), findings_summary='Single live foetus')
        self.assertEqual(self.rep(o, action='sign', sections=self.sections()).status_code, 200)

    def test_critical_finding_stays_open_until_read_back_and_escalates_once_per_tier(self):
        o = self.order()
        self.assertEqual(self.rep(o, action='sign', sections=self.sections(), critical=True).status_code, 400)   # describe it
        r = self.rep(o, action='sign', sections=self.sections(), critical=True, criticalFinding='Large acute subdural haematoma with midline shift')
        self.assertEqual(r.status_code, 200)
        cf = CriticalFinding.objects.get(order=o)
        self.assertEqual(r.data['criticalFinding']['orderingClinician'], 'doc')
        CriticalFinding.objects.filter(id=cf.id).update(raised_at=timezone.now() - datetime.timedelta(minutes=95))   # 3 windows of 30 min
        self.assertEqual(reporting.escalate_overdue(), 3)
        self.assertEqual(reporting.escalate_overdue(), 0)                                          # once per tier
        cf.refresh_from_db()
        tiers = {e['tier']: [w['name'] for w in e['notified']] for e in cf.escalations}
        self.assertEqual((sorted(tiers), 'doc' in tiers[1], 'rad' in tiers[1], tiers[2], tiers[3]), ([1, 2, 3], True, True, ['radadmin'], ['admin']))
        url = f'/api/v1/radiology/critical/{cf.id}/'
        self.client.force_authenticate(self.desk)
        self.assertEqual(self.client.post(url, {'action': 'attempt', 'outcome': 'NO_ANSWER'}, format='json').status_code, 200)
        self.assertEqual(self.client.post(url, {'action': 'acknowledge', 'receivedBy': 'Dr Doc', 'receivedRole': 'OPD doctor', 'readBack': False}, format='json').status_code, 400)
        r = self.client.post(url, {'action': 'acknowledge', 'receivedBy': 'Dr Doc', 'receivedRole': 'OPD doctor', 'readBack': True}, format='json')
        self.assertEqual((r.status_code, r.data['acknowledged'], len(r.data['attempts'])), (200, True, 1))
        self.assertEqual(self.client.post(url, {'action': 'attempt', 'outcome': 'BUSY'}, format='json').status_code, 400)  # closed
        self.assertEqual(len(self.client.get('/api/v1/radiology/critical/', {'open': '1'}).data), 0)
        # an addendum cannot open a second call-back for the same study
        self.assertEqual(self.rep(o, action='addendum', text='Also a skull fracture noted.', criticalFinding='Skull fracture').status_code, 400)

    def test_reporting_worklist_overdue_and_templates(self):
        a, b = self.order(), self.order()
        RadiologyOrder.objects.filter(id=b.id).update(priority='STAT')
        RadiologyOrder.objects.filter(id=a.id).update(ordered_at=timezone.now() - datetime.timedelta(hours=6))   # past the 4 h target
        self.client.force_authenticate(self.rad)
        rows = self.client.get('/api/v1/radiology/reporting/').data
        self.assertEqual([r['accession'] for r in rows], [b.accession_number, a.accession_number])   # STAT first
        self.assertTrue(rows[1]['overdue'])
        body = {'name': 'CT head trauma', 'studyId': str(self.ct.id), 'sections': [{'label': 'Findings', 'required': True}, {'label': 'Impression', 'required': True}]}
        self.client.force_authenticate(self.desk)
        self.assertEqual(self.client.post('/api/v1/radiology/templates/', body, format='json').status_code, 403)
        self.client.force_authenticate(self.radadmin)
        self.assertEqual(self.client.post('/api/v1/radiology/templates/', {**body, 'sections': [{'label': 'Findings'}]}, format='json').status_code, 400)
        self.assertEqual(self.client.post('/api/v1/radiology/templates/', body, format='json').status_code, 201)
        self.assertEqual(self.client.post('/api/v1/radiology/templates/', body, format='json').status_code, 400)   # clash
        r = self.rep(self.order(), action='draft', sections=[])
        self.assertEqual(r.data['report']['templateName'], 'CT head trauma')                     # the study's template wins
