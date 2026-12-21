"""Phase 3, M4 and M5. Adds rows and links only; no stock is created and no quantity changes.

M4 (one supplier list): each Pharmacy supplier is linked to the Accounts vendor record with the same name; each Lab
    stock item's supplier text is matched to a Pharmacy supplier by name. Anything without an exact match is left
    empty and listed (GET /api/v1/inventory/suppliers/unmatched) for a person to resolve. Nothing is invented.
M5 (Lab items join): each Lab stock item becomes an item in the hospital list (reagent / consumable / calibrator, not
    billable) and is linked to it. Its old quantity becomes an opening-stock COUNT at the Lab Store waiting for the Lab
    Admin, who enters the physically counted quantity and approves it; only then does stock appear in the ledger.
"""
from decimal import Decimal

from django.db import migrations

TYPE = {'reagent': 'REAGENT', 'consumable': 'CONSUMABLE', 'calibrator': 'CALIBRATOR'}


def forward(apps, schema_editor):
    Supplier = apps.get_model('inventory', 'PharmacySupplier')
    Vendor = apps.get_model('accounting', 'VendorMirror')
    Item = apps.get_model('inventory', 'PharmacyMedicine')
    Location = apps.get_model('inventory', 'InventoryLocation')
    Count = apps.get_model('inventory', 'OpeningCount')
    LabItem = apps.get_model('lab', 'LabStockItem')

    for s in Supplier.objects.filter(accounts_vendor__isnull=True):  # M4: exact name only
        v = Vendor.objects.filter(name__iexact=s.name.strip()).first()
        if v:
            Supplier.objects.filter(pk=s.pk).update(accounts_vendor=v)

    lab_store = Location.objects.get(code='LAB-STORE')
    taken = set(Item._default_manager.filter(item_code__startswith='LAB-').values_list('item_code', flat=True))
    n = 0
    for li in LabItem._default_manager.filter(inventory_item__isnull=True).order_by('created_at', 'name'):
        n += 1
        while f'LAB-{n:03d}' in taken:
            n += 1
        code = f'LAB-{n:03d}'
        taken.add(code)
        # unit cost unknown: old Lab purchases are priced per pack while stock is counted per unit, so no cost is
        # derived from them (it would be invented). 0 = not known; real costs arrive with goods receipts.
        cost = Decimal('0')
        supplier = Supplier.objects.filter(name__iexact=(li.supplier or '').strip()).first() if (li.supplier or '').strip() else None
        item = Item._default_manager.create(
            item_code=code, name=li.name[:200], category='OTHER', unit_of_measure=(li.unit or 'unit')[:20],
            item_type=TYPE.get((li.category or '').strip().lower(), 'REAGENT'), is_billable=False, requires_prescription=False,
            schedule='NA', unit_price=0, cost_price=cost, reorder_level=max(li.reorder_at or 0, 0),
            reorder_quantity=max((li.max_level or 0) - (li.reorder_at or 0), 1), default_supplier=supplier)
        LabItem._default_manager.filter(pk=li.pk).update(inventory_item=item)
        if (li.on_hand or 0) > 0:
            Count.objects.create(item=item, location=lab_store, proposed_quantity=li.on_hand, lot=li.lot or '',
                                 expiry_date=li.expiry, unit_cost=cost, source=f'Lab stock list (LabStockItem {li.pk})')


def backward(apps, schema_editor):
    Count = apps.get_model('inventory', 'OpeningCount')
    if Count.objects.exclude(status='PENDING').exists():
        raise RuntimeError('Lab opening counts have been decided; restore the pre-phase-3 backup instead.')
    Count.objects.all().delete()
    LabItem = apps.get_model('lab', 'LabStockItem')
    ids = list(LabItem._default_manager.exclude(inventory_item__isnull=True).values_list('inventory_item_id', flat=True))
    LabItem._default_manager.update(inventory_item=None)
    apps.get_model('inventory', 'PharmacyMedicine')._default_manager.filter(id__in=ids).delete()
    apps.get_model('inventory', 'PharmacySupplier').objects.update(accounts_vendor=None)


class Migration(migrations.Migration):
    dependencies = [('inventory', '0011_phase3_lab_joins'), ('lab', '0012_phase3_lab_joins')]
    operations = [migrations.RunPython(forward, backward)]
