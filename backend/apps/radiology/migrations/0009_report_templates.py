"""One starter report template per modality: structured headings, free text in each (§8 Q8 open: the Radiology Admin
edits or replaces them)."""
from django.db import migrations

SECTIONS = [{'key': 'clinical', 'label': 'Clinical details', 'required': False},
            {'key': 'technique', 'label': 'Technique', 'required': False},
            {'key': 'findings', 'label': 'Findings', 'required': True},
            {'key': 'impression', 'label': 'Impression', 'required': True}]


def add(apps, schema_editor):
    Template = apps.get_model('radiology', 'ReportTemplate')
    for code, name in (('XR', 'X-ray'), ('US', 'Ultrasound'), ('CT', 'CT'), ('MR', 'MRI')):
        if not Template.objects.filter(modality_id=code, study__isnull=True).exists():
            Template.objects.create(name=f'{name} report (starter)', modality_id=code, sections=SECTIONS)


class Migration(migrations.Migration):
    dependencies = [('radiology', '0008_reporting')]
    operations = [migrations.RunPython(add, migrations.RunPython.noop)]
