"""The Radiology store (contrast media, films, gel, syringes): stocked from Central Inventory by requisition, used per
scan. Provisional until the hospital confirms it, like the other department stores."""
from django.db import migrations


def add(apps, schema_editor):
    Department = apps.get_model('organization', 'Department')
    Location = apps.get_model('inventory', 'InventoryLocation')
    dept = Department.objects.get(code='RADIOLOGY')
    Location.objects.get_or_create(code='RAD-STORE', defaults={'name': 'Radiology Store', 'department': dept,
                                                                'location_type': 'DEPARTMENT_STORE', 'provisional': True})


class Migration(migrations.Migration):
    dependencies = [('radiology', '0006_scan_execution'), ('radiology', '0003_department'),
                    ('inventory', '0007_phase2_requisitions_transfers')]  # adds InventoryLocation.provisional
    operations = [migrations.RunPython(add, migrations.RunPython.noop)]
