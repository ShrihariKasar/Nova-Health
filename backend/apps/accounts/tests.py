from rest_framework.test import APITestCase

from .models import RoleType, User


class OpenEndpointsClosedTests(APITestCase):
    """F28: hospital records needed no login, and public sign-up could pick any role (e.g. Hospital Admin)."""

    def test_public_signup_is_closed(self):
        # security item 1: the unused public patient sign-up route is gone (it let anyone create a login). Checked by
        # resolving the address: Django's own "page not found" page cannot render in tests on this Python version.
        from django.urls import Resolver404, resolve
        for path in ('/api/v1/auth/register', '/api/v1/auth/register/'):
            with self.assertRaises(Resolver404, msg=path):
                resolve(path)

    def test_hospital_records_need_a_staff_login(self):
        patient = User.objects.create_user(username='f28_pt', password='x', role=RoleType.PATIENT)
        nurse = User.objects.create_user(username='f28_nurse', password='x', role=RoleType.NURSE)
        from apps.ipd.testing import assign_ipd
        assign_ipd(nurse)  # IPD records need the IPD department, not just a staff login
        from apps.organization.models import Department, StaffDepartmentAssignment
        surgery, _ = Department.objects.get_or_create(code='SURGERY', defaults={'name': 'General Surgery'})
        StaffDepartmentAssignment.objects.create(user=nurse, department=surgery, assigned_by=nurse)  # OT records: the Surgery department
        paths = ('/api/v1/patients/', '/api/v1/appointments/', '/api/v1/ipd/admissions/', '/api/v1/ot/surgeries/',
                 '/api/v1/organization/beds/', '/api/v1/organization/departments/', '/api/v1/organization/profile/')
        for path in paths:
            self.client.force_authenticate(None)
            self.assertEqual(self.client.get(path).status_code, 401, path)
            self.client.force_authenticate(patient)
            self.assertEqual(self.client.get(path).status_code, 403, path)
            self.client.force_authenticate(nurse)
            self.assertEqual(self.client.get(path).status_code, 200, path)
        self.assertEqual(self.client.put('/api/v1/organization/profile/', {'name': 'Renamed'}, format='json').status_code, 403)


class PatientAndCrossDepartmentAccessTests(APITestCase):
    """L4 access matrix: F41 lab reads, F42 OPD views, F43 pharmacy inventory, F44 clinical writes by the right roles."""

    def setUp(self):
        mk = lambda n, r: User.objects.create_user(username=n, password='x', role=r)
        self.patient, self.cashier = mk('l4_pt', RoleType.PATIENT), mk('l4_cash', RoleType.CASHIER)
        self.nurse, self.pharmacist = mk('l4_nurse', RoleType.NURSE), mk('l4_ph', RoleType.PHARMACIST)
        self.inv = mk('l4_inv', RoleType.INVENTORY_MANAGER)

    def code(self, user, method, path, body=None):
        # an allowed role may still fail on this empty test data (F46: 500 instead of 400/404); here only the refusal matters
        self.client.raise_request_exception = False
        self.client.force_authenticate(user)
        return getattr(self.client, method)(path, body or {}, format='json').status_code

    def test_patient_reads_no_lab_opd_or_pharmacy_records(self):
        for path in ('/api/v1/lab/orders/', '/api/v1/lab/reports/', '/api/v1/lab/callbacks/', '/api/v1/lab/admin/state/',
                     '/api/v1/opd/visits/', '/api/v1/opd/bookings/', '/api/v1/opd/config/', '/api/v1/pharmacy/inventory/demand/'):
            self.assertEqual(self.code(self.patient, 'get', path), 403, path)
        self.assertEqual(self.code(self.nurse, 'get', '/api/v1/lab/orders/'), 200)  # staff still read results
        self.assertEqual(self.code(self.nurse, 'get', '/api/v1/opd/visits/'), 200)

    def test_wrong_roles_refused_before_validation(self):
        self.assertEqual(self.code(self.pharmacist, 'put', '/api/v1/opd/config/fees/', {'data': {}}), 403)
        self.assertEqual(self.code(self.pharmacist, 'post', '/api/v1/opd/doctor-blocks/'), 403)
        self.assertEqual(self.code(self.pharmacist, 'post', '/api/v1/lab/admin/requests/'), 403)
        self.assertEqual(self.code(self.cashier, 'post', '/api/v1/pharmacy/inventory/demand/fulfill/'), 403)
        self.assertEqual(self.code(self.pharmacist, 'post', '/api/v1/pharmacy/medicines/00000000-0000-4000-8000-000000000000/archive/'), 403)
        self.assertNotEqual(self.code(self.inv, 'post', '/api/v1/pharmacy/medicines/00000000-0000-4000-8000-000000000000/archive/'), 403)

    def test_clinical_writes_need_clinical_roles(self):
        for path in ('/api/v1/ipd/admissions/', '/api/v1/ipd/mar/', '/api/v1/ot/surgeries/', '/api/v1/clinical/consultations/',
                     '/api/v1/organization/beds/'):
            self.assertEqual(self.code(self.cashier, 'post', path), 403, path)
        self.assertEqual(self.code(self.pharmacist, 'post', '/api/v1/appointments/'), 403)
        # IPD reads need the IPD department (or Reception / Ward Manager / admin): a Billing cashier is refused
        self.assertEqual(self.code(self.cashier, 'get', '/api/v1/ipd/admissions/'), 403)
        self.assertEqual(self.code(self.nurse, 'post', '/api/v1/ipd/mar/'), 403)  # a nurse outside IPD cannot chart IPD medication
        from apps.ipd.testing import assign_ipd
        assign_ipd(self.nurse)
        # last: an empty MAR body breaks this test's transaction after the permission check (F46)
        self.assertNotEqual(self.code(self.nurse, 'post', '/api/v1/ipd/mar/'), 403)
