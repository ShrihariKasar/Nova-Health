"""Phase 7: the ED stock locations — ED-STORE (department store) and ED-CRASH (the crash cart) — under the EMERGENCY
department, provisional until the hospital confirms them (decision 3: crash-cart / ED stock as separately identifiable
locations; Inventory keeps replenishment). Skipped where the department does not exist yet (seed_emergency_logins
creates them with it). Adds rows only."""
from django.db import migrations

LOCATIONS = [('ED-STORE', 'Emergency Store', 'DEPARTMENT_STORE'), ('ED-CRASH', 'Emergency Crash Cart', 'WARD')]


def add(apps, schema_editor):
    dept = apps.get_model('organization', 'Department').objects.filter(code='EMERGENCY').first()
    if not dept:
        return
    Location = apps.get_model('inventory', 'InventoryLocation')
    for code, name, kind in LOCATIONS:
        Location.objects.get_or_create(code=code, defaults={'name': name, 'department': dept, 'location_type': kind,
                                                            'provisional': True})


class Migration(migrations.Migration):
    dependencies = [('emergency', '0008_ed_tariffs_counter'), ('inventory', '0008_phase2_setup')]
    operations = [migrations.RunPython(add, migrations.RunPython.noop)]
