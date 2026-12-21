"""Lab joins the stock ledger (central inventory plan phase 3, M5).

- Lab items are items in the hospital list (reagent / consumable / calibrator, not billable); their stock is the Lab
  Store balance, changed only through the stock service.
- Old Lab quantities become opening-stock COUNTS: stock appears only when the department admin (for the Lab Store: the
  Lab Admin) enters the physically counted quantity and approves it. Not silently copied.
- Lab records reagent use (consumption), earliest-expiring usable batch first.
- Lab buys through central purchasing: an approved Lab purchase becomes a purchase request for Procurement, and is
  delivered when its goods receipt is inspected and posted at the Lab Store.
"""
from datetime import date
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.accounts.models import RoleType
from apps.organization.access import scoped_role

from . import stock
from .access import active_profiles, check_location_access
from .models import (InventoryLocation, InventoryProfile, ItemType, OpeningCount, OpeningCountStatus, PharmacyMedicine,
                     PharmacySupplier, StockBalance)
from .requisitions import _audit, fefo_pick

LAB_TYPES = {'reagent': ItemType.REAGENT, 'consumable': ItemType.CONSUMABLE, 'calibrator': ItemType.CALIBRATOR}


def lab_store():
    return InventoryLocation.objects.select_related('department').get(code=stock.LAB_STORE)


def quantity_at(item, location):
    return StockBalance.objects.filter(batch__medicine=item, location=location).aggregate(q=Sum('quantity'))['q'] or 0


def match_supplier(text):
    t = (text or '').strip()
    return PharmacySupplier.objects.filter(name__iexact=t).first() if t else None


# ---------------------------------------------------------------- items

@transaction.atomic
def create_lab_item(user, name, category, unit, reorder_at, max_level, supplier_text=''):
    """A new Lab item: in the hospital item list and the Lab's list, with no stock. Existing stock is recorded with an
    opening count; new stock arrives through a goods receipt."""
    from apps.lab.models import LabStockItem
    stock._user(user)
    n = PharmacyMedicine.all_items.filter(item_code__startswith='LAB-').count() + 1
    while PharmacyMedicine.all_items.filter(item_code=f'LAB-{n:03d}').exists():
        n += 1
    item = PharmacyMedicine.all_items.create(
        item_code=f'LAB-{n:03d}', name=name[:200], category='OTHER', unit_of_measure=(unit or 'unit')[:20],
        item_type=LAB_TYPES.get((category or '').strip().lower(), ItemType.REAGENT), is_billable=False,
        requires_prescription=False, schedule='NA', unit_price=0, cost_price=0, reorder_level=max(int(reorder_at), 0),
        reorder_quantity=max(int(max_level) - int(reorder_at), 1), default_supplier=match_supplier(supplier_text))
    li = LabStockItem.objects.create(name=name, category=category or 'Reagent', unit=unit, on_hand=0, reorder_at=reorder_at,
                                     max_level=max_level, supplier=supplier_text or '', inventory_item=item)
    _audit('LAB_ITEM_CREATED', 'PharmacyMedicine', item.id, user, code=item.item_code, name=name,
           supplier=supplier_text, supplier_matched=bool(item.default_supplier_id))
    return li


# ---------------------------------------------------------------- opening counts (M5)

def _check_count_approver(user, count):
    """The admin of the department that owns the location (for the Lab Store: the Lab Admin, while assigned), or the
    Inventory Department Admin; never the person who raised the count."""
    if count.raised_by_id and count.raised_by_id == user.id:
        raise PermissionError('You raised this count, so someone else must approve it.')
    dept = count.location.department.code
    names = {p for p, _ in active_profiles(user)}
    if scoped_role(user, dept) == RoleType.DEPARTMENT_ADMIN or InventoryProfile.DEPARTMENT_ADMIN in names \
            or scoped_role(user, 'INVENTORY') == RoleType.DEPARTMENT_ADMIN:
        return
    raise PermissionError(f'Only the {count.location.department.name} admin approves an opening count at {count.location.name}.')


@transaction.atomic
def raise_opening_count(user, item_id, location_code, quantity, lot='', expiry_date=None, unit_cost=0, note=''):
    """Stock that exists but was never in the ledger: a counted quantity, approved by the department admin."""
    stock._user(user)
    loc = InventoryLocation.objects.select_related('department').get(code=location_code)
    check_location_access(user, loc)
    item = PharmacyMedicine.all_items.get(id=item_id)
    if item.is_narcotic:
        raise ValueError('Controlled drugs are counted with the witnessed controlled-drug stock-take.')
    qty = int(quantity)
    if qty <= 0:
        raise ValueError('The counted quantity must be more than zero.')
    if len((note or '').strip()) < 5:
        raise ValueError('Say where this stock was found / how it was counted (at least 5 characters).')
    oc = OpeningCount.objects.create(item=item, location=loc, proposed_quantity=qty, lot=lot or '', expiry_date=expiry_date,
                                     unit_cost=Decimal(str(unit_cost or 0)), source=f'Count by {user.get_full_name() or user.username}',
                                     raised_by=user, note=note.strip()[:255])
    _audit('OPENING_COUNT_RAISED', 'OpeningCount', oc.id, user, item=item.item_code, location=loc.code, quantity=qty, note=note)
    return oc


@transaction.atomic
def decide_opening_count(count_id, user, approve, counted_quantity=None, expiry_date=None, note=''):
    """Approve with the physically counted quantity (it may differ from the old record), or reject with a reason. On
    approval the stock is opened at the location through the stock service: one batch, one OPENING_STOCK movement."""
    from .models import BatchStatus
    stock._user(user)
    oc = OpeningCount.objects.select_for_update().select_related('item', 'location__department').get(id=count_id)
    if oc.status != OpeningCountStatus.PENDING:
        raise ValueError(f'This count is already {oc.get_status_display().lower()}.')
    _check_count_approver(user, oc)
    now = timezone.localtime()
    if not approve:
        if len((note or '').strip()) < 5:
            raise ValueError('Give the reason (at least 5 characters).')
        oc.status, oc.decided_by, oc.decided_at, oc.note = OpeningCountStatus.REJECTED, user, now, note.strip()[:255]
        oc.save(update_fields=['status', 'decided_by', 'decided_at', 'note'])
        _audit('OPENING_COUNT_REJECTED', 'OpeningCount', oc.id, user, item=oc.item.item_code, note=note)
        return oc
    if counted_quantity is None or str(counted_quantity).strip() == '':
        raise ValueError(f'Enter the quantity you counted (the old record says {oc.proposed_quantity}).')
    counted = int(counted_quantity)
    if counted < 0:
        raise ValueError('The counted quantity cannot be negative.')
    exp = expiry_date or oc.expiry_date
    if isinstance(exp, str):
        exp = date.fromisoformat(exp)
    if counted and not exp:
        raise ValueError('Enter the expiry date printed on the stock (the old record has none).')
    if counted:
        today = timezone.localdate()
        batch, _ = stock.receive_new_batch(
            user=user, quantity=counted, tx_type='OPENING_STOCK', reference_type='OPENING_COUNT', reference_id=oc.id,
            location=oc.location, balance_after='batch',
            notes=f'Opening count approved: counted {counted} (old record {oc.proposed_quantity}). {note or ""}'.strip(),
            medicine=oc.item, batch_number=oc.lot or f'OPEN-{oc.item.item_code}', expiry_date=exp,
            manufacturing_date=min(today, exp),  # not known for old stock: the opening date (or the expiry, if earlier)
            cost_price=oc.unit_cost, received_by=user,
            status=BatchStatus.EXPIRED if exp < today else BatchStatus.ACTIVE)
        oc.batch = batch
    oc.status, oc.counted_quantity, oc.decided_by, oc.decided_at = OpeningCountStatus.APPROVED, counted, user, now
    oc.expiry_date, oc.note = exp, (note or oc.note or '').strip()[:255]
    oc.save(update_fields=['status', 'counted_quantity', 'decided_by', 'decided_at', 'expiry_date', 'note', 'batch'])
    _audit('OPENING_COUNT_APPROVED', 'OpeningCount', oc.id, user, item=oc.item.item_code, location=oc.location.code,
           old_record=oc.proposed_quantity, counted=counted, difference=counted - oc.proposed_quantity, note=note)
    return oc


# ---------------------------------------------------------------- consumption

@transaction.atomic
def record_use(user, item_id, quantity, reason, location_code=stock.LAB_STORE):
    """A department uses stock (e.g. reagents on the analyser): earliest-expiring usable batches first."""
    stock._user(user)
    loc = InventoryLocation.objects.select_related('department').get(code=location_code)
    check_location_access(user, loc)
    item = PharmacyMedicine.all_items.get(id=item_id)
    qty = int(quantity)
    if qty <= 0:
        raise ValueError('The quantity used must be more than zero.')
    if len((reason or '').strip()) < 3:
        raise ValueError('Say what it was used for.')
    moves = []
    for batch, q in fefo_pick(item, loc, qty):
        moves.append(stock.take(batch, q, 'CONSUMPTION', user=user, location=loc, reference_type='DEPARTMENT_USE',
                                balance_after='batch', notes=f'{loc.department.code} use: {reason.strip()}'))
    _audit('STOCK_USED', 'PharmacyMedicine', item.id, user, item=item.item_code, location=loc.code, quantity=qty,
           reason=reason.strip(), batches=[str(m.batch_id) for m in moves])
    return moves


# ---------------------------------------------------------------- central purchasing for the Lab

@transaction.atomic
def send_to_procurement(lab_purchase, decider):
    """An approved Lab purchase becomes a purchase request (Lab department, already approved by the Lab / Finance) for
    Procurement to order. Its supplier is the item's matched supplier: an unmatched Lab supplier must be resolved first."""
    from apps.organization.models import Department
    from .models import PharmacyPurchaseRequest, PharmacyPurchaseRequestItem, PRStatus
    from apps.organization.numbering import next_doc
    li = lab_purchase.stock_item
    item = li.inventory_item if li else None
    if not item:
        raise ValueError(f'{lab_purchase.code} is not for a Lab item in the stock list; raise it against an item.')
    if not item.default_supplier_id:
        raise ValueError(f'{item.name}: its supplier "{li.supplier or "none"}" is not on the hospital supplier list. '
                         'Procurement must match or add it first.')
    now = timezone.localtime()
    stamp = now.strftime('%d %b · %H:%M')
    pr = PharmacyPurchaseRequest.objects.create(
        pr_number=next_doc(PharmacyPurchaseRequest, 'pr_number', f"PR-{now.strftime('%y%m')}-", 3),
        requested_by=lab_purchase.raised_by or decider, supplier=item.default_supplier, status=PRStatus.APPROVED,
        approved_by=decider, approved_at=now, workflow_stage=4, department=Department.objects.get(code='LAB'),
        notes=f'Lab purchase {lab_purchase.code}', history_timestamps={'0': stamp, '1': stamp, '2': stamp, '3': stamp})
    PharmacyPurchaseRequestItem.objects.create(purchase_request=pr, medicine=item, requested_quantity=lab_purchase.qty,
                                               estimated_unit_cost=(Decimal(lab_purchase.est_cost) / lab_purchase.qty).quantize(Decimal('0.01')))
    lab_purchase.purchase_request = pr
    lab_purchase.save(update_fields=['purchase_request'])
    _audit('LAB_PURCHASE_TO_PROCUREMENT', 'PharmacyPurchaseRequest', pr.id, decider, lab_purchase=lab_purchase.code, pr=pr.pr_number)
    return pr


# ---------------------------------------------------------------- suppliers (M4)

def unmatched_suppliers():
    """What a person must resolve: Lab supplier names with no hospital supplier, and suppliers with no Accounts vendor."""
    from apps.lab.models import LabStockItem
    lab = {}
    for li in LabStockItem.objects.filter(inventory_item__isnull=False, inventory_item__default_supplier__isnull=True).exclude(supplier=''):
        lab.setdefault(li.supplier.strip(), []).append(li.name)
    return {'lab_supplier_names': [{'name': k, 'items': v} for k, v in sorted(lab.items())],
            'suppliers_without_vendor': [{'id': str(s.id), 'code': s.supplier_code, 'name': s.name}
                                         for s in PharmacySupplier.objects.filter(accounts_vendor__isnull=True).order_by('name')]}


def _check_supplier_admin(user):
    if not (getattr(user, 'role', '') in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN) or user.is_superuser
            or InventoryProfile.PROCUREMENT in {p for p, _ in active_profiles(user)}):
        raise PermissionError('Only Procurement or a Hospital Admin resolves suppliers.')


@transaction.atomic
def resolve_lab_supplier(user, name, supplier_id):
    """Point every Lab item with this supplier name at a supplier on the hospital list."""
    from apps.lab.models import LabStockItem
    stock._user(user)
    _check_supplier_admin(user)
    sup = PharmacySupplier.objects.get(id=supplier_id)
    ids = list(LabStockItem.objects.filter(supplier__iexact=(name or '').strip(), inventory_item__isnull=False)
               .values_list('inventory_item_id', flat=True))
    if not ids:
        raise ValueError(f'No Lab item has the supplier "{name}".')
    PharmacyMedicine.all_items.filter(id__in=ids, default_supplier__isnull=True).update(default_supplier=sup)
    _audit('LAB_SUPPLIER_RESOLVED', 'PharmacySupplier', sup.id, user, lab_name=name, supplier=sup.name, items=len(ids))
    return len(ids)


@transaction.atomic
def link_vendor(user, supplier_id, vendor_id):
    from apps.accounting.models import VendorMirror
    stock._user(user)
    _check_supplier_admin(user)
    sup = PharmacySupplier.objects.select_for_update().get(id=supplier_id)
    v = VendorMirror.objects.get(id=vendor_id)
    was = sup.accounts_vendor_id
    sup.accounts_vendor = v
    sup.save(update_fields=['accounts_vendor'])
    _audit('SUPPLIER_VENDOR_LINKED', 'PharmacySupplier', sup.id, user, vendor=v.name, was=str(was) if was else None)
    return sup
