import uuid
from django.db import models
from django.utils import timezone

class Gender(models.TextChoices):
    MALE = 'MALE', 'Male'
    FEMALE = 'FEMALE', 'Female'
    OTHER = 'OTHER', 'Other'

class Patient(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    uhid = models.CharField(max_length=32, unique=True, db_index=True)
    first_name = models.CharField(max_length=100)
    last_name = models.CharField(max_length=100)
    date_of_birth = models.CharField(max_length=20)
    gender = models.CharField(max_length=20, choices=Gender.choices, default=Gender.OTHER)
    blood_group = models.CharField(max_length=10, blank=True, null=True)
    phone_number = models.CharField(max_length=20, db_index=True)
    email = models.EmailField(blank=True, null=True)
    emergency_contact_name = models.CharField(max_length=100, blank=True, null=True)
    emergency_contact_phone = models.CharField(max_length=20, blank=True, null=True)
    address = models.TextField(blank=True, null=True)
    allergies = models.JSONField(default=list, blank=True)
    chronic_conditions = models.JSONField(default=list, blank=True)
    is_deleted = models.BooleanField(default=False)
    # Emergency plan §10.2: an unidentified ED patient (ER-YYYYMMDD-NNN, placeholder details) until merged into a real
    # record. A merged record stays as a tombstone pointing at the record it was merged into.
    is_temporary = models.BooleanField(default=False)
    merged_into = models.ForeignKey('self', on_delete=models.PROTECT, null=True, blank=True, related_name='merged_from')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'patients'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.first_name} {self.last_name} ({self.uhid})"

    @staticmethod
    def generate_uhid():
        now = timezone.localtime()
        prefix = f"UHID-{now.strftime('%Y%m')}-"
        from apps.organization.numbering import next_doc
        return next_doc(Patient, 'uhid', prefix, 5)  # F49


class PatientPortalLink(models.Model):
    """A patient login allowed to see one patient's records (radiology plan phase 6). Never inferred from an e-mail or
    phone number: staff link it after checking the person's identity in person. Ending a link keeps the history."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='portal_links')
    patient = models.ForeignKey(Patient, on_delete=models.PROTECT, related_name='portal_links')
    relation = models.CharField(max_length=40, default='SELF')     # SELF, PARENT, GUARDIAN, SPOUSE…
    id_checked = models.CharField(max_length=150)                 # what was seen, e.g. "Aadhaar ending 4521"
    linked_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    linked_at = models.DateTimeField(auto_now_add=True)
    ended_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'patient_portal_links'


class PatientMerge(models.Model):
    """One merge of a temporary patient into a real one (apps/patients/merge.py). `manifest` lists every row that was
    re-pointed, so the merge can be undone exactly."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    source = models.ForeignKey(Patient, on_delete=models.PROTECT, related_name='merges_out')
    target = models.ForeignKey(Patient, on_delete=models.PROTECT, related_name='merges_in')
    source_uhid = models.CharField(max_length=32)
    target_uhid = models.CharField(max_length=32)
    reason = models.CharField(max_length=255)
    # {"fk": [{"model": "lab.LabOrder", "field": "patient", "pks": [...]}], "uhid": [{same, for uhid text copies}]}
    manifest = models.JSONField(default=dict)
    merged_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    merged_at = models.DateTimeField(auto_now_add=True)
    undone_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    undone_at = models.DateTimeField(null=True, blank=True)
    undo_reason = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'patient_merges'
        ordering = ['-merged_at']
