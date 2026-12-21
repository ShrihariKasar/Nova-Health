from django.db import migrations


def backfill(apps, schema_editor):
    """Link historical batches to users by exact full name, only when exactly one active user has that name.
    Ambiguous or unknown names stay empty; such batches can't be released until their maker is recorded (F14)."""
    PaymentBatch = apps.get_model('accounting', 'PaymentBatch')
    User = apps.get_model('accounts', 'User')
    users = {}
    for u in User.objects.filter(is_active=True):
        users.setdefault(f'{u.first_name} {u.last_name}'.strip().lower(), []).append(u.id)

    def one(name):
        ids = users.get((name or '').strip().lower(), [])
        return ids[0] if len(ids) == 1 else None

    for b in PaymentBatch.objects.filter(prepared_by__isnull=True):
        b.prepared_by_id = one(b.prepared_by_name)
        b.approved_by_id = b.approved_by_id or one(b.approved_by_name)
        b.save(update_fields=['prepared_by', 'approved_by'])


class Migration(migrations.Migration):
    dependencies = [('accounting', '0011_paymentbatch_maker_ids'), ('accounts', '0010_doctorprofile_emergency_fee_and_more')]
    operations = [migrations.RunPython(backfill, migrations.RunPython.noop)]
