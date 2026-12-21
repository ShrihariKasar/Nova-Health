"""One mobile for a family (family mobile plan task 1, 18 Dec 2026): up to FAMILY_MAX active patients may share a mobile
(same last 10 digits, however it is typed); the next is refused on the server. Merged, deleted and temporary records do
not count; an edit that keeps the mobile is never refused. GET /patients/mobile/?phone= tells the screen the limit, the
count and who they are — the screen keeps no copy of the limit."""
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.patients.family import FAMILY_MAX
from apps.patients.models import Patient

FULL = 'This mobile already has 10 patients. Use another number.'


class FamilyMobileTests(TestCase):
    def setUp(self):
        desk = User.objects.create_user(username='desk', email='desk@t.test', password='x', role=RoleType.RECEPTIONIST,
                                        first_name='Desk', last_name='T')
        self.api = APIClient()
        self.api.force_authenticate(desk)
        self.n = 0

    def register(self, first, phone):
        return self.api.post('/api/v1/patients/', {'firstName': first, 'lastName': 'Sonar', 'gender': 'FEMALE',
                                                   'dateOfBirth': '2004-01-01', 'phoneNumber': phone}, format='json')

    def make(self, count, phone, **flags):
        out = []
        for _ in range(count):
            self.n += 1
            p = Patient.objects.create(uhid=f'U-F{self.n}', first_name=f'P{self.n}', last_name='Sonar', date_of_birth='2000-01-01',
                                       gender='MALE', phone_number=phone, is_temporary=flags.get('temporary', False),
                                       is_deleted=flags.get('deleted', False))
            if flags.get('merged'):
                target = Patient.objects.create(uhid=f'U-T{self.n}', first_name='Target', last_name='T', date_of_birth='2000-01-01',
                                                gender='MALE', phone_number='9000000999')
                p.merged_into = target
                p.save(update_fields=['merged_into'])
            out.append(p)
        return out

    def test_the_limit_is_ten(self):
        self.assertEqual(FAMILY_MAX, 10)

    def test_ten_patients_may_share_a_mobile(self):
        for i in range(10):
            self.assertEqual(self.register(f'Kid{i}', '9561675700').status_code, 201, i)

    def test_the_eleventh_is_refused_however_the_number_is_typed(self):
        self.make(10, '9561675700')
        r = self.register('Eleven', '+91 95616 75700')
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.json()['phoneNumber'], [FULL])
        self.assertFalse(Patient.objects.filter(first_name='Eleven').exists())

    def test_stored_with_spaces_still_counts(self):
        self.make(10, '+91 95616 75700')
        self.assertEqual(self.register('Eleven', '9561675700').status_code, 400)

    def test_merged_deleted_and_temporary_patients_do_not_count(self):
        self.make(9, '9561675700')
        self.make(1, '9561675700', merged=True)
        self.make(1, '9561675700', deleted=True)
        self.make(1, '9561675700', temporary=True)
        self.assertEqual(self.register('Tenth', '9561675700').status_code, 201)

    def test_editing_the_tenth_keeps_working(self):
        pts = self.make(10, '9561675700')
        r = self.api.put(f'/api/v1/patients/{pts[-1].id}/', {'address': 'New address', 'phoneNumber': '9561675700'}, format='json')
        self.assertEqual(r.status_code, 200, r.content[:300])
        # the reception screens edit through POST /patients/ with the UHID
        r = self.api.post('/api/v1/patients/', {'uhid': pts[0].uhid, 'address': 'Another address', 'phoneNumber': '+91 95616 75700'}, format='json')
        self.assertEqual(r.status_code, 200, r.content[:300])

    def test_moving_a_patient_onto_a_full_number_is_refused(self):
        self.make(10, '9561675700')
        other = self.make(1, '9000000001')[0]
        r = self.api.put(f'/api/v1/patients/{other.id}/', {'phoneNumber': '9561675700'}, format='json')
        self.assertEqual((r.status_code, r.json().get('phoneNumber')), (400, [FULL]))
        r = self.api.post('/api/v1/patients/', {'uhid': other.uhid, 'phoneNumber': '9561675700'}, format='json')
        self.assertEqual((r.status_code, r.json().get('phoneNumber')), (400, [FULL]))
        other.refresh_from_db()
        self.assertEqual(other.phone_number, '9000000001')

    def test_the_screen_asks_the_server_who_uses_a_mobile(self):
        self.make(3, '9561675700')
        self.make(1, '9561675700', merged=True)
        body = self.api.get('/api/v1/patients/mobile/', {'phone': '+91 95616-75700'}).json()
        self.assertEqual((body['limit'], body['count'], len(body['patients'])), (10, 3, 3))
        self.assertTrue(all(p['phoneNumber'] for p in body['patients']))
        self.assertEqual(self.api.get('/api/v1/patients/mobile/', {'phone': '95616'}).status_code, 400)

    def test_only_hospital_staff_may_ask(self):
        self.assertEqual(APIClient().get('/api/v1/patients/mobile/', {'phone': '9561675700'}).status_code, 401)
