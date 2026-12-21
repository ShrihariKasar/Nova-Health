from django.db import migrations

MOVED = ['pharmacymedicine', 'pharmacysupplier', 'pharmacypurchaserequest', 'pharmacypurchaserequestitem',
         'pharmacypurchaseorder', 'pharmacypurchaseorderitem', 'pharmacybatch', 'pharmacystocktransaction',
         'pharmacygoodsreceipt', 'pharmacygoodsreceiptitem', 'pharmacystockadjustment', 'pharmacytransferrequest']


def relabel(frm, to):
    def run(apps, schema_editor):
        """Phase 1 (M1): the moved models keep their content-type rows (and so their permission ids and any admin
        history); only the app label changes. Skipped for a model whose new row already exists."""
        ContentType = apps.get_model('contenttypes', 'ContentType')
        for model in MOVED:
            if not ContentType.objects.filter(app_label=to, model=model).exists():
                ContentType.objects.filter(app_label=frm, model=model).update(app_label=to)
    return run


class Migration(migrations.Migration):
    dependencies = [('inventory', '0001_initial'), ('pharmacy', '0016_stock_ledger_moved_to_inventory'),
                    ('contenttypes', '0002_remove_content_type_name')]
    operations = [migrations.RunPython(relabel('pharmacy', 'inventory'), relabel('inventory', 'pharmacy'))]
