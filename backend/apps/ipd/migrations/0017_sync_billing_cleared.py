"""Billing clearances given before the two desks were linked: show them on the ward's discharge as well, so the
ward does not wait for a Billing step already done (billing.FinancialDischargeClearance -> ipd.DischargeGateClearance)."""
from django.db import migrations


def forwards(apps, schema_editor):
    Gate = apps.get_model('ipd', 'DischargeGateClearance')
    Financial = apps.get_model('billing', 'FinancialDischargeClearance')
    for f in Financial.objects.filter(clearance_status__in=['CLEARED', 'OVERRIDDEN']):
        gate = Gate.objects.filter(admission_id=f.admission_id, billing_cleared=False).first()
        if gate:
            gate.billing_cleared, gate.billing_cleared_by_id, gate.billing_cleared_at = True, f.cleared_by_id, f.cleared_at
            gate.save(update_fields=['billing_cleared', 'billing_cleared_by', 'billing_cleared_at'])


class Migration(migrations.Migration):
    dependencies = [
        ('ipd', '0016_discharge_summary_author'),
        ('billing', '0023_ipdrunningledger_cycle_number_and_more'),
    ]
    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
