import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('inventory', '0016_phase5_config'),
    ]

    operations = [
        migrations.AddField(model_name='pharmacymedicine', name='brand', field=models.CharField(blank=True, max_length=120, null=True)),
        migrations.AddField(model_name='pharmacymedicine', name='manufacturer', field=models.CharField(blank=True, max_length=120, null=True)),
        migrations.AddField(model_name='pharmacymedicine', name='merged_into',
                            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT,
                                                    related_name='merged_items', to='inventory.pharmacymedicine')),
    ]
