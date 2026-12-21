"""OT Phase 2 (ot-plan.md): request from an admission, scheduling without double booking (theatre, surgeon,
anaesthetist), D1 release of the emergency theatre, reschedule / cancel with a reason, the theatre-list board, and
who may do what (spec §2.2)."""
from datetime import timedelta

from django.utils import timezone

from apps.accounts.models import DoctorProfile, RoleType
from apps.audit.models import AuditLog
from apps.ipd.models import AdmissionStatus, InpatientAdmission
from apps.ipd.testing import assign_ipd
from apps.patients.models import Patient

from .models import Procedure, SurgeryBooking, SurgeryEvent, Theatre
from .tests import OtTestBase, mk

API = '/api/v1/ot'


class OtPhase2Base(OtTestBase):
    def setUp(self):
        super().setUp()
        self.ward_doctor = mk('warddoc', RoleType.DOCTOR)
        assign_ipd(self.ward_doctor, self.ward_nurse)
        self.admission = InpatientAdmission.objects.create(
            admission_number='IPD-OT-1', patient=self.patient, ward_name='Surgical Ward', status=AdmissionStatus.ADMITTED,
            admitting_diagnosis='Acute calculous cholecystitis')
        self.ot1 = Theatre.objects.create(code='OT-1', name='Theatre 1')
        self.ot2 = Theatre.objects.create(code='OT-2', name='Theatre 2')
        self.ot3 = Theatre.objects.create(code='OT-3', name='Emergency theatre', emergency_reserved=True)
        self.lap = Procedure.objects.create(code='OT-LAP-CHOLE', name='Laparoscopic cholecystectomy', expected_minutes=90)
        self.hernia = Procedure.objects.create(code='OT-HERNIA', name='Inguinal hernia repair', expected_minutes=60, default_anaesthesia='SPINAL')
        self.anaes = mk('anaes', RoleType.ANESTHETIST, self.surgery, self.boss)
        self.surgeon2_user = mk('surg2', RoleType.SURGEON, self.surgery, self.boss)
        self.surgeon2 = DoctorProfile.objects.create(user=self.surgeon2_user, license_number='S-2', department='Surgery', qualification='MS')
        self.t0 = (timezone.now() + timedelta(days=1)).replace(hour=9, minute=0, second=0, microsecond=0)

    def request(self, who=None, **body):
        body = {'admissionId': str(self.admission.id), 'procedureId': str(self.lap.id), **body}
        return self.as_(who or self.surgeon_user).post(f'{API}/surgeries', body, format='json')

    def act(self, sid, action, who=None, **body):
        return self.as_(who or self.manager).post(f'{API}/surgeries/{sid}/{action}', body, format='json')

    def at(self, h, m=0):
        return (self.t0 + timedelta(hours=h - 9, minutes=m)).isoformat()


class RequestTests(OtPhase2Base):
    def test_surgeon_requests_from_the_admission_with_catalogue_defaults(self):
        r = self.request(urgency='urgent', bloodRequired=True)
        self.assertEqual(r.status_code, 201, r.data)
        d = r.data
        self.assertEqual((d['status'], d['urgency'], d['procedureName'], d['admissionNumber']),
                         ('REQUESTED', 'URGENT', 'Laparoscopic cholecystectomy', 'IPD-OT-1'))
        self.assertEqual((d['surgeon'], d['anaesthesiaType'], d['bloodRequired']), ('Dr. Rhea Iyer', 'GENERAL', True))
        self.assertEqual(d['preOpDiagnosis'], 'Acute calculous cholecystitis')       # from the admission
        self.assertEqual(SurgeryEvent.objects.get(surgery_id=d['id']).to_status, 'REQUESTED')

    def test_ward_doctor_requests_naming_the_surgeon(self):
        self.assertEqual(self.request(self.ward_doctor).status_code, 400)                   # no surgeon chosen
        r = self.request(self.ward_doctor, procedureId=str(self.hernia.id), surgeonId=str(self.surgeon2.id))
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['surgeon'], r.data['anaesthesiaType']), ('Dr. Surg2 T', 'SPINAL'))

    def test_request_refusals(self):
        self.assertEqual(self.request(self.ward_nurse).status_code, 403)                    # nurses do not request surgery
        self.assertEqual(self.as_(self.cashier).post(f'{API}/surgeries', {}, format='json').status_code, 403)
        self.assertEqual(self.request(procedureId=None).status_code, 400)
        self.assertEqual(self.request(urgency='SOMEDAY').status_code, 400)
        self.lap.is_active = False
        self.lap.save()
        self.assertEqual(self.request().status_code, 400)                                     # retired procedure
        self.lap.is_active = True
        self.lap.save()
        self.assertEqual(self.request().status_code, 201)
        self.assertEqual(self.request().status_code, 400)                                     # same procedure already open
        self.admission.status = AdmissionStatus.DISCHARGED
        self.admission.save()
        self.assertEqual(self.request(procedureId=str(self.hernia.id)).status_code, 400)     # not admitted

    def test_ward_reads_its_patients_surgeries_only(self):
        self.request()
        self.assertEqual(len(self.as_(self.ward_nurse).get(f'{API}/surgeries?admissionId={self.admission.id}').data), 1)
        self.assertEqual(self.as_(self.ward_nurse).get(f'{API}/surgeries').status_code, 403)
        self.assertEqual(self.as_(self.ward_nurse).get(f'{API}/board').status_code, 403)
        self.assertEqual(self.as_(self.ward_doctor).get(f'{API}/staff').status_code, 200)    # surgeon picker for the request


class ScheduleTests(OtPhase2Base):
    def test_schedule_uses_expected_minutes_and_is_audited(self):
        sid = self.request().data['id']
        r = self.act(sid, 'schedule', theatreId=str(self.ot1.id), start=self.at(9), anaesthetistId=str(self.anaes.id))
        self.assertEqual(r.status_code, 200, r.data)
        s = SurgeryBooking.objects.get(id=sid)
        self.assertEqual((s.status, s.theatre, s.anaesthetist), ('SCHEDULED', self.ot1, self.anaes))
        self.assertEqual(s.scheduled_end - s.scheduled_start, timedelta(minutes=90))
        self.assertEqual(SurgeryEvent.objects.filter(surgery_id=sid).last().details['theatre'], 'OT-1')
        self.assertEqual(self.act(sid, 'schedule', theatreId=str(self.ot2.id), start=self.at(14)).status_code, 400)   # already scheduled

    def test_only_the_ot_manager_or_surgery_admin_schedules(self):
        sid = self.request().data['id']
        for u in (self.surgeon_user, self.ot_nurse, self.anaes):
            self.assertEqual(self.act(sid, 'schedule', u, theatreId=str(self.ot1.id), start=self.at(9)).status_code, 403, u.username)
        self.assertEqual(self.act(sid, 'schedule', self.ot_admin, theatreId=str(self.ot1.id), start=self.at(9)).status_code, 200)

    def test_no_double_booking_of_theatre_surgeon_or_anaesthetist(self):
        a = self.request().data['id']
        self.act(a, 'schedule', theatreId=str(self.ot1.id), start=self.at(9), anaesthetistId=str(self.anaes.id))   # 09:00–10:30
        b = self.request(procedureId=str(self.hernia.id)).data['id']                                              # same surgeon
        r = self.act(b, 'schedule', theatreId=str(self.ot1.id), start=self.at(10))
        self.assertEqual(r.status_code, 400)
        self.assertIn('OT-1 is booked', r.data['error'])
        r = self.act(b, 'schedule', theatreId=str(self.ot2.id), start=self.at(10))
        self.assertIn('surgeon is operating', r.data['error'])
        other = Patient.objects.create(uhid='NH-OT-2', first_name='Kiran', last_name='Das', date_of_birth='1980-01-01', gender='MALE', phone_number='3')
        adm2 = InpatientAdmission.objects.create(admission_number='IPD-OT-2', patient=other, status=AdmissionStatus.ADMITTED)
        c = self.request(admissionId=str(adm2.id), surgeonId=str(self.surgeon2.id)).data['id']
        r = self.act(c, 'schedule', theatreId=str(self.ot2.id), start=self.at(10), anaesthetistId=str(self.anaes.id))
        self.assertIn('anaesthetist is booked', r.data['error'])
        self.assertEqual(self.act(c, 'schedule', theatreId=str(self.ot2.id), start=self.at(10)).status_code, 200)
        self.assertEqual(self.act(b, 'schedule', theatreId=str(self.ot1.id), start=self.at(10, 30)).status_code, 200)  # back to back is fine

    def test_bad_slots(self):
        sid = self.request().data['id']
        self.assertEqual(self.act(sid, 'schedule', start=self.at(9)).status_code, 400)
        self.assertEqual(self.act(sid, 'schedule', theatreId=str(self.ot1.id), start='tomorrow').status_code, 400)
        past = (timezone.now() - timedelta(hours=2)).isoformat()
        self.assertEqual(self.act(sid, 'schedule', theatreId=str(self.ot1.id), start=past).status_code, 400)
        self.ot1.is_active = False
        self.ot1.save()
        self.assertEqual(self.act(sid, 'schedule', theatreId=str(self.ot1.id), start=self.at(9)).status_code, 400)


class EmergencyTheatreTests(OtPhase2Base):
    """D1: the emergency theatre takes an elective only under a recorded release; an emergency needs none."""

    def test_elective_needs_a_release_emergency_does_not(self):
        sid = self.request().data['id']
        r = self.act(sid, 'schedule', theatreId=str(self.ot3.id), start=self.at(9))
        self.assertEqual(r.status_code, 400)
        self.assertIn('reserved for emergencies', r.data['error'])
        rel = self.as_(self.manager).post(f'{API}/theatres/{self.ot3.id}/releases',
                                          {'start': self.at(8), 'end': self.at(13), 'reason': 'No emergencies listed; elective backlog'}, format='json')
        self.assertEqual(rel.status_code, 201, rel.data)
        self.assertTrue(AuditLog.objects.filter(action='OT_THEATRE_RELEASED').exists())
        r = self.act(sid, 'schedule', theatreId=str(self.ot3.id), start=self.at(12))      # 12:00–13:30 runs past the release
        self.assertEqual(r.status_code, 400)
        self.assertEqual(self.act(sid, 'schedule', theatreId=str(self.ot3.id), start=self.at(9)).status_code, 200)
        # revoked: the next elective is refused again
        self.assertEqual(self.as_(self.manager).delete(f"{API}/releases/{rel.data['id']}").status_code, 200)
        e = self.request(procedureId=str(self.hernia.id), surgeonId=str(self.surgeon2.id)).data['id']
        self.assertEqual(self.act(e, 'schedule', theatreId=str(self.ot3.id), start=self.at(11)).status_code, 400)
        # an emergency goes straight in
        other = Patient.objects.create(uhid='NH-OT-3', first_name='Sara', last_name='Ali', date_of_birth='1990-01-01', gender='FEMALE', phone_number='4')
        adm = InpatientAdmission.objects.create(admission_number='IPD-OT-3', patient=other, status=AdmissionStatus.ADMITTED)
        em = self.request(admissionId=str(adm.id), procedureId=str(self.hernia.id), surgeonId=str(self.surgeon2.id), urgency='EMERGENCY').data['id']
        self.assertEqual(self.act(em, 'schedule', theatreId=str(self.ot3.id), start=self.at(11)).status_code, 200)

    def test_release_rules(self):
        c = self.as_(self.manager)
        self.assertEqual(c.post(f'{API}/theatres/{self.ot1.id}/releases', {'start': self.at(8), 'end': self.at(10), 'reason': 'x reason'}, format='json').status_code, 400)
        self.assertEqual(c.post(f'{API}/theatres/{self.ot3.id}/releases', {'start': self.at(8), 'end': self.at(10)}, format='json').status_code, 400)
        long = (self.t0 + timedelta(hours=30)).isoformat()
        self.assertEqual(c.post(f'{API}/theatres/{self.ot3.id}/releases', {'start': self.at(8), 'end': long, 'reason': 'all week'}, format='json').status_code, 400)
        self.assertEqual(self.as_(self.ot_nurse).post(f'{API}/theatres/{self.ot3.id}/releases',
                                                      {'start': self.at(8), 'end': self.at(10), 'reason': 'nurse'}, format='json').status_code, 403)


class RescheduleCancelTests(OtPhase2Base):
    def test_reschedule_needs_a_reason_and_checks_the_new_slot(self):
        sid = self.request().data['id']
        self.act(sid, 'schedule', theatreId=str(self.ot1.id), start=self.at(9))
        self.assertEqual(self.act(sid, 'reschedule', theatreId=str(self.ot2.id), start=self.at(14)).status_code, 400)   # no reason
        r = self.act(sid, 'reschedule', theatreId=str(self.ot2.id), start=self.at(14), reason='Emergency took OT-1')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['theatreCode'], 'OT-2')
        ev = SurgeryEvent.objects.filter(surgery_id=sid).last()
        self.assertEqual((ev.from_status, ev.to_status, ev.reason, ev.details['moved_from']['theatre']),
                         ('SCHEDULED', 'SCHEDULED', 'Emergency took OT-1', 'OT-1'))
        other = self.request(procedureId=str(self.hernia.id), surgeonId=str(self.surgeon2.id)).data['id']
        self.assertEqual(self.act(other, 'reschedule', theatreId=str(self.ot1.id), start=self.at(9), reason='x reason').status_code, 400)  # not scheduled

    def test_cancel_by_owner_or_manager_with_reason(self):
        mine = self.request().data['id']
        self.assertEqual(self.act(mine, 'cancel', self.surgeon_user).status_code, 400)                       # no reason
        self.assertEqual(self.act(mine, 'cancel', self.surgeon2_user, reason='not mine').status_code, 403)   # another surgeon
        self.assertEqual(self.act(mine, 'cancel', self.surgeon_user, reason='Patient opted for conservative care').status_code, 200)
        self.assertEqual(SurgeryBooking.objects.get(id=mine).status, 'CANCELLED')
        self.assertEqual(self.act(mine, 'cancel', self.manager, reason='again').status_code, 400)             # already cancelled
        s = self.request().data['id']                                                                          # can request again now
        self.act(s, 'schedule', theatreId=str(self.ot1.id), start=self.at(9))
        self.assertEqual(self.act(s, 'cancel', self.manager, reason='Theatre maintenance').status_code, 200)
        # the cancelled slot is free again
        t = self.request(procedureId=str(self.hernia.id)).data['id']
        self.assertEqual(self.act(t, 'schedule', theatreId=str(self.ot1.id), start=self.at(9)).status_code, 200)


class BoardTests(OtPhase2Base):
    def test_board_shows_cases_by_theatre_and_the_queue_emergency_first(self):
        a = self.request().data['id']
        self.act(a, 'schedule', theatreId=str(self.ot1.id), start=self.at(9))
        self.request(procedureId=str(self.hernia.id), surgeonId=str(self.surgeon2.id))                    # elective, waiting
        other = Patient.objects.create(uhid='NH-OT-4', first_name='Ravi', last_name='K', date_of_birth='1985-01-01', gender='MALE', phone_number='5')
        adm = InpatientAdmission.objects.create(admission_number='IPD-OT-4', patient=other, status=AdmissionStatus.ADMITTED)
        self.request(admissionId=str(adm.id), urgency='EMERGENCY')
        b = self.as_(self.ot_nurse).get(f'{API}/board?date={self.t0.date().isoformat()}').data
        ot1 = next(t for t in b['theatres'] if t['code'] == 'OT-1')
        self.assertEqual([c['id'] for c in ot1['cases']], [a])
        self.assertEqual(ot1['bookedMinutes'], 90)
        self.assertEqual([q['urgency'] for q in b['queue']], ['EMERGENCY', 'ELECTIVE'])
        self.assertEqual((b['counts']['requested'], b['counts']['emergencyWaiting'], b['counts']['casesToday']), (2, 1, 1))
        self.assertTrue(next(t for t in b['theatres'] if t['code'] == 'OT-3')['emergencyReserved'])
        d = self.as_(self.ot_nurse).get(f'{API}/surgeries/{a}').data
        self.assertEqual([e['to'] for e in d['events']], ['REQUESTED', 'SCHEDULED'])
