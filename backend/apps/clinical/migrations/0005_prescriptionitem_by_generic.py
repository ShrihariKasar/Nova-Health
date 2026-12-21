from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('clinical', '0004_prescriptionitem_line_no'),
    ]

    operations = [
        migrations.AddField(model_name='prescriptionitem', name='by_generic', field=models.BooleanField(default=False)),
        migrations.AddField(model_name='prescriptionitem', name='strength', field=models.CharField(blank=True, default='', max_length=50)),
    ]
