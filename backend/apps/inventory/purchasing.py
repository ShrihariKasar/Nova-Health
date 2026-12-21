"""Central purchasing, budgets, emergency purchases and the approval timer (central inventory plan phase 2b, §6.3, §11).

- Only a Procurement Officer turns an approved purchase request into a purchase order; whoever issued the order never
  receives its goods (maker-checker).
- Where a department has a budget for the month, a request over what is left needs the next approval level.
- An emergency purchase is bought first and approved after the event, within a time limit; it still has a goods
  receipt with inspection, and stays on the review list until approved.
- Approvals waiting past their level's time limit move up one level (the AC6 approach); at the top they are flagged.
"""
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import F, Sum
from django.utils import timezone

from apps.organization.numbering import next_doc

from . import stock
from .access import active_profiles, check_location_access
from .models import (DepartmentBudget, ExceptionPurchase, ExceptionPurchaseLine, ExceptionStatus, InventoryProfile,
                     LocationType, PharmacyMedicine, PharmacySupplier, Requisition, RequisitionStatus)
from .requisitions import LEVEL_LABEL, LEVELS, _audit, _loc, _setting, held_level, required_level

COMMITTED_REQ = [RequisitionStatus.APPROVED, RequisitionStatus.SENT, RequisitionStatus.RECEIVED, RequisitionStatus.RECEIVED_SHORT]
COMMITTED_PR = ['Approved', 'PO issued', 'Receiving', 'Closed']


# ---------------------------------------------------------------- procurement

def is_procurement(user):
    """A Procurement Officer: the login role, or the Procurement profile a Hospital Admin gave to other staff."""
    from apps.accounts.models import RoleType
    if getattr(user, 'role', None) == RoleType.PROCUREMENT_OFFICER and getattr(user, 'is_active', False):
        return True
    return InventoryProfile.PROCUREMENT in {p for p, _ in active_profiles(user)}


def check_department_purchase_approver(user, maker_id, department_code):
    """Who approves a non-Pharmacy department's purchase request: that department's own admin, the Inventory Department
    Admin (central purchasing governance), or a Hospital Admin; never the person who raised it."""
    from apps.accounts.models import RoleType
    from apps.organization.access import scoped_role
    stock._user(user)
    ok = (getattr(user, 'is_superuser', False) or getattr(user, 'role', '') in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN)
          or scoped_role(user, department_code) == RoleType.DEPARTMENT_ADMIN or scoped_role(user, 'INVENTORY') == RoleType.DEPARTMENT_ADMIN)
    if not ok:
        raise PermissionError(f'Only the {department_code} admin, the Inventory Department Admin or a Hospital Admin approves this request.')
    if maker_id and user.id == maker_id:
        raise PermissionError('You raised this request, so someone else must approve it.')


# provisional (plan §19): an order may cost at most this much more than the request that was approved, before it must
# go back for approval at its new value
PO_PRICE_TOLERANCE = Decimal('0.10')  # default only: the live value is the setting 'po_price_tolerance' (phase 5 limit register)


def po_price_tolerance():
    from .requisitions import _setting
    return Decimal(str(_setting('po_price_tolerance', PO_PRICE_TOLERANCE)))


def po_terms(pr, terms):
    """The buyer's terms for the order raised from approved request `pr`: (supplier, expected date, {pr_item_id: price}).
    terms: {supplier_id, expected_date, prices: {pr_item_id: unit price}} — anything left out keeps the request's own
    supplier, no promised date and the approved estimate. Refuses a closed supplier, a date in the past, a
    negative price, and an order costing more than the approved value plus the tolerance."""
    from datetime import date
    items = list(pr.items.select_related('medicine'))
    terms = terms or {}
    supplier = pr.supplier
    if terms.get('supplier_id'):
        supplier = PharmacySupplier.objects.filter(id=terms['supplier_id']).first()
        if not supplier:
            raise ValueError('That supplier does not exist.')
    if not supplier:
        raise ValueError('Choose the supplier for this order.')
    if not supplier.is_active or (supplier.status or '').lower() not in ('active', ''):
        raise ValueError(f'{supplier.name} is not an active supplier.')
    today = timezone.localdate()
    if terms.get('expected_date'):
        try:
            expected = date.fromisoformat(str(terms['expected_date']))
        except ValueError:
            raise ValueError('Enter the delivery date the supplier promised.')
        if expected < today:
            raise ValueError('The promised delivery date is in the past.')
    else:
        expected = None   # 10 Dec 2026 (gap §30.8 I2): no promise was given, so none is recorded
    given = {str(k): v for k, v in (terms.get('prices') or {}).items()}
    prices = {}
    for it in items:
        raw = given.get(str(it.id), it.estimated_unit_cost)
        try:
            price = Decimal(str(raw)).quantize(Decimal('0.01'))
        except Exception:
            raise ValueError(f'{it.medicine.name}: enter the agreed unit price.')
        if price < 0:
            raise ValueError(f'{it.medicine.name}: the price cannot be negative.')
        prices[str(it.id)] = price
    approved = sum((it.requested_quantity * it.estimated_unit_cost for it in items), Decimal('0'))
    total = sum((it.requested_quantity * prices[str(it.id)] for it in items), Decimal('0'))
    tol = po_price_tolerance()
    if total > approved * (1 + tol):
        raise ValueError(f'The order (₹{total}) is more than {int(tol * 100)}% above the approved value '
                         f'(₹{approved}): send the request back for approval at the new price.')
    return supplier, expected, prices


def _open_po(user, po_id):
    from .models import PharmacyPurchaseOrder, POStatus
    stock._user(user)
    if not is_procurement(user):
        raise PermissionError('Only a Procurement Officer changes a purchase order.')
    po = PharmacyPurchaseOrder.objects.select_for_update().select_related('purchase_request').get(id=po_id)
    if po.status not in (POStatus.ISSUED, POStatus.PARTIALLY_RECEIVED):
        raise ValueError(f'{po.po_number} is {po.get_status_display().lower()}.')
    return po


@transaction.atomic
def reschedule_po(user, po_id, new_date, reason):
    """The supplier promised a new delivery date: record it, with why (supplier follow-up)."""
    from datetime import date
    po = _open_po(user, po_id)
    if len((reason or '').strip()) < 5:
        raise ValueError('Say why the date moved (at least 5 characters), e.g. what the supplier said.')
    try:
        d = date.fromisoformat(str(new_date))
    except ValueError:
        raise ValueError('Enter the new delivery date.')
    if d < timezone.localdate():
        raise ValueError('The new delivery date is in the past.')
    old = po.expected_delivery_date
    po.expected_delivery_date = d
    po.notes = ((po.notes or '') + f"\n{timezone.now():%d %b %Y}: due {old} → {d} ({reason.strip()})").strip()[:2000]
    po.save(update_fields=['expected_delivery_date', 'notes'])
    _audit('PO_RESCHEDULED', 'PharmacyPurchaseOrder', po.id, user, po=po.po_number, old=str(old), new=str(d), reason=reason.strip())
    return po


@transaction.atomic
def cancel_po(user, po_id, reason):
    """Cancel an order nothing has arrived against (supplier can't supply). Its request goes back to Approved, so it
    can be ordered again, e.g. from another supplier."""
    from .models import GoodsReceiptStatus, PharmacyGoodsReceipt, POStatus, PRStatus
    po = _open_po(user, po_id)
    if len((reason or '').strip()) < 5:
        raise ValueError('Give the reason for cancelling (at least 5 characters).')
    if PharmacyGoodsReceipt.objects.filter(purchase_order=po).exclude(status=GoodsReceiptStatus.REJECTED).exists():
        raise ValueError(f'Goods have already been received against {po.po_number}; it cannot be cancelled.')
    po.status = POStatus.CANCELLED
    po.notes = ((po.notes or '') + f"\n{timezone.now():%d %b %Y}: cancelled ({reason.strip()})").strip()[:2000]
    po.save(update_fields=['status', 'notes'])
    pr = po.purchase_request
    if pr and pr.status == PRStatus.PO_ISSUED:
        pr.status, pr.purchase_order_number, pr.workflow_stage = PRStatus.APPROVED, None, 4
        pr.save(update_fields=['status', 'purchase_order_number', 'workflow_stage'])
    _audit('PO_CANCELLED', 'PharmacyPurchaseOrder', po.id, user, po=po.po_number, reason=reason.strip())
    return po


def supplier_performance():
    """Every supplier with how it has actually performed: orders open and overdue, deliveries on time against the
    promised date, days from order to delivery, 90-day spend, and the last price paid per item. From the documents only."""
    from .models import GoodsReceiptStatus, PharmacyGoodsReceipt, PharmacyGoodsReceiptItem, PharmacyPurchaseOrder, POStatus
    today = timezone.localdate()
    since = timezone.now() - timedelta(days=90)
    out = []
    for s in PharmacySupplier.objects.select_related('accounts_vendor').order_by('name'):
        pos = list(PharmacyPurchaseOrder.objects.filter(supplier=s))
        open_ = [p for p in pos if p.status in (POStatus.ISSUED, POStatus.PARTIALLY_RECEIVED)]
        grns = list(PharmacyGoodsReceipt.objects.filter(supplier=s, status=GoodsReceiptStatus.POSTED, purchase_order__isnull=False)
                    .select_related('purchase_order'))
        timed = [g for g in grns if g.purchase_order.expected_delivery_date]
        on_time = sum(1 for g in timed if timezone.localtime(g.received_at).date() <= g.purchase_order.expected_delivery_date)
        days = [(timezone.localtime(g.received_at).date() - timezone.localtime(g.purchase_order.issued_at).date()).days for g in grns]
        spend = PharmacyGoodsReceiptItem.objects.filter(goods_receipt__supplier=s, goods_receipt__status=GoodsReceiptStatus.POSTED,
                                                        goods_receipt__posted_at__gte=since).aggregate(v=Sum(F('received_quantity') * F('unit_cost')))['v']
        last = {}
        for ln in (PharmacyGoodsReceiptItem.objects.filter(goods_receipt__supplier=s, goods_receipt__status=GoodsReceiptStatus.POSTED)
                   .select_related('medicine', 'goods_receipt').order_by('-goods_receipt__posted_at')[:200]):
            last.setdefault(ln.medicine_id, {'item': ln.medicine.name, 'code': ln.medicine.item_code, 'price': str(ln.unit_cost),
                                             'at': ln.goods_receipt.posted_at})
        out.append({
            'id': str(s.id), 'code': s.supplier_code, 'name': s.name, 'category': s.category, 'contact': s.contact_person or '',
            'phone': s.phone or '', 'email': s.email or '', 'status': s.status, 'active': s.is_active,
            'lead_days': s.lead_time_days, 'terms_days': s.payment_terms_days, 'vendor': s.accounts_vendor_id is not None,
            'orders_open': len(open_), 'orders_overdue': sum(1 for p in open_ if p.expected_delivery_date and p.expected_delivery_date < today),
            'orders_total': len(pos), 'deliveries': len(grns), 'on_time_pct': round(100 * on_time / len(timed)) if timed else None,
            'avg_days': round(sum(days) / len(days), 1) if days else None, 'spend_90d': str(Decimal(spend or 0).quantize(Decimal('0.01'))),
            'last_prices': list(last.values())[:20],
        })
    return out


def last_paid(item_ids):
    """{item_id: {price, supplier, at}}: the latest price actually paid for each item (posted receipts)."""
    from .models import GoodsReceiptStatus, PharmacyGoodsReceiptItem
    out = {}
    for ln in (PharmacyGoodsReceiptItem.objects.filter(medicine_id__in=item_ids, goods_receipt__status=GoodsReceiptStatus.POSTED)
               .select_related('goods_receipt__supplier').order_by('-goods_receipt__posted_at')):
        out.setdefault(str(ln.medicine_id), {'price': str(ln.unit_cost), 'supplier': ln.goods_receipt.supplier.name,
                                             'at': ln.goods_receipt.posted_at})
    return out


def check_po_issuer(user):
    stock._user(user)
    if not is_procurement(user):
        raise PermissionError('Only a Procurement Officer issues purchase orders (central purchasing). Departments raise '
                              'requisitions or purchase requests.')


def check_receiver(grn, user):
    """Maker-checker: the person who issued the order (or made the emergency purchase) never receives its goods."""
    po = grn.purchase_order
    if po and po.approved_by_id == user.id:
        raise PermissionError(f'You issued {po.po_number}, so someone else must receive its goods.')
    exc = grn.exception_purchase
    if exc and exc.raised_by_id == user.id:
        raise PermissionError(f'You made emergency purchase {exc.number}, so someone else must receive and inspect it.')


def check_inspection(qc_checks):
    """Plan §8 (receive): the inspection is recorded, and nothing in it failed."""
    if not isinstance(qc_checks, dict) or not qc_checks:
        raise ValueError('Record the inspection (quantity, expiry, packaging, cold chain…) before posting the receipt.')
    failed = [k for k, v in qc_checks.items() if v is False]
    if failed:
        raise ValueError(f'Inspection failed ({", ".join(failed)}): quarantine or return the delivery instead of posting it.')


# ---------------------------------------------------------------- budgets

def period_of(dt=None):
    return timezone.localtime(dt or timezone.now()).strftime('%Y-%m')


def committed(department_code, period=None):
    """What the department has committed this month: approved requisitions to it, approved purchase requests (Pharmacy)
    and emergency purchases into its locations (not rejected)."""
    from .models import PharmacyPurchaseRequestItem
    period = period or period_of()
    y, m = map(int, period.split('-'))
    req = (Requisition.objects.filter(to_location__department__code=department_code, status__in=COMMITTED_REQ,
                                      decided_at__year=y, decided_at__month=m).aggregate(v=Sum('estimated_value'))['v'] or 0)
    from django.db.models import Q
    dept_q = Q(purchase_request__department__code=department_code) | (
        Q(purchase_request__department__isnull=True) if department_code == 'PHARMACY' else Q(pk__in=[]))
    pr = (PharmacyPurchaseRequestItem.objects.filter(dept_q, purchase_request__status__in=COMMITTED_PR,
                                                     purchase_request__approved_at__year=y, purchase_request__approved_at__month=m)
          .aggregate(v=Sum(F('requested_quantity') * F('estimated_unit_cost')))['v'] or 0)
    exc = (ExceptionPurchase.objects.filter(location__department__code=department_code, raised_at__year=y, raised_at__month=m)
           .exclude(status=ExceptionStatus.REJECTED).aggregate(v=Sum('value'))['v'] or 0)
    return Decimal(req) + Decimal(pr) + Decimal(exc)


def budget_level(value, department_code, document, level_value=None):
    """The approval level for `value` (or `level_value`, e.g. with split requests added), raised one level when the
    department's budget for the month would be exceeded. Returns (level, note)."""
    level = required_level(level_value if level_value is not None else value, document)
    b = DepartmentBudget.objects.filter(department__code=department_code, period=period_of()).first()
    if not b:
        return level, ''
    left = b.amount - committed(department_code)
    if Decimal(value) <= left:
        return level, ''
    up = LEVELS[min(LEVELS.index(level) + 1, len(LEVELS) - 1)]
    return up, (f'over the {department_code} budget for {b.period} (₹{max(left, 0)} left of ₹{b.amount}): '
                f'needs the {LEVEL_LABEL[up]}')


def _check_budget_setter(user):
    from apps.accounts.models import RoleType
    from apps.organization.access import scoped_role
    if not (getattr(user, 'role', '') in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN) or user.is_superuser
            or InventoryProfile.DEPARTMENT_ADMIN in {p for p, _ in active_profiles(user)}
            or scoped_role(user, 'INVENTORY') == RoleType.DEPARTMENT_ADMIN):
        raise PermissionError('Only a Hospital Admin or the Inventory Department Admin sets department budgets.')


@transaction.atomic
def set_budget(user, department_code, period, amount, reason):
    from apps.organization.models import Department
    stock._user(user)
    _check_budget_setter(user)
    if len((reason or '').strip()) < 5:
        raise ValueError('Give the reason (at least 5 characters).')
    amt = Decimal(str(amount))
    if amt < 0:
        raise ValueError('A budget cannot be negative.')
    y, m = (int(x) for x in str(period).split('-'))
    if not 1 <= m <= 12:
        raise ValueError('The period is a month: YYYY-MM.')
    dept = Department.objects.get(code=department_code, is_active=True)
    old = DepartmentBudget.objects.filter(department=dept, period=f'{y:04d}-{m:02d}').first()
    b, _ = DepartmentBudget.objects.update_or_create(department=dept, period=f'{y:04d}-{m:02d}', defaults={
        'amount': amt, 'set_by': user, 'reason': reason.strip()[:255]})
    _audit('DEPARTMENT_BUDGET_SET', 'DepartmentBudget', b.id, user, department=department_code, period=b.period,
           amount=str(amt), was=str(old.amount) if old else None, reason=reason.strip())
    return b


# ---------------------------------------------------------------- the approval timer (AC6 approach)

def escalation_due(level, start=None):
    hours = (_setting('escalation_hours', {}) or {}).get(level, 24)
    return (start or timezone.now()) + timedelta(hours=float(hours))


def escalate_overdue(now=None):
    """Move every overdue open approval (requisitions, emergency purchases) up one level. At the top it is flagged
    once and stays. Safe to run any number of times. Returns what it did."""
    from apps.accounting.approval_sla import system_user
    now = now or timezone.now()
    actor, done = system_user(), []
    for model, open_status, label in ((Requisition, RequisitionStatus.SUBMITTED, 'requisition_number'),
                                      (ExceptionPurchase, ExceptionStatus.AWAITING_APPROVAL, 'number')):
        for obj_id in model.objects.filter(status=open_status, due_at__lte=now).values_list('id', flat=True):
            with transaction.atomic():
                obj = model.objects.select_for_update().get(id=obj_id)
                if obj.status != open_status or not obj.due_at or obj.due_at > now:
                    continue  # decided or moved meanwhile
                i = LEVELS.index(obj.required_level)
                top = i == len(LEVELS) - 1
                was = obj.required_level
                if not top:
                    obj.required_level = LEVELS[i + 1]
                obj.escalations += 1
                obj.due_at = None if top else escalation_due(obj.required_level, now)
                obj.save(update_fields=['required_level', 'escalations', 'due_at'])
                note = (f'waiting past the {LEVEL_LABEL[was]} time limit: '
                        + ('flagged at the top of the chain' if top else f'moved up to the {LEVEL_LABEL[obj.required_level]}'))
                _audit('INVENTORY_APPROVAL_ESCALATED', model.__name__, obj.id, actor, number=getattr(obj, label),
                       frm=was, to=obj.required_level, note=note)
                done.append((getattr(obj, label), was, obj.required_level))
    return done


# ---------------------------------------------------------------- emergency (exception) purchases

@transaction.atomic
def raise_exception_purchase(user, location_code, supplier_id, invoice_number, lines, reason):
    """Bought in an emergency, without a purchase order. Creates the record and its goods receipt (waiting for
    inspection at the receiving store); approval follows after the event."""
    from .models import GoodsReceiptStatus, PharmacyGoodsReceipt, PharmacyGoodsReceiptItem
    from datetime import date
    stock._user(user)
    loc = _loc(location_code)
    if loc.location_type == LocationType.TRANSIT:
        raise ValueError('Choose the store that receives the goods.')
    check_location_access(user, loc)
    if len((reason or '').strip()) < 10:
        raise ValueError('Say what the emergency was (at least 10 characters).')
    if len((invoice_number or '').strip()) < 3:
        raise ValueError("Enter the supplier's invoice number.")
    supplier = PharmacySupplier.objects.get(id=supplier_id)
    if not lines:
        raise ValueError('Add at least one item.')
    rows = []
    for ln in lines:
        item = PharmacyMedicine.all_items.get(id=ln['item_id'])
        qty, cost = int(ln['quantity']), Decimal(str(ln['unit_cost']))
        if qty <= 0 or cost < 0:
            raise ValueError(f'{item.name}: enter a quantity above zero and the unit cost paid.')
        exp = ln['expiry_date'] if isinstance(ln['expiry_date'], date) else date.fromisoformat(str(ln['expiry_date']))
        if not (ln.get('batch_number') or '').strip():
            raise ValueError(f'{item.name}: enter the batch number.')
        rows.append((item, qty, cost, ln['batch_number'].strip(), exp))
    value = sum((q * c for _, q, c, _, _ in rows), Decimal('0'))
    level, note = budget_level(value, loc.department.code, 'exception_purchase')
    now = timezone.localtime()
    exc = ExceptionPurchase.objects.create(
        number=next_doc(ExceptionPurchase, 'number', f"EXP-{now.strftime('%y%m')}-", 4), location=loc, supplier=supplier,
        invoice_number=invoice_number.strip()[:100], reason=reason.strip()[:255], value=value, required_level=level,
        level_note=note, raised_by=user, approve_by=now + timedelta(hours=float(_setting('exception_approval_hours', 24))),
        due_at=escalation_due(level, now))
    ExceptionPurchaseLine.objects.bulk_create([ExceptionPurchaseLine(exception=exc, item=i, quantity=q, unit_cost=c,
                                                                     batch_number=b, expiry_date=e) for i, q, c, b, e in rows])
    grn = PharmacyGoodsReceipt.objects.create(
        grn_number=next_doc(PharmacyGoodsReceipt, 'grn_number', f"GRN-{now.strftime('%y%m')}-", 3), supplier=supplier,
        invoice_number=invoice_number.strip()[:100], status=GoodsReceiptStatus.PENDING_QC, received_by=user,
        receive_location=loc, exception_purchase=exc, notes=f'Emergency purchase {exc.number}: {reason.strip()}'[:500],
        is_cold_chain=any(i.is_cold_chain for i, *_ in rows))
    for i, q, c, b, e in rows:
        PharmacyGoodsReceiptItem.objects.create(goods_receipt=grn, medicine=i, batch_number=b, expiry_date=e,
                                                received_quantity=q, unit_cost=c)
    _audit('EXCEPTION_PURCHASE_RAISED', 'ExceptionPurchase', exc.id, user, number=exc.number, value=str(value), level=level,
           location=loc.code, grn=grn.grn_number, reason=reason.strip(), budget=note)
    return exc


def _decidable_exception(exc_id, user):
    exc = ExceptionPurchase.objects.select_for_update().select_related('location__department').get(id=exc_id)
    if exc.status != ExceptionStatus.AWAITING_APPROVAL:
        raise ValueError(f'{exc.number} is already {exc.get_status_display().lower()}.')
    if exc.raised_by_id == user.id:
        raise PermissionError('You made this purchase, so someone else must approve it.')
    if held_level(user, exc.location.department.code) < LEVELS.index(exc.required_level):
        raise PermissionError(f'{exc.number} (₹{exc.value}) needs the {LEVEL_LABEL[exc.required_level]} or above.')
    return exc


@transaction.atomic
def decide_exception_purchase(exc_id, user, approve, note=''):
    stock._user(user)
    if not approve and len((note or '').strip()) < 5:
        raise ValueError('Give the reason (at least 5 characters).')
    exc = _decidable_exception(exc_id, user)
    now = timezone.localtime()
    exc.status = ExceptionStatus.APPROVED if approve else ExceptionStatus.REJECTED
    exc.decided_by, exc.decided_at, exc.decision_note = user, now, (note or '').strip()[:255]
    exc.approved_late = bool(approve and now > exc.approve_by)
    exc.due_at = None
    exc.save(update_fields=['status', 'decided_by', 'decided_at', 'decision_note', 'approved_late', 'due_at'])
    _audit('EXCEPTION_PURCHASE_APPROVED' if approve else 'EXCEPTION_PURCHASE_REJECTED', 'ExceptionPurchase', exc.id, user,
           number=exc.number, late=exc.approved_late, note=note)
    return exc


# ---------------------------------------------------------------- deliveries against a purchase order (the storekeeper)

def po_outstanding(po):
    """{po_item_id: units still to come}: ordered, less every delivery already recorded against the order (rejected
    receipts don't count)."""
    from .models import GoodsReceiptStatus, PharmacyGoodsReceiptItem
    got = dict(PharmacyGoodsReceiptItem.objects.filter(goods_receipt__purchase_order=po)
               .exclude(goods_receipt__status=GoodsReceiptStatus.REJECTED)
               .values('medicine').annotate(q=Sum('received_quantity')).values_list('medicine', 'q'))
    return {str(i.id): max(i.ordered_quantity - (got.get(i.medicine_id) or 0), 0) for i in po.items.all()}


def po_receive_location(po):
    """Where an order's goods arrive: the ordering department's store (the Central Store for Inventory's own orders);
    Pharmacy's orders at the Pharmacy Store."""
    from apps.pharmacy.services import _department_store
    pr = po.purchase_request
    return (_department_store(pr.department) if pr and pr.department_id else None) or _loc('PH-STORE')


@transaction.atomic
def record_po_delivery(user, po_id, invoice_number, lines, note=''):
    """The storekeeper records what the supplier actually delivered against an issued order: per order line the
    quantity, the batch number and the expiry printed on the pack. It becomes a goods receipt waiting for inspection
    (nothing enters stock until it is inspected and posted). Partial deliveries are allowed; never more than ordered.
    lines: [{po_item_id, quantity, batch_number, expiry_date}]"""
    from datetime import date

    from .models import GoodsReceiptStatus, PharmacyGoodsReceipt, PharmacyGoodsReceiptItem, PharmacyPurchaseOrder, POStatus
    stock._user(user)
    po = (PharmacyPurchaseOrder.objects.select_for_update().select_related('supplier', 'purchase_request__department')
          .get(id=po_id))
    if po.status not in (POStatus.ISSUED, POStatus.PARTIALLY_RECEIVED):
        raise ValueError(f'{po.po_number} is {po.get_status_display().lower()}; deliveries are recorded only against an open order.')
    if po.approved_by_id == user.id:
        raise PermissionError(f'You issued {po.po_number}, so someone else must receive its goods.')
    loc = po_receive_location(po)
    check_location_access(user, loc)
    if len((invoice_number or '').strip()) < 3:
        raise ValueError("Enter the supplier's invoice or delivery-note number.")
    items = {str(i.id): i for i in po.items.select_related('medicine')}
    left = po_outstanding(po)
    today = timezone.localdate()
    rows = []
    for ln in lines or []:
        qty = int(ln.get('quantity') or 0)
        if qty <= 0:
            continue
        it = items.get(str(ln.get('po_item_id')))
        if not it:
            raise ValueError('A delivered line is not on this order.')
        if qty > left[str(it.id)]:
            raise ValueError(f'{it.medicine.name}: {qty} delivered, but only {left[str(it.id)]} still on order.')
        batch = (ln.get('batch_number') or '').strip()
        if not batch:
            raise ValueError(f'{it.medicine.name}: enter the batch number printed on the pack.')
        try:
            exp = ln['expiry_date'] if isinstance(ln.get('expiry_date'), date) else date.fromisoformat(str(ln.get('expiry_date')))
        except (TypeError, ValueError):
            raise ValueError(f'{it.medicine.name}: enter the expiry date printed on the pack.')
        if exp <= today:
            raise ValueError(f'{it.medicine.name}: batch {batch} is already expired; refuse it at the door.')
        rows.append((it, qty, batch, exp))
    if not rows:
        raise ValueError('Enter the quantity delivered for at least one line.')
    if any(r[0].medicine.is_narcotic for r in rows):
        loc = _loc('PH-VAULT')   # controlled drugs are received into the vault, only by Pharmacy staff (plan §12)
        check_location_access(user, loc)
    now = timezone.localtime()
    grn = PharmacyGoodsReceipt.objects.create(
        grn_number=next_doc(PharmacyGoodsReceipt, 'grn_number', f"GRN-{now.strftime('%y%m')}-", 3), supplier=po.supplier,
        purchase_order=po, purchase_request=po.purchase_request, invoice_number=invoice_number.strip()[:100],
        status=GoodsReceiptStatus.PENDING_QC, received_by=user, receive_location=loc,
        is_cold_chain=any(r[0].medicine.is_cold_chain for r in rows),
        notes=(f'Delivery against {po.po_number}' + (f': {note.strip()}' if (note or '').strip() else ''))[:500])
    for it, qty, batch, exp in rows:
        PharmacyGoodsReceiptItem.objects.create(goods_receipt=grn, medicine=it.medicine, batch_number=batch, expiry_date=exp,
                                                received_quantity=qty, unit_cost=it.agreed_unit_price)
    _audit('PO_DELIVERY_RECORDED', 'PharmacyGoodsReceipt', grn.id, user, grn=grn.grn_number, po=po.po_number,
           location=loc.code, lines=[[it.medicine.item_code, q, b, str(e)] for it, q, b, e in rows])
    return grn


def settle_po_after_receipt(po):
    """After a receipt is posted: each order line's received quantity from the posted receipts; the order is
    completed only when every line is fully received, otherwise partially received."""
    from .models import GoodsReceiptStatus, PharmacyGoodsReceiptItem, POStatus
    got = dict(PharmacyGoodsReceiptItem.objects.filter(goods_receipt__purchase_order=po, goods_receipt__status=GoodsReceiptStatus.POSTED)
               .values('medicine').annotate(q=Sum('received_quantity')).values_list('medicine', 'q'))
    full = True
    for it in po.items.all():
        it.received_quantity = got.get(it.medicine_id) or 0
        it.save(update_fields=['received_quantity'])
        full = full and it.received_quantity >= it.ordered_quantity
    po.status = POStatus.COMPLETED if full else POStatus.PARTIALLY_RECEIVED
    po.completed_at = timezone.now() if full else None
    po.save(update_fields=['status', 'completed_at'])
    return po


def review_list(now=None):
    """Emergency purchases for review: everything not yet approved (overdue ones first), and rejected ones (the goods
    were already bought: someone must decide what happens to them)."""
    now = now or timezone.now()
    out = []
    for e in ExceptionPurchase.objects.exclude(status=ExceptionStatus.APPROVED).select_related('location', 'raised_by', 'supplier'):
        out.append({'id': str(e.id), 'number': e.number, 'status': e.status, 'status_label': e.get_status_display(),
                    'location': e.location.code, 'supplier': e.supplier.name, 'value': str(e.value),
                    'required_level': e.required_level, 'required_level_label': LEVEL_LABEL[e.required_level],
                    'level_note': e.level_note, 'reason': e.reason, 'raised_by': e.raised_by.get_full_name() or e.raised_by.username,
                    'raised_at': e.raised_at, 'approve_by': e.approve_by,
                    'overdue': e.status == ExceptionStatus.AWAITING_APPROVAL and now > e.approve_by, 'escalations': e.escalations,
                    'decision_note': e.decision_note})
    return sorted(out, key=lambda r: (not r['overdue'], r['status'] != 'AWAITING_APPROVAL', r['raised_at']))
