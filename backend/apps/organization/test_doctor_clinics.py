"""Clinics per doctor (doctor-access plan, Phase 3B): a doctor works in several clinics, each with its own fee; the OPD
visit records the clinic and is priced from it; posting to a second clinic no longer overwrites the first."""
from decimal import Decimal

from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import DoctorProfile, RoleType
from apps.opd import services as opd
from apps.opd.models import OpdVisit
from apps.organization import access, clinics, jobs
from apps.organization.models import DepartmentService, DoctorClinic
from apps.patients.models import Patient

from .test_clinics import BASE, ClinicTestBase, mk


class DoctorClinicTests(ClinicTestBase):
    def setUp(self):
        super().setUp()
        self.create()                                                                 # ENT, consultation 400
        self.create(code='CARDIO', name='Cardiology OPD', consultationFee='900', services=[], roleLabels={})
        for code in ('ENT-CONSULT', 'CARDIO-CONSULT'):
            self.as_(self.billing).post(f'{BASE}/clinic-services/{DepartmentService.objects.get(code=code).id}/decide', {'approve': True}, format='json')
        self.rec = mk('rec', RoleType.RECEPTIONIST)
        self.patient = Patient.objects.create(uhid='NH-DC-1', first_name='Sita', last_name='R', date_of_birth='1970-01-01', gender='FEMALE', phone_number='2')

    def profile(self, u):
        return DoctorProfile.objects.get(user=u)

    def test_a_second_clinic_is_added_not_overwriting_the_first(self):
        access.assign(self.doc, 'ENT', self.ha, reason='ENT clinic')
        access.assign(self.doc, 'CARDIO', self.ha, reason='Tuesday cardiology OPD')
        p = self.profile(self.doc)
        self.assertEqual(p.department, 'ENT Clinic')                                  # the main specialty stays the first
        self.assertEqual([(c['code'], c['fee']) for c in clinics.doctor_clinics(p)], [('ENT', 400.0), ('CARDIO', 900.0)])

    def test_the_visit_records_its_clinic_and_is_priced_from_it(self):
        access.assign(self.doc, 'ENT', self.ha, reason='ENT clinic')
        access.assign(self.doc, 'CARDIO', self.ha, reason='Tuesday cardiology OPD')
        v = opd.issue_visit(user=self.rec, patient=self.patient, doctor=self.profile(self.doc), clinic='CARDIO')
        self.assertEqual((v.clinic.code, v.fee_amount), ('CARDIO', Decimal('900.00')))
        # a clinic the doctor does not work in is refused
        other = Patient.objects.create(uhid='NH-DC-2', first_name='Om', last_name='P', date_of_birth='1970-01-01', gender='MALE', phone_number='3')
        with self.assertRaises(ValidationError):
            opd.issue_visit(user=self.rec, patient=other, doctor=self.profile(self.doc), clinic='ORTHO')
        # with two clinics and none chosen, the visit is the general OPD one (as before)
        w = opd.issue_visit(user=self.rec, patient=other, doctor=self.profile(self.doc))
        self.assertIsNone(w.clinic)

    def test_a_doctor_with_one_clinic_gets_it_without_asking(self):
        access.assign(self.doc, 'ENT', self.ha, reason='ENT clinic')
        v = opd.issue_visit(user=self.rec, patient=self.patient, doctor=self.profile(self.doc))
        self.assertEqual((v.clinic.code, v.fee_amount), ('ENT', Decimal('400.00')))

    def test_each_clinic_lists_only_its_own_visits(self):
        access.assign(self.doc, 'ENT', self.ha, reason='ENT clinic')
        access.assign(self.doc, 'CARDIO', self.ha, reason='Tuesday cardiology OPD')
        opd.issue_visit(user=self.rec, patient=self.patient, doctor=self.profile(self.doc), clinic='CARDIO')
        day = timezone.localdate()
        from apps.organization.models import Department
        self.assertEqual(clinics._visits(Department.objects.get(code='CARDIO'), day).count(), 1)
        self.assertEqual(clinics._visits(Department.objects.get(code='ENT'), day).count(), 0)

    def test_ending_a_posting_ends_that_clinic_only(self):
        access.assign(self.doc, 'ENT', self.ha, reason='ENT clinic')
        access.assign(self.doc, 'CARDIO', self.ha, reason='Tuesday cardiology OPD')
        access.end(self.doc, 'CARDIO', self.ha, reason='Stopped the Tuesday OPD')
        self.assertEqual([c['code'] for c in clinics.doctor_clinics(self.profile(self.doc))], ['ENT'])
        self.assertFalse(DoctorClinic.objects.filter(doctor__user=self.doc, department__code='CARDIO', is_active=True).exists())

    def test_the_approved_fee_does_not_overwrite_a_doctor_who_works_in_another_clinic(self):
        access.assign(self.doc, 'ENT', self.ha, reason='ENT clinic')
        p = self.profile(self.doc)
        self.assertEqual(p.consultation_fee, Decimal('400.00'))                       # one clinic: as before
        access.assign(self.doc, 'CARDIO', self.ha, reason='Tuesday cardiology OPD')
        self.assertEqual(self.profile(self.doc).consultation_fee, Decimal('400.00'))  # Cardiology's 900 stays per clinic

    def test_a_surgeon_runs_a_cardiology_opd_as_clinic_consultant(self):
        access.assign(self.surgeon, 'CARDIO', self.ha, reason='Tuesday OPD', job=jobs.CLINIC_CONSULTANT)
        self.assertEqual([c['code'] for c in clinics.doctor_clinics(self.profile(self.surgeon))], ['CARDIO'])

    def test_the_desk_doctor_list_carries_each_doctors_clinics(self):
        access.assign(self.doc, 'ENT', self.ha, reason='ENT clinic')
        access.assign(self.doc, 'CARDIO', self.ha, reason='Tuesday cardiology OPD')
        p = self.profile(self.doc)
        p.staff_ref = 'stf-dc'
        p.save(update_fields=['staff_ref'])
        rows = self.as_(self.rec).get('/api/v1/opd/doctors/').json()['doctors']
        me = next(d for d in rows if d['staffRef'] == 'stf-dc')
        self.assertEqual([(c['code'], c['fee']) for c in me['clinics']], [('ENT', 400.0), ('CARDIO', 900.0)])


class SwitcherWorkspaceTests(DoctorClinicTests):
    """Doctor-access Phase 4: the switcher's list (user.workspaces) has each destination once and keeps the role desk."""
    def spaces(self, u):
        from apps.accounts.serializers import UserSerializer
        return [(w['name'], w['route']) for w in UserSerializer(u).data['workspaces']]

    def test_two_clinics_that_open_the_same_desk_are_one_entry(self):
        access.assign(self.doc, 'ENT', self.ha, reason='ENT clinic')
        access.assign(self.doc, 'CARDIO', self.ha, reason='Tuesday cardiology OPD')
        self.assertEqual(self.spaces(self.doc), [('ENT Clinic · Cardiology OPD', '/doctor')])

    def test_a_doctor_posted_elsewhere_keeps_their_own_desk(self):
        from apps.organization.models import Department
        Department.objects.get_or_create(code='IPD_WARD', defaults={'name': 'Inpatient Care Wards'})
        access.assign(self.doc, 'IPD_WARD', self.ha, reason='Ward rounds')
        self.assertEqual(self.spaces(self.doc), [('Inpatient Care Wards', '/ipd'), ('My desk (Doctor)', '/doctor')])

    def test_one_workspace_needs_no_switcher(self):
        access.assign(self.nurse, 'ENT', self.ha, reason='ENT nurse')
        self.assertEqual(len(self.spaces(self.nurse)), 1)
