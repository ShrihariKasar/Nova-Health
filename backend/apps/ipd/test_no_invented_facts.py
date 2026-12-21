"""IPD records hold only what staff entered (gap doc §30.6, I2/I4/I6, 9 Dec 2026).

The server used to fill missing clinical and legal facts with sample text: a cause of death, a drug name, a normal
result, a transfer hospital's instructions, ticked declarations, fees. Now a missing key fact is refused with a clear
message, and anything optional stays blank (or unticked, or zero)."""
from decimal import Decimal

from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.ipd.models import (
    InpatientBloodTransfusion, InpatientClinicalRound, InpatientCrossConsultation, InpatientInvestigationOrder,
    MedicalRecordsDossier, NonStandardDischargeRecord,
)
from apps.ipd.services import InpatientDischargeService
from apps.ipd import test_phase8
from apps.ipd.testing import assign_ipd


class _Base(APITestCase):
    setUp = test_phase8.IPDPhase8DischargeAndMRDTests.setUp

    def ns(self, **body):
        return self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/non-standard-discharge/', body, format='json')

    def record(self):
        return NonStandardDischargeRecord.objects.get(admission=self.admission)


class NonStandardExitTests(_Base):
    def test_lama_needs_a_reason_and_the_attendant(self):
        r = self.ns(dischargeType='LAMA_DAMA', attendantName='Suresh')
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('reason', r.data['error'])
        r = self.ns(dischargeType='LAMA_DAMA', lamaReason='Family wants a hospital near home.')
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('attendant', r.data['error'])
        self.assertFalse(NonStandardDischargeRecord.objects.filter(admission=self.admission).exists())

    def test_lama_records_only_what_was_given(self):
        r = self.ns(dischargeType='LAMA_DAMA', lamaReason='Family wants a hospital near home.', attendantName='Suresh')
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        rec = self.record()
        self.assertEqual((rec.potential_consequences_warned, rec.attendant_relationship, rec.witness_nurse_name), ('', '', ''))
        self.assertFalse(rec.clinical_risks_explained)
        self.assertFalse(rec.refusal_declaration_acknowledged)
        self.assertFalse(rec.consultant_notified)
        # nothing about absconding, death or transfer was made up either
        self.assertEqual((rec.security_officer_notified, rec.patient_belongings_inventory, rec.last_seen_location), ('', '', ''))
        self.assertIsNone(rec.last_seen_time)
        self.assertEqual((rec.immediate_cause_of_death, rec.underlying_cause_of_death, rec.mccd_form_number, rec.mortuary_freezer_allotted), ('', '', '', ''))
        self.assertEqual((rec.reason_for_transfer, rec.paramedic_in_charge, rec.en_route_critical_instructions), ('', '', ''))
        # the exit and the records dossier name no gate and no diagnosis code nobody gave
        self.admission.refresh_from_db()
        self.assertEqual(self.admission.gate_clearance.security_exit_gate, '')
        dossier = MedicalRecordsDossier.objects.get(admission=self.admission)
        self.assertEqual((dossier.primary_icd10_code, dossier.primary_icd10_description), ('', ''))

    def test_lama_keeps_the_ticks_and_details_given(self):
        r = self.ns(dischargeType='LAMA_DAMA', lamaReason='Financial reasons.', attendantName='Suresh', attendantRelationship='Husband',
                    clinicalRisksExplained=True, exitGate='Gate 2')
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        rec = self.record()
        self.assertTrue(rec.clinical_risks_explained)
        self.assertEqual(rec.attendant_relationship, 'Husband')
        self.admission.refresh_from_db()
        self.assertEqual(self.admission.gate_clearance.security_exit_gate, 'Gate 2')

    def test_death_needs_the_immediate_cause(self):
        r = self.ns(dischargeType='DECEASED')
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('cause of death', r.data['error'])

    def test_death_records_only_the_causes_given(self):
        r = self.ns(dischargeType='DECEASED', immediateCause='Cardiac arrest')
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        rec = self.record()
        self.assertEqual(rec.immediate_cause_of_death, 'Cardiac arrest')
        self.assertEqual((rec.antecedent_cause_of_death, rec.underlying_cause_of_death, rec.contributory_conditions), ('', '', ''))
        self.assertEqual((rec.mccd_form_number, rec.body_tag_number, rec.mortuary_freezer_allotted), ('', '', ''))
        self.assertFalse(rec.body_tagged)
        self.assertFalse(rec.death_registration_slip_issued)
        self.assertIsNone(rec.pronouncement_timestamp)

    def test_absconded_needs_where_the_patient_was_last_seen(self):
        r = self.ns(dischargeType='ABSCONDED')
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('last seen', r.data['error'])
        r = self.ns(dischargeType='ABSCONDED', lastSeenLocation='Ward corridor')
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        rec = self.record()
        self.assertIsNone(rec.last_seen_time)
        self.assertEqual((rec.security_officer_notified, rec.patient_belongings_inventory), ('', ''))

    def test_transfer_needs_the_receiving_hospital(self):
        r = self.ns(dischargeType='TRANSFER_OUT')
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('receiving hospital', r.data['error'])
        r = self.ns(dischargeType='TRANSFER_OUT', receivingHospital='City Care Hospital')
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        rec = self.record()
        self.assertEqual(rec.receiving_hospital_name, 'City Care Hospital')
        self.assertEqual((rec.reason_for_transfer, rec.paramedic_in_charge, rec.en_route_critical_instructions, rec.ambulance_type), ('', '', '', ''))
        self.assertFalse(rec.clinical_summary_enclosed)


class DischargeSummaryTests(_Base):
    def test_a_draft_summary_invents_no_course_or_advice(self):
        InpatientDischargeService.update_clinical_gate(self.admission.id, user=self.doc_user, data={'signNow': False})
        s = self.admission.clinical_discharge_summary
        s.refresh_from_db()
        self.assertEqual((s.hospital_course, s.dietary_advice, s.activity_restrictions, s.emergency_red_flags, s.follow_up_instructions),
                         ('', '', '', '', ''))

    def test_quick_discharge_invents_no_summary(self):
        self.client.force_authenticate(user=User.objects.create_user(username='p30_wm', email='p30_wm@h.test', password='x', role=RoleType.WARD_MANAGER))
        r = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/discharge/', {}, format='json')
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        self.admission.refresh_from_db()
        self.assertEqual(self.admission.discharge_summary, '')


class WardRecordTests(_Base):
    def test_a_medicine_record_needs_the_medicine(self):
        r = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/mar/', {'scheduledTime': '08:00'}, format='json')
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(self.admission.mar_records.exists())
        r = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/mar/', {'medicationName': 'Ceftriaxone 1 g'}, format='json')
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        rec = self.admission.mar_records.get()
        self.assertEqual((rec.dosage, rec.scheduled_time), ('', ''))

    def test_a_test_is_not_completed_without_its_result(self):
        o = InpatientInvestigationOrder.objects.create(order_number='INV-P30-1', admission=self.admission, ward=self.ward, test_name='Urine culture')
        r = self.client.post(f'/api/v1/ipd/investigations/{o.id}/complete/', {}, format='json')
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        o.refresh_from_db()
        self.assertNotEqual(o.status, 'COMPLETED')
        self.assertEqual(o.results_summary or '', '')

    def test_blood_needs_the_reason(self):
        r = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/transfusions/', {'bloodComponent': 'PRBC'}, format='json')
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(InpatientBloodTransfusion.objects.filter(admission=self.admission).exists())

    def test_a_reaction_needs_its_symptoms_and_claims_nothing_else(self):
        t = InpatientBloodTransfusion.objects.create(transfusion_number='BT-P30-1', admission=self.admission, ward=self.ward, status='IN_TRANSFUSION')
        url = f'/api/v1/ipd/transfusions/{t.id}/stop-reaction/'
        self.assertEqual(self.client.post(url, {}, format='json').status_code, status.HTTP_400_BAD_REQUEST)
        t.refresh_from_db()
        self.assertEqual(t.status, 'IN_TRANSFUSION')
        r = self.client.post(url, {'reactionSymptoms': 'Rigors at 20 minutes'}, format='json')
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        t.refresh_from_db()
        self.assertEqual((t.reaction_symptoms, t.emergency_interventions), ('Rigors at 20 minutes', ''))
        self.assertFalse(t.blood_bank_notified)
        self.assertFalse(t.unit_returned_for_investigation)

    def test_a_transfusion_is_not_completed_without_the_vitals_taken(self):
        t = InpatientBloodTransfusion.objects.create(transfusion_number='BT-P30-2', admission=self.admission, ward=self.ward, status='IN_TRANSFUSION')
        r = self.client.post(f'/api/v1/ipd/transfusions/{t.id}/complete/', {}, format='json')
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        t.refresh_from_db()
        self.assertEqual(t.status, 'IN_TRANSFUSION')
        r = self.client.post(f'/api/v1/ipd/transfusions/{t.id}/complete/', {'postVitals': {'pulse': 88, 'bp': '110/70'}}, format='json')
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('temperature', r.data['error'])
        full = {'temp': '99.0', 'pulse': 88, 'bp': '110/70', 'rr': 18, 'spo2': 97}
        r = self.client.post(f'/api/v1/ipd/transfusions/{t.id}/complete/', {'postVitals': full}, format='json')
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        t.refresh_from_db()
        self.assertEqual(t.post_transfusion_vitals_json, full)

    def test_an_insurance_top_up_needs_the_amount_and_reason(self):
        url = f'/api/v1/ipd/admissions/{self.admission.id}/tpa-claim/'
        r = self.client.post(url, {'reason': 'ICU stay'}, format='json')
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('amount', r.data['error'])
        r = self.client.post(url, {'requestedAmount': 5000}, format='json')
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('reason', r.data['error'])


class FeeTests(_Base):
    """I4: the doctor's own fee, else nothing; never a made-up amount."""

    def feeless_doctor(self):
        u = User.objects.create_user(username='p30_doc', email='p30_doc@h.test', password='x', role=RoleType.DOCTOR)
        assign_ipd(u)
        return u, DoctorProfile.objects.create(user=u, license_number='P30-1', department='Medicine', consultation_fee=Decimal('0.00'))

    def test_a_round_by_a_doctor_with_no_fee_costs_nothing(self):
        _, doc = self.feeless_doctor()
        rnd = InpatientClinicalRound.objects.create(admission=self.admission, doctor=doc, is_billable=True)
        self.assertEqual(rnd.visit_fee, Decimal('0.00'))

    def test_a_cross_consult_needs_the_specialty_and_takes_the_doctors_fee(self):
        url = f'/api/v1/ipd/admissions/{self.admission.id}/cross-consults/'
        r = self.client.post(url, {'clinicalQuestion': 'Cardiac clearance?'}, format='json')
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('specialty', r.data['error'])
        _, doc = self.feeless_doctor()
        r = self.client.post(url, {'targetSpecialty': 'Cardiology', 'targetDoctorId': str(doc.id)}, format='json')
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        self.assertEqual(InpatientCrossConsultation.objects.get(admission=self.admission).consultation_fee, Decimal('0.00'))

    def test_a_cross_consult_to_a_specialty_with_no_doctor_named_costs_nothing(self):
        r = self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/cross-consults/', {'targetSpecialty': 'Nephrology'}, format='json')
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        self.assertEqual(InpatientCrossConsultation.objects.get(admission=self.admission).consultation_fee, Decimal('0.00'))


class PastStaysTests(_Base):
    """I6: the IPD department admin (who also keeps the medical records) sees past stays, read only."""

    def admin_of(self, code):
        from apps.organization.models import Department, StaffDepartmentAssignment
        u = User.objects.create_user(username=f'p30_{code}', email=f'p30_{code}@h.test', password='x', role=RoleType.DEPARTMENT_ADMIN)
        dept, _ = Department.objects.get_or_create(code=code, defaults={'name': code})
        StaffDepartmentAssignment.objects.create(user=u, department=dept, is_active=True, assigned_by=self.doc_user)
        return u

    def test_the_ipd_department_admin_sees_every_past_stay(self):
        self.admission.status = 'DISCHARGED'
        self.admission.save(update_fields=['status'])
        self.client.force_authenticate(user=self.admin_of('IPD_WARD'))
        r = self.client.get('/api/v1/ipd/discharged')
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        self.assertTrue(r.data['seesAll'])
        self.assertEqual([x['admissionId'] for x in r.data['rows']], [str(self.admission.id)])
        self.assertEqual(self.client.get(f'/api/v1/ipd/discharged/{self.admission.id}').status_code, status.HTTP_200_OK)

    def test_another_departments_admin_does_not(self):
        self.client.force_authenticate(user=self.admin_of('LAB'))
        self.assertEqual(self.client.get('/api/v1/ipd/discharged').status_code, status.HTTP_403_FORBIDDEN)


class ExitDetailsTests(_Base):
    """Follow-up 9 Dec 2026: LAMA and DAMA are told apart; who pronounced death, the MCCD and who took the body are kept."""

    def test_dama_is_kept_apart_from_lama(self):
        r = self.ns(dischargeType='LAMA_DAMA', againstAdvice='DAMA', lamaReason='Family refuses surgery.', attendantName='Suresh')
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        self.assertEqual(self.record().against_advice, 'DAMA')
        self.assertEqual(r.data['against_advice'], 'DAMA')

    def test_against_advice_is_lama_or_dama_only(self):
        r = self.ns(dischargeType='LAMA_DAMA', againstAdvice='OTHER', lamaReason='x', attendantName='Suresh')
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('LAMA or DAMA', r.data['error'])

    def test_death_keeps_who_pronounced_the_certificate_and_who_took_the_body(self):
        r = self.ns(dischargeType='DECEASED', immediateCause='Cardiac arrest', pronouncedBy='Dr Rao', mccdIssued=True, bodyHandedOverTo='Son, Amit')
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        rec = self.record()
        self.assertEqual((rec.pronounced_by, rec.mccd_issued, rec.body_handed_over_to), ('Dr Rao', True, 'Son, Amit'))
        self.assertEqual((r.data['pronounced_by'], r.data['mccd_issued'], r.data['body_handed_over_to']), ('Dr Rao', True, 'Son, Amit'))

    def test_death_details_not_given_stay_blank(self):
        r = self.ns(dischargeType='DECEASED', immediateCause='Cardiac arrest')
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        rec = self.record()
        self.assertEqual((rec.pronounced_by, rec.mccd_issued, rec.body_handed_over_to, rec.against_advice), ('', False, '', ''))


class CleaningTickTests(_Base):
    """Follow-up 9 Dec 2026: the older cleaning service no longer assumes a step was done."""

    def test_finishing_without_ticks_records_no_step_done(self):
        from apps.ipd.cleaning import open_ticket
        ticket = open_ticket(self.admission.bed, self.admission)
        self.assertIsNotNone(ticket)
        InpatientDischargeService.process_terminal_bed_cleaning(ticket.id, self.doc_user, action='COMPLETE', checklist={})
        ticket.refresh_from_db()
        self.assertEqual((ticket.mattress_sanitized, ticket.linen_changed, ticket.side_rails_and_monitors_disinfected,
                          ticket.bathroom_sanitized, ticket.curtains_changed, ticket.uv_germicidal_cycle_run), (False,) * 6)


class VitalsReadingTests(_Base):
    """Follow-up 9 Dec 2026: vitals hold only readings a nurse took; a missing reading is asked for, never filled with a normal one."""
    FULL = {'systolicBp': 132, 'diastolicBp': 86, 'pulseBpm': 92, 'respiratoryRate': 20, 'temperatureF': '99.4', 'spo2Percent': 95}

    def post(self, body):
        return self.client.post(f'/api/v1/ipd/admissions/{self.admission.id}/vitals/', body, format='json')

    def test_each_missing_reading_is_asked_for(self):
        from apps.ipd.models import InpatientVitals
        for key, word in [('systolicBp', 'blood pressure'), ('diastolicBp', 'blood pressure'), ('pulseBpm', 'pulse'),
                          ('respiratoryRate', 'breathing rate'), ('temperatureF', 'temperature'), ('spo2Percent', 'SpO2')]:
            body = {k: v for k, v in self.FULL.items() if k != key}
            r = self.post(body)
            self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST, key)
            self.assertIn(word, r.data['error'])
            r = self.post({**body, key: ''})
            self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST, key)
        self.assertFalse(InpatientVitals.objects.filter(admission=self.admission).exists())

    def test_the_readings_given_are_kept(self):
        from apps.ipd.models import InpatientVitals
        r = self.post(self.FULL)
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        v = InpatientVitals.objects.get(admission=self.admission)
        self.assertEqual((v.systolic_bp, v.diastolic_bp, v.pulse_bpm, v.respiratory_rate, str(v.temperature_f), v.spo2_percent),
                         (132, 86, 92, 20, '99.40', 95))


class TransfusionReadingTests(_Base):
    """Follow-up 9 Dec 2026: transfusion vitals before and during hold only what the nurse measured."""
    FULL = {'temp': '98.8', 'pulse': 84, 'bp': '118/76', 'rr': 16, 'spo2': 98}

    def transfusion(self, state):
        return InpatientBloodTransfusion.objects.create(transfusion_number=f'BT-P31-{state}', admission=self.admission, ward=self.ward, status=state,
                                                        patient_blood_group='O_POSITIVE')

    def start(self, t, vitals):
        body = {'bagSerialNumber': 'BB-1', 'donorBloodGroup': 'O_POSITIVE', 'patientBloodGroup': 'O_POSITIVE', 'crossMatchReference': 'XM-1',
                'dualVerificationConfirmed': True, 'nurseWitnessId': str(self.nurse_user.id)}
        if vitals is not None:
            body['baselineVitalsJson'] = vitals
        return self.client.post(f'/api/v1/ipd/transfusions/{t.id}/verify-and-start', body, format='json')

    def test_the_bag_is_not_hung_without_the_readings_before(self):
        t = self.transfusion('ORDERED')
        for vitals in (None, {}, {**self.FULL, 'bp': ''}, {k: v for k, v in self.FULL.items() if k != 'spo2'}):
            r = self.start(t, vitals)
            self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST, vitals)
            self.assertIn('before the transfusion', r.data['error'])
        t.refresh_from_db()
        self.assertEqual(t.status, 'ORDERED')
        r = self.start(t, self.FULL)
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        t.refresh_from_db()
        self.assertEqual(t.baseline_vitals_json, self.FULL)

    def test_monitoring_needs_the_readings(self):
        t = self.transfusion('IN_TRANSFUSION')
        url = f'/api/v1/ipd/transfusions/{t.id}/log-vitals'
        for vitals in (None, {}, {**self.FULL, 'temp': ' '}):
            body = {'vitalsType': '15MIN'} if vitals is None else {'vitalsType': '15MIN', 'vitals': vitals}
            r = self.client.post(url, body, format='json')
            self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST, vitals)
        t.refresh_from_db()
        self.assertFalse(t.vitals_15min_json)
        r = self.client.post(url, {'vitalsType': '15MIN', 'vitals': self.FULL}, format='json')
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        t.refresh_from_db()
        self.assertEqual(t.vitals_15min_json, self.FULL)


class TransfusionWitnessTests(_Base):
    """Follow-up 9 Dec 2026: the second nurse at the bedside is the nurse staff chose, never one picked by the server."""
    FULL = {'temp': '98.8', 'pulse': 84, 'bp': '118/76', 'rr': 16, 'spo2': 98}

    def start(self, witness):
        t = InpatientBloodTransfusion.objects.create(transfusion_number=f'BT-W-{InpatientBloodTransfusion.objects.count() + 1}',
                                                     admission=self.admission, ward=self.ward, status='ORDERED')
        body = {'bagSerialNumber': 'BB-1', 'dualVerificationConfirmed': True, 'baselineVitalsJson': self.FULL}
        if witness is not None:
            body['nurseWitnessId'] = witness
        return t, self.client.post(f'/api/v1/ipd/transfusions/{t.id}/verify-and-start', body, format='json')

    def nurse(self, name, ipd=True):
        u = User.objects.create_user(username=f'w_{name}', email=f'w_{name}@h.test', password='x', role=RoleType.NURSE, first_name=name.title())
        if ipd:
            assign_ipd(u)
        return u

    def test_no_second_nurse_no_start(self):
        self.nurse('spare')   # another IPD nurse exists, but nobody chose her
        for witness in (None, '', 'not-a-uuid', '00000000-0000-0000-0000-000000000000'):
            t, r = self.start(witness)
            self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST, witness)
            self.assertIn('second nurse', r.data['error'])
            t.refresh_from_db()
            self.assertEqual((t.status, t.nurse_witness_id), ('ORDERED', None))

    def test_the_witness_is_another_ipd_nurse(self):
        self.client.force_authenticate(user=self.nurse_user)
        _, r = self.start(str(self.nurse_user.id))
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('another nurse', r.data['error'])
        _, r = self.start(str(self.nurse('outside', ipd=False).id))
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        _, r = self.start(str(self.doc_user.id))
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        chosen = self.nurse('priya')
        t, r = self.start(str(chosen.id))
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        t.refresh_from_db()
        self.assertEqual((t.nurse_witness, t.nurse_primary), (chosen, self.nurse_user))

    def test_the_ward_lists_its_nurses_to_choose_from(self):
        self.client.force_authenticate(user=self.nurse_user)
        priya, outside = self.nurse('priya'), self.nurse('outside', ipd=False)
        r = self.client.get('/api/v1/ipd/nurses/')
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        ids = [x['id'] for x in r.data]
        self.assertIn(str(priya.id), ids)
        self.assertNotIn(str(outside.id), ids)
        self.assertNotIn(str(self.nurse_user.id), ids)   # not yourself
        self.assertEqual(next(x['name'] for x in r.data if x['id'] == str(priya.id)), 'Priya')

