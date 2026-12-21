"""Emergency phase 1: ED membership on every route, bays, unknown patients and the merge / undo (plan §8, §10.2)."""
import uuid

from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.opd.models import OpdEmergencyAlert
from apps.patients.merge import MergeError, _patient_fks, _uhid_text_fields, create_temporary_patient, merge_patient, undo_merge
from apps.patients.models import Patient, PatientMerge, PatientPortalLink

from .models import BedStatus, EdBed
from .testing import assign_ed

METHODS = ('get', 'post', 'put', 'patch', 'delete')


def ed_routes():
    out = []

    def walk(patterns, prefix):
        for p in patterns:
            if isinstance(p, URLResolver):
                walk(p.url_patterns, prefix + str(p.pattern))
            elif isinstance(p, URLPattern) and hasattr(p.callback, 'view_class'):
                full = prefix + str(p.pattern)
                if 'api/v1/emergency' not in full or 'transfers/opd' in full:
                    continue  # the OPD → ED transfer is for OPD staff (tested in test_phase4)
                path = full.replace('^', '').replace('$', '').replace('/?', '/')
                path = path.replace('(?P<pk>[0-9a-fA-F-]+)', str(uuid.uuid4()))
                out.append(('/' + path.lstrip('/'), p.callback.view_class))
    walk(get_resolver().url_patterns, '')
    return out


def real_patient(uhid='UHID-202611-00001'):
    return Patient.objects.create(uhid=uhid, first_name='Ravi', last_name='Kumar', date_of_birth='1985-04-02',
                                  gender='MALE', phone_number='9800000000')


class EdTestCase(APITestCase):
    def setUp(self):
        mk = lambda name, role: User.objects.create_user(username=name, email=f'{name}@h.test', password='x', role=role)  # noqa: E731
        self.boss = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.reception = mk('ed_rec', RoleType.RECEPTIONIST)
        self.nurse = mk('ed_nurse', RoleType.NURSE)
        self.doctor = mk('ed_doc', RoleType.DOCTOR)
        self.cashier = mk('ed_cash', RoleType.CASHIER)
        self.in_charge = mk('ed_admin', RoleType.DEPARTMENT_ADMIN)
        assign_ed(self.reception, self.nurse, self.doctor, self.cashier, self.in_charge)
        self.opd_nurse = mk('opd_nurse', RoleType.NURSE)            # same role, not posted to ED
        self.opd_reception = mk('opd_rec', RoleType.RECEPTIONIST)

    def as_(self, user):
        c = APIClient()
        c.force_authenticate(user)
        return c


class EdAuthorizationTests(EdTestCase):
    def test_routes_exist(self):
        self.assertGreaterEqual(len(ed_routes()), 5)

    def test_non_members_refused_everywhere(self):
        for path, view in ed_routes():
            for m in METHODS:
                if not hasattr(view, m):
                    continue
                for user in (self.opd_nurse, self.opd_reception):
                    r = getattr(self.as_(user), m)(path, {}, format='json')
                    self.assertEqual(r.status_code, 403, f'{user.username} {m.upper()} {path}')

    def test_anonymous_refused(self):
        for path, view in ed_routes():
            for m in METHODS:
                if hasattr(view, m):
                    self.assertIn(getattr(APIClient(), m)(path, {}, format='json').status_code, (401, 403))

    def test_role_rules(self):
        self.assertEqual(self.as_(self.cashier).post('/api/v1/emergency/patients/temporary/', {}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.nurse).post('/api/v1/emergency/beds/', {}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.nurse).get('/api/v1/emergency/beds/').status_code, 200)
        self.assertEqual(self.as_(self.doctor).post('/api/v1/emergency/patients/merges/', {}, format='json').status_code, 403)


class EdBedTests(EdTestCase):
    def test_in_charge_manages_bays(self):
        c = self.as_(self.in_charge)
        r = c.post('/api/v1/emergency/beds/', {'code': 'r1', 'name': 'Resus 1', 'bayType': 'RESUS'}, format='json')
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data['code'], 'R1')
        self.assertEqual(c.post('/api/v1/emergency/beds/', {'code': 'R1', 'name': 'x', 'bayType': 'RESUS'}, format='json').status_code, 400)
        self.assertEqual(c.post('/api/v1/emergency/beds/', {'code': 'Z1', 'name': 'x', 'bayType': 'NOPE'}, format='json').status_code, 400)
        bed_id = r.data['id']
        self.assertEqual(c.patch(f'/api/v1/emergency/beds/{bed_id}/', {'status': 'CLEANING'}, format='json').data['status'], 'CLEANING')

    def test_occupied_bed_not_freed_or_closed_by_hand(self):
        bed = EdBed.objects.create(code='M1', name='Majors 1', bay_type='MAJORS', status=BedStatus.OCCUPIED)
        c = self.as_(self.in_charge)
        self.assertEqual(c.patch(f'/api/v1/emergency/beds/{bed.id}/', {'status': 'AVAILABLE'}, format='json').status_code, 400)
        self.assertEqual(c.patch(f'/api/v1/emergency/beds/{bed.id}/', {'isActive': False}, format='json').status_code, 400)


class TemporaryPatientTests(EdTestCase):
    def test_nurse_starts_unknown_patient_with_nothing(self):
        r = self.as_(self.nurse).post('/api/v1/emergency/patients/temporary/', {}, format='json')
        self.assertEqual(r.status_code, 201)
        self.assertTrue(r.data['uhid'].startswith('ER-'))
        self.assertTrue(r.data['isTemporary'])
        self.assertTrue(AuditLog.objects.filter(action='PATIENT_TEMP_CREATED', performed_by=self.nurse).exists())

    def test_description_and_numbering(self):
        c = self.as_(self.reception)
        a = c.post('/api/v1/emergency/patients/temporary/', {'gender': 'MALE', 'approxAge': 40}, format='json').data
        b = c.post('/api/v1/emergency/patients/temporary/', {}, format='json').data
        self.assertEqual(a['name'], 'Unknown Male ~40 (unidentified)')
        self.assertNotEqual(a['uhid'], b['uhid'])
        self.assertEqual(c.post('/api/v1/emergency/patients/temporary/', {'approxAge': 'old'}, format='json').status_code, 400)


class MergeTests(EdTestCase):
    def setUp(self):
        super().setUp()
        self.temp = create_temporary_patient(self.nurse, 'Unknown Male ~40', 'MALE', 40)
        self.real = real_patient()
        self.alert = OpdEmergencyAlert.objects.create(location='ED gate', patient=self.temp, condition='RTA, unconscious')
        self.link = PatientPortalLink.objects.create(user=self.boss, patient=self.temp, id_checked='seen', linked_by=self.boss)

    def test_every_patient_fk_is_covered(self):
        labels = {m._meta.label for m, _ in _patient_fks()}
        for app in ('lab', 'pharmacy', 'billing', 'ipd', 'opd'):
            self.assertTrue(any(l.startswith(app + '.') for l in labels), app)
        self.assertTrue(_uhid_text_fields(), 'uhid text copies (accounting, organization) must be followed')

    def test_merge_moves_records_and_leaves_tombstone(self):
        r = self.as_(self.reception).post('/api/v1/emergency/patients/merges/', {
            'fromUhid': self.temp.uhid, 'intoUhid': self.real.uhid, 'reason': 'Identified by family'}, format='json')
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data['rows'], 2)
        self.alert.refresh_from_db(); self.link.refresh_from_db(); self.temp.refresh_from_db()  # noqa: E702
        self.assertEqual(self.alert.patient_id, self.real.id)
        self.assertEqual(self.link.patient_id, self.real.id)
        self.assertEqual(self.temp.merged_into_id, self.real.id)
        self.assertTrue(self.temp.is_deleted)
        self.assertTrue(AuditLog.objects.filter(action='PATIENT_MERGED', entity_id=str(self.real.id)).exists())

    def test_refusals(self):
        with self.assertRaises(MergeError):
            merge_patient(self.temp, self.real, self.reception, '')                 # no reason
        with self.assertRaises(MergeError):
            merge_patient(self.real, self.temp, self.reception, 'x')               # real record is not temporary
        with self.assertRaises(MergeError):
            merge_patient(self.temp, self.temp, self.reception, 'x')               # itself
        merge_patient(self.temp, self.real, self.reception, 'x')
        with self.assertRaises(MergeError):
            merge_patient(self.temp, self.real, self.reception, 'again')           # already merged
        other = create_temporary_patient(self.nurse)
        with self.assertRaises(MergeError):
            merge_patient(other, self.temp, self.reception, 'x')                   # into a tombstone

    def test_undo_restores_exactly_the_moved_rows(self):
        own = OpdEmergencyAlert.objects.create(location='OPD', patient=self.real, condition='real patient own row')
        merge = merge_patient(self.temp, self.real, self.reception, 'Identified')
        self.assertEqual(self.as_(self.reception).post(f'/api/v1/emergency/patients/merges/{merge.id}/undo/',
                                                       {'reason': 'wrong'}, format='json').status_code, 403)
        c = self.as_(self.in_charge)
        self.assertEqual(c.post(f'/api/v1/emergency/patients/merges/{merge.id}/undo/', {}, format='json').status_code, 400)
        r = c.post(f'/api/v1/emergency/patients/merges/{merge.id}/undo/', {'reason': 'Wrong patient'}, format='json')
        self.assertEqual(r.status_code, 200)
        self.alert.refresh_from_db(); own.refresh_from_db(); self.temp.refresh_from_db()  # noqa: E702
        self.assertEqual(self.alert.patient_id, self.temp.id)
        self.assertEqual(own.patient_id, self.real.id)                          # never belonged to the temp record
        self.assertIsNone(self.temp.merged_into_id)
        self.assertFalse(self.temp.is_deleted)
        with self.assertRaises(MergeError):
            undo_merge(PatientMerge.objects.get(pk=merge.id), self.in_charge, 'twice')
        self.assertTrue(AuditLog.objects.filter(action='PATIENT_MERGE_UNDONE').exists())
