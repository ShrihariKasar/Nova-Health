"""Radiology foundation (radiology plan, phase 1): modalities, the study catalogue, the machines with their licences
and due dates, and department settings (RSO designation, warning window). Orders, scans and reports come later."""
import uuid

from django.db import models


class Modality(models.Model):
    code = models.CharField(max_length=10, primary_key=True)        # XR, US, CT, MR
    name = models.CharField(max_length=60)
    pndt = models.BooleanField(default=False)                        # ultrasound: PC-PNDT registration applies
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = 'radiology_modalities'
        ordering = ['code']


class Study(models.Model):
    """One orderable study. Its price goes to Billing's tariff master on creation; after that Billing owns the price."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=30, unique=True)
    name = models.CharField(max_length=150)
    modality = models.ForeignKey(Modality, on_delete=models.PROTECT, related_name='studies')
    body_part = models.CharField(max_length=80, blank=True, default='')
    contrast = models.BooleanField(default=False)
    pndt = models.BooleanField(default=False)                        # obstetric ultrasound: Form F and declarations
    preparation = models.TextField(blank=True, default='')
    duration_minutes = models.PositiveIntegerField(default=15)
    tat_hours = models.PositiveIntegerField(default=24)              # report turnaround target
    price = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'radiology_studies'
        ordering = ['modality_id', 'name']


class MachineStatus(models.TextChoices):
    IN_SERVICE = 'IN_SERVICE', 'In service'
    DOWN = 'DOWN', 'Down'
    RETIRED = 'RETIRED', 'Retired'


class Machine(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=30, unique=True)
    name = models.CharField(max_length=120)
    modality = models.ForeignKey(Modality, on_delete=models.PROTECT, related_name='machines')
    room = models.ForeignKey('organization.Room', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    make = models.CharField(max_length=80, blank=True, default='')
    model = models.CharField(max_length=80, blank=True, default='')
    serial_no = models.CharField(max_length=80, unique=True)
    aerb_licence_no = models.CharField(max_length=80, blank=True, default='')
    aerb_licence_expiry = models.DateField(null=True, blank=True)
    pndt_registration_no = models.CharField(max_length=80, blank=True, default='')
    pndt_registration_expiry = models.DateField(null=True, blank=True)
    qa_due = models.DateField(null=True, blank=True)
    maintenance_due = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=12, choices=MachineStatus.choices, default=MachineStatus.IN_SERVICE)
    status_note = models.CharField(max_length=255, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'radiology_machines'
        ordering = ['modality_id', 'code']


class RadiologySettings(models.Model):
    """One row. The RSO is a designation held by a staff member, not a login."""
    rso = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    warn_days = models.PositiveIntegerField(default=30)              # licences and due dates warn this many days ahead
    critical_ack_minutes = models.PositiveIntegerField(default=30)   # phase 5: a critical finding escalates after this
    protocol = models.JSONField(default=dict, blank=True)              # phase 3: see DEFAULT_PROTOCOL
    protocol_approved = models.JSONField(null=True, blank=True)         # the snapshot the admin approved
    protocol_approved_by = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    protocol_approved_at = models.DateTimeField(null=True, blank=True)
    updated_by = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'radiology_settings'

    @classmethod
    def get(cls):
        return cls.objects.get_or_create(pk=1)[0]


# ---------------------------------------------------------------- phase 2: orders, registration, scheduling, billing

class OrderSource(models.TextChoices):
    OPD = 'OPD', 'OPD consultation'
    WALK_IN = 'WALK_IN', 'Outside prescription'
    IPD = 'IPD', 'Inpatient ward'           # ordered from the ward (apps/ipd/radiology_link.py); billed to the running bill


class OrderPriority(models.TextChoices):
    ROUTINE = 'ROUTINE', 'Routine'
    URGENT = 'URGENT', 'Urgent'
    STAT = 'STAT', 'STAT'


class OrderStatus(models.TextChoices):
    ORDERED = 'ORDERED', 'Ordered'          # registered, not yet booked
    SCHEDULED = 'SCHEDULED', 'Scheduled'    # slot booked (CT, MRI, USG)
    QUEUED = 'QUEUED', 'In queue'           # X-ray queue token for a day
    ARRIVED = 'ARRIVED', 'Checked in'       # paid (or emergency exception) and at the department: technologist next
    SCANNING = 'SCANNING', 'Scanning'       # phase 4: on the machine
    SCANNED = 'SCANNED', 'Scanned'          # phase 4: done, waiting for the radiologist's report
    REPORTED = 'REPORTED', 'Reported'       # phase 5: signed by a radiologist
    CANCELLED = 'CANCELLED', 'Cancelled'


class RadiologyOrder(models.Model):
    """One study for one patient, identified by its accession number. Radiology never creates patients or payments:
    the patient comes from Reception, the charge goes to Billing."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    accession_number = models.CharField(max_length=30, unique=True)
    patient = models.ForeignKey('patients.Patient', on_delete=models.PROTECT, related_name='radiology_orders')
    study = models.ForeignKey(Study, on_delete=models.PROTECT, related_name='orders')
    source = models.CharField(max_length=10, choices=OrderSource.choices)
    priority = models.CharField(max_length=10, choices=OrderPriority.choices, default=OrderPriority.ROUTINE)
    indication = models.TextField(blank=True, default='')
    visit_id = models.CharField(max_length=64, blank=True, default='', db_index=True)   # OPD visit (source OPD)
    requesting_clinician = models.CharField(max_length=150, blank=True, default='')
    referring_registration_no = models.CharField(max_length=80, blank=True, default='')  # walk-in: outside doctor's registration
    prescription_date = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=12, choices=OrderStatus.choices, default=OrderStatus.ORDERED)
    queue_date = models.DateField(null=True, blank=True)
    queue_token = models.PositiveIntegerField(null=True, blank=True)
    ordered_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    ordered_at = models.DateTimeField(auto_now_add=True)
    arrived_at = models.DateTimeField(null=True, blank=True)
    arrived_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    # emergency exception: scanned before payment, authorised and audited (the charge stays with Billing to collect)
    exception_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    exception_at = models.DateTimeField(null=True, blank=True)
    exception_reason = models.CharField(max_length=255, blank=True, default='')
    cancelled_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancel_reason = models.CharField(max_length=255, blank=True, default='')
    refund_reference = models.CharField(max_length=60, blank=True, default='')

    class Meta:
        db_table = 'radiology_orders'
        ordering = ['-ordered_at']
        constraints = [models.UniqueConstraint(fields=['queue_date', 'queue_token'], name='radiology_one_token_per_day')]


class BookingStatus(models.TextChoices):
    BOOKED = 'BOOKED', 'Booked'
    MOVED = 'MOVED', 'Rescheduled'       # history: replaced by a later booking
    CANCELLED = 'CANCELLED', 'Cancelled'


class RadiologyBooking(models.Model):
    """A slot on a machine. Rescheduling keeps the old booking (MOVED) and adds a new one."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(RadiologyOrder, on_delete=models.PROTECT, related_name='bookings')
    machine = models.ForeignKey(Machine, on_delete=models.PROTECT, related_name='bookings')
    starts_at = models.DateTimeField(db_index=True)
    ends_at = models.DateTimeField()
    status = models.CharField(max_length=10, choices=BookingStatus.choices, default=BookingStatus.BOOKED)
    booked_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    booked_at = models.DateTimeField(auto_now_add=True)
    note = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'radiology_bookings'
        ordering = ['starts_at']


# ---------------------------------------------------------------- phase 3: safety and Indian compliance

# The hospital's safety protocol. These are settings the Radiology Admin approves, never rules the software decides:
# until the approved snapshot equals the live protocol it is shown as PROVISIONAL.
DEFAULT_PROTOCOL = {
    'pregnancy_modalities': ['XR', 'CT'],   # pregnancy screen before ionising radiation
    'pregnancy_age_min': 12, 'pregnancy_age_max': 50,
    'mri_screen': True,                     # implants / pacemaker / metal before MRI
    'creatinine_valid_days': 30,            # contrast: a Lab creatinine this recent
    'contrast_consent': True,               # contrast: signed consent uploaded
    'dose_limit_msv_year': 20,              # staff dosimetry warning (verify against AERB with the RSO)
}


class SafetyStatus(models.TextChoices):
    OPEN = 'OPEN', 'Checks to complete'
    CLEARED = 'CLEARED', 'Cleared'
    OVERRIDDEN = 'OVERRIDDEN', 'Cleared by override'


class SafetyCheck(models.Model):
    """The order's safety checklist. Answers are kept per item; a failed item needs an authorised override with a reason
    (never for Form F). Check-in waits until the checklist is cleared."""
    order = models.OneToOneField('RadiologyOrder', on_delete=models.CASCADE, primary_key=True, related_name='safety')
    answers = models.JSONField(default=dict)          # item -> {value, note, by, at}
    overrides = models.JSONField(default=dict)        # item -> {reason, by, at}
    status = models.CharField(max_length=12, choices=SafetyStatus.choices, default=SafetyStatus.OPEN)
    cleared_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    cleared_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'radiology_safety_checks'


class FormF(models.Model):
    """PC-PNDT Form F for an obstetric ultrasound. The patient part is filled before the scan; the sonologist's
    declaration only by a PC-PNDT-authorised staff member. Kept for the statutory retention period (never deleted)."""
    order = models.OneToOneField('RadiologyOrder', on_delete=models.PROTECT, primary_key=True, related_name='form_f')
    serial_no = models.CharField(max_length=30, unique=True)
    lmp = models.DateField(null=True, blank=True)
    weeks_of_pregnancy = models.PositiveIntegerField(null=True, blank=True)
    indication = models.CharField(max_length=255)
    referred_by = models.CharField(max_length=150)
    referrer_registration_no = models.CharField(max_length=80, blank=True, default='')
    living_children_sons = models.PositiveIntegerField(default=0)
    living_children_daughters = models.PositiveIntegerField(default=0)
    patient_declaration = models.BooleanField(default=False)   # "I do not want to know the sex of my foetus"
    filled_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    filled_at = models.DateTimeField(auto_now_add=True)
    sonologist = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    sonologist_declared_at = models.DateTimeField(null=True, blank=True)
    findings_summary = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'radiology_form_f'
        ordering = ['-filled_at']


class DoseReading(models.Model):
    """A staff member's TLD badge reading for a period (recorded by the RSO or the Radiology Admin)."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='dose_readings')
    badge_no = models.CharField(max_length=40, blank=True, default='')
    period_start = models.DateField()
    period_end = models.DateField()
    dose_msv = models.DecimalField(max_digits=7, decimal_places=3)
    recorded_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    recorded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'radiology_dose_readings'
        ordering = ['-period_end']
        constraints = [models.UniqueConstraint(fields=['user', 'period_start', 'period_end'], name='radiology_one_reading_per_period')]


class IncidentStatus(models.TextChoices):
    OPEN = 'OPEN', 'Open'
    CLOSED = 'CLOSED', 'Closed'


class RadiationIncident(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    number = models.CharField(max_length=30, unique=True)
    occurred_at = models.DateTimeField()
    machine = models.ForeignKey(Machine, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    order = models.ForeignKey('RadiologyOrder', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    kind = models.CharField(max_length=40)          # over-exposure, wrong patient, contrast reaction, equipment fault…
    severity = models.CharField(max_length=10, choices=[('LOW', 'Low'), ('MEDIUM', 'Medium'), ('HIGH', 'High')])
    description = models.TextField()
    immediate_action = models.TextField(blank=True, default='')
    reported_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    reported_at = models.DateTimeField(auto_now_add=True)
    status = models.CharField(max_length=8, choices=IncidentStatus.choices, default=IncidentStatus.OPEN)
    closed_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    closed_at = models.DateTimeField(null=True, blank=True)
    closure_note = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'radiology_incidents'
        ordering = ['-occurred_at']


# ---------------------------------------------------------------- phase 4: scan execution

class ScanStatus(models.TextChoices):
    IN_PROGRESS = 'IN_PROGRESS', 'In progress'
    COMPLETED = 'COMPLETED', 'Completed'
    ABANDONED = 'ABANDONED', 'Abandoned'


class Scan(models.Model):
    """One attempt at performing the study. An abandoned attempt stays on record; the patient can be scanned again."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey('RadiologyOrder', on_delete=models.PROTECT, related_name='scans')
    machine = models.ForeignKey(Machine, on_delete=models.PROTECT, related_name='scans')
    operator = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    status = models.CharField(max_length=12, choices=ScanStatus.choices, default=ScanStatus.IN_PROGRESS)
    id_check = models.JSONField(default=dict)          # what the operator confirmed at the machine (UHID, date of birth)
    started_at = models.DateTimeField(auto_now_add=True)
    ended_at = models.DateTimeField(null=True, blank=True)
    exposures = models.PositiveIntegerField(default=0)
    repeats = models.JSONField(default=list)           # [{reason, by, at}]
    contrast_agent = models.CharField(max_length=80, blank=True, default='')
    contrast_volume_ml = models.DecimalField(max_digits=7, decimal_places=1, null=True, blank=True)
    contrast_lot = models.CharField(max_length=60, blank=True, default='')
    contrast_reaction = models.CharField(max_length=20, blank=True, default='')   # NONE / MILD / MODERATE / SEVERE
    ctdi_vol_mgy = models.DecimalField(max_digits=9, decimal_places=2, null=True, blank=True)
    dlp_mgy_cm = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    fluoro_seconds = models.PositiveIntegerField(null=True, blank=True)
    dap = models.DecimalField(max_digits=10, decimal_places=3, null=True, blank=True)
    consumables = models.JSONField(default=list)       # [{itemId, code, name, qty, moves:[...]}], posted once
    consumables_posted_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True, default='')
    abandon_reason = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'radiology_scans'
        ordering = ['-started_at']


class MachineDowntime(models.Model):
    """A machine out of service: reporting it sets the machine DOWN, closing it puts it back IN_SERVICE."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    machine = models.ForeignKey(Machine, on_delete=models.PROTECT, related_name='downtimes')
    started_at = models.DateTimeField()
    ended_at = models.DateTimeField(null=True, blank=True)
    reason = models.CharField(max_length=255)
    reported_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    closed_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    resolution = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'radiology_machine_downtime'
        ordering = ['-started_at']


# ---------------------------------------------------------------- phase 5: reporting and critical findings

DEFAULT_SECTIONS = [{'key': 'clinical', 'label': 'Clinical details', 'required': False},
                    {'key': 'technique', 'label': 'Technique', 'required': False},
                    {'key': 'findings', 'label': 'Findings', 'required': True},
                    {'key': 'impression', 'label': 'Impression', 'required': True}]


class ReportTemplate(models.Model):
    """Report sections (structured headings, free text in each). The most specific template wins: study, then modality."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=120)
    modality = models.ForeignKey(Modality, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    study = models.ForeignKey(Study, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    sections = models.JSONField(default=list)      # [{key, label, required, default}]
    is_active = models.BooleanField(default=True)
    updated_by = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'radiology_report_templates'
        ordering = ['modality_id', 'name']


class ReportStatus(models.TextChoices):
    DRAFT = 'DRAFT', 'Draft'
    SIGNED = 'SIGNED', 'Signed'


class RadiologyReport(models.Model):
    """The radiologist's report. A draft is never released; once signed it never changes (addenda only)."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.OneToOneField('RadiologyOrder', on_delete=models.PROTECT, related_name='report')
    template = models.ForeignKey(ReportTemplate, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    sections = models.JSONField(default=list)      # [{key, label, required, text}] as written
    status = models.CharField(max_length=8, choices=ReportStatus.choices, default=ReportStatus.DRAFT)
    author = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    critical = models.BooleanField(default=False)
    critical_finding = models.CharField(max_length=500, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    signed_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    signed_at = models.DateTimeField(null=True, blank=True)
    verify_code = models.CharField(max_length=16, unique=True, null=True, blank=True)   # phase 6: printed on the report

    class Meta:
        db_table = 'radiology_reports'


class ReportAddendum(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    report = models.ForeignKey(RadiologyReport, on_delete=models.PROTECT, related_name='addenda')
    text = models.TextField()
    by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'radiology_report_addenda'
        ordering = ['at']


class CriticalFinding(models.Model):
    """A critical finding call-back to the ordering clinician: open until a read-back is recorded."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.OneToOneField('RadiologyOrder', on_delete=models.PROTECT, related_name='critical_finding')
    finding = models.CharField(max_length=500)
    raised_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    raised_at = models.DateTimeField(auto_now_add=True)
    ack_window_minutes = models.PositiveIntegerField(default=30)
    attempts = models.JSONField(default=list)        # [{at, outcome, note, by}]
    received_by_name = models.CharField(max_length=150, blank=True, default='')
    received_by_role = models.CharField(max_length=80, blank=True, default='')
    read_back_confirmed = models.BooleanField(default=False)
    acknowledged_at = models.DateTimeField(null=True, blank=True)
    recorded_by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    escalations = models.JSONField(default=list)     # [{tier, at, notified: [{name, role}], noOneAvailable}]

    class Meta:
        db_table = 'radiology_critical_findings'
        ordering = ['-raised_at']


# ---------------------------------------------------------------- phase 6: delivery and closure

class DeliveryKind(models.TextChoices):
    PRINT = 'PRINT', 'Printed report'
    FILM = 'FILM', 'Films'
    CD = 'CD', 'CD / DVD'
    DIGITAL = 'DIGITAL', 'Patient portal'


class ReportDelivery(models.Model):
    """A handover of the signed report (or films / CD) to the patient or someone they sent."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey('RadiologyOrder', on_delete=models.PROTECT, related_name='deliveries')
    kind = models.CharField(max_length=10, choices=DeliveryKind.choices)
    report_version = models.PositiveIntegerField(default=1)
    handed_to = models.CharField(max_length=150)
    relation = models.CharField(max_length=40, default='SELF')
    id_checked = models.CharField(max_length=150, blank=True, default='')
    note = models.CharField(max_length=255, blank=True, default='')
    by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'radiology_deliveries'
        ordering = ['-at']
