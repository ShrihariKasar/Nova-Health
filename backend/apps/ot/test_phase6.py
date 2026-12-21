"""OT Phase 6 (ot-plan.md §5, R5, D3): the ED doctor's To OT creates an emergency request for the (temporary) ED patient
with a category deadline; revising the disposition withdraws it; the OT Manager / in-charge accepts in one step (the
anaesthetist cannot); ED Lab orders carry over to the pre-op checklist; the ED tile shows the live status; after surgery
fit for ward requests the IPD bed and the admission joins the surgery when IPD admits; a UHID merge moves the surgery."""
from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.accounts.models import DoctorProfile, RoleType
from apps.emergency.models import EdOrder, EdVisit
from apps.emergency.test_phase5 import EdDispositionTestCase
from apps.ipd.models import AdmissionReferralAdvice, AdmissionStatus, InpatientAdmission
from apps.organization.models import Department

from .models import Procedure, SurgeryBooking, Theatre
from .tests import mk

OT = '/api/v1/ot'


class OtEdBase(EdDispositionTestCase):
    def setUp(self):
        super().setUp()
        dept, _ = Department.objects.get_or_create(code='SURGERY', defaults={'name': 'General Surgery'})
        boss = mk('ot_boss', RoleType.HOSPITAL_ADMIN)
        self.manager = mk('ot_mgr', RoleType.OT_MANAGER)
        self.anaes = mk('ot_anaes', RoleType.ANESTHETIST, dept, boss)
        self.ot_nurse = mk('ot_nurse6', RoleType.NURSE, dept, boss)
        self.surgeon_user = mk('ot_surg', RoleType.SURGEON, dept, boss)
        self.surgeon = DoctorProfile.objects.create(user=self.surgeon_user, license_number='S-6', department='Surgery', qualification='MS')
        self.ot1 = Theatre.objects.create(code='OT-1', name='Theatre 1')
        self.ot3 = Theatre.objects.create(code='OT-3', name='Emergency theatre', emergency_reserved=True)
        self.lap = Procedure.objects.create(code='OT-EXPLAP', name='Exploratory laparotomy', expected_minutes=120)

    def to_ot(self, category='CAT_1', **details):
        return self.decide(self.doctor, 'TO_OT', diagnosis='Splenic injury, RTA',
                           details={'procedureId': str(self.lap.id), 'category': category, **details})

    def surgery(self):
        return SurgeryBooking.objects.get(ed_visit_id=self.visit['id'])

    def ot(self, who, action, sid=None, **body):
        return self.as_(who).post(f'{OT}/surgeries/{sid or self.surgery().id}/{action}', body, format='json')


class RequestTests(OtEdBase):
    def test_to_ot_creates_an_emergency_request_for_the_temporary_patient(self):
        self.assertEqual(self.decide(self.doctor, 'TO_OT', diagnosis='x', details={'category': 'CAT_1'}).status_code, 400)   # procedure
        self.assertEqual(self.to_ot(category='CAT_9').status_code, 400)
        r = self.to_ot()
        self.assertEqual(r.status_code, 200, r.data)
        s = self.surgery()
        self.assertEqual((s.status, s.urgency, s.ed_category, s.admission_id), ('REQUESTED', 'EMERGENCY', 'CAT_1', None))
        self.assertTrue(s.patient.is_temporary)
        self.assertAlmostEqual((s.due_at - s.created_at).total_seconds(), 30 * 60, delta=5)
        self.assertEqual(r.data['disposition']['surgery']['status'], 'REQUESTED')               # on the ED tile
        self.assertEqual(r.data['disposition']['details']['surgery'], s.booking_number)
        board = self.as_(self.manager).get(f'{OT}/board').data
        self.assertEqual((board['queue'][0]['edNumber'], board['queue'][0]['edCategory']), (self.visit['edNumber'], 'CAT_1'))
        # the doctor revises: still a request -> updated, not duplicated
        self.assertEqual(self.to_ot(category='CAT_2').status_code, 200)
        self.assertEqual((SurgeryBooking.objects.count(), self.surgery().ed_category), (1, 'CAT_2'))

    def test_changing_the_disposition_withdraws_until_the_patient_is_in_ot(self):
        self.to_ot()
        self.assertEqual(self.decide(self.doctor, 'ADMITTED', diagnosis='Splenic injury', advice='Conservative management',
                                     details={'wardType': 'ICU'}).status_code, 200)
        self.assertEqual(self.surgery().status, 'CANCELLED')
        self.to_ot()
        s = SurgeryBooking.objects.filter(ed_visit_id=self.visit['id']).exclude(status='CANCELLED').get()
        SurgeryBooking.objects.filter(id=s.id).update(status='RECEIVED_IN_OT')
        r = self.decide(self.doctor, 'ADMITTED', diagnosis='x', advice='Changed my mind', details={})
        self.assertEqual(r.status_code, 400)
        self.assertIn('already in OT', r.data['error'])

    def test_overdue_category_shows(self):
        self.to_ot()
        SurgeryBooking.objects.update(due_at=timezone.now() - timedelta(minutes=1))
        self.assertTrue(self.as_(self.manager).get(f'{OT}/board').data['queue'][0]['overdue'])


class AcceptTests(OtEdBase):
    def test_on_call_manager_accepts_into_the_emergency_theatre_now(self):
        self.to_ot()
        self.assertEqual(self.ot(self.anaes, 'accept', surgeonId=str(self.surgeon.id)).status_code, 403)   # D3
        self.assertEqual(self.ot(self.manager, 'accept').status_code, 400)                                    # no surgeon yet
        r = self.ot(self.manager, 'accept', surgeonId=str(self.surgeon.id), anaesthetistId=str(self.anaes.id))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual((r.data['status'], r.data['theatreCode'], r.data['acceptedBy'] is not None), ('SCHEDULED', 'OT-3', True))
        self.assertLess(abs((timezone.now() - SurgeryBooking.objects.get().scheduled_start).total_seconds()), 60)
        tile = self.as_(self.nurse).get(f"/api/v1/emergency/board/").data
        vis = next(b['visit'] for b in tile['beds'] if b['visit'] and b['visit']['id'] == self.visit['id'])
        self.assertEqual((vis['disposition']['surgery']['theatre'], vis['disposition']['surgery']['status']), ('OT-3', 'SCHEDULED'))
        self.assertEqual(self.ot(self.manager, 'accept', surgeonId=str(self.surgeon.id)).status_code, 400)   # once


class CarryOverTests(OtEdBase):
    def test_ed_lab_orders_count_on_the_pre_op_checklist_and_survive_leaving_ed(self):
        lab = self.order(self.doctor, kind='LAB', name='Troponin I').data[0]
        self.to_ot()
        self.assertEqual(self.close(self.nurse).status_code, 200)                         # left ED for OT
        o = EdOrder.objects.get(pk=lab['id'])
        self.assertNotEqual(o.lab_order.status, 'CANCELLED')                                # Lab order goes on
        inv = self.as_(self.anaes).get(f'{OT}/surgeries/{self.surgery().id}/preop').data['investigations']
        self.assertEqual((inv['source'], len(inv['pending'])), ('ED', 1))


class AfterSurgeryTests(OtEdBase):
    def setUp(self):
        super().setUp()
        from apps.ipd.testing import price_bed_types
        price_bed_types()   # a client hospital admits only into beds Billing has priced

    def test_fit_for_ward_requests_the_bed_and_ipd_admission_links_the_surgery(self):
        self.to_ot()
        s = self.surgery()
        SurgeryBooking.objects.filter(id=s.id).update(status='IN_RECOVERY', primary_surgeon=self.surgeon)
        aldrete = {'activity': 2, 'respiration': 2, 'circulation': 2, 'consciousness': 2, 'spo2': 2}
        self.assertEqual(self.as_(self.ot_nurse).post(f'{OT}/surgeries/{s.id}/intraop/ALDRETE', aldrete, format='json').status_code, 201)
        r = self.as_(self.anaes).post(f'{OT}/surgeries/{s.id}/intraop/FIT_FOR_WARD', {'destination': 'ICU'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['recovery']['bedRequest'], {'status': 'PENDING_ADMISSION', 'ward': 'ICU'})
        self.assertIn('the IPD admission (bed requested at fit for ward)', r.data['recovery']['handoverBlockers'])
        sbar = {'situation': 'Post laparotomy', 'background': 'RTA, splenectomy', 'assessment': 'Stable', 'recommendation': 'Hourly vitals', 'receivedBy': 'ICU nurse'}
        self.assertEqual(self.ot(self.ot_nurse, 'handover', **sbar).status_code, 400)       # no admission yet
        ref = AdmissionReferralAdvice.objects.get(patient=s.patient)
        self.assertEqual((ref.priority, ref.recommended_ward_type, ref.referral_source), ('STAT_EMERGENCY', 'ICU', 'EMERGENCY'))

        from apps.ipd.testing import assign_ipd
        from apps.organization.models import Bed, Building, Floor, Ward
        desk = mk('ipd_desk6', RoleType.RECEPTIONIST)
        assign_ipd(desk)
        floor = Floor.objects.create(building=Building.objects.create(name='Main P6', code='OT6-B'), code='OT6-F1', level=1, label='Floor 1')
        ward = Ward.objects.create(floor=floor, code='OT6-ICU', department=Department.objects.first(), name='ICU', ward_type='ICU', planned_beds=4)
        bed = Bed.objects.create(ward=ward, bed_number='ICU-1', status='AVAILABLE', daily_tariff=Decimal('6000'))
        from apps.ipd.testing import reserve_bed
        r = self.as_(desk).post('/api/v1/ipd/admissions/', {'patientId': str(s.patient_id), 'bedId': str(bed.id),
                                                            'bedRequestId': reserve_bed(s.patient_id, bed),
                                                            'referralAdviceId': str(ref.id), 'wardName': 'ICU'}, format='json')
        self.assertIn(r.status_code, (200, 201), r.data)
        adm = InpatientAdmission.objects.get(patient=s.patient)
        s.refresh_from_db()
        self.assertEqual((s.admission_id, adm.status), (adm.id, AdmissionStatus.IN_OT))       # still in recovery
        self.assertTrue(adm.is_mlc == EdVisit.objects.get(pk=self.visit['id']).is_mlc)
        r = self.ot(self.ot_nurse, 'handover', **sbar)
        self.assertEqual(r.status_code, 200, r.data)
        adm.refresh_from_db()
        self.assertEqual(adm.status, AdmissionStatus.POST_OP)


class MergeTests(OtEdBase):
    def test_uhid_merge_moves_the_surgery(self):
        from apps.patients.merge import merge_patient
        from apps.patients.models import Patient
        self.to_ot()
        temp = self.surgery().patient
        real = Patient.objects.create(uhid='NH-REAL-6', first_name='Ravi', last_name='Kumar', date_of_birth='1985-01-01', gender='MALE', phone_number='9')
        merge_patient(temp, real, self.in_charge, 'Identified by family')
        self.assertEqual(self.surgery().patient_id, real.id)
