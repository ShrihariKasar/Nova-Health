"""The Radiology department record, so a Department Admin can be assigned to it."""
from django.db import migrations


def add(apps, schema_editor):
    Department = apps.get_model('organization', 'Department')
    Department.objects.get_or_create(code='RADIOLOGY', defaults={'name': 'Radiology & Imaging', 'department_type': 'DIAGNOSTIC'})


class Migration(migrations.Migration):
    dependencies = [('radiology', '0002_modalities'), ('organization', '0010_campus_structure')]
    operations = [migrations.RunPython(add, migrations.RunPython.noop)]
