"""Bed-management Phase 2 (decision 10 Nov 2026): Housekeeping is its own department, so it can serve every area
(IPD bed cleaning first). Made once; an existing HOUSEKEEPING department is left as it is."""
from django.db import migrations


def create(apps, schema_editor):
    Department = apps.get_model('organization', 'Department')
    Department.objects.get_or_create(code='HOUSEKEEPING', defaults={
        'name': 'Housekeeping', 'department_type': 'SUPPORT',
        'description': 'Cleaning of beds and clinical areas: IPD wards first, then OT, Emergency and OPD.'})


class Migration(migrations.Migration):
    dependencies = [('organization', '0018_housekeepingassignment')]
    operations = [migrations.RunPython(create, migrations.RunPython.noop)]
