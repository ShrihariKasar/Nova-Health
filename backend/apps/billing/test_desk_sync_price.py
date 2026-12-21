"""Remaining work Task 3 (D2.3, 11 Dec 2026): a front-desk token's fee is priced on the server from the OPD fee master;
the amount the browser sends (totalFee) is ignored and a difference is logged."""
from decimal import Decimal

from rest_framework.test import APITestCase

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.appointments.models import Appointment
from apps.audit.models import AuditLog
from apps.billing.models import BillableChargeItem, BillingCounter, ChargeItemStatus, CounterShift, ShiftStatus
from apps.patients.models import Patient

SYNC = '/api/v1/billing/opd/front-desk/sync'


class DeskSyncBase(APITestCase):
    def setUp(self):
        self.reception = User.objects.create_user(username='rcp-price', password='x', role=RoleType.RECEPTIONIST)
        doc = User.objects.create_user(username='dr.price', password='x', role=RoleType.DOCTOR, first_name='Mira', last_name='Kapoor')
        self.doctor = DoctorProfile.objects.create(user=doc, license_number='MCI-1', department='General', consultation_fee=Decimal('500'))
        Patient.objects.create(uhid='U-PR-1', first_name='Ravi', last_name='N', date_of_birth='1980-01-01', gender='MALE', phone_number='1')
        counter = BillingCounter.objects.create(code='PR-DESK', name='Desk', station_location='OPD_LOBBY')
        CounterShift.objects.create(cashier=self.reception, counter=counter, opening_float=0, status=ShiftStatus.OPEN)
        self.client.force_authenticate(self.reception)

    def token(self, **kw):
        t = {'id': 'pr-1', 'token': 1, 'aptNo': 'APT-PR-1', 'uhid': 'U-PR-1', 'patient': 'Ravi N', 'doctor': 'Dr. Mira Kapoor',
             'room': 'OPD-1', 'time': '10:00', 'type': 'WALK_IN', 'status': 'WAITING', 'feePaid': False, 'totalFee': 1}
        t.update(kw)
        return t

    def sync(self, *tokens):
        r = self.client.post(SYNC, {'tokens': list(tokens)}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        return r.json()


class DeskSyncPriceTests(DeskSyncBase):
    def test_first_sync_uses_server_price(self):
        self.sync(self.token(feePaid=True, paymentMode='CASH'))
        self.assertEqual(Decimal(str(Appointment.objects.get(external_ref='pr-1').desk_payment['quoted_fee'])), Decimal('500'))

    def test_unpaid_sync_charges_server_price(self):
        self.sync(self.token())
        apt = Appointment.objects.get(external_ref='pr-1')
        charge = BillableChargeItem.objects.get(department='OPD', source_reference_id=str(apt.id), status=ChargeItemStatus.PENDING)
        self.assertEqual(charge.unit_price, Decimal('500.00'))

    def test_mismatch_logged(self):
        self.sync(self.token(feePaid=True, paymentMode='CASH'))
        row = AuditLog.objects.get(action='DESK_FEE_MISMATCH')
        self.assertEqual((Decimal(str(row.details['sent'])), Decimal(str(row.details['priced']))), (Decimal('1'), Decimal('500')))

    def test_unpaid_then_paid_keeps_the_first_server_price(self):
        """The first sync made the visit, so registration is no longer 'due': the price is decided once."""
        self.sync(self.token())
        self.sync(self.token(feePaid=True, paymentMode='CASH', totalFee=9))
        self.assertEqual(Decimal(str(Appointment.objects.get(external_ref='pr-1').desk_payment['quoted_fee'])), Decimal('500'))

    def test_unknown_doctor_cannot_take_money(self):
        body = self.sync(self.token(doctor='Dr. Nobody', feePaid=True, paymentMode='CASH', totalFee=50))
        self.assertEqual((body['synced'], len(body['errors'])), (0, 1))
        self.assertIn('not known', body['errors'][0]['error'])

    def test_unknown_doctor_unpaid_makes_no_charge(self):
        body = self.sync(self.token(doctor='Dr. Nobody'))
        self.assertEqual(body['results'][0]['charge'], 'NO_DOCTOR')
        apt = Appointment.objects.get(external_ref='pr-1')
        self.assertFalse(BillableChargeItem.objects.filter(department='OPD', source_reference_id=str(apt.id)).exists())


class DeskSyncReviewTests(DeskSyncBase):
    """Security review (12 Dec 2026), item R3: the token type cannot pick a cheaper price, the doctor must match
    exactly, and an unpriced token can still have its doctor corrected."""
    def setUp(self):
        super().setUp()
        self.doctor.follow_up_fee = Decimal('200')
        self.doctor.save(update_fields=['follow_up_fee'])

    def test_follow_up_with_no_earlier_visit_priced_as_new(self):
        self.sync(self.token(type='FOLLOW_UP', feePaid=True, paymentMode='CASH'))
        apt = Appointment.objects.get(external_ref='pr-1')
        self.assertEqual((Decimal(str(apt.desk_payment['quoted_fee'])), apt.type), (Decimal('500'), 'WALK_IN'))

    def test_genuine_follow_up_keeps_the_follow_up_price(self):
        from datetime import timedelta
        from django.utils import timezone
        from apps.opd.models import OpdVisit
        OpdVisit.objects.create(visit_number='V-PR-0', token_number=1, visit_date=timezone.localdate() - timedelta(days=3),
                                patient=Patient.objects.get(uhid='U-PR-1'), doctor=self.doctor, status='COMPLETED')
        self.sync(self.token(type='FOLLOW_UP', feePaid=True, paymentMode='CASH'))
        apt = Appointment.objects.get(external_ref='pr-1')
        self.assertEqual((Decimal(str(apt.desk_payment['quoted_fee'])), apt.type), (Decimal('200'), 'FOLLOW_UP'))

    def test_last_name_only_is_not_a_match(self):
        body = self.sync(self.token(doctor='Dr. Kapoor', feePaid=True, paymentMode='CASH'))
        self.assertEqual((body['synced'], len(body['errors'])), (0, 1))

    def test_unpriced_token_can_have_its_doctor_corrected(self):
        self.sync(self.token(doctor='Dr. Nobody'))
        self.sync(self.token(feePaid=True, paymentMode='CASH'))
        apt = Appointment.objects.get(external_ref='pr-1')
        self.assertEqual((apt.doctor, Decimal(str(apt.desk_payment['quoted_fee'])), apt.desk_payment['paid']), (self.doctor, Decimal('500'), True))


    def test_two_word_first_name_matches(self):
        # Step 19 B4: 'Dr. Anil Kumar Menon' is first name 'Anil Kumar' + last name 'Menon'
        u = User.objects.create_user(username='dr.akm', password='x', role=RoleType.DOCTOR, first_name='Anil Kumar', last_name='Menon')
        akm = DoctorProfile.objects.create(user=u, license_number='MCI-2', department='Cardiology', consultation_fee=Decimal('700'))
        body = self.sync(self.token(doctor='Dr. Anil Kumar Menon (Cardiology)', feePaid=True, paymentMode='CASH'))
        self.assertEqual((body['synced'], body['errors']), (1, []))
        apt = Appointment.objects.get(external_ref='pr-1')
        self.assertEqual((apt.doctor, Decimal(str(apt.desk_payment['quoted_fee']))), (akm, Decimal('700')))

    def test_follow_up_kept_while_the_doctor_is_unknown(self):
        # Step 19 B5: no downgrade to a new visit before the doctor is known; decided once the desk names the doctor
        from datetime import timedelta
        from django.utils import timezone
        from apps.opd.models import OpdVisit
        OpdVisit.objects.create(visit_number='V-PR-9', token_number=1, visit_date=timezone.localdate() - timedelta(days=3),
                                patient=Patient.objects.get(uhid='U-PR-1'), doctor=self.doctor, status='COMPLETED')
        self.sync(self.token(type='FOLLOW_UP', doctor='Dr. Nobody'))
        self.assertEqual(Appointment.objects.get(external_ref='pr-1').type, 'FOLLOW_UP')
        self.sync(self.token(type='FOLLOW_UP', feePaid=True, paymentMode='CASH'))
        apt = Appointment.objects.get(external_ref='pr-1')
        self.assertEqual((apt.type, Decimal(str(apt.desk_payment['quoted_fee']))), ('FOLLOW_UP', Decimal('200')))

class DeskSyncRoleModeTests(DeskSyncBase):
    """Security review (12 Dec 2026), item R4: only the reception desk marks a fee paid through the sync (a cashier
    collects through a Payment), and the payment mode is cash, UPI or card on every desk path."""
    def test_cashier_cannot_mark_paid(self):
        self.sync(self.token())
        cashier = User.objects.create_user(username='csh-r4', password='x', role=RoleType.CASHIER)
        self.client.force_authenticate(cashier)
        body = self.sync(self.token(feePaid=True, paymentMode='CASH'))
        self.assertEqual((body['synced'], len(body['errors'])), (0, 1))
        apt = Appointment.objects.get(external_ref='pr-1')
        self.assertFalse(apt.desk_payment.get('paid'))
        self.assertTrue(BillableChargeItem.objects.filter(department='OPD', source_reference_id=str(apt.id), status=ChargeItemStatus.PENDING).exists())

    def test_unknown_mode_refused(self):
        body = self.sync(self.token(feePaid=True, paymentMode='GOLD'))
        self.assertEqual((body['synced'], len(body['errors'])), (0, 1))
        self.assertIn('cash, UPI or card', body['errors'][0]['error'])

    def test_lower_case_mode_is_kept_upper(self):
        self.sync(self.token(feePaid=True, paymentMode='upi'))
        self.assertEqual(Appointment.objects.get(external_ref='pr-1').desk_payment['mode'], 'UPI')

    def test_visit_screen_refuses_unknown_mode(self):
        r = self.client.post('/api/v1/opd/visits/', {'uhid': 'U-PR-1', 'doctor': str(self.doctor.id), 'fee_paid': True,
                                                     'payment_mode': 'GOLD'}, format='json')
        self.assertEqual(r.status_code, 400, r.content)
