"""Emergency phase 5: disposition — discharge, admit (through the IPD referral queue), OT, refer, LAMA / DAMA, absconded,
death — one choice and a short form; closing frees the bay and stops what is undone (plan §6 phase 5 gate: the ED → IPD
hand-off carries diagnosis, orders, MLC and the bill)."""
from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.audit.models import AuditLog
from apps.billing.models import BillableChargeItem
from apps.ipd.models import AdmissionReferralAdvice, InpatientAdmission
from apps.lab.models import LabOrder, LabResult

from .models import EdBed, EdOrder, EdVisit
from .test_phase2 import BASE
from .test_phase4 import EdLinkTestCase


class EdDispositionTestCase(EdLinkTestCase):
    def setUp(self):
        super().setUp()
        self.as_(self.doctor).post(f"{BASE}/visits/{self.visit['id']}/take/")

    def decide(self, user, kind, visit=None, **body):
        return self.as_(user).post(f"{BASE}/visits/{(visit or self.visit)['id']}/disposition/", {'kind': kind, **body},
                                   format='json')

    def close(self, user, visit=None):
        return self.as_(user).post(f"{BASE}/visits/{(visit or self.visit)['id']}/close/")

    def state(self, visit=None):
        return EdVisit.objects.get(pk=(visit or self.visit)['id']).state


class DischargeTests(EdDispositionTestCase):
    def test_discharge_then_leave(self):
        cbc = self.order(self.doctor, kind='LAB', name='CBC').data[0]                 # never drawn
        self.assertEqual(self.decide(self.doctor, 'DISCHARGED', advice='Rest').status_code, 400)          # no diagnosis
        self.assertEqual(self.decide(self.doctor, 'DISCHARGED', diagnosis='Gastritis').status_code, 400)  # no advice
        r = self.decide(self.doctor, 'DISCHARGED', diagnosis='Gastritis', advice='Bland diet, antacid',
                        details={'followUp': 'OPD in 3 days'})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['state'], 'DISPOSITION_DECIDED')
        self.assertEqual(r.data['disposition']['kind'], 'DISCHARGED')
        self.assertTrue(r.data['disposition']['closesOnLeave'])
        summary = self.as_(self.nurse).get(f"{BASE}/visits/{self.visit['id']}/summary/").data
        self.assertEqual(summary['disposition']['diagnosis'], 'Gastritis')
        self.assertEqual(summary['pending'], ['CBC'])
        r = self.close(self.nurse)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['state'], 'CLOSED')
        bed = EdBed.objects.get(pk=r.data['bed']['id'])
        self.assertEqual(bed.status, 'CLEANING')
        o = EdOrder.objects.get(pk=cbc['id'])
        self.assertEqual(o.status, 'CANCELLED')
        self.assertEqual(o.lab_order.status, 'CANCELLED')                                      # the Lab drops it
        self.assertEqual(BillableChargeItem.objects.get(source_reference_id=str(o.lab_order_id)).status, 'CANCELLED')
        board = self.as_(self.nurse).get(f'{BASE}/board/').data
        self.assertEqual(board['counts']['open'], 0)
        self.assertEqual(self.close(self.nurse).status_code, 400)                              # twice

    def test_nurse_cannot_decide_and_desk_cannot_call(self):
        self.assertEqual(self.decide(self.nurse, 'DISCHARGED', diagnosis='x', advice='Rest well').status_code, 400)
        self.assertEqual(self.decide(self.reception, 'DISCHARGED').status_code, 403)
        self.assertEqual(self.decide(self.cashier, 'DISCHARGED').status_code, 403)
        self.assertEqual(self.close(self.nurse).status_code, 400)                              # nothing decided

    def test_critical_result_must_be_acknowledged(self):
        o = self.order(self.doctor, kind='LAB', name='Troponin I').data[0]
        lab = LabOrder.objects.get(order_number=o['link']['number'])
        LabResult.objects.create(lab_order=lab, parameter_name='Troponin I', observed_value='2.4', reference_range='<0.04',
                                 unit='ng/mL', flag='CRITICAL_HIGH')
        lab.status, lab.is_flagged_critical = 'REPORT_APPROVED', True
        lab.save(update_fields=['status', 'is_flagged_critical'])
        r = self.decide(self.doctor, 'DISCHARGED', diagnosis='Chest pain', advice='Review tomorrow')
        self.assertEqual(r.status_code, 400)
        self.assertIn('critical', r.data['error'])
        self.as_(self.doctor).post(f"{BASE}/orders/{o['id']}/ack-critical/")
        self.assertEqual(self.decide(self.doctor, 'DISCHARGED', diagnosis='Chest pain', advice='Review tomorrow').status_code, 200)

    def test_in_charge_needs_a_doctor_to_have_seen_the_patient(self):
        v = self.arrive()
        self.triage(v['id'], 'STANDARD')
        r = self.decide(self.in_charge, 'DISCHARGED', visit=v, diagnosis='Sprain', advice='Ice and rest')
        self.assertEqual(r.status_code, 400)
        self.assertIn('doctor', r.data['error'])
        r = self.decide(self.doctor, 'DISCHARGED', visit=v, diagnosis='Sprain', advice='Ice and rest')   # deciding = seeing
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['doctorId'], str(self.doctor.id))

    def test_pending_pharmacy_issue_is_withdrawn(self):
        from apps.pharmacy.models import PharmacyDispenseOrder
        o = self.order(self.doctor, kind='DRUG', name='Aspirin 300 mg').data[0]
        self.decide(self.doctor, 'REFERRED', diagnosis='STEMI', advice='Needs cath lab',
                    details={'referredTo': 'City Heart Institute', 'transport': 'ALS ambulance'})
        self.assertEqual(self.close(self.nurse).status_code, 200)
        self.assertTrue(PharmacyDispenseOrder.objects.get(order_number=o['link']['number']).is_cancelled)

    def test_observation_then_decision(self):
        r = self.as_(self.doctor).post(f"{BASE}/visits/{self.visit['id']}/observe/")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['state'], 'OBSERVATION')
        self.assertEqual(self.as_(self.nurse).post(f"{BASE}/visits/{self.visit['id']}/observe/").status_code, 403)
        self.assertEqual(self.decide(self.doctor, 'DISCHARGED', diagnosis='Poisoning, observed 6 h',
                                     advice='Return if vomiting').status_code, 200)


class LeftAndDiedTests(EdDispositionTestCase):
    def test_lama_needs_consent_and_closes_at_once(self):
        r = self.decide(self.doctor, 'LAMA', diagnosis='Head injury', details={'signedBy': 'Ravi', 'relation': 'Brother',
                                                                               'witness': 'Nurse Asha'})
        self.assertEqual(r.status_code, 400)                                                    # risks not confirmed
        r = self.decide(self.doctor, 'LAMA', diagnosis='Head injury', details={
            'signedBy': 'Ravi', 'relation': 'Brother', 'witness': 'Nurse Asha', 'risksExplained': True})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['state'], 'CLOSED')
        self.assertTrue(AuditLog.objects.filter(action='ED_CLOSED', details__kind='LAMA').exists())

    def test_mlc_patient_leaving_needs_police(self):
        v = self.arrive(isMlc=True)
        self.triage(v['id'], 'URGENT')
        r = self.decide(self.nurse, 'ABSCONDED', visit=v)
        self.assertEqual(r.status_code, 400)
        self.assertIn('police', r.data['error'])
        r = self.decide(self.nurse, 'ABSCONDED', visit=v, details={'policeStation': 'Sector 5 PS', 'informed': 'Duty officer'})
        self.assertEqual(r.status_code, 200, r.data)                                            # a nurse records it
        self.assertEqual(r.data['state'], 'CLOSED')
        self.assertEqual(r.data['disposition']['details']['policeStation'], 'Sector 5 PS')

    def test_brought_dead_only_died(self):
        v = self.arrive(arrivalMode='BROUGHT_DEAD')
        self.assertEqual(self.decide(self.doctor, 'DISCHARGED', visit=v, diagnosis='x', advice='xxxxx').status_code, 400)
        details = {'timeOfDeath': (timezone.now() - timedelta(hours=1)).isoformat(), 'causeOfDeath': 'Unknown, for post-mortem',
                   'bodyHandedTo': 'Mortuary'}
        self.assertEqual(self.decide(self.doctor, 'DIED', visit=v, details=details).status_code, 400)  # MLC: police
        r = self.decide(self.doctor, 'DIED', visit=v, details={**details, 'policeStation': 'City PS'})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['state'], 'CLOSED')

    def test_death_time_checks(self):
        future = {'timeOfDeath': (timezone.now() + timedelta(hours=1)).isoformat(), 'causeOfDeath': 'Cardiac arrest',
                  'bodyHandedTo': 'Mortuary'}
        self.assertEqual(self.decide(self.doctor, 'DIED', **{'details': future}).status_code, 400)
        r = self.decide(self.doctor, 'DIED', details={**future, 'timeOfDeath': timezone.now().isoformat()})
        self.assertEqual(r.status_code, 200, r.data)


class AdmitTests(EdDispositionTestCase):
    def setUp(self):
        super().setUp()
        from apps.ipd.testing import price_bed_types
        price_bed_types()   # a client hospital admits only into beds Billing has priced
        from apps.accounts.models import DoctorProfile
        DoctorProfile.objects.create(user=self.doctor, license_number='MCI-ED-1', department='Emergency',
                                     qualification='MD', consultation_fee=Decimal('0'))
        EdVisit.objects.filter(pk=self.visit['id']).update(is_mlc=True)

    def admit(self, **details):
        return self.decide(self.doctor, 'ADMITTED', diagnosis='Acute coronary syndrome', advice='Needs CCU monitoring',
                           details={'wardType': 'CCU', **details})

    def test_ed_to_ipd_hand_off(self):
        trop = self.order(self.doctor, kind='LAB', name='Troponin I').data[0]
        r = self.admit()
        self.assertEqual(r.status_code, 200, r.data)
        adm = r.data['disposition']['admission']
        self.assertEqual((adm['adviceStatus'], adm['wardType'], adm['priority']), ('PENDING_ADMISSION', 'CCU', 'STAT_EMERGENCY'))
        ref = AdmissionReferralAdvice.objects.get(patient_id=self.visit['patient']['id'])
        self.assertEqual(ref.referral_source, 'EMERGENCY')
        self.assertEqual(ref.provisional_diagnosis, 'Acute coronary syndrome')
        for text in (self.visit['edNumber'], 'MLC: YES', 'Troponin I', 'ED charges so far: 2 items'):   # orders, MLC, bill
            self.assertIn(text, ref.clinical_notes)
        self.assertEqual(self.close(self.nurse).status_code, 400)                              # IPD admits, not ED
        self.assertEqual(self.as_(self.nurse).get(f'{BASE}/board/').data['counts']['awaitingBed'], 1)

        from apps.ipd.testing import assign_ipd
        from apps.accounts.models import RoleType, User
        from apps.organization.models import Bed
        desk = User.objects.create_user(username='ipd_desk', email='ipd@h.test', password='x', role=RoleType.RECEPTIONIST)
        assign_ipd(desk)
        from .testing_beds import ward_bed
        bed = ward_bed('CCU-1', Decimal('4000'))
        from apps.ipd.testing import reserve_bed
        r = self.as_(desk).post('/api/v1/ipd/admissions/', {'patientId': self.visit['patient']['id'], 'bedId': str(bed.id),
                                                            'bedRequestId': reserve_bed(self.visit['patient']['id'], bed),
                                                            'referralAdviceId': str(ref.id), 'wardName': 'CCU'}, format='json')
        self.assertIn(r.status_code, (200, 201), r.data)
        admission = InpatientAdmission.objects.get(patient_id=self.visit['patient']['id'])
        self.assertTrue(admission.is_mlc)                                                       # ED MLC carried
        v = EdVisit.objects.get(pk=self.visit['id'])
        self.assertEqual(v.state, 'CLOSED')
        self.assertEqual(v.disposition.admission, admission)
        o = EdOrder.objects.get(pk=trop['id'])
        self.assertEqual(o.status, 'CANCELLED')                                                 # ED task ends…
        self.assertEqual(o.lab_order.status, 'ORDERED')                                        # …the Lab order carries on
        self.assertEqual(EdBed.objects.get(code=self.visit_bed()).status, 'CLEANING')

    def visit_bed(self):
        return EdVisit.objects.get(pk=self.visit['id']).bed.code

    def test_revise_withdraws_bed_request(self):
        self.assertEqual(self.admit().status_code, 200)
        r = self.decide(self.doctor, 'DISCHARGED', diagnosis='Musculoskeletal pain', advice='Analgesics, OPD review')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(AdmissionReferralAdvice.objects.get(patient_id=self.visit['patient']['id']).status, 'CANCELLED')
        self.assertTrue(AuditLog.objects.filter(action='ED_DISPOSITION_REVISED', details__previous='ADMITTED').exists())
        self.assertEqual(self.admit().status_code, 200)                                        # and back again: a new one
        self.assertEqual(AdmissionReferralAdvice.objects.filter(status='PENDING_ADMISSION').count(), 1)

    def test_already_admitted_refused(self):
        AdmissionReferralAdvice.objects.create(patient_id=self.visit['patient']['id'], status='PENDING_ADMISSION')
        r = self.admit()
        self.assertEqual(r.status_code, 400)
        self.assertIn('already', r.data['error'])
