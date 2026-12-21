"""Hospital-admin plan phase 6: one audit search over every log, sensitive events, an audited export, tamper checks."""
from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog

URL = '/api/v1/organization/audit-trail'


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title())


class AuditTrailTests(TestCase):
    def setUp(self):
        self.ha, self.tech = mk('ha', RoleType.HOSPITAL_ADMIN), mk('tech', RoleType.LAB_TECH)
        AuditLog.objects.create(action='SAMPLE_COLLECTED', entity_name='LabOrder', entity_id='LAB-1', performed_by=self.tech, details={'barcode': 'B1'})
        AuditLog.objects.create(action='STAFF_LOGIN_DEACTIVATED', entity_name='User', entity_id='u1', performed_by=self.ha, details={'reason': 'Resigned'})
        AuditLog.objects.create(action='LIMIT_APPROVED', entity_name='LimitApproval', entity_id='x', performed_by=self.ha, details={'department': 'BILLING'})
        from apps.pharmacy.models import PharmacyGovernanceAuditLog
        PharmacyGovernanceAuditLog.objects.create(user_name='Pooja', action='Controlled drug witness override', entity_reference='MOR-1',
                                                  severity='Critical', details='Second pharmacist unavailable')
        self.c = APIClient()
        self.c.force_authenticate(self.ha)

    def get(self, **params):
        r = self.c.get(URL, params)
        self.assertEqual(r.status_code, 200, r.content)
        return r.json()

    def test_one_search_over_every_log_with_filters(self):
        d = self.get()
        actions = {r['action'] for r in d['rows']}
        self.assertTrue({'SAMPLE_COLLECTED', 'STAFF_LOGIN_DEACTIVATED', 'Controlled drug witness override'} <= actions)
        lab = self.get(department='LAB')
        self.assertEqual({r['action'] for r in lab['rows']}, {'SAMPLE_COLLECTED'})
        self.assertEqual(self.get(department='BILLING')['rows'][0]['action'], 'LIMIT_APPROVED')   # the event's own department wins
        self.assertEqual({r['actor'] for r in self.get(actor='tech')['rows']}, {'Tech'})
        self.assertEqual(self.get(q='resigned')['total'], 1)
        old = self.get(**{'from': (timezone.localdate() - timedelta(days=90)).isoformat(), 'to': (timezone.localdate() - timedelta(days=60)).isoformat()})
        self.assertEqual(old['total'], 0)
        self.assertEqual(self.c.get(URL, {'from': '2026-10-10', 'to': '2026-10-01'}).status_code, 400)

    def test_sensitive_events(self):
        d = self.get(sensitive='1')
        actions = {r['action'] for r in d['rows']}
        self.assertIn('STAFF_LOGIN_DEACTIVATED', actions)
        self.assertIn('LIMIT_APPROVED', actions)
        self.assertIn('Controlled drug witness override', actions)
        self.assertNotIn('SAMPLE_COLLECTED', actions)
        self.assertEqual(d['total_all'], self.get()['total'])

    def test_export_is_itself_audited_and_only_the_hospital_admin_reads_it(self):
        r = self.c.get(URL, {'export': 'csv'})
        self.assertEqual(r.status_code, 200)
        self.assertIn('text/csv', r['Content-Type'])
        self.assertIn('STAFF_LOGIN_DEACTIVATED', r.content.decode())
        self.assertTrue(AuditLog.objects.filter(action='AUDIT_EXPORTED', performed_by=self.ha).exists())
        c = APIClient()
        c.force_authenticate(self.tech)
        self.assertEqual(c.get(URL).status_code, 403)

    def test_tamper_check_reports_the_chains(self):
        from apps.billing.services import BillingAuditLogService
        d = self.get(integrity='1')
        self.assertIn('accounts', d['integrity'])
        self.assertIn('billing', d['integrity'])
        self.assertTrue(d['integrity']['billing']['valid'])
        self.assertEqual(BillingAuditLogService.verify_chain()['intact'], d['integrity']['billing']['valid'])
