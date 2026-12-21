"""Item master upkeep (12 Nov 2026): brand and manufacturer on each item, and merging duplicate items.

The Inventory Manager (the login role, or the Manager profile) edits an item's descriptive details and merges a
duplicate into the item kept. A merge moves everything that points at the duplicate (batches with their stock, the
ledger, orders, receipts, requisitions, dispensing, registers) to the kept item in one transaction, then retires the
duplicate (inactive, `merged_into` set; never deleted). Controlled drugs are never merged here: they stay under
Pharmacy's vault rules. Every change is audited."""
from django.db import transaction

from apps.accounts.models import RoleType
from apps.audit.models import AuditLog

from .access import active_profiles
from .models import InventoryProfile, PharmacyMedicine, ReorderRule

EDITABLE = {'brand': 120, 'manufacturer': 120, 'generic_name': 200, 'strength': 50}


def _audit(action, item, actor, **details):
    AuditLog.objects.create(action=action, entity_name='PharmacyMedicine', entity_id=str(item.id), performed_by=actor,
                            details={'item': item.item_code, **details})


def can_manage_items(user):
    return bool(user and user.is_active and (user.role == RoleType.INVENTORY_MANAGER
                                             or InventoryProfile.MANAGER in {p for p, _ in active_profiles(user)}))


def _check(actor):
    if not can_manage_items(actor):
        raise PermissionError('Only the Inventory Manager edits or merges items.')


@transaction.atomic
def edit_item(actor, item_id, data):
    _check(actor)
    m = PharmacyMedicine.all_items.select_for_update().get(id=item_id)
    before, after = {}, {}
    for field, size in EDITABLE.items():
        if field in data:
            value = str(data.get(field) or '').strip()[:size] or None
            if value != getattr(m, field):
                before[field], after[field] = getattr(m, field), value
                setattr(m, field, value)
    if not after:
        return m
    m.save()
    _audit('ITEM_DETAILS_EDITED', m, actor, before=before, after=after)
    return m


def _same(a, b):
    return (a or '').strip().lower() == (b or '').strip().lower()


SCHEDULES = ('H', 'H1', 'G', 'OTC')   # X and controlled drugs are added by the Pharmacy under its vault rules


@transaction.atomic
def create_item(actor, data):
    """A new medicine in the item list (13 Nov 2026), with no stock: stock arrives through a goods receipt. The selling
    price is the MRP printed on the pack. Refused when the same medicine is already listed (the same name, or the same
    generic, strength, form and brand), and for controlled drugs."""
    from decimal import Decimal, InvalidOperation
    from .models import MedicineCategory
    _check(actor)
    txt = lambda k, size: str(data.get(k) or '').strip()[:size]
    name, generic, strength, brand = txt('name', 200), txt('generic_name', 200), txt('strength', 50), txt('brand', 120)
    # 10 Dec 2026 (gap §30.8 I3): the form and the legal schedule are chosen by staff, never filled in
    category, schedule = txt('category', 50).upper(), txt('schedule', 20).upper()
    if not schedule:
        raise ValueError('Choose the schedule (H, H1, G or OTC) printed on the pack.')
    if len(name) < 3:
        raise ValueError('Give the medicine name as on the pack (e.g. Dolo 650 tablet).')
    if len(generic) < 3:
        raise ValueError('Give the generic name (e.g. Paracetamol): doctors prescribe by it.')
    if category not in MedicineCategory.values:
        raise ValueError('Choose the form (tablet, capsule, syrup …).')
    if data.get('controlled') or schedule not in SCHEDULES:
        raise ValueError('Controlled drugs (Schedule X, narcotics) are added by the Pharmacy under its vault rules, not here.')
    try:
        mrp = Decimal(str(data.get('mrp') or '0'))
    except InvalidOperation:
        mrp = Decimal('0')
    if mrp <= 0:
        raise ValueError('Give the MRP printed on the pack.')
    active = PharmacyMedicine.all_items.filter(is_active=True)
    same = active.filter(name__iexact=name).first()
    if not same and strength:
        same = next((m for m in active.filter(generic_name__iexact=generic, category=category)
                     if _same(m.strength, strength) and _same(m.brand, brand)), None)
    if same:
        raise ValueError(f'Already in the list: {same.name} ({same.item_code}). Edit that item instead.')
    n = PharmacyMedicine.all_items.filter(item_code__startswith='MED-N').count() + 1
    while PharmacyMedicine.all_items.filter(item_code=f'MED-N{n:04d}').exists():
        n += 1
    m = PharmacyMedicine.all_items.create(
        item_code=f'MED-N{n:04d}', name=name, generic_name=generic, strength=strength or None, brand=brand or None,
        manufacturer=txt('manufacturer', 120) or None, category=category, schedule=schedule,
        unit_of_measure=(txt('unit', 20) or category).upper(), unit_price=mrp, cost_price=0, is_narcotic=False,
        requires_prescription=schedule != 'OTC', is_cold_chain=bool(data.get('cold_chain')),
        reorder_level=max(int(data.get('reorder_level') or 50), 0))
    _audit('ITEM_CREATED', m, actor, name=name, generic=generic, strength=strength, brand=brand, mrp=str(mrp), schedule=schedule)
    return m


@transaction.atomic
def merge_items(actor, duplicate_id, keep_id, reason):
    """Move everything from `duplicate` to `keep` and retire the duplicate. Returns {table: rows moved}."""
    _check(actor)
    reason = (reason or '').strip()
    if len(reason) < 10:
        raise ValueError('Give the reason for the merge (at least 10 characters).')
    if str(duplicate_id) == str(keep_id):
        raise ValueError('Choose a different item to keep.')
    ids = sorted([str(duplicate_id), str(keep_id)])          # lock both, in a fixed order
    locked = {str(x.id): x for x in PharmacyMedicine.all_items.select_for_update().filter(id__in=ids)}
    dup, keep = locked.get(str(duplicate_id)), locked.get(str(keep_id))
    if not dup or not keep:
        raise ValueError('That item no longer exists.')
    if dup.merged_into_id:
        raise ValueError(f'{dup.name} was already merged.')
    if not keep.is_active:
        raise ValueError(f'{keep.name} is inactive: keep an active item.')
    if dup.is_narcotic or keep.is_narcotic:
        raise ValueError('Controlled drugs are not merged here: their stock and register stay with the Pharmacy vault.')
    if dup.item_type != keep.item_type or dup.category != keep.category:
        raise ValueError('Only items of the same kind and form can be merged.')
    if not (_same(dup.generic_name, keep.generic_name) or _same(dup.name, keep.name)):
        raise ValueError('Only the same medicine can be merged: the generic names (or the names) differ.')
    if dup.strength and keep.strength and not _same(dup.strength, keep.strength):
        raise ValueError(f'The strengths differ ({dup.strength} / {keep.strength}).')
    moved = {}
    for rel in PharmacyMedicine._meta.related_objects:
        model, field = rel.related_model, rel.field.name
        if model is PharmacyMedicine:
            continue
        rows = model._base_manager.filter(**{field: dup})
        if model is ReorderRule:     # one rule per item and location: the kept item's rule wins
            rows.filter(location_id__in=ReorderRule.objects.filter(item=keep).values('location_id')).delete()
        if rel.one_to_one and rows.exists() and model._base_manager.filter(**{field: keep}).exists():
            raise ValueError(f'Both items are linked to a {model._meta.verbose_name}: unlink one first.')
        n = rows.update(**{field: keep})
        if n:
            moved[model._meta.db_table] = n
    dup.is_active, dup.merged_into = False, keep
    dup.save(update_fields=['is_active', 'merged_into', 'updated_at'])
    _audit('ITEM_MERGED', keep, actor, reason=reason, duplicate=dup.item_code, duplicate_name=dup.name, moved=moved)
    return moved


def duplicates():
    """Pairs of active items that look like the same thing: the same name, or the same generic + strength + form and the
    same brand (two brands of one medicine are not duplicates; a blank brand counts as the same until it is filled in)."""
    seen, out = {}, []
    for m in PharmacyMedicine.all_items.filter(is_active=True).order_by('item_code'):
        keys = [('name', m.name.strip().lower())]
        if m.generic_name and m.strength:
            keys.append(('generic', f'{m.generic_name.strip().lower()}|{m.strength.strip().lower()}|{m.category}|{(m.brand or "").strip().lower()}'))
        for k in keys:
            if k in seen and seen[k] != m.id:
                out.append((seen[k], m.id))
            seen.setdefault(k, m.id)
    return {str(i) for pair in out for i in pair}
