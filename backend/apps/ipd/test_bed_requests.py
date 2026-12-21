"""Bed-management plan Phase 4 (decisions D2, D8, D9; 10 Nov 2026): bed requests, reservations and admission.
The desk asks; the Ward Manager reserves (own wards); admission uses the reservation. Reservations last 4 hours and are
extended only with a reason; expiry frees the bed (never a patient's). ED staff may admit straight into a free bed with
a reason and the receiving staff; the Ward Manager confirms the handover. Never into an occupied, dirty, maintenance or
reserved bed."""
from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.emergency.testing import assign_ed
from apps.organization.models import Bed, BedStatus, Building, Floor, Ward
from apps.patients.models import Patient

from .bed_requests import expire_due
from .models import AdmissionReferralAdvice, BedRequest, InpatientAdmission, WardManagerAssignment
from .testing import assign_ipd

URL = '/api/v1/ipd/bed-requests'


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


def patient(n):
    return Patient.objects.create(uhid=f'UHID-BR-{n}', first_name=f'Pat{n}', last_name='Test', gender='MALE', date_of_birth='1970-01-01')


class BedRequestTests(TestCase):
    def setUp(self):
        from apps.ipd.testing import price_bed_types
        price_bed_types()   # a client hospital admits only into beds Billing has priced
        self.ipd_admin, self.wm, self.desk = mk('ipdadmin', RoleType.DEPARTMENT_ADMIN), mk('wm', RoleType.WARD_MANAGER), mk('desk', RoleType.RECEPTIONIST)
        self.ipd_nurse = mk('ipdnurse', RoleType.NURSE)
        assign_ipd(self.ipd_admin, self.ipd_nurse)
        f = Floor.objects.create(building=Building.objects.create(code='B1', name='Block One'), code='F1', level=1)
        self.w1 = Ward.objects.create(floor=f, code='W1', name='Ward One', planned_beds=4)
        self.w2 = Ward.objects.create(floor=f, code='W2', name='Ward Two', planned_beds=1)
        WardManagerAssignment.objects.create(ward=self.w1, user=self.wm, assigned_by=self.ipd_admin)
        self.b1, self.b2 = Bed.objects.create(bed_number='W1-B01', ward=self.w1), Bed.objects.create(bed_number='W1-B02', ward=self.w1)
        self.other = Bed.objects.create(bed_number='W2-B01', ward=self.w2)
        self.p1, self.p2 = patient(1), patient(2)

    def as_(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def post(self, u, **data):
        return self.as_(u).post(URL, data, format='json')

    def admit(self, u, p, bed, **extra):
        return self.as_(u).post('/api/v1/ipd/admissions', {'patientId': str(p.id), 'bedId': str(bed.id), 'admittingDiagnosis': 'Pneumonia',
                                                          'advanceAmountPaid': 0, **extra}, format='json')

    def request(self, p=None, by=None):
        r = self.post(by or self.desk, action='create', patient_id=str((p or self.p1).id), urgency='URGENT', wanted_ward_type='General Ward')
        self.assertEqual(r.status_code, 200, r.content)
        return BedRequest.objects.get(patient=p or self.p1, status='OPEN')

    def reserve(self, req, bed, by=None):
        return self.post(by or self.wm, action='reserve', request_id=str(req.id), bed_id=str(bed.id))

    def test_request_reserve_admit(self):
        req = self.request()
        self.assertEqual(self.post(self.desk, action='create', patient_id=str(self.p1.id)).status_code, 400)   # one live request
        self.assertEqual(self.reserve(req, self.b1, by=self.desk).status_code, 403)       # the desk never reserves
        self.assertEqual(self.reserve(req, self.other).status_code, 403)                  # not the Ward Manager's ward
        r = self.reserve(req, self.b1)
        self.assertEqual(r.status_code, 200, r.content)
        self.b1.refresh_from_db()
        self.assertEqual(self.b1.status, BedStatus.RESERVED)
        row = r.json()['requests'][0]
        self.assertEqual((row['status'], row['bed']['number'], row['expiringSoon']), ('RESERVED', 'W1-B01', False))
        # admission rules
        self.assertEqual(self.admit(self.desk, self.p1, self.b2).status_code, 400)                            # free bed, no override
        self.assertEqual(self.admit(self.desk, self.p1, self.b1).status_code, 400)                            # reserved: name the reservation
        self.assertEqual(self.admit(self.desk, self.p2, self.b1, bedRequestId=str(req.id)).status_code, 400)  # someone else's reservation
        r = self.admit(self.desk, self.p1, self.b1, bedRequestId=str(req.id))
        self.assertEqual(r.status_code, 201, r.data)
        req.refresh_from_db()
        self.b1.refresh_from_db()
        self.assertEqual((req.status, str(req.admission_id), self.b1.status), ('USED', r.data['id'], BedStatus.OCCUPIED))
        self.assertEqual(self.post(self.desk, action='create', patient_id=str(self.p1.id)).status_code, 400)  # already admitted
        self.assertTrue(AuditLog.objects.filter(action='BED_RESERVATION_USED').exists())

    def test_dirty_and_maintenance_beds_are_never_taken(self):
        for st in (BedStatus.DIRTY_CLEANING, BedStatus.MAINTENANCE, BedStatus.OCCUPIED):
            self.b2.status = st
            self.b2.save()
            self.assertEqual(self.reserve(self.request(), self.b2).status_code, 400)
            BedRequest.objects.filter(patient=self.p1).delete()

    def test_two_people_reserving_the_same_bed(self):
        r1, r2 = self.request(self.p1), self.request(self.p2)
        self.assertEqual(self.reserve(r1, self.b1).status_code, 200)
        r = self.reserve(r2, self.b1, by=self.ipd_admin)
        self.assertEqual(r.status_code, 400)
        self.assertIn('reserved', r.json()['error'])
        self.assertEqual(self.reserve(r1, self.b2).status_code, 400)                # a request holds one bed

    def test_expiry_and_extension(self):
        req = self.request()
        self.reserve(req, self.b1)
        req.refresh_from_db()
        BedRequest.objects.filter(id=req.id).update(expires_at=timezone.now() + timedelta(minutes=10))
        self.assertTrue(self.as_(self.wm).get(URL).json()['requests'][0]['expiringSoon'])   # the Ward Manager is warned
        self.assertEqual(self.as_(self.wm).get(URL).json()['alerts']['expiringSoon'], 1)
        self.assertEqual(self.post(self.desk, action='extend', request_id=str(req.id), reason='Family on the way').status_code, 403)
        self.assertEqual(self.post(self.wm, action='extend', request_id=str(req.id), reason='no').status_code, 400)
        self.assertEqual(self.post(self.wm, action='extend', request_id=str(req.id), reason='Family on the way').status_code, 200)
        req.refresh_from_db()
        self.assertGreater(req.expires_at, timezone.now() + timedelta(hours=4))
        self.assertEqual(len(req.extensions), 1)
        # time runs out: the request expires and the bed is free again
        BedRequest.objects.filter(id=req.id).update(expires_at=timezone.now() - timedelta(minutes=1))
        self.assertEqual(expire_due(), 1)
        req.refresh_from_db()
        self.b1.refresh_from_db()
        self.assertEqual((req.status, self.b1.status), ('EXPIRED', BedStatus.AVAILABLE))
        self.assertEqual(self.admit(self.desk, self.p1, self.b1, bedRequestId=str(req.id)).status_code, 400)

    def test_expiry_never_frees_a_bed_with_a_patient(self):
        req = self.request()
        self.reserve(req, self.b1)
        InpatientAdmission.objects.create(admission_number='IPD-X-1', patient=self.p2, status='ADMITTED', bed=self.b1, admission_date=timezone.now())
        BedRequest.objects.filter(id=req.id).update(expires_at=timezone.now() - timedelta(minutes=1))
        expire_due()
        self.b1.refresh_from_db()
        self.assertEqual(self.b1.status, BedStatus.RESERVED)                          # left for the ward to sort out
        self.assertFalse(AuditLog.objects.get(action='BED_RESERVATION_EXPIRED').details['bed_freed'])

    def test_cancel_frees_the_bed(self):
        req = self.request()
        self.reserve(req, self.b1)
        self.assertEqual(self.post(mk('other', RoleType.RECEPTIONIST), action='cancel', request_id=str(req.id), reason='Patient went home').status_code, 403)
        self.assertEqual(self.post(self.desk, action='cancel', request_id=str(req.id), reason='Patient went home').status_code, 200)
        self.b1.refresh_from_db()
        req.refresh_from_db()
        self.assertEqual((req.status, self.b1.status), ('CANCELLED', BedStatus.AVAILABLE))

    def test_reserving_from_a_referral(self):
        ref = AdmissionReferralAdvice.objects.create(patient=self.p2, referral_source='EMERGENCY', priority='STAT_EMERGENCY',
                                                     recommended_ward_type='ICU Ward', status='PENDING_ADMISSION')
        q = self.as_(self.wm).get(URL).json()
        self.assertEqual([x['id'] for x in q['referrals']], [str(ref.id)])
        self.assertEqual(q['alerts']['waiting'], 1)
        r = self.post(self.wm, action='reserve', referral_id=str(ref.id), bed_id=str(self.b2.id))
        self.assertEqual(r.status_code, 200, r.content)
        req = BedRequest.objects.get(patient=self.p2)
        self.assertEqual((req.status, req.urgency, req.wanted_ward_type, req.referral_id), ('RESERVED', 'STAT_EMERGENCY', 'ICU Ward', ref.id))
        self.assertEqual(r.json()['referrals'], [])                                    # no longer listed twice

    def test_ed_emergency_admission_and_handover(self):
        ed_nurse, ed_cashier = mk('ednurse', RoleType.NURSE), mk('edcash', RoleType.CASHIER)
        assign_ed(ed_nurse, ed_cashier)
        ok = {'emergencyOverride': {'reason': 'Septic shock, needs ICU now', 'receivingStaffId': str(self.ipd_nurse.id)}}
        self.assertEqual(self.admit(ed_cashier, self.p1, self.b2, **ok).status_code, 403)          # not an ED admitter
        self.assertEqual(self.admit(self.desk, self.p1, self.b2, **ok).status_code, 403)           # desk: no override
        self.assertEqual(self.admit(ed_nurse, self.p1, self.b2, emergencyOverride={'reason': 'x', 'receivingStaffId': str(self.ipd_nurse.id)}).status_code, 400)
        self.assertEqual(self.admit(ed_nurse, self.p1, self.b2, emergencyOverride={'reason': 'Septic shock', 'receivingStaffId': str(ed_cashier.id)}).status_code, 400)
        self.assertEqual(self.admit(ed_nurse, self.p1, self.b2).status_code, 403)                  # ED staff only by override
        self.b1.status = BedStatus.DIRTY_CLEANING
        self.b1.save()
        self.assertEqual(self.admit(ed_nurse, self.p1, self.b1, **ok).status_code, 400)            # never a dirty bed
        held = self.request(self.p2)
        self.reserve(held, self.other, by=self.ipd_admin)
        self.assertEqual(self.admit(ed_nurse, self.p1, self.other, **ok).status_code, 400)         # never someone's reserved bed
        r = self.admit(ed_nurse, self.p1, self.b2, **ok)
        self.assertEqual(r.status_code, 201, r.data)
        o = BedRequest.objects.get(patient=self.p1, is_emergency_override=True)
        self.assertEqual((o.status, o.receiving_staff_id, o.requested_by_id, o.override_reason), ('USED', self.ipd_nurse.id, ed_nurse.id, 'Septic shock, needs ICU now'))
        q = self.as_(self.wm).get(URL).json()
        self.assertEqual((q['alerts']['handovers'], q['handovers'][0]['override']['receiving']), (1, 'Ipdnurse T'))
        self.assertEqual(self.post(self.desk, action='confirm-handover', request_id=str(o.id)).status_code, 403)
        self.assertEqual(self.post(self.wm, action='confirm-handover', request_id=str(o.id)).status_code, 200)
        self.assertEqual(self.as_(self.wm).get(URL).json()['handovers'], [])
        self.assertTrue(AuditLog.objects.filter(action='EMERGENCY_ADMISSION_OVERRIDE').exists())
        self.assertEqual(self.post(self.wm, action='confirm-handover', request_id=str(o.id)).status_code, 400)   # once
