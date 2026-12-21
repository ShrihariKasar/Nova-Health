"""Step 3 Reception on a test hospital (9 Dec 2026), L5 + L6: money the desk takes through the OPD token screens
(POST /opd/visits/ with the fee paid, or /opd/visits/<id>/desk-fee/ later) counts in that desk user's open counter
shift, and the desk cannot take money with no shift open. Before, only the old front-desk sync stamped a shift, so a
fee taken in the new look sat in no drawer."""
from django.test import TestCase
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.billing.models import BillingCounter, CounterShift, ShiftStatus
from apps.opd import services as opd
from apps.opd.models import OpdVisit
from apps.organization.models import DocumentSequence
from apps.patients.models import Patient


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class DeskFeeDrawerTests(TestCase):
    def setUp(self):
        self.rec = mk('drw-rec', RoleType.RECEPTIONIST)
        self.other = mk('drw-rec2', RoleType.RECEPTIONIST)
        self.doctor = DoctorProfile.objects.create(user=mk('drw-doc', RoleType.DOCTOR), license_number='D-1', consultation_fee='200')
        self.p1 = Patient.objects.create(uhid='U-D1', first_name='Nana', last_name='S', date_of_birth='1990-01-01', gender='FEMALE', phone_number='1')
        self.p2 = Patient.objects.create(uhid='U-D2', first_name='Ravi', last_name='K', date_of_birth='1985-01-01', gender='MALE', phone_number='2')
        for code in ('DRW-1', 'DRW-2'):   # desk counters set up by the Billing Admin
            BillingCounter.objects.create(code=code, name=f'{code} desk', station_location='OPD_LOBBY')

    def open_shift(self, user, counter='DRW-1', float_=1000):
        c = APIClient()
        c.force_authenticate(user)
        r = c.post('/api/v1/billing/shifts/open/', {'counter_code': counter, 'opening_float': float_}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        return CounterShift.objects.get(cashier=user, status=ShiftStatus.OPEN)

    def current(self, user):
        c = APIClient()
        c.force_authenticate(user)
        return c.get('/api/v1/billing/shifts/current/').json()

    def issue(self, patient, user=None, **kw):
        return opd.issue_visit(user=user or self.rec, patient=patient, doctor=self.doctor, **kw)

    def desk(self, v):
        v.appointment.refresh_from_db()
        return v.appointment.desk_payment

    # ---- L5: the fee counts in the desk user's drawer

    def test_fee_taken_with_the_token_counts_in_the_open_shift(self):
        shift = self.open_shift(self.rec)
        v = self.issue(self.p1, fee_paid=True, payment_mode='CASH')
        self.assertEqual(self.desk(v).get('shift_id'), str(shift.id))
        cur = self.current(self.rec)
        self.assertEqual(cur['cash_collected'], float(v.fee_amount))
        self.assertEqual(cur['expected_cash_in_drawer'], 1000.0 + float(v.fee_amount))
        self.assertEqual([r['kind'] for r in cur['register']].count('DESK_FEE'), 1)

    def test_fee_collected_after_the_token_counts_in_the_open_shift(self):
        shift = self.open_shift(self.rec)
        v = self.issue(self.p1)
        opd.record_desk_fee(v.id, self.rec, 'UPI', '')
        self.assertEqual(self.desk(v).get('shift_id'), str(shift.id))
        self.assertEqual(self.current(self.rec)['upi_collected'], float(v.fee_amount))

    def test_a_retry_of_a_paid_fee_is_not_counted_twice(self):
        self.open_shift(self.rec)
        v = self.issue(self.p1)
        opd.record_desk_fee(v.id, self.rec, 'CASH', '')
        opd.record_desk_fee(v.id, self.rec, 'CASH', '')
        self.assertEqual(self.current(self.rec)['cash_collected'], float(v.fee_amount))

    def test_another_desks_drawer_is_not_affected(self):
        self.open_shift(self.rec)
        self.open_shift(self.other, counter='DRW-2')
        self.issue(self.p1, fee_paid=True, payment_mode='CASH')
        self.assertEqual(self.current(self.other)['cash_collected'], 0.0)

    # ---- L6: no open shift, no money at the desk

    def test_desk_cannot_take_the_fee_with_the_token_when_no_shift_is_open(self):
        with self.assertRaises(ValidationError) as e:
            self.issue(self.p1, fee_paid=True, payment_mode='CASH')
        self.assertIn('shift', e.exception.detail)
        self.assertFalse(OpdVisit.objects.filter(patient=self.p1).exists())
        self.assertFalse(DocumentSequence.objects.filter(key='OPD-DESK-RECEIPT', value__gt=0).exists())

    def test_desk_cannot_collect_the_fee_later_when_no_shift_is_open(self):
        v = self.issue(self.p1)
        with self.assertRaises(ValidationError) as e:
            opd.record_desk_fee(v.id, self.rec, 'CASH', '')
        self.assertIn('shift', e.exception.detail)
        self.assertNotEqual(OpdVisit.objects.get(id=v.id).fee_status, 'PAID')

    def test_an_unpaid_token_needs_no_shift(self):
        v = self.issue(self.p1)
        self.assertEqual(v.fee_status, 'UNPAID')

    def test_the_token_screen_reports_the_refusal(self):
        c = APIClient()
        c.force_authenticate(self.rec)
        r = c.post('/api/v1/opd/visits/', {'uhid': 'U-D2', 'doctor': str(self.doctor.id), 'fee_paid': True, 'payment_mode': 'CASH'}, format='json')
        self.assertEqual(r.status_code, 400, r.content)
        self.assertIn('shift', r.json())
