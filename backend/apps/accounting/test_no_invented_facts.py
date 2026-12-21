"""10 Dec 2026 (gap §30.9): Accounts never fills in a fact nobody gave it.

B1  an approval needs a decision; an empty request never approves.
B2  a consultant payout batch needs the doctors; none are made up.
B3  a posting from another department that lacks the payment mode, the vendor, the doctor or the shortfall decision is
    refused (a failed event Accounts can see), never posted as cash / to a made-up vendor or doctor.
"""
import uuid
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType

from .exceptions import AccountingDomainError
from .models import ConsultantShareBatch, EventStatus, Receipt, VendorMirror
from .services import BillingIntegrationService, ClinicalIntegrationService, EventInboxService

User = get_user_model()


class DecisionIsRequiredTests(TestCase):
    """B1: every Accounts approval endpoint refuses a request that does not say what was decided."""
    URLS = [
        f'/api/v1/accounts/vendor-bills/{uuid.uuid4()}/decision/',
        f'/api/v1/accounts/reconciliation/matches/{uuid.uuid4()}/decision/',
        f'/api/v1/accounts/write-offs/{uuid.uuid4()}/decision/',
        f'/api/v1/accounts/gst/batches/{uuid.uuid4()}/decision/',
        '/api/v1/accounts/periods/P-SEP/reopen-requests/RR-1/decision/',
        '/api/v1/accounts/policies/POL-01/changes/CHG-01/decision/',
        '/api/v1/accounts/cfo/budgets/strategy/decide/',
        '/api/v1/accounts/cfo/capex/CX-01/decide/',
        '/api/v1/accounts/cfo/approvals/SA-01/decide/',
        '/api/v1/accounts/cfo/growth/GO-01/decide/',
        '/api/v1/accounts/cfo/risks/R1/decide/',
        f'/api/v1/accounts/consultant-batches/{uuid.uuid4()}/decide/',
    ]

    def setUp(self):
        self.cfo = User.objects.create_user(username='cfo_t', email='cfo_t@h.test', password='x', role=RoleType.CFO)
        self.c = APIClient()
        self.c.force_authenticate(self.cfo)

    def test_no_decision_is_refused(self):
        for url in self.URLS:
            for body in ({}, {'decision': ''}, {'action': ''}, {'comment': 'looks fine'}):
                r = self.c.post(url, body, format='json')
                self.assertEqual(r.status_code, 400, (url, body, r.content[:200]))
                self.assertIn('decision', r.content.decode().lower(), url)


class ConsultantBatchNeedsDoctorsTests(TestCase):
    """B2: no doctor list, no batch (it used to create three made-up doctors with PANs and amounts)."""

    def test_no_doctors_no_batch(self):
        User.objects.create_user(username='acc_sup_b2', email='b2@h.test', password='x', role=RoleType.ACCOUNTS_SUPERVISOR)
        for doctors in (None, []):
            with self.assertRaises(AccountingDomainError):
                ClinicalIntegrationService.generate_consultant_share_batch('2026-10-01', '2026-10-31', 'OPD', doctors_data=doctors)
        self.assertFalse(ConsultantShareBatch.objects.exists())


class IncompleteEventsAreRefusedTests(TestCase):
    """B3: a posting without the facts it needs is refused, never completed with a guess."""

    def setUp(self):
        User.objects.create_user(username='acc_sup_b3', email='b3@h.test', password='x', role=RoleType.ACCOUNTS_SUPERVISOR)
        BillingIntegrationService.ensure_seed_data()
        self.n = 0

    def send(self, event_type, payload, **extra):
        self.n += 1
        return EventInboxService.process_incoming_event({
            'event_id': f'evt-nif-{self.n}', 'idempotency_key': f'nif:{event_type}:{self.n}', 'event_type': event_type,
            'source_department': event_type.split('.')[0], 'source_reference': f'REF-NIF-{self.n}',
            'business_date': timezone.localdate().isoformat(), 'amount': '1000.00', 'payload': payload, **extra})

    def refused(self, res, word):
        self.assertIn(res['status'], (EventStatus.REJECTED_TECHNICAL, EventStatus.REJECTED_BUSINESS), res)
        self.assertIn(word, res.get('error', '').lower(), res)

    def test_payment_without_mode(self):
        self.refused(self.send('billing.payment.collected', {'receipt_no': 'REC-NIF-1'}), 'payment mode')
        self.assertFalse(Receipt.objects.filter(receipt_no='REC-NIF-1').exists())

    def test_refunds_without_mode(self):
        self.refused(self.send('billing.refund.requested', {'patient_uhid': 'U1'}), 'refund mode')
        self.refused(self.send('billing.refund.paid', {'patient_uhid': 'U1'}), 'refund mode')

    def test_deposits_and_pharmacy_without_mode(self):
        for evt in ('reception.deposit.collected', 'reception.deposit.refunded', 'pharmacy.sale.completed', 'pharmacy.return.processed'):
            self.refused(self.send(evt, {'patient_uhid': 'U1', 'admission_id': 'A1'}), 'payment mode')

    def test_vendor_events_without_vendor(self):
        self.refused(self.send('procurement.vendor_invoice.received', {'invoice_no': 'VI-1'}), 'vendor')
        self.refused(self.send('procurement.vendor.bank_changed', {}), 'vendor')
        self.assertFalse(VendorMirror.objects.filter(name__in=['Apex Pharma Ltd', 'Pharmacy Vendor']).exists())
        self.assertFalse(VendorMirror.objects.filter(gstin='27AAPCA1234F1Z5').exists())

    def test_vendor_known_but_no_tax_ids_or_bank_digits_invented(self):
        self.send('procurement.vendor.bank_changed', {'vendor_id': 'V-REAL-1', 'vendor_name': 'Real Supplier'})
        v = VendorMirror.objects.get(source_vendor_id='V-REAL-1')
        self.assertEqual((v.bank_account_masked or ''), '')

    def test_consultation_without_doctor(self):
        self.refused(self.send('opd.consultation.completed', {'gross_fee': '1000.00'}), 'doctor')

    def test_settlement_shortfall_without_decision(self):
        self.refused(self.send('insurance.settlement.received', {'settled_amount': '800.00', 'disallowed_amount': '200.00'}), 'shortfall')

    def test_a_complete_payment_still_posts(self):
        res = self.send('billing.payment.collected', {'receipt_no': 'REC-NIF-OK', 'payment_mode': 'upi'})
        self.assertEqual(res['status'], EventStatus.POSTED, res)
        self.assertEqual(Receipt.objects.get(receipt_no='REC-NIF-OK').amount, Decimal('1000.00'))


class ManualEntriesNeedTheirFactsTests(TestCase):
    """A1 / A2: a vendor bill says its department; an expense says its department and type; the budget shown at
    submit is the department's real remaining budget for this financial year (none when no budget is set)."""

    def setUp(self):
        self.ae = User.objects.create_user(username='ae_nif', email='ae_nif@h.test', password='x', role=RoleType.ACCOUNTS_EXECUTIVE)
        self.c = APIClient()
        self.c.force_authenticate(self.ae)

    def expense(self, **over):
        body = {'department_id': 'OPD', 'expense_type': 'admin_supplies', 'amount': '5000', 'business_reason': 'Printer toner'}
        body.update(over)
        return self.c.post('/api/v1/accounts/expense-requests/', body, format='json')

    def test_expense_needs_department_and_type(self):
        from .models import ExpenseRequest
        for missing in ('department_id', 'expense_type'):
            r = self.expense(**{missing: ''})
            self.assertEqual(r.status_code, 400, (missing, r.content[:200]))
        self.assertFalse(ExpenseRequest.objects.exists())

    def test_budget_at_submit_is_the_real_remaining_budget(self):
        from .models import Budget
        from .services import current_fiscal_year
        Budget.objects.create(fiscal_year=current_fiscal_year(), department_id='OPD', allocated_amount=Decimal('500000'),
                              consumed_amount=Decimal('100000'), committed_amount=Decimal('50000'))
        Budget.objects.create(fiscal_year=current_fiscal_year(), department_id='opd', allocated_amount=Decimal('20000'))
        Budget.objects.create(fiscal_year='FY2001-02', department_id='OPD', allocated_amount=Decimal('999999'))
        r = self.expense()
        self.assertEqual(r.status_code, 201, r.content[:300])
        self.assertEqual(Decimal(str(r.json()['budget_available_at_submit'])), Decimal('370000.00'))
        r = self.expense(department_id='LAB')
        self.assertIsNone(r.json()['budget_available_at_submit'])   # no budget set: never a made-up figure

    def test_current_fiscal_year_runs_april_to_march(self):
        from datetime import date
        from .services import current_fiscal_year
        self.assertEqual(current_fiscal_year(date(2026, 12, 10)), 'FY2026-27')
        self.assertEqual(current_fiscal_year(date(2027, 3, 31)), 'FY2026-27')
        self.assertEqual(current_fiscal_year(date(2027, 4, 1)), 'FY2027-28')

    def test_vendor_bill_needs_its_department(self):
        from .models import VendorBill
        v = VendorMirror.objects.create(source_vendor_id='V-NIF', name='Real Supplier', payment_terms_days=30)
        body = {'vendor_id': str(v.id), 'invoice_no': 'INV-NIF-1', 'invoice_date': timezone.localdate().isoformat(),
                'taxable_amount': '1000', 'cgst': '90', 'sgst': '90'}
        r = self.c.post('/api/v1/accounts/vendor-bills/', body, format='json')
        self.assertEqual(r.status_code, 400, r.content[:200])
        self.assertFalse(VendorBill.objects.exists())
        r = self.c.post('/api/v1/accounts/vendor-bills/', {**body, 'department_id': 'LAB', 'category': 'lab_supplies'}, format='json')
        self.assertEqual(r.status_code, 201, r.content[:300])
        self.assertEqual(VendorBill.objects.get().department_id, 'LAB')


class ControllerStatementsComeFromTheLedgerTests(TestCase):
    """B4: the Finance Controller's P&L, balance sheet and cash flow are built from posted journals for the period
    asked (one line per account, amounts in rupees), never from a stored demo model."""

    def setUp(self):
        from .models import ChartOfAccount
        self.fc = User.objects.create_user(username='fc_nif', email='fc_nif@h.test', password='x', role=RoleType.FINANCE_CONTROLLER)
        self.c = APIClient()
        self.c.force_authenticate(self.fc)
        self.acc = {code: ChartOfAccount.objects.create(code=code, name=name, type=t) for code, name, t in [
            ('1000', 'Cash in Hand', 'asset'), ('2000', 'Vendor Payables', 'liability'), ('3000', 'Capital', 'equity'),
            ('4000', 'OPD Income', 'income'), ('5100', 'Drugs Consumed', 'expense')]}
        self.n = 0

    def post(self, day, legs, status='posted'):
        from datetime import date
        from .models import Journal, JournalLine
        self.n += 1
        j = Journal.objects.create(reference_no=f'JV-NIF-{self.n}', journal_date=day, posting_period=day.strftime('%Y-%m'),
                                   description='test', status=status)
        for i, (code, dr, cr) in enumerate(legs, 1):
            JournalLine.objects.create(journal=j, line_no=i, account=self.acc[code], debit=Decimal(dr), credit=Decimal(cr))

    def seed(self):
        from datetime import date
        self.post(date(2026, 5, 2), [('1000', '50000000', '0'), ('3000', '0', '50000000')])      # capital 5 cr, May
        self.post(date(2026, 5, 20), [('1000', '10000000', '0'), ('4000', '0', '10000000')])     # May income 1 cr
        self.post(date(2026, 6, 10), [('1000', '20000000', '0'), ('4000', '0', '20000000')])     # June income 2 cr
        self.post(date(2026, 6, 15), [('5100', '5000000', '0'), ('2000', '0', '5000000')])       # June drugs 0.5 cr on credit
        self.post(date(2026, 6, 25), [('2000', '3000000', '0'), ('1000', '0', '3000000')])       # paid 0.3 cr
        self.post(date(2026, 6, 28), [('1000', '90000000', '0'), ('4000', '0', '90000000')], status='draft')  # never counted

    def get(self, st, period='2026-06'):
        r = self.c.get(f'/api/v1/accounts/statements/{st}/', {'period': period} if period else {})
        self.assertEqual(r.status_code, 200, r.content[:300])
        body = r.json()
        return body, {l['line_key']: l for l in body['lines']}

    def test_profit_and_loss_for_the_month(self):
        self.seed()
        body, ln = self.get('pl')
        self.assertEqual(body['period'], '2026-06')
        self.assertAlmostEqual(ln['a4000']['current_amount'], 20000000)
        self.assertAlmostEqual(ln['a4000']['comparison_amount'], 10000000)
        self.assertAlmostEqual(ln['a4000']['variance_pct'], 100.0)
        self.assertAlmostEqual(ln['a5100']['current_amount'], 5000000)
        self.assertAlmostEqual(ln['revenue_total']['current_amount'], 20000000)
        self.assertAlmostEqual(ln['expense_total']['current_amount'], 5000000)
        self.assertAlmostEqual(ln['surplus']['current_amount'], 15000000)
        self.assertEqual(ln['surplus']['line_type'], 't')

    def test_balance_sheet_at_month_end_balances(self):
        self.seed()
        body, ln = self.get('bs')
        self.assertAlmostEqual(ln['a1000']['current_amount'], 77000000)        # 5 + 1 + 2 - 0.3
        self.assertAlmostEqual(ln['a1000']['comparison_amount'], 60000000)     # end of May
        self.assertAlmostEqual(ln['a2000']['current_amount'], 2000000)
        self.assertAlmostEqual(ln['retained']['current_amount'], 25000000)     # 1 + 2 - 0.5
        self.assertAlmostEqual(ln['assets_total']['current_amount'], 77000000)
        self.assertAlmostEqual(ln['liabilities_equity_total']['current_amount'], 77000000)
        self.assertTrue(all(t['passed'] for t in body['tie_outs']), body['tie_outs'])

    def test_cash_flow_for_the_month(self):
        self.seed()
        body, ln = self.get('cf')
        self.assertAlmostEqual(ln['cash_opening']['current_amount'], 60000000)
        self.assertAlmostEqual(ln['cash_in']['current_amount'], 20000000)
        self.assertAlmostEqual(ln['cash_out']['current_amount'], -3000000)
        self.assertAlmostEqual(ln['cash_closing']['current_amount'], 77000000)
        self.assertTrue(all(t['passed'] for t in body['tie_outs']), body['tie_outs'])

    def test_period_must_be_a_real_month_and_defaults_to_last_month(self):
        r = self.c.get('/api/v1/accounts/statements/pl/', {'period': '2026-13'})
        self.assertEqual(r.status_code, 400, r.content[:200])
        today = timezone.localdate()
        last = (today.replace(day=1) - timezone.timedelta(days=1)).strftime('%Y-%m')
        body, _ = self.get('pl', period=None)
        self.assertEqual(body['period'], last)

    def test_an_approved_statement_keeps_its_figures(self):
        from datetime import date
        self.seed()
        r = self.c.post('/api/v1/accounts/statements/pl/approve/', {'ack': True, 'period': '2026-06'}, format='json')
        self.assertEqual(r.status_code, 200, r.content[:300])
        self.post(date(2026, 6, 29), [('1000', '10000000', '0'), ('4000', '0', '10000000')])
        body, ln = self.get('pl')
        self.assertTrue(body['is_approved'])
        self.assertAlmostEqual(ln['a4000']['current_amount'], 20000000)


class BudgetsAreKeyedByTheirOwnIdTests(TestCase):
    """B5: a budget row is addressed by its own id (a department has one budget per year), the head is the named
    one or blank (never 'HOD'), and the list defaults to the current financial year."""

    def setUp(self):
        from .models import Budget
        from .services import current_fiscal_year
        self.am = User.objects.create_user(username='am_nif', email='am_nif@h.test', password='x', role=RoleType.ACCOUNTS_MANAGER)
        self.c = APIClient()
        self.c.force_authenticate(self.am)
        self.now = Budget.objects.create(fiscal_year=current_fiscal_year(), department_id='XRAY', allocated_amount=Decimal('100'),
                                         consumed_amount=Decimal('150'))
        self.old = Budget.objects.create(fiscal_year='FY2001-02', department_id='XRAY', allocated_amount=Decimal('100'))

    def test_list_defaults_to_this_year_and_uses_row_ids(self):
        r = self.c.get('/api/v1/accounts/budgets/departments/')
        self.assertEqual(r.status_code, 200, r.content[:200])
        rows = [b for b in r.json() if b['dept'] == 'XRAY']
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['id'], str(self.now.id))
        self.assertEqual(rows[0]['head'], '')

    def test_actions_touch_only_the_chosen_budget(self):
        r = self.c.post(f'/api/v1/accounts/budgets/{self.now.id}/explanation-requests/', {'comment': 'Why over?'}, format='json')
        self.assertEqual(r.status_code, 200, r.content[:200])
        r = self.c.post(f'/api/v1/accounts/budgets/{self.now.id}/escalate-overrun/', {'comment': 'Over budget'}, format='json')
        self.assertEqual(r.status_code, 200, r.content[:200])
        self.now.refresh_from_db(); self.old.refresh_from_db()
        self.assertTrue(self.now.explanation_requested and self.now.overrun_escalated)
        self.assertFalse(self.old.explanation_requested or self.old.overrun_escalated)

    def test_unknown_budget_is_refused(self):
        from .models import Escalation
        for path in ('explanation-requests', 'escalate-overrun'):
            for pk in ('XRAY', uuid.uuid4()):
                r = self.c.post(f'/api/v1/accounts/budgets/{pk}/{path}/', {'comment': 'x'}, format='json')
                self.assertEqual(r.status_code, 404, (path, pk, r.content[:200]))
        self.assertFalse(Escalation.objects.exists())
