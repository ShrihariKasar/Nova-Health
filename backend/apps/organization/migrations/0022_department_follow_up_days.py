from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('organization', '0021_department_roles_off_head'),
    ]

    operations = [
        migrations.AddField(model_name='department', name='follow_up_days', field=models.PositiveIntegerField(default=15)),
    ]
