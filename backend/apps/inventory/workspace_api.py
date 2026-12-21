"""Read endpoints (and the purchasing actions) behind the Inventory workspace (central inventory plan phase 4, §14.1).

Every figure is computed from the ledger and the documents; nothing is estimated or filled in. Actions call the same
services as everywhere else, so every rule (rights, maker-checker, inspection, vault) still applies. Hospital staff only.
"""
from datetime import timedelta
from decimal import Decimal

from django.db.models import Count, F, Q, Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsHospitalStaff

from .models import (ExceptionPurchase, InventoryLocation, OpeningCount, PharmacyBatch, PharmacyGoodsReceipt,
                     PharmacyMedicine, PharmacyPurchaseOrder, PharmacyPurchaseRequest, PharmacyStockTransaction,
                     Requisition, StockBalance, StockTransfer)
from .views import _call, _person

USABLE = ['ACTIVE', 'Active']


def _iso(d):
    return d.isoformat() if d else None


def _money(v):
    return str(Decimal(v or 0).quantize(Decimal('0.01')))


def below_reorder():
    """Items whose usable stock (all locations except in transit) is below their reorder level, plus items below a
    location's reorder rule."""
    from .requisitions import reorder_alerts
    today = timezone.localdate()
    usable = {r['batch__medicine']: r['q'] for r in StockBalance.objects.filter(
        batch__is_quarantined=False, batch__status__in=USABLE, batch__expiry_date__gte=today
    ).exclude(location__code='TRANSIT').values('batch__medicine').annotate(q=Sum('quantity'))}
    out = {}
    for m in PharmacyMedicine.all_items.filter(is_active=True, reorder_level__gt=0):
        have = usable.get(m.id, 0)
        if have < m.reorder_level:
            out[str(m.id)] = {'item_id': str(m.id), 'item': m.name, 'code': m.item_code, 'type': m.item_type,
                              'on_hand': have, 'reorder_level': m.reorder_level, 'scope': 'hospital'}
    for a in reorder_alerts():
        out.setdefault(f"{a['item_id']}@{a['location']}", {**a, 'code': '', 'type': '', 'scope': a['location']})
    return list(out.values())


class KpisView(APIView):
    """The workspace's four cards (plan §14.1): below reorder · expiring in 30 days · requisitions waiting · deliveries due."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        today = timezone.localdate()
        soon = StockBalance.objects.filter(quantity__gt=0, batch__expiry_date__gte=today,
                                           batch__expiry_date__lte=today + timedelta(days=30)).exclude(location__code='TRANSIT')
        expired = StockBalance.objects.filter(quantity__gt=0, batch__expiry_date__lt=today).exclude(location__code='TRANSIT')
        reqs = Requisition.objects.filter(status__in=['SUBMITTED', 'APPROVED'])
        pos = PharmacyPurchaseOrder.objects.filter(status__in=['ISSUED', 'PARTIALLY_RECEIVED'])
        grns = PharmacyGoodsReceipt.objects.filter(status='Pending QC')
        low = below_reorder()
        return Response({
            'below_reorder': {'count': len(low), 'out_of_stock': sum(1 for r in low if not r['on_hand'])},
            'expiring_30': {'batches': soon.values('batch').distinct().count(), 'units': soon.aggregate(q=Sum('quantity'))['q'] or 0,
                            'expired_batches': expired.values('batch').distinct().count()},
            'requisitions_waiting': {'approval': reqs.filter(status='SUBMITTED').count(), 'to_send': reqs.filter(status='APPROVED').count(),
                                     'escalated': reqs.filter(status='SUBMITTED', escalations__gt=0).count()},
            'deliveries_due': {'orders_open': pos.count(), 'receipts_to_inspect': grns.count(),
                               'overdue_orders': pos.filter(expected_delivery_date__lt=today).count()},
            'in_transit': StockTransfer.objects.filter(status='IN_TRANSIT').count(),
            'differences_open': StockTransfer.objects.filter(status='RECEIVED_SHORT').count(),
            'exceptions_waiting': ExceptionPurchase.objects.filter(status='AWAITING_APPROVAL').count(),
            'opening_counts_pending': OpeningCount.objects.filter(status='PENDING').count(),
        })


class ItemsView(APIView):
    """Every item (medicines and lab items) with its quantity per location."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        per = {}
        for r in StockBalance.objects.filter(quantity__gt=0).values('batch__medicine', 'location__code').annotate(q=Sum('quantity')):
            per.setdefault(r['batch__medicine'], {})[r['location__code']] = r['q']
        value = {r['batch__medicine']: r['v'] for r in StockBalance.objects.filter(quantity__gt=0).values('batch__medicine')
                 .annotate(v=Sum(F('quantity') * F('batch__cost_price')))}
        from .items import duplicates
        dupes = duplicates()
        return Response([{
            'id': str(m.id), 'code': m.item_code, 'name': m.name, 'generic': m.generic_name or '', 'type': m.item_type,
            'brand': m.brand or '', 'manufacturer': m.manufacturer or '', 'strength': m.strength or '', 'category': m.category,
            'merged_into': m.merged_into.name if m.merged_into_id else None, 'possible_duplicate': str(m.id) in dupes,
            'controlled': m.is_narcotic, 'schedule': m.schedule, 'billable': m.is_billable, 'unit': m.unit_of_measure,
            'reorder_level': m.reorder_level, 'active': m.is_active, 'cold_chain': m.is_cold_chain,
            'supplier': m.default_supplier.name if m.default_supplier_id else None,
            'by_location': per.get(m.id, {}), 'total': sum(per.get(m.id, {}).values()), 'value': _money(value.get(m.id)),
        } for m in PharmacyMedicine.all_items.select_related('default_supplier', 'merged_into').order_by('name')])

    def post(self, request):
        """A new medicine, no stock (Inventory Manager; items.create_item)."""
        from . import items
        m, err = _call(items.create_item, request.user, request.data)
        return err or Response({'id': str(m.id), 'code': m.item_code}, status=status.HTTP_201_CREATED)


class ItemActionView(APIView):
    """POST /inventory/items/<id>/edit {brand, manufacturer, generic_name, strength} · /merge {into, reason}"""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk, action):
        from . import items
        if action == 'edit':
            m, err = _call(items.edit_item, request.user, pk, request.data)
            return err or Response({'id': str(m.id)})
        if action == 'merge':
            moved, err = _call(items.merge_items, request.user, pk, request.data.get('into'), request.data.get('reason'))
            return err or Response({'moved': moved})
        return Response({'detail': 'Unknown action.'}, status=status.HTTP_404_NOT_FOUND)


class BatchesView(APIView):
    """Batches with stock, per location: expiry, status, cost. ?item=<id>"""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        today = timezone.localdate()
        qs = PharmacyBatch.all_batches.select_related('medicine', 'supplier').prefetch_related('balances__location')
        if request.query_params.get('item'):
            qs = qs.filter(medicine_id=request.query_params['item'])
        else:
            qs = qs.filter(available_quantity__gt=0)
        out = []
        for b in qs.order_by('expiry_date')[:1500]:
            days = (b.expiry_date - today).days
            out.append({'id': str(b.id), 'batch': b.batch_number, 'item_id': str(b.medicine_id), 'item': b.medicine.name,
                        'code': b.medicine.item_code, 'type': b.medicine.item_type, 'controlled': b.medicine.is_narcotic,
                        'expiry': _iso(b.expiry_date), 'days_to_expiry': days, 'status': b.status, 'quarantined': b.is_quarantined,
                        'total': b.available_quantity, 'cost': _money(b.cost_price), 'grn': b.grn_reference or '',
                        'supplier': b.supplier.name if b.supplier_id else None,
                        'by_location': {x.location.code: x.quantity for x in b.balances.all() if x.quantity}})
        return Response(out)


class MovementsView(APIView):
    """The stock ledger: movements newest first, with location and balance after. ?item ?location ?limit"""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        qs = PharmacyStockTransaction.all_movements.select_related('medicine', 'batch', 'location', 'performed_by')
        p = request.query_params
        if p.get('item'):
            qs = qs.filter(medicine_id=p['item'])
        if p.get('location'):
            qs = qs.filter(location__code=p['location'])
        limit = min(int(p.get('limit') or 300), 1000)
        return Response([{'id': str(m.id), 'at': m.created_at, 'type': m.transaction_type, 'type_label': m.get_transaction_type_display(),
                          'item': m.medicine.name, 'code': m.medicine.item_code, 'batch': m.batch.batch_number if m.batch_id else None,
                          'quantity': m.quantity_delta, 'location': m.location.code if m.location_id else None,
                          'location_balance_after': m.location_balance_after, 'reference_type': m.reference_type,
                          'reference_id': str(m.reference_id) if m.reference_id else None, 'notes': m.reason_or_notes or '',
                          'by': _person(m.performed_by)} for m in qs.order_by('-created_at')[:limit]])


class OpeningCountsAllView(APIView):
    """Opening-stock counts at every location; POST {count_id, approve, counted_quantity, expiry, note} to decide one."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response([{'id': str(c.id), 'item': c.item.name, 'code': c.item.item_code, 'location': c.location.code,
                          'status': c.status, 'status_label': c.get_status_display(), 'old_record': c.proposed_quantity,
                          'counted': c.counted_quantity, 'lot': c.lot, 'expiry': _iso(c.expiry_date), 'source': c.source,
                          'note': c.note, 'raised_by': _person(c.raised_by) or 'Stock move (M5)', 'raised_at': c.raised_at,
                          'decided_by': _person(c.decided_by), 'decided_at': c.decided_at}
                         for c in OpeningCount.objects.select_related('item', 'location', 'raised_by', 'decided_by')])

    def post(self, request):
        from .labstock import decide_opening_count
        d = request.data
        c, err = _call(decide_opening_count, d.get('count_id'), request.user, bool(d.get('approve')), d.get('counted_quantity'),
                       d.get('expiry') or None, d.get('note', ''))
        return err or Response({'id': str(c.id), 'status': c.status, 'counted': c.counted_quantity})


def _pr(p, paid=None):
    items = list(p.items.all())
    paid = paid or {}
    value = sum((i.requested_quantity * i.estimated_unit_cost for i in items), Decimal('0'))
    return {'id': str(p.id), 'number': p.pr_number, 'status': p.status, 'priority': p.priority,
            'department': p.department.code if p.department_id else 'PHARMACY', 'supplier': p.supplier.name if p.supplier_id else None,
            'requested_by': _person(p.requested_by), 'approved_by': _person(p.approved_by), 'created_at': p.created_at,
            'approved_at': p.approved_at, 'po_number': p.purchase_order_number, 'grn_number': p.goods_receipt_number,
            'notes': p.notes or '', 'value': _money(value), 'rejection_reason': p.rejection_reason or '',
            'supplier_id': str(p.supplier_id) if p.supplier_id else None,
            'requested_by_id': str(p.requested_by_id) if p.requested_by_id else None,
            'lines': [{'id': str(i.id), 'item_id': str(i.medicine_id), 'item': i.medicine.name, 'code': i.medicine.item_code,
                       'quantity': i.requested_quantity, 'unit_cost': _money(i.estimated_unit_cost),
                       'last_paid': paid.get(str(i.medicine_id))} for i in items]}


class PurchaseRequestsView(APIView):
    permission_classes = [IsHospitalStaff]

    def post(self, request):
        """{item_id, quantity, supplier_id, department, notes}: a draft purchase request for that department."""
        from apps.pharmacy.services import PharmacyProcurementService
        d = request.data
        try:
            qty = int(d.get('quantity') or 0)
        except (TypeError, ValueError):
            qty = 0
        if qty <= 0:
            return Response({'detail': 'Enter a quantity above zero.'}, status=status.HTTP_400_BAD_REQUEST)
        p, err = _call(PharmacyProcurementService.create_purchase_request, d.get('item_id'), qty, d.get('supplier_id') or None,
                       request.user, 'ROUTINE', d.get('notes', ''), d.get('department') or None)
        if err:
            return err
        return Response(_pr(PharmacyPurchaseRequest.objects.get(id=p.id)), status=status.HTTP_201_CREATED)

    def get(self, request):
        from .purchasing import last_paid
        qs = list(PharmacyPurchaseRequest.objects.select_related('supplier', 'requested_by', 'approved_by', 'department')
                  .prefetch_related('items__medicine').order_by('-created_at')[:300])
        paid = last_paid({i.medicine_id for p in qs for i in p.items.all()})
        return Response([_pr(p, paid) for p in qs])


class PurchaseRequestActionView(APIView):
    """POST {action: submit|approve|reject|issue_po|record_delivery, reason}: the same transitions as Pharmacy's screen."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        from apps.pharmacy.services import PharmacyProcurementService
        act = request.data.get('action')
        if act not in ('submit', 'approve', 'reject', 'issue_po', 'record_delivery'):
            return Response({'detail': 'Unknown action.'}, status=status.HTTP_400_BAD_REQUEST)
        p, err = _call(PharmacyProcurementService.transition_pr, pk, act, request.user, request.data.get('reason', ''))
        if err:
            return err
        p = PharmacyPurchaseRequest.objects.select_related('supplier', 'requested_by', 'approved_by', 'department').get(id=p.id)
        return Response(_pr(p))


class PurchaseRequestIssueView(APIView):
    """POST {supplier_id, expected_date, prices: {pr_item_id: price}, note}: the Procurement Officer turns an approved
    request into a purchase order on the terms agreed with the supplier. Only a Procurement Officer; never more than the
    approved value plus the tolerance; checked by the service."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        from apps.pharmacy.services import PharmacyProcurementService
        d = request.data
        terms = {'supplier_id': d.get('supplier_id') or None, 'expected_date': d.get('expected_date') or None,
                 'prices': d.get('prices') or {}}
        p, err = _call(PharmacyProcurementService.transition_pr, pk, 'issue_po', request.user, d.get('note', ''), terms)
        if err:
            return err
        p = PharmacyPurchaseRequest.objects.select_related('supplier', 'requested_by', 'approved_by', 'department').get(id=p.id)
        return Response(_pr(p))


class PurchaseOrderChangeView(APIView):
    """POST purchase-orders/<id>/reschedule {expected_date, reason} or /cancel {reason}: Procurement Officer only."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk, act):
        from . import purchasing as PU
        d = request.data
        if act == 'reschedule':
            _, err = _call(PU.reschedule_po, request.user, pk, d.get('expected_date'), d.get('reason', ''))
        elif act == 'cancel':
            _, err = _call(PU.cancel_po, request.user, pk, d.get('reason', ''))
        else:
            return Response({'detail': 'Unknown action.'}, status=status.HTTP_400_BAD_REQUEST)
        return err or Response({'ok': True})


class SupplierPerformanceView(APIView):
    """Every supplier with its record: open and overdue orders, on-time deliveries, lead time, spend, last prices."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from .purchasing import supplier_performance
        return Response(supplier_performance())


class PurchaseOrdersView(APIView):
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from .purchasing import po_outstanding, po_receive_location
        today = timezone.localdate()
        qs = PharmacyPurchaseOrder.objects.select_related('supplier', 'purchase_request__department', 'approved_by').prefetch_related(
            'items__medicine', 'goods_receipts').order_by('-issued_at')

        def open_info(o):  # what is still to come, and where it arrives (open orders only)
            if o.status not in ('ISSUED', 'PARTIALLY_RECEIVED'):
                return {}, None
            return po_outstanding(o), po_receive_location(o).code

        out = []
        for o in qs[:300]:
            left, where = open_info(o)
            out.append(self._po(o, today, left, where))
        return Response(out)

    @staticmethod
    def _po(o, today, left, where):
        return ({'id': str(o.id), 'number': o.po_number, 'status': o.status, 'supplier': o.supplier.name,
                          'department': o.purchase_request.department.code if o.purchase_request_id and o.purchase_request.department_id else 'PHARMACY',
                          'pr_number': o.purchase_request.pr_number if o.purchase_request_id else None,
                          'issued_by': _person(o.approved_by), 'issued_at': o.issued_at, 'expected': _iso(o.expected_delivery_date),
                          'overdue': bool(o.expected_delivery_date and o.expected_delivery_date < today and o.status in ('ISSUED', 'PARTIALLY_RECEIVED')),
                          'total': _money(o.total_order_amount), 'completed_at': o.completed_at,
                          'receipts': [g.grn_number for g in o.goods_receipts.all()],
                          'receive_location': where, 'issued_by_id': str(o.approved_by_id) if o.approved_by_id else None,
                          'notes': o.notes or '', 'supplier_id': str(o.supplier_id),
                          'lines': [{'id': str(i.id), 'item_id': str(i.medicine_id), 'item': i.medicine.name, 'code': i.medicine.item_code,
                                     'controlled': i.medicine.is_narcotic, 'cold_chain': i.medicine.is_cold_chain,
                                     'ordered': i.ordered_quantity, 'received': i.received_quantity,
                                     'outstanding': left.get(str(i.id), 0), 'price': _money(i.agreed_unit_price)} for i in o.items.all()]})


class PurchaseOrderDeliveryView(APIView):
    """POST {invoice_number, note, lines: [{po_item_id, quantity, batch_number, expiry_date}]}: record what the supplier
    delivered against an open order. It waits for inspection (nothing enters stock yet). Rights at the receiving store,
    and the order's issuer never receives it: checked by the service."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        from .purchasing import record_po_delivery
        d = request.data
        g, err = _call(record_po_delivery, request.user, pk, d.get('invoice_number', ''), d.get('lines') or [], d.get('note', ''))
        if err:
            return err
        return Response(_grn(PharmacyGoodsReceipt.objects.get(id=g.id)), status=status.HTTP_201_CREATED)


def _grn(g):
    lines = list(g.lines.all())
    return {'id': str(g.id), 'number': g.grn_number, 'status': g.status, 'supplier': g.supplier.name, 'invoice': g.invoice_number,
            'po_number': g.purchase_order.po_number if g.purchase_order_id else None,
            'pr_number': g.purchase_request.pr_number if g.purchase_request_id else None,
            'exception': g.exception_purchase.number if g.exception_purchase_id else None,
            'location': g.receive_location.code if g.receive_location_id else 'PH-STORE', 'cold_chain': g.is_cold_chain,
            'received_by': _person(g.received_by), 'received_at': g.received_at, 'posted_at': g.posted_at,
            'inspection': g.qc_checks or {},
            'controlled': any(l.medicine.is_narcotic for l in lines),
            'value': _money(sum((l.received_quantity * l.unit_cost for l in lines), Decimal('0'))),
            'lines': [{'item': l.medicine.name, 'code': l.medicine.item_code, 'batch': l.batch_number, 'expiry': _iso(l.expiry_date),
                       'quantity': l.received_quantity, 'unit_cost': _money(l.unit_cost), 'controlled': l.medicine.is_narcotic}
                      for l in lines]}


class GoodsReceiptsView(APIView):
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        qs = (PharmacyGoodsReceipt.objects.select_related('supplier', 'purchase_order', 'purchase_request', 'exception_purchase',
                                                          'receive_location', 'received_by')
              .prefetch_related('lines__medicine').order_by('-received_at'))
        return Response([_grn(g) for g in qs[:300]])


class GoodsReceiptPostView(APIView):
    """POST {checks: {quantity: true, expiry: true, …}}: inspect and post. Rights at the receiving store, maker-checker,
    controlled drugs into the vault by Pharmacy staff only: all checked by the service."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        from apps.pharmacy.services import PharmacyProcurementService
        g, err = _call(PharmacyProcurementService.post_goods_receipt, pk, request.user, request.data.get('checks') or {})
        if err:
            return err
        return Response(_grn(PharmacyGoodsReceipt.objects.get(id=g.id)))


class ReportsView(APIView):
    """Value by location, use by department (30 days), and the ledger agreement check."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from .stock import check_balances
        since = timezone.now() - timedelta(days=30)
        value = [{'location': r['location__code'], 'name': r['location__name'], 'units': r['u'], 'value': _money(r['v'])}
                 for r in StockBalance.objects.filter(quantity__gt=0).values('location__code', 'location__name')
                 .annotate(u=Sum('quantity'), v=Sum(F('quantity') * F('batch__cost_price'))).order_by('location__code')]
        out_types = ['DISPENSE_OPD', 'ISSUE_IPD', 'SALE_OTC', 'CONSUMPTION']
        use = [{'department': r['location__department__code'] or '—', 'type': r['transaction_type'], 'movements': r['n'], 'units': -(r['u'] or 0)}
               for r in PharmacyStockTransaction.all_movements.filter(created_at__gte=since, transaction_type__in=out_types)
               .values('location__department__code', 'transaction_type').annotate(n=Count('id'), u=Sum('quantity_delta'))
               .order_by('location__department__code', 'transaction_type')]
        problems = check_balances()
        return Response({'value_by_location': value, 'use_by_department_30d': use,
                         'ledger_agreement': {'ok': not problems, 'problems': problems[:100], 'balances': StockBalance.objects.count()}})


class RecordUseView(APIView):
    """POST {item_id, quantity, reason, location}: a department uses stock (reagents on the analyser, ward
    consumables): earliest-expiring usable batches first; rights at the location checked by the service."""
    permission_classes = [IsHospitalStaff]

    def post(self, request):
        from .labstock import record_use
        d = request.data
        location = str(d.get('location') or '').strip()
        if not location:   # 10 Dec 2026 (gap §30.8): never assumed to be the lab store
            return Response({'detail': 'Choose the store the stock was used from.'}, status=status.HTTP_400_BAD_REQUEST)
        moves, err = _call(record_use, request.user, d.get('item_id'), d.get('quantity'), d.get('reason', ''), location)
        return err or Response({'movements': len(moves)}, status=status.HTTP_201_CREATED)


def _count(a):
    return {'id': str(a.id), 'number': a.adjustment_number, 'status': a.status, 'location': a.location.code if a.location_id else None,
            'item': a.medicine.name, 'batch': a.batch.batch_number, 'counted': a.physical_count, 'difference': a.quantity_delta,
            'required_level': a.required_level, 'reason': a.reason, 'note': a.note or '',
            'by': _person(a.adjusted_by) if a.adjusted_by_id else None, 'approved_by': _person(a.approved_by) if a.approved_by_id else None,
            'at': a.created_at, 'code': a.medicine.item_code, 'location_name': a.location.name if a.location_id else None,
            'value': _money(abs(a.quantity_delta) * (a.batch.cost_price or 0)), 'posted_at': a.posted_at,
            'by_id': str(a.adjusted_by_id) if a.adjusted_by_id else None}


class CountsView(APIView):
    """POST {batch_id, location, counted, reason, note}: count a batch at a location (Stock Controller, Storekeeper or the
    location's staff). Within the limit it posts at once; otherwise it waits for an approver at its level."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        """Counts at a location, newest first (?location=CS); read-only."""
        from .models import PharmacyStockAdjustment
        qs = PharmacyStockAdjustment.objects.filter(location__isnull=False).select_related('location', 'medicine', 'batch', 'adjusted_by', 'approved_by')
        if request.query_params.get('location'):
            qs = qs.filter(location__code=request.query_params['location'])
        return Response([_count(a) for a in qs[:200]])

    def post(self, request):
        from .counts import raise_count
        d = request.data
        a, err = _call(raise_count, request.user, d.get('batch_id'), d.get('location'), d.get('counted', -1), d.get('reason', ''), d.get('note', ''))
        return err or Response(_count(a), status=status.HTTP_201_CREATED)


INVENTORY_AUDIT_ENTITIES = {'DepartmentBudget', 'ExceptionPurchase', 'OpeningCount', 'PharmacyPurchaseOrder', 'PharmacyGoodsReceipt',
                            'ReorderRule', 'Requisition', 'PharmacyStockAdjustment', 'StockTransfer', 'InventoryProfileAssignment',
                            'DailyStockPosting', 'ROLE_MAP', 'DEPT_COST_CENTER', 'PharmacySupplier', 'PharmacyPurchaseRequest'}


def _inventory_oversight(request):
    """The team and the audit trail: Inventory Department Admin, Inventory Manager, Stock Controller, hospital admins
    and auditors."""
    from apps.accounts.models import RoleType
    from apps.organization.access import scoped_role
    u = request.user
    ok = (u.is_superuser or u.role in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN, RoleType.INVENTORY_MANAGER, RoleType.STOCK_CONTROLLER,
                                        RoleType.AUDITOR, RoleType.INTERNAL_AUDITOR)
          or scoped_role(u, 'INVENTORY') == RoleType.DEPARTMENT_ADMIN)
    return None if ok else Response({'detail': 'Inventory leadership, stock control and auditors only.'}, status=status.HTTP_403_FORBIDDEN)


class InventoryTeamView(APIView):
    """Everyone who works inventory: the login roles, the Inventory Department Admin(s), and staff holding an Inventory
    profile; with their last sign-in and what they did in the last 30 days. Read-only (a Hospital Admin gives profiles)."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from apps.accounts.models import RoleType, User
        from apps.audit.models import AuditLog
        from apps.organization.models import StaffDepartmentAssignment
        from .models import InventoryProfileAssignment
        denied = _inventory_oversight(request)
        if denied:
            return denied
        roles = [RoleType.INVENTORY_MANAGER, RoleType.STOREKEEPER, RoleType.PROCUREMENT_OFFICER, RoleType.STOCK_CONTROLLER]
        admins = StaffDepartmentAssignment.objects.filter(department__code='INVENTORY', is_active=True).values_list('user_id', flat=True)
        profiles = {}
        for a in InventoryProfileAssignment.objects.filter(is_active=True).select_related('department'):
            profiles.setdefault(a.user_id, []).append({'id': str(a.id), 'profile': a.profile, 'label': a.get_profile_display(),
                                                       'department': a.department.code if a.department_id else None})
        users = User.objects.filter(Q(role__in=roles) | Q(id__in=list(admins)) | Q(id__in=list(profiles))).order_by('first_name')
        since = timezone.now() - timedelta(days=30)
        acts = dict(AuditLog.objects.filter(created_at__gte=since, performed_by__in=users).filter(
            Q(entity_name__in=INVENTORY_AUDIT_ENTITIES) | Q(action__startswith='STOCK_')).values('performed_by')
            .annotate(n=Count('id')).values_list('performed_by', 'n'))
        moves = dict(PharmacyStockTransaction.all_movements.filter(created_at__gte=since, performed_by__in=users)
                     .values('performed_by').annotate(n=Count('id')).values_list('performed_by', 'n'))
        out = []
        for u in users:
            label = 'Inventory Department Admin' if u.role == RoleType.DEPARTMENT_ADMIN and u.id in set(admins) else u.get_role_display()
            out.append({'id': str(u.id), 'name': _person(u), 'email': u.email, 'role': u.role, 'role_label': label, 'active': u.is_active,
                        'last_login': u.last_login, 'profiles': profiles.get(u.id, []), 'actions_30d': acts.get(u.id, 0),
                        'movements_30d': moves.get(u.id, 0)})
        return Response(out)


class InventoryAuditView(APIView):
    """The inventory audit trail, newest first (?limit, ?action): approvals, counts, transfers, orders, receipts, budgets,
    rules, profiles and postings. Read-only."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from apps.audit.models import AuditLog
        denied = _inventory_oversight(request)
        if denied:
            return denied
        qs = AuditLog.objects.filter(Q(entity_name__in=INVENTORY_AUDIT_ENTITIES) | Q(action__startswith='STOCK_')
                                     | Q(action__startswith='CONTROLLED_STOCK') | Q(action__startswith='INVENTORY_')).select_related('performed_by')
        if request.query_params.get('action'):
            qs = qs.filter(action__icontains=request.query_params['action'])
        limit = min(int(request.query_params.get('limit') or 300), 1000)
        return Response([{'id': str(a.id), 'action': a.action, 'entity': a.entity_name, 'entity_id': a.entity_id, 'by': _person(a.performed_by),
                          'at': a.created_at, 'details': a.details or {}} for a in qs.order_by('-created_at')[:limit]])


class StockControlView(APIView):
    """Every shelf balance with its value class, last count, last movement and count due date, plus the ledger check."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from .counts import stock_control
        return Response(stock_control())


class CountDecisionView(APIView):
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        from .counts import decide_count
        a, err = _call(decide_count, pk, request.user, bool(request.data.get('approve')), request.data.get('note', ''))
        return err or Response(_count(a))


def _accounts_link_viewer(request):
    from .posting_config import can_view
    if not can_view(request.user):
        return Response({'detail': 'Stock postings are visible to Accounts, auditors and the Inventory Manager.'},
                        status=status.HTTP_403_FORBIDDEN)
    return None


class AccountsLinkView(APIView):
    """Phase 5: the stock-to-accounts link for Accounts. The switches (read-only here: no screen switches them on), every
    posting role's mapping with its category, compatible account types, status and problems, department cost centres,
    the open decisions, recent daily postings (blocked ones with their reason), and the change history. Posting and
    reversal stay off-screen: they run from the server command, only on approval."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from apps.accounting.models import ChartOfAccount, CostCenter
        from . import posting_config as C
        from .models import DailyStockPosting, DepartmentCostCenterMap, InventoryPostingMap, PostingConfigChange, PostingRole
        from .postings import readiness, reconcile
        denied = _accounts_link_viewer(request)
        if denied:
            return denied
        issues = C.validate_config()
        maps = {m.role: m for m in InventoryPostingMap.objects.select_related('account', 'cost_center', 'set_by', 'approved_by')}

        def acc(a):
            return {'id': str(a.id), 'code': a.code, 'name': a.name, 'type': a.type, 'active': a.active, 'test': C.is_test(a)} if a else None

        def cc(c):
            return {'id': str(c.id), 'code': c.code, 'name': c.name, 'active': c.active} if c else None

        roles = []
        for r in PostingRole.values:
            m = maps.get(r)
            cat, types, why = C.ROLE_SPEC[r]
            mine = [i for i in issues if i['kind'] == 'ROLE_MAP' and r in i['key'].split(',')]
            roles.append({'role': r, 'label': PostingRole(r).label, 'category': cat, 'categoryLabel': C.CATEGORY_LABELS[cat],
                          'allowedTypes': sorted(types), 'purpose': why, 'postedByRules': r in C.POSTED_ROLES,
                          'account': acc(m.account if m else None), 'costCenter': cc(m.cost_center if m else None),
                          'approval': m.approval_status if m else 'PENDING_APPROVAL',
                          'setBy': _person(m.set_by) if m else None, 'setAt': m.set_at.isoformat() if m and m.set_by_id else None,
                          'approvedBy': _person(m.approved_by) if m else None,
                          'status': 'ERROR' if any(i['severity'] == 'error' for i in mine) else ('PENDING' if mine else 'READY'),
                          'issues': [i['message'] for i in mine]})
        dept_maps = {d.department_id: d for d in DepartmentCostCenterMap.objects.select_related('cost_center', 'set_by', 'approved_by')}
        departments = []
        for dept in C.consuming_departments():
            d = dept_maps.get(dept.id)
            mine = [i for i in issues if i['kind'] == 'DEPT_COST_CENTER' and i['key'] == dept.code]
            departments.append({'id': str(dept.id), 'code': dept.code, 'name': dept.name, 'costCenter': cc(d.cost_center if d else None),
                                'approval': d.approval_status if d else 'PENDING_APPROVAL', 'setBy': _person(d.set_by) if d else None,
                                'approvedBy': _person(d.approved_by) if d else None,
                                'status': 'ERROR' if any(i['severity'] == 'error' for i in mine) else ('PENDING' if mine else 'READY'),
                                'issues': [i['message'] for i in mine]})
        rd = readiness()
        return Response({
            'switches': {'postingsEnabled': rd['postings_enabled'], 'productionApproved': rd['production_approved']},
            'canConfigure': C.can_configure(request.user), 'canApprove': C.can_approve(request.user),
            'roles': roles, 'departments': departments, 'issues': issues,
            'decisions': [{'id': k, 'label': v, 'status': 'PENDING_APPROVAL'} for k, v in C.DECISIONS],
            'accounts': [acc(a) for a in ChartOfAccount.objects.filter(active=True, is_postable=True).order_by('code')],
            'costCenters': [cc(c) for c in CostCenter.objects.filter(active=True).order_by('code')],
            'reconciliation': reconcile(timezone.localdate()),
            'postings': [{'id': str(p.id), 'day': str(p.day), 'status': p.status, 'debit': str(p.total_debit), 'credit': str(p.total_credit),
                          'test': p.is_test, 'journal': p.journal.reference_no if p.journal_id else None, 'error': p.error,
                          'reversal': p.reversal_journal.reference_no if p.reversal_journal_id else None,
                          'reversalReason': p.reversal_reason, 'runBy': _person(p.run_by), 'runAt': p.run_at.isoformat()}
                         for p in DailyStockPosting.objects.select_related('journal', 'reversal_journal', 'run_by')[:60]],
            'history': [{'id': str(h.id), 'kind': h.kind, 'key': h.key, 'action': h.action, 'previous': h.previous, 'new': h.new,
                         'reason': h.reason, 'by': _person(h.changed_by), 'at': h.changed_at.isoformat()}
                        for h in PostingConfigChange.objects.select_related('changed_by')[:200]],
        })


class AccountsLinkMappingView(APIView):
    """POST {role, accountId|null, costCenterId?, reason}: Accounts Manager and above."""
    permission_classes = [IsHospitalStaff]

    def post(self, request):
        from .posting_config import set_role_mapping
        d = request.data
        _, err = _call(set_role_mapping, request.user, d.get('role'), d.get('accountId') or None, d.get('costCenterId') or None,
                       d.get('reason', ''))
        return err or Response({'ok': True})


class AccountsLinkCostCentreView(APIView):
    """POST {departmentId, costCenterId|null, reason}: Accounts Manager and above."""
    permission_classes = [IsHospitalStaff]

    def post(self, request):
        from .posting_config import set_department_cost_center
        d = request.data
        _, err = _call(set_department_cost_center, request.user, d.get('departmentId'), d.get('costCenterId') or None, d.get('reason', ''))
        return err or Response({'ok': True})


class AccountsLinkApproveView(APIView):
    """POST {kind: ROLE_MAP|DEPT_COST_CENTER, key, reason}: Finance Controller and above, not the setter."""
    permission_classes = [IsHospitalStaff]

    def post(self, request):
        from .posting_config import approve
        d = request.data
        _, err = _call(approve, request.user, d.get('kind'), d.get('key'), d.get('reason', ''))
        return err or Response({'ok': True})


class AccountsLinkReconciliationView(APIView):
    """GET ?from=YYYY-MM-DD&to=YYYY-MM-DD (default: this month to date). Read-only."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from .postings import reconciliation_report
        denied = _accounts_link_viewer(request)
        if denied:
            return denied
        today = timezone.localdate()
        report, err = _call(reconciliation_report, request.query_params.get('from') or str(today.replace(day=1)),
                            request.query_params.get('to') or str(today))
        return err or Response(report)
