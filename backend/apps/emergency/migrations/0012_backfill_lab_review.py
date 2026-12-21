"""Emergency lab tests accepted before 9 Nov 2026 that were not in the catalogue (left as a note): put them in front of
the Lab for review, so none of them stays silently unconfirmed."""
from django.db import migrations


def forwards(apps, schema_editor):
    EdOrder = apps.get_model('emergency', 'EdOrder')
    EdOrder.objects.filter(kind='LAB', lab_order__isnull=True, lab_review='', link_note__icontains='catalog').exclude(
        status='CANCELLED').update(lab_review='NEEDS_REVIEW', link_note='Not in the Lab catalog: not confirmed, waiting for Lab review.')


class Migration(migrations.Migration):
    dependencies = [('emergency', '0011_ed_lab_review')]
    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
