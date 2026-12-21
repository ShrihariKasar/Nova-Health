"""Hospital Admin approvals inbox (hospital-admin plan, phase 1): one list across departments, decided through each
department's own service, so its limits and maker-checker still apply."""
from datetime import date, timedelta
from decimal import Decimal

from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import RoleType, User
from apps.inventory import access as inv_access
from apps.inventory import requisitions as REQ
from apps.inventory import stock
from apps.inventory.models import InventoryProfile, PharmacyMedicine
from apps.organization import roster as R

URL = '/api/v1/organization/approvals'


def mk(name, role):
    return User.objects.create_user(username=name, email=f'{name}@t.test', password='x', role=role)


class ApprovalsInboxTests(TestCase):
    def setUp(self):
        self.ha, self.ha2 = mk('ha', RoleType.HOSPITAL_ADMIN), mk('ha2', RoleType.HOSPITAL_ADMIN)
        self.im = mk('im', RoleType.INVENTORY_MANAGER)
        self.nurse = mk('nurse', RoleType.NURSE)
        self.badmin = mk('badmin', RoleType.BILLING_ADMIN)
        inv_access.assign_profile(self.nurse, InventoryProfile.REQUESTER, self.ha, 'Ward stock requests', 'PHARMACY')
        self.item = PharmacyMedicine.objects.create(item_code='GLV', name='Gloves', unit_price=20, cost_price=10)
        stock.receive_new_batch(user=self.im, quantity=20000, tx_type='RECEIVE_PO', reference_type='TEST', medicine=self.item,
                                batch_number='GLV-1', cost_price=10, received_by=self.im, location='CS',
                                manufacturing_date=date.today(), expiry_date=date.today() + timedelta(days=300))
        self.c = APIClient()

    def raise_(self, who, qty):
        return REQ.raise_requisition(who, 'CS', 'PH-STORE', [{'item_id': str(self.item.id), 'quantity': qty}], 'Weekly restock')

    def rows(self, user=None):
        self.c.force_authenticate(user or self.ha)
        r = self.c.get(URL)
        self.assertEqual(r.status_code, 200, r.content)
        return {x['number']: x for x in r.json()['rows']}, r.json()

    def decide(self, row, approve, note='', user=None):
        self.c.force_authenticate(user or self.ha)
        return self.c.post(URL, {'kind': row['kind'], 'id': row['id'], 'approve': approve, 'note': note}, format='json')

    def test_only_a_hospital_admin(self):
        for u in (self.badmin, self.im, self.nurse):
            self.c.force_authenticate(u)
            self.assertEqual(self.c.get(URL).status_code, 403)
            self.assertEqual(self.c.post(URL, {}, format='json').status_code, 403)

    def test_requisitions_by_level_and_decided_through_inventory_rules(self):
        small = self.raise_(self.nurse, 20)          # ₹200: Department Approver level
        big = self.raise_(self.nurse, 3000)          # ₹30,000 (+₹200 earlier): the top inventory level
        rows, data = self.rows()
        self.assertFalse(rows[small.requisition_number]['escalated'])
        self.assertTrue(rows[big.requisition_number]['escalated'])
        self.assertTrue(rows[big.requisition_number]['can_decide'])
        self.assertEqual(data['counts']['escalated'], 1)
        r = self.decide(rows[big.requisition_number], False, '')
        self.assertEqual(r.status_code, 400)          # a reason is needed to reject
        self.assertEqual(self.decide(rows[big.requisition_number], True, 'Monsoon stock').status_code, 200)
        big.refresh_from_db()
        self.assertEqual((big.status, big.decided_by), ('APPROVED', self.ha))
        r = self.decide(rows[big.requisition_number], True)
        self.assertEqual(r.status_code, 400)          # already decided
        self.assertNotIn(big.requisition_number, self.rows()[0])

    def test_never_your_own_and_above_your_level_is_shown_not_decidable(self):
        inv_access.assign_profile(self.ha, InventoryProfile.REQUESTER, self.ha2, 'Asks for office stock', 'PHARMACY')
        own = self.raise_(self.ha, 20)
        huge = self.raise_(self.nurse, 15000)        # ₹1,50,000: Finance authority, above the Hospital Admin
        rows, _ = self.rows()
        self.assertFalse(rows[own.requisition_number]['can_decide'])
        self.assertIn('someone else', rows[own.requisition_number]['blocked'])
        self.assertFalse(rows[huge.requisition_number]['can_decide'])
        self.assertEqual(self.decide(rows[own.requisition_number], True).status_code, 403)
        self.assertEqual(self.decide(rows[huge.requisition_number], True).status_code, 403)
        self.assertTrue(self.rows(self.ha2)[0][own.requisition_number]['can_decide'])   # another Hospital Admin can

    def test_new_joiner_approved_from_the_inbox_returns_the_password_once(self):
        R.raise_joining(self.badmin, 'BILLING', {'first_name': 'Neha', 'last_name': 'K', 'email': 'neha.k@northhospital.com',
                                                 'role': RoleType.CASHIER})
        row = self.rows()[0]['neha.k@northhospital.com']
        self.assertTrue(row['escalated'])
        r = self.decide(row, True, 'Offer letter')
        self.assertEqual(r.status_code, 200, r.content)
        u = User.objects.get(email='neha.k@northhospital.com')
        self.assertTrue(u.check_password(r.json()['temporary_password']))

    def test_lab_purchase_over_the_finance_limit(self):
        from apps.lab.models import LabPurchaseRequest, PurchaseStatus
        tech = mk('tech', RoleType.LAB_TECH)
        p = LabPurchaseRequest.objects.create(code='LPR-1', item='Analyser reagent', qty=10, unit='kit', est_cost=Decimal('80000'),
                                              status=PurchaseStatus.AWAITING_FINANCE, raised_by=tech)
        row = self.rows()[0]['LPR-1']
        self.assertTrue(row['escalated'] and row['can_decide'])
        self.assertEqual(self.decide(row, False, 'Wait for the new tender').status_code, 200)
        p.refresh_from_db()
        self.assertEqual((p.status, p.decided_by), (PurchaseStatus.REJECTED, self.ha))

    def test_billing_escalation(self):
        from apps.billing.models import ApprovalStatus, SupervisorApprovalRequest
        cashier = mk('cash', RoleType.CASHIER)
        a = SupervisorApprovalRequest.objects.create(request_number='APR-1', request_type='REFUND', reason='Duplicate charge',
                                                     requested_by=cashier, status=ApprovalStatus.ESCALATED,
                                                     escalation_reason='ABOVE_LIMIT', requested_amount=Decimal('12000'))
        row = self.rows()[0]['APR-1']
        self.assertTrue(row['escalated'] and row['can_decide'])
        self.assertEqual(row['why'], 'Above supervisor limit')
        self.assertEqual(self.decide(row, False, 'Not a duplicate').status_code, 200)
        a.refresh_from_db()
        self.assertEqual(a.status, ApprovalStatus.REJECTED)


class OverviewNewDepartmentsTests(TestCase):
    """Phase 2: the overview also reads Reception, Accounts and Central Inventory (read-only)."""

    def test_reception_accounts_inventory_blocks(self):
        ha, im = mk('ha', RoleType.HOSPITAL_ADMIN), mk('im', RoleType.INVENTORY_MANAGER)
        item = PharmacyMedicine.objects.create(item_code='GLV', name='Gloves', unit_price=20, cost_price=10)
        for no, days in (('G-OK', 300), ('G-SOON', 30)):
            stock.receive_new_batch(user=im, quantity=100, tx_type='RECEIVE_PO', reference_type='TEST', medicine=item, batch_number=no,
                                    cost_price=10, received_by=im, location='CS', manufacturing_date=date.today() - timedelta(days=400),
                                    expiry_date=date.today() + timedelta(days=days))
        c = APIClient()
        c.force_authenticate(ha)
        d = c.get('/api/v1/organization/admin-overview').json()
        self.assertEqual(d['inventory']['stock_value'], '2000.00')
        self.assertEqual((d['inventory']['batches'], d['inventory']['expiring_90d'], d['inventory']['expired_batches']), (2, 1, 0))
        self.assertEqual(d['reception']['appointments_today'], 0)
        self.assertEqual(d['accounts']['journals_waiting'], 0)
        self.assertIn(d['accounts']['last_month_status'], ('open', 'locked'))
        c.force_authenticate(im)
        self.assertEqual(c.get('/api/v1/organization/admin-overview').status_code, 403)
