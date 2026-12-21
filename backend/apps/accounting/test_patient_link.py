"""Accounts names the patient on a patient's journal (plan A, 17 Dec 2026): every journal made from a Billing event is
linked to that event, and the event holds the patient (party_type 'patient', party_id = UHID). The journal API and the
auditor ledger show {uhid, name} from it; no new field, no backfill, so older entries show their patient too."""
from decimal import Decimal

from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.patients.models import Patient

from .models import ChartOfAccount, FinancialEvent, GLEntry
from .patient_link import journal_patients
from .services import AuditComplianceService, JournalService


class PatientOnJournalTests(TestCase):
    def setUp(self):
        self.exec_user = User.objects.create_user(username='pl_exec', email='pl_exec@t.test', password='x',
                                                  role=RoleType.ACCOUNTS_EXECUTIVE, first_name='Priya', last_name='N')
        self.controller = User.objects.create_user(username='pl_fc', email='pl_fc@t.test', password='x',
                                                   role=RoleType.FINANCE_CONTROLLER, first_name='Farah', last_name='C')
        self.cash = ChartOfAccount.objects.create(hospital_id='HOSP-NORTH-01', code='1000', name='Cash in Hand', type='asset', is_postable=True)
        self.rev = ChartOfAccount.objects.create(hospital_id='HOSP-NORTH-01', code='4000', name='OPD Consultation Revenue', type='revenue', is_postable=True)
        Patient.objects.create(uhid='U-A1', first_name='Asha', last_name='Rao', date_of_birth='1990-05-06', gender='FEMALE', phone_number='1')
        self.today = timezone.localdate()

    def event(self, key, party_type, party_id):
        return FinancialEvent.objects.create(event_id=f'EV-PL-{key}', idempotency_key=f'IK-PL-{key}', event_type='billing.payment.collected',
                                             source_department='billing', source_reference=f'PAY-PL-{key}', business_date=self.today,
                                             amount=Decimal('350'), party_type=party_type, party_id=party_id, status='posted')

    def journal(self, ev=None):
        return JournalService.create_draft_journal(
            maker=self.exec_user, journal_date=self.today, description='Collection', financial_event=ev,
            lines=[{'account_id': '1000', 'debit': Decimal('350'), 'credit': Decimal('0')},
                   {'account_id': '4000', 'debit': Decimal('0'), 'credit': Decimal('350')}])

    def client_for(self, user):
        c = APIClient()
        c.force_authenticate(user)
        return c

    def test_payment_journal_shows_the_patient(self):
        j = self.journal(self.event('a', 'patient', 'U-A1'))
        body = self.client_for(self.exec_user).get('/api/v1/accounts/journals/').json()
        rows = body.get('results', body) if isinstance(body, dict) else body
        row = next(r for r in rows if r['id'] == str(j.id))
        self.assertEqual(row['patient'], {'uhid': 'U-A1', 'name': 'Asha Rao'})
        self.assertEqual(self.client_for(self.exec_user).get(f'/api/v1/accounts/journals/{j.id}/').json()['patient'],
                         {'uhid': 'U-A1', 'name': 'Asha Rao'})

    def test_older_link_through_the_event_still_shows_the_patient(self):
        j = self.journal()   # made without financial_event, linked only from the event (older entries)
        ev = self.event('b', 'patient', 'U-A1')
        ev.journal = j
        ev.save(update_fields=['journal'])
        self.assertEqual(journal_patients([j.id]), {str(j.id): {'uhid': 'U-A1', 'name': 'Asha Rao'}})

    def test_insurer_and_hand_made_journals_have_no_patient(self):
        ins, manual = self.journal(self.event('c', 'insurance', 'INS-9')), self.journal()
        self.assertEqual(journal_patients([ins.id, manual.id]), {})
        body = self.client_for(self.exec_user).get(f'/api/v1/accounts/journals/{manual.id}/').json()
        self.assertIsNone(body['patient'])

    def test_unknown_uhid_keeps_the_uhid_with_a_blank_name(self):
        j = self.journal(self.event('d', 'patient', 'U-GONE'))
        self.assertEqual(journal_patients([j.id])[str(j.id)], {'uhid': 'U-GONE', 'name': ''})

    def test_lookup_does_not_grow_with_the_number_of_journals(self):
        one = [self.journal(self.event('e0', 'patient', 'U-A1')).id]
        many = one + [self.journal(self.event(f'e{i}', 'patient', 'U-A1')).id for i in range(1, 20)]
        with CaptureQueriesContext(connection) as a:
            journal_patients(one)
        with CaptureQueriesContext(connection) as b:
            self.assertEqual(len(journal_patients(many)), 20)
        self.assertEqual(len(a), len(b))

    def test_auditor_ledger_rows_carry_the_patient(self):
        j = self.journal(self.event('f', 'patient', 'U-A1'))
        period = self.today.strftime('%Y-%m')
        GLEntry.objects.create(journal=j, account=self.cash, posting_date=self.today, period=period, debit=Decimal('350'))
        GLEntry.objects.create(journal=j, account=self.rev, posting_date=self.today, period=period, credit=Decimal('350'))
        rows = AuditComplianceService.ledger(self.controller)['entries']
        self.assertEqual({(r['patient_uhid'], r['patient_name']) for r in rows}, {('U-A1', 'Asha Rao')})

    def test_a_years_worth_of_journals_still_loads(self):
        """The Journals list is not paged: a hospital with more journals than SQLite takes in one query (32,766) must
        still get its list, with every patient found."""
        import uuid
        j = self.journal(self.event('g', 'patient', 'U-A1'))
        ids = [uuid.uuid4() for _ in range(40000)] + [j.id]
        self.assertEqual(journal_patients(ids), {str(j.id): {'uhid': 'U-A1', 'name': 'Asha Rao'}})
