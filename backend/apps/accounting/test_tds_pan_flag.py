"""Remaining work D9a (12 Dec 2026): the TDS rate on a doctor's fee needs to know whether the doctor's PAN is linked with
Aadhaar (10% if linked, 20% if not, Income Tax Act s.206AA). Nobody assumes it: the answer comes with the posting or
from the doctor's record (OPD admin › Doctors); with neither, the posting is refused and says what to record."""
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import DoctorProfile, RoleType

from .exceptions import AccountingDomainError
from .models import ConsultantShareBatch, EventStatus
from .services import BillingIntegrationService, ClinicalIntegrationService, EventInboxService

User = get_user_model()


def doctor(username, first, ref, linked):
    u = User.objects.create_user(username=username, email=f'{username}@h.test', password='x', role=RoleType.DOCTOR,
                                 first_name=first, last_name='Rao')
    return DoctorProfile.objects.create(user=u, license_number='MH-1', department='OPD', qualification='MBBS',
                                        staff_ref=ref, pan_aadhaar_linked=linked)


class TdsPanFlagTests(TestCase):
    def setUp(self):
        User.objects.create_user(username='acc_sup_tds', email='tds@h.test', password='x', role=RoleType.ACCOUNTS_SUPERVISOR)
        BillingIntegrationService.ensure_seed_data()
        self.unknown = doctor('dr_unknown', 'Asha', 'stf-u', None)
        self.linked = doctor('dr_linked', 'Bina', 'stf-l', True)
        self.not_linked = doctor('dr_not', 'Chetan', 'stf-n', False)
        self.n = 0

    def send(self, payload):
        self.n += 1
        return EventInboxService.process_incoming_event({
            'event_id': f'evt-tds-{self.n}', 'idempotency_key': f'tds:{self.n}', 'event_type': 'opd.consultation.completed',
            'source_department': 'opd', 'source_reference': f'REF-TDS-{self.n}',
            'business_date': timezone.localdate().isoformat(), 'amount': '1000.00', 'payload': payload})

    def test_new_doctor_record_has_no_answer(self):
        u = User.objects.create_user(username='dr_new', email='dr_new@h.test', password='x', role=RoleType.DOCTOR)
        p = DoctorProfile.objects.create(user=u, license_number='MH-2', department='OPD', qualification='MBBS')
        self.assertIsNone(p.pan_aadhaar_linked)

    def test_unknown_flag_refuses_event(self):
        res = self.send({'doctor_id': 'stf-u', 'doctor_name': 'Dr. Asha Rao'})
        self.assertEqual(res['status'], EventStatus.REJECTED_TECHNICAL, res)
        self.assertEqual(res['error'], "Record whether Dr Asha Rao's PAN is linked with Aadhaar (OPD admin › Doctors) "
                                       "before this fee is posted.")
        res = self.send({'doctor_id': 'stf-nobody', 'doctor_name': 'Dr Who'})   # no record at all: refused the same way
        self.assertEqual(res['status'], EventStatus.REJECTED_TECHNICAL, res)
        self.assertIn('PAN is linked with Aadhaar', res['error'])
        res = self.send({'doctor_id': 'stf-u', 'pan_aadhaar_linked': 'yes'})     # not a yes/no answer: not taken as one
        self.assertEqual(res['status'], EventStatus.REJECTED_TECHNICAL, res)

    def test_linked_10_percent(self):
        res = self.send({'doctor_id': 'stf-l', 'doctor_name': 'Dr. Bina Rao'})        # from the doctor's record
        self.assertEqual(res['status'], EventStatus.PENDING_VALIDATION, res)
        self.assertEqual((res['tds_amount'], res['net_payable']), ('100.00', '900.00'))
        res = self.send({'doctor_id': 'stf-u', 'pan_aadhaar_linked': True})            # sent with the posting
        self.assertEqual(res['tds_amount'], '100.00')
        res = self.send({'doctor_id': str(self.linked.user_id)})                       # the doctor's login id also finds the record
        self.assertEqual(res['tds_amount'], '100.00')

    def test_not_linked_20_percent(self):
        res = self.send({'doctor_id': 'stf-n'})
        self.assertEqual(res['status'], EventStatus.PENDING_VALIDATION, res)
        self.assertEqual((res['tds_amount'], res['net_payable']), ('200.00', '800.00'))
        res = self.send({'doctor_id': 'stf-l', 'pan_aadhaar_linked': False})           # the posting's answer comes first
        self.assertEqual(res['tds_amount'], '200.00')

    def test_batch_refuses_unknown(self):
        doctors = [{'doctor_id': 'stf-l', 'doctor_name': 'Dr Bina Rao', 'gross_amount': '1000.00'},
                   {'doctor_id': 'stf-u', 'doctor_name': 'Dr Asha Rao', 'gross_amount': '500.00'}]
        with self.assertRaisesMessage(AccountingDomainError, "Record whether Dr Asha Rao's PAN is linked with Aadhaar"):
            ClinicalIntegrationService.generate_consultant_share_batch('2026-11-01', '2026-11-30', 'OPD', doctors_data=doctors)
        self.assertFalse(ConsultantShareBatch.objects.exists())   # nothing half-made

    def test_batch_rates_from_answers(self):
        doctors = [{'doctor_id': 'stf-l', 'doctor_name': 'Dr Bina Rao', 'gross_amount': '1000.00'},
                   {'doctor_id': 'stf-n', 'doctor_name': 'Dr Chetan Rao', 'gross_amount': '1000.00'},
                   {'doctor_id': 'stf-u', 'doctor_name': 'Dr Asha Rao', 'gross_amount': '1000.00', 'pan_aadhaar_linked': True}]
        res = ClinicalIntegrationService.generate_consultant_share_batch('2026-11-01', '2026-11-30', 'OPD', doctors_data=doctors)
        self.assertEqual(res['total_tds'], Decimal('400.00'))
        rates = {i.doctor_id: (i.tds_rate, i.pan_aadhaar_linked) for i in ConsultantShareBatch.objects.get().items.all()}
        self.assertEqual(rates, {'stf-l': (Decimal('10.00'), True), 'stf-n': (Decimal('20.00'), False),
                                 'stf-u': (Decimal('10.00'), True)})

    def test_opd_fee_list_records_the_answer(self):
        """OPD admin › Doctors sends the answer in the doctor's fee-list row; a row without it leaves the record alone."""
        from apps.opd.services import apply_tariff
        admin = User.objects.create_user(username='opd_admin_tds', email='oa@h.test', password='x', role=RoleType.HOSPITAL_ADMIN)
        changes = apply_tariff({'doctorTariffs': [{'doctorId': 'stf-u', 'panAadhaarLinked': True},
                                                  {'doctorId': 'stf-n', 'standardFee': 600}]}, admin)
        self.unknown.refresh_from_db()
        self.not_linked.refresh_from_db()
        self.assertTrue(self.unknown.pan_aadhaar_linked)
        self.assertFalse(self.not_linked.pan_aadhaar_linked)             # no answer in the row: unchanged
        self.assertIn('Dr. Asha Rao PAN linked with Aadhaar: not recorded → yes', changes)
        apply_tariff({'doctorTariffs': [{'doctorId': 'stf-u', 'panAadhaarLinked': None}]}, admin)   # "Choose…" again
        self.unknown.refresh_from_db()
        self.assertIsNone(self.unknown.pan_aadhaar_linked)
        apply_tariff({'doctorTariffs': [{'doctorId': 'stf-u', 'panAadhaarLinked': 'yes'}]}, admin)  # not a yes/no answer
        self.unknown.refresh_from_db()
        self.assertIsNone(self.unknown.pan_aadhaar_linked)
