"""OT Phase 4 (ot-plan.md): the case card in theatre — WHO Sign-In / Time-Out / Sign-Out gating the moves, one-tap time
stamps in order, the swab / needle / instrument count blocking the Sign-Out (OT-WF-4, X-ray resolution), the
anaesthesia drug and vitals log, consumables and implants, voiding with a reason, and recovery freeing the theatre."""
from datetime import timedelta

from django.utils import timezone

from apps.audit.models import AuditLog
from apps.ipd.models import AdmissionStatus

from .models import IntraOpEntry, SurgeryEvent
from .test_phase2 import API
from .test_phase3 import OtPhase3Base

SIGN_IN = {'identityConfirmed': True, 'siteConfirmed': True, 'procedureConfirmed': True, 'consentConfirmed': True,
           'siteMarked': True, 'machineChecked': True, 'oximeterOn': True, 'allergy': 'NO', 'difficultAirway': 'NO', 'bloodLoss500': 'NO'}
TIME_OUT = {'teamIntroduced': True, 'patientSiteProcedureConfirmed': True, 'criticalEventsReviewed': True,
            'antibiotic': 'YES', 'imaging': 'NOT_APPLICABLE'}
SIGN_OUT = {'procedureRecorded': True, 'equipmentChecked': True, 'specimen': 'YES', 'specimenLabel': 'Gall bladder'}
COUNT = {'swabs': 20, 'needles': 5, 'instruments': 40}


class OtPhase4Base(OtPhase3Base):
    def setUp(self):
        super().setUp()
        self.complete()
        self.assertEqual(self.receive().status_code, 200)

    def log(self, kind, who, sid=None, **body):
        return self.as_(who).post(f'{API}/surgeries/{sid or self.sid}/intraop/{kind}', body, format='json')

    def card(self):
        return self.as_(self.ot_nurse).get(f'{API}/surgeries/{self.sid}/intraop').data

    def ok(self, r, code=201):
        self.assertEqual(r.status_code, code, r.data)
        return r

    def to_closure(self):
        self.ok(self.log('SIGN_IN', self.ot_nurse, **SIGN_IN))
        self.ok(self.act(self.sid, 'start', self.anaes), 200)
        self.ok(self.log('COUNT', self.ot_nurse, stage='INITIAL', **COUNT))
        self.ok(self.log('TIME_OUT', self.ot_nurse, **TIME_OUT))
        self.ok(self.log('TIME', self.surgeon_user, mark='INCISION'))
        self.ok(self.log('TIME', self.ot_nurse, mark='CLOSURE'))


class GateTests(OtPhase4Base):
    def test_sign_in_gates_the_start_and_every_tick_is_needed(self):
        self.assertEqual(self.act(self.sid, 'start', self.anaes).status_code, 400)                  # no Sign-In
        r = self.log('SIGN_IN', self.ot_nurse, **{**SIGN_IN, 'oximeterOn': False})
        self.assertEqual(r.status_code, 400)
        self.assertIn('pulse oximeter', r.data['error'])
        self.assertEqual(self.log('SIGN_IN', self.ot_nurse, **{**SIGN_IN, 'difficultAirway': 'YES'}).status_code, 400)
        self.assertEqual(self.log('SIGN_IN', self.surgeon_user, **SIGN_IN).status_code, 403)         # nurse / anaesthetist
        self.ok(self.log('SIGN_IN', self.anaes, **{**SIGN_IN, 'difficultAirway': 'YES', 'airwayEquipmentReady': True}))
        self.assertEqual(self.log('SIGN_IN', self.ot_nurse, **SIGN_IN).status_code, 400)             # done once
        self.assertEqual(self.act(self.sid, 'start', self.ot_nurse).status_code, 403)
        self.ok(self.act(self.sid, 'start', self.anaes), 200)
        c = self.card()
        self.assertEqual((c['status'], c['times']['WHEELS_IN'] is not None), ('IN_SURGERY', True))     # auto wheels-in

    def test_time_out_before_incision_and_times_in_order(self):
        self.ok(self.log('SIGN_IN', self.ot_nurse, **SIGN_IN))
        self.ok(self.act(self.sid, 'start', self.anaes), 200)
        self.assertEqual(self.log('TIME', self.surgeon_user, mark='INCISION').status_code, 400)     # no Time-Out
        self.assertEqual(self.log('TIME', self.ot_nurse, mark='CLOSURE').status_code, 400)          # no incision
        self.ok(self.log('TIME_OUT', self.surgeon_user, **TIME_OUT))
        self.ok(self.log('TIME', self.surgeon_user, mark='INCISION'))
        self.assertEqual(self.log('TIME', self.surgeon_user, mark='INCISION').status_code, 400)     # stamped once
        self.assertEqual(self.log('TIME', self.ot_nurse, mark='WHEELS_OUT').status_code, 400)       # set by recovery
        future = (timezone.now() + timedelta(minutes=10)).isoformat()
        self.assertEqual(self.log('TIME', self.ot_nurse, mark='CLOSURE', at=future).status_code, 400)
        late = (timezone.now() - timedelta(minutes=30)).isoformat()
        self.assertEqual(self.log('TIME', self.ot_nurse, mark='ANAESTHESIA_START', at=late).status_code, 400)   # before received
        self.assertEqual(self.log('TIME', self.cashier, mark='CLOSURE').status_code, 403)

    def test_back_timed_stamp_needs_a_reason(self):
        SurgeryEvent.objects.filter(to_status='RECEIVED_IN_OT').update(at=timezone.now() - timedelta(hours=1))
        self.ok(self.log('SIGN_IN', self.ot_nurse, **SIGN_IN))
        self.ok(self.act(self.sid, 'start', self.anaes), 200)
        late = (timezone.now() - timedelta(minutes=20)).isoformat()
        self.assertEqual(self.log('TIME', self.anaes, mark='ANAESTHESIA_START', at=late).status_code, 400)
        self.ok(self.log('TIME', self.anaes, mark='ANAESTHESIA_START', at=late, reason='Busy with intubation'))
        self.assertEqual(self.card()['times']['ANAESTHESIA_START']['backTimed'], 'Busy with intubation')


class CountTests(OtPhase4Base):
    def test_matching_count_allows_sign_out_and_recovery(self):
        self.to_closure()
        self.ok(self.log('COUNT', self.ot_nurse, stage='ADDED', swabs=5))
        self.assertEqual(self.log('SIGN_OUT', self.ot_nurse, **SIGN_OUT).status_code, 400)          # no closing count
        self.ok(self.log('COUNT', self.ot_nurse, stage='CLOSING', swabs=25, needles=5, instruments=40))
        self.assertEqual(self.act(self.sid, 'recovery', self.anaes).status_code, 400)               # no Sign-Out
        self.assertEqual(self.log('SIGN_OUT', self.ot_nurse, **{**SIGN_OUT, 'specimenLabel': ''}).status_code, 400)
        self.ok(self.log('SIGN_OUT', self.ot_nurse, **SIGN_OUT))
        self.assertEqual(self.log('COUNT', self.ot_nurse, stage='CLOSING', **COUNT).status_code, 400)   # closed
        self.assertEqual(self.act(self.sid, 'recovery', self.ot_nurse).status_code, 403)
        r = self.ok(self.act(self.sid, 'recovery', self.anaes), 200)
        self.assertEqual(r.data['status'], 'IN_RECOVERY')
        c = self.card()
        self.assertIsNotNone(c['times']['WHEELS_OUT'])
        self.assertIn('operationMinutes', SurgeryEvent.objects.get(to_status='IN_RECOVERY').details)
        self.admission.refresh_from_db()
        self.assertEqual(self.admission.status, AdmissionStatus.IN_OT)                             # recovery is in OT
        # the theatre is free: another case can be booked over the remaining slot
        other = self.request(procedureId=str(self.hernia.id)).data['id']
        self.assertEqual(self.act(other, 'schedule', theatreId=str(self.ot1.id), start=self.at(9)).status_code, 200)

    def test_mismatch_blocks_until_recount_or_clear_xray(self):
        self.to_closure()
        self.ok(self.log('COUNT', self.ot_nurse, stage='CLOSING', swabs=19, needles=5, instruments=40))
        c = self.card()
        self.assertEqual((c['count']['ok'], c['count']['mismatch']), (False, ['swabs']))
        r = self.log('SIGN_OUT', self.ot_nurse, **SIGN_OUT)
        self.assertEqual(r.status_code, 400)
        self.assertIn('swabs', r.data['error'])
        self.assertEqual(self.log('XRAY', self.ot_nurse, clear=True, note='No swab seen').status_code, 403)   # surgeon reads it
        self.ok(self.log('XRAY', self.surgeon_user, clear=False, note='Radio-opaque swab, right flank'))
        self.assertFalse(self.card()['count']['ok'])
        self.ok(self.log('XRAY', self.surgeon_user, clear=True, note='Swab retrieved; repeat film clear'))
        self.assertTrue(self.card()['count']['ok'])
        self.ok(self.log('SIGN_OUT', self.ot_nurse, **SIGN_OUT))

    def test_recount_that_matches_clears_it(self):
        self.to_closure()
        self.ok(self.log('COUNT', self.ot_nurse, stage='CLOSING', swabs=19, needles=5, instruments=40))
        self.assertEqual(self.log('XRAY', self.surgeon_user, clear=True).status_code, 400)          # note required
        self.ok(self.log('COUNT', self.ot_nurse, stage='CLOSING', **COUNT))
        self.assertEqual(self.log('XRAY', self.surgeon_user, clear=True, note='x').status_code, 400)  # nothing to resolve
        self.ok(self.log('SIGN_OUT', self.ot_nurse, **SIGN_OUT))


class LogTests(OtPhase4Base):
    def test_drugs_vitals_consumables_implants_and_void(self):
        self.ok(self.log('DRUG', self.anaes, drug='Propofol', dose=150, unit='mg', route='IV'))
        self.assertEqual(self.log('DRUG', self.ot_nurse, drug='Propofol', dose=150, unit='mg', route='IV').status_code, 403)
        self.assertEqual(self.log('DRUG', self.anaes, drug='Propofol', dose=0, unit='mg', route='IV').status_code, 400)
        self.ok(self.log('VITALS', self.anaes, hr=72, sbp=120, dbp=80, spo2=99))
        self.assertEqual(self.log('VITALS', self.anaes, sbp=120).status_code, 400)                  # both pressures
        self.assertEqual(self.log('VITALS', self.anaes, spo2=140).status_code, 400)
        self.ok(self.log('CONSUMABLE', self.ot_nurse, item='Vicryl 2-0', qty=2))
        self.assertEqual(self.log('IMPLANT', self.ot_nurse, item='Mesh 15x15').status_code, 400)    # serial + batch
        r = self.ok(self.log('IMPLANT', self.ot_nurse, item='Mesh 15x15', serial='SN-1', batch='B-9', vendor='Ethicon'))
        self.assertEqual((len(r.data['drugs']), len(r.data['vitals']), len(r.data['consumables']), len(r.data['implants'])), (1, 1, 1, 1))
        cid = r.data['consumables'][0]['id']
        self.assertEqual(self.as_(self.ot_nurse).post(f'{API}/intraop/{cid}/void', {}, format='json').status_code, 400)   # reason
        self.assertEqual(self.as_(self.anaes).post(f'{API}/intraop/{cid}/void', {'reason': 'wrong'}, format='json').status_code, 403)
        v = self.as_(self.ot_nurse).post(f'{API}/intraop/{cid}/void', {'reason': 'Opened in error, returned'}, format='json')
        self.assertEqual(v.status_code, 200)
        self.assertTrue(v.data['consumables'][0]['voided'])                                        # still visible
        self.assertTrue(AuditLog.objects.filter(action='OT_INTRAOP_VOIDED').exists())
        sin = self.ok(self.log('SIGN_IN', self.ot_nurse, **SIGN_IN)).data['who']['SIGN_IN']['id']
        self.assertEqual(self.as_(self.ot_nurse).post(f'{API}/intraop/{sin}/void', {'reason': 'x y z'}, format='json').status_code, 400)

    def test_card_is_for_the_ot_team_and_open_only_in_theatre(self):
        self.assertEqual(self.as_(self.ward_nurse).get(f'{API}/surgeries/{self.sid}/intraop').status_code, 403)
        other = self.request(procedureId=str(self.hernia.id)).data['id']
        self.assertEqual(self.log('CONSUMABLE', self.ot_nurse, sid=other, item='Gauze', qty=1).status_code, 400)   # not in OT
        self.assertEqual(IntraOpEntry.objects.filter(surgery_id=other).count(), 0)
