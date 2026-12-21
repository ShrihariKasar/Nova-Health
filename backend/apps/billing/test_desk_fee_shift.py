"""Integration B13 (6 Dec 2026): an OPD fee the reception desk takes counts in that desk user's open counter shift.
Before, desk fees lived only on the visit (desk_payment), so the server expected just the opening float in a desk
drawer and every honest closing count showed as an excess on the billing supervisor's board."""
from decimal import Decimal

from rest_framework.test import APITestCase

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.appointments.models import Appointment
from apps.billing.models import BillingCounter, CounterShift, ShiftStatus, VarianceStatus

SYNC = '/api/v1/billing/opd/front-desk/sync'


class DeskFeeInShiftTests(APITestCase):
    def setUp(self):
        self.reception = User.objects.create_user(username='rcp13', email='rcp13@h.test', password='x', role=RoleType.RECEPTIONIST)
        self.other = User.objects.create_user(username='rcp13b', email='rcp13b@h.test', password='x', role=RoleType.RECEPTIONIST)
        # Task 3 (11 Dec 2026): fees come from the OPD fee master, so each amount these tests use is a doctor's fee
        for first, fee in (('Asha', 500), ('Uma', 300), ('Cara', 200)):
            u = User.objects.create_user(username=f'dr-{first.lower()}', password='x', role=RoleType.DOCTOR, first_name=first, last_name='Fee')
            DoctorProfile.objects.create(user=u, license_number=f'L-{first}', department='General', consultation_fee=Decimal(fee))
        for code in ('RCP-13', 'RCP-13B'):   # desk counters set up by the Billing Admin (reception never creates one)
            BillingCounter.objects.create(code=code, name=f'{code} desk', station_location='OPD_LOBBY')

    def token(self, ref, **kw):
        t = {'id': ref, 'token': 1, 'aptNo': f'APT-{ref}', 'uhid': f'UHID-{ref}', 'patient': 'Sunil Joshi', 'doctor': 'Dr. Nobody',
             'room': 'OPD-1', 'time': '10:30', 'type': 'WALK_IN', 'status': 'WAITING', 'feePaid': False, 'totalFee': 500}
        t.update(kw)
        if 'doctor' not in kw:
            t['doctor'] = {500: 'Dr. Asha Fee', 300: 'Dr. Uma Fee', 200: 'Dr. Cara Fee'}[t['totalFee']]
        return t

    def open_shift(self, user, counter='RCP-13', float_=1000):
        self.client.force_authenticate(user)
        r = self.client.post('/api/v1/billing/shifts/open/', {'counter_code': counter, 'opening_float': float_}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        return CounterShift.objects.get(cashier=user, status=ShiftStatus.OPEN)

    def sync(self, user, *tokens):
        self.client.force_authenticate(user)
        r = self.client.post(SYNC, {'tokens': list(tokens)}, format='json')
        self.assertEqual(r.status_code, 200, r.content)

    def current(self, user):
        self.client.force_authenticate(user)
        return self.client.get('/api/v1/billing/shifts/current/').json()

    def legacy_paid(self, token):
        """A fee already recorded as paid with no shift (taken before 9 Dec 2026, when the desk needed none). Written
        on the record directly: no live path records a paid fee without a drawer any more (review R4, 12 Dec 2026)."""
        self.sync(self.reception, {**token, 'feePaid': False})
        apt = Appointment.objects.get(external_ref=token['id'])
        apt.desk_payment = {**apt.desk_payment, 'paid': True, 'mode': token.get('paymentMode') or 'CASH'}
        apt.save(update_fields=['desk_payment'])
        self.assertNotIn('shift_id', Appointment.objects.get(external_ref=token['id']).desk_payment)

    def test_desk_fees_count_in_the_open_shift_by_tender(self):
        shift = self.open_shift(self.reception)
        self.sync(self.reception, self.token('t-cash', feePaid=True, paymentMode='CASH', invoiceNo='INV-1'),
                  self.token('t-upi', feePaid=True, paymentMode='UPI', totalFee=300),
                  self.token('t-card', feePaid=True, paymentMode='CARD', totalFee=200),
                  self.token('t-due'))
        apt = Appointment.objects.get(external_ref='t-cash')
        self.assertEqual(apt.desk_payment.get('shift_id'), str(shift.id))
        self.assertNotIn('shift_id', Appointment.objects.get(external_ref='t-due').desk_payment)
        cur = self.current(self.reception)
        self.assertEqual((cur['cash_collected'], cur['upi_collected'], cur['card_collected']), (500.0, 300.0, 200.0))
        self.assertEqual(cur['expected_cash_in_drawer'], 1500.0)
        self.assertEqual(cur['total_collected'], 1000.0)
        kinds = [r['kind'] for r in cur['register']]
        self.assertEqual(kinds.count('DESK_FEE'), 3)

    def test_resync_keeps_the_first_shift_and_does_not_double_count(self):
        shift = self.open_shift(self.reception)
        paid = self.token('t-1', feePaid=True, paymentMode='CASH')
        self.sync(self.reception, paid)
        self.sync(self.reception, {**paid, 'status': 'COMPLETED'})
        self.assertEqual(Appointment.objects.get(external_ref='t-1').desk_payment['shift_id'], str(shift.id))
        self.assertEqual(self.current(self.reception)['cash_collected'], 500.0)

    def test_fee_taken_without_an_open_shift_is_refused(self):
        """Step 3 OPD (9 Dec 2026): like the token screens (L6), the old sync takes no money at a desk with no shift
        open. The token is refused (reported in errors); other tokens in the batch still sync."""
        self.client.force_authenticate(self.reception)
        r = self.client.post(SYNC, {'tokens': [self.token('t-none', feePaid=True, paymentMode='CASH'), self.token('t-due')]}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        body = r.json()
        self.assertEqual(body['synced'], 1)
        self.assertEqual([e['token'] for e in body['errors']], ['t-none'])
        self.assertIn('counter shift', body['errors'][0]['error'])
        self.assertFalse(Appointment.objects.filter(external_ref='t-none').exists())
        self.assertTrue(Appointment.objects.filter(external_ref='t-due').exists())
        self.open_shift(self.reception)
        self.assertEqual(self.current(self.reception)['cash_collected'], 0.0)

    def test_an_unpaid_token_needs_no_shift(self):
        self.sync(self.reception, self.token('t-owe'))
        self.assertFalse(Appointment.objects.get(external_ref='t-owe').desk_payment['paid'])

    def test_another_desks_shift_is_not_affected(self):
        self.open_shift(self.reception)
        self.open_shift(self.other, counter='RCP-13B')
        self.sync(self.reception, self.token('t-mine', feePaid=True, paymentMode='CASH'))
        self.assertEqual(self.current(self.other)['cash_collected'], 0.0)
        self.assertEqual(self.current(self.reception)['cash_collected'], 500.0)

    def test_a_cashier_cannot_mark_a_desk_fee_paid(self):
        """Review R4 (12 Dec 2026): a cashier's sync used to mark the fee paid with no money in any drawer; now refused
        (the cashier collects it through a Payment)."""
        cashier = User.objects.create_user(username='csh13', email='csh13@h.test', password='x', role=RoleType.CASHIER)
        BillingCounter.objects.create(code='CSH-13', name='Cashier counter', station_location='OPD_LOBBY')   # Task 4: set up by the Billing Admin
        self.open_shift(cashier, counter='CSH-13')
        self.client.force_authenticate(cashier)
        body = self.client.post(SYNC, {'tokens': [self.token('t-csh', feePaid=True, paymentMode='CASH')]}, format='json').json()
        self.assertEqual((body['synced'], len(body['errors'])), (0, 1))
        self.assertFalse(Appointment.objects.filter(external_ref='t-csh').exists())
        self.assertEqual(self.current(cashier)['cash_collected'], 0.0)

    def test_closing_with_float_plus_desk_cash_matches(self):
        shift = self.open_shift(self.reception)
        self.sync(self.reception, self.token('t-c', feePaid=True, paymentMode='CASH'),
                  self.token('t-u', feePaid=True, paymentMode='UPI', totalFee=300))
        self.client.force_authenticate(self.reception)
        r = self.client.post('/api/v1/billing/shifts/close/', {'physical_cash_count': 1500, 'upi_total': 300}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        shift.refresh_from_db()
        self.assertEqual(shift.variance_status, VarianceStatus.GREEN_MATCH)
        self.assertEqual(shift.system_expected_cash, Decimal('1500.00'))

    def test_a_fee_paid_with_no_open_shift_never_lands_in_a_later_shift(self):
        """Security review (8 Dec 2026): the stamp is decided once, when the fee is first taken; a re-sync later, by
        anyone with an open shift, must not pull that old fee into their drawer."""
        paid = self.token('t-late', feePaid=True, paymentMode='CASH')
        self.legacy_paid(paid)                                          # taken while no shift was open
        self.open_shift(self.reception)
        self.sync(self.reception, {**paid, 'status': 'COMPLETED'})      # re-sent later from a desk with an open shift
        self.assertNotIn('shift_id', Appointment.objects.get(external_ref='t-late').desk_payment)
        self.assertEqual(self.current(self.reception)['cash_collected'], 0.0)

    def test_a_paid_fee_keeps_its_amount_and_mode_on_every_resync(self):
        """Security review: once a fee is recorded as paid, a re-sync cannot raise its amount or switch its mode (that
        would change the cash the drawer is expected to hold)."""
        self.open_shift(self.reception)
        paid = self.token('t-fixed', feePaid=True, paymentMode='CASH', totalFee=500)
        self.sync(self.reception, paid)
        self.sync(self.reception, {**paid, 'totalFee': 5000, 'paymentMode': 'UPI'})
        desk = Appointment.objects.get(external_ref='t-fixed').desk_payment
        self.assertEqual((Decimal(str(desk['quoted_fee'])), desk['mode']), (Decimal('500'), 'CASH'))
        cur = self.current(self.reception)
        self.assertEqual((cur['cash_collected'], cur['upi_collected'], cur['expected_cash_in_drawer']), (500.0, 0.0, 1500.0))

    def test_a_paid_fee_cannot_be_unpaid_and_taken_again(self):
        """Security re-review (8 Dec 2026): a later sync saying 'not paid' must not wipe the recorded payment, put the
        fee back on the cashier's list, or let a following 'paid' sync stamp a new amount into today's shift."""
        paid = self.token('t-undo', feePaid=True, paymentMode='CASH', totalFee=500)
        self.legacy_paid(paid)                                          # taken while no shift was open
        self.open_shift(self.reception)
        self.sync(self.reception, {**paid, 'feePaid': False, 'paymentMode': 'UNPAID'})
        apt = Appointment.objects.get(external_ref='t-undo')
        self.assertTrue(apt.desk_payment['paid'])
        self.assertEqual((Decimal(str(apt.desk_payment['quoted_fee'])), apt.desk_payment['mode']), (Decimal('500'), 'CASH'))
        from apps.billing.models import BillableChargeItem, ChargeItemStatus
        self.assertFalse(BillableChargeItem.objects.filter(source_reference_id=str(apt.id), status=ChargeItemStatus.PENDING).exists())
        self.sync(self.reception, {**paid, 'totalFee': 5000})
        desk = Appointment.objects.get(external_ref='t-undo').desk_payment
        self.assertNotIn('shift_id', desk)
        self.assertEqual(Decimal(str(desk['quoted_fee'])), Decimal('500'))
        self.assertEqual(self.current(self.reception)['cash_collected'], 0.0)
