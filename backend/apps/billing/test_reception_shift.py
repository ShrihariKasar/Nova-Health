"""Integration B12 (6 Dec 2026): the reception desk takes OPD fees, so the receptionist and reception supervisor open,
read, close and request a pickup for their OWN counter shift. Before, /billing/shifts/* answered 403 to both and the desk
invented a local "Desk #1" shift instead. Nothing else in billing opens up: no assist mode, no pickup on another drawer,
no supervisor sign-off, and the rest of the cashier workspace stays cashier-only."""
from rest_framework.test import APITestCase

from apps.accounts.models import RoleType, User
from apps.billing.models import BillingCounter, CounterShift, ShiftStatus


class ReceptionCounterShiftTests(APITestCase):
    def setUp(self):
        self.reception = User.objects.create_user(username='rcp12', email='rcp12@h.test', password='x', role=RoleType.RECEPTIONIST)
        self.rsup = User.objects.create_user(username='rsup12', email='rsup12@h.test', password='x', role=RoleType.RECEPTION_SUPERVISOR)
        self.cashier = User.objects.create_user(username='csh12', email='csh12@h.test', password='x', role=RoleType.CASHIER)
        self.nurse = User.objects.create_user(username='nrs12', email='nrs12@h.test', password='x', role=RoleType.NURSE)
        # the desk counter a Billing Admin sets up for reception (OPD lobby); reception never creates one itself
        BillingCounter.objects.create(code='RCP-B12', name='Reception desk', station_location='OPD_LOBBY')
        BillingCounter.objects.create(code='CSH-B12', name='Cashier counter', station_location='OPD_LOBBY')   # Task 4: set up by the Billing Admin

    def open_shift(self, user, counter):
        self.client.force_authenticate(user)
        return self.client.post('/api/v1/billing/shifts/open/', {'counter_code': counter, 'opening_float': 2000}, format='json')

    def test_receptionist_opens_reads_and_closes_own_shift(self):
        r = self.open_shift(self.reception, 'RCP-B12')
        self.assertEqual(r.status_code, 201, r.content)
        shift = CounterShift.objects.get(cashier=self.reception, status=ShiftStatus.OPEN)
        r = self.client.get('/api/v1/billing/shifts/current/')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertNotIn('active', r.json().get('assist', {}) or {})
        r = self.client.post('/api/v1/billing/shifts/close/', {'physical_cash_count': 2000}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        shift.refresh_from_db()
        self.assertNotEqual(shift.status, ShiftStatus.OPEN)

    def test_reception_supervisor_reads_own_shift(self):
        self.client.force_authenticate(self.rsup)
        self.assertEqual(self.client.get('/api/v1/billing/shifts/current/').status_code, 200)

    def test_reception_cannot_touch_another_drawer(self):
        self.assertEqual(self.open_shift(self.cashier, 'CSH-B12').status_code, 201)
        cash_shift = CounterShift.objects.get(cashier=self.cashier, status=ShiftStatus.OPEN)
        for user in (self.reception, self.rsup):
            self.client.force_authenticate(user)
            r = self.client.post('/api/v1/billing/shifts/cash-pickup/', {'shift_id': str(cash_shift.id), 'amount': 100, 'reason': 'x'}, format='json')
            self.assertEqual(r.status_code, 403, r.content)
            r = self.client.post('/api/v1/billing/shifts/close/', {'shift_id': str(cash_shift.id), 'physical_cash_count': 0}, format='json')
            self.assertEqual(r.status_code, 403, r.content)
            r = self.client.post(f'/api/v1/billing/shifts/{cash_shift.id}/supervisor-signoff/', {'action': 'SIGN_OFF'}, format='json')
            self.assertEqual(r.status_code, 403, r.content)
            r = self.client.get('/api/v1/billing/shifts/current/', HTTP_X_BILLING_ASSIST_SHIFT=str(cash_shift.id))
            self.assertEqual(r.status_code, 200)
            self.assertFalse(r.json()['assist']['active'])          # counter mode is for billing supervisors only
        cash_shift.refresh_from_db()
        self.assertEqual(cash_shift.status, ShiftStatus.OPEN)

    def test_rest_of_cashier_workspace_stays_closed_to_reception(self):
        self.client.force_authenticate(self.reception)
        self.assertEqual(self.client.get('/api/v1/billing/cashier/live-queue/').status_code, 403)
        self.assertEqual(self.client.get('/api/v1/billing/shifts/supervisor-board/').status_code, 403)

    def test_other_clinical_roles_still_refused(self):
        self.client.force_authenticate(self.nurse)
        self.assertEqual(self.client.get('/api/v1/billing/shifts/current/').status_code, 403)
        self.assertEqual(self.open_shift(self.nurse, 'NRS-B12').status_code, 403)

    def test_reception_opens_only_an_existing_desk_counter(self):
        """Security review (8 Dec 2026): reception may open only a counter the Billing Admin set up at the OPD lobby; it
        never creates one from what the browser sends, and never takes a pharmacy, IPD or diagnostics counter."""
        from apps.billing.models import BillingCounter
        r = self.open_shift(self.reception, 'MADE-UP-9')
        self.assertEqual(r.status_code, 403, r.content)
        self.assertFalse(BillingCounter.objects.filter(code='MADE-UP-9').exists())
        for code, place in (('PH-1', 'PHARMACY'), ('IPD-1', 'IPD_DESK'), ('DX-1', 'DIAGNOSTICS')):
            BillingCounter.objects.create(code=code, name=code, station_location=place)
            self.assertEqual(self.open_shift(self.rsup, code).status_code, 403, code)
        BillingCounter.objects.create(code='OLD-DESK', name='Old desk', station_location='OPD_LOBBY', is_active=False)
        self.assertEqual(self.open_shift(self.reception, 'OLD-DESK').status_code, 400)      # a closed-down counter stays closed
        self.assertEqual(self.open_shift(self.reception, 'RCP-B12').status_code, 201)
        self.assertFalse(CounterShift.objects.filter(counter__code__in=['PH-1', 'IPD-1', 'DX-1', 'MADE-UP-9']).exists())
