"""Opening pharmacy stock (Phase 7 decision, 17 Nov 2026): the medicines already on the pharmacy's shelves when the
hospital starts. Allowed only BEFORE go-live: afterwards stock comes in only by buying through the system (request ->
purchase order -> goods receipt). Each row becomes a batch received with the stock type "Opening stock", exactly as a
goods receipt receives one (Pharmacy Store; controlled drugs to the vault, with their register entry). A medicine whose
selling price is still 0 takes the MRP given here. Preview first, all-or-nothing, recorded in the audit trail."""
import calendar
import datetime
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import RoleType
from apps.audit.models import AuditLog

COLUMNS = [('code', True, 'the medicine code from your medicine list'), ('batch', True, 'batch number on the pack'),
           ('expiry', True, 'YYYY-MM-DD, DD/MM/YYYY or MM/YYYY'), ('quantity', True, 'units on the shelf (tablets, vials ...)'),
           ('mrp', True, 'MRP per unit in rupees'), ('cost', False, 'purchase cost per unit (for the stock value)'),
           ('mfg_date', False, 'YYYY-MM-DD, optional')]
KIND = {'title': 'Opening pharmacy stock', 'modules': ['PHARMACY'], 'departments': ['PHARMACY', 'INVENTORY'],
        'roles': [RoleType.INVENTORY_MANAGER, RoleType.PHARMACIST], 'columns': COLUMNS}
EXAMPLE = ['AZI500', 'B2231', '2027-03-31', '200', '12.50', '9.00', '']


def locked():
    """Opening stock is taken once, before the hospital goes live."""
    from .models import HospitalSetup
    s = HospitalSetup.objects.first()
    return bool(s and s.live_at)


def can_store(user):
    """Only the pharmacy puts stock on its shelves: pharmacists, the Pharmacy Admin and store roles (stock rights at the
    Pharmacy Store). The Hospital Admin sees the line but does not enter the stock."""
    from apps.inventory.access import check_location_access
    try:
        return bool(check_location_access(user, 'PH-STORE'))
    except Exception:
        return False


def count():
    from apps.inventory.models import PharmacyBatch
    return PharmacyBatch.objects.filter(grn_reference='OPENING').count()


def _date(v, label):
    s = str(v or '').strip()
    for fmt in ('%Y-%m-%d', '%d/%m/%Y', '%d-%m-%Y', '%m/%Y', '%Y-%m'):
        try:
            d = datetime.datetime.strptime(s, fmt).date()
        except ValueError:
            continue
        if fmt in ('%m/%Y', '%Y-%m'):   # month only, as printed on packs: the last day of that month
            d = d.replace(day=calendar.monthrange(d.year, d.month)[1])
        return d
    raise ValueError(f'{label} must be a date like 2027-03-31.')


def _money(v, label, required=True):
    s = str(v or '').strip()
    if not s:
        if required:
            raise ValueError(f'{label} is empty.')
        return None
    try:
        m = Decimal(s)
    except InvalidOperation:
        raise ValueError(f'{label} must be a number.')
    if m < 0:
        raise ValueError(f'{label} cannot be negative.')
    return m.quantize(Decimal('0.01'))


def run(user, rows, dry_run, error_cls, int_of):
    from apps.inventory import stock
    from apps.inventory.models import BatchStatus, PharmacyBatch, PharmacyMedicine, StockTransactionType
    if locked():
        raise error_cls('The hospital is live: opening stock is closed. New stock comes in through purchase orders and goods receipts.')
    if not can_store(user):
        raise error_cls('Opening stock is entered by the pharmacy (a pharmacist or the Pharmacy Admin), who have stock rights at the Pharmacy Store.', 403)
    if not rows:
        raise error_cls('The file has no rows to import.')
    today = timezone.localdate()
    meds = {m.item_code.upper(): m for m in PharmacyMedicine.objects.filter(item_type='MEDICINE')}
    taken = {(b.medicine_id, b.batch_number.upper()) for b in PharmacyBatch.all_batches.only('medicine_id', 'batch_number')}
    out, seen = [], set()
    for n, r in enumerate(rows, start=2):
        code, batch = str(r.get('code', '')).strip().upper(), str(r.get('batch', '')).strip().upper()[:100]
        row = {'line': n, 'code': code, 'name': '', 'action': 'ERROR', 'message': ''}
        try:
            med = meds.get(code)
            if not code:
                raise ValueError('The code is empty.')
            if not med:
                raise ValueError('Not in your medicine list: add the medicine first (Medicines: upload or starter list).')
            row['name'] = med.name
            if not batch:
                raise ValueError('The batch number is empty.')
            if (code, batch) in seen:
                raise ValueError('The same medicine and batch appear twice in the file.')
            seen.add((code, batch))
            if (med.id, batch) in taken:
                raise ValueError('This batch is already in stock.')
            expiry = _date(r.get('expiry'), 'Expiry')
            if expiry <= today:
                raise ValueError('Already expired: expired stock is not taken in.')
            mfg = _date(r.get('mfg_date'), 'Manufacturing date') if r.get('mfg_date') else None
            if mfg and (mfg > today or mfg >= expiry):
                raise ValueError('The manufacturing date must be before today and before the expiry.')
            qty = int_of(r.get('quantity'), 'Quantity')
            if not qty:
                raise ValueError('The quantity must be more than zero.')
            mrp = _money(r.get('mrp'), 'MRP')
            if not mrp:
                raise ValueError('The MRP must be more than zero.')
            cost = _money(r.get('cost'), 'Cost', required=False)
            if cost is not None and cost > mrp:
                raise ValueError('The cost is higher than the MRP.')
            notes = []
            if med.is_narcotic:
                notes.append('controlled drug: goes to the vault, with its register entry')
            if not med.unit_price:
                notes.append(f'selling price set to the MRP (Rs. {mrp})')
            row.update(action='NEW', message='; '.join(notes), quantity=qty, expiry=expiry.isoformat())
            row['_data'] = (med, batch, expiry, mfg, qty, mrp, cost)
        except ValueError as e:
            row['message'] = str(e)
        out.append(row)
    summary = {a: sum(1 for x in out if x['action'] == a) for a in ('NEW', 'UPDATE', 'UNCHANGED', 'ERROR')}
    result = {'kind': 'OPENING_STOCK', 'dryRun': dry_run, 'starter': False, 'summary': summary,
              'units': sum(x.get('quantity', 0) for x in out if x['action'] == 'NEW'),
              'rows': [{k: v for k, v in r.items() if k != '_data'} for r in out]}
    if dry_run:
        return result
    if summary['ERROR']:
        raise error_cls(f"{summary['ERROR']} row(s) have errors; nothing was saved. Fix them and upload again.")
    with transaction.atomic():
        for r in out:
            med, batch, expiry, mfg, qty, mrp, cost = r['_data']
            if not med.unit_price:
                PharmacyMedicine.objects.filter(pk=med.pk).update(unit_price=mrp)
                med.unit_price = mrp
                # the price also goes to Billing's Tariff master (update() skips the save signal that normally does it)
                from apps.billing.services import DepartmentTariffSyncService
                DepartmentTariffSyncService.sync_pharmacy_medicine_tariff(med)
            stock.receive_new_batch(
                user=user, quantity=qty, tx_type=StockTransactionType.OPENING_STOCK, reference_type='OPENING_STOCK_IMPORT',
                notes=f'Opening stock on the shelf when the hospital started (batch {batch})',
                register={'prescribing_doctor_name': 'Opening stock', 'doctor_license_number': 'OPENING-COUNT',
                          'witness_role': 'Pharmacy In-Charge', 'entry_prefix': 'CDR-'} if med.is_narcotic else None,
                medicine=med, batch_number=batch, manufacturing_date=mfg or (today - datetime.timedelta(days=30)), expiry_date=expiry,
                initial_quantity=qty, cost_price=cost if cost is not None else mrp, mrp_price=mrp, storage_location='Pharmacy Store',
                is_quarantined=False, status=BatchStatus.ACTIVE, grn_reference='OPENING', received_by=user)
        AuditLog.objects.create(action='OPENING_STOCK_IMPORTED', entity_name='inventory.PharmacyBatch', entity_id='OPENING_STOCK',
                                performed_by=user, details={'batches': summary['NEW'], 'units': result['units']})
    return result
