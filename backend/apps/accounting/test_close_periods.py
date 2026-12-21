"""D1 (12 Dec 2026): the Accounts close follows the calendar, not a fixed September 2026.

The month to close comes from the screen and starts on the last finished month; the quarter and year follow the
April-March financial year worked out from that month; a quarter is approved only once its own three months are
locked. Runs on the client instance (no demo seed), so nothing here is made-up data.
"""
from datetime import date

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import RoleType

from . import periods
from .models import PeriodLock

User = get_user_model()
BASE = '/api/v1/accounts/close'


class PeriodHelperTests(TestCase):
    def test_last_finished_month(self):
        self.assertEqual(periods.last_finished_month(date(2026, 12, 11)), '2026-11')
        self.assertEqual(periods.last_finished_month(date(2027, 1, 15)), '2026-12')

    def test_fiscal_of(self):
        self.assertEqual(periods.fiscal_of('2027-01'), ('FY2026-27', 'FY27-Q4'))
        self.assertEqual(periods.fiscal_of('2026-09'), ('FY2026-27', 'FY27-Q2'))
        self.assertEqual(periods.fiscal_of('2026-04'), ('FY2026-27', 'FY27-Q1'))
        self.assertEqual(periods.quarter_months('FY27-Q2'), ['2026-07', '2026-08', '2026-09'])
        self.assertEqual(periods.quarter_months('FY27-Q4'), ['2027-01', '2027-02', '2027-03'])
        self.assertEqual(periods.month_label('2026-09'), 'September 2026')
        for bad in ('2026-13', '2026-1', 'sep', '', None):
            with self.assertRaises(ValueError):
                periods.valid_period(bad)
        for bad in ('FY27-Q5', 'Q2', 'FY27Q2'):
            with self.assertRaises(ValueError):
                periods.valid_quarter(bad)
        for bad in ('FY2026-28', 'FY26', '2026-27'):
            with self.assertRaises(ValueError):
                periods.valid_fy(bad)


class CloseFollowsCalendarTests(TestCase):
    def setUp(self):
        self.fc = User.objects.create_user(username='fc_cal', email='fc_cal@h.test', password='x',
                                           role=RoleType.FINANCE_CONTROLLER)
        self.c = APIClient()
        self.c.force_authenticate(self.fc)

    def _lock(self, key, status='locked'):
        PeriodLock.objects.create(period_key=key, period_type='month', branch_id='MAIN', status=status)

    def test_month_end_for_chosen_month(self):
        r = self.c.get(f'{BASE}/monthly/2026-11/')
        self.assertEqual(r.status_code, 200, r.content[:300])
        body = r.json()
        self.assertEqual(body['period'], '2026-11')
        self.assertEqual(body['label'], 'November 2026')
        self.assertNotIn('September', r.content.decode())

    def test_no_postings_message(self):
        body = self.c.get(f'{BASE}/monthly/2026-11/').json()
        self.assertIn('Nothing posted for this month', [k['d'] for k in body['checklist']])

    def test_quarter_needs_its_three_months(self):
        self._lock('2026-10')
        self._lock('2026-11')
        r = self.c.post(f'{BASE}/quarterly/FY27-Q3/approve/')
        self.assertEqual(r.status_code, 409, r.content[:300])
        self.assertIn('December 2026', r.content.decode())
        self.assertFalse(PeriodLock.objects.filter(period_type='quarter').exists())

    def test_quarter_lock_key(self):
        for m in ('2026-10', '2026-11', '2026-12'):
            self._lock(m)
        self.assertEqual(self.c.post(f'{BASE}/quarterly/FY27-Q3/approve/').status_code, 200)
        self.assertEqual(self.c.post(f'{BASE}/quarterly/FY27-Q3/lock/').status_code, 200)
        self.assertEqual(PeriodLock.objects.get(period_key='FY27-Q3', period_type='quarter').status, 'locked')
        self.assertFalse(PeriodLock.objects.filter(period_key='FY27-Q2').exists())
        q = self.c.get(f'{BASE}/quarterly/FY27-Q3/').json()
        self.assertEqual(q['months_locked'], '3 / 3')
        self.assertNotIn('Jul', q['label'])

    def test_bad_period_400(self):
        for url in (f'{BASE}/monthly/2026-13/', f'{BASE}/monthly/2026-13/readiness/',
                    f'{BASE}/quarterly/FY27-Q9/', f'{BASE}/yearly/FY2026-99/'):
            self.assertEqual(self.c.get(url).status_code, 400, url)
        self.assertEqual(self.c.post(f'{BASE}/monthly/2026-13/approve/').status_code, 400)
        self.assertEqual(self.c.post(f'{BASE}/quarterly/FY27-Q9/approve/').status_code, 400)
