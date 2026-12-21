"""Emergency Department (emergency plan, .agent/workflows/docs/emergency-plan.md).
Phase 1: the ED bays. Phase 2: the ED visit (arrival → triage → bed → doctor) and its triage records. Phase 3: orders,
notes, vitals. Phase 5: the disposition. Phase 6: the MLC register (the ED bill lives in Billing, see bill.py). Phase 8: mass-casualty incidents, ambulance divert."""
import uuid

from django.db import models
from django.db.models import Q

from apps.accounts.models import User
from apps.opd.models import TriageCategory  # the hospital's 5-level scale, shared with OPD (plan §10.1)
from apps.patients.models import Patient


class BayType(models.TextChoices):
    RESUS = 'RESUS', 'Resuscitation'
    MAJORS = 'MAJORS', 'Majors'
    MINORS = 'MINORS', 'Minors'
    OBSERVATION = 'OBSERVATION', 'Observation'
    ISOLATION = 'ISOLATION', 'Isolation'


class BedStatus(models.TextChoices):
    AVAILABLE = 'AVAILABLE', 'Available'
    OCCUPIED = 'OCCUPIED', 'Occupied'
    CLEANING = 'CLEANING', 'Cleaning'
    OUT_OF_SERVICE = 'OUT_OF_SERVICE', 'Out of service'


class EdBed(models.Model):
    """One ED bay. Closed (inactive), never deleted."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=20, unique=True)          # R1, M3, O2…
    name = models.CharField(max_length=60)
    bay_type = models.CharField(max_length=20, choices=BayType.choices)
    status = models.CharField(max_length=20, choices=BedStatus.choices, default=BedStatus.AVAILABLE)
    sort_order = models.PositiveSmallIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'ed_beds'
        ordering = ['sort_order', 'code']

    def __str__(self):
        return f'{self.code} ({self.bay_type})'


class ArrivalMode(models.TextChoices):
    WALK_IN = 'WALK_IN', 'Walk-in'
    AMBULANCE = 'AMBULANCE', 'Ambulance'
    POLICE = 'POLICE', 'Brought by police'
    REFERRED = 'REFERRED', 'Referred from another hospital'
    OPD_TRANSFER = 'OPD_TRANSFER', 'Transferred from OPD'
    BROUGHT_DEAD = 'BROUGHT_DEAD', 'Brought dead'


class VisitState(models.TextChoices):
    ARRIVED = 'ARRIVED', 'Arrived'
    TRIAGED = 'TRIAGED', 'Triaged'
    UNDER_TREATMENT = 'UNDER_TREATMENT', 'Under treatment'
    OBSERVATION = 'OBSERVATION', 'Observation'
    DISPOSITION_DECIDED = 'DISPOSITION_DECIDED', 'Disposition decided'
    BROUGHT_DEAD = 'BROUGHT_DEAD', 'Brought dead'
    CLOSED = 'CLOSED', 'Closed'


OPEN_STATES = (VisitState.ARRIVED, VisitState.TRIAGED, VisitState.UNDER_TREATMENT, VisitState.OBSERVATION,
               VisitState.DISPOSITION_DECIDED, VisitState.BROUGHT_DEAD)


class EdVisit(models.Model):
    """One ED attendance. Starts with nothing but how the patient came (rule E1); the patient record may be temporary
    and is identified later by a merge, which re-points this row automatically."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ed_number = models.CharField(max_length=32, unique=True, db_index=True)        # ED-YYYYMMDD-NNN
    patient = models.ForeignKey(Patient, on_delete=models.PROTECT, related_name='ed_visits')
    arrival_mode = models.CharField(max_length=20, choices=ArrivalMode.choices, default=ArrivalMode.WALK_IN)
    arrived_at = models.DateTimeField(auto_now_add=True)
    chief_complaint = models.CharField(max_length=255, blank=True, default='')
    # decision 5: ambulance details captured, no ambulance system
    ambulance_provider = models.CharField(max_length=120, blank=True, default='')
    ambulance_vehicle = models.CharField(max_length=40, blank=True, default='')
    handover_note = models.TextField(blank=True, default='')
    referred_from = models.CharField(max_length=150, blank=True, default='')
    attendant_name = models.CharField(max_length=120, blank=True, default='')
    attendant_phone = models.CharField(max_length=20, blank=True, default='')
    is_mlc = models.BooleanField(default=False)
    state = models.CharField(max_length=24, choices=VisitState.choices, default=VisitState.ARRIVED)
    triage_category = models.CharField(max_length=20, choices=TriageCategory.choices, blank=True, default='')
    bed = models.ForeignKey(EdBed, on_delete=models.PROTECT, null=True, blank=True, related_name='visits')
    attending_doctor = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    registered_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    triaged_at = models.DateTimeField(null=True, blank=True)
    seen_at = models.DateTimeField(null=True, blank=True)
    decided_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    # phase 8: a casualty registered under a mass-casualty incident, with its tag number (MCI-…-07)
    mci_event = models.ForeignKey('MassCasualtyEvent', on_delete=models.PROTECT, null=True, blank=True, related_name='visits')
    mci_tag = models.CharField(max_length=40, blank=True, default='', db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'ed_visits'
        ordering = ['-arrived_at']
        constraints = [
            models.UniqueConstraint(fields=['bed'], condition=Q(bed__isnull=False) & ~Q(state='CLOSED'),
                                    name='ed_one_patient_per_bed'),
        ]

    def __str__(self):
        return f'{self.ed_number} ({self.state})'


class EdTriage(models.Model):
    """One triage of an ED visit. Re-triage adds a row; the latest one sets the visit's category."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    visit = models.ForeignKey(EdVisit, on_delete=models.CASCADE, related_name='triages')
    category = models.CharField(max_length=20, choices=TriageCategory.choices)
    pulse = models.PositiveSmallIntegerField(null=True, blank=True)
    bp_systolic = models.PositiveSmallIntegerField(null=True, blank=True)
    bp_diastolic = models.PositiveSmallIntegerField(null=True, blank=True)
    resp_rate = models.PositiveSmallIntegerField(null=True, blank=True)
    spo2 = models.PositiveSmallIntegerField(null=True, blank=True)
    temperature = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True)
    gcs = models.PositiveSmallIntegerField(null=True, blank=True)
    pain_score = models.PositiveSmallIntegerField(null=True, blank=True)
    blood_sugar = models.PositiveSmallIntegerField(null=True, blank=True)
    note = models.CharField(max_length=255, blank=True, default='')
    triaged_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    triaged_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'ed_triages'
        ordering = ['-triaged_at']


# ---------------------------------------------------------------- phase 3: orders, order sets, notes, vitals

class OrderKind(models.TextChoices):
    LAB = 'LAB', 'Lab test'
    IMAGING = 'IMAGING', 'Imaging'
    DRUG = 'DRUG', 'Drug'
    PROCEDURE = 'PROCEDURE', 'Procedure'
    NURSING = 'NURSING', 'Nursing care'


class OrderStatus(models.TextChoices):
    ORDERED = 'ORDERED', 'Ordered'        # a nurse task on the bed
    DONE = 'DONE', 'Done'                 # given / sample sent / performed
    CANCELLED = 'CANCELLED', 'Cancelled'


class EdOrderSet(models.Model):
    """An admin-configured bundle the doctor orders in one tap (rule E4), e.g. Chest pain."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=30, unique=True)
    name = models.CharField(max_length=80)
    sort_order = models.PositiveSmallIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'ed_order_sets'
        ordering = ['sort_order', 'name']


class EdOrderSetItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order_set = models.ForeignKey(EdOrderSet, on_delete=models.CASCADE, related_name='items')
    kind = models.CharField(max_length=12, choices=OrderKind.choices)
    name = models.CharField(max_length=120)
    instructions = models.CharField(max_length=160, blank=True, default='')   # dose / route / view
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        db_table = 'ed_order_set_items'
        ordering = ['sort_order']


class EdOrder(models.Model):
    """One ED order; while ORDERED it is the nurse's task on the bed. Phase 4 links it to the Lab / Radiology /
    Pharmacy order. A verbal order (rule E7) is recorded by the nurse with time, giver and receiver, and the giving
    doctor co-signs it before `cosign_due_at`; past that it shows as overdue to the ED in-charge."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    visit = models.ForeignKey(EdVisit, on_delete=models.CASCADE, related_name='orders')
    kind = models.CharField(max_length=12, choices=OrderKind.choices)
    name = models.CharField(max_length=120)
    instructions = models.CharField(max_length=160, blank=True, default='')
    order_set = models.ForeignKey(EdOrderSet, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    status = models.CharField(max_length=12, choices=OrderStatus.choices, default=OrderStatus.ORDERED)
    ordered_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')      # the doctor responsible
    ordered_at = models.DateTimeField(auto_now_add=True)
    is_verbal = models.BooleanField(default=False)
    received_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    cosign_due_at = models.DateTimeField(null=True, blank=True)
    cosigned_at = models.DateTimeField(null=True, blank=True)
    done_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    done_at = models.DateTimeField(null=True, blank=True)
    done_note = models.CharField(max_length=160, blank=True, default='')
    cancelled_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    cancel_reason = models.CharField(max_length=160, blank=True, default='')
    # phase 4: the STAT order in the department that carries it out (Lab / main Pharmacy); results come back through it
    lab_order = models.ForeignKey('lab.LabOrder', on_delete=models.SET_NULL, null=True, blank=True, related_name='ed_orders')
    dispense_order = models.ForeignKey('pharmacy.PharmacyDispenseOrder', on_delete=models.SET_NULL, null=True, blank=True,
                                       related_name='ed_orders')
    link_note = models.CharField(max_length=160, blank=True, default='')   # why it stayed inside ED, if it did
    # decision 9 Nov 2026: a lab test not in the catalogue is not a lab order; the Lab maps it (then the order and the
    # charge are made) or asks for a catalogue item. NEEDS_REVIEW / MAPPED / CATALOGUE_REQUESTED
    lab_review = models.CharField(max_length=20, blank=True, default='', db_index=True)
    lab_reviewed_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    lab_reviewed_at = models.DateTimeField(null=True, blank=True)
    lab_review_note = models.CharField(max_length=255, blank=True, default='')
    critical_ack_at = models.DateTimeField(null=True, blank=True)          # ED doctor saw the critical result
    critical_ack_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')

    class Meta:
        db_table = 'ed_orders'
        ordering = ['ordered_at']


class NoteKind(models.TextChoices):
    ASSESSMENT = 'ASSESSMENT', 'Assessment'
    PROGRESS = 'PROGRESS', 'Progress'
    PROCEDURE = 'PROCEDURE', 'Procedure'
    NURSING = 'NURSING', 'Nursing'


class EdNote(models.Model):
    """A short timed note on the visit. Never edited; a correction is a new note."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    visit = models.ForeignKey(EdVisit, on_delete=models.CASCADE, related_name='notes')
    kind = models.CharField(max_length=12, choices=NoteKind.choices)
    text = models.TextField()
    written_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    written_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'ed_notes'
        ordering = ['-written_at']


class EdVitals(models.Model):
    """Repeat observations after triage (triage records keep only triage-time vitals)."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    visit = models.ForeignKey(EdVisit, on_delete=models.CASCADE, related_name='vitals')
    pulse = models.PositiveSmallIntegerField(null=True, blank=True)
    bp_systolic = models.PositiveSmallIntegerField(null=True, blank=True)
    bp_diastolic = models.PositiveSmallIntegerField(null=True, blank=True)
    resp_rate = models.PositiveSmallIntegerField(null=True, blank=True)
    spo2 = models.PositiveSmallIntegerField(null=True, blank=True)
    temperature = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True)
    gcs = models.PositiveSmallIntegerField(null=True, blank=True)
    pain_score = models.PositiveSmallIntegerField(null=True, blank=True)
    blood_sugar = models.PositiveSmallIntegerField(null=True, blank=True)
    recorded_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    recorded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'ed_vitals'
        ordering = ['-recorded_at']


# ---------------------------------------------------------------- phase 5: disposition

class Disposition(models.TextChoices):
    DISCHARGED = 'DISCHARGED', 'Discharged home'
    ADMITTED = 'ADMITTED', 'Admitted to IPD'
    TO_OT = 'TO_OT', 'Sent to OT'
    REFERRED = 'REFERRED', 'Referred to another hospital'
    LAMA = 'LAMA', 'Left against medical advice'
    DAMA = 'DAMA', 'Discharged against medical advice'
    ABSCONDED = 'ABSCONDED', 'Absconded'
    DIED = 'DIED', 'Died'


class EdDisposition(models.Model):
    """How the visit ends: one choice and a short form (plan §3, rule E9). The kind's form lives in `details`
    (apps/emergency/disposition.FORMS). A revision before the patient leaves updates this row; the audit log keeps
    every version. Admission goes through the IPD referral queue; the visit closes when IPD admits."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    visit = models.OneToOneField(EdVisit, on_delete=models.CASCADE, related_name='disposition')
    kind = models.CharField(max_length=12, choices=Disposition.choices)
    diagnosis = models.CharField(max_length=255, blank=True, default='')
    advice = models.TextField(blank=True, default='')          # discharge advice / reason for admission / referral
    details = models.JSONField(default=dict, blank=True)
    admission_advice = models.ForeignKey('ipd.AdmissionReferralAdvice', on_delete=models.SET_NULL, null=True, blank=True,
                                         related_name='+')
    admission = models.ForeignKey('ipd.InpatientAdmission', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    decided_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    decided_at = models.DateTimeField()
    closed_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')

    class Meta:
        db_table = 'ed_dispositions'


# ---------------------------------------------------------------- phase 6: the MLC register

class IncidentType(models.TextChoices):
    RTA = 'RTA', 'Road traffic accident'
    ASSAULT = 'ASSAULT', 'Assault'
    BURNS = 'BURNS', 'Burns'
    POISONING = 'POISONING', 'Poisoning'
    FALL = 'FALL', 'Fall from height'
    SEXUAL_ASSAULT = 'SEXUAL_ASSAULT', 'Sexual assault'
    SELF_HARM = 'SELF_HARM', 'Self-harm / suicide attempt'
    BROUGHT_DEAD = 'BROUGHT_DEAD', 'Brought dead'
    OTHER = 'OTHER', 'Other'


class EdLegal(models.Model):
    """The visit's medico-legal record (rule E9), one per MLC visit, numbered ED-MLC-YYYY-NNNN. Opened when the visit
    becomes an MLC; the police intimation is the step every MLC must reach. Copied to the IPD MLC record on admission."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    visit = models.OneToOneField(EdVisit, on_delete=models.CASCADE, related_name='legal')
    mlc_number = models.CharField(max_length=32, unique=True, db_index=True)
    incident_type = models.CharField(max_length=20, choices=IncidentType.choices, default=IncidentType.OTHER)
    incident_at = models.DateTimeField(null=True, blank=True)
    incident_location = models.CharField(max_length=200, blank=True, default='')
    brought_by_name = models.CharField(max_length=120, blank=True, default='')
    brought_by_phone = models.CharField(max_length=30, blank=True, default='')
    injury_nature = models.TextField(blank=True, default='')
    evidence_sealed = models.BooleanField(default=False)
    evidence_description = models.TextField(blank=True, default='')
    police_station = models.CharField(max_length=120, blank=True, default='')
    officer = models.CharField(max_length=120, blank=True, default='')            # name / badge of the officer told
    intimated_at = models.DateTimeField(null=True, blank=True)
    intimated_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    opened_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    opened_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'ed_legal'
        ordering = ['-opened_at']


# ---------------------------------------------------------------- phase 8: mass casualty, ambulance divert

class MassCasualtyEvent(models.Model):
    """A mass-casualty incident (rule E1 at scale): while active the desk registers casualties in bulk with tag
    numbers, triage is one tap, and the board and Hospital Admin show the alert. One active at a time (mci.start)."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=32, unique=True)                # MCI-YYYYMMDD-N
    title = models.CharField(max_length=160)                           # "Bus accident, NH-48"
    expected = models.PositiveSmallIntegerField(null=True, blank=True)
    started_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    started_at = models.DateTimeField(auto_now_add=True)
    ended_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'ed_mci_events'
        ordering = ['-started_at']


class AmbulanceDivert(models.Model):
    """The ED is asking ambulances to go elsewhere (full / mass casualty). A row per divert; active = not ended."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reason = models.CharField(max_length=200)
    started_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    started_at = models.DateTimeField(auto_now_add=True)
    ended_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'ed_ambulance_diverts'
        ordering = ['-started_at']
