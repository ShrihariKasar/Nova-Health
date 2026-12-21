"""Phase 5 (prepared, switched off). Adds rows only: the production-approval switch (off) and one EMPTY mapping row per
posting role. No account code or cost centre is chosen here (Accounts answers Q2–Q5)."""
from django.db import migrations

ROLES = ['STOCK', 'GRNI', 'COST_OF_ISSUES', 'CONSUMPTION_EXPENSE', 'WRITE_OFF_EXPENSE', 'STOCK_ADJUSTMENT', 'PURCHASE_RETURNS',
         'OPENING_BALANCE']


def add(apps, schema_editor):
    Setting = apps.get_model('inventory', 'InventorySetting')
    Map = apps.get_model('inventory', 'InventoryPostingMap')
    Setting.objects.get_or_create(key='postings_production_approved', defaults={
        'value': False, 'provisional': False,
        'description': 'Accounts has approved Q2–Q5, the posting policy and a full reconciliation test period. Until then only '
                       'TEST-INV- accounts can be posted to. No code switches this on.'})
    for r in ROLES:
        Map.objects.get_or_create(role=r)


def remove(apps, schema_editor):
    apps.get_model('inventory', 'InventorySetting').objects.filter(key='postings_production_approved').delete()
    apps.get_model('inventory', 'InventoryPostingMap').objects.filter(account__isnull=True).delete()


class Migration(migrations.Migration):
    dependencies = [('inventory', '0014_phase5_prepared')]
    operations = [migrations.RunPython(add, remove)]
