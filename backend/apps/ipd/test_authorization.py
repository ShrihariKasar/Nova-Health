"""IPD API authorization (apps/ipd/permissions.py): every IPD endpoint needs IPD membership (Hospital / Super Admin,
Ward Manager, or an active IPD_WARD assignment), except the named cross-department steps. Walks every IPD route and
every method its view supports, so a route added later without the rule fails here."""
import uuid

from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import RoleType, User
from apps.ipd.testing import assign_ipd
from apps.organization.models import Department, StaffDepartmentAssignment

METHODS = ('get', 'post', 'put', 'patch', 'delete')


def ipd_routes():
    """[(path with a random id, view class)] for every route under /api/v1/ipd."""
    out = []

    def walk(patterns, prefix):
        for p in patterns:
            if isinstance(p, URLResolver):
                walk(p.url_patterns, prefix + str(p.pattern))
            elif isinstance(p, URLPattern) and hasattr(p.callback, 'view_class'):
                full = prefix + str(p.pattern)
                if 'api/v1/ipd' not in full:
                    continue
                path = full.replace('^', '').replace('$', '').replace('/?', '/')
                path = path.replace('(?P<pk>[0-9a-fA-F-]+)', str(uuid.uuid4()))
                out.append(('/' + path.lstrip('/'), p.callback.view_class))
    walk(get_resolver().url_patterns, '')
    return out


class IpdAuthorizationTests(APITestCase):
    def setUp(self):
        mk = lambda name, role: User.objects.create_user(username=name, email=f'{name}@h.test', password='x', role=role)  # noqa: E731
        self.boss = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.ward_manager = mk('wm', RoleType.WARD_MANAGER)                 # agreed exception: no assignment needed
        self.ipd_nurse = mk('ipd_nurse', RoleType.NURSE)
        self.ipd_doctor = mk('ipd_doc', RoleType.DOCTOR)
        assign_ipd(self.ipd_nurse, self.ipd_doctor)
        self.opd_nurse = mk('opd_nurse', RoleType.NURSE)                    # same role, no IPD assignment
        self.opd_doctor = mk('opd_doc', RoleType.DOCTOR)
        self.cashier = mk('cashier', RoleType.CASHIER)
        self.lab_tech = mk('lab', RoleType.LAB_TECH)
        self.pharmacist = mk('pharm', RoleType.PHARMACIST)
        self.receptionist = mk('rec', RoleType.RECEPTIONIST)
        self.lab_admin = mk('lab_admin', RoleType.DEPARTMENT_ADMIN)
        lab, _ = Department.objects.get_or_create(code='LAB', defaults={'name': 'Lab'})
        StaffDepartmentAssignment.objects.create(user=self.lab_admin, department=lab, assigned_by=self.boss)
        self.patient = mk('pt', RoleType.PATIENT)
        self.routes = ipd_routes()

    def status(self, user, method, path):
        c = APIClient(raise_request_exception=False)
        if user:
            c.force_authenticate(user)
        return getattr(c, method)(path, {}, format='json').status_code

    def methods_of(self, view):
        return [m for m in METHODS if hasattr(view, m)]

    def test_every_route_was_found(self):
        self.assertGreaterEqual(len(self.routes), 70)

    def test_outsiders_are_refused_everywhere_except_the_named_steps(self):
        from apps.ipd import permissions as P
        exceptions = {  # view -> (roles allowed from outside IPD, methods or None for all)
            P.IpdAdmissionsOrReception: ({RoleType.RECEPTIONIST, RoleType.RECEPTION_SUPERVISOR}, None),
            P.IpdOrReception: ({RoleType.RECEPTIONIST, RoleType.RECEPTION_SUPERVISOR}, None),
            P.IpdOrReferringDoctor: ({RoleType.DOCTOR, RoleType.SURGEON}, {'POST'}),
            P.IpdOrNocDepartment: ({RoleType.PHARMACIST, RoleType.LAB_TECH, RoleType.PATHOLOGIST, RoleType.RADIOLOGIST,
                                    RoleType.RADIOGRAPHER, RoleType.RADIOLOGY_FRONT_DESK}, {'POST'}),
            P.IpdOrIncomingConsultant: ({RoleType.DOCTOR, RoleType.SURGEON}, {'GET'}),   # own pending handovers only
            P.IpdOrCosigningDoctor: ({RoleType.DOCTOR, RoleType.SURGEON}, None),          # own entries to co-sign only
            P.IpdOrDoctorOrAssistant: ({RoleType.DOCTOR, RoleType.SURGEON, RoleType.DOCTOR_ASSISTANT}, {'GET'}),   # own lists only
            P.IpdReferralQueue: ({RoleType.DOCTOR, RoleType.SURGEON, RoleType.RECEPTIONIST, RoleType.RECEPTION_SUPERVISOR}, None),
            P.IpdOrPharmacy: ({RoleType.PHARMACIST}, {'POST'}),
            P.IpdOrLab: ({RoleType.LAB_TECH, RoleType.PATHOLOGIST}, {'POST'}),
        }
        # the departments' own discharge-clearance list (read only); the medicine history inside it is Pharmacy's
        from apps.ipd.noc_queue import IpdOrNocReader
        # past stays: a doctor reads the stays they cared for (filtered on the server; an OPD doctor gets none)
        from apps.ipd.discharged import CanSeeDischarged
        exceptions[CanSeeDischarged] = ({RoleType.DOCTOR, RoleType.SURGEON}, {'GET'})
        exceptions[IpdOrNocReader] =({RoleType.PHARMACIST, RoleType.LAB_TECH, RoleType.PATHOLOGIST, RoleType.RADIOLOGIST,
                                       RoleType.RADIOGRAPHER, RoleType.RADIOLOGY_FRONT_DESK}, {'GET'})
        # bed-management Phase 4: admissions keep reception's access (plus ED staff by emergency override only, not among
        # these outsiders); reception reads the bed-request queue and asks for beds (it never reserves: checked in the service)
        from apps.ipd.views import _AdmissionAccess
        from apps.ipd.bed_requests import BedRequestAccess
        exceptions[_AdmissionAccess] = ({RoleType.RECEPTIONIST, RoleType.RECEPTION_SUPERVISOR}, None)
        exceptions[BedRequestAccess] = ({RoleType.RECEPTIONIST, RoleType.RECEPTION_SUPERVISOR}, None)
        outsiders = [self.opd_nurse, self.opd_doctor, self.cashier, self.lab_tech, self.pharmacist, self.receptionist, self.lab_admin]
        for path, view in self.routes:
            perm = view.permission_classes[0]
            roles, methods = exceptions.get(perm, (set(), set()))
            for m in self.methods_of(view):
                self.assertEqual(self.status(None, m, path), 401, f'anonymous {m} {path}')
                self.assertEqual(self.status(self.patient, m, path), 403, f'patient {m} {path}')
                for u in outsiders:
                    excepted = u.role in roles and (methods is None or m.upper() in methods)
                    if not excepted:
                        self.assertEqual(self.status(u, m, path), 403, f'{u.username} ({u.role}) {m} {path}')

    def test_ipd_members_and_agreed_exceptions_pass_the_permission_check(self):
        for path, view in self.routes:
            if 'get' not in self.methods_of(view):
                continue
            for u in (self.ipd_nurse, self.ward_manager, self.boss):
                # past stays are not for ward nurses (they work on patients in hospital): agreed 9 Nov 2026
                if '/discharged/' in path and u is self.ipd_nurse:
                    self.assertEqual(self.status(u, 'get', path), 403, path)
                    continue
                self.assertNotIn(self.status(u, 'get', path), (401, 403), f'{u.username} GET {path}')

    def test_named_cross_department_steps(self):
        some = str(uuid.uuid4())
        self.assertNotEqual(self.status(self.receptionist, 'get', '/api/v1/ipd/admissions'), 403)
        self.assertNotEqual(self.status(self.opd_doctor, 'post', '/api/v1/ipd/referrals'), 403)   # raise admission advice
        self.assertEqual(self.status(self.opd_doctor, 'get', '/api/v1/ipd/referrals'), 403)       # but not read the queue
        self.assertNotEqual(self.status(self.pharmacist, 'post', f'/api/v1/ipd/indents/{some}/dispense/'), 403)
        self.assertEqual(self.status(self.pharmacist, 'get', '/api/v1/ipd/indents'), 403)
        self.assertNotEqual(self.status(self.lab_tech, 'post', f'/api/v1/ipd/investigations/{some}/collect-sample'), 403)
        self.assertEqual(self.status(self.lab_tech, 'get', '/api/v1/ipd/investigations'), 403)
        self.assertEqual(self.status(self.cashier, 'post', '/api/v1/ipd/referrals'), 403)

    def test_role_write_rules_still_apply_inside_ipd(self):
        # an IPD-assigned cashier is IPD staff, but the admission write rule (F44) still excludes the cashier role
        billing_desk = User.objects.create_user(username='ipd_cash', email='ipd_cash@h.test', password='x', role=RoleType.CASHIER)
        assign_ipd(billing_desk)
        self.assertEqual(self.status(billing_desk, 'post', '/api/v1/ipd/admissions'), 403)
        self.assertNotEqual(self.status(billing_desk, 'get', '/api/v1/ipd/admissions'), 403)

    def test_multiple_assignments_include_ipd(self):
        both = User.objects.create_user(username='both', email='both@h.test', password='x', role=RoleType.NURSE)
        lab = Department.objects.get(code='LAB')
        StaffDepartmentAssignment.objects.create(user=both, department=lab, assigned_by=self.boss)
        self.assertEqual(self.status(both, 'get', '/api/v1/ipd/admissions'), 403)
        assign_ipd(both)
        self.assertEqual(self.status(both, 'get', '/api/v1/ipd/admissions'), 200)

    def test_ended_assignment_and_inactive_department_are_refused(self):
        a = StaffDepartmentAssignment.objects.get(user=self.ipd_nurse, department__code='IPD_WARD')
        self.assertEqual(self.status(self.ipd_nurse, 'get', '/api/v1/ipd/admissions'), 200)
        a.is_active = False
        a.save(update_fields=['is_active'])
        self.assertEqual(self.status(self.ipd_nurse, 'get', '/api/v1/ipd/admissions'), 403)
        Department.objects.filter(code='IPD_WARD').update(is_active=False)
        self.assertEqual(self.status(self.ipd_doctor, 'get', '/api/v1/ipd/admissions'), 403)

    def test_deactivated_login_is_refused(self):
        self.ipd_doctor.is_active = False
        self.ipd_doctor.save(update_fields=['is_active'])
        self.assertIn(self.status(self.ipd_doctor, 'get', '/api/v1/ipd/admissions'), (401, 403))
