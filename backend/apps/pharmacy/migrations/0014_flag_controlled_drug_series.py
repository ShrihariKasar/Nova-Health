"""The controlled-drug series (MED-CD-...) are all controlled: register entry and witness, never sold OTC (F57).
Midazolam, Alprazolam 0.5 mg, Clonazepam and Tramadol in that series were seeded unflagged, so OTC could sell them."""
from django.db import migrations


def flag(apps, schema_editor):
    apps.get_model('pharmacy', 'PharmacyMedicine').objects.filter(item_code__startswith='MED-CD-', is_narcotic=False).update(is_narcotic=True)


class Migration(migrations.Migration):
    dependencies = [('pharmacy', '0013_otc_discount_policy')]
    operations = [migrations.RunPython(flag, migrations.RunPython.noop)]
