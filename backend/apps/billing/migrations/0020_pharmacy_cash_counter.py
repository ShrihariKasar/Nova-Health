"""Rule E / F31: the pharmacy takes payment at a Billing counter located in the pharmacy."""
from django.db import migrations


def add_counter(apps, schema_editor):
    BillingCounter = apps.get_model('billing', 'BillingCounter')
    for code, name in (('PHARM-01', 'Pharmacy Cash Counter 1'), ('PHARM-02', 'Pharmacy Cash Counter 2')):
        BillingCounter.objects.get_or_create(code=code, defaults={'name': name, 'station_location': 'PHARMACY'})


class Migration(migrations.Migration):
    dependencies = [('billing', '0019_manual_charge_approval')]
    operations = [migrations.RunPython(add_counter, migrations.RunPython.noop)]
