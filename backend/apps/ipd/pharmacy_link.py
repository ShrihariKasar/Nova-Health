"""IPD → Pharmacy (review checkpoint B, step 2): ward indents and ward drug returns.
A ward indent is the ward's request for medicines; it becomes a
Pharmacy IPD order, and Pharmacy's issue (PharmacyIPDService.issue_to_ward: FEFO stock, the admission's running bill)
is the only way medicines leave the store. IPD never marks an indent dispensed on its own.

* create_indent: items must be existing formulary medicines (id, item code or exact name). An unknown name is refused,
  never added to the formulary. Prices are the formulary's, not the screen's.
* dispense_indent: issues the linked Pharmacy order; Pharmacy's issue then updates the indent (sync_indents_for_order).
* Bedside doses come from IPD's medication orders (e-MAR schedule); a Pharmacy issue for an indent adds no MAR rows,
  so a nurse never sees a dose twice."""
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.inventory.models import PharmacyMedicine

from .models import IndentPriority, IndentStatus, InpatientMedicationOrder, WardMedicationIndent, WardMedicationIndentItem

PHARMACY_PRIORITY = {IndentPriority.STAT_EMERGENCY: 'STAT', IndentPriority.URGENT: 'URGENT'}


class IndentError(ValueError):
    pass


def resolve_medicine(item, med_order=None):
    """The formulary medicine an indent line asks for, or IndentError. Never creates one."""
    if med_order is not None and med_order.medicine_id and med_order.medicine.is_active:
        return med_order.medicine
    med_id = item.get('medicineId') or item.get('medicine_id')
    if med_id:
        med = PharmacyMedicine.objects.filter(id=med_id, is_active=True).first()
        if med:
            return med
        raise IndentError('A medicine on this indent is not in the active formulary.')
    name = (item.get('medicineName') or item.get('medicine_name') or '').strip()
    if not name:
        raise IndentError('Each indent line needs a medicine.')
    med = (PharmacyMedicine.objects.filter(item_code__iexact=name, is_active=True).first()
           or PharmacyMedicine.objects.filter(name__iexact=name, is_active=True).first())
    if not med:
        raise IndentError(f'"{name}" is not in the pharmacy formulary. Choose a formulary medicine or ask Pharmacy to add it.')
    return med


def create_indent(admission, user, items, priority=IndentPriority.ROUTINE, notes='', ward=None):
    from apps.pharmacy.services import PharmacyClinicalHandoffService
    if not items:
        raise IndentError('An indent needs at least one medicine.')
    lines = []
    for itm in items:
        qty = int(itm.get('quantityRequested') or itm.get('quantity_requested') or 1)
        if qty <= 0:
            raise IndentError('Quantities must be at least 1.')
        order_id = itm.get('medicationOrderId') or itm.get('medication_order_id')
        med_order = InpatientMedicationOrder.objects.filter(id=order_id, admission=admission).select_related('medicine').first() if order_id else None
        lines.append((resolve_medicine(itm, med_order), qty, itm, med_order))

    ward = ward or admission.current_ward
    with transaction.atomic():
        indent = WardMedicationIndent.objects.create(admission=admission, ward=ward, requested_by=user, priority=priority,
                                                     status=IndentStatus.SUBMITTED, notes=notes or '', total_cost=Decimal('0.00'))
        total = Decimal('0.00')
        for med, qty, itm, med_order in lines:
            price = Decimal(str(med.unit_price))
            WardMedicationIndentItem.objects.create(
                indent=indent, medication_order=med_order, medicine=med, medicine_name=med.name,
                dosage=itm.get('dosage') or '1 unit', route=itm.get('route') or 'ORAL',
                quantity_requested=qty, unit_price=price, line_total=price * qty, status='PENDING')
            total += price * qty
        # Pharmacy's own entry point: a pending IPD requisition (no stock or billing until Pharmacy issues it)
        order = PharmacyClinicalHandoffService.create_dispense_order_from_inpatient(
            admission, user,
            [{'medicationName': med.item_code, 'quantity': qty, 'dosage': itm.get('dosage') or '1 unit',
              'frequency': 'Ward indent', 'durationDays': 1} for med, qty, itm, _ in lines],
            ward_name=ward.name if ward else None, priority=PHARMACY_PRIORITY.get(priority, 'ROUTINE'))
        order.bed_number = admission.bed.bed_number if admission.bed else order.bed_number
        order.save(update_fields=['bed_number'])
        indent.total_cost = total
        indent.pharmacy_order = order
        indent.save(update_fields=['total_cost', 'pharmacy_order'])
    return indent


def dispense_indent(indent, user, data=None):
    """Issue the indent through Pharmacy (stock, running bill). Returns the refreshed indent."""
    from apps.pharmacy.services import PharmacyIPDService
    if not indent.pharmacy_order_id:
        raise IndentError(f'{indent.indent_number} was raised before the Pharmacy link and has no Pharmacy order. Raise a new indent.')
    if indent.status == IndentStatus.CANCELLED:
        raise IndentError(f'{indent.indent_number} is cancelled.')
    PharmacyIPDService.issue_to_ward(indent.pharmacy_order_id, user, data or {})
    indent.refresh_from_db()
    return indent


def sync_indents_for_order(order, user):
    """Called by Pharmacy's issue: the ward indent(s) behind this order show what was actually issued."""
    issued = {line.medicine_id: line.dispensed_quantity for line in order.items.all()}
    for indent in order.ward_indents.all():
        partial = False
        for item in indent.items.all():
            got = min(issued.get(item.medicine_id, 0), item.quantity_requested)
            partial = partial or got < item.quantity_requested
            item.quantity_dispensed = got
            item.status = 'DISPENSED' if got >= item.quantity_requested else ('PARTIAL' if got else 'NOT_ISSUED')
            item.save(update_fields=['quantity_dispensed', 'status', 'line_total'])
        indent.status = IndentStatus.PARTIALLY_DISPENSED if partial else IndentStatus.DISPENSED
        indent.dispensed_at = timezone.now()
        indent.dispensed_by = user
        indent.save(update_fields=['status', 'dispensed_at', 'dispensed_by'])


# ---------------------------------------------------------------- ward drug returns (checkpoint B, step 2b)
#
# A return gives back units Pharmacy issued to this admission. Accepting it is Pharmacy's step: sealed units go back
# into the batch they were issued from (inventory.stock.put) and the admission's running bill gets the credit; an
# opened or damaged pack is recorded as non-returnable (no restock, no credit), as Pharmacy's own return rule does.

def _issued(admission, medicine):
    """(units issued, unit price charged, issue stock movements newest first) for this medicine on this admission."""
    from apps.inventory.models import PharmacyStockTransaction
    from apps.pharmacy.models import PharmacyDispenseOrderItem
    lines = list(PharmacyDispenseOrderItem.objects.filter(
        dispense_order__admission=admission, dispense_order__status='DISPENSED', medicine=medicine, dispensed_quantity__gt=0)
        .select_related('dispense_order').order_by('-dispense_order__dispensed_at'))
    issued = sum(line.dispensed_quantity for line in lines)
    price = lines[0].unit_price if lines else Decimal('0.00')
    moves = list(PharmacyStockTransaction.objects.filter(
        reference_type='IPD_WARD_ISSUE', reference_id__in=[line.dispense_order_id for line in lines], medicine=medicine,
        quantity_delta__lt=0).select_related('batch').order_by('-created_at'))
    return issued, price, moves


def _returned(admission, medicine, exclude_id=None):
    from django.db.models import Sum
    from .models import DrugReturnStatus, InpatientDrugReturn
    qs = InpatientDrugReturn.objects.filter(admission=admission, medicine=medicine).exclude(status=DrugReturnStatus.REJECTED_DESTROYED)
    if exclude_id:
        qs = qs.exclude(id=exclude_id)
    return qs.aggregate(n=Sum('quantity_returned'))['n'] or 0


def create_return(admission, user, data):
    from .models import DrugReturnReason, DrugReturnStatus, InpatientDrugReturn
    med = resolve_medicine(data)
    qty = int(data.get('quantityReturned') or data.get('quantity_returned') or 0)
    if qty <= 0:
        raise IndentError('The quantity returned must be at least 1.')
    issued, price, _ = _issued(admission, med)
    if not issued:
        raise IndentError(f'{med.name} was not issued by Pharmacy to {admission.admission_number}; only issued medicine can be returned.')
    left = issued - _returned(admission, med)
    if qty > left:
        raise IndentError(f'Only {left} unit(s) of {med.name} can still be returned ({issued} issued to this admission).')
    return InpatientDrugReturn.objects.create(
        admission=admission, ward=admission.current_ward, returned_by=user, medicine=med, medicine_name=med.name,
        quantity_returned=qty, unit_price=price, credit_amount=price * qty,
        return_reason=data.get('returnReason') or data.get('return_reason') or DrugReturnReason.MEDICATION_CHANGED,
        condition_verified=str(data.get('conditionVerified', data.get('condition_verified', True))).lower() in ('true', '1', 'yes'),
        status=DrugReturnStatus.SUBMITTED)


def accept_return(drug_return, user):
    """Pharmacy accepts a ward return: restock into the issuing batch(es) and credit the running bill, once."""
    from apps.accounts.models import RoleType
    from apps.billing.models import IPDRunningLedger, IPDRunningLedgerItemType
    from apps.inventory import stock
    from apps.inventory.models import StockTransactionType
    from .models import DrugReturnStatus, InpatientDrugReturn

    if getattr(user, 'role', None) not in (RoleType.PHARMACIST, RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN):
        raise PermissionError('Ward returns are accepted by Pharmacy.')
    with transaction.atomic():
        r = InpatientDrugReturn.objects.select_for_update().select_related('admission', 'medicine').get(pk=drug_return.pk)
        if r.status != DrugReturnStatus.SUBMITTED:
            raise IndentError(f'{r.return_number} has already been processed ({r.get_status_display()}).')
        if not r.medicine_id:
            raise IndentError(f'{r.return_number} names no formulary medicine; it was raised before the Pharmacy link.')
        r.received_by_pharmacist, r.credited_at = user, timezone.now()
        if not r.condition_verified:
            r.status, r.credit_amount = DrugReturnStatus.REJECTED_DESTROYED, Decimal('0.00')
            r.save(update_fields=['status', 'credit_amount', 'received_by_pharmacist', 'credited_at'])
            return r
        issued, _, moves = _issued(r.admission, r.medicine)
        if r.quantity_returned > issued - _returned(r.admission, r.medicine, exclude_id=r.id):
            raise IndentError(f'More {r.medicine.name} is being returned than was issued to this admission.')
        remaining = r.quantity_returned
        for mv in moves:                       # back into the batches it was issued from, newest issue first
            if remaining <= 0:
                break
            put = min(remaining, -mv.quantity_delta)
            stock.put(mv.batch, put, StockTransactionType.RETURN_RESTOCK, user=user, reference_type='IPD_WARD_RETURN',
                      reference_id=r.id, notes=f'Ward return {r.return_number} · {r.admission.admission_number}')
            remaining -= put
        if remaining > 0:
            raise IndentError(f'The issuing batch for {r.medicine.name} could not be found; Pharmacy must restock it manually.')
        IPDRunningLedger.objects.create(
            admission=r.admission, date=timezone.localdate(), item_type=IPDRunningLedgerItemType.PHARMACY_ISSUE,
            service_code=r.medicine.item_code, description=f'Return credit · {r.medicine.name} · {r.return_number}',
            quantity=r.quantity_returned, unit_price=r.unit_price, amount=-r.credit_amount, reference_id=str(r.id))
        r.status = DrugReturnStatus.ACCEPTED_CREDITED
        r.credit_note_reference = f'CN-PHARM-{r.return_number}'
        r.save(update_fields=['status', 'credit_note_reference', 'received_by_pharmacist', 'credited_at'])
    return r
