"""Phase 2b settings (provisional, waiting for the hospital to confirm them). Adds rows only."""
from django.db import migrations

SETTINGS = [
    ('exception_approval_hours', 24,
     'Emergency purchases: approval after the event is due within this many hours; after that it is listed as overdue'),
    ('escalation_hours', {'DEPARTMENT_APPROVER': 24, 'INVENTORY_MANAGER': 24, 'INVENTORY_DEPARTMENT_ADMIN': 48,
                          'FINANCE_AUTHORITY': 72},
     'Approvals waiting longer than this at a level move up one level (the AC6 timer); at the top they are flagged'),
]


def add(apps, schema_editor):
    Setting = apps.get_model('inventory', 'InventorySetting')
    for key, value, desc in SETTINGS:
        Setting.objects.get_or_create(key=key, defaults={'value': value, 'description': desc, 'provisional': True})


def remove(apps, schema_editor):
    apps.get_model('inventory', 'InventorySetting').objects.filter(key__in=[s[0] for s in SETTINGS]).delete()


class Migration(migrations.Migration):
    dependencies = [('inventory', '0009_phase2b_purchasing')]
    operations = [migrations.RunPython(add, remove)]
