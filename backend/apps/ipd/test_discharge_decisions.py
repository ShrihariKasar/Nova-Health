"""Discharge decisions of 5 Nov 2026.

D1: the treating consultant (admitting doctor or operating surgeon) authorises the clinical discharge whatever their
department; only doctors sign it; who, when and on what basis is recorded; the other gates are unchanged.
D2: the admission date is the first billable bed-day (a same-day stay is one bed-day); discharge-time billing adds only
the bed-days the daily job has not charged."""
from datetime import timedelta
from decimal import Decimal

from django.utils import timezone
from django.test import override_settings
from rest_framework.test import APITestCase

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.audit.models import AuditLog
from apps.billing.models import IPDRunningLedger, IPDRunningLedgerItemType
from apps.billing.services import IPDRunningLedgerService
from apps.ipd import test_phase8                       # the discharge set-up only (module import: its tests do not re-run)
from apps.ipd.models import AdmissionStatus
from apps.ipd.services import InpatientDischargeService

Base = test_phase8.IPDPhase8DischargeAndMRDTests


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@h.test', password='x', role=role, first_name=name.title(), last_name='T')


class TreatingConsultantTests(APITestCase):
    setUp = Base.setUp

    def setUp_consultant(self):
        """An orthopaedic surgeon from another department admits the patient (no IPD posting)."""
        self.ortho = mk('ortho_c', RoleType.SURGEON)
        self.ortho_profile = DoctorProfile.objects.create(user=self.ortho, license_number='ORTHO-1', department='Orthopaedics', qualification='MS')
        self.admission.admitting_doctor = self.ortho_profile
        self.admission.save(update_fields=['admitting_doctor'])

    def clinical(self, who):
        self.client.force_authenticate(user=who)
        return self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/discharge-clearance/clinical/',
                                {'finalDiagnosis': 'Resolved', 'signNow': True}, format='json')

    def test_treating_consultant_signs_without_an_ipd_posting_and_it_is_recorded(self):
        self.setUp_consultant()
        r = self.clinical(self.ortho)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(r.data['clinicalCleared'])
        log = AuditLog.objects.get(action='IPD_CLINICAL_DISCHARGE_AUTHORISED', entity_id=str(self.admission.id))
        self.assertEqual((log.performed_by, log.details['basis']), (self.ortho, 'TREATING_CONSULTANT'))
        self.assertTrue(log.details['at'])
        # the other gates are unchanged: Billing still refuses until the ward's nursing clearance is given
        # (since 24 Nov 2026 Pharmacy no longer approves a discharge)
        self.client.force_authenticate(user=self.cashier_user)
        res = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/discharge-clearance/financial/', {}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('Nursing NOC', res.data['error'])
        self.assertNotIn('Pharmacy NOC', res.data['error'])

    def test_another_departments_doctor_who_is_not_treating_is_refused(self):
        self.setUp_consultant()
        stranger = mk('other_c', RoleType.SURGEON)
        DoctorProfile.objects.create(user=stranger, license_number='OTH-1', department='ENT', qualification='MS')
        self.assertEqual(self.clinical(stranger).status_code, 403)
        # the treating consultant opens their own patient (care team, doctor-access Phase 2, 6 Nov 2026) but not the
        # rest of IPD without a posting
        self.client.force_authenticate(user=self.ortho)
        self.assertEqual(self.client.get(f'/api/v1/ipd/admissions/{self.admission.id}').status_code, 200)
        self.assertEqual(self.client.get('/api/v1/ipd/admissions/').status_code, 403)
        self.client.force_authenticate(user=stranger)
        self.assertEqual(self.client.get(f'/api/v1/ipd/admissions/{self.admission.id}').status_code, 403)

    def test_only_doctors_sign_the_clinical_discharge(self):
        self.assertEqual(self.clinical(self.nurse_user).status_code, 403)          # an IPD nurse is a member, not a signer
        self.assertEqual(self.clinical(self.cashier_user).status_code, 403)
        self.assertEqual(self.clinical(self.doc_user).status_code, 200)             # the IPD doctor still signs
        log = AuditLog.objects.get(action='IPD_CLINICAL_DISCHARGE_AUTHORISED')
        self.assertEqual(log.details['basis'], 'TREATING_CONSULTANT')                # doc_user admitted this patient


# F9 + F14 (14 Dec 2026): these pin the demo's built-in IPD rates (the bed's own rate, nursing 500, rounds 600); a client
# hospital charges only what Billing priced (billing.test_ipd_price_lines)
@override_settings(HMS_INSTANCE='demo', HMS_MULTI_HOSPITAL=False)
class SameDayBedChargeTests(APITestCase):
    setUp = Base.setUp
    NURSING_DONE = Base.NURSING_DONE

    def bed_days(self):
        return sorted(IPDRunningLedger.objects.filter(admission=self.admission, item_type=IPDRunningLedgerItemType.BED_TARIFF)
                      .values_list('date', flat=True))

    def test_same_day_stay_is_one_bed_day(self):
        IPDRunningLedger.objects.filter(admission=self.admission).delete()
        self.admission.admission_date = timezone.now()
        self.admission.save(update_fields=['admission_date'])
        added = IPDRunningLedgerService.accrue_missing_bed_days(self.admission)
        self.assertEqual(self.bed_days(), [timezone.localdate()])
        self.assertEqual({e.item_type for e in added}, {'BED_TARIFF', 'NURSING_CARE', 'RESIDENT_ROUNDS'})
        self.assertEqual(IPDRunningLedgerService.accrue_missing_bed_days(self.admission), [])   # never twice

    def test_only_missing_days_are_added_and_the_daily_job_is_respected(self):
        # admitted 3 days ago; the daily job charged day 1 only (set-up). Billable: admission day to the day before discharge.
        start = timezone.localtime(self.admission.admission_date).date()
        InpatientDischargeService.initiate_discharge(self.admission.id, user=self.doc_user)     # discharge starts today
        today = timezone.localdate()
        self.assertEqual(self.bed_days(), [start + timedelta(days=i) for i in range((today - start).days)])
        self.assertEqual(IPDRunningLedger.objects.filter(admission=self.admission, item_type='BED_TARIFF', date=start).count(), 1)
        rate = IPDRunningLedger.objects.filter(admission=self.admission, item_type='BED_TARIFF').exclude(date=start).first().amount
        self.assertEqual(rate, Decimal('1800.00'))                                           # the bed's own tariff
        # the daily job running later does not charge those days again
        for d in self.bed_days():
            IPDRunningLedgerService.accrue_daily_bed_tariffs(target_date=d)
        self.assertEqual(len(self.bed_days()), (today - start).days)

    def test_financial_gate_charges_the_missing_day_before_checking_the_balance(self):
        IPDRunningLedger.objects.filter(admission=self.admission).delete()
        self.admission.admission_date = timezone.now()
        self.admission.save(update_fields=['admission_date'])
        InpatientDischargeService.initiate_discharge(self.admission.id, user=self.doc_user)
        self.assertEqual(len(self.bed_days()), 1)                       # charged when discharge started
        InpatientDischargeService.update_clinical_gate(self.admission.id, user=self.doc_user, data={'signNow': True})
        Base.clear_nocs(self)
        Base.settle_bill(self)                                         # the cashier collects what the bill shows
        InpatientDischargeService.update_financial_gate(self.admission.id, user=self.cashier_user)
        self.admission.refresh_from_db()
        self.assertEqual(len(self.bed_days()), 1)
        self.assertEqual(self.admission.gate_clearance.billing_cleared, True)
