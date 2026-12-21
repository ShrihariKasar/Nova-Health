"""Emergency phase 8: mass-casualty mode (bulk quick-register with tag numbers, one-tap triage), ambulance divert, the
shift-end co-sign lock and the demo data (plan §6 phase 8 gate: 20 patients registered in < 5 min in a drill)."""
import time

from apps.accounts.models import RoleType, User

from .models import EdVisit
from .test_phase2 import BASE
from .test_phase3 import EdOrdersTestCase
from .testing import assign_ed


class MassCasualtyTests(EdOrdersTestCase):
    def start(self, user=None, **body):
        return self.as_(user or self.in_charge).post(f'{BASE}/mci/', {'title': 'Bus overturned, NH-48', 'expected': 20, **body}, format='json')

    def test_drill_twenty_casualties(self):
        self.assertEqual(self.as_(self.reception).post(f'{BASE}/mci/register/', {'count': 3}, format='json').status_code, 400)  # no incident
        self.assertEqual(self.start(self.nurse).status_code, 403)
        r = self.start()
        self.assertEqual(r.status_code, 201, r.data)
        code = r.data['event']['code']
        self.assertEqual(self.start().status_code, 400)                                     # one at a time
        t0 = time.monotonic()
        r = self.as_(self.reception).post(f'{BASE}/mci/register/', {'count': 20, 'genders': ['MALE', 'FEMALE']}, format='json')
        elapsed = time.monotonic() - t0
        self.assertEqual(r.status_code, 201, r.data)
        self.assertLess(elapsed, 300)                                                       # the gate: 20 in < 5 min
        self.assertEqual([v['mciTag'] for v in r.data], [f'{code}-{n:02d}' for n in range(1, 21)])
        self.assertTrue(all(v['patient']['isTemporary'] for v in r.data))
        self.assertEqual((r.data[0]['patient']['gender'], r.data[1]['patient']['gender'], r.data[2]['patient']['gender']),
                         ('MALE', 'FEMALE', 'OTHER'))
        board = self.as_(self.nurse).get(f'{BASE}/board/').data
        self.assertEqual(board['mci']['registered'], 20)
        self.assertEqual(board['counts']['waitingTriage'], 20)
        first = r.data[0]['id']
        self.triage(first, 'IMMEDIATE')                                                     # one tap, no vitals
        mci = self.as_(self.doctor).get(f'{BASE}/mci/').data
        self.assertEqual(mci['event']['untriaged'], 19)
        self.assertEqual(mci['casualties'][-1]['id'], first)                                # untriaged first
        more = self.as_(self.reception).post(f'{BASE}/mci/register/', {'count': 2}, format='json').data
        self.assertEqual(more[0]['mciTag'], f'{code}-21')                                   # numbering continues
        for bad in (0, 51, 'x'):
            self.assertEqual(self.as_(self.reception).post(f'{BASE}/mci/register/', {'count': bad}, format='json').status_code, 400)
        self.assertEqual(self.as_(self.in_charge).post(f'{BASE}/mci/end/').status_code, 200)
        self.assertIsNone(self.as_(self.nurse).get(f'{BASE}/board/').data['mci'])
        self.assertEqual(self.as_(self.reception).post(f'{BASE}/mci/register/', {'count': 1}, format='json').status_code, 400)
        self.assertEqual(EdVisit.objects.filter(mci_tag__startswith=code).count(), 22)       # casualties stay on record


class DivertTests(EdOrdersTestCase):
    def test_divert_on_and_off(self):
        url = f'{BASE}/divert/'
        self.assertEqual(self.as_(self.nurse).post(url, {'on': True, 'reason': 'Full'}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.in_charge).post(url, {'on': True, 'reason': ''}, format='json').status_code, 400)
        r = self.as_(self.in_charge).post(url, {'on': True, 'reason': 'All resus bays full'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(self.as_(self.in_charge).post(url, {'on': True, 'reason': 'again'}, format='json').status_code, 400)
        self.assertEqual(self.as_(self.nurse).get(f'{BASE}/board/').data['divert']['reason'], 'All resus bays full')
        from apps.organization.admin_overview import build
        self.assertEqual(build()['emergency']['divert']['reason'], 'All resus bays full')
        self.assertEqual(self.arrive()['state'], 'ARRIVED')                                 # an arrival is never refused
        r = self.as_(self.in_charge).post(url, {'on': False}, format='json')
        self.assertIsNone(r.data['divert'])
        self.assertEqual(self.as_(self.in_charge).post(url, {'on': False}, format='json').status_code, 400)


class ShiftEndTests(EdOrdersTestCase):
    def test_unsigned_verbal_orders_lock_the_sign_off(self):
        self.as_(self.doctor).post(f"{BASE}/visits/{self.visit['id']}/take/")
        o = self.order(self.nurse, kind='DRUG', name='Adrenaline 1 mg', verbalFrom=str(self.doctor.id)).data[0]
        self.assertEqual(self.as_(self.doctor).get(f'{BASE}/shift/end/').data['unsigned'], 1)
        r = self.as_(self.doctor).post(f'{BASE}/shift/end/')
        self.assertEqual(r.status_code, 400)
        self.assertIn('Co-sign', r.data['error'])
        self.as_(self.doctor).post(f"{BASE}/orders/{o['id']}/cosign/")
        r = self.as_(self.doctor).post(f'{BASE}/shift/end/')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['handover'], [self.visit['edNumber']])                       # patients to hand over
        self.assertEqual(self.as_(self.nurse).post(f'{BASE}/shift/end/').status_code, 403)


class DemoTests(EdOrdersTestCase):
    def test_seed_once_a_day(self):
        from .demo import LOGINS, seed
        self.assertIn('skipped', seed())
        roles = {'reception': RoleType.RECEPTIONIST, 'triage': RoleType.NURSE, 'nurse': RoleType.NURSE,
                 'doctor': RoleType.DOCTOR, 'admin': RoleType.DEPARTMENT_ADMIN}
        for k, email in LOGINS.items():
            u = User.objects.create_user(username=f'demo_{k}', email=email, password='x', role=roles[k])
            assign_ed(u)
        before = EdVisit.objects.count()
        self.assertIn('5 ED visits', seed())
        self.assertEqual(EdVisit.objects.count() - before, 5)
        self.assertEqual(seed(), 'already there today')
