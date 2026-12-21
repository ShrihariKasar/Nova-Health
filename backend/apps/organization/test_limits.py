"""Hospital-admin plan phase 5: approval limits stay provisional until Finance approves them (never the proposer, with
hospital management consulted); staff authorities sit in one list so HR can take them over later."""
from datetime import timedelta
from decimal import Decimal
from unittest import mock

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.organization import authority, limits as L, roster as R

URL = '/api/v1/organization/approval-limits'


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role, first_name=name.title())


class LimitsRegisterTests(TestCase):
    def setUp(self):
        self.ha = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.cfo, self.fc = mk('cfo', RoleType.CFO), mk('fc', RoleType.FINANCE_CONTROLLER)
        self.cashier = mk('cash', RoleType.CASHIER)
        self.c = APIClient()

    def row(self, user, source, key):
        return next(r for r in L.register(user)['rows'] if r['source'] == source and r['key'] == key)

    def test_everything_starts_provisional_and_nothing_is_invented(self):
        d = L.register(self.ha)
        self.assertGreater(d['counts']['all'], 0)
        self.assertEqual(d['counts']['provisional'], d['counts']['all'])
        self.assertTrue(d['can_propose'])
        self.assertFalse(d['can_approve'])                                    # management proposes; Finance approves
        self.c.force_authenticate(self.cashier)
        self.assertEqual(self.c.get(URL).status_code, 403)

    def test_finance_approves_a_change_with_management_consulted(self):
        p = L.propose(self.ha, 'billing_matrix', 'SUPERVISOR:REFUND', {'max_amount': '8000', 'max_percentage': None}, 'Policy FIN-12 draft')
        self.assertEqual(self.row(self.ha, 'billing_matrix', 'SUPERVISOR:REFUND')['status'], 'proposed')
        with self.assertRaises(PermissionError):
            L.decide(self.ha, p.id, True, consulted_with='Board')               # the Hospital Admin cannot approve
        with self.assertRaises(ValueError):
            L.decide(self.cfo, p.id, True)                                     # who in management was consulted?
        L.decide(self.cfo, p.id, True, consulted_with='Harsh Director, Hospital Admin')
        from apps.billing.services import SupervisorGovernanceService
        self.assertEqual(SupervisorGovernanceService.refund_limit(), Decimal('8000.00'))   # applied where Billing reads it
        r = self.row(self.ha, 'billing_matrix', 'SUPERVISOR:REFUND')
        self.assertEqual((r['status'], r['approved']['consulted_with']), ('approved', 'Harsh Director, Hospital Admin'))
        from apps.billing.models import ApprovalMatrixTier
        ApprovalMatrixTier.objects.filter(tier_level='SUPERVISOR', action_type='REFUND').update(max_amount=Decimal('9000'))
        r = self.row(self.ha, 'billing_matrix', 'SUPERVISOR:REFUND')
        self.assertEqual((r['status'], r['changed_since_approval']), ('provisional', True))   # changed elsewhere: provisional again

    def test_never_the_proposer_and_confirming_the_current_value(self):
        p = L.propose(self.fc, 'inventory_setting', 'po_price_tolerance', None, 'Confirm the current tolerance')
        with self.assertRaises(PermissionError):
            L.decide(self.fc, p.id, True, consulted_with='HA')
        with self.assertRaises(ValueError):
            L.propose(self.ha, 'inventory_setting', 'po_price_tolerance', '5', 'Second proposal')   # one at a time
        L.decide(self.cfo, p.id, True, consulted_with='Harsh Director, Hospital Admin')
        from apps.inventory.models import InventorySetting
        from apps.inventory.purchasing import po_price_tolerance
        self.assertEqual(po_price_tolerance(), Decimal('0.1'))
        self.assertFalse(InventorySetting.objects.get(key='po_price_tolerance').provisional)
        p = L.propose(self.ha, 'inventory_setting', 'lab_purchase_finance_limit', '75000', 'Lab analyser reagents cost more')
        L.decide(self.fc, p.id, False, note='Keep it until the budget review')
        from apps.lab.admin_views import finance_threshold
        self.assertEqual(finance_threshold(), Decimal('50000'))                 # rejected: unchanged
        self.assertEqual(self.row(self.ha, 'inventory_setting', 'lab_purchase_finance_limit')['status'], 'provisional')

    def test_inventory_levels_stay_provisional_until_every_document_is_approved(self):
        from apps.inventory.models import InventorySetting
        docs = [r['key'] for r in L.register(self.ha)['rows'] if r['source'] == 'inventory_levels']
        p = L.propose(self.ha, 'inventory_levels', docs[0], None, 'Confirm')
        L.decide(self.cfo, p.id, True, consulted_with='Hospital Admin')
        self.assertTrue(InventorySetting.objects.get(key='approval_levels').provisional)
        for doc in docs[1:]:
            L.decide(self.cfo, L.propose(self.ha, 'inventory_levels', doc, None, 'Confirm').id, True, consulted_with='Hospital Admin')
        self.assertFalse(InventorySetting.objects.get(key='approval_levels').provisional)
        with self.assertRaises(ValueError):                                     # levels must rise
            L.propose(self.ha, 'inventory_levels', docs[0], {'levels': [['DEPARTMENT_APPROVER', 9000], ['INVENTORY_MANAGER', 5000]]}, 'Bad order')


class AuthorityTests(TestCase):
    def setUp(self):
        self.ha = mk('ha', RoleType.HOSPITAL_ADMIN)
        self.badmin, self.bman = mk('badmin', RoleType.BILLING_ADMIN), mk('bman', RoleType.BILLING_MANAGER)
        self.auditor = mk('aud', RoleType.INTERNAL_AUDITOR)

    def test_a_department_admins_own_leave_goes_to_the_escalation_authority(self):
        day = timezone.localdate() + timedelta(days=3)
        r = R.raise_request(self.badmin, 'BILLING', self.badmin.id, 'LEAVE', day, day, 'Family wedding')
        with self.assertRaises(PermissionError):
            R.decide_request(self.bman, r.id, True)                              # a peer manager: no
        R.decide_request(self.ha, r.id, True)

    def test_hr_can_take_over_by_changing_the_list_only(self):
        """Stand-in for HR: give the authority to another role in the list and nothing else changes."""
        j = R.raise_joining(self.badmin, 'BILLING', {'first_name': 'Neha', 'email': 'neha@northhospital.com', 'role': RoleType.CASHIER})
        with self.assertRaises(PermissionError):
            R.decide_joining(self.auditor, j.id, True)
        roles = authority.CAPABILITIES['approve_new_joiner']['roles'] | {RoleType.INTERNAL_AUDITOR}
        with mock.patch.dict(authority.CAPABILITIES['approve_new_joiner'], {'roles': roles}):
            _, temp = R.decide_joining(self.auditor, j.id, True)
        self.assertTrue(temp)
