"""Emergency phase 2: arrival → triage → bed in ≤ 3 calls, timers, doctor takes patient, Code Blue, identification keeps
history, and the role rules (plan §6 phase 2 gate)."""
from datetime import timedelta

from apps.opd.models import OpdEmergencyAlert
from apps.patients.models import Patient

from .models import BayType, BedStatus, EdBed, EdTriage, EdVisit, VisitState
from .services import timers
from .tests import EdTestCase, real_patient

BASE = '/api/v1/emergency'


class EdFlowTestCase(EdTestCase):
    def setUp(self):
        super().setUp()
        n = 0
        for prefix, bay, count in (('R', BayType.RESUS, 1), ('M', BayType.MAJORS, 2), ('N', BayType.MINORS, 1)):
            for i in range(1, count + 1):
                n += 1
                EdBed.objects.create(code=f'{prefix}{i}', name=f'{prefix}{i}', bay_type=bay, sort_order=n)

    def arrive(self, user=None, **body):
        r = self.as_(user or self.reception).post(f'{BASE}/visits/', body, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def triage(self, visit_id, category, user=None, **body):
        return self.as_(user or self.nurse).post(f'{BASE}/visits/{visit_id}/triage/', {'category': category, **body}, format='json')


class ArrivalTriageBedTests(EdFlowTestCase):
    def test_walk_in_to_bed_in_two_calls(self):
        v = self.arrive()                                                         # tap 1: new arrival
        self.assertEqual(v['state'], 'ARRIVED')
        self.assertTrue(v['patient']['isTemporary'])
        self.assertTrue(v['edNumber'].startswith('ED-'))
        self.assertEqual(v['timers']['waitingFor'], 'triage')
        r = self.triage(v['id'], 'IMMEDIATE', pulse=130, spo2=88)                # tap 2: triage → best free bay
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['state'], 'TRIAGED')
        self.assertEqual(r.data['bed']['code'], 'R1')
        self.assertEqual(EdBed.objects.get(code='R1').status, BedStatus.OCCUPIED)
        self.assertEqual(r.data['timers']['flag'], 'red')                        # immediate: doctor due now

    def test_bay_preference_and_fallback(self):
        a = self.triage(self.arrive()['id'], 'IMMEDIATE').data
        b = self.triage(self.arrive()['id'], 'IMMEDIATE').data                   # resus full → majors
        c = self.triage(self.arrive()['id'], 'NON_URGENT').data
        d = self.triage(self.arrive()['id'], 'NON_URGENT').data                  # minors full → waits, no bed
        self.assertEqual((a['bed']['code'], b['bed']['code'], c['bed']['code']), ('R1', 'M1', 'N1'))
        self.assertIsNone(d['bed'])
        board = self.as_(self.doctor).get(f'{BASE}/board/').data
        self.assertEqual([w['id'] for w in board['waiting']], [d['id']])
        self.assertEqual(board['counts']['bedsFree'], 1)

    def test_ambulance_arrival_keeps_handover(self):
        v = self.arrive(arrivalMode='AMBULANCE', ambulanceProvider='108 Services', ambulanceVehicle='KA-01-1234',
                        handoverNote='RTA, GCS 9 at scene', gender='MALE', approxAge=35)
        self.assertEqual(v['ambulance']['vehicle'], 'KA-01-1234')
        self.assertEqual(v['patient']['name'], 'Unknown Male ~35 (unidentified)')

    def test_police_and_brought_dead_are_mlc(self):
        self.assertTrue(self.arrive(arrivalMode='POLICE')['isMlc'])
        dead = self.arrive(arrivalMode='BROUGHT_DEAD')
        self.assertEqual(dead['state'], 'BROUGHT_DEAD')
        self.assertTrue(dead['isMlc'])
        self.assertEqual(self.triage(dead['id'], 'IMMEDIATE').status_code, 400)

    def test_known_patient_and_duplicate_refused(self):
        p = real_patient()
        v = self.arrive(uhid=p.uhid)
        self.assertFalse(v['patient']['isTemporary'])
        self.assertEqual(self.as_(self.reception).post(f'{BASE}/visits/', {'uhid': p.uhid}, format='json').status_code, 400)
        self.assertEqual(self.as_(self.reception).post(f'{BASE}/visits/', {'uhid': 'NOPE'}, format='json').status_code, 400)
        self.assertEqual(self.as_(self.reception).post(f'{BASE}/visits/', {'arrivalMode': 'BUS'}, format='json').status_code, 400)

    def test_retriage_and_validation(self):
        v = self.arrive()
        self.assertEqual(self.triage(v['id'], '').status_code, 400)
        self.assertEqual(self.triage(v['id'], 'URGENT', pulse='fast').status_code, 400)
        self.assertEqual(self.triage(v['id'], 'URGENT', temperature='hot').status_code, 400)
        first = self.triage(v['id'], 'URGENT', temperature='38.4').data
        again = self.triage(v['id'], 'VERY_URGENT').data
        self.assertEqual(again['triageCategory'], 'VERY_URGENT')
        self.assertEqual(again['bed']['code'], first['bed']['code'])               # repeat triage keeps the bed
        self.assertEqual(EdTriage.objects.filter(visit_id=v['id']).count(), 2)
        detail = self.as_(self.nurse).get(f'{BASE}/visits/{v["id"]}/').data
        self.assertEqual(len(detail['triages']), 2)

    def test_move_bed_frees_old_for_cleaning(self):
        v = self.triage(self.arrive()['id'], 'URGENT').data
        m2 = EdBed.objects.get(code='M2')
        r = self.as_(self.nurse).post(f'{BASE}/visits/{v["id"]}/bed/', {'bedId': str(m2.id)}, format='json')
        self.assertEqual(r.data['bed']['code'], 'M2')
        self.assertEqual(EdBed.objects.get(code='M1').status, BedStatus.CLEANING)
        other = self.triage(self.arrive()['id'], 'URGENT', autoBed=False).data
        self.assertEqual(self.as_(self.nurse).post(f'{BASE}/visits/{other["id"]}/bed/', {'bedId': str(m2.id)},
                                                   format='json').status_code, 400)    # taken


class DoctorAndTimerTests(EdFlowTestCase):
    def test_doctor_takes_patient(self):
        v = self.triage(self.arrive()['id'], 'URGENT').data
        self.assertEqual(self.as_(self.nurse).post(f'{BASE}/visits/{v["id"]}/take/').status_code, 403)
        r = self.as_(self.doctor).post(f'{BASE}/visits/{v["id"]}/take/')
        self.assertEqual(r.data['state'], 'UNDER_TREATMENT')
        self.assertIsNotNone(r.data['seenAt'])
        self.assertIsNone(r.data['timers']['waitingFor'])

    def test_timer_flags(self):
        v = EdVisit.objects.get(pk=self.arrive()['id'])
        now = v.arrived_at
        self.assertEqual(timers(v, now + timedelta(minutes=5))['flag'], 'ok')
        self.assertEqual(timers(v, now + timedelta(minutes=11))['flag'], 'amber')
        self.assertEqual(timers(v, now + timedelta(minutes=16))['flag'], 'red')
        v.state, v.triage_category, v.triaged_at = VisitState.TRIAGED, 'URGENT', now
        self.assertEqual(timers(v, now + timedelta(minutes=30))['flag'], 'ok')
        self.assertEqual(timers(v, now + timedelta(minutes=45))['flag'], 'amber')
        self.assertEqual(timers(v, now + timedelta(minutes=61))['flag'], 'red')


class CodeBlueTests(EdFlowTestCase):
    def test_raise_shows_on_board_and_doctor_attends(self):
        v = self.triage(self.arrive()['id'], 'IMMEDIATE').data
        r = self.as_(self.reception).post(f'{BASE}/visits/{v["id"]}/code-blue/', {'condition': 'No pulse'}, format='json')
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data['location'], 'Emergency R1')
        board = self.as_(self.nurse).get(f'{BASE}/board/').data
        self.assertEqual(len(board['codeBlue']), 1)
        self.assertEqual(self.as_(self.nurse).post(f'{BASE}/code-blue/{r.data["id"]}/attend/').status_code, 403)
        self.assertEqual(self.as_(self.doctor).post(f'{BASE}/code-blue/{r.data["id"]}/attend/').status_code, 200)
        self.assertEqual(OpdEmergencyAlert.objects.get(pk=r.data['id']).status, 'ATTENDED')
        self.assertEqual(self.as_(self.doctor).post(f'{BASE}/code-blue/{r.data["id"]}/attend/').status_code, 400)
        self.assertEqual(self.as_(self.nurse).get(f'{BASE}/board/').data['codeBlue'], [])


class IdentifyTests(EdFlowTestCase):
    def test_link_to_existing_patient_keeps_history(self):
        v = self.triage(self.arrive(arrivalMode='POLICE')['id'], 'URGENT').data
        real = real_patient()
        found = self.as_(self.reception).get(f'{BASE}/patients/search/', {'q': 'ravi'}).data
        self.assertEqual([p['uhid'] for p in found], [real.uhid])
        self.assertEqual(self.as_(self.nurse).post(f'{BASE}/visits/{v["id"]}/identify/', {'uhid': real.uhid},
                                                   format='json').status_code, 403)
        r = self.as_(self.reception).post(f'{BASE}/visits/{v["id"]}/identify/', {'uhid': real.uhid}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['patient']['uhid'], real.uhid)
        self.assertEqual(r.data['bed']['code'], v['bed']['code'])
        self.assertEqual(r.data['triageCategory'], 'URGENT')                     # history kept
        self.assertTrue(r.data['isMlc'])
        self.assertEqual(self.as_(self.reception).post(f'{BASE}/visits/{v["id"]}/identify/', {'uhid': real.uhid},
                                                       format='json').status_code, 400)  # already identified

    def test_register_new_details(self):
        v = self.arrive()
        bad = self.as_(self.reception).post(f'{BASE}/visits/{v["id"]}/identify/', {'firstName': 'Asha'}, format='json')
        self.assertEqual(bad.status_code, 400)
        r = self.as_(self.reception).post(f'{BASE}/visits/{v["id"]}/identify/', {
            'firstName': 'Asha', 'lastName': 'Rao', 'dateOfBirth': '1990-02-01', 'phone': '9811111111', 'gender': 'FEMALE'},
            format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(r.data['patient']['uhid'].startswith('UHID-'))
        self.assertFalse(Patient.objects.get(uhid=r.data['patient']['uhid']).is_temporary)

    def test_cannot_merge_into_temporary(self):
        a, b = self.arrive(), self.arrive()
        r = self.as_(self.reception).post(f'{BASE}/visits/{a["id"]}/identify/', {'uhid': b['patient']['uhid']}, format='json')
        self.assertEqual(r.status_code, 400)


class RoleTests(EdFlowTestCase):
    def test_cashier_reads_board_but_cannot_act(self):
        v = self.arrive()
        c = self.as_(self.cashier)
        self.assertEqual(c.get(f'{BASE}/board/').status_code, 200)
        self.assertEqual(c.post(f'{BASE}/visits/', {}, format='json').status_code, 403)
        self.assertEqual(c.post(f'{BASE}/visits/{v["id"]}/triage/', {'category': 'URGENT'}, format='json').status_code, 403)

    def test_reception_cannot_triage_but_doctor_and_nurse_register(self):
        v = self.arrive()
        self.assertEqual(self.triage(v['id'], 'URGENT', user=self.reception).status_code, 403)
        self.arrive(user=self.nurse)
        self.arrive(user=self.doctor)
