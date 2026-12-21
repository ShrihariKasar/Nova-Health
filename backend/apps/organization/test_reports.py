"""Hospital-admin plan phase 8: read-only finance summary and the monthly report across departments."""
from decimal import Decimal

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.organization.hospital_reports import month_bounds


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role)


class HospitalReportsTests(TestCase):
    def setUp(self):
        self.ha, self.cashier = mk('ha', RoleType.HOSPITAL_ADMIN), mk('cash', RoleType.CASHIER)
        self.c = APIClient()
        self.c.force_authenticate(self.ha)
        self.key = timezone.localdate().strftime('%Y-%m')

    def test_month_bounds(self):
        key, first, last, start, end = month_bounds('2026-02')
        self.assertEqual((key, first.day, last.day), ('2026-02', 1, 28))
        self.assertEqual(timezone.localtime(start).hour, 0)
        with self.assertRaises(ValueError):
            month_bounds('Feb')

    def test_finance_summary_reads_billing_and_marks_the_ledger_provisional(self):
        from apps.billing.models import Invoice, Payment
        from apps.patients.models import Patient
        p = Patient.objects.create(first_name='Asha', last_name='K', date_of_birth='1990-01-01', gender='FEMALE', uhid='NH-T-0001', phone_number='9000000001')
        inv = Invoice.objects.create(invoice_number='INV-T1', patient=p, date=timezone.localdate().isoformat(), subtotal=Decimal('500'),
                                     total=Decimal('500'), balance=Decimal('0'), paid=Decimal('500'), status='PAID')
        Payment.objects.create(invoice=inv, amount=Decimal('500'), payment_status='SUCCESS')
        d = self.c.get('/api/v1/organization/finance-summary', {'month': self.key}).json()
        self.assertEqual((d['billing']['collected'], d['billing']['invoiced']), ('500.00', '500.00'))
        self.assertTrue(d['ledger']['provisional'])                    # the month is not locked
        self.assertEqual(self.c.get('/api/v1/organization/finance-summary', {'month': 'x'}).status_code, 400)

    def test_monthly_report_every_department_and_audited_export(self):
        d = self.c.get('/api/v1/organization/monthly-report', {'month': self.key}).json()
        self.assertEqual([s['code'] for s in d['sections']], ['OPD', 'RECEPTION', 'LAB', 'RADIOLOGY', 'PHARMACY', 'BILLING', 'INVENTORY', 'STAFF'])
        self.assertTrue(all(s['available'] for s in d['sections']))
        self.assertFalse(d['complete'])                                 # this month is still running
        r = self.c.get('/api/v1/organization/monthly-report', {'month': self.key, 'export': 'csv'})
        self.assertIn('text/csv', r['Content-Type'])
        self.assertIn('Laboratory', r.content.decode())
        self.assertTrue(AuditLog.objects.filter(action='REPORT_EXPORTED', performed_by=self.ha).exists())
        c = APIClient()
        c.force_authenticate(self.cashier)
        self.assertEqual(c.get('/api/v1/organization/monthly-report').status_code, 403)
        self.assertEqual(c.get('/api/v1/organization/finance-summary').status_code, 403)
