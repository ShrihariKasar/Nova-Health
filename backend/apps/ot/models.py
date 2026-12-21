"""Operation Theatre (OT) department (ot-ipd-integration-spec.md, ot-plan.md). The OT team is the SURGERY department
(D5). Phase 1: theatre master, procedure catalogue (Billing owns the price, O2), the surgery record and its audit trail.
Phase 2: theatre releases (D1). The workflow (transitions, scheduling) is in apps/ot/services.py."""
import uuid

from django.db import models
from apps.patients.models import Patient
from apps.accounts.models import DoctorProfile


class SurgeryStatus(models.TextChoices):
    # the journey (spec §2): request -> schedule -> theatre -> recovery -> ward -> closed
    REQUESTED = 'REQUESTED', 'Requested'
    SCHEDULED = 'SCHEDULED', 'Scheduled'
    RECEIVED_IN_OT = 'RECEIVED_IN_OT', 'Received in OT'
    IN_SURGERY = 'IN_SURGERY', 'In surgery'
    IN_RECOVERY = 'IN_RECOVERY', 'In recovery'
    RETURNED_TO_WARD = 'RETURNED_TO_WARD', 'Returned to ward'
    CLOSED = 'CLOSED', 'Closed'
    CANCELLED = 'CANCELLED', 'Cancelled'      # before the patient reached OT
    ABANDONED = 'ABANDONED', 'Abandoned'      # after reaching OT, not operated (unfit on arrival)


class SurgeryUrgency(models.TextChoices):
    ELECTIVE = 'ELECTIVE', 'Elective'
    URGENT = 'URGENT', 'Urgent'
    EMERGENCY = 'EMERGENCY', 'Emergency'


class EdCategory(models.TextChoices):
    # ot-plan R5: how soon an ED emergency must reach theatre
    CAT_1 = 'CAT_1', 'Category 1 (within 30 min)'
    CAT_2 = 'CAT_2', 'Category 2 (within 2 h)'
    CAT_3 = 'CAT_3', 'Category 3 (within 24 h)'


class AnaesthesiaType(models.TextChoices):
    GENERAL = 'GENERAL', 'General'
    SPINAL = 'SPINAL', 'Spinal'
    EPIDURAL = 'EPIDURAL', 'Epidural'
    REGIONAL = 'REGIONAL', 'Regional block'
    LOCAL = 'LOCAL', 'Local'
    SEDATION = 'SEDATION', 'Sedation'


class Theatre(models.Model):
    """An operating theatre (O4: OT-1..OT-3 to start, editable). `emergency_reserved` (D1): kept for emergencies; an
    elective is booked into it only after a recorded release (Phase 2)."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=20, unique=True)
    name = models.CharField(max_length=80)
    is_active = models.BooleanField(default=True)
    emergency_reserved = models.BooleanField(default=False)
    notes = models.CharField(max_length=255, blank=True, default='')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'ot_theatres'
        ordering = ['code']

    def __str__(self):
        return f'{self.code} · {self.name}'


class Procedure(models.Model):
    """An orderable operation (O2). Its price goes to Billing's tariff master on creation (billing/signals.py); after
    that Billing owns the price."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=30, unique=True)
    name = models.CharField(max_length=150)
    specialty = models.CharField(max_length=80, blank=True, default='')
    expected_minutes = models.PositiveIntegerField(default=60)
    default_anaesthesia = models.CharField(max_length=12, choices=AnaesthesiaType.choices, default=AnaesthesiaType.GENERAL)
    price = models.DecimalField(max_digits=12, decimal_places=2, default=0)   # initial price only; Billing owns it after
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'ot_procedures'
        ordering = ['name']

    def __str__(self):
        return f'{self.code} · {self.name}'


class SurgeryBooking(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    booking_number = models.CharField(max_length=50, unique=True, db_index=True)
    patient = models.ForeignKey(Patient, on_delete=models.CASCADE, related_name='surgeries')
    # O1: inpatients first; the admission the surgery belongs to
    admission = models.ForeignKey('ipd.InpatientAdmission', on_delete=models.PROTECT, null=True, blank=True, related_name='surgeries')
    procedure = models.ForeignKey(Procedure, on_delete=models.PROTECT, null=True, blank=True, related_name='surgeries')
    primary_surgeon = models.ForeignKey(DoctorProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='surgeries')
    anaesthetist = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    procedure_name = models.CharField(max_length=200)                       # the catalogue name when ordered
    theatre = models.ForeignKey(Theatre, on_delete=models.PROTECT, null=True, blank=True, related_name='surgeries')
    ot_room = models.CharField(max_length=50, blank=True, default='')        # legacy free text (pre-Phase 1)
    urgency = models.CharField(max_length=10, choices=SurgeryUrgency.choices, default=SurgeryUrgency.ELECTIVE)
    anaesthesia_type = models.CharField(max_length=12, choices=AnaesthesiaType.choices, blank=True, default='')
    blood_required = models.BooleanField(default=False)
    scheduled_start = models.DateTimeField(null=True, blank=True)
    scheduled_end = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=SurgeryStatus.choices, default=SurgeryStatus.REQUESTED, db_index=True)
    pre_op_diagnosis = models.TextField(blank=True, null=True)
    post_op_notes = models.TextField(blank=True, null=True)
    equipment_used = models.JSONField(default=list, blank=True)
    requested_by = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    # Phase 6: a case sent from the ED (no admission yet). D3: the on-call OT Manager / in-charge accepts it; after
    # surgery, fit for ward raises the IPD bed request (`postop_referral`) and the admission is linked when IPD admits.
    ed_visit = models.ForeignKey('emergency.EdVisit', on_delete=models.PROTECT, null=True, blank=True, related_name='surgeries')
    ed_category = models.CharField(max_length=6, choices=EdCategory.choices, blank=True, default='')
    due_at = models.DateTimeField(null=True, blank=True)
    accepted_by = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    accepted_at = models.DateTimeField(null=True, blank=True)
    postop_referral = models.ForeignKey('ipd.AdmissionReferralAdvice', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    # Phase 7 (D2): itemised or a Billing package; the charge lines are always kept item by item (OtChargeLine)
    billing_mode = models.CharField(max_length=10, default='ITEMISED')          # ITEMISED · PACKAGE
    package = models.ForeignKey('billing.ServicePackage', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    charges_posted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'surgery_bookings'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.procedure_name} ({self.booking_number})"


class SurgeryEvent(models.Model):
    """Every status change of a surgery: who, when, from, to, why (spec §2.1, audit)."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    surgery = models.ForeignKey(SurgeryBooking, on_delete=models.CASCADE, related_name='events')
    from_status = models.CharField(max_length=20, blank=True, default='')
    to_status = models.CharField(max_length=20)
    by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    at = models.DateTimeField(auto_now_add=True)
    reason = models.CharField(max_length=500, blank=True, default='')
    details = models.JSONField(default=dict, blank=True)

    class Meta:
        db_table = 'ot_surgery_events'
        ordering = ['at']


class TheatreRelease(models.Model):
    """D1: an emergency-reserved theatre opened for elective / urgent cases for a stated window. Recorded by the OT
    Manager or the Surgery Department Admin; it lapses by itself at `ends_at`, or earlier when revoked."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    theatre = models.ForeignKey(Theatre, on_delete=models.PROTECT, related_name='releases')
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    reason = models.CharField(max_length=500)
    released_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    revoked_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')

    class Meta:
        db_table = 'ot_theatre_releases'
        ordering = ['starts_at']


class PreOpItem(models.TextChoices):
    # spec §6.1 (O5) + ot-plan D4 / D6
    SURGICAL_CONSENT = 'SURGICAL_CONSENT', 'Surgical consent'
    ANAESTHESIA_CONSENT = 'ANAESTHESIA_CONSENT', 'Anaesthesia consent'
    NIL_BY_MOUTH = 'NIL_BY_MOUTH', 'Nil by mouth'
    INVESTIGATIONS = 'INVESTIGATIONS', 'Lab & imaging reviewed'
    BLOOD = 'BLOOD', 'Blood readiness'
    SITE_MARKED = 'SITE_MARKED', 'Site marked'
    FITNESS = 'FITNESS', 'Fitness for anaesthesia'


class PreOpRecord(models.Model):
    """One entry of a surgery's pre-op checklist: who, when, the value. Never overwritten — a correction is a new
    entry, and the latest entry per item is the current one (spec §6.1). `verification` says whether the value was
    checked against the system record (Lab / Radiology / blood bank, D6) or entered by hand under the emergency rule."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    surgery = models.ForeignKey(SurgeryBooking, on_delete=models.CASCADE, related_name='preop')
    item = models.CharField(max_length=24, choices=PreOpItem.choices)
    value = models.JSONField(default=dict)
    verification = models.CharField(max_length=10, default='RECORDED')     # RECORDED · SYSTEM · MANUAL
    by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    at = models.DateTimeField(auto_now_add=True)
    # D4 emergency consent exception: flagged until the OT in-charge reviews it
    needs_review = models.BooleanField(default=False)
    reviewed_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_note = models.CharField(max_length=500, blank=True, default='')

    class Meta:
        db_table = 'ot_preop_records'
        ordering = ['at']


class IntraOpKind(models.TextChoices):
    # ot-plan Phase 4: the case card in theatre
    SIGN_IN = 'SIGN_IN', 'WHO Sign-In'
    TIME_OUT = 'TIME_OUT', 'WHO Time-Out'
    SIGN_OUT = 'SIGN_OUT', 'WHO Sign-Out'
    TIME = 'TIME', 'Time stamp'
    COUNT = 'COUNT', 'Swab / needle / instrument count'
    XRAY = 'XRAY', 'X-ray for a count mismatch'
    DRUG = 'DRUG', 'Anaesthesia drug'
    VITALS = 'VITALS', 'Vitals'
    CONSUMABLE = 'CONSUMABLE', 'Consumable'
    IMPLANT = 'IMPLANT', 'Implant'
    # Phase 5: recovery and notes
    ALDRETE = 'ALDRETE', 'Aldrete score'
    PAIN = 'PAIN', 'Pain score'
    FIT_FOR_WARD = 'FIT_FOR_WARD', 'Fit for ward'
    HANDOVER = 'HANDOVER', 'SBAR handover'
    OP_NOTE = 'OP_NOTE', 'Operation note'
    ANAES_NOTE = 'ANAES_NOTE', 'Anaesthesia note'


class IntraOpEntry(models.Model):
    """One entry on the in-theatre case card: who, when, what. Never edited; a wrong entry is voided with a reason
    (and stays visible). The WHO steps and the count gate the moves to surgery and to recovery (R6)."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    surgery = models.ForeignKey(SurgeryBooking, on_delete=models.CASCADE, related_name='intraop')
    kind = models.CharField(max_length=12, choices=IntraOpKind.choices)
    value = models.JSONField(default=dict)
    at = models.DateTimeField()                     # when it happened (a time stamp may be back-timed a little)
    by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    void_reason = models.CharField(max_length=500, blank=True, default='')

    class Meta:
        db_table = 'ot_intraop_entries'
        ordering = ['at', 'created_at']


class OtChargeLine(models.Model):
    """Phase 7 (D2, R7): one charge of a surgery, kept item by item even under a package. Built once when the case is
    closed (or abandoned, O3) and posted to the admission's running bill (IPD ledger, OT_PROCEDURE) or, with no
    admission, to the patient's pending charges. `in_package` lines are shown at nil; the package price is its own line."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    surgery = models.ForeignKey(SurgeryBooking, on_delete=models.CASCADE, related_name='charge_lines')
    kind = models.CharField(max_length=12)          # PACKAGE · PROCEDURE · THEATRE · ANAESTHESIA · CONSUMABLE · IMPLANT
    code = models.CharField(max_length=50)
    description = models.CharField(max_length=255)
    quantity = models.PositiveIntegerField(default=1)
    unit_price = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    in_package = models.BooleanField(default=False)
    unpriced = models.BooleanField(default=False)   # not in the tariff / item list: Billing sets the price
    entry = models.ForeignKey(IntraOpEntry, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    posted_to = models.CharField(max_length=20, blank=True, default='')       # IPD_LEDGER · CHARGE_ITEM
    posted_ref = models.CharField(max_length=64, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'ot_charge_lines'
        ordering = ['created_at']
