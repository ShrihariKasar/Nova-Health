"""Staff & roster (shared by Billing, Accounts and Inventory admins)."""
from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.audit.models import AuditLog
from apps.organization import access, roster as R
from apps.organization.models import RosterShift


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role)


class StaffRosterTests(TestCase):
    def setUp(self):
        self.ha = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.badmin = mk('badmin', RoleType.BILLING_ADMIN)
        self.c1, self.c2, self.sup = mk('c1', RoleType.CASHIER), mk('c2', RoleType.CASHIER), mk('sup', RoleType.BILLING_SUPERVISOR)
        self.fc, self.exe = mk('fc', RoleType.FINANCE_CONTROLLER), mk('exe', RoleType.ACCOUNTS_EXECUTIVE)
        self.ida = mk('ida', RoleType.DEPARTMENT_ADMIN)
        access.assign(self.ida, 'INVENTORY', self.ha, 'Inventory admin')
        self.sk = mk('sk', RoleType.STOREKEEPER)
        self.week = R.monday(timezone.localdate())
        self.c = APIClient()

    def test_staff_and_managers_per_department(self):
        self.assertEqual({u.username for u in R.staff_of('BILLING')}, {'badmin', 'c1', 'c2', 'sup'})
        self.assertIn(self.exe, R.staff_of('ACCOUNTS'))
        self.assertIn(self.sk, R.staff_of('INVENTORY'))
        self.assertTrue(R.can_manage(self.badmin, 'BILLING'))
        self.assertTrue(R.can_manage(self.fc, 'ACCOUNTS'))
        self.assertTrue(R.can_manage(self.ida, 'INVENTORY'))
        self.assertFalse(R.can_manage(self.ida, 'BILLING'))
        self.assertFalse(R.can_manage(self.c1, 'BILLING'))

    def test_roster_shifts_gaps_and_publish(self):
        with self.assertRaises(PermissionError):
            R.set_shift(self.c1, 'BILLING', self.c2.id, self.week, 'M')
        with self.assertRaises(ValueError):
            R.set_shift(self.badmin, 'BILLING', self.c1.id, self.week, 'G')        # Billing works M/E/N
        with self.assertRaises(ValueError):
            R.set_shift(self.badmin, 'BILLING', self.exe.id, self.week, 'M')       # not Billing staff
        R.set_shift(self.badmin, 'BILLING', self.c1.id, self.week, 'M')
        o = R.overview('BILLING', self.week)
        self.assertEqual(o['cells'][str(self.c1.id)][self.week.isoformat()], 'M')
        first = next(g for g in o['gaps'] if g['day'] == self.week.isoformat() and g['shift'] == 'M')
        self.assertEqual((first['need'], first['have']), (2, 1))
        R.publish(self.badmin, 'BILLING', self.week)
        self.assertTrue(R.overview('BILLING', self.week)['published'])
        R.set_shift(self.badmin, 'BILLING', self.c2.id, self.week, 'M')            # a change returns it to draft
        self.assertFalse(R.overview('BILLING', self.week)['published'])
        self.assertTrue(AuditLog.objects.filter(action='ROSTER_PUBLISHED').exists())

    def test_copy_previous_week(self):
        prev = self.week - timedelta(days=7)
        R.set_shift(self.badmin, 'BILLING', self.c1.id, prev, 'N')
        R.copy_previous(self.badmin, 'BILLING', self.week)
        self.assertEqual(R.overview('BILLING', self.week)['cells'][str(self.c1.id)][self.week.isoformat()], 'N')
        with self.assertRaises(ValueError):
            R.copy_previous(self.badmin, 'BILLING', self.week)                     # not into a week with shifts

    def test_leave_and_swap(self):
        d1 = self.week + timedelta(days=1)
        R.set_shift(self.badmin, 'BILLING', self.c1.id, d1, 'M')
        R.set_shift(self.badmin, 'BILLING', self.c2.id, d1, 'N')
        leave = R.raise_request(self.c1, 'BILLING', self.c1.id, 'LEAVE', self.week, self.week, 'Family function')
        with self.assertRaises(PermissionError):
            R.raise_request(self.c1, 'BILLING', self.c2.id, 'LEAVE', self.week, self.week, 'Not mine to ask')
        with self.assertRaises(PermissionError):
            R.decide_request(self.c2, leave.id, True)                                # not a manager
        R.decide_request(self.badmin, leave.id, True, 'Covered by Asha')
        self.assertEqual(RosterShift.objects.get(user=self.c1, day=self.week).code, 'L')
        swap = R.raise_request(self.c1, 'BILLING', self.c1.id, 'SWAP', d1, d1, 'Exam that morning', swap_with=self.c2.id)
        R.decide_request(self.badmin, swap.id, True)
        self.assertEqual((RosterShift.objects.get(user=self.c1, day=d1).code, RosterShift.objects.get(user=self.c2, day=d1).code), ('N', 'M'))
        own = R.raise_request(self.badmin, 'BILLING', self.badmin.id, 'LEAVE', d1, d1, 'Conference day')
        with self.assertRaises(PermissionError):
            R.decide_request(self.badmin, own.id, True)

    def test_credentials_and_api(self):
        R.set_credential(self.fc, 'ACCOUNTS', self.exe.id, 'GST practitioner', 'GSTP-221', (timezone.localdate() + timedelta(days=20)).isoformat())
        self.c.force_authenticate(self.fc)
        r = self.c.get('/api/v1/organization/roster', {'department': 'ACCOUNTS'})
        self.assertEqual(r.status_code, 200)
        me = next(s for s in r.data['staff'] if s['id'] == str(self.exe.id))
        self.assertEqual((me['credentials'][0]['kind'], me['credentials'][0]['days_left'], r.data['can_manage']), ('GST practitioner', 20, True))
        self.c.force_authenticate(self.exe)                                             # own staff may read, not change
        self.assertEqual(self.c.get('/api/v1/organization/roster', {'department': 'ACCOUNTS'}).data['can_manage'], False)
        self.assertEqual(self.c.post('/api/v1/organization/roster/shift', {'department': 'ACCOUNTS', 'staff_id': str(self.exe.id),
                                                                            'day': str(self.week), 'shift': 'G'}, format='json').status_code, 403)
        self.c.force_authenticate(self.c1)                                              # another department's staff
        self.assertEqual(self.c.get('/api/v1/organization/roster', {'department': 'ACCOUNTS'}).status_code, 403)
        self.c.force_authenticate(self.ida)
        r = self.c.post('/api/v1/organization/roster/shift', {'department': 'INVENTORY', 'staff_id': str(self.sk.id), 'day': str(self.week), 'shift': 'M'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)

    def test_staff_profile_change_and_completeness(self):
        o = R.overview('BILLING')
        me = next(x for x in o['staff'] if x['id'] == str(self.c1.id))
        self.assertLess(me['profile_pct'], 100)
        with self.assertRaises(PermissionError):
            R.update_profile(self.c2, 'BILLING', self.c1.id, {'designation': 'Head cashier'})
        R.update_profile(self.badmin, 'BILLING', self.c1.id, {
            'phone': '+91 98000 11111', 'employee_code': 'BIL-07', 'designation': 'Cashier', 'qualification': 'B.Com',
            'joining_date': '2024-04-01', 'emergency_contact': 'R. Rao (brother) +91 98000 22222', 'default_shift': 'M',
            'work_area': 'Counter 2', 'on_leave': False})
        me = next(x for x in R.overview('BILLING')['staff'] if x['id'] == str(self.c1.id))
        self.assertEqual((me['profile_pct'], me['default_shift'], me['work_area'], me['missing']), (100, 'M', 'Counter 2', []))
        with self.assertRaises(ValueError):
            R.update_profile(self.badmin, 'BILLING', self.c1.id, {'default_shift': 'G'})     # Billing works M/E/N
        self.assertTrue(AuditLog.objects.filter(action='STAFF_PROFILE_UPDATED').exists())
        R.set_shift(self.badmin, 'BILLING', self.c1.id, timezone.localdate(), 'M')
        me = next(x for x in R.overview('BILLING')['staff'] if x['id'] == str(self.c1.id))
        self.assertEqual(me['next7'][0]['code'], 'M')

    def test_add_and_remove_staff(self):
        nurse = mk('nurse', RoleType.NURSE)
        other_admin = mk('oadmin', RoleType.DEPARTMENT_ADMIN)
        self.assertIn(str(nurse.id), [c['id'] for c in R.candidates('BILLING')])
        with self.assertRaises(PermissionError):
            R.add_staff(self.c1, 'BILLING', nurse.id)                                    # not a manager
        # the department admin asks; the Hospital Admin approves (doctor-access Phase 5, decided 6 Nov 2026)
        R.add_staff(self.badmin, 'BILLING', nurse.id, {'designation': 'Billing assistant', 'work_area': 'Counter 3'})
        self.assertFalse(access.is_assigned(nurse, 'BILLING'))
        with self.assertRaises(ValueError):
            R.add_staff(self.badmin, 'BILLING', nurse.id)                                # already asked for
        from apps.organization import access_requests as AR
        from apps.organization.models import StaffAccessRequest
        ha = mk('ha_r', RoleType.HOSPITAL_ADMIN)
        AR.decide(ha, StaffAccessRequest.objects.get(user=nurse).id, True)
        R.update_profile(self.badmin, 'BILLING', nurse.id, {'designation': 'Billing assistant', 'work_area': 'Counter 3'})
        me = next(x for x in R.overview('BILLING')['staff'] if x['id'] == str(nurse.id))
        self.assertEqual((me['designation'], me['work_area'], me['posted']), ('Billing assistant', 'Counter 3', True))
        with self.assertRaises(ValueError):
            R.add_staff(self.badmin, 'BILLING', nurse.id)                                # already here
        with self.assertRaises(PermissionError):
            R.add_staff(self.badmin, 'BILLING', other_admin.id)                          # an admin: Hospital Admin only
        with self.assertRaises(ValueError):
            R.remove_staff(self.badmin, 'BILLING', self.c1.id, 'Moved to IPD')           # belongs by role
        R.remove_staff(self.badmin, 'BILLING', nurse.id, 'Posting ended')
        self.assertNotIn(nurse, R.staff_of('BILLING'))
        self.assertFalse(access.is_assigned(nurse, 'BILLING'))
