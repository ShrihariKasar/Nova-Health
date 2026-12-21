"""OT Phase 5 (ot-plan.md): recovery — Aldrete and pain scores, fit for ward only at Aldrete ≥ 9 (and lost when a later
score drops), SBAR handover to the ward (admission -> POST_OP; ICU / HDU flagged for the bed transfer), operation and
anaesthesia notes (amendments need a reason), close by the operating surgeon once both notes are signed, and the
board's recovery bay and notes-pending lists."""
from datetime import timedelta

from django.utils import timezone

from apps.ipd.models import AdmissionStatus

from .models import SurgeryEvent
from .test_phase2 import API
from .test_phase4 import COUNT, SIGN_IN, SIGN_OUT, TIME_OUT, OtPhase4Base

GOOD = {'activity': 2, 'respiration': 2, 'circulation': 2, 'consciousness': 2, 'spo2': 1}
POOR = {'activity': 1, 'respiration': 2, 'circulation': 2, 'consciousness': 1, 'spo2': 1}
SBAR = {'situation': 'Post lap chole, stable', 'background': 'ASA 2, GA, uneventful', 'assessment': 'Aldrete 9, pain 3',
        'recommendation': 'Vitals 1-hourly x 4, oral fluids at 6 h', 'receivedBy': 'Sr. Meena (Surgical ward)'}
OP_NOTE = {'procedurePerformed': 'Laparoscopic cholecystectomy', 'findings': 'Distended GB, multiple stones', 'complications': 'None',
           'bloodLossMl': 50, 'postOpOrders': 'IV fluids, analgesia, NBM 6 h'}
ANAES_NOTE = {'technique': 'GA with ETT', 'complications': 'None'}


class OtPhase5Base(OtPhase4Base):
    def setUp(self):
        super().setUp()
        self.ok(self.log('SIGN_IN', self.ot_nurse, **SIGN_IN))
        self.ok(self.act(self.sid, 'start', self.anaes), 200)
        self.ok(self.log('COUNT', self.ot_nurse, stage='INITIAL', **COUNT))
        self.ok(self.log('TIME_OUT', self.ot_nurse, **TIME_OUT))
        self.ok(self.log('TIME', self.surgeon_user, mark='INCISION'))
        self.ok(self.log('TIME', self.ot_nurse, mark='CLOSURE'))
        self.ok(self.log('COUNT', self.ot_nurse, stage='CLOSING', **COUNT))
        self.ok(self.log('SIGN_OUT', self.ot_nurse, **SIGN_OUT))
        self.ok(self.act(self.sid, 'recovery', self.anaes), 200)

    def handover(self, who=None, **body):
        return self.act(self.sid, 'handover', who or self.ot_nurse, **{**SBAR, **body})


class RecoveryTests(OtPhase5Base):
    def test_fit_for_ward_needs_aldrete_9_and_is_lost_if_it_drops(self):
        self.assertEqual(self.log('FIT_FOR_WARD', self.anaes).status_code, 400)                    # no score
        self.assertEqual(self.log('ALDRETE', self.ot_nurse, **{**GOOD, 'spo2': 3}).status_code, 400)
        self.ok(self.log('ALDRETE', self.ot_nurse, **POOR))                                          # 7
        self.assertEqual(self.log('FIT_FOR_WARD', self.anaes).status_code, 400)
        self.ok(self.log('PAIN', self.ot_nurse, score=6, action='Tramadol 50 mg IV'))
        self.assertEqual(self.log('PAIN', self.ot_nurse, score=11).status_code, 400)
        self.ok(self.log('VITALS', self.ot_nurse, hr=80, sbp=118, dbp=76, spo2=98))                 # nurse in recovery
        self.ok(self.log('ALDRETE', self.ot_nurse, **GOOD))                                          # 9
        self.assertEqual(self.log('FIT_FOR_WARD', self.ot_nurse).status_code, 403)
        c = self.ok(self.log('FIT_FOR_WARD', self.anaes, destination='WARD')).data['recovery']
        self.assertEqual((c['latestAldrete'], c['fitForWard'] is not None, c['handoverBlockers']), (9, True, []))
        self.ok(self.log('ALDRETE', self.ot_nurse, **POOR))                                          # dropped again
        self.assertIsNone(self.card()['recovery']['fitForWard'])
        self.assertEqual(self.handover().status_code, 400)

    def test_handover_to_ward_sets_post_op(self):
        self.assertEqual(self.handover().status_code, 400)                                          # no fit for ward
        self.ok(self.log('ALDRETE', self.anaes, **GOOD))
        self.ok(self.log('FIT_FOR_WARD', self.anaes))
        self.assertEqual(self.handover(receivedBy='').status_code, 400)
        self.assertEqual(self.handover(who=self.anaes).status_code, 403)
        r = self.ok(self.handover(), 200)
        self.assertEqual(r.data['status'], 'RETURNED_TO_WARD')
        self.admission.refresh_from_db()
        self.assertEqual(self.admission.status, AdmissionStatus.POST_OP)
        e = SurgeryEvent.objects.get(to_status='RETURNED_TO_WARD')
        self.assertEqual((e.details['destination'], e.details['bedTransferNeeded']), ('WARD', False))
        self.assertEqual(self.card()['recovery']['handover']['value']['receivedBy'], SBAR['receivedBy'])

    def test_ward_nurse_receives_a_patient_the_ot_left_in_recovery(self):
        # decision 9 Nov 2026: the patient is in an IPD bed but the OT handover was missed
        from apps.emergency.testing_beds import ward_bed
        self.admission.bed = ward_bed('OT-T-1', 1000)
        self.admission.save(update_fields=['bed'])
        url =f'/api/v1/ipd/admissions/{self.admission.id}/receive-from-ot'
        cases = self.as_(self.ward_nurse).get(url).data['cases']
        self.assertEqual([c['surgeryId'] for c in cases], [self.sid])
        self.assertEqual(self.as_(self.ot_nurse).post(url, {'surgeryId': self.sid, 'note': 'Stable'}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.ward_nurse).post(url, {'surgeryId': self.sid}, format='json').status_code, 400)   # no note
        r = self.as_(self.ward_nurse).post(url, {'surgeryId': self.sid, 'note': 'Stable, wound clean'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['status'], 'RETURNED_TO_WARD')
        e = SurgeryEvent.objects.get(to_status='RETURNED_TO_WARD')
        self.assertTrue(e.details['receivedByWard'])
        self.assertEqual(self.as_(self.ward_nurse).get(url).data['cases'], [])                  # nothing left to receive

    def test_icu_destination_is_flagged_for_bed_transfer(self):
        self.ok(self.log('ALDRETE', self.anaes, **GOOD))
        self.ok(self.log('FIT_FOR_WARD', self.anaes, destination='ICU', notes='Ventilated overnight'))
        self.ok(self.handover(), 200)
        self.assertTrue(SurgeryEvent.objects.get(to_status='RETURNED_TO_WARD').details['bedTransferNeeded'])


class NotesAndCloseTests(OtPhase5Base):
    def back_on_ward(self):
        self.ok(self.log('ALDRETE', self.anaes, **GOOD))
        self.ok(self.log('FIT_FOR_WARD', self.anaes))
        self.ok(self.handover(), 200)

    def test_close_needs_both_notes_by_the_operating_surgeon(self):
        self.back_on_ward()
        b = self.as_(self.manager).get(f'{API}/board').data
        self.assertEqual([x['id'] for x in b['notesPending']], [self.sid])
        self.assertEqual(b['notesPending'][0]['notesMissing'], ['operation note', 'anaesthesia note'])
        r = self.act(self.sid, 'close', self.surgeon_user)
        self.assertEqual(r.status_code, 400)
        self.assertIn('operation note', r.data['error'])
        self.assertEqual(self.log('OP_NOTE', self.anaes, **OP_NOTE).status_code, 403)
        self.assertEqual(self.log('OP_NOTE', self.surgeon_user, **{**OP_NOTE, 'findings': ''}).status_code, 400)
        self.ok(self.log('OP_NOTE', self.surgeon_user, **OP_NOTE))
        self.assertEqual(self.log('OP_NOTE', self.surgeon_user, **OP_NOTE).status_code, 400)        # amendment needs reason
        self.ok(self.log('OP_NOTE', self.surgeon_user, **{**OP_NOTE, 'bloodLossMl': 80}, reason='Suction count revised'))
        self.ok(self.log('ANAES_NOTE', self.anaes, **ANAES_NOTE))
        self.assertEqual(self.act(self.sid, 'close', self.surgeon2_user).status_code, 403)          # not the operating surgeon
        self.assertEqual(self.ok(self.act(self.sid, 'close', self.surgeon_user), 200).data['status'], 'CLOSED')
        self.assertEqual(self.as_(self.manager).get(f'{API}/board').data['notesPending'], [])
        self.assertEqual(self.log('OP_NOTE', self.surgeon_user, **OP_NOTE, reason='late').status_code, 400)   # closed

    def test_overdue_after_24h_and_notes_may_start_in_recovery(self):
        self.ok(self.log('OP_NOTE', self.surgeon_user, **OP_NOTE))                                  # written in recovery
        b = self.as_(self.manager).get(f'{API}/board').data
        self.assertEqual(([x['id'] for x in b['recovery']], b['recovery'][0]['fitForWard']), ([self.sid], False))
        self.back_on_ward()
        SurgeryEvent.objects.filter(to_status='RETURNED_TO_WARD').update(at=timezone.now() - timedelta(hours=25))
        p = self.as_(self.manager).get(f'{API}/board').data['notesPending'][0]
        self.assertEqual((p['overdue'], p['notesMissing']), (True, ['anaesthesia note']))

    def test_signed_notes_and_fit_for_ward_are_not_voided(self):
        r = self.ok(self.log('OP_NOTE', self.surgeon_user, **OP_NOTE))
        nid = r.data['recovery']['opNotes'][0]['id']
        self.assertEqual(self.as_(self.surgeon_user).post(f'{API}/intraop/{nid}/void', {'reason': 'wrong case'}, format='json').status_code, 400)
        self.assertEqual(self.log('HANDOVER', self.ot_nurse, **SBAR).status_code, 400)             # only via the move
