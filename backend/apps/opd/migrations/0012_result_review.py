import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ('patients', '0001_initial'),
        ('opd', '0011_visit_fee_lines'),
    ]

    operations = [
        migrations.CreateModel(
            name='ResultReview',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('kind', models.CharField(max_length=10)),
                ('ref_id', models.CharField(max_length=64)),
                ('reviewed_at', models.DateTimeField(auto_now_add=True)),
                ('note', models.CharField(blank=True, default='', max_length=255)),
                ('patient', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='result_reviews', to='patients.patient')),
                ('reviewed_by', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='+', to=settings.AUTH_USER_MODEL)),
            ],
            options={'db_table': 'opd_result_reviews'},
        ),
        migrations.AddConstraint(
            model_name='resultreview',
            constraint=models.UniqueConstraint(fields=('kind', 'ref_id'), name='opd_one_review_per_report'),
        ),
        migrations.CreateModel(
            name='ResultFollowUpNote',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('kind', models.CharField(max_length=10)),
                ('ref_id', models.CharField(db_index=True, max_length=64)),
                ('text', models.CharField(max_length=255)),
                ('written_at', models.DateTimeField(auto_now_add=True)),
                ('written_by', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='+', to=settings.AUTH_USER_MODEL)),
            ],
            options={'db_table': 'opd_result_follow_up_notes', 'ordering': ['written_at']},
        ),
    ]
