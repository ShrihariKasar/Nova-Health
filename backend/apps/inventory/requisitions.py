"""Requisitions, transfers and reorder rules (central inventory plan phase 2a, §6.3, §11).

Every quantity change goes through apps/inventory/stock.py. A transfer is two legs, each one movement out and one in,
so hospital-wide totals never change: out of A into "in transit" when sent, out of transit into B when received."""
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.accounts.models import RoleType
from apps.organization.access import scoped_role
from apps.organization.numbering import next_doc

from . import stock
from .access import active_profiles, check_location_access
from .models import (InventoryLocation, InventoryProfile, InventorySetting, LocationType, PharmacyBatch, PharmacyMedicine,
                     ReorderRule, Requisition, RequisitionLine, RequisitionStatus, StockBalance, StockTransfer,
                     StockTransferLine, StockTransferStatus, DifferenceResolution)

LEVELS = ['DEPARTMENT_APPROVER', 'INVENTORY_MANAGER', 'INVENTORY_DEPARTMENT_ADMIN', 'FINANCE_AUTHORITY']
LEVEL_LABEL = {'DEPARTMENT_APPROVER': 'Department Approver', 'INVENTORY_MANAGER': 'Inventory Manager',
               'INVENTORY_DEPARTMENT_ADMIN': 'Inventory Department Admin', 'FINANCE_AUTHORITY': 'Finance authority'}
FINANCE_ROLES = {RoleType.CFO, RoleType.FINANCE_CONTROLLER, RoleType.FINANCE_MANAGER}
SUPPLYING_TYPES = {LocationType.CENTRAL_STORE, LocationType.DEPARTMENT_STORE}
OPEN_FOR_SPLIT = [RequisitionStatus.SUBMITTED, RequisitionStatus.APPROVED, RequisitionStatus.SENT,
                  RequisitionStatus.RECEIVED, RequisitionStatus.RECEIVED_SHORT]


def _setting(key, default):
    v = InventorySetting.objects.filter(key=key).values_list('value', flat=True).first()
    return default if v is None else v


def _audit(action, entity, obj_id, actor, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name=entity, entity_id=str(obj_id), performed_by=actor, details=details)


def _name(u):
    return (u.get_full_name() or u.username) if u else ''


def _loc(code_or_loc):
    if isinstance(code_or_loc, InventoryLocation):
        return code_or_loc
    loc = InventoryLocation.objects.select_related('department').filter(code=code_or_loc).first()
    if not loc or not loc.is_active:
        raise ValueError(f'{code_or_loc} is not an open location.')
    return loc


def resolve_location(text):
    """A location from its code or its name (any case). Refuses anything else: stock only goes to real places (P8)."""
    t = (text or '').strip()
    loc = (InventoryLocation.objects.filter(code__iexact=t, is_active=True).first()
           or InventoryLocation.objects.filter(name__iexact=t, is_active=True).first())
    if not loc or loc.location_type == LocationType.TRANSIT:
        names = ', '.join(InventoryLocation.objects.filter(is_active=True).exclude(location_type=LocationType.TRANSIT)
                          .values_list('name', flat=True))
        raise ValueError(f'"{t}" is not a stock location. Choose one of: {names}.')
    return loc


# ---------------------------------------------------------------- approval levels (plan §11)

def required_level(value, document='requisition'):
    """The level that approves `value`. An amount exactly at a limit is within it (F8)."""
    cfg = (_setting('approval_levels', {}) or {}).get(document) or {}
    for level, limit in cfg.get('levels', [['DEPARTMENT_APPROVER', 5000], ['INVENTORY_MANAGER', 25000],
                                          ['INVENTORY_DEPARTMENT_ADMIN', 100000]]):
        if Decimal(value) <= Decimal(str(limit)):
            return level
    return cfg.get('above', 'FINANCE_AUTHORITY')


def held_level(user, department_code):
    """The highest approval level this person holds for a request from `department_code` (-1 if none)."""
    if not user or not getattr(user, 'is_authenticated', False) or not user.is_active:
        return -1
    profiles = active_profiles(user)
    names = {p for p, _ in profiles}
    role = getattr(user, 'role', '')
    best = -1
    if (InventoryProfile.APPROVER, department_code) in profiles or (
            role == RoleType.DEPARTMENT_ADMIN and scoped_role(user, department_code) == RoleType.DEPARTMENT_ADMIN):
        best = 0
    if role == RoleType.INVENTORY_MANAGER or InventoryProfile.MANAGER in names:
        best = 1
    if InventoryProfile.DEPARTMENT_ADMIN in names or scoped_role(user, 'INVENTORY') == RoleType.DEPARTMENT_ADMIN:
        best = 2
    if role in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN):  # provisional: governance, up to ₹1,00,000 (not finance)
        best = max(best, 2)
    if role in FINANCE_ROLES:
        best = 3
    return best


def split_check(requester, department_code, item_ids, exclude_id=None):
    """Plan §11: requests from the same person or department for the same item inside the window are added together
    before the level is chosen. Returns (their value for those items, their numbers)."""
    since = timezone.now() - timedelta(days=int(_setting('split_check_days', 7)))
    lines = (RequisitionLine.objects.filter(item_id__in=item_ids, requisition__requested_at__gte=since,
                                            requisition__status__in=OPEN_FOR_SPLIT)
             .filter(models_q_same(requester, department_code)).select_related('requisition'))
    if exclude_id:
        lines = lines.exclude(requisition_id=exclude_id)
    value = sum((l.quantity * l.unit_cost for l in lines), Decimal('0'))
    return value, sorted({l.requisition.requisition_number for l in lines})


def models_q_same(requester, department_code):
    from django.db.models import Q
    return Q(requisition__requested_by=requester) | Q(requisition__to_location__department__code=department_code)


def _unit_cost(item):
    b = PharmacyBatch.all_batches.filter(medicine=item).order_by('-created_at').first()
    return (b.cost_price if b else item.cost_price) or Decimal('0')


# ---------------------------------------------------------------- requisitions

@transaction.atomic
def raise_requisition(user, from_code, to_code, lines, reason):
    """A department asks a store. `lines`: [{'item_id', 'quantity'}]."""
    stock._user(user)
    src, dst = _loc(from_code), _loc(to_code)
    if src.location_type not in SUPPLYING_TYPES or src.is_restricted:
        raise ValueError(f'{src.name} does not supply requisitions.')
    if src.pk == dst.pk:
        raise ValueError('The store and the requesting location must differ.')
    check_location_access(user, dst, 'request')  # a requester for that department, or its own staff
    if len((reason or '').strip()) < 5:
        raise ValueError('Say what the stock is for (at least 5 characters).')
    if not lines:
        raise ValueError('Add at least one item.')
    rows = []
    for ln in lines:
        item = PharmacyMedicine.all_items.get(id=ln['item_id'])
        qty = int(ln['quantity'])
        if qty <= 0:
            raise ValueError(f'{item.name}: the quantity must be more than zero.')
        if item.is_narcotic:  # plan §12: controlled drugs stay in Pharmacy's custody, never in a general store
            raise ValueError(f'{item.name} is a controlled drug: it is not requisitioned between stores.')
        rows.append((item, qty, _unit_cost(item)))
    value = sum((q * c for _, q, c in rows), Decimal('0'))
    dept = dst.department.code
    earlier, refs = split_check(user, dept, [i.id for i, _, _ in rows])
    from .purchasing import budget_level, escalation_due  # phase 2b: budget control and the approval timer
    level, note = budget_level(value, dept, 'requisition', level_value=value + earlier)
    req = Requisition.objects.create(
        requisition_number=next_doc(Requisition, 'requisition_number', f"REQ-{timezone.localtime().strftime('%y%m')}-", 4),
        from_location=src, to_location=dst, reason=reason.strip()[:255], estimated_value=value,
        required_level=level, level_value=value + earlier, split_suspected=bool(refs),
        split_with=refs, requested_by=user, level_note=note, due_at=escalation_due(level))
    RequisitionLine.objects.bulk_create([RequisitionLine(requisition=req, item=i, quantity=q, unit_cost=c) for i, q, c in rows])
    _audit('REQUISITION_RAISED', 'Requisition', req.id, user, number=req.requisition_number, value=str(value),
           level=req.required_level, split_with=refs, budget=note)
    return req


def _decidable(req_id, user):
    req = Requisition.objects.select_for_update().select_related('to_location__department').get(id=req_id)
    if req.status != RequisitionStatus.SUBMITTED:
        raise ValueError(f'{req.requisition_number} is {req.get_status_display().lower()}, not waiting for approval.')
    if user.id == req.requested_by_id:
        raise PermissionError('You raised this requisition, so someone else must decide it.')
    need = LEVELS.index(req.required_level)
    if held_level(user, req.to_location.department.code) < need:
        raise PermissionError(f'{req.requisition_number} ({req.level_value} incl. related requests) needs the '
                              f'{LEVEL_LABEL[req.required_level]} or above.')
    return req


@transaction.atomic
def approve(req_id, user, note=''):
    stock._user(user)
    req = _decidable(req_id, user)
    req.status, req.decided_by, req.decided_at, req.decision_note = RequisitionStatus.APPROVED, user, timezone.now(), (note or '')[:255]
    req.due_at = None
    req.save(update_fields=['status', 'decided_by', 'decided_at', 'decision_note', 'due_at'])
    _audit('REQUISITION_APPROVED', 'Requisition', req.id, user, number=req.requisition_number, level=req.required_level, note=note)
    return req


@transaction.atomic
def reject(req_id, user, note):
    stock._user(user)
    if len((note or '').strip()) < 5:
        raise ValueError('Give the reason (at least 5 characters).')
    req = _decidable(req_id, user)
    req.status, req.decided_by, req.decided_at, req.decision_note = RequisitionStatus.REJECTED, user, timezone.now(), note.strip()[:255]
    req.due_at = None
    req.save(update_fields=['status', 'decided_by', 'decided_at', 'decision_note', 'due_at'])
    _audit('REQUISITION_REJECTED', 'Requisition', req.id, user, number=req.requisition_number, note=note)
    return req


@transaction.atomic
def cancel(req_id, user, note=''):
    stock._user(user)
    req = Requisition.objects.select_for_update().get(id=req_id)
    if req.requested_by_id != user.id:
        raise PermissionError('Only the person who raised it can cancel it.')
    if req.status not in (RequisitionStatus.SUBMITTED, RequisitionStatus.APPROVED):
        raise ValueError(f'{req.requisition_number} is {req.get_status_display().lower()}; it can no longer be cancelled.')
    req.status = RequisitionStatus.CANCELLED
    req.save(update_fields=['status'])
    _audit('REQUISITION_CANCELLED', 'Requisition', req.id, user, number=req.requisition_number, note=note)
    return req


def fefo_pick(item, location, quantity):
    """Earliest-expiring usable batches at `location` covering `quantity`: [(batch, qty)]. Refuses if not enough."""
    today = timezone.localdate()
    bals = (StockBalance.objects.filter(location=location, batch__medicine=item, quantity__gt=0, batch__is_quarantined=False,
                                        batch__expiry_date__gte=today, batch__status__in=['ACTIVE', 'Active'])
            .select_related('batch').order_by('batch__expiry_date', 'batch__created_at'))
    picks, left = [], quantity
    for b in bals:
        if left <= 0:
            break
        q = min(b.quantity, left)
        picks.append((b.batch, q))
        left -= q
    if left > 0:
        raise stock.StockError(f'{location.name} has {quantity - left} usable {item.name}; {quantity} needed.')
    return picks


@transaction.atomic
def send_requisition(req_id, user):
    """Pick FEFO at the store and send: the stock leaves the store and is in transit to the department."""
    stock._user(user)
    req = Requisition.objects.select_for_update().select_related('from_location', 'to_location').get(id=req_id)
    if req.status != RequisitionStatus.APPROVED:
        raise ValueError(f'{req.requisition_number} is {req.get_status_display().lower()}; only an approved requisition is sent.')
    picks = []
    for ln in req.lines.select_related('item'):
        picks += fefo_pick(ln.item, req.from_location, ln.quantity)
    tr = send_transfer(user, req.from_location, req.to_location, picks, notes=f'Requisition {req.requisition_number}',
                       requisition=req)
    req.status = RequisitionStatus.SENT
    req.save(update_fields=['status'])
    return tr


# ---------------------------------------------------------------- transfers

@transaction.atomic
def send_transfer(user, from_loc, to_loc, picks, notes='', requisition=None):
    """Send batches from one location to another: each leaves `from` and enters "in transit". picks: [(batch, qty)]."""
    stock._user(user)
    src, dst, transit = _loc(from_loc), _loc(to_loc), _loc(stock.TRANSIT)
    if src.pk == dst.pk:
        raise ValueError('The sending and receiving locations must differ.')
    tr = StockTransfer.objects.create(
        transfer_number=next_doc(StockTransfer, 'transfer_number', f"ST-{timezone.localtime().strftime('%y%m')}-", 4),
        from_location=src, to_location=dst, requisition=requisition, sent_by=user, notes=(notes or '')[:255])
    today = timezone.localdate()
    for batch, qty in picks:
        if batch.medicine.is_narcotic:
            raise ValueError(f'{batch.medicine.name} is a controlled drug: it stays in the Pharmacy Vault (plan §12).')
        if batch.is_quarantined or batch.status not in ('ACTIVE', 'Active') or batch.expiry_date < today:
            raise ValueError(f'Batch {batch.batch_number} is {"quarantined" if batch.is_quarantined else "expired" if batch.expiry_date < today else batch.status.lower()}: '
                             'it cannot be issued or transferred (return it or write it off).')
        ref = dict(user=user, reference_type='STOCK_TRANSFER', reference_id=tr.id, balance_after='batch',
                   notes=f'{tr.transfer_number}: {src.code} → {dst.code}' + (f' · {notes}' if notes else ''))
        stock.take(batch, qty, 'TRANSFER_OUT', location=src, **ref)
        stock.put(batch, qty, 'TRANSFER_IN', location=transit, access_location=src, **ref)
        StockTransferLine.objects.create(transfer=tr, batch=batch, quantity_sent=qty)
    _audit('STOCK_TRANSFER_SENT', 'StockTransfer', tr.id, user, number=tr.transfer_number, frm=src.code, to=dst.code,
           lines=[[str(b.id), q] for b, q in picks])
    return tr


@transaction.atomic
def receive_transfer(transfer_id, user, received=None):
    """The receiving location confirms what arrived. received: {line_id: qty}; missing lines = all of it. Anything
    short stays in transit as an open difference for the Inventory Manager."""
    stock._user(user)
    tr = StockTransfer.objects.select_for_update().select_related('from_location', 'to_location').get(id=transfer_id)
    if tr.status != StockTransferStatus.IN_TRANSIT:
        raise ValueError(f'{tr.transfer_number} is already {tr.get_status_display().lower()}.')
    if tr.sent_by_id == user.id:
        raise PermissionError('You sent this transfer, so someone at the receiving end must confirm it.')
    check_location_access(user, tr.to_location, 'receive')
    received = {str(k): v for k, v in (received or {}).items()}
    short = False
    for ln in tr.lines.select_related('batch', 'batch__medicine'):
        q = int(received.get(str(ln.id), ln.quantity_sent))
        if q < 0 or q > ln.quantity_sent:
            raise ValueError(f'{ln.batch.batch_number}: received must be between 0 and {ln.quantity_sent}.')
        if q:
            ref = dict(user=user, reference_type='STOCK_TRANSFER', reference_id=tr.id, balance_after='batch',
                       notes=f'{tr.transfer_number}: received at {tr.to_location.code}')
            stock.take(ln.batch, q, 'TRANSFER_OUT', location=stock.TRANSIT, access_location=tr.to_location, **ref)
            stock.put(ln.batch, q, 'TRANSFER_IN', location=tr.to_location, **ref)
        ln.quantity_received = q
        ln.save(update_fields=['quantity_received'])
        short = short or q < ln.quantity_sent
    tr.status = StockTransferStatus.RECEIVED_SHORT if short else StockTransferStatus.RECEIVED
    tr.received_by, tr.received_at = user, timezone.now()
    tr.save(update_fields=['status', 'received_by', 'received_at'])
    if tr.requisition_id:
        Requisition.objects.filter(pk=tr.requisition_id).update(
            status=RequisitionStatus.RECEIVED_SHORT if short else RequisitionStatus.RECEIVED)
    _audit('STOCK_TRANSFER_RECEIVED', 'StockTransfer', tr.id, user, number=tr.transfer_number, short=short,
           received={str(l.id): l.quantity_received for l in tr.lines.all()})
    return tr


def _is_inventory_manager(user):
    return getattr(user, 'role', '') == RoleType.INVENTORY_MANAGER or InventoryProfile.MANAGER in {p for p, _ in active_profiles(user)}


@transaction.atomic
def resolve_difference(line_id, user, resolution, reason):
    """An open short receipt: the units still in transit were found (back to the sending store) or are lost
    (written off). The Inventory Manager decides, with a reason; never the sender or the receiver of that transfer."""
    stock._user(user)
    ln = StockTransferLine.objects.select_for_update().select_related('transfer__from_location', 'batch__medicine').get(id=line_id)
    tr = ln.transfer
    if not _is_inventory_manager(user):
        raise PermissionError('Only the Inventory Manager resolves a transfer difference.')
    if user.id in (tr.sent_by_id, tr.received_by_id):
        raise PermissionError('You sent or received this transfer, so someone else must resolve its difference.')
    if tr.status != StockTransferStatus.RECEIVED_SHORT or ln.difference <= 0 or ln.resolution:
        raise ValueError('This line has no open difference.')
    if len((reason or '').strip()) < 5:
        raise ValueError('Give the reason (at least 5 characters).')
    ref = dict(user=user, reference_type='TRANSFER_DIFFERENCE', reference_id=tr.id, balance_after='batch',
               notes=f'{tr.transfer_number}: {resolution.lower()} · {reason.strip()}')
    if resolution == DifferenceResolution.RETURNED:
        stock.take(ln.batch, ln.difference, 'TRANSFER_OUT', location=stock.TRANSIT, access_location=tr.from_location, **ref)
        stock.put(ln.batch, ln.difference, 'TRANSFER_IN', location=tr.from_location, access_location=tr.from_location, **ref)
    elif resolution == DifferenceResolution.WRITTEN_OFF:
        stock.take(ln.batch, ln.difference, 'AUDIT_ADJUSTMENT', location=stock.TRANSIT, access_location=tr.from_location, **ref)
    else:
        raise ValueError('Choose RETURNED or WRITTEN_OFF.')
    ln.resolution, ln.resolved_by, ln.resolved_at, ln.resolution_reason = resolution, user, timezone.now(), reason.strip()[:255]
    ln.save(update_fields=['resolution', 'resolved_by', 'resolved_at', 'resolution_reason'])
    if not any(l.difference > 0 and not l.resolution for l in tr.lines.all()):
        tr.status = StockTransferStatus.CLOSED
        tr.save(update_fields=['status'])
    _audit('TRANSFER_DIFFERENCE_RESOLVED', 'StockTransfer', tr.id, user, line=str(ln.id), resolution=resolution,
           quantity=ln.difference, reason=reason.strip())
    return ln


# ---------------------------------------------------------------- reorder rules

def _check_rule_setter(user):
    names = {p for p, _ in active_profiles(user)}
    if not (getattr(user, 'role', '') == RoleType.INVENTORY_MANAGER or names & {InventoryProfile.MANAGER, InventoryProfile.DEPARTMENT_ADMIN}
            or scoped_role(user, 'INVENTORY') == RoleType.DEPARTMENT_ADMIN):
        raise PermissionError('Only the Inventory Manager or the Inventory Department Admin sets reorder rules.')


@transaction.atomic
def set_reorder_rule(user, item_id, location_code, min_quantity, max_quantity):
    stock._user(user)
    _check_rule_setter(user)
    lo, hi = int(min_quantity), int(max_quantity)
    if lo < 0 or hi < lo or hi == 0:
        raise ValueError('The maximum must be at least the minimum, and more than zero.')
    loc = _loc(location_code)
    rule, created = ReorderRule.objects.update_or_create(item_id=item_id, location=loc, defaults={
        'min_quantity': lo, 'max_quantity': hi, 'is_active': True, 'updated_by': user})
    _audit('REORDER_RULE_SET', 'ReorderRule', rule.id, user, item=str(item_id), location=loc.code, min=lo, max=hi)
    return rule


def reorder_alerts(location_code=None):
    """Items below their minimum at a location, with the quantity that brings them to the maximum. Stock already
    on its way (in transit to that location) counts."""
    out = []
    rules = ReorderRule.objects.filter(is_active=True).select_related('item', 'location')
    if location_code:
        rules = rules.filter(location__code=location_code)
    for r in rules:
        have = StockBalance.objects.filter(location=r.location, batch__medicine=r.item).aggregate(q=Sum('quantity'))['q'] or 0
        coming = (StockTransferLine.objects.filter(transfer__to_location=r.location, transfer__status=StockTransferStatus.IN_TRANSIT,
                                                    batch__medicine=r.item).aggregate(q=Sum('quantity_sent'))['q'] or 0)
        if have + coming < r.min_quantity:
            out.append({'item_id': str(r.item_id), 'item': r.item.name, 'location': r.location.code, 'on_hand': have,
                        'in_transit': coming, 'min': r.min_quantity, 'max': r.max_quantity,
                        'suggested': r.max_quantity - have - coming})
    return out
