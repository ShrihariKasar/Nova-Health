"""Hospital-admin plan phase 4: new joiners for OPD, Lab, Pharmacy and Reception; the hospital-wide staff board; leave
the department admin cannot decide reaches the Hospital Admin's approvals inbox."""
from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.organization import access, roster as R


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title())


class StaffBoardTests(TestCase):
    def setUp(self):
        self.ha, self.ha2 = mk('ha', RoleType.HOSPITAL_ADMIN), mk('ha2', RoleType.HOSPITAL_ADMIN)
        self.opd = mk('opdadmin', RoleType.DEPARTMENT_ADMIN)
        access.assign(self.opd, 'OPD', self.ha, 'OPD admin')
        self.badmin = mk('badmin', RoleType.BILLING_ADMIN)
        self.c1, self.c2 = mk('cashone', RoleType.CASHIER), mk('cashtwo', RoleType.CASHIER)
        self.c = APIClient()

    def test_opd_admin_requests_a_doctor_with_a_licence(self):
        form = {'first_name': 'Asha', 'last_name': 'Rao', 'email': 'asha.rao@northhospital.com', 'role': RoleType.DOCTOR,
                'qualification': 'MBBS, MD', 'specialty': 'General Medicine'}
        with self.assertRaises(ValueError):
            R.raise_joining(self.opd, 'OPD', form)                                    # a doctor needs a licence
        with self.assertRaises(ValueError):
            R.raise_joining(self.opd, 'OPD', {**form, 'role': RoleType.PHARMACIST, 'license_number': 'x'})   # not OPD's role
        j = R.raise_joining(self.opd, 'OPD', {**form, 'license_number': 'KMC-55821'})
        j, temp = R.decide_joining(self.ha, j.id, True)
        u = User.objects.get(email='asha.rao@northhospital.com')
        self.assertEqual((u.role, u.doctor_profile.license_number, u.doctor_profile.department), (RoleType.DOCTOR, 'KMC-55821', 'General Medicine'))
        self.assertTrue(access.is_assigned(u, 'OPD'))
        with self.assertRaises(PermissionError):
            R.raise_joining(self.badmin, 'OPD', {**form, 'email': 'b@northhospital.com', 'license_number': 'y'})  # not OPD's admin

    def test_board_shows_duty_gaps_leave_and_credentials(self):
        today = timezone.localdate()
        R.set_shift(self.badmin, 'BILLING', self.c1.id, today, 'M')
        R.set_shift(self.badmin, 'BILLING', self.c2.id, today + timedelta(days=1) if today.weekday() < 6 else today, 'E')
        R.publish(self.badmin, 'BILLING', today)
        R.set_credential(self.badmin, 'BILLING', self.c1.id, 'Cash handling certificate', 'CH-1', today + timedelta(days=10))
        R.set_credential(self.badmin, 'BILLING', self.c2.id, 'Fire safety training', '', today - timedelta(days=1))
        self.c.force_authenticate(self.ha)
        d = self.c.get('/api/v1/organization/staff-board').json()
        bil = next(x for x in d['departments'] if x['code'] == 'BILLING')
        self.assertTrue(bil['on_roster'])
        self.assertEqual(bil['on_duty']['M'], 1)
        self.assertIn({'shift': 'M', 'have': 1, 'need': 2}, bil['gaps'])          # minimum 2 in the morning
        self.assertEqual(bil['credentials_due'], 2)
        people = {p['name']: p for p in d['people'] if p['department'] == 'BILLING'}
        self.assertEqual(people['Cashone']['shift_today'], 'M')
        self.assertEqual(people['Cashone']['credential']['state'], 'due')
        self.assertEqual(people['Cashtwo']['credential']['state'], 'expired')
        opd = next(x for x in d['departments'] if x['code'] == 'OPD')
        self.assertFalse(opd['on_roster'])
        self.assertIsNone(opd['on_duty'])
        c = APIClient()
        c.force_authenticate(self.badmin)
        self.assertEqual(c.get('/api/v1/organization/staff-board').status_code, 403)

    def test_the_department_admins_own_leave_reaches_the_hospital_admin(self):
        today = timezone.localdate()
        own = R.raise_request(self.badmin, 'BILLING', self.badmin.id, 'LEAVE', today + timedelta(days=3), today + timedelta(days=4), 'Family wedding')
        theirs = R.raise_request(self.c1, 'BILLING', self.c1.id, 'LEAVE', today + timedelta(days=5), today + timedelta(days=5), 'Medical visit')
        self.c.force_authenticate(self.ha)
        rows = {r['id']: r for r in self.c.get('/api/v1/organization/approvals').json()['rows'] if r['kind'] == 'leave'}
        self.assertTrue(rows[str(own.id)]['escalated'])
        self.assertFalse(rows[str(theirs.id)]['escalated'])                       # the Billing Admin decides this one
        r = self.c.post('/api/v1/organization/approvals', {'kind': 'leave', 'id': str(own.id), 'approve': True, 'note': ''}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        own.refresh_from_db()
        self.assertEqual((own.status, own.decided_by), ('APPROVED', self.ha))
