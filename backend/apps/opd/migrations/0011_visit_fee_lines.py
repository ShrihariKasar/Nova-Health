from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('opd', '0010_doctor_clinics'),
    ]

    operations = [
        migrations.AddField(model_name='opdvisit', name='fee_lines', field=models.JSONField(blank=True, default=list)),
        migrations.AddField(model_name='opdvisit', name='registration_fee',
                            field=models.DecimalField(decimal_places=2, default=0, max_digits=10)),
    ]
