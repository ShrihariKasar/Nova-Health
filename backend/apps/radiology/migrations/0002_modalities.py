"""The four launch modalities (radiology plan §0): reference data, not demo data."""
from django.db import migrations

MODALITIES = [('XR', 'X-ray', False), ('US', 'Ultrasound', True), ('CT', 'CT scan', False), ('MR', 'MRI', False)]


def add(apps, schema_editor):
    Modality = apps.get_model('radiology', 'Modality')
    for code, name, pndt in MODALITIES:
        Modality.objects.get_or_create(code=code, defaults={'name': name, 'pndt': pndt})


class Migration(migrations.Migration):
    dependencies = [('radiology', '0001_initial')]
    operations = [migrations.RunPython(add, migrations.RunPython.noop)]
