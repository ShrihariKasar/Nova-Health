"""Desk scope (11 Nov 2026): a nurse, doctor assistant or front desk posted only to template departments sees and acts on
those departments' visits only, and the lab orders of those visits; an assistant there assists any of its doctors. The
general OPD staff (no posting, or also posted to a built-in department) see the OPD as before."""
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.lab.models import LabOrder
from apps.opd.models import OpdVisit
from apps.organization import access
from apps.organization.clinics import desk_scope
from apps.organization.models import Department
from apps.patients.models import Patient


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title(), last_name='T')


class DeskScopeTests(TestCase):
    def setUp(self):
        self.ha = mk('ha', RoleType.HOSPITAL_ADMIN)
        c = APIClient()
        c.force_authenticate(self.ha)
        c.post('/api/v1/organization/departments/admin', {'action': 'create', 'code': 'GYNC', 'name': 'Gynaecology'}, format='json')
        self.gync = Department.objects.get(code='GYNC')
        self.raj = mk('raj', RoleType.DOCTOR)
        DoctorProfile.objects.create(user=self.raj, license_number='GY-1')
        access.assign(self.raj, 'GYNC', self.ha, 'test')
        self.other = DoctorProfile.objects.create(user=mk('opddoc', RoleType.DOCTOR), license_number='OP-1', staff_ref='stf-opd')
        self.nurse, self.asst, self.opd_nurse = mk('vikram', RoleType.NURSE), mk('smita', RoleType.DOCTOR_ASSISTANT), mk('opdnurse', RoleType.NURSE)
        access.assign(self.nurse, 'GYNC', self.ha, 'test')
        access.assign(self.asst, 'GYNC', self.ha, 'test')
        p1 = Patient.objects.create(first_name='Gita', last_name='G', uhid='U-G1', gender='FEMALE', date_of_birth='1990-01-01', phone_number='1')
        p2 = Patient.objects.create(first_name='Omar', last_name='O', uhid='U-O1', gender='MALE', date_of_birth='1980-01-01', phone_number='2')
        today = timezone.localdate()
        self.mine = OpdVisit.objects.create(patient=p1, doctor=self.raj.doctor_profile, clinic=self.gync, visit_date=today, token_number=1, visit_number='V-G1')
        self.theirs = OpdVisit.objects.create(patient=p2, doctor=self.other, visit_date=today, token_number=2, visit_number='V-O1')
        self.o_mine = LabOrder.objects.create(patient=p1, encounter_id=str(self.mine.id), order_number='L-1')
        self.o_theirs = LabOrder.objects.create(patient=p2, encounter_id=str(self.theirs.id), order_number='L-2')

    def client_for(self, u):
        c = APIClient()
        c.force_authenticate(u)
        return c

    def test_the_departments_nurse_sees_and_acts_on_its_patients_only(self):
        self.assertEqual(desk_scope(self.nurse), ['GYNC'])
        self.assertIsNone(desk_scope(self.opd_nurse))                       # general OPD nurse: not scoped
        c = self.client_for(self.nurse)
        visits = [v['visitNumber'] for v in c.get('/api/v1/opd/visits/').json()['visits']]
        self.assertEqual(visits, ['V-G1'])
        self.assertEqual(c.get(f'/api/v1/opd/visits/{self.theirs.id}/').status_code, 403)
        self.assertEqual(c.get(f'/api/v1/opd/visits/{self.mine.id}/').status_code, 200)
        self.assertEqual(c.put(f'/api/v1/opd/visits/{self.theirs.id}/triage/', {}, format='json').status_code, 403)
        orders = c.get('/api/v1/lab/orders/').json()
        orders = orders.get('results', orders) if isinstance(orders, dict) else orders
        self.assertEqual([o['order_number'] if 'order_number' in o else o.get('orderNumber') for o in orders], ['L-1'])
        # the general OPD nurse still sees both
        both = [v['visitNumber'] for v in self.client_for(self.opd_nurse).get('/api/v1/opd/visits/').json()['visits']]
        self.assertEqual(sorted(both), ['V-G1', 'V-O1'])

    def test_the_departments_assistant_assists_its_doctors(self):
        docs = self.client_for(self.asst).get('/api/v1/opd/my-doctors/').json()['doctors']
        self.assertEqual([d['name'] for d in docs], ['Dr. Raj T'])
        desk = [d['name'] for d in self.client_for(self.asst).get('/api/v1/opd/doctors/').json()['doctors']]
        self.assertEqual(desk, ['Dr. Raj T'])

    def test_the_departments_assistant_acts_for_its_doctor_only(self):
        from rest_framework.exceptions import PermissionDenied
        from apps.opd import services as opd
        OpdVisit.objects.filter(id=self.mine.id).update(status='READY_FOR_DOCTOR')
        self.assertEqual(opd.transition(self.mine.id, 'call_in', self.asst).status, 'CALLED_IN')
        OpdVisit.objects.filter(id=self.theirs.id).update(status='READY_FOR_DOCTOR')
        with self.assertRaisesMessage(PermissionDenied, 'not assigned to this doctor'):
            opd.transition(self.theirs.id, 'call_in', self.asst)                 # another department's doctor

    def test_also_posted_to_a_built_in_department_is_not_scoped(self):
        Department.objects.get_or_create(code='OPD', defaults={'name': 'OPD'})
        access.assign(self.nurse, 'OPD', self.ha, 'covers OPD too')
        self.assertIsNone(desk_scope(self.nurse))
