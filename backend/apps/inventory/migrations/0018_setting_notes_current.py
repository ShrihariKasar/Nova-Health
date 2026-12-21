# 10 Dec 2026 (gap §30.8 I8): two settings notes still said built parts come "in phase 2 / phase 5".
# Rewords them only where the text is still the original, so a hospital's own wording is kept.
from django.db import migrations

NOTES = {
    'reorder_defaults': ('Reorder rules per location come in phase 2',
                         "Use each item's reorder level where a store has no reorder rule of its own"),
    'postings_enabled': ('Send the daily stock summary to Accounts (Q10). Off until Accounts approves (phase 5)',
                         'Send the daily stock summary to Accounts (Q10). Off until Accounts approves'),
}


def forward(apps, schema_editor):
    S = apps.get_model('inventory', 'InventorySetting')
    for key, (old, new) in NOTES.items():
        S.objects.filter(key=key, description=old).update(description=new)


def backward(apps, schema_editor):
    S = apps.get_model('inventory', 'InventorySetting')
    for key, (old, new) in NOTES.items():
        S.objects.filter(key=key, description=new).update(description=old)


class Migration(migrations.Migration):
    dependencies = [('inventory', '0017_item_brand_merge')]
    operations = [migrations.RunPython(forward, backward)]
