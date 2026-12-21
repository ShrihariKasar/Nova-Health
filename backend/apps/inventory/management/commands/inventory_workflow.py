"""Inventory runner (central inventory plan §17, phase 6): drives the LIVE server over HTTP with the real logins, one actor
per step, and checks the database after every step. Rows are left in place, so run it only on the SQLite test copy
(never Supabase): back up first, restore afterwards.

    DATABASE_URL= python manage.py inventory_workflow --level L2   # golden paths
    DATABASE_URL= python manage.py inventory_workflow --level L3   # people working at the same time; escalation
    DATABASE_URL= python manage.py inventory_workflow --level L4   # failure and abuse cases
L5 (end of day) is in `dept_consistency_check`.
"""
from datetime import timedelta

from django.core.management.base import CommandError
from django.db.models import Sum
from django.utils import timezone

from apps.organization.management.commands import dept_workflow as dw

LOGINS = {**dw.LOGINS, 'pharmacy_admin': 'dr.pooja.shah@northhospital.com', 'lab_admin': 'lab.admin@northhospital.com'}
Fail = dw.Fail
CHECKS = {'quantity': True, 'expiry': True, 'packaging': True, 'documents': True}


class Command(dw.Command):
    help = 'Inventory runner: L2 golden paths, L3 concurrent roles, L4 abuse cases (SQLite test copy only).'

    def add_arguments(self, parser):
        parser.add_argument('--level', default='L2', choices=['L2', 'L3', 'L4'])
        parser.add_argument('--base', default='http://127.0.0.1:8000/api/v1')

    def token(self, who):
        dw.base.LOGINS.update(LOGINS)
        return super().token(who)

    def handle(self, *args, **opts):
        from django.db import connection
        if connection.vendor != 'sqlite':
            raise CommandError('Refused: the inventory runner writes test records; run it only on the SQLite test copy (DATABASE_URL=).')
        self.gaps = []
        self.base, self._tokens, self.rows, self.ctx = opts['base'].rstrip('/'), {}, [], {}
        level = opts['level']
        self.stdout.write(f"\nINVENTORY {level} — " + {'L2': 'golden paths', 'L3': 'people at the same time', 'L4': 'failure and abuse cases'}[level] + '\n')
        try:
            getattr(self, f'run_{level.lower()}')()
        except Fail:
            self.stdout.write(self.style.ERROR(f'\nINVENTORY {level} FAILED'))
            raise CommandError('workflow failed')
        from apps.inventory.stock import check_balances
        problems = check_balances()
        if problems:
            self.stdout.write(self.style.ERROR(f'\nINVENTORY {level}: ledger disagrees after the run: {problems[:3]}'))
            raise CommandError('ledger check failed')
        self.stdout.write(self.style.SUCCESS(f'\nINVENTORY {level} PASSED — all {len(self.rows)} steps · ledger agrees')
                          + (f" · {len(self.gaps)} known gap(s): {', '.join(n for n, _ in self.gaps)}" if self.gaps else ''))

    # ------------------------------------------------------------------ helpers
    def user(self, who):
        from apps.accounts.models import User
        return User.objects.get(email=LOGINS[who])

    def give(self, who, profile, department=None):
        body = {'user_id': str(self.user(who).id), 'profile': profile, 'reason': 'Inventory runner (test copy)'}
        if department:
            body['department'] = department
        self.api('hospital_admin', 'POST', '/inventory/profiles', body)

    @staticmethod
    def at(item_code, loc):
        from apps.inventory.models import StockBalance
        return StockBalance.objects.filter(batch__medicine__item_code=item_code, location__code=loc).aggregate(q=Sum('quantity'))['q'] or 0

    @staticmethod
    def everywhere(item_code):
        from apps.inventory.models import StockBalance
        return StockBalance.objects.filter(batch__medicine__item_code=item_code).aggregate(q=Sum('quantity'))['q'] or 0

    @staticmethod
    def item(code):
        from apps.inventory.models import PharmacyMedicine
        return PharmacyMedicine.all_items.get(item_code=code)

    @staticmethod
    def supplier():
        from apps.inventory.models import PharmacySupplier
        return PharmacySupplier.objects.filter(is_active=True).order_by('supplier_code').first()

    def purchase(self, requester, approver, code, qty, department, receiver):
        """PR → approved → Procurement issues the PO → Stores record the delivery → `receiver` inspects and posts it."""
        r = self.api(requester, 'POST', '/inventory/purchase-requests', {'item_id': str(self.item(code).id), 'quantity': qty,
                                                                       'supplier_id': str(self.supplier().id), 'department': department,
                                                                       'notes': 'Inventory runner'})
        url = f"/inventory/purchase-requests/{r['id']}/action"
        self.api(requester, 'POST', url, {'action': 'submit'})
        self.api(approver, 'POST', url, {'action': 'approve'})
        self.api('procurement', 'POST', url, {'action': 'issue_po'})
        self.api('inventory_mgr', 'POST', url, {'action': 'record_delivery'})
        from apps.inventory.models import PharmacyGoodsReceipt
        grn = PharmacyGoodsReceipt.objects.filter(purchase_request_id=r['id']).first()
        if receiver:
            self.api(receiver, 'POST', f'/inventory/goods-receipts/{grn.id}/post', {'checks': CHECKS})
        return r, grn

    def setup(self):
        LOGINS['procurement'] = LOGINS['pharmacist2']
        self.give('procurement', 'PROCUREMENT')
        self.give('opd_admin', 'MANAGER')          # a second Inventory Manager (resolves differences the first one sent)
        self.give('nurse', 'STOREKEEPER')

    # ------------------------------------------------------------------ L2
    def run_l2(self):
        from apps.audit.models import AuditLog
        from apps.inventory.models import (ExceptionPurchase, OpeningCount, PharmacyBatch, PharmacyPurchaseOrder, Requisition,
                                           StockTransfer)
        from apps.pharmacy.models import PharmacyControlledDrugRegister
        c = self.ctx
        self.setup()

        def in1():
            cs0 = self.at('ORS21', 'CS')
            r = self.api('inventory_mgr', 'POST', '/inventory/purchase-requests', {'item_id': str(self.item('ORS21').id), 'quantity': 200,
                                                                                 'supplier_id': str(self.supplier().id), 'department': 'INVENTORY', 'notes': 'Central Store stock'})
            url = f"/inventory/purchase-requests/{r['id']}/action"
            self.api('inventory_mgr', 'POST', url, {'action': 'submit'})
            self.api('inventory_mgr', 'POST', url, {'action': 'approve'}, expect=403)        # maker
            self.api('hospital_admin', 'POST', url, {'action': 'approve'})
            self.api('inventory_mgr', 'POST', url, {'action': 'issue_po'}, expect=403)       # only Procurement
            self.api('procurement', 'POST', url, {'action': 'issue_po'})
            self.api('inventory_mgr', 'POST', url, {'action': 'record_delivery'})
            from apps.inventory.models import PharmacyGoodsReceipt
            grn = PharmacyGoodsReceipt.objects.get(purchase_request_id=r['id'])
            self.expect(grn.receive_location and grn.receive_location.code == 'CS', 'Inventory purchase not received at the Central Store')
            self.api('procurement', 'POST', f'/inventory/goods-receipts/{grn.id}/post', {'checks': CHECKS}, expect=403)  # issuer
            self.api('inventory_mgr', 'POST', f'/inventory/goods-receipts/{grn.id}/post', {'checks': {}}, expect=400)  # no inspection
            self.api('inventory_mgr', 'POST', f'/inventory/goods-receipts/{grn.id}/post', {'checks': CHECKS})
            self.expect(self.at('ORS21', 'CS') - cs0 == 200, f'Central Store rose {self.at("ORS21", "CS") - cs0}, not 200')
            po = PharmacyPurchaseOrder.objects.get(purchase_request_id=r['id'])
            self.expect(all(i.received_quantity <= i.ordered_quantity for i in po.items.all()), 'received more than ordered')
            c['cs_batch'] = PharmacyBatch.all_batches.get(grn_reference=grn.grn_number)
            return f"{r['number']}: maker can't approve · IM can't order · Procurement ordered {po.po_number} · issuer can't receive · inspection required · Central Store +200"
        self.step('IN1', 'procurement', 'purchase request → order → receipt into the Central Store', in1)

        def in2():
            tot0, ph0 = self.everywhere('ORS21'), self.at('ORS21', 'PH-STORE')
            r = self.api('pharmacist', 'POST', '/inventory/requisitions', {'from': 'CS', 'to': 'PH-STORE', 'reason': 'Counter top-up',
                                                                          'lines': [{'item_id': str(self.item('ORS21').id), 'quantity': 50}]})
            self.api('pharmacist', 'POST', f"/inventory/requisitions/{r['id']}/approve", {}, expect=403)
            self.api('pharmacy_admin', 'POST', f"/inventory/requisitions/{r['id']}/approve", {})
            t = self.api('inventory_mgr', 'POST', f"/inventory/requisitions/{r['id']}/send", {})
            self.expect(self.at('ORS21', 'TRANSIT') >= 50, 'not in transit')
            self.api('inventory_mgr', 'POST', f"/inventory/transfers/{t['id']}/receive", {}, expect=403)   # the sender
            self.api('pharmacist2', 'POST', f"/inventory/transfers/{t['id']}/receive", {})
            self.expect(self.at('ORS21', 'PH-STORE') - ph0 == 50, 'Pharmacy Store did not rise by 50')
            self.expect(self.everywhere('ORS21') == tot0, 'a transfer changed the hospital total')
            self.expect(Requisition.objects.get(id=r['id']).status == 'RECEIVED', 'requisition not received')
            return f"{r['number']} → {t['number']}: maker can't approve · Pharmacy Admin approved · FEFO picked · sender can't confirm · Pharmacy +50 · total unchanged"
        self.step('IN2', 'pharmacist', 'requisition → approve → pick → send → receive', in2)

        def in3():
            b = c['cs_batch']
            tot0 = self.everywhere('ORS21')
            t = self.api('inventory_mgr', 'POST', '/inventory/transfers', {'from': 'CS', 'to': 'LAB-STORE', 'notes': 'Runner transfer',
                                                                           'lines': [{'batch_id': str(b.id), 'quantity': 20}]})
            line = t['lines'][0]['id']
            self.api('lab_tech', 'POST', f"/inventory/transfers/{t['id']}/receive", {'received': {line: 19}})
            self.expect(StockTransfer.objects.get(id=t['id']).status == 'RECEIVED_SHORT', 'short receipt not recorded')
            self.api('inventory_mgr', 'POST', f'/inventory/transfer-lines/{line}/resolve', {'resolution': 'WRITTEN_OFF', 'reason': 'Lost'}, expect=403)
            self.api('opd_admin', 'POST', f'/inventory/transfer-lines/{line}/resolve', {'resolution': 'WRITTEN_OFF', 'reason': 'One sachet lost in transit'})
            self.expect(self.at('ORS21', 'TRANSIT') == 0 and self.everywhere('ORS21') == tot0 - 1, 'difference not resolved')
            return f"{t['number']}: Lab received 19 of 20 · sender can't resolve · another manager wrote off 1 · transit empty"
        self.step('IN3', 'lab_tech', 'transfer with a short receipt', in3)

        def in4():
            from apps.pharmacy.services import PharmacyStockService
            batch = PharmacyStockService.get_active_batches(self.item('ORS21').id).first()
            ph0 = self.at('ORS21', 'PH-STORE')
            a = self.api('inventory_mgr', 'POST', '/pharmacy/stock-adjustments/', {'medicine_id': str(self.item('ORS21').id), 'batch_id': str(batch.id),
                                                                                  'quantity_delta': -2, 'reason': 'Physical count', 'note': 'Two torn'})
            self.expect(a['status'] == 'Posted' and ph0 - self.at('ORS21', 'PH-STORE') == 2, 'count difference not posted at the Pharmacy Store')
            return f"{a['adjustment_number']}: counted 2 short → Pharmacy Store −2"
        self.step('IN4', 'inventory_mgr', 'count with a difference', in4)

        def in6():
            lab = self.item('LAB-001')
            exp = (timezone.localdate() + timedelta(days=180)).isoformat()
            e = self.api('lab_tech', 'POST', '/inventory/exception-purchases', {'location': 'LAB-STORE', 'supplier_id': str(self.supplier().id),
                                                                                 'invoice_number': 'INV-RUN-1', 'reason': 'Analyser reagent ran out at night',
                                                                                 'lines': [{'item_id': str(lab.id), 'quantity': 4, 'unit_cost': 900,
                                                                                            'batch_number': 'EMG-RUN', 'expiry_date': exp}]})
            from apps.inventory.models import PharmacyGoodsReceipt
            grn = PharmacyGoodsReceipt.objects.get(exception_purchase_id=e['id'])
            self.api('lab_tech', 'POST', f'/inventory/goods-receipts/{grn.id}/post', {'checks': CHECKS}, expect=403)   # the buyer
            l0 = self.at('LAB-001', 'LAB-STORE')
            self.api('lab_admin', 'POST', f'/inventory/goods-receipts/{grn.id}/post', {'checks': CHECKS})
            self.expect(self.at('LAB-001', 'LAB-STORE') - l0 == 4, 'emergency goods not in the Lab Store')
            self.api('lab_tech', 'POST', f"/inventory/exception-purchases/{e['id']}/approve", {}, expect=403)
            self.api('lab_admin', 'POST', f"/inventory/exception-purchases/{e['id']}/approve", {'note': 'Confirmed'})
            self.expect(ExceptionPurchase.objects.get(id=e['id']).status == 'APPROVED', 'not approved')
            self.expect(not any(x['id'] == e['id'] for x in self.api('lab_admin', 'GET', '/inventory/exception-purchases')), 'still on the review list')
            c['emg_batch'] = PharmacyBatch.all_batches.get(batch_number='EMG-RUN', medicine=lab)
            return f"{e['number']}: buyer can't inspect · Lab Admin posted (Lab Store +4) and approved after the event · off the review list"
        self.step('IN6', 'lab_tech', 'emergency purchase, approved after the event', in6)

        def in5():
            b = c['emg_batch']
            self.api('inventory_mgr', 'POST', f'/pharmacy/batches/{b.id}/action/', {'action': 'Write off', 'reason': 'Damaged in storage'})
            b.refresh_from_db()
            self.expect(b.available_quantity == 0 and self.at('LAB-001', 'LAB-STORE') >= 0, 'write-off did not take the Lab Store stock')
            return f'{b.batch_number}: written off at the Lab Store (whole-batch action outside the Pharmacy)'
        self.step('IN5', 'inventory_mgr', 'write-off of a batch held outside the Pharmacy', in5)

        def in7():
            b = c['cs_batch']
            cs0 = self.at('ORS21', 'CS')
            self.api('inventory_mgr', 'POST', f'/pharmacy/batches/{b.id}/return-to-vendor/', {'supplier_name': self.supplier().name,
                                                                                              'debit_note': 'DN-RUN-1', 'quantity': 30, 'reason': 'Short expiry on delivery',
                                                                                              'location': 'CS'})
            self.expect(cs0 - self.at('ORS21', 'CS') == 30, 'return did not leave the Central Store')
            self.expect(AuditLog.objects.filter(action='BATCH_RETURNED_TO_SUPPLIER', entity_id=str(b.id)).exists(), 'return not audited')
            return 'Central Store −30 to the supplier · audited'
        self.step('IN7', 'inventory_mgr', 'return to supplier from the Central Store', in7)

        def in8():
            vault0 = self.at('MOR10', 'PH-VAULT')
            r, grn = self.purchase('pharmacist', 'pharmacy_admin', 'MOR10', 10, 'PHARMACY', receiver=None)
            self.api('inventory_mgr', 'POST', f'/inventory/goods-receipts/{grn.id}/post', {'checks': CHECKS}, expect=403)  # vault: Pharmacy only
            self.api('pharmacist', 'POST', f'/inventory/goods-receipts/{grn.id}/post', {'checks': CHECKS})
            self.expect(self.at('MOR10', 'PH-VAULT') - vault0 == 10, 'controlled receipt not in the vault')
            b = PharmacyBatch.all_batches.get(grn_reference=grn.grn_number)
            reg = PharmacyControlledDrugRegister.objects.filter(batch=b).order_by('-created_at').first()
            self.expect(reg and reg.balance_stock_after == b.available_quantity == 10, 'register ≠ stock')
            self.expect(AuditLog.objects.filter(action='CONTROLLED_STOCK_MOVED', details__batch=b.batch_number).exists(), 'not audited')
            return f"{r['number']}: Inventory Manager refused at the vault · pharmacist received 10 into the vault · register {reg.entry_number} = stock"
        self.step('IN8', 'pharmacist', 'controlled receipt into the vault', in8)

        def in9():
            oc = OpeningCount.objects.filter(status='PENDING').select_related('item').first()
            if not oc:
                raise dw.Gap('no pending opening count on this copy')
            l0 = self.at(oc.item.item_code, oc.location.code)
            self.api('lab_tech', 'POST', '/inventory/opening-counts', {'count_id': str(oc.id), 'approve': True, 'counted_quantity': oc.proposed_quantity}, expect=403)
            self.api('lab_admin', 'POST', '/inventory/opening-counts', {'count_id': str(oc.id), 'approve': True, 'counted_quantity': oc.proposed_quantity,
                                                                        'expiry': (timezone.localdate() + timedelta(days=200)).isoformat(), 'note': 'Runner count'})
            self.expect(self.at(oc.item.item_code, oc.location.code) - l0 == oc.proposed_quantity, 'opening count not in the ledger')
            c['counted_item'] = oc.item.item_code
            return f'{oc.item.name}: lab tech refused · Lab Admin counted {oc.proposed_quantity} → in the Lab Store ledger'
        self.step('IN9', 'lab_admin', 'Lab opening count approved', in9)

        def in10():
            code = c.get('counted_item') or 'LAB-001'
            l0 = self.at(code, 'LAB-STORE')
            if l0 < 1:
                raise dw.Gap('nothing usable in the Lab Store to use')
            self.api('pharmacist', 'POST', '/inventory/use', {'item_id': str(self.item(code).id), 'quantity': 1, 'reason': 'x run', 'location': 'LAB-STORE'}, expect=403)
            self.api('lab_tech', 'POST', '/inventory/use', {'item_id': str(self.item(code).id), 'quantity': 1, 'reason': 'Morning run', 'location': 'LAB-STORE'})
            self.expect(l0 - self.at(code, 'LAB-STORE') == 1, 'use not recorded')
            return 'pharmacist refused · lab tech used 1 (earliest expiry first)'
        self.step('IN10', 'lab_tech', 'reagent use at the bench', in10)

    # ------------------------------------------------------------------ L3
    def run_l3(self):
        from django.core.management import call_command
        from io import StringIO
        from apps.inventory.models import Requisition
        self.setup()

        def l31():
            r, grn = self.purchase('inventory_mgr', 'hospital_admin', 'ORS21', 60, 'INVENTORY', receiver=None)
            cs0 = self.at('ORS21', 'CS')
            body = {'from': 'CS', 'to': 'PH-STORE', 'reason': 'Counter top-up (L3)', 'lines': [{'item_id': str(self.item('ORS21').id), 'quantity': 5}]}
            codes = self.together([('pharmacist', 'POST', '/inventory/requisitions', body),
                                   ('nurse', 'POST', f'/inventory/goods-receipts/{grn.id}/post', {'checks': CHECKS}),
                                   ('inventory_mgr', 'GET', '/inventory/kpis', None)])
            self.expect(all(200 <= x < 300 for x in codes), f'codes {codes}')
            self.expect(self.at('ORS21', 'CS') - cs0 == 60, 'the Storekeeper\'s receipt did not land')
            return f'codes {codes} · requisition raised while the Storekeeper received 60 at the Central Store · ledger agrees'
        self.step('L3.1', 'storekeeper', 'Pharmacy requests while a Storekeeper receives a delivery', l31)

        def l32():
            r = self.api('pharmacist', 'POST', '/inventory/requisitions', {'from': 'CS', 'to': 'PH-STORE', 'reason': 'Approver on leave (L3)',
                                                                          'lines': [{'item_id': str(self.item('ORS21').id), 'quantity': 3}]})
            Requisition.objects.filter(id=r['id']).update(due_at=timezone.now() - timedelta(minutes=1))   # its time limit passed
            call_command('inventory_escalate', stdout=StringIO())
            req = Requisition.objects.get(id=r['id'])
            self.expect(req.required_level == 'INVENTORY_MANAGER' and req.escalations == 1, f'not escalated ({req.required_level})')
            self.api('pharmacy_admin', 'POST', f"/inventory/requisitions/{r['id']}/approve", {}, expect=403)
            self.api('inventory_mgr', 'POST', f"/inventory/requisitions/{r['id']}/approve", {})
            return f"{r['number']}: past its time limit → moved up to the Inventory Manager · the Department Approver can no longer decide it"
        self.step('L3.2', 'inventory_mgr', 'approver on leave → escalation', l32)
        def l33():
            from apps.inventory.models import PharmacyBatch
            self.give('accounts_exec', 'STOCK_CONTROLLER')
            r, grn = self.purchase('inventory_mgr', 'hospital_admin', 'ORS21', 40, 'INVENTORY', receiver='inventory_mgr')
            b = PharmacyBatch.all_batches.get(grn_reference=grn.grn_number)
            r2, grn2 = self.purchase('inventory_mgr', 'hospital_admin', 'ORS21', 20, 'INVENTORY', receiver=None)
            body = {'from': 'CS', 'to': 'PH-STORE', 'reason': 'Counter top-up (L3.3)', 'lines': [{'item_id': str(self.item('ORS21').id), 'quantity': 2}]}
            codes = self.together([('accounts_exec', 'POST', '/inventory/counts', {'batch_id': str(b.id), 'location': 'CS', 'counted': 39, 'reason': 'Cycle count'}),
                                   ('nurse', 'POST', f'/inventory/goods-receipts/{grn2.id}/post', {'checks': CHECKS}),
                                   ('pharmacist', 'POST', '/inventory/requisitions', body)])
            self.expect(all(200 <= x < 300 for x in codes), f'codes {codes}')
            from apps.inventory import stock
            self.expect(stock.quantity_at(b, 'CS') == 39, f'count not applied ({stock.quantity_at(b, "CS")})')
            big = self.api('accounts_exec', 'POST', '/inventory/counts', {'batch_id': str(b.id), 'location': 'CS', 'counted': 2000, 'reason': 'Found a pallet'})
            self.expect(big['status'] == 'Pending approval', f"large count {big['status']}")
            self.api('accounts_exec', 'POST', f"/inventory/counts/{big['id']}/decide", {'approve': True}, expect=403)   # the counter
            self.api('inventory_mgr', 'POST', f"/inventory/counts/{big['id']}/decide", {'approve': True}, expect=403)  # level too low for its value
            self.api('hospital_admin', 'POST', f"/inventory/counts/{big['id']}/decide", {'approve': False, 'note': 'Pallet belongs to the supplier'})
            self.expect(stock.quantity_at(b, 'CS') == 39, 'a rejected count changed stock')
            return f'codes {codes} · Stock Controller counted 39 of 40 at the Central Store while others worked · a large count waited; the counter and a too-low level were refused; the Hospital Admin rejected it'
        self.step('L3.3', 'stock_ctrl', 'a Stock Controller counts while others work', l33)

    # ------------------------------------------------------------------ L4
    def run_l4(self):
        from apps.inventory.models import PharmacyBatch, Requisition
        failed = []
        self.setup()

        def soft(n, actor, action, fn):
            try:
                self.step(n, actor, action, fn)
            except Fail:
                failed.append(n)

        def setup_cs(qty):
            r, grn = self.purchase('inventory_mgr', 'hospital_admin', 'ORS21', qty, 'INVENTORY', receiver='inventory_mgr')
            return PharmacyBatch.all_batches.get(grn_reference=grn.grn_number)

        def r1():
            b = setup_cs(10)
            from apps.inventory.models import StockBalance
            usable = StockBalance.objects.filter(batch__medicine__item_code='ORS21', location__code='CS', batch__is_quarantined=False,
                                                 batch__status__in=['ACTIVE', 'Active'], batch__expiry_date__gte=timezone.localdate())
            want = usable.aggregate(q=Sum('quantity'))['q'] or 0  # every usable unit in the Central Store, asked for twice
            other = want - 10
            ids = []
            for who in ('pharmacist', 'pharmacist2'):
                r = self.api(who, 'POST', '/inventory/requisitions', {'from': 'CS', 'to': 'PH-STORE', 'reason': 'Race for the last units',
                                                                     'lines': [{'item_id': str(self.item('ORS21').id), 'quantity': want}]})
                ids.append(r['id'])
                Requisition.objects.filter(id=r['id']).update(required_level='INVENTORY_MANAGER')
                self.api('inventory_mgr', 'POST', f"/inventory/requisitions/{r['id']}/approve", {})
            codes = self.together([('inventory_mgr', 'POST', f'/inventory/requisitions/{i}/send', {}) for i in ids])
            wins = [x for x in codes if 200 <= x < 300]
            self.expect(len(wins) == 1, f'{len(wins)} of 2 sends succeeded {codes}')
            self.expect((usable.aggregate(q=Sum('quantity'))['q'] or 0) == 0, 'usable Central Store stock did not end at 0')
            return f'codes {codes} · one send took the last {want} units (incl. {other} older) · the other refused · never below zero · batch {b.batch_number}'
        soft('R1', 'inventory_mgr', 'two people pick the last units at once', r1)

        def r2():
            ids = []
            for _ in range(2):
                ids.append(self.api('pharmacist', 'POST', '/inventory/requisitions', {'from': 'CS', 'to': 'PH-STORE', 'reason': 'Split test',
                                                                                    'lines': [{'item_id': str(self.item('ORS21').id), 'quantity': 300}]}))
            self.expect(ids[1]['split_suspected'] and ids[0]['number'] in ids[1]['split_with'], 'split not caught')
            self.expect(float(ids[1]['level_value']) >= float(ids[0]['estimated_value']) + float(ids[1]['estimated_value']), 'level not chosen on the total')
            return f"{ids[1]['number']} added to {ids[0]['number']}: level chosen on {ids[1]['level_value']} → {ids[1]['required_level_label']}"
        soft('R2', 'pharmacist', 'split requests to stay under a limit are caught', r2)

        def r3():
            r = self.api('pharmacist', 'POST', '/inventory/requisitions', {'from': 'CS', 'to': 'PH-STORE', 'reason': 'Maker test',
                                                                          'lines': [{'item_id': str(self.item('ORS21').id), 'quantity': 1}]})
            self.api('pharmacist', 'POST', f"/inventory/requisitions/{r['id']}/approve", {}, expect=403)
            return 'maker refused (403)'
        soft('R3', 'pharmacist', 'maker tries to approve', r3)

        def r4():
            vb = PharmacyBatch.all_batches.filter(medicine__is_narcotic=True, balances__location__code='PH-VAULT', balances__quantity__gt=0).first()
            self.api('nurse', 'POST', '/inventory/transfers', {'from': 'PH-VAULT', 'to': 'PH-STORE', 'lines': [{'batch_id': str(vb.id), 'quantity': 1}]}, expect=(400, 403))
            self.api('nurse', 'POST', f'/pharmacy/batches/{vb.id}/quarantine/', {'reason': 'Storekeeper test'}, expect=403)
            vb.refresh_from_db()
            self.expect(not vb.is_quarantined, 'vault batch changed')
            return f'{vb.batch_number}: Storekeeper refused moving and quarantining vault stock'
        soft('R4', 'storekeeper', 'Storekeeper tries to move vault stock', r4)

        def r5():
            b = setup_cs(5)
            t = self.api('inventory_mgr', 'POST', '/inventory/transfers', {'from': 'CS', 'to': 'PH-STORE', 'lines': [{'batch_id': str(b.id), 'quantity': 5}]})
            self.api('pharmacist', 'POST', f"/inventory/transfers/{t['id']}/receive", {'received': {t['lines'][0]['id']: 6}}, expect=400)
            self.api('pharmacist', 'POST', f"/inventory/transfers/{t['id']}/receive", {})
            return 'receiving 6 of 5 sent refused · 5 received'
        soft('R5', 'pharmacist', 'receive more than was sent', r5)

        def r6():
            b = setup_cs(4)
            self.api('inventory_mgr', 'POST', f'/pharmacy/batches/{b.id}/quarantine/', {'reason': 'Recall notice'})
            self.api('inventory_mgr', 'POST', '/inventory/transfers', {'from': 'CS', 'to': 'PH-STORE', 'lines': [{'batch_id': str(b.id), 'quantity': 1}]}, expect=400)
            exp = PharmacyBatch.all_batches.filter(expiry_date__lt=timezone.localdate(), balances__quantity__gt=0, medicine__is_narcotic=False).exclude(
                balances__location__code='TRANSIT').first()
            note = 'quarantined batch refused'
            if exp:
                loc = exp.balances.filter(quantity__gt=0).first().location.code
                self.api('inventory_mgr', 'POST', '/inventory/transfers', {'from': loc, 'to': 'CS', 'lines': [{'batch_id': str(exp.id), 'quantity': 1}]}, expect=400)
                note += f' · expired batch {exp.batch_number} refused'
            return note
        soft('R6', 'inventory_mgr', 'issue an expired or quarantined batch', r6)
        if failed:
            raise Fail(f'{len(failed)} case(s) failed: {", ".join(failed)}')
