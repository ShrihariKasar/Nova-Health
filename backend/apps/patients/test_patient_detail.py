"""/patients/<id or UHID>/ (18 Dec 2026): a patient opens and saves by UHID as well as by the record id. Before, any
UHID (e.g. UHID-202612-00001) was refused with "… is not a valid UUID", because the lookup always compared it as an id."""
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.patients.models import Patient


class PatientDetailByUhidTests(TestCase):
    def setUp(self):
        desk = User.objects.create_user(username='desk', email='desk@t.test', password='x', role=RoleType.RECEPTIONIST,
                                        first_name='Desk', last_name='T')
        self.api = APIClient()
        self.api.force_authenticate(desk)
        self.p = Patient.objects.create(uhid='UHID-202612-00001', first_name='Asha', last_name='Rao', date_of_birth='1990-05-06',
                                        gender='FEMALE', phone_number='9000000001')

    def test_opens_by_uhid(self):
        r = self.api.get('/api/v1/patients/UHID-202612-00001/')
        self.assertEqual((r.status_code, r.json().get('uhid')), (200, 'UHID-202612-00001'))

    def test_still_opens_by_id(self):
        r = self.api.get(f'/api/v1/patients/{self.p.id}/')
        self.assertEqual((r.status_code, r.json().get('uhid')), (200, 'UHID-202612-00001'))

    def test_saves_by_uhid(self):
        r = self.api.put('/api/v1/patients/UHID-202612-00001/', {'address': 'New address'}, format='json')
        self.assertEqual(r.status_code, 200, r.content[:300])
        self.p.refresh_from_db()
        self.assertEqual(self.p.address, 'New address')

    def test_unknown_or_deleted_is_not_found(self):
        self.assertEqual(self.api.get('/api/v1/patients/UHID-NOPE/').status_code, 404)
        self.assertEqual(self.api.put('/api/v1/patients/UHID-NOPE/', {'address': 'x'}, format='json').status_code, 404)
        Patient.objects.filter(id=self.p.id).update(is_deleted=True)
        self.assertEqual(self.api.get('/api/v1/patients/UHID-202612-00001/').status_code, 404)
