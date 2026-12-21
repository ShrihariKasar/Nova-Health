"""OT Phase 3 (ot-plan.md): the pre-op checklist recorded by the right roles and never overwritten, D4 consent
(patient / representative / emergency exception with second clinician and review), D6 verification of blood and
investigations against the IPD records (manual only in an emergency), receive in OT behind the checklist (emergency
override never covers consent or fitness), abandon, and the admission's PRE_OP / IN_OT following the surgery."""
from datetime import timedelta

from django.utils import timezone

from apps.accounts.models import RoleType
from apps.audit.models import AuditLog
from apps.ipd.models import AdmissionStatus, InpatientBloodTransfusion, InpatientInvestigationOrder
from apps.organization.models import Building, Floor, Ward

from .models import PreOpRecord, SurgeryBooking, SurgeryEvent
from .test_phase2 import API, OtPhase2Base
from .tests import mk


class OtPhase3Base(OtPhase2Base):
    def setUp(self):
        super().setUp()
        b = Building.objects.create(name='Main', code='B-OT3')
        f = Floor.objects.create(building=b, code='F-OT3', level=1, label='1')
        self.ward = Ward.objects.create(floor=f, name='Surgical Ward', code='SW-OT3', planned_beds=4)
        self.sid = self.request().data['id']                                         # lap chole, elective, GENERAL
        self.act(self.sid, 'schedule', theatreId=str(self.ot1.id), start=self.at(9), anaesthetistId=str(self.anaes.id))

    def rec(self, item, who, sid=None, **body):
        return self.as_(who).post(f'{API}/surgeries/{sid or self.sid}/preop/{item}', body, format='json')

    def complete(self, sid=None, skip=()):
        steps = {
            'SURGICAL_CONSENT': (self.surgeon_user, {'basis': 'PATIENT', 'signedBy': 'Arun Rao'}),
            'ANAESTHESIA_CONSENT': (self.anaes, {'basis': 'PATIENT', 'signedBy': 'Arun Rao'}),
            'NIL_BY_MOUTH': (self.ward_nurse, {'since': (timezone.now() - timedelta(hours=8)).isoformat()}),
            'INVESTIGATIONS': (self.anaes, {'notes': 'Hb 13, coag normal'}),
            'BLOOD': (self.ward_nurse, {}),
            'SITE_MARKED': (self.surgeon_user, {'site': 'Right upper quadrant', 'side': 'RIGHT'}),
            'FITNESS': (self.anaes, {'fitness': 'FIT', 'asa': 2}),
        }
        for item, (who, body) in steps.items():
            if item not in skip:
                r = self.rec(item, who, sid, **body)
                self.assertEqual(r.status_code, 201, (item, r.data))

    def receive(self, sid=None, who=None, **body):
        return self.act(sid or self.sid, 'receive', who or self.ot_nurse, **{'identityConfirmed': True, 'siteConfirmed': True, **body})

    def emergency_case(self):
        from apps.ipd.models import InpatientAdmission
        from apps.patients.models import Patient
        p = Patient.objects.create(uhid='NH-OT-E', first_name='Unknown', last_name='Male', date_of_birth='1980-01-01', gender='MALE', phone_number='9')
        adm = InpatientAdmission.objects.create(admission_number='IPD-OT-E', patient=p, status=AdmissionStatus.ADMITTED)
        sid = self.request(admissionId=str(adm.id), procedureId=str(self.hernia.id), surgeonId=str(self.surgeon2.id), urgency='EMERGENCY').data['id']
        return sid, adm


class ChecklistTests(OtPhase3Base):
    def test_each_item_by_its_role_and_never_overwritten(self):
        self.assertEqual(self.rec('FITNESS', self.surgeon_user, fitness='FIT', asa=1).status_code, 403)   # anaesthetist's item
        self.assertEqual(self.rec('NIL_BY_MOUTH', self.anaes, since=timezone.now().isoformat()).status_code, 403)
        self.assertEqual(self.rec('SITE_MARKED', self.cashier, site='x', side='LEFT').status_code, 403)
        self.assertEqual(self.rec('SITE_MARKED', self.surgeon_user, site='Right groin', side='SIDEWAYS').status_code, 400)
        self.rec('SITE_MARKED', self.surgeon_user, site='Right groin', side='RIGHT')
        r = self.rec('SITE_MARKED', self.surgeon_user, site='Right upper quadrant', side='RIGHT')            # correction = new entry
        site = next(i for i in r.data['items'] if i['item'] == 'SITE_MARKED')
        self.assertEqual((site['current']['value']['site'], len(site['history'])), ('Right upper quadrant', 2))
        self.assertEqual(PreOpRecord.objects.filter(item='SITE_MARKED').count(), 2)
        self.assertTrue(AuditLog.objects.filter(action='OT_PREOP_RECORDED').exists())

    def test_ward_nurse_reads_and_fills_the_checklist(self):
        r = self.as_(self.ward_nurse).get(f'{API}/surgeries/{self.sid}/preop')
        self.assertEqual(r.status_code, 200)
        self.assertEqual((r.data['ready'], len(r.data['missing'])), (False, 7))
        self.assertEqual(self.rec('NIL_BY_MOUTH', self.ward_nurse, since=(timezone.now() + timedelta(hours=1)).isoformat()).status_code, 400)
        self.assertEqual(self.rec('NIL_BY_MOUTH', self.ward_nurse, since=(timezone.now() - timedelta(hours=6)).isoformat()).status_code, 201)
        self.assertEqual(self.as_(self.cashier).get(f'{API}/surgeries/{self.sid}/preop').status_code, 403)

    def test_local_anaesthesia_needs_no_anaesthesia_consent_and_unfit_is_not_done(self):
        SurgeryBooking.objects.filter(id=self.sid).update(anaesthesia_type='LOCAL')
        self.complete(skip=('ANAESTHESIA_CONSENT',))
        self.assertTrue(self.as_(self.ot_nurse).get(f'{API}/surgeries/{self.sid}/preop').data['ready'])
        self.rec('FITNESS', self.anaes, fitness='UNFIT', asa=4, notes='Uncontrolled AF')
        d = self.as_(self.ot_nurse).get(f'{API}/surgeries/{self.sid}/preop').data
        self.assertEqual((d['ready'], d['unfit'], d['missing']), (False, True, ['FITNESS']))
        self.assertEqual(self.rec('FITNESS', self.anaes, fitness='FIT_WITH_RISK', asa=3).status_code, 400)     # risks required


class ConsentTests(OtPhase3Base):
    """D4: two signatures are not a blanket substitute; the exception is emergency-only, justified, confirmed, reviewed."""

    def test_patient_and_representative_consent(self):
        self.assertEqual(self.rec('SURGICAL_CONSENT', self.surgeon_user, basis='PATIENT').status_code, 400)      # who signed
        self.assertEqual(self.rec('SURGICAL_CONSENT', self.surgeon_user, basis='REPRESENTATIVE', signedBy='Lata Rao').status_code, 400)
        r = self.rec('SURGICAL_CONSENT', self.surgeon_user, basis='REPRESENTATIVE', signedBy='Lata Rao', relationship='Wife',
                     whyNotPatient='Sedated in ICU, no capacity')
        self.assertEqual(r.status_code, 201, r.data)

    def test_exception_not_for_elective_cases(self):
        r = self.rec('SURGICAL_CONSENT', self.surgeon_user, basis='EMERGENCY_EXCEPTION', policyCode='LIFE_THREAT_NO_CAPACITY',
                     justification='Ruptured viscus, unconscious, no relatives', secondClinicianId=str(self.anaes.id))
        self.assertEqual(r.status_code, 400)
        self.assertIn('only for an emergency', r.data['error'])

    def test_emergency_exception_needs_policy_justification_second_clinician_and_is_reviewed(self):
        sid, _ = self.emergency_case()
        base = {'basis': 'EMERGENCY_EXCEPTION', 'policyCode': 'LIFE_THREAT_NO_CAPACITY', 'justification': 'Perforation with septic shock; unconscious; no relative reachable after 3 calls'}
        self.assertEqual(self.rec('SURGICAL_CONSENT', self.surgeon2_user, sid, **base).status_code, 400)                        # no second clinician
        self.assertEqual(self.rec('SURGICAL_CONSENT', self.surgeon2_user, sid, **base, secondClinicianId=str(self.surgeon2_user.id)).status_code, 400)  # not yourself
        self.assertEqual(self.rec('SURGICAL_CONSENT', self.surgeon2_user, sid, **{**base, 'policyCode': 'BECAUSE'}, secondClinicianId=str(self.anaes.id)).status_code, 400)
        self.assertEqual(self.rec('SURGICAL_CONSENT', self.surgeon2_user, sid, **{**base, 'justification': 'urgent'}, secondClinicianId=str(self.anaes.id)).status_code, 400)
        r = self.rec('SURGICAL_CONSENT', self.surgeon2_user, sid, **base, secondClinicianId=str(self.anaes.id))
        self.assertEqual(r.status_code, 201, r.data)
        item = next(i for i in r.data['items'] if i['item'] == 'SURGICAL_CONSENT')
        self.assertTrue(item['done'])
        self.assertTrue(item['current']['needsReview'])
        self.assertEqual(item['current']['value']['secondClinician'], 'Anaes T')
        rows = self.as_(self.manager).get(f'{API}/consent-reviews').data
        self.assertEqual(len(rows), 1)
        self.assertEqual(self.as_(self.ot_nurse).post(f"{API}/consent-reviews/{rows[0]['id']}", {'note': 'ok'}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.manager).post(f"{API}/consent-reviews/{rows[0]['id']}", {'note': 'Policy followed; relatives informed next day'}, format='json').status_code, 200)
        self.assertEqual(self.as_(self.manager).get(f'{API}/consent-reviews').data, [])


class VerificationTests(OtPhase3Base):
    """D6: blood and investigations are checked against the IPD records; manual entry only for an emergency."""

    def test_blood_from_the_transfusion_record(self):
        SurgeryBooking.objects.filter(id=self.sid).update(blood_required=True)
        r = self.rec('BLOOD', self.ward_nurse)
        self.assertEqual(r.status_code, 400)
        self.assertIn('No cross-matched blood', r.data['error'])
        InpatientBloodTransfusion.objects.create(transfusion_number='BT-OT-1', admission=self.admission, ward=self.ward,
                                                 status='CROSS_MATCHED', cross_match_reference='XM-77', units_requested=2)
        r = self.rec('BLOOD', self.ward_nurse)
        blood = next(i for i in r.data['items'] if i['item'] == 'BLOOD')['current']
        self.assertEqual((blood['verification'], blood['value']['units'][0]['reference']), ('SYSTEM', 'XM-77'))

    def test_pending_investigations_block_elective_manual_allowed_in_emergency(self):
        InpatientInvestigationOrder.objects.create(order_number='INV-OT-1', admission=self.admission, ward=self.ward, test_name='CBC', status='ORDERED')
        r = self.rec('INVESTIGATIONS', self.anaes)
        self.assertEqual(r.status_code, 400)
        self.assertIn('1 investigation(s) still pending', r.data['error'])
        sid, adm = self.emergency_case()
        InpatientInvestigationOrder.objects.create(order_number='INV-OT-2', admission=adm, ward=self.ward, test_name='CT abdomen', order_type='RADIOLOGY', status='IN_ANALYSIS')
        self.assertEqual(self.rec('INVESTIGATIONS', self.anaes, sid).status_code, 400)                                  # reason needed
        r = self.rec('INVESTIGATIONS', self.anaes, sid, manualReason='Wet read by radiologist on phone: free air')
        cur = next(i for i in r.data['items'] if i['item'] == 'INVESTIGATIONS')['current']
        self.assertEqual((cur['verification'], cur['value']['pending'][0]['test']), ('MANUAL', 'CT abdomen'))


class ReceiveTests(OtPhase3Base):
    def test_scheduling_puts_the_admission_pre_op_and_receive_in_ot(self):
        self.admission.refresh_from_db()
        self.assertEqual(self.admission.status, 'PRE_OP')
        self.assertEqual(self.receive().status_code, 400)                                                  # checklist incomplete
        self.complete()
        self.assertEqual(self.act(self.sid, 'receive', self.ot_nurse, identityConfirmed=True).status_code, 400)   # site not confirmed
        self.assertEqual(self.receive(who=self.ward_nurse).status_code, 403)                              # ward nurse is not OT
        r = self.receive()
        self.assertEqual(r.status_code, 200, r.data)
        self.admission.refresh_from_db()
        self.assertEqual((r.data['status'], self.admission.status), ('RECEIVED_IN_OT', 'IN_OT'))
        self.assertTrue(AuditLog.objects.filter(action='IPD_STATUS_FROM_OT').exists())
        self.assertEqual(self.rec('SITE_MARKED', self.surgeon_user, site='x site', side='LEFT').status_code, 400)   # checklist closed
        # the ward cannot set these by hand (P0)
        self.assertEqual(self.as_(self.boss).patch(f'/api/v1/ipd/admissions/{self.admission.id}/status', {'status': 'ADMITTED'}, format='json').status_code, 409)

    def test_cancel_returns_the_admission_to_admitted(self):
        self.act(self.sid, 'cancel', self.manager, reason='Patient refused')
        self.admission.refresh_from_db()
        self.assertEqual(self.admission.status, 'ADMITTED')

    def test_abandon_after_arrival(self):
        self.complete()
        self.receive()
        self.assertEqual(self.act(self.sid, 'abandon', self.ot_nurse, reason='x reason').status_code, 403)
        self.assertEqual(self.act(self.sid, 'abandon', self.anaes).status_code, 400)
        r = self.act(self.sid, 'abandon', self.anaes, reason='New-onset AF on the table')
        self.assertEqual(r.data['status'], 'ABANDONED')
        self.admission.refresh_from_db()
        self.assertEqual(self.admission.status, 'ADMITTED')

    def test_emergency_override_names_items_never_consent_or_fitness(self):
        sid, adm = self.emergency_case()
        r = self.receive(sid, theatreId=str(self.ot3.id))
        self.assertIn('never overridden', r.data['error'])                                               # no consent / fitness
        self.rec('SURGICAL_CONSENT', self.surgeon2_user, sid, basis='PATIENT', signedBy='Unknown Male (thumb)')
        self.rec('FITNESS', self.anaes, sid, fitness='FIT_WITH_RISK', asa=4, emergencyModifier=True, risks='Full stomach, shock')
        r = self.receive(sid, theatreId=str(self.ot3.id))
        self.assertIn('never overridden', r.data['error'])                                               # anaesthesia consent still missing
        self.rec('ANAESTHESIA_CONSENT', self.anaes, sid, basis='PATIENT', signedBy='Unknown Male (thumb)')
        r = self.receive(sid, theatreId=str(self.ot3.id))
        self.assertIn('must name every missing item', r.data['error'])
        missing = ['NIL_BY_MOUTH', 'INVESTIGATIONS', 'BLOOD', 'SITE_MARKED']
        self.assertEqual(self.receive(sid, theatreId=str(self.ot3.id), overrideItems=missing).status_code, 400)        # reason
        r = self.receive(sid, theatreId=str(self.ot3.id), overrideItems=missing, overrideReason='Peritonitis, shock: no time')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual((r.data['status'], r.data['theatreCode']), ('RECEIVED_IN_OT', 'OT-3'))           # straight from the request
        ev = SurgeryEvent.objects.filter(surgery_id=sid).last()
        self.assertEqual((ev.details['emergencyOverride'], ev.reason, ev.details['direct']), (missing, 'Peritonitis, shock: no time', True))
        adm.refresh_from_db()
        self.assertEqual(adm.status, 'IN_OT')

    def test_elective_cannot_use_the_override(self):
        self.complete(skip=('BLOOD',))
        r = self.receive(overrideItems=['BLOOD'], overrideReason='in a hurry')
        self.assertEqual(r.status_code, 400)
        self.assertIn('incomplete', r.data['error'])

    def test_board_cards_show_pre_op_progress(self):
        self.rec('SITE_MARKED', self.surgeon_user, site='RUQ', side='RIGHT')
        b = self.as_(self.manager).get(f'{API}/board?date={self.t0.date().isoformat()}').data
        card = next(t for t in b['theatres'] if t['code'] == 'OT-1')['cases'][0]
        self.assertEqual((card['preop']['done'], card['preop']['required']), (1, 7))


class Phase3RolesTests(OtPhase3Base):
    def test_ot_admin_and_outsider(self):
        outsider = mk('outsider', RoleType.SURGEON)                       # a surgeon with no Surgery / IPD assignment
        self.assertEqual(self.rec('SITE_MARKED', outsider, site='RUQ', side='RIGHT').status_code, 403)
        self.assertEqual(self.as_(outsider).get(f'{API}/consent-reviews').status_code, 403)
