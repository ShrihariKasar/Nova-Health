"""The OT store (sutures, gauze, drapes, implants): stocked from Central Inventory by requisition, used per case
(ot-plan Phase 7). Provisional until the hospital confirms it, like the other department stores."""
from django.db import migrations


def add(apps, schema_editor):
    Department = apps.get_model('organization', 'Department')
    Location = apps.get_model('inventory', 'InventoryLocation')
    dept, _ = Department.objects.get_or_create(code='SURGERY', defaults={'name': 'General Surgery'})
    Location.objects.get_or_create(code='OT-STORE', defaults={'name': 'OT Store', 'department': dept,
                                                               'location_type': 'DEPARTMENT_STORE', 'provisional': True})


class Migration(migrations.Migration):
    dependencies = [('ot', '0008_phase7_charges'), ('inventory', '0007_phase2_requisitions_transfers')]
    operations = [migrations.RunPython(add, migrations.RunPython.noop)]
