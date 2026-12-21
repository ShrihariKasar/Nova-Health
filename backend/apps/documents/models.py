"""Shared file store (radiology plan §4): every uploaded file belongs to one record ("owner": e.g. a radiology machine
or, later, a study) and is never overwritten. A wrong file is withdrawn with a reason and stays in the history; a
replacement is a new version. Files are private: they are only served after a permission check."""
import uuid

from django.db import models


def _path(instance, filename):
    ext = (filename.rsplit('.', 1)[-1] if '.' in filename else 'bin').lower()[:5]
    # Job 3: each hospital's uploads in its own folder (media/<HOSPITAL-CODE>/hms/…); outside a hospital, as before.
    # Files are opened by the saved name, so files uploaded before this keep working.
    from apps.tenancy.db import hospital_key
    prefix = f'{hospital_key()}/' if hospital_key() else ''
    return f'{prefix}hms/{instance.owner_type}/{instance.owner_id}/{instance.id}.{ext}'


class StoredFile(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner_type = models.CharField(max_length=40, db_index=True)    # registry key in documents/services.py
    owner_id = models.CharField(max_length=64, db_index=True)
    kind = models.CharField(max_length=40, default='DOCUMENT')     # e.g. AERB_LICENCE, MACHINE_OUTPUT, PRESCRIPTION
    file = models.FileField(upload_to=_path, max_length=255)
    original_name = models.CharField(max_length=255)
    content_type = models.CharField(max_length=100)
    size = models.PositiveIntegerField()
    sha256 = models.CharField(max_length=64)
    note = models.CharField(max_length=255, blank=True, default='')
    version = models.PositiveIntegerField(default=1)
    replaces = models.ForeignKey('self', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    uploaded_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    uploaded_at = models.DateTimeField(auto_now_add=True)
    withdrawn_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    withdrawn_at = models.DateTimeField(null=True, blank=True)
    withdraw_reason = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'stored_files'
        ordering = ['-uploaded_at']
