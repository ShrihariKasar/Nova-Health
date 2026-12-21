"""Stock counts at any location (plan §8 "Count"; closes the phase 6 gap L3.3).

The same record as Pharmacy's counts and adjustments (PharmacyStockAdjustment, one count path, P6), with the location
counted. A Stock Controller, a Storekeeper or the location's own staff counts a real batch there; a difference within
the adjustment limit posts at once; above it, an approver at the level for its value (plan §11, never the counter)
approves. Posting sets the balance at that location to the count through the stock service (the difference is the
movement). Controlled drugs are never counted this way: they keep the witnessed controlled-drug stock-take.
"""
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.organization.numbering import next_doc

from . import stock
from .access import check_location_access
from .models import AdjustmentStatus, InventoryLocation, PharmacyBatch, PharmacyStockAdjustment
from .requisitions import LEVELS, LEVEL_LABEL, _audit, held_level, required_level


def adjustment_limit():
    from apps.pharmacy.discounts import _pct
    from apps.pharmacy.models import PharmacyDepartmentSetting
    st = PharmacyDepartmentSetting.objects.filter(setting_key='adjApproval').first()
    return _pct(st.string_val if st else None, Decimal('5000'))


def _post(adj, user, access_user):
    stock.count_to(adj.batch, adj.physical_count, 'AUDIT_ADJUSTMENT', user=user, access_user=access_user, action='count',
                   location=adj.location, reference_type='STOCK_COUNT', reference_id=adj.id, balance_after='batch',
                   notes=f'{adj.adjustment_number}: counted {adj.physical_count} at {adj.location.code} · {adj.reason} · {adj.note or ""}'.strip(' ·'))


@transaction.atomic
def raise_count(user, batch_id, location_code, counted, reason, note=''):
    stock._user(user)
    loc = InventoryLocation.objects.select_related('department').get(code=location_code, is_active=True)
    check_location_access(user, loc, 'count')
    batch = PharmacyBatch.all_batches.select_related('medicine').get(id=batch_id)
    if batch.medicine.is_narcotic or loc.is_restricted:
        raise ValueError('Controlled drugs are counted with the witnessed controlled-drug stock-take.')
    counted = int(counted)
    if counted < 0:
        raise ValueError('The count cannot be negative.')
    if len((reason or '').strip()) < 3:
        raise ValueError('Say why it was counted (e.g. cycle count, spot check).')
    system = stock.quantity_at(batch, loc)
    delta = counted - system
    value = abs(delta) * (batch.cost_price or Decimal('0'))
    level = required_level(value, 'adjustment')
    adj = PharmacyStockAdjustment.objects.create(
        adjustment_number=next_doc(PharmacyStockAdjustment, 'adjustment_number', f"CNT-{timezone.localtime().strftime('%y%m')}-", 3),
        medicine=batch.medicine, batch=batch, quantity_delta=delta, reason=reason.strip()[:100], note=(note or '').strip(),
        status=AdjustmentStatus.PENDING_APPROVAL, adjusted_by=user, physical_count=counted, location=loc, required_level=level)
    _audit('STOCK_COUNTED', 'PharmacyStockAdjustment', adj.id, user, number=adj.adjustment_number, location=loc.code,
           batch=batch.batch_number, system=system, counted=counted, difference=delta, value=str(value))
    if value <= adjustment_limit():  # within the limit (inclusive, F8): posts at once
        _post(adj, user, user)
        adj.status, adj.posted_at = AdjustmentStatus.POSTED, timezone.now()
        adj.save(update_fields=['status', 'posted_at'])
    return adj


@transaction.atomic
def decide_count(adj_id, user, approve, note=''):
    stock._user(user)
    adj = PharmacyStockAdjustment.objects.select_for_update().select_related('location__department', 'batch__medicine').get(id=adj_id)
    if not adj.location_id:
        raise ValueError('This is a Pharmacy adjustment: the Pharmacy Admin decides it in the Pharmacy workspace.')
    if adj.status != AdjustmentStatus.PENDING_APPROVAL:
        raise ValueError(f'{adj.adjustment_number} is {adj.status.lower()}, not waiting for approval.')
    if user.id == adj.adjusted_by_id:
        raise PermissionError('You counted this, so someone else must approve it.')
    level = adj.required_level or 'DEPARTMENT_APPROVER'
    if held_level(user, adj.location.department.code) < LEVELS.index(level):
        raise PermissionError(f'{adj.adjustment_number} needs the {LEVEL_LABEL[level]} or above.')
    if approve:
        _post(adj, user, adj.adjusted_by)   # the counter's rights at the location; the approver is governance
        adj.status, adj.approved_by, adj.posted_at = AdjustmentStatus.POSTED, user, timezone.now()
    else:
        if len((note or '').strip()) < 5:
            raise ValueError('Give the reason (at least 5 characters).')
        adj.status, adj.approved_by = AdjustmentStatus.REJECTED, user
    if note:
        adj.note = f'{adj.note} · {note.strip()}'.strip(' ·')
    adj.save(update_fields=['status', 'approved_by', 'posted_at', 'note'])
    _audit('STOCK_COUNT_APPROVED' if approve else 'STOCK_COUNT_REJECTED', 'PharmacyStockAdjustment', adj.id, user,
           number=adj.adjustment_number, note=note)
    return adj


# ---------------------------------------------------------------- the Stock Controller's view of every shelf

# provisional (plan §19): how often each value class is counted, in days (A = the items carrying most of the value)
COUNT_CYCLE_DAYS = {'A': 30, 'B': 60, 'C': 90}
SLOW_MOVING_DAYS = 90


def stock_control():
    """Every balance on a shelf (not in transit) with what a stock controller needs to plan counts: value class (A: the
    batches making up the first 80% of stock value, B: the next 15%, C: the rest), last count, last movement, and
    whether a count is due under the cycle for its class. Plus the ledger's own consistency check. Read-only."""
    from django.db.models import Max

    from .models import PharmacyStockTransaction, StockBalance
    today = timezone.localdate()
    bals = list(StockBalance.objects.filter(quantity__gt=0).exclude(location__code=stock.TRANSIT)
                .select_related('batch__medicine', 'location'))
    counted = {}
    for a in (PharmacyStockAdjustment.objects.filter(location__isnull=False).order_by('created_at')
              .values('batch_id', 'location_id', 'created_at', 'status', 'adjustment_number')):
        counted[(a['batch_id'], a['location_id'])] = a          # the latest wins
    moved = {(m['batch_id'], m['location_id']): m['last'] for m in PharmacyStockTransaction.all_movements
             .filter(location__isnull=False, batch__isnull=False).values('batch_id', 'location_id').annotate(last=Max('created_at'))}
    rows = []
    for b in bals:
        value = Decimal(b.quantity) * (b.batch.cost_price or Decimal('0'))
        rows.append([b, value])
    total = sum((v for _, v in rows), Decimal('0')) or Decimal('1')
    running, out = Decimal('0'), []
    for b, value in sorted(rows, key=lambda r: r[1], reverse=True):
        running += value
        cls = 'A' if running - value < total * Decimal('0.80') else 'B' if running - value < total * Decimal('0.95') else 'C'
        last = counted.get((b.batch_id, b.location_id))
        since = timezone.localtime(last['created_at']).date() if last else timezone.localtime(b.opened_at).date()
        due_on = since + timedelta(days=COUNT_CYCLE_DAYS[cls])
        last_move = moved.get((b.batch_id, b.location_id))
        idle = (today - timezone.localtime(last_move).date()).days if last_move else (today - timezone.localtime(b.opened_at).date()).days
        m = b.batch.medicine
        out.append({
            'id': str(b.id), 'batch_id': str(b.batch_id), 'batch': b.batch.batch_number, 'item_id': str(m.id), 'item': m.name,
            'code': m.item_code, 'type': m.item_type, 'controlled': m.is_narcotic, 'location': b.location.code,
            'location_name': b.location.name, 'restricted': b.location.is_restricted, 'quantity': b.quantity,
            'cost': str(b.batch.cost_price), 'value': str(value.quantize(Decimal('0.01'))), 'class': cls,
            'expiry': b.batch.expiry_date.isoformat() if b.batch.expiry_date else None,
            'days_to_expiry': (b.batch.expiry_date - today).days if b.batch.expiry_date else None,
            'quarantined': b.batch.is_quarantined,
            'last_counted': last['created_at'] if last else None, 'last_count_number': last['adjustment_number'] if last else None,
            'last_count_status': last['status'] if last else None,
            'count_due_on': due_on.isoformat(), 'count_overdue': due_on < today and not (b.location.is_restricted or m.is_narcotic),
            'last_movement': last_move, 'idle_days': idle, 'slow_moving': idle >= SLOW_MOVING_DAYS,
        })
    problems = stock.check_balances()
    return {'balances': out, 'cycle_days': COUNT_CYCLE_DAYS, 'slow_moving_days': SLOW_MOVING_DAYS,
            'ledger': {'ok': not problems, 'problems': [str(p) for p in problems[:50]], 'count': len(problems)}}
