"""Phase 1 (M2): the stock service goes live. Opens one balance per existing batch (controlled drugs at the Pharmacy
Vault, everything else at the Pharmacy Store) with opening_quantity = its current quantity, and switches
stock_service_live on. From here StockBalance is the authoritative stock figure. Changes no existing row except the
setting. Reverse: removes the balances it opened (only if no movement has used them yet) and switches it off."""
from django.db import migrations


def go_live(apps, schema_editor):
    Batch = apps.get_model('inventory', 'PharmacyBatch')
    Balance = apps.get_model('inventory', 'StockBalance')
    Location = apps.get_model('inventory', 'InventoryLocation')
    Setting = apps.get_model('inventory', 'InventorySetting')
    store, vault = Location.objects.get(code='PH-STORE'), Location.objects.get(code='PH-VAULT')
    have = set(Balance.objects.values_list('batch_id', flat=True))
    Balance.objects.bulk_create([
        Balance(batch_id=b.id, location=vault if b.medicine.is_narcotic else store, quantity=b.available_quantity,
                reserved_quantity=0, opening_quantity=b.available_quantity)
        for b in Batch.objects.select_related('medicine').exclude(id__in=have)])
    Setting.objects.filter(key='stock_service_live').update(value=True)


def go_back(apps, schema_editor):
    Movement = apps.get_model('inventory', 'PharmacyStockTransaction')
    if Movement.objects.filter(location__isnull=False).exists():
        raise RuntimeError('Stock has moved through the stock service since it went live; restore the M0 backup instead.')
    apps.get_model('inventory', 'StockBalance').objects.all().delete()
    apps.get_model('inventory', 'InventorySetting').objects.filter(key='stock_service_live').update(value=False)


class Migration(migrations.Migration):
    dependencies = [('inventory', '0005_movement_location')]
    operations = [migrations.RunPython(go_live, go_back)]
