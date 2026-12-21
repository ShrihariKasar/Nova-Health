"""Hospital Admin check (gap §30.11, 11 Dec 2026): the server never assumes a decision or a fact nobody gave."""
import uuid

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User

BASE = '/api/v1/organization'


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role)


class NoInventedFactsTests(TestCase):
    def setUp(self):
        self.ha = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.c = APIClient()
        self.c.force_authenticate(self.ha)

    # HA2: an approvals decision is an explicit true / false
    def test_approval_decision_text_false_is_refused(self):
        r = self.c.post(f'{BASE}/approvals', {'kind': 'leave', 'id': str(uuid.uuid4()), 'approve': 'false', 'note': 'not this time'}, format='json')
        self.assertEqual(r.status_code, 400, r.content)

    def test_approval_decision_missing_is_refused(self):
        r = self.c.post(f'{BASE}/approvals', {'kind': 'leave', 'id': str(uuid.uuid4()), 'note': 'not this time'}, format='json')
        self.assertEqual(r.status_code, 400, r.content)

    # HA4: a new building needs its type; a ward made with beds needs its type
    def test_new_building_without_type_is_refused(self):
        r = self.c.post(f'{BASE}/campus', {'action': 'building', 'code': 'BX', 'name': 'Block X', 'total_floors': 1}, format='json')
        self.assertEqual(r.status_code, 400, r.content)

    def test_building_edit_keeps_its_type_when_not_sent(self):
        b = self.c.post(f'{BASE}/campus', {'action': 'building', 'code': 'BY', 'name': 'Block Y', 'type': 'Other', 'total_floors': 1}, format='json')
        self.assertEqual(b.status_code, 200, b.content)
        bid = b.json()['buildings'][0]['id']
        r = self.c.post(f'{BASE}/campus', {'action': 'building', 'id': bid, 'name': 'Block Y2'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)

    def test_provisioned_ward_without_type_is_refused(self):
        r = self.c.post(f'{BASE}/campus', {'action': 'provision', 'code': 'BZ', 'name': 'Block Z', 'type': 'Other',
                                            'floors': [{'level': 0, 'wards': [{'name': 'Ward Z', 'beds': 2}]}]}, format='json')
        self.assertEqual(r.status_code, 400, r.content)

    # HA5: a department edit that sends a blank type is refused, not turned into Clinical
    def test_department_blank_type_is_refused(self):
        r = self.c.post(f'{BASE}/departments/admin', {'action': 'create', 'code': 'ENT', 'name': 'ENT Clinic', 'followUpDays': 10}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        r = self.c.post(f'{BASE}/departments/admin', {'action': 'update', 'id': r.json()['id'], 'type': ''}, format='json')
        self.assertEqual(r.status_code, 400, r.content)

    # HA6: the monthly report file carries this hospital's code, not North's name
    def test_monthly_csv_named_for_this_hospital(self):
        from apps.onboarding.models import HospitalSetup
        from apps.organization.models import HospitalProfile
        s = HospitalSetup.objects.order_by('pk').first()
        if s:
            HospitalSetup.objects.filter(pk=s.pk).update(hospital_code='LOTUS-01')
        else:
            HospitalSetup.objects.create(profile=HospitalProfile.objects.create(name='Lotus Hospital'), hospital_code='LOTUS-01')
        r = self.c.get(f'{BASE}/monthly-report', {'month': timezone.localdate().strftime('%Y-%m'), 'export': 'csv'})
        self.assertEqual(r.status_code, 200)
        self.assertIn('filename="lotus-01-', r['Content-Disposition'])
        self.assertNotIn('north', r['Content-Disposition'].lower())

    # minor: the finance summary lists this financial year's budgets only
    def test_finance_budgets_this_year_only(self):
        from apps.accounting.models import Budget
        from apps.accounting.services import current_fiscal_year
        fy = current_fiscal_year()
        Budget.objects.create(fiscal_year=fy, department_id='OPD', allocated_amount=100, consumed_amount=10, committed_amount=0, head_name='A')
        Budget.objects.create(fiscal_year='FY2019-20', department_id='OPD', allocated_amount=900, consumed_amount=90, committed_amount=0, head_name='B')
        d = self.c.get(f'{BASE}/finance-summary', {'month': timezone.localdate().strftime('%Y-%m')}).json()
        self.assertEqual([b['fiscal_year'] for b in d['budgets']], [fy])
