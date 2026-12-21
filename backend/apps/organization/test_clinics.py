"""Template departments (clinics.py, decided 5 Nov 2026): only the Hospital Admin creates them, from the OPD-style
template with renamed copies of the template roles; surgical or not; services wait for Billing's price approval
before they can be charged; the department appears on the login screen and in the admin overview."""
from decimal import Decimal

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.audit.models import AuditLog
from apps.billing.models import BillableChargeItem, TariffMaster
from apps.opd.models import OpdVisit
from apps.organization import access
from apps.organization.models import Department, DepartmentService
from apps.patients.models import Patient

BASE = '/api/v1/organization'


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class ClinicTestBase(TestCase):
    def setUp(self):
        self.ha = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.sa = mk('sa', RoleType.SUPER_ADMIN)
        self.da = mk('entadmin', RoleType.DEPARTMENT_ADMIN)
        self.doc = mk('entdoc', RoleType.DOCTOR)
        self.nurse = mk('entnurse', RoleType.NURSE)
        self.pharm = mk('pharm', RoleType.PHARMACIST)
        self.surgeon = mk('cutter', RoleType.SURGEON)
        self.billing = mk('badmin', RoleType.BILLING_ADMIN)
        self.cashier = mk('cash', RoleType.CASHIER)
        self.c = APIClient()

    def as_(self, u):
        self.c.force_authenticate(u)
        return self.c

    def create(self, **extra):
        body = {'action': 'create', 'code': 'ent', 'name': 'ENT Clinic', 'floor': 2, 'consultationFee': '400',
                'roleLabels': {'DOCTOR': 'ENT Specialist', 'NURSE': 'ENT Nurse'},
                'services': [{'code': 'ENT-AUDIO', 'name': 'Audiometry', 'price': '600'}], **extra}
        return self.as_(self.ha).post(f'{BASE}/departments/admin', body, format='json')


class ClinicCreateTests(ClinicTestBase):
    def test_only_the_hospital_admin_creates_from_the_template(self):
        for u in (self.sa, self.da, self.cashier):
            r = self.as_(u).post(f'{BASE}/departments/admin', {'action': 'create', 'code': 'ENT', 'name': 'ENT Clinic'}, format='json')
            self.assertEqual(r.status_code, 403, u.username)
        r = self.create()
        self.assertEqual(r.status_code, 200, r.content)
        d = Department.objects.get(code='ENT')
        self.assertEqual((d.template, d.department_type, d.is_surgical), ('CLINIC', 'CLINICAL', False))
        self.assertEqual(r.json()['clinic']['roles'][1], {'role': 'DOCTOR', 'label': 'ENT Specialist', 'count': 0})
        self.assertNotIn('SURGEON', [x['role'] for x in r.json()['clinic']['roles']])        # non-surgical
        self.assertTrue(AuditLog.objects.filter(action='DEPARTMENT_CREATED', entity_id=str(d.id)).exists())

    def test_built_in_kinds_and_new_roles_are_refused(self):
        for code in ('LAB', 'PHARMACY', 'ICU', 'ED'):
            self.assertEqual(self.create(code=code, name=f'Another {code}').status_code, 400, code)
        r = self.create(roleLabels={'PHARMACIST': 'Clinic pharmacist'})
        self.assertEqual(r.status_code, 400)
        self.assertIn('renamed copies', r.json()['error'])
        self.assertFalse(Department.objects.filter(code='ENT').exists())

    def test_hospital_admin_renames_roles_and_switches_surgical(self):
        self.create()
        r = self.as_(self.ha).patch(f'{BASE}/clinics/ENT', {'surgical': True, 'roleLabels': {'SURGEON': 'ENT Surgeon'}}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertIn({'role': 'SURGEON', 'label': 'ENT Surgeon'}, r.json()['roles'])
        self.assertEqual(self.as_(self.da).patch(f'{BASE}/clinics/ENT', {'surgical': False}, format='json').status_code, 403)


class ClinicStaffTests(ClinicTestBase):
    def setUp(self):
        super().setUp()
        self.create()

    def test_only_template_roles_are_posted_and_doctors_join_the_opd_desk(self):
        access.assign(self.nurse, 'ENT', self.ha)
        with self.assertRaises(ValueError):
            access.assign(self.pharm, 'ENT', self.ha)
        with self.assertRaises(ValueError):
            access.assign(self.surgeon, 'ENT', self.ha)                  # not a surgical department
        # the same rule through the Staff screen is a clear 400, not a server error
        r = self.as_(self.ha).post(f'{BASE}/staff/{self.pharm.id}/assign', {'department': 'ENT', 'reason': 'Posting check'}, format='json')
        self.assertEqual(r.status_code, 400, r.content)
        self.assertIn('template roles', r.json()['error'])
        access.assign(self.doc, 'ENT', self.ha)
        p = DoctorProfile.objects.get(user=self.doc)
        self.assertEqual((p.department, p.consultation_fee), ('ENT Clinic', Decimal('0.00')))   # fee not approved yet

    def test_login_routes_and_login_card(self):
        from apps.accounts.serializers import UserSerializer
        access.assign(self.da, 'ENT', self.ha)
        access.assign(self.doc, 'ENT', self.ha)
        self.assertEqual(UserSerializer(self.da).data['homeRoute'], '/clinic/ENT')
        self.assertEqual(UserSerializer(self.doc).data['homeRoute'], '/doctor')
        self.c.force_authenticate(None)
        cards = self.c.get(f'{BASE}/login-departments').json()['departments']
        ent = next(c for c in cards if c['code'] == 'ENT')
        self.assertIn({'role': 'DOCTOR', 'label': 'ENT Specialist'}, ent['roles'])

    def test_workspace_is_for_its_staff_and_the_hospital_admin(self):
        access.assign(self.da, 'ENT', self.ha)
        self.assertEqual(self.as_(self.da).get(f'{BASE}/clinics/ENT').status_code, 200)
        self.assertEqual(self.as_(self.ha).get(f'{BASE}/clinics/ENT').status_code, 200)
        self.assertEqual(self.as_(self.cashier).get(f'{BASE}/clinics/ENT').status_code, 403)


class ClinicServiceTests(ClinicTestBase):
    def setUp(self):
        super().setUp()
        self.create()
        access.assign(self.da, 'ENT', self.ha)
        access.assign(self.doc, 'ENT', self.ha)
        access.assign(self.nurse, 'ENT', self.ha)
        self.patient = Patient.objects.create(uhid='NH-ENT-1', first_name='Ravi', last_name='K', date_of_birth='1980-01-01',
                                              gender='MALE', phone_number='1')
        self.visit = OpdVisit.objects.create(visit_number='OPD-ENT-1', token_number=1, visit_date=timezone.localdate(),
                                             patient=self.patient, doctor=DoctorProfile.objects.get(user=self.doc))
        self.audio = DepartmentService.objects.get(code='ENT-AUDIO')

    def charge(self, u, service=None):
        return self.as_(u).post(f'{BASE}/clinics/ENT/charge', {'visitId': str(self.visit.id), 'serviceId': str((service or self.audio).id)}, format='json')

    def decide(self, u, s, **body):
        return self.as_(u).post(f'{BASE}/clinic-services/{s.id}/decide', body, format='json')

    def test_a_service_is_charged_only_after_billing_approves_its_price(self):
        self.assertEqual(self.audio.status, 'PENDING')
        self.assertFalse(TariffMaster.objects.filter(code='ENT-AUDIO').exists())
        r = self.charge(self.nurse)
        self.assertEqual(r.status_code, 400)
        self.assertIn('not approved by Billing', r.json()['error'])
        for u in (self.da, self.ha, self.cashier):          # the department cannot approve its own price; nor can a cashier
            self.assertEqual(self.decide(u, self.audio, approve=True).status_code, 403, u.username)
        pending = self.as_(self.billing).get(f'{BASE}/clinic-services?status=PENDING').json()['services']
        self.assertEqual({s['code'] for s in pending}, {'ENT-AUDIO', 'ENT-CONSULT'})
        r = self.decide(self.billing, self.audio, approve=True, price='550', note='Market rate')
        self.assertEqual((r.status_code, r.json()['status'], r.json()['price']), (200, 'APPROVED', '550.00'))
        t = TariffMaster.objects.get(code='ENT-AUDIO')
        self.assertEqual((t.department, t.base_price), ('ENT', Decimal('550.00')))
        r = self.charge(self.nurse)
        self.assertEqual(r.status_code, 201, r.content)
        ch = BillableChargeItem.objects.get(service_code='ENT-AUDIO')
        self.assertEqual((ch.patient, ch.total_amount, ch.status), (self.patient, Decimal('550.00'), 'PENDING'))   # to the cashier
        self.assertEqual(self.charge(self.cashier).status_code, 403)

    def test_approved_consultation_fee_reaches_the_departments_doctors(self):
        self.decide(self.billing, DepartmentService.objects.get(code='ENT-CONSULT'), approve=True)
        self.assertEqual(DoctorProfile.objects.get(user=self.doc).consultation_fee, Decimal('400.00'))

    def test_rejection_needs_a_reason(self):
        self.assertEqual(self.decide(self.billing, self.audio, approve=False).status_code, 400)
        self.assertEqual(self.decide(self.billing, self.audio, approve=False, note='Price too high').json()['status'], 'REJECTED')
        self.assertEqual(self.charge(self.nurse).status_code, 400)

    def test_department_admin_proposes_more_services(self):
        r = self.as_(self.da).post(f'{BASE}/clinics/ENT/services', {'name': 'Ear wax removal', 'price': '300'}, format='json')
        self.assertEqual((r.status_code, r.json()['status']), (201, 'PENDING'))
        self.assertEqual(self.as_(self.nurse).post(f'{BASE}/clinics/ENT/services', {'name': 'Something', 'price': '1'}, format='json').status_code, 403)


class SurgicalClinicAndOverviewTests(ClinicTestBase):
    def test_surgical_department_doctors_operate_and_the_admin_sees_every_department(self):
        self.create(code='ORTHO', name='Orthopaedics', surgical=True, services=[], consultationFee='')
        access.assign(self.doc, 'ORTHO', self.ha)
        r = self.as_(self.doc).get('/api/v1/ot/staff')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertIn(str(DoctorProfile.objects.get(user=self.doc).id), [s['id'] for s in r.json()['surgeons']])
        # they operate: the OT case screens are open to them, as to the Surgery department's surgeons
        self.assertEqual(self.as_(self.doc).get('/api/v1/ot/surgeries').status_code, 200)
        self.assertEqual(self.as_(self.nurse).get('/api/v1/ot/surgeries').status_code, 403)   # not of a surgical department
        o = self.as_(self.ha).get(f'{BASE}/admin-overview').json()
        for key in ('ot', 'hr', 'radiology', 'ipd', 'auditors', 'clinics'):
            self.assertIn(key, o)
        self.assertEqual(o['clinics'][0]['code'], 'ORTHO')
        self.assertNotIn('salary', str(o['hr']).lower())
