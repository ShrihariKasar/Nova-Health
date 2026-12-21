"""Care team (doctor-access plan, Phase 1; decisions of 6 Nov 2026)."""
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.audit.models import AuditLog
from apps.ipd.models import CareTeamMember, InpatientAdmission
from apps.ipd.permissions import treating_consultant
from apps.ipd.testing import assign_ipd
from apps.patients.models import Patient


def mk(name, role, doctor=False):
    u = User.objects.create_user(username=name, email=f'{name}@h.test', password='x', role=role, first_name=name.title(), last_name='T')
    if doctor:
        DoctorProfile.objects.create(user=u, license_number=f'LIC-{name}', department='Surgery', qualification='MS')
    return u


class CareTeamTests(APITestCase):
    def setUp(self):
        self.admitting = mk('chang', RoleType.SURGEON, doctor=True)
        self.joshi = mk('joshi', RoleType.DOCTOR, doctor=True)
        self.rao = mk('rao', RoleType.DOCTOR, doctor=True)
        self.outsider = mk('outsider', RoleType.DOCTOR, doctor=True)
        self.admin = mk('ipdadmin', RoleType.DEPARTMENT_ADMIN)
        self.wm = mk('wardmgr', RoleType.WARD_MANAGER)
        self.nurse = mk('nurse1', RoleType.NURSE)
        assign_ipd(self.admin, self.nurse)
        patient = Patient.objects.create(uhid='UHID-CT-1', first_name='Laxman', last_name='Kumar', gender='MALE', date_of_birth='1945-01-01')
        self.adm = InpatientAdmission.objects.create(admission_number='IPD-CT-1', patient=patient, status='POST_OP', ward_name='SICU',
                                                     admitting_doctor=self.admitting.doctor_profile, admission_date=timezone.now())

    def url(self, tail=''):
        return f'/api/v1/ipd/admissions/{self.adm.id}/care-team{tail}'

    def as_(self, u):
        self.client.force_authenticate(user=u)
        return self.client

    def active(self):
        return {(m.user.username, m.job) for m in CareTeamMember.objects.filter(admission=self.adm, ended_at__isnull=True)}

    def test_admitting_doctor_becomes_primary_automatically_and_is_shown_as_attending(self):
        r = self.as_(self.admin).get(self.url())
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()['primary']['name'], 'Chang T')
        self.assertEqual(self.active(), {('chang', 'PRIMARY')})
        self.as_(self.admin).get(self.url())
        self.assertEqual(CareTeamMember.objects.filter(admission=self.adm).count(), 1)      # added once

    def test_ipd_admin_changes_primary_with_reason_and_old_primary_stays_as_consultant(self):
        c = self.as_(self.admin)
        self.assertEqual(c.post(self.url('/primary'), {'userId': str(self.joshi.id), 'reason': ''}, format='json').status_code, 400)
        r = c.post(self.url('/primary'), {'userId': str(self.joshi.id), 'reason': 'Medical case now, surgeon steps back'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(self.active(), {('joshi', 'PRIMARY'), ('chang', 'CONSULTANT')})
        change = r.json()['changes'][0]
        self.assertEqual((change['kind'], change['from'], change['to'], change['status']), ('ADMIN', 'Chang T', 'Joshi T', 'ACCEPTED'))
        self.assertTrue(AuditLog.objects.filter(action='PRIMARY_CONSULTANT_CHANGED', entity_id=str(self.adm.id)).exists())
        # the old primary leaves only when ended separately
        old = CareTeamMember.objects.get(admission=self.adm, user=self.admitting, job='CONSULTANT', ended_at__isnull=True)
        self.assertEqual(c.post(f'/api/v1/ipd/care-team/{old.id}/end', {'reason': 'No longer involved'}, format='json').status_code, 200)
        self.assertEqual(self.active(), {('joshi', 'PRIMARY')})

    def test_only_ipd_admin_changes_primary_directly(self):
        r = self.as_(self.admitting).post(self.url('/primary'), {'userId': str(self.joshi.id), 'reason': 'Want to hand over'}, format='json')
        self.assertEqual(r.status_code, 403)

    def test_handover_takes_effect_only_when_the_incoming_consultant_accepts(self):
        r = self.as_(self.admitting).post(self.url('/handover'), {'userId': str(self.joshi.id), 'reason': 'Post-op medical care'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        hid = r.json()['pendingHandover']['id']
        self.assertEqual(self.active(), {('chang', 'PRIMARY')})                              # nothing changes yet
        # someone else cannot accept it, and the incoming consultant sees it in their list
        self.assertEqual(self.as_(self.rao).post(f'/api/v1/ipd/primary-handovers/{hid}/accept', {}, format='json').status_code, 403)
        mine = self.as_(self.joshi).get('/api/v1/ipd/primary-handovers/mine').json()
        self.assertEqual([m['admissionNumber'] for m in mine], ['IPD-CT-1'])
        # the incoming consultant (not IPD staff) can open the team to decide
        self.assertEqual(self.as_(self.joshi).get(self.url()).status_code, 200)
        r = self.as_(self.joshi).post(f'/api/v1/ipd/primary-handovers/{hid}/accept', {}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(self.active(), {('joshi', 'PRIMARY'), ('chang', 'CONSULTANT')})
        ch = r.json()['changes'][0]
        self.assertEqual((ch['kind'], ch['from'], ch['to'], ch['initiatedBy'], ch['decidedBy'], ch['status']),
                         ('HANDOVER', 'Chang T', 'Joshi T', 'Chang T', 'Joshi T', 'ACCEPTED'))

    def test_handover_can_be_declined_with_a_reason_or_cancelled_and_only_one_waits_at_a_time(self):
        hid = self.as_(self.admitting).post(self.url('/handover'), {'userId': str(self.joshi.id), 'reason': 'Post-op care'}, format='json').json()['pendingHandover']['id']
        self.assertEqual(self.as_(self.admitting).post(self.url('/handover'), {'userId': str(self.rao.id), 'reason': 'Second try'}, format='json').status_code, 409)
        self.assertEqual(self.as_(self.joshi).post(f'/api/v1/ipd/primary-handovers/{hid}/decline', {'note': ''}, format='json').status_code, 400)
        self.assertEqual(self.as_(self.joshi).post(f'/api/v1/ipd/primary-handovers/{hid}/decline', {'note': 'On leave this week'}, format='json').status_code, 200)
        self.assertEqual(self.active(), {('chang', 'PRIMARY')})
        hid = self.as_(self.admitting).post(self.url('/handover'), {'userId': str(self.rao.id), 'reason': 'Post-op care'}, format='json').json()['pendingHandover']['id']
        self.assertEqual(self.as_(self.admitting).post(f'/api/v1/ipd/primary-handovers/{hid}/cancel', {}, format='json').status_code, 200)

    def test_only_the_current_primary_starts_a_handover(self):
        r = self.as_(self.joshi).post(self.url('/handover'), {'userId': str(self.rao.id), 'reason': 'Taking over'}, format='json')
        self.assertEqual(r.status_code, 403)

    def test_primary_adds_and_ends_members_and_cannot_end_the_primary(self):
        r = self.as_(self.admitting).post(self.url(), {'userId': str(self.rao.id), 'job': 'CONSULTANT', 'reason': 'Cardiology opinion'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertIn(('rao', 'CONSULTANT'), self.active())
        primary = CareTeamMember.objects.get(admission=self.adm, job='PRIMARY', ended_at__isnull=True)
        self.assertEqual(self.as_(self.admin).post(f'/api/v1/ipd/care-team/{primary.id}/end', {'reason': 'Remove'}, format='json').status_code, 409)
        # a nurse cannot be a consultant, and a non-manager cannot add
        self.assertEqual(self.as_(self.admitting).post(self.url(), {'userId': str(self.nurse.id), 'job': 'CONSULTANT', 'reason': 'Wrong job'}, format='json').status_code, 400)
        self.assertEqual(self.as_(self.nurse).post(self.url(), {'userId': str(self.joshi.id), 'job': 'CONSULTANT', 'reason': 'Not mine to add'}, format='json').status_code, 403)

    def test_ward_manager_sets_the_nurse_in_charge_and_a_new_one_replaces_the_old(self):
        n2 = mk('nurse2', RoleType.NURSE)
        c = self.as_(self.wm)
        self.assertEqual(c.post(self.url(), {'userId': str(self.nurse.id), 'job': 'NURSE_IN_CHARGE', 'reason': 'Day shift ICU'}, format='json').status_code, 201)
        self.assertEqual(c.post(self.url(), {'userId': str(n2.id), 'job': 'NURSE_IN_CHARGE', 'reason': 'Night shift ICU'}, format='json').status_code, 201)
        self.assertEqual({j for u, j in self.active() if j == 'NURSE_IN_CHARGE'}, {'NURSE_IN_CHARGE'})
        self.assertIn(('nurse2', 'NURSE_IN_CHARGE'), self.active())
        self.assertEqual(c.post(self.url(), {'userId': str(self.rao.id), 'job': 'CONSULTANT', 'reason': 'Ward manager adds doctor'}, format='json').status_code, 403)

    def test_a_doctor_outside_ipd_and_the_team_cannot_see_it_but_a_member_can_and_counts_as_treating(self):
        self.assertEqual(self.as_(self.outsider).get(self.url()).status_code, 403)
        self.as_(self.admitting).post(self.url(), {'userId': str(self.outsider.id), 'job': 'CONSULTANT', 'reason': 'Called in for opinion'}, format='json')
        self.assertEqual(self.as_(self.outsider).get(self.url()).status_code, 200)
        self.assertTrue(treating_consultant(self.outsider, self.adm))

    def test_no_changes_after_discharge(self):
        self.as_(self.admin).get(self.url())
        InpatientAdmission.objects.filter(id=self.adm.id).update(status='DISCHARGED')
        r = self.as_(self.admin).post(self.url('/primary'), {'userId': str(self.joshi.id), 'reason': 'Too late now'}, format='json')
        self.assertEqual(r.status_code, 409)


class CareTeamAccessTests(CareTeamTests):
    """Phase 2: a doctor on the care team uses the IPD endpoints for that one admission, without an IPD posting."""
    def test_care_team_doctor_opens_their_patient_only(self):
        other = InpatientAdmission.objects.create(admission_number='IPD-CT-2', patient=self.adm.patient, status='ADMITTED',
                                                  ward_name='Ward', admitting_doctor=self.joshi.doctor_profile, admission_date=timezone.now())
        c = self.as_(self.admitting)                                    # a surgeon with no IPD posting
        for tail in ('', 'vitals/', 'rounds/', 'cpoe/', 'medications/', 'investigations/', 'ledger/'):
            self.assertEqual(c.get(f'/api/v1/ipd/admissions/{self.adm.id}/{tail}').status_code, 200, tail)
            self.assertEqual(c.get(f'/api/v1/ipd/admissions/{other.id}/{tail}').status_code, 403, tail)
        # whole-ward lists stay closed, and a nurse-only write stays with the nurses
        self.assertEqual(c.get('/api/v1/ipd/admissions/').status_code, 403)
        self.assertEqual(c.post(f'/api/v1/ipd/admissions/{self.adm.id}/vitals/', {}, format='json').status_code, 403)

    def test_access_ends_with_the_membership(self):
        r = self.as_(self.admin).post(self.url(), {'userId': str(self.rao.id), 'job': 'CONSULTANT', 'reason': 'Cardiology opinion'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        r = self.as_(self.rao).get(f'/api/v1/ipd/admissions/{self.adm.id}/')
        self.assertEqual(r.status_code, 200, r.data)
        m = CareTeamMember.objects.get(admission=self.adm, user=self.rao, ended_at__isnull=True)
        self.as_(self.admin).post(f'/api/v1/ipd/care-team/{m.id}/end', {'reason': 'Opinion given'}, format='json')
        self.assertEqual(self.as_(self.rao).get(f'/api/v1/ipd/admissions/{self.adm.id}/').status_code, 403)
        self.assertEqual(self.as_(self.admitting).get(f'/api/v1/ipd/admissions/{self.adm.id}/').status_code, 200)   # the primary keeps it

    def test_my_patients_lists_my_inpatients_for_doctors_only(self):
        r = self.as_(self.admitting).get('/api/v1/ipd/my-patients/')
        self.assertEqual(r.status_code, 200)
        rows = r.json()['inpatients']
        self.assertEqual([(x['admissionNumber'], x['myJobs']) for x in rows], [('IPD-CT-1', ['Primary consultant'])])
        self.assertEqual(self.as_(self.rao).get('/api/v1/ipd/my-patients/').json()['inpatients'], [])
        self.assertEqual(self.as_(self.nurse).get('/api/v1/ipd/my-patients/').status_code, 200)   # IPD staff: empty lists
        self.assertEqual(self.as_(mk('cashier1', RoleType.CASHIER)).get('/api/v1/ipd/my-patients/').status_code, 403)


class CosignTests(CareTeamTests):
    """Phase 6: entered for a doctor (by a doctor, their assistant, or a nurse's verbal order) waits for that doctor's
    co-sign; nothing is put under a doctor's name silently."""
    SOAP = {'subjectiveNotes': 'Pain 4/10', 'objectiveFindings': 'Wound clean', 'assessment': 'Recovering', 'planOfCare': 'Mobilise'}

    def setUp(self):
        super().setUp()
        from apps.opd.models import AssistantAssignment
        self.scribe = mk('scribe', RoleType.DOCTOR_ASSISTANT)
        AssistantAssignment.objects.create(assistant=self.scribe, doctor=self.admitting.doctor_profile)
        self.resident = mk('resident', RoleType.DOCTOR, doctor=True)
        assign_ipd(self.resident)
        self.chang = str(self.admitting.doctor_profile.id)

    def rounds(self, who, **body):
        return self.as_(who).post(f'/api/v1/ipd/admissions/{self.adm.id}/rounds/', {**self.SOAP, **body}, format='json')

    def cpoe(self, who, **body):
        return self.as_(who).post(f'/api/v1/ipd/admissions/{self.adm.id}/cpoe/', {'orderType': 'DIET', 'directiveText': 'Soft diet', **body}, format='json')

    def test_a_doctor_writing_their_own_note_needs_no_cosign(self):
        r = self.rounds(self.admitting)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.json()['entryMode'], r.json()['cosignStatus'], r.json()['enteredByName']), ('', '', 'Chang T'))

    def test_the_assistant_writes_the_note_for_their_doctor_and_the_doctor_signs(self):
        r = self.rounds(self.scribe, doctorId=self.chang)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.json()['doctorName'], r.json()['enteredByName'], r.json()['cosignStatus']), ('Dr. Chang T', 'Scribe T', 'PENDING'))
        q = self.as_(self.admitting).get('/api/v1/ipd/cosign/mine/').json()['items']
        self.assertEqual([(x['kind'], x['enteredBy']) for x in q], [('round', 'Scribe T')])
        self.assertEqual(self.as_(self.joshi).post(f"/api/v1/ipd/cosign/round/{q[0]['id']}/sign/", {}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.admitting).post(f"/api/v1/ipd/cosign/round/{q[0]['id']}/sign/", {}, format='json').status_code, 200)
        self.assertEqual(self.as_(self.admitting).get('/api/v1/ipd/cosign/mine/').json()['items'], [])
        self.assertTrue(AuditLog.objects.filter(action='IPD_COSIGNED').exists())

    def test_the_assistant_writes_notes_only_for_their_own_doctor_and_never_orders(self):
        self.assertEqual(self.rounds(self.scribe, doctorId=str(self.joshi.doctor_profile.id)).status_code, 400)   # not on the team
        self.as_(self.admin).post(self.url(), {'userId': str(self.joshi.id), 'job': 'CONSULTANT', 'reason': 'Second opinion'}, format='json')
        self.assertEqual(self.rounds(self.scribe, doctorId=str(self.joshi.doctor_profile.id)).status_code, 403)   # not their doctor
        self.assertEqual(self.cpoe(self.scribe, orderedById=self.chang).status_code, 403)
        self.assertEqual(self.rounds(self.scribe).status_code, 400)                                               # must name the doctor

    def test_a_nurse_order_is_a_verbal_order_with_read_back_and_in_force_at_once(self):
        self.assertEqual(self.cpoe(self.nurse, orderedById=self.chang).status_code, 403)
        r = self.cpoe(self.nurse, orderedById=self.chang, verbalOrder=True, readBack=True)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.json()['entryMode'], r.json()['isActive'], r.json()['cosignStatus']), ('VERBAL', True, 'PENDING'))
        self.assertEqual(self.rounds(self.nurse, doctorId=self.chang).status_code, 403)                           # notes: doctors only

    def test_a_rejected_order_stops_and_a_reason_is_needed(self):
        r = self.cpoe(self.resident, orderedById=self.chang)
        self.assertEqual(r.json()['entryMode'], 'ON_BEHALF')
        oid = r.json()['id']
        self.assertEqual(self.as_(self.admitting).post(f'/api/v1/ipd/cosign/cpoe/{oid}/reject/', {'note': ''}, format='json').status_code, 400)
        self.assertEqual(self.as_(self.admitting).post(f'/api/v1/ipd/cosign/cpoe/{oid}/reject/', {'note': 'Keep nil by mouth'}, format='json').status_code, 200)
        from apps.ipd.models import InpatientCpoeDirective
        d = InpatientCpoeDirective.objects.get(id=oid)
        self.assertEqual((d.cosign_status, d.is_active), ('REJECTED', False))

    def test_overdue_after_24_hours_shows_on_the_ward(self):
        from datetime import timedelta
        from apps.ipd.models import InpatientClinicalRound
        rid = self.rounds(self.scribe, doctorId=self.chang).json()['id']
        InpatientClinicalRound.objects.filter(id=rid).update(created_at=timezone.now() - timedelta(hours=25))
        self.assertTrue(self.as_(self.admitting).get('/api/v1/ipd/cosign/mine/').json()['items'][0]['overdue'])
        self.assertEqual(len(self.as_(self.nurse).get('/api/v1/ipd/cosign/overdue/').json()['items']), 1)
        self.assertEqual(self.as_(self.admitting).get('/api/v1/ipd/my-patients/').json()['counts']['toSignOverdue'], 1)

    def test_the_assistant_sees_their_doctors_patients(self):
        rows = self.as_(self.scribe).get('/api/v1/ipd/my-patients/').json()['inpatients']
        self.assertEqual([(r['admissionNumber'], r['myJobs']) for r in rows], [('IPD-CT-1', ['For Dr. Chang T'])])
        self.assertEqual(self.as_(self.scribe).get(f'/api/v1/ipd/admissions/{self.adm.id}/').status_code, 200)
        self.assertEqual(self.as_(self.scribe).get(f'/api/v1/ipd/admissions/{self.adm.id}/medications/').status_code, 403)
