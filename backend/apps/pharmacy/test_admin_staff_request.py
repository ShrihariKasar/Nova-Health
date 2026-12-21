"""D3 (12 Dec 2026): Pharmacy Admin › Add staff asks the Hospital Admin through a joining request (department Pharmacy),
the same path as other departments. Nothing is kept in memory and no login is made until the request is approved."""
from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import RoleType
from apps.organization.models import Department, StaffDepartmentAssignment, StaffJoiningRequest, StaffRequestStatus

User = get_user_model()
URL = '/api/v1/pharmacy/admin/staff/'
BODY = {'first_name': 'Meera', 'last_name': 'Pillai', 'email': 'meera.p@h.test', 'phone': '9800000001',
        'role': 'PHARMACIST', 'joining_date': '2026-12-20', 'default_shift': 'M'}


class PharmacyStaffRequestTests(TestCase):
    def setUp(self):
        dept, _ = Department.objects.get_or_create(code='PHARMACY', defaults={'name': 'Pharmacy'})
        self.admin = User.objects.create_user(username='ph_adm_req', email='ph_adm_req@h.test', password='x',
                                              role=RoleType.DEPARTMENT_ADMIN)
        StaffDepartmentAssignment.objects.create(user=self.admin, department=dept, assigned_by=self.admin)
        self.c = APIClient()
        self.c.force_authenticate(self.admin)

    def test_post_raises_joining_request(self):
        users_before = User.objects.count()
        r = self.c.post(URL, BODY, format='json')
        self.assertEqual(r.status_code, 201, r.content[:300])
        j = StaffJoiningRequest.objects.get(email='meera.p@h.test')
        self.assertEqual(r.json(), {'requested': True, 'id': str(j.id)})
        self.assertEqual(j.status, StaffRequestStatus.PENDING)
        self.assertEqual(j.department.code, 'PHARMACY')
        self.assertEqual(j.role, RoleType.PHARMACIST)
        self.assertEqual(j.raised_by, self.admin)
        self.assertEqual(User.objects.count(), users_before)

    def test_list_has_no_memory_rows(self):
        before = self.c.get(URL).json()
        self.c.post(URL, {**BODY, 'email': 'list.check@h.test'}, format='json')
        after = self.c.get(URL).json()
        self.assertEqual(after, before)
        self.assertNotIn('Meera', str(after))

    def test_bad_email_400(self):
        r = self.c.post(URL, {**BODY, 'email': 'not-an-email'}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('email', r.content.decode().lower())
        self.assertFalse(StaffJoiningRequest.objects.exists())
