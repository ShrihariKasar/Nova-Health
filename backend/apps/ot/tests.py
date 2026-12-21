"""OT P0 + Phase 1 (ot-ipd-integration-spec.md, ot-plan.md): safe bookings (no fallback patient or procedure, no
invented surgeon, known statuses, audited), the OT team is the SURGERY department (D5), theatre master with an
emergency-reserved theatre (D1), procedure catalogue whose price belongs to Billing after creation (O2)."""
from decimal import Decimal

from django.core.management import call_command
from rest_framework.test import APITestCase

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.audit.models import AuditLog
from apps.billing.models import TariffMaster
from apps.organization.models import Department, StaffDepartmentAssignment
from apps.patients.models import Patient

from .models import Procedure, SurgeryBooking, Theatre


def mk(name, role, dept=None, by=None):
    u = User.objects.create_user(username=name, email=f'{name}@h.test', password='x', role=role, first_name=name.title(), last_name='T')
    if dept:
        StaffDepartmentAssignment.objects.create(user=u, department=dept, assigned_by=by or u)
    return u


class OtTestBase(APITestCase):
    def setUp(self):
        self.surgery, _ = Department.objects.get_or_create(code='SURGERY', defaults={'name': 'General Surgery'})
        self.boss = mk('boss', RoleType.HOSPITAL_ADMIN)
        self.surgeon_user = mk('surg', RoleType.SURGEON, self.surgery, self.boss)
        self.surgeon_user.first_name, self.surgeon_user.last_name = 'Rhea', 'Iyer'
        self.surgeon_user.save()
        self.surgeon = DoctorProfile.objects.create(user=self.surgeon_user, license_number='S-1', department='Surgery', qualification='MS')
        self.manager = mk('otmgr', RoleType.OT_MANAGER)                         # OT Manager: no assignment needed
        self.ot_admin = mk('otadmin', RoleType.DEPARTMENT_ADMIN, self.surgery, self.boss)
        self.ot_nurse = mk('otnurse', RoleType.NURSE, self.surgery, self.boss)
        self.ward_nurse = mk('wardnurse', RoleType.NURSE)                        # not in Surgery
        self.cashier = mk('cash', RoleType.CASHIER)
        self.patient = Patient.objects.create(uhid='NH-OT-1', first_name='Arun', last_name='Rao', date_of_birth='1975-03-03',
                                              gender='MALE', phone_number='1')
        Patient.objects.create(uhid='NH-OT-0', first_name='First', last_name='Patient', date_of_birth='1970-01-01', gender='MALE', phone_number='2')

    def as_(self, u):
        self.client.force_authenticate(u)
        return self.client


class OtBookingSafetyTests(OtTestBase):
    """P0, as tightened by Phase 2: a booking is a request from a real admission and a catalogue procedure."""
    def book(self, **body):
        return self.as_(self.surgeon_user).post('/api/v1/ot/surgeries', body, format='json')

    def test_no_booking_without_a_real_admission_or_procedure(self):
        self.assertEqual(self.book(procedureName='Appendicectomy').status_code, 400)          # used to book the first patient
        self.assertEqual(self.book(patientId=str(self.patient.id), procedureName='Hernia repair').status_code, 400)
        self.assertFalse(SurgeryBooking.objects.exists())

    def test_status_is_not_set_by_hand(self):
        s = SurgeryBooking.objects.create(booking_number='SURG-X-1', patient=self.patient, procedure_name='Hernia repair')
        r = self.as_(self.manager).patch(f'/api/v1/ot/surgeries/{s.id}/status', {'status': 'CLOSED'}, format='json')
        self.assertEqual(r.status_code, 400)
        s.refresh_from_db()
        self.assertEqual(s.status, 'REQUESTED')


class OtAccessTests(OtTestBase):
    def test_the_ot_team_is_the_surgery_department(self):
        for u in (self.surgeon_user, self.manager, self.ot_admin, self.ot_nurse, self.boss):
            self.assertEqual(self.as_(u).get('/api/v1/ot/surgeries').status_code, 200, u.username)
        for u in (self.ward_nurse, self.cashier):                                            # was: any staff could read
            self.assertEqual(self.as_(u).get('/api/v1/ot/surgeries').status_code, 403, u.username)
            self.assertEqual(self.as_(u).get('/api/v1/ot/theatres').status_code, 403, u.username)

    def test_ended_surgery_assignment_loses_access(self):
        a = StaffDepartmentAssignment.objects.get(user=self.ot_nurse, department=self.surgery)
        a.is_active = False
        a.save(update_fields=['is_active'])
        self.assertEqual(self.as_(self.ot_nurse).get('/api/v1/ot/surgeries').status_code, 403)

    def test_ipd_staff_read_the_procedure_catalogue_only(self):
        from apps.ipd.testing import assign_ipd
        assign_ipd(self.ward_nurse)
        self.assertEqual(self.as_(self.ward_nurse).get('/api/v1/ot/procedures').status_code, 200)
        self.assertEqual(self.as_(self.ward_nurse).get('/api/v1/ot/theatres').status_code, 403)
        self.assertEqual(self.as_(self.ward_nurse).post('/api/v1/ot/procedures', {'code': 'X1', 'name': 'Test'}, format='json').status_code, 403)

    def test_surgery_staff_route_to_the_ot_workspace(self):
        from apps.accounts.serializers import UserSerializer
        self.assertEqual(UserSerializer(self.ot_nurse).data['homeRoute'], '/ot')
        self.assertEqual(UserSerializer(self.ot_admin).data['homeRoute'], '/ot')


class OtMasterTests(OtTestBase):
    def test_theatre_master_managed_by_the_ot_manager_and_audited(self):
        c = self.as_(self.manager)
        r = c.post('/api/v1/ot/theatres', {'code': 'ot-4', 'name': 'Theatre 4 · Cardiac', 'emergencyReserved': True}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['code'], r.data['emergencyReserved']), ('OT-4', True))
        self.assertEqual(c.post('/api/v1/ot/theatres', {'code': 'OT-4', 'name': 'Duplicate'}, format='json').status_code, 400)
        r = c.patch(f"/api/v1/ot/theatres/{r.data['id']}", {'name': 'Theatre 4 · Cardiac', 'isActive': False}, format='json')
        self.assertFalse(r.data['isActive'])
        self.assertEqual(AuditLog.objects.filter(action='OT_THEATRE_SAVED').count(), 2)
        # an OT nurse reads but cannot change the master
        self.assertEqual(self.as_(self.ot_nurse).post('/api/v1/ot/theatres', {'code': 'OT-9', 'name': 'X'}, format='json').status_code, 403)

    def test_procedure_price_belongs_to_billing_after_creation(self):
        c = self.as_(self.ot_admin)
        r = c.post('/api/v1/ot/procedures', {'code': 'ot-lap-chole', 'name': 'Laparoscopic cholecystectomy', 'specialty': 'General Surgery',
                                             'expectedMinutes': 90, 'defaultAnaesthesia': 'GENERAL', 'price': '45000'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        tariff = TariffMaster.objects.get(code='OT-LAP-CHOLE')
        self.assertEqual((tariff.department, tariff.base_price), ('OT', Decimal('45000.00')))
        self.assertEqual(r.data['priceSource'], 'BILLING')
        pid = r.data['id']
        r = c.patch(f'/api/v1/ot/procedures/{pid}', {'name': 'Laparoscopic cholecystectomy', 'price': '1'}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('Billing owns this price', r.data['error'])
        self.assertEqual(c.patch(f'/api/v1/ot/procedures/{pid}', {'name': 'Lap cholecystectomy', 'code': 'OTHER'}, format='json').status_code, 400)
        self.assertEqual(c.post('/api/v1/ot/procedures', {'code': 'OT-BAD', 'name': 'Bad', 'defaultAnaesthesia': 'MAGIC'}, format='json').status_code, 400)

    def test_local_seed_creates_theatres_procedures_and_ot_logins(self):
        call_command('seed_ot', verbosity=0)
        self.assertEqual(list(Theatre.objects.values_list('code', 'emergency_reserved')), [('OT-1', False), ('OT-2', False), ('OT-3', True)])
        self.assertTrue(Procedure.objects.filter(code='OT-LAP-CHOLE').exists())
        mgr = User.objects.get(email='ot.manager@northhospital.com')
        self.assertTrue(StaffDepartmentAssignment.objects.filter(user=mgr, department__code='SURGERY', is_active=True).exists())
        call_command('seed_ot', verbosity=0)                                                   # safe to run again
        self.assertEqual(Theatre.objects.count(), 3)
