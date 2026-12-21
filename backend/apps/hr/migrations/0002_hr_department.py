"""The HR department record (so HR appears in Hospital Admin › Departments). Schema and reference data only: worker
records are never created by a migration (hr_backfill is a separate, approved command)."""
from django.db import migrations


def add(apps, schema_editor):
    Department = apps.get_model('organization', 'Department')
    Department.objects.get_or_create(code='HR', defaults={'name': 'Human Resources', 'department_type': 'ADMINISTRATIVE'})


class Migration(migrations.Migration):
    dependencies = [('hr', '0001_initial'), ('organization', '0010_campus_structure')]
    operations = [migrations.RunPython(add, migrations.RunPython.noop)]
