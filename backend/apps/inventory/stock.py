"""The stock service: the only code allowed to change stock (central inventory plan §8, phase 1 M2).

One authoritative figure: StockBalance.quantity, per batch per location. PharmacyBatch.available_quantity is the
batch's total over its locations, kept by this service in the same transaction so existing screens and FEFO queries
read the same number. Every change here is one all-or-nothing step:

    lock the balance → check the person may move stock there → change the balance (never below zero) →
    change the batch total → write the movement (location + balance after) → for a controlled drug, write the
    register entry with the same balance.

If any part fails, none of it is saved. Ledger rule: balance = opening_quantity + the movements at that location.
"""
from django.db import transaction
from django.db.models import Case, Exists, F, IntegerField, OuterRef, Subquery, Sum, Value, When
from django.db.models.functions import Coalesce
from django.utils import timezone

from .access import check_location_access
from .models import (InventoryLocation, PharmacyBatch, PharmacyStockTransaction, StockBalance)

STORE, VAULT, TRANSIT, LAB_STORE = 'PH-STORE', 'PH-VAULT', 'TRANSIT', 'LAB-STORE'


def pharmacy_locations():
    """Where Pharmacy sells and issues from: its own open locations (store, vault, counters)."""
    return list(InventoryLocation.objects.filter(department__code='PHARMACY', is_active=True).values_list('code', flat=True))


class StockError(ValueError):
    """Not enough stock, or stock changed while this was being processed."""


def _user(user):
    if not user or not getattr(user, 'is_authenticated', False):
        raise PermissionError('Sign in to change stock.')
    return user


def home_location(batch):
    """Where a batch belongs by default: controlled drugs in the Pharmacy Vault, other medicines in the Pharmacy Store,
    lab items (reagents, consumables, calibrators) in the Lab Store (phase 3)."""
    m = batch.medicine
    if getattr(m, 'item_type', 'MEDICINE') != 'MEDICINE':
        return InventoryLocation.objects.get(code=LAB_STORE)
    return InventoryLocation.objects.get(code=VAULT if m.is_narcotic else STORE)


def with_stock_at(batches, codes):
    """Annotate a batch queryset with `here`: its stock at the given locations. A batch with no balance yet (set-up
    data made outside the service) counts its whole quantity at its home location, where it will be opened."""
    at = (StockBalance.objects.filter(batch=OuterRef('pk'), location__code__in=codes).values('batch')
          .annotate(s=Sum('quantity')).values('s'))
    no_balance_here = Case(When(medicine__is_narcotic=True, then=Value(VAULT in codes)), default=Value(STORE in codes))
    return batches.annotate(
        _has_bal=Exists(StockBalance.objects.filter(batch=OuterRef('pk'))), _home_here=no_balance_here,
        here=Case(When(_has_bal=False, _home_here=True, then=F('available_quantity')),
                  When(_has_bal=False, then=Value(0)),
                  default=Coalesce(Subquery(at, output_field=IntegerField()), Value(0)), output_field=IntegerField()))


def quantity_at(batch, location):
    code = location if isinstance(location, str) else location.code
    return StockBalance.objects.filter(batch_id=batch.pk, location__code=code).aggregate(q=Sum('quantity'))['q'] or 0


def _balance_for_update(batch, location=None):
    """The batch's balance row at `location` (default: its home location in the Pharmacy), locked. A row that does
    not exist yet is opened: for a batch with no balances at all (set-up data made outside the service) at its home
    location with its current quantity as the opening figure; anywhere else at 0."""
    if isinstance(location, str):
        location = InventoryLocation.objects.get(code=location)
    loc = location or home_location(batch)
    qs = StockBalance.objects.select_for_update().select_related('location', 'location__department')
    bal = qs.filter(batch_id=batch.pk, location=loc).first()
    if bal:
        return bal
    fresh = PharmacyBatch.all_batches.select_for_update().get(pk=batch.pk)
    first = not StockBalance.objects.filter(batch_id=batch.pk).exists()
    opening = fresh.available_quantity if first and loc == home_location(fresh) else 0
    StockBalance.objects.create(batch_id=batch.pk, location=loc, quantity=opening, reserved_quantity=0, opening_quantity=opening)
    return qs.get(batch_id=batch.pk, location=loc)


@transaction.atomic
def ensure_opened(batch):
    """Open the balance of a batch that has none yet (set-up data made outside the service) at its home location."""
    if not StockBalance.objects.filter(batch_id=batch.pk).exists():
        _balance_for_update(batch)


def _register(batch, delta, balance, user, details):
    from apps.pharmacy.models import PharmacyControlledDrugRegister
    from apps.organization.numbering import next_doc
    d = dict(details or {})
    prefix = d.pop('entry_prefix', f"CDR-{timezone.localtime().strftime('%y%m')}-")
    witness = d.pop('witness', None) or user
    if not d.get('witness_role'):
        d['witness_role'] = 'Recorded by (no second person)' if witness == user else 'Witness'
    return PharmacyControlledDrugRegister.objects.create(
        entry_number=next_doc(PharmacyControlledDrugRegister, 'entry_number', prefix, 4),
        medicine=batch.medicine, batch=batch, quantity_dispensed=d.pop('quantity', None) or abs(delta),
        balance_stock_after=balance, primary_pharmacist=d.pop('primary', None) or user, witness_staff=witness,
        prescribing_doctor_name=d.pop('prescribing_doctor_name', 'Stock movement (no patient)'),
        doctor_license_number=d.pop('doctor_license_number', '-'), **d)


def medicine_total(medicine_id):
    from apps.pharmacy.services import PharmacyStockService
    return PharmacyStockService.get_medicine_stock(medicine_id)


@transaction.atomic
def move(batch, delta, tx_type, *, user, reference_type, reference_id=None, notes='', access_user=None,
         balance_after='medicine', register=None, location=None, action='move', set_to=None, access_location=None):
    """Change one batch's stock by `delta` (or to `set_to`, for a count) at one location and record it.

    location: which balance changes (a location or its code); default the batch's home location in the Pharmacy.
    access_user: whose location rights are checked (default the person doing it; an approval checks the maker).
    access_location: where rights are checked for an "in transit" leg: the store it left, or the one receiving it.
    balance_after: what the movement's legacy `balance_after` column shows, as each screen has always shown it:
        'medicine' (the medicine's total sellable stock), 'batch' (this batch), or an int.
    register: for a controlled drug, the register details (patient, prescriber, witness, dispense_order…). A narcotic
        always gets a register entry, written with the same balance as the stock; pass a dict to add details, or to
        write one for another scheduled drug (H1 / X).
    Returns the movement."""
    user = _user(user)
    bal = _balance_for_update(batch, location)
    check_location_access(access_user or user, access_location or bal.location, action)
    if set_to is not None:
        if set_to < 0:
            raise StockError('A count cannot be negative.')
        delta = set_to - bal.quantity
    if delta:
        q = StockBalance.objects.filter(pk=bal.pk)
        if delta < 0:
            q = q.filter(quantity__gte=-delta)
        if not q.update(quantity=F('quantity') + delta, updated_at=timezone.now()):
            raise StockError(f'Not enough stock in batch {batch.batch_number} at {bal.location.name} '
                             f'({bal.quantity} there, {-delta} needed), or it changed while this was being processed.')
        b = PharmacyBatch.all_batches.filter(pk=batch.pk)
        if delta < 0:
            b = b.filter(available_quantity__gte=-delta)
        if not b.update(available_quantity=F('available_quantity') + delta):
            raise StockError(f'Batch {batch.batch_number}: its total no longer matches its stock balance; '
                             'run the end-of-day stock check.')
    bal.refresh_from_db(fields=['quantity'])
    batch.refresh_from_db(fields=['available_quantity'])
    shown = (medicine_total(batch.medicine_id) if balance_after == 'medicine'
             else batch.available_quantity if balance_after == 'batch' else int(balance_after))
    mv = PharmacyStockTransaction.all_movements.create(
        medicine=batch.medicine, batch=batch, transaction_type=tx_type, quantity_delta=delta, balance_after=shown,
        reference_type=reference_type, reference_id=reference_id, reason_or_notes=notes, performed_by=user,
        location=bal.location, location_balance_after=bal.quantity)
    # a narcotic's every stock change is in the register; given details also write one for H1 / X, and for a
    # witnessed count that corrects only the register (stock already equal to the count)
    mv.register_entry = (_register(batch, delta, bal.quantity, user, register)
                         if register is not None or (delta and batch.medicine.is_narcotic) else None)
    if batch.medicine.is_narcotic and (delta or mv.register_entry):
        from apps.audit.models import AuditLog
        AuditLog.objects.create(action='CONTROLLED_STOCK_MOVED', entity_name='PharmacyStockTransaction', entity_id=str(mv.id),
                                performed_by=user, details={
                                    'medicine': batch.medicine.name, 'batch': batch.batch_number, 'location': bal.location.code,
                                    'type': tx_type, 'quantity': delta, 'balance_after': bal.quantity,
                                    'register_entry': mv.register_entry.entry_number if mv.register_entry else '',
                                    'witness': (mv.register_entry.witness_staff.get_full_name() or mv.register_entry.witness_staff.username)
                                    if mv.register_entry else '', 'reference': f'{reference_type} {reference_id or ""}'.strip(),
                                    'checked_rights_of': str((access_user or user).id)})
    return mv


def take(batch, qty, tx_type, **kw):
    """Take `qty` out (dispense, sale, issue, transfer out, write-off). Two people can never take the same units:
    the balance changes only if the units are still there (the F50 rule).

    With no `location`, Pharmacy takes from its own locations: the batch's home location first, then its counters.
    Returns the (last) movement."""
    if qty <= 0:
        raise StockError('The quantity must be more than zero.')
    if kw.get('location') is not None:
        return move(batch, -qty, tx_type, **kw)
    home = home_location(batch)
    at = {b.location.code: b.quantity for b in StockBalance.objects.filter(
        batch_id=batch.pk, location__code__in=pharmacy_locations(), quantity__gt=0).select_related('location')}
    order = [home.code] + sorted((c for c in at if c != home.code), key=lambda c: -at[c])
    left, mv = qty, None
    with transaction.atomic():
        for code in order:
            q = min(at.get(code, 0), left) if code in at else (left if code == home.code and not at else 0)
            if q <= 0:
                continue
            mv = move(batch, -q, tx_type, location=code, **kw)
            left -= q
            if not left:
                break
        if left:  # not there any more (taken meanwhile, or never at the Pharmacy): refused, nothing changed
            raise StockError(f'Not enough stock of batch {batch.batch_number} at the Pharmacy ({qty - left} of {qty}).')
    return mv


def take_held(batch, qty, tx_type, from_location=None, **kw):
    """Take `qty` (None = all of it) of a batch from the locations that hold it, home location first, never from stock
    in transit. For whole-batch actions (write-off, destroy, return to supplier) on a batch wherever it is: the Central
    Store, the Lab Store, a ward. Each location gets its own movement (and register entry for a narcotic); every
    location's rights are checked. Returns the movements; [] when there is nothing to take.
    from_location: take only from that location (e.g. the store returning it to the supplier). Otherwise a whole-batch
    action (qty None) takes everything; a part is taken from the largest holding first."""
    with transaction.atomic():
        ensure_opened(batch)
        home = home_location(batch)
        bals = StockBalance.objects.select_for_update().filter(batch_id=batch.pk, quantity__gt=0).exclude(location__code=TRANSIT)
        if from_location:
            bals = bals.filter(location__code=from_location if isinstance(from_location, str) else from_location.code)
        bals = list(bals.select_related('location'))
        bals.sort(key=lambda b: (-b.quantity, b.location_id != home.id))
        held = sum(b.quantity for b in bals)
        want = held if qty is None else int(qty)
        if want > held:
            raise StockError(f'Batch {batch.batch_number} holds {held}; {want} cannot be taken.')
        moves, left = [], want
        for b in bals:
            if left <= 0:
                break
            q = min(b.quantity, left)
            moves.append(move(batch, -q, tx_type, location=b.location, **kw))
            left -= q
        return moves


def put(batch, qty, tx_type, **kw):
    """Put `qty` back in (receipt, restock of a return)."""
    if qty <= 0:
        raise StockError('The quantity must be more than zero.')
    return move(batch, qty, tx_type, **kw)


def count_to(batch, physical_count, tx_type, **kw):
    """A count: the balance becomes the counted quantity; the difference is the movement."""
    return move(batch, 0, tx_type, set_to=int(physical_count), **kw)


def check_batch_rights(batch, user):
    """Raise PermissionError unless `user` may act on every restricted location holding this batch (or, with no
    balance yet, its home location). For changes that move no quantity but decide whether stock can be used
    (quarantine, release): controlled stock stays with Pharmacy staff."""
    _user(user)
    locs = [b.location for b in StockBalance.objects.filter(batch_id=batch.pk).select_related('location', 'location__department')]
    for loc in (locs or [home_location(batch)]):
        if loc.is_restricted:
            check_location_access(user, loc)


def note(batch, tx_type, *, user, reference_type, reference_id=None, notes='', balance_after='medicine'):
    """A movement-history entry that changes no quantity (quarantine, release). Controlled stock: only those with
    rights at the vault."""
    check_batch_rights(batch, user)
    bal = StockBalance.objects.filter(batch_id=batch.pk).select_related('location').first()
    shown = (medicine_total(batch.medicine_id) if balance_after == 'medicine'
             else batch.available_quantity if balance_after == 'batch' else int(balance_after))
    return PharmacyStockTransaction.all_movements.create(
        medicine=batch.medicine, batch=batch, transaction_type=tx_type, quantity_delta=0, balance_after=shown,
        reference_type=reference_type, reference_id=reference_id, reason_or_notes=notes, performed_by=user,
        location=bal.location if bal else None, location_balance_after=bal.quantity if bal else None)


@transaction.atomic
def receive_new_batch(*, user, quantity, tx_type, reference_type, reference_id=None, notes='', register=None,
                      balance_after='medicine', location=None, **batch_fields):
    """Create a batch with no stock, then receive `quantity` into `location` (default its home location in the
    Pharmacy; a controlled drug always goes to the vault): the batch and its stock appear together, and the receipt
    is the batch's first movement (opening figure 0)."""
    _user(user)
    if quantity <= 0:
        raise StockError('The received quantity must be more than zero.')
    batch_fields.setdefault('initial_quantity', quantity)
    batch = PharmacyBatch.all_batches.create(available_quantity=0, **batch_fields)
    loc = home_location(batch) if (location is None or batch.medicine.is_narcotic) else (
        InventoryLocation.objects.get(code=location) if isinstance(location, str) else location)
    StockBalance.objects.create(batch=batch, location=loc, quantity=0, opening_quantity=0)
    mv = put(batch, quantity, tx_type, location=loc, user=user, reference_type=reference_type,
             reference_id=reference_id if reference_id is not None else batch.id, notes=notes, register=register,
             balance_after=balance_after)
    return batch, mv


def check_balances():
    """The end-of-day check. Returns a list of problems (empty = all well):
    every balance = its opening figure + its movements; every batch total = the sum of its balances;
    every batch has a balance; nothing below zero."""
    problems = []
    moves = {(r['batch_id'], r['location_id']): r['s'] for r in PharmacyStockTransaction.all_movements
             .filter(location__isnull=False).values('batch_id', 'location_id').annotate(s=Sum('quantity_delta'))}
    per_batch = {}
    for bal in StockBalance.objects.select_related('batch', 'location'):
        expected = bal.opening_quantity + (moves.get((bal.batch_id, bal.location_id)) or 0)
        if bal.quantity != expected:
            problems.append(f'{bal.batch.batch_number} at {bal.location.code}: balance {bal.quantity}, '
                            f'opening {bal.opening_quantity} + movements = {expected}')
        if bal.quantity < 0:
            problems.append(f'{bal.batch.batch_number} at {bal.location.code}: below zero ({bal.quantity})')
        per_batch[bal.batch_id] = per_batch.get(bal.batch_id, 0) + bal.quantity
    for b in PharmacyBatch.all_batches.only('id', 'batch_number', 'available_quantity'):
        if b.id not in per_batch:
            problems.append(f'{b.batch_number}: no stock balance (made outside the stock service)')
        elif per_batch[b.id] != b.available_quantity:
            problems.append(f'{b.batch_number}: batch total {b.available_quantity}, balances add up to {per_batch[b.id]} '
                            '(changed outside the stock service)')
    return problems
